// Phase 4b – Quoten-Import + Mapping (the-odds-api.com).
// Holt h2h (1x2) + spreads (Handicap) für die WM, verknüpft jedes Event mit
// unserem Spiel (Teamname-Matching) in api_match_map und schreibt aggregierte
// Quoten (Median über Buchmacher) in odds.
//
// WICHTIG: bereits eingefrorene Quoten (frozen=true) werden NIE überschrieben.
// Beim Import gesetzte Quoten sind frozen=false (anzeigbar, nicht punkterelevant).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { rejectUnlessCron } from "../_shared/auth.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const BASE = "https://api.the-odds-api.com/v4";
const SPORT = "soccer_fifa_world_cup";

type Outcome = { name: string; price: number; point?: number };
type Market = { key: string; outcomes: Outcome[] };
type Bookmaker = { key: string; markets: Market[] };
type Event = {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: Bookmaker[];
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// Namensvarianten the-odds-api.com -> normalisierter Name unserer Quelle.
// Hier neue Mismatches ergänzen, falls beim Import "unmatched" auftaucht.
const ALIAS: Record<string, string> = {
  usa: "unitedstates",
  bosniaherzegovina: "bosniaandherzegovina",
  drcongo: "democraticrepublicofthecongo",
};
const teamKey = (name: string) => {
  const n = norm(name);
  return ALIAS[n] ?? n;
};

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  const v = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return Math.round(v * 100) / 100;
}

Deno.serve(async (req) => {
  const denied = rejectUnlessCron(req);
  if (denied) return denied;
  const apiKey = Deno.env.get("ODDS_API_KEY");
  if (!apiKey) return Response.json({ ok: false, error: "ODDS_API_KEY fehlt" }, { status: 500 });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const oddsRes = await fetch(
      `${BASE}/sports/${SPORT}/odds/?apiKey=${apiKey}&regions=eu&markets=h2h,spreads&oddsFormat=decimal`,
    );
    const quota = {
      remaining: oddsRes.headers.get("x-requests-remaining"),
      used: oddsRes.headers.get("x-requests-used"),
      lastCost: oddsRes.headers.get("x-requests-last"),
    };
    if (!oddsRes.ok) {
      return Response.json({ ok: false, quota, body: await oddsRes.text() }, { status: 502 });
    }
    const events = (await oddsRes.json()) as Event[];

    // Unsere Spiele + bereits eingefrorene Spiele laden.
    const { data: matchRows } = await supabase
      .from("matches")
      .select("id, home_team, away_team, source_ref");
    const { data: frozenRows } = await supabase
      .from("odds")
      .select("match_id")
      .eq("frozen", true);
    const frozen = new Set((frozenRows ?? []).map((r) => r.match_id));

    const index = new Map<string, { id: string; source_ref: string | null }>();
    for (const m of matchRows ?? []) {
      index.set(`${norm(m.home_team)}|${norm(m.away_team)}`, {
        id: m.id,
        source_ref: m.source_ref,
      });
    }

    const mapRows = [];
    const oddsRows = [];
    const unmatched: string[] = [];
    let skippedFrozen = 0;

    for (const ev of events) {
      const match = index.get(`${teamKey(ev.home_team)}|${teamKey(ev.away_team)}`);
      if (!match) {
        unmatched.push(`${ev.home_team} - ${ev.away_team}`);
        continue;
      }
      mapRows.push({
        match_id: match.id,
        odds_api_event_id: ev.id,
        football_api_fixture_id: match.source_ref,
      });

      if (frozen.has(match.id)) {
        skippedFrozen++;
        continue; // eingefrorene Quoten nie überschreiben
      }

      // Aggregation über Buchmacher.
      const h: number[] = [], d: number[] = [], a: number[] = [];
      const byPoint = new Map<number, { h: number[]; a: number[] }>();
      for (const bm of ev.bookmakers ?? []) {
        for (const mk of bm.markets ?? []) {
          if (mk.key === "h2h") {
            for (const o of mk.outcomes) {
              if (o.name === ev.home_team) h.push(o.price);
              else if (o.name === ev.away_team) a.push(o.price);
              else d.push(o.price); // "Draw"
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
          { match_id: match.id, bet_type: "1x2", outcome: "1", value: mh, handicap_line: null, frozen: false },
          { match_id: match.id, bet_type: "1x2", outcome: "X", value: md, handicap_line: null, frozen: false },
          { match_id: match.id, bet_type: "1x2", outcome: "2", value: ma, handicap_line: null, frozen: false },
        );
      }

      // Haupt-Handicaplinie = die von den meisten Buchmachern angebotene.
      let bestPoint: number | null = null, bestN = 0;
      for (const [p, g] of byPoint) {
        if (g.h.length > bestN) { bestN = g.h.length; bestPoint = p; }
      }
      // Null-Linie (Draw No Bet) auslassen: in unserem Punktesystem entartet.
      if (bestPoint != null && bestPoint !== 0) {
        const g = byPoint.get(bestPoint)!;
        const hv = median(g.h), av = median(g.a);
        if (hv && av) {
          oddsRows.push(
            { match_id: match.id, bet_type: "handicap", outcome: "1", value: hv, handicap_line: bestPoint, frozen: false },
            { match_id: match.id, bet_type: "handicap", outcome: "2", value: av, handicap_line: bestPoint, frozen: false },
          );
        }
      }
    }

    if (mapRows.length) {
      const { error } = await supabase
        .from("api_match_map")
        .upsert(mapRows, { onConflict: "match_id" });
      if (error) return Response.json({ ok: false, stage: "map", error: error.message }, { status: 500 });
    }
    if (oddsRows.length) {
      const { error } = await supabase
        .from("odds")
        .upsert(oddsRows, { onConflict: "match_id,bet_type,outcome" });
      if (error) return Response.json({ ok: false, stage: "odds", error: error.message }, { status: 500 });
    }

    return Response.json({
      ok: true,
      quota,
      events: events.length,
      mapped: mapRows.length,
      oddsRowsWritten: oddsRows.length,
      skippedFrozen,
      unmatchedCount: unmatched.length,
      unmatched: unmatched.slice(0, 20),
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
