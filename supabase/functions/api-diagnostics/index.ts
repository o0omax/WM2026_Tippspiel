// Phase 4b – Diagnose the-odds-api.com: Key gültig? WM-Sport vorhanden?
// Gibt es h2h (1x2) UND spreads (Handicap) für die WM? Quota-Verbrauch?
// Gibt NUR eine Zusammenfassung zurück – niemals den Key.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { rejectUnlessCron } from "../_shared/auth.ts";

const BASE = "https://api.the-odds-api.com/v4";

Deno.serve(async (req) => {
  const denied = rejectUnlessCron(req);
  if (denied) return denied;
  const key = Deno.env.get("ODDS_API_KEY");
  const out: Record<string, unknown> = { checkedAt: new Date().toISOString() };

  if (!key) {
    return Response.json({ ...out, error: "ODDS_API_KEY fehlt" });
  }

  // 1) Sportarten (kostet keine Quota) -> WM-Sport-Key finden + Key validieren.
  const sportsRes = await fetch(`${BASE}/sports/?apiKey=${key}`);
  if (sportsRes.status === 401) {
    return Response.json({ ...out, keyValid: false, httpStatus: 401 });
  }
  const sports = (await sportsRes.json()) as Array<Record<string, string>>;
  out.keyValid = Array.isArray(sports);

  const soccer = (Array.isArray(sports) ? sports : []).filter(
    (s) => s.group === "Soccer" || String(s.key).startsWith("soccer"),
  );
  const wc = soccer.filter(
    (s) =>
      /world cup/i.test(s.title ?? "") || String(s.key).includes("world_cup"),
  );
  out.soccerInSeasonCount = soccer.length;
  out.worldCupSports = wc.map((s) => ({ key: s.key, title: s.title }));

  // 2) Ein Odds-Call für den WM-Sport (h2h + spreads, Region EU) – Kosten 2.
  const wcKey =
    wc.find((s) => s.key === "soccer_fifa_world_cup")?.key ?? wc[0]?.key ?? null;
  out.usedSportKey = wcKey;

  if (wcKey) {
    const oddsRes = await fetch(
      `${BASE}/sports/${wcKey}/odds/?apiKey=${key}&regions=eu&markets=h2h,spreads&oddsFormat=decimal`,
    );
    out.quota = {
      remaining: oddsRes.headers.get("x-requests-remaining"),
      used: oddsRes.headers.get("x-requests-used"),
      lastCost: oddsRes.headers.get("x-requests-last"),
    };
    out.oddsHttpStatus = oddsRes.status;

    if (oddsRes.ok) {
      const events = (await oddsRes.json()) as Array<Record<string, unknown>>;
      out.eventCount = events.length;

      const marketKeys = new Set<string>();
      let withSpreads = 0;
      for (const ev of events) {
        const bms = (ev.bookmakers ?? []) as Array<Record<string, unknown>>;
        let evHasSpreads = false;
        for (const bm of bms) {
          for (const mk of (bm.markets ?? []) as Array<{ key: string }>) {
            marketKeys.add(mk.key);
            if (mk.key === "spreads") evHasSpreads = true;
          }
        }
        if (evHasSpreads) withSpreads++;
      }
      out.marketsSeen = [...marketKeys];
      out.eventsWithSpreads = withSpreads;

      const first = events[0];
      if (first) {
        out.sampleEvent = {
          home: first.home_team,
          away: first.away_team,
          commence_time: first.commence_time,
          bookmakers: ((first.bookmakers ?? []) as unknown[]).length,
        };
      }
    } else {
      out.oddsBody = await oddsRes.text();
    }
  }

  return Response.json(out, { headers: { "Content-Type": "application/json" } });
});
