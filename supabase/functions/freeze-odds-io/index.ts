// Phase 3 (Branch experiment/odds-api-io) – Quoten-Freeze von odds-api.io (Unibet).
// Friert ~90 Min vor Anpfiff die aktuellen Quoten einmalig ein (frozen=true).
// Wird per pg_cron aufgerufen. Quota-schonend: ruft die API nur, wenn Spiele
// im Fenster anstehen, die noch nicht eingefroren sind. Markt-Parsing in _shared.
//
// Auth: kein JWT (verify_jwt=false), stattdessen muss der Authorization-Header
// exakt dem CRON_SECRET entsprechen.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { BASE, BOOKMAKER, type OddRow, type OddsResp, parseMarkets } from "../_shared/odds-io.ts";

const WINDOW_MIN = 90;
const GRACE_MIN = 15;

Deno.serve(async (req) => {
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!cronSecret || req.headers.get("Authorization") !== `Bearer ${cronSecret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const key = Deno.env.get("ODDS_API_IO_KEY");
  if (!key) return Response.json({ ok: false, error: "ODDS_API_IO_KEY fehlt" }, { status: 500 });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const now = Date.now();
    const lower = new Date(now - GRACE_MIN * 60_000).toISOString();
    const upper = new Date(now + WINDOW_MIN * 60_000).toISOString();

    // 1) Spiele im Freeze-Fenster mit Mapping, die noch nicht eingefroren sind.
    const { data: inWindow } = await supabase
      .from("matches")
      .select("id, home_team, away_team, kickoff, api_match_map(odds_io_event_id)")
      .gt("kickoff", lower)
      .lte("kickoff", upper);

    // Ein Spiel gilt erst als eingefroren, wenn die 1x2-Quote frozen ist. Sonst
    // würde ein partieller Freeze (z. B. nur Handicap, weil der ML-Markt zum
    // Anpfiff kurz ausgesetzt war) das Spiel als "fertig" markieren und die
    // 1x2-Quote nie mehr einfrieren (Incident Schweiz–Algerien).
    const { data: frozenRows } = await supabase
      .from("odds").select("match_id").eq("frozen", true).eq("bet_type", "1x2");
    const frozen = new Set((frozenRows ?? []).map((r) => r.match_id));

    type Target = { matchId: string; eventId: string; home: string; away: string };
    const targets: Target[] = [];
    for (const m of inWindow ?? []) {
      const mapEntry = Array.isArray(m.api_match_map) ? m.api_match_map[0] : m.api_match_map;
      const eventId = mapEntry?.odds_io_event_id ?? null;
      if (eventId && !frozen.has(m.id)) {
        targets.push({ matchId: m.id, eventId, home: m.home_team, away: m.away_team });
      }
    }

    if (targets.length === 0) {
      return Response.json({ ok: true, apiCalled: false, frozen: 0 });
    }

    // 2) Aktuelle Quoten via /odds/multi (nur jetzt, da Spiele anstehen).
    const oddsRows: OddRow[] = [];
    let lastOddsHttp = 0;
    for (let i = 0; i < targets.length; i += 10) {
      const batch = targets.slice(i, i + 10);
      const ids = batch.map((t) => t.eventId).join(",");
      const oRes = await fetch(
        `${BASE}/odds/multi?apiKey=${key}&eventIds=${ids}&bookmakers=${encodeURIComponent(BOOKMAKER)}`,
      );
      lastOddsHttp = oRes.status;
      if (!oRes.ok) continue;
      const arr = (await oRes.json()) as OddsResp[];
      const byId = new Map(arr.map((o) => [String(o.id), o]));
      for (const t of batch) {
        const o = byId.get(String(t.eventId));
        if (!o) continue;
        const markets = o.bookmakers?.[BOOKMAKER] ?? [];
        oddsRows.push(...parseMarkets(t.matchId, markets, t.home, t.away, true));
      }
    }

    // Handicap-Linien spiegeln (wie im Import): alte, nicht-frozen Linien der
    // betroffenen Matches löschen, damit die eingefrorene Momentaufnahme keine vom
    // Buchmacher entfernten Linien mitschleppt. Tipp-Schutz: bereits getippte Linien
    // werden NIE gelöscht. Linien im Feed werden per Upsert auf frozen=true gesetzt.
    const hcMatchIds = [...new Set(
      oddsRows.filter((r) => r.bet_type === "handicap").map((r) => r.match_id),
    )];
    if (hcMatchIds.length) {
      const { data: betLines } = await supabase
        .from("bets")
        .select("match_id, handicap_line")
        .eq("bet_type", "handicap")
        .in("match_id", hcMatchIds)
        .not("handicap_line", "is", null);
      const protectedByMatch = new Map<string, Set<number>>();
      for (const b of betLines ?? []) {
        const s = protectedByMatch.get(b.match_id) ?? new Set<number>();
        s.add(Number(b.handicap_line));
        protectedByMatch.set(b.match_id, s);
      }
      for (const mid of hcMatchIds) {
        let del = supabase
          .from("odds")
          .delete()
          .eq("match_id", mid)
          .eq("bet_type", "handicap")
          .eq("frozen", false);
        const prot = protectedByMatch.get(mid);
        if (prot && prot.size) del = del.not("handicap_line", "in", `(${[...prot].join(",")})`);
        const { error } = await del;
        if (error) return Response.json({ ok: false, stage: "hc-cleanup", error: error.message }, { status: 500 });
      }
    }

    if (oddsRows.length) {
      const { error } = await supabase.from("odds").upsert(oddsRows, { onConflict: "match_id,bet_type,outcome,handicap_line" });
      if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
    }

    return Response.json({
      ok: true,
      apiCalled: true,
      candidates: targets.length,
      oddsRowsWritten: oddsRows.length,
      lastOddsHttp,
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
