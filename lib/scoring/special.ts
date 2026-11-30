// Punkteberechnung für Sonderwetten – reine Funktion, Port von
// public.award_special_bet (supabase/migrations/0041_semifinalists_flat_restore.sql).
//
//   Halbfinalisten:  < 2 Treffer -> 0,  >= 2 Treffer -> Σ Quoten der Treffer × 10
//   Alle anderen:    Σ Quoten korrekt getippter Optionen × 10
// Quote = Snapshot zum Tippzeitpunkt, sonst die gefrorene Quote der Sonderwette.

import type { SpecialBetRow } from "@/lib/types";

export const SPECIAL_FACTOR = 10;

const round2 = (n: number) => Math.round(n * 100) / 100;

export const toKeys = (v: string | string[] | null): string[] =>
  v == null ? [] : Array.isArray(v) ? v : [v];

export function scoreSpecialPick(
  bet: Pick<SpecialBetRow, "type" | "odds" | "resolved_outcome">,
  pick: string | string[],
  oddsSnapshot: Record<string, number> | null,
): number | null {
  if (bet.resolved_outcome == null) return null;
  const resolved = new Set(toKeys(bet.resolved_outcome));
  const hits = toKeys(pick).filter((k) => resolved.has(k));
  const sum = hits.reduce(
    (acc, k) => acc + Number(oddsSnapshot?.[k] ?? bet.odds?.[k] ?? 0),
    0,
  );
  if (bet.type === "semifinalists") {
    return hits.length >= 2 ? round2(sum * SPECIAL_FACTOR) : 0;
  }
  return round2(sum * SPECIAL_FACTOR);
}
