// Datenzugriffs-Schicht (Repository-Pattern).
//
// Pages und Server Actions sprechen NUR mit diesem Interface. Dahinter steckt
// je nach Build-Modus
//   * SupabaseRepository – Produktion: anon key + User-Session, RLS erzwingt
//                          Tipp-Anonymität, Punkte kommen aus SQL-Funktionen
//   * DemoRepository     – Portfolio-Demo: pseudonymisierter Snapshot, alles
//                          auf den simulierten Zeitpunkt zugeschnitten
// Die UI ist dadurch in beiden Modi identisch.

import type {
  BetRow,
  BetType,
  LeaderboardPeriod,
  LeaderboardRow,
  MatchRow,
  MatchStage,
  MatchStatus,
  MoneyBalanceRow,
  MoneyTimelineRow,
  OddsRow,
  Outcome,
  SpecialBetRow,
  TrendRow,
} from "@/lib/types";

export type Viewer = {
  id: string;
  name: string;
  isAdmin: boolean;
};

/** Tipp inkl. Spielername – so, wie ihn der Betrachter sehen darf. */
export type VisibleBetRow = BetRow & { player_name: string };

export type VisibleSpecialPick = {
  special_bet_id: string;
  player_id: string;
  name: string;
  pick: string | string[];
  points_awarded: number | null;
};

export type PlayerTipMatch = {
  home_team: string;
  away_team: string;
  home_team_code: string | null;
  away_team_code: string | null;
  kickoff: string;
  stage: MatchStage;
  status: MatchStatus;
  result: Outcome | null;
  home_score: number | null;
  away_score: number | null;
};

export type PlayerTip = {
  id: string;
  bet_type: BetType;
  pick: Outcome;
  handicap_line: number | null;
  points_awarded: number | null;
  match: PlayerTipMatch;
};

export type BetInput = {
  match_id: string;
  bet_type: BetType;
  pick: Outcome;
  handicap_line: number | null;
};

export type WriteResult = { ok: true } | { ok: false; error: string };

export interface TippRepository {
  /** null = nicht angemeldet (nur Produktion). */
  getViewer(): Promise<Viewer | null>;

  listMatches(): Promise<MatchRow[]>;
  listOdds(): Promise<OddsRow[]>;
  /** Eigene Tipps immer, fremde erst ab Anpfiff (Anonymität). */
  listVisibleBets(): Promise<VisibleBetRow[]>;

  getLeaderboard(period: LeaderboardPeriod): Promise<LeaderboardRow[]>;
  getTrend(period: LeaderboardPeriod): Promise<TrendRow[]>;
  getMoneyBalance(): Promise<MoneyBalanceRow[]>;
  getMoneyTimeline(): Promise<MoneyTimelineRow[]>;

  listSpecials(): Promise<SpecialBetRow[]>;
  /** Eigene Picks immer, fremde erst ab Abgabeschluss. */
  listVisibleSpecialPicks(): Promise<VisibleSpecialPick[]>;

  /** Bereits angepfiffene Tipps eines Spielers (neueste zuerst). */
  getPlayerTips(playerId: string): Promise<PlayerTip[]>;

  saveBet(input: BetInput): Promise<WriteResult>;
  deleteBet(matchId: string): Promise<WriteResult>;
  saveSpecialPick(specialBetId: string, pick: string | string[]): Promise<WriteResult>;
}
