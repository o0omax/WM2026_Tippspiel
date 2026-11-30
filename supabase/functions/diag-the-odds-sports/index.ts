// Probe: welche WM-bezogenen Sportarten/Outrights bietet the-odds-api.com?
// Listet alle Sport-Keys (inkl. Outrights wie *_winner) gefiltert auf World Cup.
// Gibt NIE den Key zurück.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { rejectUnlessCron } from "../_shared/auth.ts";

const BASE = "https://api.the-odds-api.com/v4";

Deno.serve(async (req) => {
  const denied = rejectUnlessCron(req);
  if (denied) return denied;
  const key = Deno.env.get("ODDS_API_KEY");
  if (!key) return Response.json({ error: "ODDS_API_KEY fehlt" });

  const res = await fetch(`${BASE}/sports/?all=true&apiKey=${key}`);
  if (!res.ok) {
    return Response.json({ httpStatus: res.status, body: (await res.text()).slice(0, 300) });
  }
  const sports = (await res.json()) as Array<Record<string, unknown>>;
  const wc = (Array.isArray(sports) ? sports : []).filter((s) =>
    /world.?cup|fifa/i.test(`${s.key} ${s.title} ${s.group}`)
  );

  // Welche Märkte liefert das Winner-Outright-Event wirklich?
  const evRes = await fetch(
    `${BASE}/sports/soccer_fifa_world_cup_winner/odds/?apiKey=${key}&regions=eu&markets=outrights&oddsFormat=decimal`,
  );
  const winnerMarkets: string[] = [];
  if (evRes.ok) {
    const evs = (await evRes.json()) as Array<{ bookmakers?: Array<{ markets?: Array<{ key: string }> }> }>;
    const set = new Set<string>();
    for (const ev of evs) for (const bm of ev.bookmakers ?? []) for (const mk of bm.markets ?? []) set.add(mk.key);
    winnerMarkets.push(...set);
  }

  return Response.json({
    keyValid: Array.isArray(sports),
    totalSports: Array.isArray(sports) ? sports.length : 0,
    worldCup: wc.map((s) => ({ key: s.key, title: s.title, active: s.active, outrights: s.has_outrights })),
    winnerEventMarkets: winnerMarkets,
    winnerEventHttp: evRes.status,
  });
});
