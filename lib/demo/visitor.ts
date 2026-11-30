// Tipps des Demo-Besuchers – leben ausschließlich in Cookies seines Browsers.
// Es gibt keine Verbindung zu Supabase; nichts verlässt die Demo-Instanz.
//
// Warum Cookies statt localStorage? Der Server muss die Besucher-Tipps beim
// Rendern kennen (Tabelle zum simulierten Zeitpunkt inkl. "Du"). Mit
// localStorage würde der Server ohne sie rendern und der Client danach
// umspringen (Flackern bzw. Hydration-Mismatch). Cookies halten SSR und Client
// konsistent – und bleiben trotzdem rein lokal beim Besucher.
//
// Format (kompakt, < 4 KB auch bei allen 104 Spielen):
//   demo_bets     = "m001_s_1_~m002_h_2_-1.5"   (match _ typ _ pick _ linie)
//   demo_specials = URI-codiertes JSON { "s01": "Mexico", "s13": ["France", …] }

import type { BetType, Outcome } from "@/lib/types";

export const DEMO_BETS_COOKIE = "demo_bets";
export const DEMO_SPECIALS_COOKIE = "demo_specials";

export const VISITOR_ID = "demo-visitor";
export const VISITOR_NAME = "Du (Demo)";

export type VisitorBet = {
  match_id: string;
  bet_type: Extract<BetType, "1x2" | "handicap">;
  pick: Outcome;
  handicap_line: number | null;
};

export type VisitorSpecials = Record<string, string | string[]>;

const TYPE_CODE = { "1x2": "s", handicap: "h" } as const;
const CODE_TYPE: Record<string, VisitorBet["bet_type"]> = { s: "1x2", h: "handicap" };
const VALID_PICKS: Record<VisitorBet["bet_type"], readonly Outcome[]> = {
  "1x2": ["1", "X", "2"],
  handicap: ["1", "2"],
};

export function encodeVisitorBets(bets: readonly VisitorBet[]): string {
  return bets
    .map((b) => [b.match_id, TYPE_CODE[b.bet_type], b.pick, b.handicap_line ?? ""].join("_"))
    .join("~");
}

/** Robust parsen: alles Unplausible wird verworfen (Cookie ist Nutzereingabe). */
export function decodeVisitorBets(value: string | undefined): VisitorBet[] {
  if (!value) return [];
  const out = new Map<string, VisitorBet>();
  for (const entry of value.split("~")) {
    const [matchId, code, pick, lineRaw] = entry.split("_");
    const betType = CODE_TYPE[code ?? ""];
    if (!matchId || !/^m\d{3}$/.test(matchId) || !betType) continue;
    if (!VALID_PICKS[betType].includes(pick as Outcome)) continue;
    const line = lineRaw ? Number(lineRaw) : null;
    if (betType === "handicap" && (line === null || !Number.isFinite(line))) continue;
    out.set(matchId, {
      match_id: matchId,
      bet_type: betType,
      pick: pick as Outcome,
      handicap_line: betType === "handicap" ? line : null,
    });
  }
  return [...out.values()];
}

export function encodeVisitorSpecials(picks: VisitorSpecials): string {
  return encodeURIComponent(JSON.stringify(picks));
}

export function decodeVisitorSpecials(value: string | undefined): VisitorSpecials {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(value));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: VisitorSpecials = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^s\d{2}$/.test(k)) continue;
      if (typeof v === "string") out[k] = v;
      else if (Array.isArray(v) && v.every((x) => typeof x === "string")) out[k] = v as string[];
    }
    return out;
  } catch {
    return {};
  }
}
