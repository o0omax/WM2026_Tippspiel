// Abgleich: TS-Scoring (Demo-Modus) == SQL-Scoring (Produktion).
//
// Der Snapshot enthält die von Postgres vergebenen Punkte UND die Ergebnisse
// der SQL-Tabellenfunktionen zum Turnierende. Stimmt die TS-Portierung, muss
// sie aus denselben Rohdaten exakt dieselben Zahlen erzeugen.

import { describe, expect, it } from "vitest";
import { snapshot } from "@/lib/demo/snapshot";
import { scoreMatchBet } from "@/lib/scoring/match";
import { scoreSpecialPick } from "@/lib/scoring/special";
import { buildLeaderboard, buildMoneyBalance, type ScoringInput } from "@/lib/scoring/aggregate";
import type { OddsRow } from "@/lib/types";

const round2 = (n: number) => Math.round(n * 100) / 100;

const odds: OddsRow[] = snapshot.odds.map((o, i) => ({ ...o, id: String(i) }));
const oddsByMatch = new Map<string, OddsRow[]>();
for (const o of odds) oddsByMatch.set(o.match_id, [...(oddsByMatch.get(o.match_id) ?? []), o]);
const matchById = new Map(snapshot.matches.map((m) => [m.id, m]));
const specialById = new Map(snapshot.specials.map((s) => [s.id, s]));

describe("scoreMatchBet", () => {
  it("vergibt für jeden echten Tipp exakt die DB-Punkte", () => {
    const mismatches = snapshot.bets.filter((b) => {
      const m = matchById.get(b.match_id)!;
      return scoreMatchBet(m, oddsByMatch.get(m.id) ?? [], b) !== b.points_awarded;
    });
    expect(snapshot.bets.length).toBeGreaterThan(1000);
    expect(mismatches).toEqual([]);
  });

  it("wertet nicht beendete Spiele nicht", () => {
    const m = { ...snapshot.matches[0], status: "live" as const, result: null };
    expect(scoreMatchBet(m, [], { bet_type: "1x2", pick: "1", handicap_line: null })).toBeNull();
  });

  it("asiatisches Handicap: Push bei exakter Linie, sonst Quote × Faktor", () => {
    const base = { status: "finished" as const, result: "1" as const, multiplier: 10 };
    const hc: OddsRow[] = [
      { id: "a", match_id: "x", bet_type: "handicap", outcome: "1", value: 1.9, handicap_line: -1, frozen: true },
      { id: "b", match_id: "x", bet_type: "handicap", outcome: "2", value: 1.9, handicap_line: -1, frozen: true },
    ];
    const bet1 = { bet_type: "handicap" as const, pick: "1" as const, handicap_line: -1 };
    const bet2 = { ...bet1, pick: "2" as const };
    expect(scoreMatchBet({ ...base, home_score: 2, away_score: 1 }, hc, bet1)).toBe(0); // Push
    expect(scoreMatchBet({ ...base, home_score: 3, away_score: 1 }, hc, bet1)).toBe(19);
    expect(scoreMatchBet({ ...base, home_score: 1, away_score: 1 }, hc, bet2)).toBe(19);
  });
});

describe("scoreSpecialPick", () => {
  it("vergibt für jeden Sonder-Tipp exakt die DB-Punkte", () => {
    const mismatches = snapshot.specialPicks.filter(
      (p) =>
        scoreSpecialPick(specialById.get(p.special_bet_id)!, p.pick, p.odds_snapshot) !==
        p.points_awarded,
    );
    expect(mismatches).toEqual([]);
  });
});

describe("Aggregation == SQL-Funktionen", () => {
  const input: ScoringInput = {
    players: snapshot.players,
    matches: snapshot.matches,
    bets: snapshot.bets,
    specials: snapshot.specials,
    specialPicks: snapshot.specialPicks,
  };

  for (const period of ["all", "group", "ko"] as const) {
    it(`get_leaderboard(${period})`, () => {
      const ours = buildLeaderboard(input, period).map((r) => ({
        player_id: r.player_id,
        total_points: r.total_points,
        standard_points: r.standard_points,
        handicap_points: r.handicap_points,
        special_points: r.special_points,
        correct_tips: r.correct_tips,
        total_tips: r.total_tips,
        highest_hit_odd: r.highest_hit_odd,
      }));
      const ref = snapshot.reference[`leaderboard_${period}`].map((r) => ({
        ...r,
        highest_hit_odd: round2(r.highest_hit_odd),
      }));
      // Reihenfolge = Platzierung -> muss ebenfalls identisch sein.
      expect(ours).toEqual(ref);
    });
  }

  it("get_money_balance()", () => {
    const byId = (a: { player_id: string }, b: { player_id: string }) =>
      a.player_id.localeCompare(b.player_id);
    const ours = buildMoneyBalance(input)
      .map((r) => ({
        player_id: r.player_id,
        game_staked: r.game_staked,
        game_return: r.game_return,
        special_staked: r.special_staked,
        special_return: r.special_return,
      }))
      .sort(byId);
    const ref = snapshot.reference.money_balance
      .map((r) => ({
        ...r,
        game_return: round2(r.game_return),
        special_return: round2(r.special_return),
      }))
      .sort(byId);
    expect(ours).toEqual(ref);
  });
});
