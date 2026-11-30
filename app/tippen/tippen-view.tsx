"use client";

import { useState } from "react";
import type { BetRow, MatchRow, MatchStage, OddsRow, VisibleBet } from "@/lib/types";
import { STAGE_LABEL, dayKey, fmtDayLabel } from "@/lib/format";
import { useNow } from "@/lib/time/now-context";
import { MatchAccordion } from "./match-accordion";
import { MatchCard } from "./match-card";

export type CardModel = {
  match: MatchRow;
  odds: OddsRow[];
  myBet: BetRow | null;
  visibleBets: VisibleBet[];
  started: boolean;
};

type Group = {
  key: string;
  label: string;
  sub?: string;
  flags?: (string | null)[];
  sort: string;
  cards: CardModel[];
};

const STAGE_ORDER: Record<MatchStage, number> = {
  group: 0,
  round_of_32: 1,
  round_of_16: 2,
  quarter_final: 3,
  semi_final: 4,
  third_place: 5,
  final: 6,
};

function groupByGroup(cards: CardModel[]): Group[] {
  const map = new Map<string, Group>();
  for (const c of cards) {
    const m = c.match;
    const key =
      m.stage === "group" ? `group-${m.group_label ?? "?"}` : `stage-${m.stage}`;
    const label =
      m.stage === "group"
        ? `Gruppe ${m.group_label ?? "?"}`
        : STAGE_LABEL[m.stage];
    const sort =
      m.stage === "group"
        ? `0-${m.group_label ?? "z"}`
        : `${STAGE_ORDER[m.stage]}`;
    if (!map.has(key)) map.set(key, { key, label, sort, cards: [] });
    map.get(key)!.cards.push(c);
  }
  // Bei Gruppen-Gruppen die Flaggen der beteiligten Teams sammeln (dedupliziert).
  for (const g of map.values()) {
    if (!g.key.startsWith("group-")) continue;
    const seen = new Set<string>();
    const codes: (string | null)[] = [];
    for (const c of g.cards) {
      for (const code of [c.match.home_team_code, c.match.away_team_code]) {
        if (code && !seen.has(code)) {
          seen.add(code);
          codes.push(code);
        }
      }
    }
    g.flags = codes;
  }
  return [...map.values()].sort((a, b) => a.sort.localeCompare(b.sort));
}

function groupByDay(cards: CardModel[]): Group[] {
  const map = new Map<string, Group>();
  for (const c of cards) {
    // Tages-Schlüssel in der festen App-Zeitzone (SSR == Client).
    const key = dayKey(c.match.kickoff); // YYYY-MM-DD
    const label = fmtDayLabel(c.match.kickoff);
    if (!map.has(key)) map.set(key, { key, label, sort: key, cards: [] });
    map.get(key)!.cards.push(c);
  }
  // Phase(n) des Tages neben das Datum schreiben (Gruppenphase, Achtelfinale …).
  for (const g of map.values()) {
    const stages = [...new Set(g.cards.map((c) => c.match.stage))].sort(
      (a, b) => STAGE_ORDER[a] - STAGE_ORDER[b],
    );
    g.sub = [...new Set(stages.map((s) => STAGE_LABEL[s]))].join(" · ");
  }
  return [...map.values()].sort((a, b) => a.sort.localeCompare(b.sort));
}

export function TippenView({ cards }: { cards: CardModel[] }) {
  const [mode, setMode] = useState<"day" | "group">("day");
  const [onlyUpcoming, setOnlyUpcoming] = useState(false);

  // Optional nur Spiele der letzten 24 Stunden und alle kommenden Spiele.
  // Zentrale Zeitquelle statt Date.now(): gleicher Wert auf Server + Client.
  const cutoff = useNow() - 24 * 60 * 60 * 1000;
  const shown = onlyUpcoming
    ? cards.filter((c) => new Date(c.match.kickoff).getTime() >= cutoff)
    : cards;
  const groups = mode === "group" ? groupByGroup(shown) : groupByDay(shown);
  // Erste Gruppe mit offenem Spiel automatisch aufklappen.
  const firstOpen = groups.findIndex((g) => g.cards.some((c) => !c.started));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-white/5 p-0.5 text-sm">
          <button
            type="button"
            onClick={() => setMode("day")}
            className={`rounded-md px-3 py-1 font-medium transition ${
              mode === "day" ? "bg-orange-600 text-white" : "text-slate-400"
            }`}
          >
            Nach Tag
          </button>
          <button
            type="button"
            onClick={() => setMode("group")}
            className={`rounded-md px-3 py-1 font-medium transition ${
              mode === "group" ? "bg-orange-600 text-white" : "text-slate-400"
            }`}
          >
            Nach Gruppe
          </button>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={onlyUpcoming}
            onChange={(e) => setOnlyUpcoming(e.target.checked)}
            className="h-4 w-4 accent-orange-600"
          />
          Letzte 24 Stunden &amp; kommende Spiele
        </label>
      </div>

      <div className="flex flex-col gap-3">
        {groups.map((g, i) => (
          <MatchAccordion
            key={`${mode}-${g.key}`}
            label={g.label}
            sub={g.sub}
            flags={g.flags}
            count={g.cards.length}
            defaultOpen={i === firstOpen}
          >
            <div className="flex flex-col gap-3 pt-3">
              {g.cards.map((c) => (
                <MatchCard
                  key={c.match.id}
                  match={c.match}
                  odds={c.odds}
                  myBet={c.myBet}
                  visibleBets={c.visibleBets}
                  started={c.started}
                />
              ))}
            </div>
          </MatchAccordion>
        ))}
        {groups.length === 0 && (
          <p className="text-sm text-slate-400">
            {onlyUpcoming
              ? "Keine Spiele in den letzten 24 Stunden oder demnächst."
              : "Noch keine Spiele angelegt."}
          </p>
        )}
      </div>
    </>
  );
}
