// Demo-Implementierung des Repositories: pseudonymisierter Snapshot +
// Besucher-Tipps (Cookies), alles zugeschnitten auf den simulierten Zeitpunkt.
//
// Sicherheits-/Konsistenzregel: Jede Methode liefert NUR, was zum Zeitpunkt
// `now` bekannt war. Zukünftige Ergebnisse, Paarungen oder fremde Tipps vor
// Anpfiff verlassen den Server nie (auch nicht im RSC-Payload).

import { cookies } from "next/headers";
import type {
  LeaderboardPeriod,
  MatchRow,
  OddsRow,
  SpecialBetRow,
} from "@/lib/types";
import {
  buildLeaderboard,
  buildMoneyBalance,
  buildMoneyTimeline,
  buildTrend,
  type ScoredBet,
  type ScoredSpecialPick,
  type ScoringInput,
} from "@/lib/scoring/aggregate";
import { scoreMatchBet } from "@/lib/scoring/match";
import { scoreSpecialPick, toKeys } from "@/lib/scoring/special";
import { snapshot } from "@/lib/demo/snapshot";
import { matchAt, specialAt, teamsKnownAt } from "@/lib/demo/timeline";
import {
  DEMO_BETS_COOKIE,
  DEMO_SPECIALS_COOKIE,
  VISITOR_ID,
  VISITOR_NAME,
  encodeVisitorBets,
  encodeVisitorSpecials,
  type VisitorBet,
  type VisitorSpecials,
} from "@/lib/demo/visitor";
import type {
  BetInput,
  PlayerTip,
  TippRepository,
  Viewer,
  VisibleBetRow,
  VisibleSpecialPick,
  WriteResult,
} from "./repo";

const COOKIE_OPTS = {
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 30,
};

const MAX_SEMIFINALISTS = 4;

const oddsId = (o: Omit<OddsRow, "id">) =>
  `${o.match_id}-${o.bet_type}-${o.outcome}-${o.handicap_line ?? ""}`;

type DerivedState = {
  matches: MatchRow[];
  matchById: Map<string, MatchRow>;
  odds: OddsRow[];
  oddsByMatch: Map<string, OddsRow[]>;
  bets: ScoredBet[];
  specials: SpecialBetRow[];
  picks: (ScoredSpecialPick & { odds_snapshot: Record<string, number> | null })[];
  scoring: ScoringInput;
  nameById: Map<string, string>;
};

export class DemoRepository implements TippRepository {
  private state: DerivedState | null = null;

  constructor(
    private readonly now: number,
    private readonly visitorBets: readonly VisitorBet[],
    private readonly visitorSpecials: VisitorSpecials,
  ) {}

  /** Einmal pro Request: Snapshot auf `now` projizieren und alles werten. */
  private derive(): DerivedState {
    if (this.state) return this.state;
    const now = this.now;

    const matches = snapshot.matches.map((m) => matchAt(m, now));
    const matchById = new Map(matches.map((m) => [m.id, m]));

    // Quoten erst, wenn die Paarung feststeht (vorher gab es auch real keine).
    const odds: OddsRow[] = snapshot.odds
      .filter((o) => {
        const m = matchById.get(o.match_id);
        return m !== undefined && teamsKnownAt(m.stage, now);
      })
      .map((o) => ({ ...o, id: oddsId(o) }));
    const oddsByMatch = new Map<string, OddsRow[]>();
    for (const o of odds) {
      const list = oddsByMatch.get(o.match_id) ?? [];
      list.push(o);
      oddsByMatch.set(o.match_id, list);
    }

    // Mitspieler: in der DB vergebene Punkte – aber nur für beendete Spiele.
    const playerBets: ScoredBet[] = snapshot.bets.map((b) => ({
      ...b,
      points_awarded: matchById.get(b.match_id)?.status === "finished" ? b.points_awarded : null,
    }));
    // Besucher: live mit derselben Scoring-Logik wie die DB gewertet.
    const visitorBets: ScoredBet[] = this.visitorBets.flatMap((b) => {
      const m = matchById.get(b.match_id);
      if (!m) return [];
      return [{
        player_id: VISITOR_ID,
        ...b,
        points_awarded: scoreMatchBet(m, oddsByMatch.get(m.id) ?? [], b),
      }];
    });

    const specials = snapshot.specials.map((s) => specialAt(s, now));
    const specialById = new Map(specials.map((s) => [s.id, s]));
    const playerPicks = snapshot.specialPicks.map((p) => ({
      ...p,
      points_awarded: specialById.get(p.special_bet_id)?.resolved_outcome != null ? p.points_awarded : null,
    }));
    const visitorPicks = Object.entries(this.visitorSpecials).flatMap(([id, pick]) => {
      const bet = specialById.get(id);
      if (!bet) return [];
      const snap = Object.fromEntries(
        toKeys(pick).map((k) => [k, Number(bet.odds?.[k] ?? 0)]),
      );
      return [{
        player_id: VISITOR_ID,
        special_bet_id: id,
        pick,
        odds_snapshot: snap,
        points_awarded: scoreSpecialPick(bet, pick, snap),
      }];
    });

    const players = [...snapshot.players, { id: VISITOR_ID, name: VISITOR_NAME }];
    const bets = [...playerBets, ...visitorBets];
    const picks = [...playerPicks, ...visitorPicks];

    this.state = {
      matches,
      matchById,
      odds,
      oddsByMatch,
      bets,
      specials,
      picks,
      scoring: { players, matches, bets, specials, specialPicks: picks },
      nameById: new Map(players.map((p) => [p.id, p.name])),
    };
    return this.state;
  }

  private started(matchId: string): boolean {
    const m = this.derive().matchById.get(matchId);
    return m !== undefined && Date.parse(m.kickoff) <= this.now;
  }

  // --- Lesen -----------------------------------------------------------------

  async getViewer(): Promise<Viewer> {
    return { id: VISITOR_ID, name: VISITOR_NAME, isAdmin: false };
  }

  async listMatches(): Promise<MatchRow[]> {
    return this.derive().matches;
  }

  async listOdds(): Promise<OddsRow[]> {
    return this.derive().odds;
  }

  async listVisibleBets(): Promise<VisibleBetRow[]> {
    const { bets, nameById } = this.derive();
    return bets
      .filter((b) => b.player_id === VISITOR_ID || this.started(b.match_id))
      .map((b) => ({
        ...b,
        id: `${b.player_id}-${b.match_id}`,
        locked: this.started(b.match_id),
        player_name: nameById.get(b.player_id) ?? "Spieler",
      }));
  }

  async getLeaderboard(period: LeaderboardPeriod) {
    return buildLeaderboard(this.derive().scoring, period);
  }

  async getTrend(period: LeaderboardPeriod) {
    return buildTrend(this.derive().scoring, period);
  }

  async getMoneyBalance() {
    return buildMoneyBalance(this.derive().scoring);
  }

  async getMoneyTimeline() {
    return buildMoneyTimeline(this.derive().scoring);
  }

  async listSpecials(): Promise<SpecialBetRow[]> {
    return this.derive().specials;
  }

  async listVisibleSpecialPicks(): Promise<VisibleSpecialPick[]> {
    const { picks, specials, nameById } = this.derive();
    const lockById = new Map(specials.map((s) => [s.id, Date.parse(s.lock_at)]));
    return picks
      .filter((p) => p.player_id === VISITOR_ID || (lockById.get(p.special_bet_id) ?? Infinity) <= this.now)
      .map((p) => ({
        special_bet_id: p.special_bet_id,
        player_id: p.player_id,
        name: nameById.get(p.player_id) ?? "—",
        pick: p.pick,
        points_awarded: p.points_awarded,
      }));
  }

  async getPlayerTips(playerId: string): Promise<PlayerTip[]> {
    const { bets, matchById } = this.derive();
    return bets
      .filter((b) => b.player_id === playerId && this.started(b.match_id))
      .map((b) => {
        const m = matchById.get(b.match_id)!;
        return {
          id: `${b.player_id}-${b.match_id}`,
          bet_type: b.bet_type,
          pick: b.pick,
          handicap_line: b.handicap_line,
          points_awarded: b.points_awarded,
          match: {
            home_team: m.home_team,
            away_team: m.away_team,
            home_team_code: m.home_team_code,
            away_team_code: m.away_team_code,
            kickoff: m.kickoff,
            stage: m.stage,
            status: m.status,
            result: m.result,
            home_score: m.home_score,
            away_score: m.away_score,
          },
        };
      })
      .sort((a, b) => b.match.kickoff.localeCompare(a.match.kickoff));
  }

  // --- Schreiben (nur in Server Actions aufrufen: setzt Cookies) ------------

  async saveBet(input: BetInput): Promise<WriteResult> {
    const { matchById, oddsByMatch } = this.derive();
    const m = matchById.get(input.match_id);
    if (!m || this.started(m.id) || !teamsKnownAt(m.stage, this.now)) {
      return { ok: false, error: "Spiel ist nicht (mehr) tippbar." };
    }
    if (input.bet_type !== "1x2" && input.bet_type !== "handicap") {
      return { ok: false, error: "Wettart nicht verfügbar." };
    }
    const line = input.bet_type === "handicap" ? input.handicap_line : null;
    const hasOdd = (oddsByMatch.get(m.id) ?? []).some(
      (o) =>
        o.bet_type === input.bet_type &&
        o.outcome === input.pick &&
        (line === null || Number(o.handicap_line) === Number(line)),
    );
    if (!hasOdd) return { ok: false, error: "Keine Quote für diesen Tipp." };

    const next: VisitorBet[] = [
      ...this.visitorBets.filter((b) => b.match_id !== m.id),
      { match_id: m.id, bet_type: input.bet_type, pick: input.pick, handicap_line: line },
    ];
    (await cookies()).set(DEMO_BETS_COOKIE, encodeVisitorBets(next), COOKIE_OPTS);
    return { ok: true };
  }

  async deleteBet(matchId: string): Promise<WriteResult> {
    if (this.started(matchId)) return { ok: false, error: "Spiel ist schon angepfiffen." };
    const next = this.visitorBets.filter((b) => b.match_id !== matchId);
    (await cookies()).set(DEMO_BETS_COOKIE, encodeVisitorBets(next), COOKIE_OPTS);
    return { ok: true };
  }

  async saveSpecialPick(specialBetId: string, pick: string | string[]): Promise<WriteResult> {
    const bet = this.derive().specials.find((s) => s.id === specialBetId);
    if (!bet || Date.parse(bet.lock_at) <= this.now) {
      return { ok: false, error: "Sonderwette ist geschlossen." };
    }
    const keys = toKeys(pick);
    const multi = bet.type === "semifinalists";
    const valid =
      keys.length > 0 &&
      (multi ? keys.length <= MAX_SEMIFINALISTS : keys.length === 1) &&
      new Set(keys).size === keys.length &&
      keys.every((k) => Number(bet.odds?.[k] ?? 0) > 0);
    if (!valid) return { ok: false, error: "Ungültige Auswahl." };

    const next: VisitorSpecials = { ...this.visitorSpecials, [specialBetId]: multi ? keys : keys[0] };
    (await cookies()).set(DEMO_SPECIALS_COOKIE, encodeVisitorSpecials(next), COOKIE_OPTS);
    return { ok: true };
  }
}
