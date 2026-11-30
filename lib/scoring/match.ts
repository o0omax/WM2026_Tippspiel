// Punkteberechnung für Spiel-Tipps – reine Funktion, 1:1-Port von
// public.award_points_for_match (supabase/migrations/0027_handicap_lines.sql).
//
// In Produktion rechnet Postgres (Cron nach Abpfiff). Diese TS-Variante wird
// im Demo-Modus für die Tipps des Besuchers genutzt und per Test gegen die
// von der DB vergebenen Punkte abgeglichen (lib/scoring/__tests__).

import type { BetType, MatchRow, OddsRow, Outcome } from "@/lib/types";

export type ScorableBet = {
  bet_type: BetType;
  pick: Outcome;
  handicap_line: number | null;
};

type ScorableMatch = Pick<
  MatchRow,
  "status" | "result" | "home_score" | "away_score" | "multiplier"
>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Punkterelevante Quote: gleiche Wettart/Ausgang (+ Linie bei Handicap), gefrorene bevorzugt. */
export function relevantOdd(
  odds: readonly OddsRow[],
  bet: ScorableBet,
): OddsRow | null {
  const matching = odds.filter(
    (o) =>
      o.bet_type === bet.bet_type &&
      o.outcome === bet.pick &&
      (bet.bet_type !== "handicap" && bet.bet_type !== "euro_handicap"
        ? true
        : Number(o.handicap_line) === Number(bet.handicap_line)),
  );
  return matching.find((o) => o.frozen) ?? matching[0] ?? null;
}

/** Gewinnender Ausgang eines Handicaps aus Heim-Sicht; null = Push (nur asiatisch). */
function handicapWinner(
  margin: number,
  line: number,
  european: boolean,
): Outcome | null {
  const adj = margin + line;
  if (adj > 0) return "1";
  if (adj < 0) return "2";
  return european ? "X" : null;
}

/**
 * Punkte eines Tipps für ein Spiel. null = (noch) nicht wertbar, weil das
 * Spiel nicht beendet ist; sonst Quote × K.-o.-Faktor oder 0.
 */
export function scoreMatchBet(
  match: ScorableMatch,
  odds: readonly OddsRow[],
  bet: ScorableBet,
): number | null {
  if (match.status !== "finished" || match.result === null) return null;

  const odd = relevantOdd(odds, bet);
  if (!odd) return 0;
  const win = () => round2(Number(odd.value) * Number(match.multiplier));
  const hasScore = match.home_score !== null && match.away_score !== null;
  const margin = hasScore ? match.home_score! - match.away_score! : 0;
  const goals = hasScore ? match.home_score! + match.away_score! : 0;
  const line = Number(bet.handicap_line ?? odd.handicap_line ?? 0);

  switch (bet.bet_type) {
    case "1x2":
      return bet.pick === match.result ? win() : 0;
    case "handicap":
    case "euro_handicap":
      if (!hasScore) return 0;
      return handicapWinner(margin, line, bet.bet_type === "euro_handicap") === bet.pick
        ? win()
        : 0;
    case "double_chance":
      return (bet.pick === "1X" && (match.result === "1" || match.result === "X")) ||
        (bet.pick === "X2" && (match.result === "X" || match.result === "2"))
        ? win()
        : 0;
    case "over_under": {
      if (!hasScore) return 0;
      const ou = Number(odd.handicap_line ?? 2.5);
      return (bet.pick === "over" && goals > ou) || (bet.pick === "under" && goals < ou)
        ? win()
        : 0;
    }
    case "btts":
      if (!hasScore) return 0;
      return (bet.pick === "yes" && match.home_score! > 0 && match.away_score! > 0) ||
        (bet.pick === "no" && (match.home_score === 0 || match.away_score === 0))
        ? win()
        : 0;
  }
}
