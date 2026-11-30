// Geteilte DB-Typen (handgepflegt, passend zu supabase/migrations/0001_schema.sql).
// Bewusst kein `any`.

export type BetType =
  | "1x2"
  | "handicap"
  | "euro_handicap"
  | "double_chance"
  | "over_under"
  | "btts";
export type Outcome =
  | "1"
  | "X"
  | "2"
  | "1X"
  | "X2"
  | "over"
  | "under"
  | "yes"
  | "no";
export type MatchStage =
  | "group"
  | "round_of_32"
  | "round_of_16"
  | "quarter_final"
  | "semi_final"
  | "third_place"
  | "final";
export type MatchStatus = "scheduled" | "live" | "finished";

export interface MatchRow {
  id: string;
  home_team: string;
  away_team: string;
  home_team_code: string | null; // ISO2 für Flagge
  away_team_code: string | null;
  kickoff: string; // ISO
  stage: MatchStage;
  group_label: string | null;
  multiplier: number;
  status: MatchStatus;
  result: Outcome | null;
  home_score: number | null;
  away_score: number | null;
  venue: string | null;
  venue_tz: string | null;
}

export interface OddsRow {
  id: string;
  match_id: string;
  bet_type: BetType;
  outcome: Outcome;
  value: number;
  handicap_line: number | null;
  frozen: boolean;
}

export interface BetRow {
  id: string;
  player_id: string;
  match_id: string;
  bet_type: BetType;
  pick: Outcome;
  handicap_line: number | null; // gewählte Linie bei (euro_)handicap, sonst null
  points_awarded: number | null;
  locked: boolean;
}

// bets join players(name)
export interface VisibleBet {
  player_id: string;
  player_name: string;
  bet_type: BetType;
  pick: Outcome;
  handicap_line: number | null;
  points: number | null;
}

// Rückgabe von public.get_leaderboard(stage_filter)
export interface LeaderboardRow {
  player_id: string;
  name: string;
  standard_points: number;
  standard_count: number; // abgegebene (gewertete) Standard-Tipps
  handicap_points: number;
  handicap_count: number; // abgegebene (gewertete) Handicap-Tipps
  special_points: number;
  correct_tips: number; // erfolgreiche Tipps gesamt (Spiele + Sonderwetten)
  correct_games: number; // erfolgreiche Spiel-Tipps (Trefferquoten-Zähler)
  total_tips: number; // gewertete Spiel-Tipps gesamt (Trefferquoten-Nenner)
  highest_hit_odd: number; // höchste getroffene Einzelquote
  highest_hit_home: string | null; // Spiel + Tipp zum besten Treffer
  highest_hit_away: string | null;
  highest_hit_pick: Outcome | null;
  highest_hit_bet_type: BetType | null;
  highest_hit_line: number | null;
  total_points: number;
}

// Zeitraum-Filter (Phasen-Tabs) – Parameter für get_leaderboard.
export type LeaderboardPeriod = "all" | "group" | "ko";

// Sortier-/Wertungsmodus der Spezial-Tabellen (rein clientseitig berechnet).
export type LeaderboardSort =
  | "total" // Gesamtpunkte (absolut)
  | "hcp_avg" // Handicap-Spezialist: Ø Punkte pro HC-Tipp
  | "std_avg" // Klassisch-Experte: Ø Punkte pro Std-Tipp
  | "hit_rate" // Scharfschütze: Trefferquote in %
  | "risk" // Risiko-Meister: höchste getroffene Quote
  | "most_correct"; // Treffersammler: meiste richtige Tipps (absolut)

// Platzierungs-Trend der letzten 5 gewerteten Spiele (links = älter).
export type TrendDir = "up" | "down" | "equal";

// Rückgabe von public.get_leaderboard_trend()
export interface TrendRow {
  player_id: string;
  trend: TrendDir[];
}

// Aktive Sonderwetten-Typen. Die Spieler-Langzeitwetten (top_scorer,
// top_assists, golden_glove, golden_ball) wurden entfernt; der DB-Enum kennt
// die Werte ggf. noch, im Code/UI werden sie nicht mehr genutzt.
export type SpecialBetType =
  | "winner"
  | "semifinalists"
  | "team_progress"
  | "group_winner";

export interface SpecialBetOption {
  key: string;
  label: string;
}

export interface SpecialBetRow {
  id: string;
  type: SpecialBetType;
  title: string;
  options: SpecialBetOption[];
  odds: Record<string, number>;
  lock_at: string; // ISO
  frozen: boolean;
  resolved_outcome: string | string[] | null;
}

export interface SpecialBetPickRow {
  id: string;
  player_id: string;
  special_bet_id: string;
  pick: string | string[];
  odds_snapshot: Record<string, number> | null; // Quoten zum Tippzeitpunkt
  points_awarded: number | null;
}

// Rückgabe von public.get_money_balance() – Wett-Kassen-Simulation.
// Alle roh, ohne K.-o.-Multiplikatoren. "return" = Rückfluss (Σ Quoten der
// Treffer); Netto/Einsatz-Rechnung passiert clientseitig je gewähltem Einsatz.
export interface MoneyBalanceRow {
  player_id: string;
  name: string;
  game_staked: number; // gewertete Spiel-Tipps
  game_return: number; // Σ roher Quoten der getroffenen Spiel-Tipps
  game_won: number;
  special_staked: number; // gewertete Sonderwetten
  special_return: number;
  special_won: number;
  best_odd: number; // höchste getroffene rohe Einzelquote
}

// Rückgabe von public.get_money_timeline() – ein Datensatz je Spiel-Tipp.
export interface MoneyTimelineRow {
  player_id: string;
  name: string;
  kickoff: string; // ISO
  won: boolean;
  odd: number; // rohe Quote bei Treffer, sonst 0
}
