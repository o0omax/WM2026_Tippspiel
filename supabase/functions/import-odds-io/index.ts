// Phase 3 (Branch experiment/odds-api-io) – Quoten-Import von odds-api.io (Unibet).
// Holt /events der WM-Liga, mappt per Teamname auf unsere matches (api_match_map.
// odds_io_event_id), zieht Quoten via /odds/multi (10 Events pro Call) und schreibt
// 1x2, double_chance, over_under (2,5), btts und – sofern vollständig – handicap.
//
// Quelle = nur Unibet (BOOKMAKER). Eingefrorene Quoten (frozen=true) werden NIE
// überschrieben; hier geschriebene Quoten sind frozen=false. Handicap-Linien spiegeln
// den Feed (alte Linien werden gelöscht). Markt-Parsing in ../_shared/odds-io.ts.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  BASE,
  BOOKMAKER,
  LEAGUE,
  type OddRow,
  type OddsResp,
  parseMarkets,
  teamKey,
} from "../_shared/odds-io.ts";

type EventRow = { id: number; home: string; away: string; date?: string; status?: string };

Deno.serve(async (req) => {
  // Cron-Auth (wie freeze-odds-io). Schreibt Quoten -> nicht öffentlich.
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
    // 1) Events der WM-Liga (zum Entdecken/Aktualisieren des Mappings). Der
    //    /events-Listen-Endpunkt liefert nicht immer alle Spiele – wir verlassen
    //    uns daher NICHT allein darauf, sondern ergänzen unten mit dem bereits
    //    gespeicherten Mapping (api_match_map). So funktioniert der Import auch,
    //    wenn /events leer zurückkommt.
    const evRes = await fetch(`${BASE}/events?apiKey=${key}&sport=football&league=${LEAGUE}`);
    if (!evRes.ok) {
      return Response.json({ ok: false, stage: "events", body: (await evRes.text()).slice(0, 300) }, { status: 502 });
    }
    const events = (await evRes.json()) as EventRow[];

    // 2) Unsere Spiele, eingefrorene und das gespeicherte Mapping laden.
    const { data: matchRows } = await supabase.from("matches").select("id, home_team, away_team, kickoff");
    const { data: frozenRows } = await supabase.from("odds").select("match_id").eq("frozen", true);
    const { data: storedMap } = await supabase.from("api_match_map").select("match_id, odds_io_event_id");
    const frozen = new Set((frozenRows ?? []).map((r) => r.match_id));
    const matchById = new Map((matchRows ?? []).map((m) => [m.id, m]));

    const index = new Map<string, string>();
    for (const m of matchRows ?? []) index.set(`${teamKey(m.home_team)}|${teamKey(m.away_team)}`, m.id);

    // 3) Events -> Spiele mappen (frische Mappings persistieren), dann mit den
    //    gespeicherten Mappings auffüllen (für Spiele, die /events gerade nicht listet).
    type Target = { matchId: string; eventId: string; home: string; away: string };
    const targetByMatch = new Map<string, Target>();
    const mapRows: { match_id: string; odds_io_event_id: string }[] = [];
    const unmatched: string[] = [];
    for (const ev of events) {
      const matchId = index.get(`${teamKey(ev.home)}|${teamKey(ev.away)}`);
      if (!matchId) { unmatched.push(`${ev.home} - ${ev.away}`); continue; }
      mapRows.push({ match_id: matchId, odds_io_event_id: String(ev.id) });
      targetByMatch.set(matchId, { matchId, eventId: String(ev.id), home: ev.home, away: ev.away });
    }
    if (mapRows.length) {
      const { error } = await supabase.from("api_match_map").upsert(mapRows, { onConflict: "match_id" });
      if (error) return Response.json({ ok: false, stage: "map", error: error.message }, { status: 500 });
    }
    for (const r of storedMap ?? []) {
      if (targetByMatch.has(r.match_id)) continue;
      const m = matchById.get(r.match_id);
      if (!m) continue;
      targetByMatch.set(r.match_id, {
        matchId: r.match_id,
        eventId: String(r.odds_io_event_id),
        home: m.home_team,
        away: m.away_team,
      });
    }

    // 4) Quoten via /odds/multi (10 Events/Call). Übersprungen werden:
    //    - eingefrorene Spiele (frozen=true)
    //    - bereits angepfiffene Spiele (kickoff <= jetzt): NIE Live-Quoten über die
    //      gefrorenen Vor-Anpfiff-Quoten schreiben. Sonst kann eine im Spiel gefallene
    //      Quote gewertet werden (Incident Schweiz–Algerien: 1x2 wurde 77 Min nach
    //      Anpfiff mit dem Live-Wert 1,04 überschrieben statt der Vor-Anpfiff-Quote).
    const nowMs = Date.now();
    const targets = [...targetByMatch.values()].filter((t) => {
      if (frozen.has(t.matchId)) return false;
      const ko = matchById.get(t.matchId)?.kickoff;
      if (ko && new Date(ko).getTime() <= nowMs) return false;
      return true;
    });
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
        oddsRows.push(...parseMarkets(t.matchId, markets, t.home, t.away, false));
      }
    }

    // 5) Handicap-Linien spiegeln: für Matches mit FRISCHEN handicap-Zeilen die
    //    alten, nicht-frozen Linien löschen (sonst bleiben vom Buchmacher entfernte
    //    Linien als Leichen liegen). Tipp-Schutz: Linien, auf die schon getippt wurde,
    //    werden NIE gelöscht (sonst verlöre der Tipp seine Quote-Basis -> 0 Punkte).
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

    // 6) Quoten schreiben (frozen=false). Frische Linien werden (neu) eingefügt;
    //    geschützte, noch im Feed vorhandene Linien per onConflict aktualisiert.
    if (oddsRows.length) {
      const { error } = await supabase.from("odds").upsert(oddsRows, { onConflict: "match_id,bet_type,outcome,handicap_line" });
      if (error) return Response.json({ ok: false, stage: "odds", error: error.message }, { status: 500 });
    }

    const byType: Record<string, number> = {};
    for (const r of oddsRows) byType[r.bet_type] = (byType[r.bet_type] ?? 0) + 1;

    return Response.json({
      ok: true,
      events: events.length,
      mapped: mapRows.length,
      targets: targets.length,
      oddsRowsWritten: oddsRows.length,
      byType,
      lastOddsHttp,
      unmatchedCount: unmatched.length,
      unmatched: unmatched.slice(0, 60),
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
