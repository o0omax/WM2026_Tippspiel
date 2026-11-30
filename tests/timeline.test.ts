// Zeitkonsistenz: Zum simulierten Zeitpunkt T darf nichts aus der Zukunft
// sichtbar sein – weder Ergebnisse, noch Punkte, noch K.-o.-Paarungen,
// noch fremde Tipps vor Anpfiff.

import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({ set: () => undefined, get: () => undefined }),
}));

import { snapshot } from "@/lib/demo/snapshot";
import {
  DEMO_PRESETS,
  DEMO_RANGE,
  TBD_TEAM,
  matchAt,
  resolveDemoNow,
  stageEnd,
} from "@/lib/demo/timeline";
import { DemoRepository } from "@/lib/data/demo-repo";
import { VISITOR_ID, decodeVisitorBets, encodeVisitorBets } from "@/lib/demo/visitor";
import { RESULT_DELAY_MS } from "@/lib/time/constants";

const preset = (key: string) => Date.parse(DEMO_PRESETS.find((p) => p.key === key)!.iso);

describe("matchAt", () => {
  const m = snapshot.matches[0];
  const k = Date.parse(m.kickoff);

  it("vor Anpfiff: offen, ohne Ergebnis", () => {
    const v = matchAt(m, k - 1);
    expect(v.status).toBe("scheduled");
    expect([v.result, v.home_score, v.away_score]).toEqual([null, null, null]);
  });
  it("während des Spiels: live, ohne Ergebnis", () => {
    const v = matchAt(m, k + 30 * 60 * 1000);
    expect(v.status).toBe("live");
    expect(v.result).toBeNull();
  });
  it("nach Abpfiff: Ergebnis sichtbar", () => {
    const v = matchAt(m, k + RESULT_DELAY_MS);
    expect(v.status).toBe("finished");
    expect(v.result).toBe(m.result);
  });
  it("K.-o.-Paarungen bleiben bis Ende der Vorrunde verdeckt", () => {
    const final = snapshot.matches.find((x) => x.stage === "final")!;
    expect(matchAt(final, stageEnd("semi_final") - 1).home_team).toBe(TBD_TEAM);
    expect(matchAt(final, stageEnd("semi_final")).home_team).toBe(final.home_team);
  });
});

describe("resolveDemoNow", () => {
  it("klemmt auf den Turnierzeitraum und fällt bei Müll auf den Default zurück", () => {
    expect(resolveDemoNow("2000-01-01T00:00:00Z").getTime()).toBe(DEMO_RANGE.min);
    expect(resolveDemoNow("2099-01-01T00:00:00Z").getTime()).toBe(DEMO_RANGE.max);
    expect(resolveDemoNow("kein-datum").getTime()).toBe(preset("group"));
  });
});

describe("Besucher-Cookie", () => {
  it("Roundtrip + verwirft manipulierte Einträge", () => {
    const bets = [
      { match_id: "m001", bet_type: "1x2" as const, pick: "X" as const, handicap_line: null },
      { match_id: "m002", bet_type: "handicap" as const, pick: "2" as const, handicap_line: -1.5 },
    ];
    expect(decodeVisitorBets(encodeVisitorBets(bets))).toEqual(bets);
    expect(decodeVisitorBets("m003_h_X_-1~evil_s_1_~m004_s_9_~m005_h_1_abc")).toEqual([]);
  });
});

describe("DemoRepository – keine Zukunfts-Leaks", () => {
  const now = preset("group");
  const repo = new DemoRepository(now, [], {});

  it("liefert Ergebnisse nur für Spiele, die zu T beendet waren", async () => {
    for (const m of await repo.listMatches()) {
      if (Date.parse(m.kickoff) + RESULT_DELAY_MS > now) expect(m.result).toBeNull();
      else expect(m.result).not.toBeNull();
    }
  });

  it("zeigt fremde Tipps erst ab Anpfiff", async () => {
    const matches = new Map((await repo.listMatches()).map((m) => [m.id, m]));
    for (const b of await repo.listVisibleBets()) {
      expect(Date.parse(matches.get(b.match_id)!.kickoff)).toBeLessThanOrEqual(now);
    }
  });

  it("verdeckt K.-o.-Paarungen und deren Quoten während der Gruppenphase", async () => {
    const ko = (await repo.listMatches()).filter((m) => m.stage !== "group");
    expect(ko.every((m) => m.home_team === TBD_TEAM)).toBe(true);
    const koIds = new Set(ko.map((m) => m.id));
    expect((await repo.listOdds()).some((o) => koIds.has(o.match_id))).toBe(false);
  });

  it("Tabelle zu T == Summe der bis T vergebenen Spiel-Punkte", async () => {
    const finished = new Set(
      snapshot.matches
        .filter((m) => Date.parse(m.kickoff) + RESULT_DELAY_MS <= now)
        .map((m) => m.id),
    );
    const expected = new Map<string, number>();
    for (const b of snapshot.bets) {
      if (finished.has(b.match_id)) {
        expected.set(b.player_id, (expected.get(b.player_id) ?? 0) + (b.points_awarded ?? 0));
      }
    }
    for (const r of await repo.getLeaderboard("all")) {
      if (r.player_id === VISITOR_ID) continue;
      expect(r.standard_points + r.handicap_points).toBeCloseTo(expected.get(r.player_id) ?? 0, 2);
      // Mitten in der Gruppenphase ist noch keine Sonderwette entschieden.
      expect(r.special_points).toBe(0);
    }
  });

  it("Turnierende reproduziert die Endtabelle der DB", async () => {
    const end = new DemoRepository(preset("end"), [], {});
    const board = (await end.getLeaderboard("all")).filter((r) => r.player_id !== VISITOR_ID);
    expect(board.map((r) => [r.player_id, r.total_points])).toEqual(
      snapshot.reference.leaderboard_all.map((r) => [r.player_id, r.total_points]),
    );
  });

  it("wertet Besucher-Tipps erst nach Abpfiff", async () => {
    const m = snapshot.matches.find((x) => Date.parse(x.kickoff) > now && x.stage === "group")!;
    const bet = { match_id: m.id, bet_type: "1x2" as const, pick: m.result!, handicap_line: null };
    const pts = async (t: number) =>
      (await new DemoRepository(t, [bet], {}).getLeaderboard("all")).find(
        (x) => x.player_id === VISITOR_ID,
      )!.standard_points;
    expect(await pts(now)).toBe(0);
    expect(await pts(Date.parse(m.kickoff) + RESULT_DELAY_MS)).toBeGreaterThan(0);
  });
});
