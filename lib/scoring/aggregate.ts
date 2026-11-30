// Tabellen-Aggregation – reine Funktionen, Port der SQL-Funktionen
//   get_leaderboard        (0037_leaderboard_risk_detail.sql)
//   get_leaderboard_trend  (0042_leaderboard_trend_perf.sql)
//   get_money_balance      (0044_money_special_per_selection.sql)
//   get_money_timeline     (0043_money_balance.sql)
//
// Eingabe sind bereits gewertete Tipps (points_awarded = null -> nicht gewertet).
// Der Demo-Modus füttert hier nur Daten "bis zum simulierten Zeitpunkt" hinein –
// dadurch ist die Tabelle exakt der Stand zu diesem Moment.

import type {
  BetType,
  LeaderboardPeriod,
  LeaderboardRow,
  MatchRow,
  MoneyBalanceRow,
  MoneyTimelineRow,
  Outcome,
  SpecialBetRow,
  TrendDir,
  TrendRow,
} from "@/lib/types";
import { toKeys } from "./special";

export type PlayerRef = { id: string; name: string };

export type ScoredBet = {
  player_id: string;
  match_id: string;
  bet_type: BetType;
  pick: Outcome;
  handicap_line: number | null;
  points_awarded: number | null;
};

export type ScoredSpecialPick = {
  player_id: string;
  special_bet_id: string;
  pick: string | string[];
  points_awarded: number | null;
};

export type ScoringInput = {
  players: readonly PlayerRef[];
  matches: readonly MatchRow[];
  bets: readonly ScoredBet[];
  specials: readonly SpecialBetRow[];
  specialPicks: readonly ScoredSpecialPick[];
};

const STANDARD_TYPES: ReadonlySet<BetType> = new Set([
  "1x2",
  "double_chance",
  "over_under",
  "btts",
]);
const HANDICAP_TYPES: ReadonlySet<BetType> = new Set(["handicap", "euro_handicap"]);

const round2 = (n: number) => Math.round(n * 100) / 100;
const byName = (a: string, b: string) => a.localeCompare(b, "de");

function inPeriod(m: MatchRow | undefined, period: LeaderboardPeriod): boolean {
  if (!m) return false;
  if (period === "all") return true;
  return period === "group" ? m.stage === "group" : m.stage !== "group";
}

function specialTotals(
  picks: readonly ScoredSpecialPick[],
): Map<string, { pts: number; correct: number }> {
  const out = new Map<string, { pts: number; correct: number }>();
  for (const p of picks) {
    if (p.points_awarded == null) continue;
    const s = out.get(p.player_id) ?? { pts: 0, correct: 0 };
    s.pts += p.points_awarded;
    if (p.points_awarded > 0) s.correct += 1;
    out.set(p.player_id, s);
  }
  return out;
}

/** Port von get_leaderboard(stage_filter). */
export function buildLeaderboard(
  input: ScoringInput,
  period: LeaderboardPeriod,
): LeaderboardRow[] {
  const matchById = new Map(input.matches.map((m) => [m.id, m]));
  const specials = period === "all" ? specialTotals(input.specialPicks) : new Map();

  const rows = input.players.map<LeaderboardRow>((p) => {
    let std = 0, stdCnt = 0, hcp = 0, hcpCnt = 0, total = 0, correct = 0;
    let best: { odd: number; match: MatchRow; bet: ScoredBet } | null = null;

    for (const b of input.bets) {
      if (b.player_id !== p.id || b.points_awarded == null) continue;
      const m = matchById.get(b.match_id);
      if (!inPeriod(m, period)) continue;
      total += 1;
      if (STANDARD_TYPES.has(b.bet_type)) {
        std += b.points_awarded;
        stdCnt += 1;
      } else if (HANDICAP_TYPES.has(b.bet_type)) {
        hcp += b.points_awarded;
        hcpCnt += 1;
      }
      if (b.points_awarded > 0) {
        correct += 1;
        const odd = m!.multiplier ? b.points_awarded / m!.multiplier : 0;
        if (!best || odd > best.odd) best = { odd, match: m!, bet: b };
      }
    }

    const sp = specials.get(p.id) ?? { pts: 0, correct: 0 };
    return {
      player_id: p.id,
      name: p.name,
      standard_points: round2(std),
      standard_count: stdCnt,
      handicap_points: round2(hcp),
      handicap_count: hcpCnt,
      special_points: round2(sp.pts),
      correct_tips: correct + sp.correct,
      correct_games: correct,
      total_tips: total,
      highest_hit_odd: best ? round2(best.odd) : 0,
      highest_hit_home: best?.match.home_team ?? null,
      highest_hit_away: best?.match.away_team ?? null,
      highest_hit_pick: best?.bet.pick ?? null,
      highest_hit_bet_type: best?.bet.bet_type ?? null,
      highest_hit_line: best?.bet.handicap_line ?? null,
      total_points: round2(std + hcp + sp.pts),
    };
  });

  return rows.sort(
    (a, b) =>
      b.total_points - a.total_points ||
      b.correct_tips - a.correct_tips ||
      byName(a.name, b.name),
  );
}

/** Port von get_leaderboard_trend(stage_filter): Platzierungs-Trend der letzten 5 beendeten Spiele. */
export function buildTrend(input: ScoringInput, period: LeaderboardPeriod): TrendRow[] {
  const finished = input.matches
    .filter((m) => m.status === "finished" && inPeriod(m, period))
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id));
  if (finished.length === 0) return [];

  const base = period === "all" ? specialTotals(input.specialPicks) : new Map();
  const perMatch = new Map<string, { pts: number; correct: number }>(); // `${player}|${match}`
  for (const b of input.bets) {
    if (b.points_awarded == null) continue;
    const k = `${b.player_id}|${b.match_id}`;
    const s = perMatch.get(k) ?? { pts: 0, correct: 0 };
    s.pts += b.points_awarded;
    if (b.points_awarded > 0) s.correct += 1;
    perMatch.set(k, s);
  }

  const cum = new Map(
    input.players.map((p) => {
      const s = base.get(p.id) ?? { pts: 0, correct: 0 };
      return [p.id, { pts: s.pts, correct: s.correct }];
    }),
  );
  const ranks: Map<string, number>[] = [];
  for (const m of finished) {
    for (const p of input.players) {
      const c = cum.get(p.id)!;
      const s = perMatch.get(`${p.id}|${m.id}`);
      if (s) {
        c.pts += s.pts;
        c.correct += s.correct;
      }
    }
    const order = [...input.players].sort((a, b) => {
      const ca = cum.get(a.id)!, cb = cum.get(b.id)!;
      return cb.pts - ca.pts || cb.correct - ca.correct || byName(a.name, b.name);
    });
    ranks.push(new Map(order.map((p, i) => [p.id, i + 1])));
  }

  return input.players.map((p) => {
    const dirs: TrendDir[] = ranks.map((r, i) => {
      const now = r.get(p.id)!;
      const prev = i === 0 ? now : ranks[i - 1].get(p.id)!;
      return now < prev ? "up" : now > prev ? "down" : "equal";
    });
    return { player_id: p.id, trend: dirs.slice(-5) };
  });
}

/** Port von get_money_balance(): Wettkasse mit rohen Quoten (ohne K.-o.-Faktor). */
export function buildMoneyBalance(input: ScoringInput): MoneyBalanceRow[] {
  const matchById = new Map(input.matches.map((m) => [m.id, m]));
  const specialById = new Map(input.specials.map((s) => [s.id, s]));

  return input.players
    .map<MoneyBalanceRow>((p) => {
      let gStaked = 0, gWon = 0, gRet = 0, gBest = 0;
      for (const b of input.bets) {
        if (b.player_id !== p.id || b.points_awarded == null) continue;
        gStaked += 1;
        if (b.points_awarded > 0) {
          const odd = b.points_awarded / (matchById.get(b.match_id)?.multiplier || 1);
          gWon += 1;
          gRet += odd;
          gBest = Math.max(gBest, odd);
        }
      }
      let sStaked = 0, sWon = 0, sRet = 0, sBest = 0;
      for (const sp of input.specialPicks) {
        if (sp.player_id !== p.id || sp.points_awarded == null) continue;
        const bet = specialById.get(sp.special_bet_id);
        const resolved = new Set(toKeys(bet?.resolved_outcome ?? null));
        for (const k of toKeys(sp.pick)) {
          sStaked += 1;
          if (resolved.has(k)) {
            const odd = Number(bet?.odds?.[k] ?? 0);
            sWon += 1;
            sRet += odd;
            sBest = Math.max(sBest, odd);
          }
        }
      }
      return {
        player_id: p.id,
        name: p.name,
        game_staked: gStaked,
        game_return: round2(gRet),
        game_won: gWon,
        special_staked: sStaked,
        special_return: round2(sRet),
        special_won: sWon,
        best_odd: round2(Math.max(gBest, sBest)),
      };
    })
    .sort((a, b) => byName(a.name, b.name));
}

/** Port von get_money_timeline(): ein Eintrag je gewertetem Spiel-Tipp, chronologisch. */
export function buildMoneyTimeline(input: ScoringInput): MoneyTimelineRow[] {
  const matchById = new Map(input.matches.map((m) => [m.id, m]));
  const nameById = new Map(input.players.map((p) => [p.id, p.name]));
  const out: MoneyTimelineRow[] = [];
  for (const b of input.bets) {
    const m = matchById.get(b.match_id);
    const name = nameById.get(b.player_id);
    if (b.points_awarded == null || !m || name === undefined) continue;
    const won = b.points_awarded > 0;
    out.push({
      player_id: b.player_id,
      name,
      kickoff: m.kickoff,
      won,
      odd: won ? b.points_awarded / (m.multiplier || 1) : 0,
    });
  }
  return out.sort((a, b) => a.kickoff.localeCompare(b.kickoff) || byName(a.name, b.name));
}
