// Phase 4b/2 – Quoten-Freeze. Friert ~90 Min vor Anpfiff die aktuellen Quoten
// einmalig ein (frozen=true). Wird per pg_cron (alle 30 Min) aufgerufen.
//
// Quota-schonend: holt NUR dann Quoten von the-odds-api.com (2 Credits), wenn
// im Zeitfenster tatsächlich Spiele anstehen, die noch nicht eingefroren sind.
//
// Auth: kein JWT (verify_jwt=false), stattdessen muss der Authorization-Header
// exakt dem service_role key entsprechen (den nur Cron/Server kennen).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const BASE = "https://api.the-odds-api.com/v4";
const SPORT = "soccer_fifa_world_cup";
const WINDOW_MIN = 90; // ab so vielen Minuten vor Anpfiff einfrieren
const GRACE_MIN = 15; // kleine Toleranz, falls ein Tick verpasst wurde

type Outcome = { name: string; price: number; point?: number };
type Market = { key: string; outcomes: Outcome[] };
type Event = {
  id: string;
  home_team: string;
  away_team: string;
  bookmakers: { markets: Market[] }[];
};

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  const v = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return Math.round(v * 100) / 100;
}

Deno.serve(async (req) => {
  // Cron-Auth über einen eigenen Token (kein service_role key).
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!cronSecret || req.headers.get("Authorization") !== `Bearer ${cronSecret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const apiKey = Deno.env.get("ODDS_API_KEY");
  if (!apiKey) return Response.json({ ok: false, error: "ODDS_API_KEY fehlt" }, { status: 500 });

  // DB-Zugriff über den von Supabase bereitgestellten Service-Key (umgeht RLS).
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
      .select("id, kickoff, api_match_map(odds_api_event_id)")
      .gt("kickoff", lower)
      .lte("kickoff", upper);

    const { data: frozenRows } = await supabase
      .from("odds")
      .select("match_id")
      .eq("frozen", true);
    const frozen = new Set((frozenRows ?? []).map((r) => r.match_id));

    const targets: { matchId: string; eventId: string }[] = [];
    for (const m of inWindow ?? []) {
      const mapEntry = Array.isArray(m.api_match_map)
        ? m.api_match_map[0]
        : m.api_match_map;
      const eventId = mapEntry?.odds_api_event_id ?? null;
      if (eventId && !frozen.has(m.id)) {
        targets.push({ matchId: m.id, eventId });
      }
    }

    if (targets.length === 0) {
      return Response.json({ ok: true, apiCalled: false, frozen: 0 });
    }

    // 2) Aktuelle Quoten ziehen (nur jetzt, da Spiele anstehen).
    const oddsRes = await fetch(
      `${BASE}/sports/${SPORT}/odds/?apiKey=${apiKey}&regions=eu&markets=h2h,spreads&oddsFormat=decimal`,
    );
    const quota = {
      remaining: oddsRes.headers.get("x-requests-remaining"),
      lastCost: oddsRes.headers.get("x-requests-last"),
    };
    if (!oddsRes.ok) {
      return Response.json({ ok: false, quota, body: await oddsRes.text() }, { status: 502 });
    }
    const events = (await oddsRes.json()) as Event[];
    const byId = new Map(events.map((e) => [e.id, e]));

    const oddsRows = [];
    let frozenMatches = 0;
    for (const t of targets) {
      const ev = byId.get(t.eventId);
      if (!ev) continue;

      const h: number[] = [], d: number[] = [], a: number[] = [];
      const byPoint = new Map<number, { h: number[]; a: number[] }>();
      for (const bm of ev.bookmakers ?? []) {
        for (const mk of bm.markets ?? []) {
          if (mk.key === "h2h") {
            for (const o of mk.outcomes) {
              if (o.name === ev.home_team) h.push(o.price);
              else if (o.name === ev.away_team) a.push(o.price);
              else d.push(o.price);
            }
          } else if (mk.key === "spreads") {
            const ho = mk.outcomes.find((o) => o.name === ev.home_team);
            const ao = mk.outcomes.find((o) => o.name === ev.away_team);
            if (ho?.point != null && ao) {
              const g = byPoint.get(ho.point) ?? { h: [], a: [] };
              g.h.push(ho.price);
              g.a.push(ao.price);
              byPoint.set(ho.point, g);
            }
          }
        }
      }

      const mh = median(h), md = median(d), ma = median(a);
      if (mh && md && ma) {
        oddsRows.push(
          { match_id: t.matchId, bet_type: "1x2", outcome: "1", value: mh, handicap_line: null, frozen: true },
          { match_id: t.matchId, bet_type: "1x2", outcome: "X", value: md, handicap_line: null, frozen: true },
          { match_id: t.matchId, bet_type: "1x2", outcome: "2", value: ma, handicap_line: null, frozen: true },
        );
      }
      let bestPoint: number | null = null, bestN = 0;
      for (const [p, g] of byPoint) if (g.h.length > bestN) { bestN = g.h.length; bestPoint = p; }
      // Null-Linie (Draw No Bet) auslassen.
      if (bestPoint != null && bestPoint !== 0) {
        const g = byPoint.get(bestPoint)!;
        const hv = median(g.h), av = median(g.a);
        if (hv && av) {
          oddsRows.push(
            { match_id: t.matchId, bet_type: "handicap", outcome: "1", value: hv, handicap_line: bestPoint, frozen: true },
            { match_id: t.matchId, bet_type: "handicap", outcome: "2", value: av, handicap_line: bestPoint, frozen: true },
          );
        }
      }
      frozenMatches++;
    }

    if (oddsRows.length) {
      const { error } = await supabase
        .from("odds")
        .upsert(oddsRows, { onConflict: "match_id,bet_type,outcome" });
      if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
    }

    return Response.json({
      ok: true,
      apiCalled: true,
      quota,
      candidates: targets.length,
      frozenMatches,
      oddsRowsWritten: oddsRows.length,
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
