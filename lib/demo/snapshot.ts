// Typisierter Zugriff auf den pseudonymisierten Turnier-Snapshot
// (data/demo-snapshot.json, erzeugt von scripts/export-demo-snapshot.mjs).
//
// NUR aus Server-Code importieren (Repository, getNow). Der Snapshot enthält
// ALLE Ergebnisse – würde er ins Client-Bundle wandern, wären zukünftige
// Ergebnisse im Browser einsehbar. Client-Komponenten bekommen ausschließlich
// bereits auf den simulierten Zeitpunkt zugeschnittene Daten als Props.

import raw from "@/data/demo-snapshot.json";
import type {
  MatchRow,
  OddsRow,
  SpecialBetRow,
} from "@/lib/types";
import type { PlayerRef, ScoredBet, ScoredSpecialPick } from "@/lib/scoring/aggregate";

export type SnapshotOdds = Omit<OddsRow, "id">;

export type SnapshotSpecialPick = ScoredSpecialPick & {
  odds_snapshot: Record<string, number> | null;
};

export type ReferenceLeaderboardRow = {
  player_id: string;
  total_points: number;
  standard_points: number;
  handicap_points: number;
  special_points: number;
  correct_tips: number;
  total_tips: number;
  highest_hit_odd: number;
};

export type ReferenceMoneyRow = {
  player_id: string;
  game_staked: number;
  game_return: number;
  special_staked: number;
  special_return: number;
};

export type DemoSnapshot = {
  version: number;
  note: string;
  players: PlayerRef[];
  matches: MatchRow[];
  odds: SnapshotOdds[];
  bets: ScoredBet[];
  specials: SpecialBetRow[];
  specialPicks: SnapshotSpecialPick[];
  /** Ergebnisse der SQL-Funktionen zum Turnierende – nur für Tests. */
  reference: {
    leaderboard_all: ReferenceLeaderboardRow[];
    leaderboard_group: ReferenceLeaderboardRow[];
    leaderboard_ko: ReferenceLeaderboardRow[];
    money_balance: ReferenceMoneyRow[];
  };
};

export const snapshot = raw as unknown as DemoSnapshot;
