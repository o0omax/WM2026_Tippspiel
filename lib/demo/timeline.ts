// Zeitachse des Demo-Modus: Was ist zum simulierten Zeitpunkt T bekannt?
//
// Grundregel – nichts aus der Zukunft von T darf sichtbar werden:
//   * Spiel vor Anpfiff          -> "scheduled", tippbar, Quoten sichtbar
//   * Anpfiff <= T < +2 h        -> "live", gesperrt, noch KEIN Ergebnis
//   * danach                     -> "finished", Ergebnis + Punkte
//   * K.-o.-Paarungen            -> erst sichtbar, wenn die Vorrunde komplett
//                                   gespielt ist (sonst verriete die Paarung,
//                                   wer weiterkommt)
//   * Sonderwetten               -> aufgelöst erst, wenn das Ergebnis feststand
//
// Alle Funktionen sind rein (T wird übergeben) und damit testbar.

import type { MatchRow, MatchStage, SpecialBetRow } from "@/lib/types";
import { RESULT_DELAY_MS } from "@/lib/time/constants";
import { snapshot } from "./snapshot";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const ms = (iso: string) => Date.parse(iso);

/** Vorrunde, deren Abschluss die Paarungen einer K.-o.-Runde festlegt. */
const PREVIOUS_STAGE: Partial<Record<MatchStage, MatchStage>> = {
  round_of_32: "group",
  round_of_16: "round_of_32",
  quarter_final: "round_of_16",
  semi_final: "quarter_final",
  third_place: "semi_final",
  final: "semi_final",
};

/** Zeitpunkt, ab dem alle Spiele einer Runde ein Ergebnis haben. */
const stageEndCache = new Map<MatchStage, number>();
export function stageEnd(stage: MatchStage): number {
  const cached = stageEndCache.get(stage);
  if (cached !== undefined) return cached;
  const kickoffs = snapshot.matches.filter((m) => m.stage === stage).map((m) => ms(m.kickoff));
  const end = kickoffs.length ? Math.max(...kickoffs) + RESULT_DELAY_MS : Number.POSITIVE_INFINITY;
  stageEndCache.set(stage, end);
  return end;
}

export function teamsKnownAt(stage: MatchStage, now: number): boolean {
  const prev = PREVIOUS_STAGE[stage];
  return prev === undefined || now >= stageEnd(prev);
}

export const TBD_TEAM = "Noch offen";

/** Sicht auf ein Spiel zum Zeitpunkt `now` (Ergebnis/Paarung ggf. ausgeblendet). */
export function matchAt(match: MatchRow, now: number): MatchRow {
  const kickoff = ms(match.kickoff);
  const finished = now >= kickoff + RESULT_DELAY_MS;
  const status = now < kickoff ? "scheduled" : finished ? "finished" : "live";
  const known = teamsKnownAt(match.stage, now);
  return {
    ...match,
    home_team: known ? match.home_team : TBD_TEAM,
    away_team: known ? match.away_team : TBD_TEAM,
    home_team_code: known ? match.home_team_code : null,
    away_team_code: known ? match.away_team_code : null,
    status,
    result: finished ? match.result : null,
    home_score: finished ? match.home_score : null,
    away_score: finished ? match.away_score : null,
  };
}

/** Ab wann eine Sonderwette als aufgelöst gilt. */
export function specialResolvedAt(bet: SpecialBetRow): number {
  switch (bet.type) {
    case "winner":
      return stageEnd("final");
    case "semifinalists":
      return stageEnd("quarter_final");
    case "group_winner": {
      // letztes Gruppenspiel einer der beteiligten Mannschaften
      const teams = new Set(bet.options.map((o) => o.key));
      const kickoffs = snapshot.matches
        .filter((m) => m.stage === "group" && (teams.has(m.home_team) || teams.has(m.away_team)))
        .map((m) => ms(m.kickoff));
      return kickoffs.length ? Math.max(...kickoffs) + RESULT_DELAY_MS : stageEnd("group");
    }
    case "team_progress": {
      // Ergebnis = Runde des Ausscheidens -> steht nach dieser Runde fest.
      const outcome = Array.isArray(bet.resolved_outcome)
        ? bet.resolved_outcome[0]
        : bet.resolved_outcome;
      const byOutcome: Record<string, MatchStage> = {
        group: "group",
        r32: "round_of_32",
        r16: "round_of_16",
        qf: "quarter_final",
        sf: "semi_final",
        final: "final",
        winner: "final",
      };
      return stageEnd(byOutcome[outcome ?? ""] ?? "final");
    }
  }
}

/** Sicht auf eine Sonderwette zum Zeitpunkt `now`. */
export function specialAt(bet: SpecialBetRow, now: number): SpecialBetRow {
  return now >= specialResolvedAt(bet) ? bet : { ...bet, resolved_outcome: null };
}

// --- Zeitraum + Presets für den Zeit-Switcher -------------------------------

export type TimePreset = { key: string; label: string; iso: string };

const sortedKickoffs = (stage: MatchStage) =>
  snapshot.matches
    .filter((m) => m.stage === stage)
    .map((m) => ms(m.kickoff))
    .sort((a, b) => a - b);

const firstKickoff = Math.min(...snapshot.matches.map((m) => ms(m.kickoff)));
const lastKickoff = Math.max(...snapshot.matches.map((m) => ms(m.kickoff)));

export const DEMO_RANGE = {
  min: firstKickoff - DAY,
  max: lastKickoff + RESULT_DELAY_MS + DAY,
} as const;

function buildPresets(): TimePreset[] {
  const group = sortedKickoffs("group");
  const before = (stage: MatchStage) => (sortedKickoffs(stage)[0] ?? lastKickoff) - 30 * 60 * 1000;
  const list: [string, string, number][] = [
    ["start", "Vor Anpfiff", firstKickoff - HOUR],
    ["group", "Gruppenphase", group[Math.floor(group.length / 2)] - 30 * 60 * 1000],
    ["r32", "Sechzehntelfinale", before("round_of_32")],
    ["r16", "Achtelfinale", before("round_of_16")],
    ["qf", "Viertelfinale", before("quarter_final")],
    ["sf", "Halbfinale", before("semi_final")],
    ["final", "Finale", before("final")],
    ["end", "Turnierende", lastKickoff + RESULT_DELAY_MS + HOUR],
  ];
  return list.map(([key, label, t]) => ({ key, label, iso: new Date(t).toISOString() }));
}

export const DEMO_PRESETS: readonly TimePreset[] = buildPresets();

/** Standard-Zeitpunkt für neue Besucher: mitten in der Gruppenphase. */
export const DEFAULT_DEMO_NOW = DEMO_PRESETS.find((p) => p.key === "group")!.iso;

/** Cookie-Wert -> gültiger simulierter Zeitpunkt (geklemmt, mit Fallback). */
export function resolveDemoNow(cookieValue: string | undefined): Date {
  const t = cookieValue ? Date.parse(cookieValue) : Number.NaN;
  if (Number.isNaN(t)) return new Date(DEFAULT_DEMO_NOW);
  return new Date(Math.min(DEMO_RANGE.max, Math.max(DEMO_RANGE.min, t)));
}
