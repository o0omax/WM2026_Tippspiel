// Phase 5 – Turniersieger-Quoten von the-odds-api.com (Outright "winner").
// Das ist die EINZIGE Sonderwette, die eine API liefert; alle anderen werden
// manuell/hardcoded gepflegt. Schreibt special_bets.odds für type='winner'.
// Bevorzugt Bet365, sonst Median über alle Buchmacher.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { rejectUnlessCron } from "../_shared/auth.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const BASE = "https://api.the-odds-api.com/v4";
const SPORT = "soccer_fifa_world_cup_winner";

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// the-odds-api.com-Name -> normalisierter Name unserer Optionen (Team-Namen).
const ALIAS: Record<string, string> = {
  usa: "unitedstates",
  southkorea: "southkorea",
  korearepublic: "southkorea",
  turkiye: "turkey",
  czechia: "czechrepublic",
  iran: "iran",
  iriran: "iran",
  drcongo: "democraticrepublicofthecongo",
  congodr: "democraticrepublicofthecongo",
  ivorycoast: "ivorycoast",
  cotedivoire: "ivorycoast",
  capeverde: "capeverde",
  caboverde: "capeverde",
};
const key = (name: string) => {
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

type Outcome = { name: string; price: number };
type Market = { key: string; outcomes: Outcome[] };
type Bookmaker = { key: string; markets: Market[] };
type Event = { bookmakers: Bookmaker[] };
type Option = { key: string; label: string };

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
      `${BASE}/sports/${SPORT}/odds/?apiKey=${apiKey}&regions=eu&markets=outrights&oddsFormat=decimal`,
    );
    const quota = {
      remaining: oddsRes.headers.get("x-requests-remaining"),
      lastCost: oddsRes.headers.get("x-requests-last"),
    };
    if (!oddsRes.ok) {
      return Response.json({ ok: false, quota, body: (await oddsRes.text()).slice(0, 300) }, { status: 502 });
    }
    const events = (await oddsRes.json()) as Event[];

    // Preise je Team sammeln (Bet365 bevorzugt, sonst Median).
    const prices = new Map<string, { all: number[]; bet365?: number }>();
    for (const ev of events) {
      for (const bm of ev.bookmakers ?? []) {
        for (const mk of bm.markets ?? []) {
          if (mk.key !== "outrights") continue;
          for (const o of mk.outcomes ?? []) {
            const k = key(o.name);
            const slot = prices.get(k) ?? { all: [] };
            slot.all.push(o.price);
            if (bm.key === "bet365") slot.bet365 = o.price;
            prices.set(k, slot);
          }
        }
      }
    }

    // Unsere winner-Optionen laden und Quoten zuordnen.
    const { data: winnerBet } = await supabase
      .from("special_bets")
      .select("id, options")
      .eq("type", "winner")
      .maybeSingle();
    if (!winnerBet) return Response.json({ ok: false, error: "winner-Wette nicht gefunden" }, { status: 404 });

    const odds: Record<string, number> = {};
    const matched: string[] = [];
    const unmatched: string[] = [];
    for (const opt of (winnerBet.options ?? []) as Option[]) {
      const slot = prices.get(key(opt.key));
      const price = slot ? (slot.bet365 ?? median(slot.all)) : null;
      if (price != null) { odds[opt.key] = price; matched.push(opt.key); }
      else unmatched.push(opt.key);
    }

    const { error } = await supabase
      .from("special_bets")
      .update({ odds, frozen: true })
      .eq("id", winnerBet.id);
    if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });

    return Response.json({
      ok: true,
      quota,
      teamsFromApi: prices.size,
      matched: matched.length,
      unmatchedCount: unmatched.length,
      unmatched,
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
