"use client";

import { useMemo, useState } from "react";
import { deleteBetAction, saveBetAction } from "@/app/actions";
import type { BetRow, BetType, MatchRow, OddsRow, Outcome, VisibleBet } from "@/lib/types";
import {
  BET_TYPE_LABEL,
  BET_TYPE_SHORT,
  STAGE_LABEL,
  fmtKickoff,
  fmtKickoffInTz,
  fmtMultiplier,
  fmtOdds,
  fmtPoints,
  handicapLineExplain,
  handicapLineLabel,
  handicapLineShort,
  outcomeLabel,
  outcomeShort,
} from "@/lib/format";
import { Flag } from "@/app/_components/flag";

type Props = {
  match: MatchRow;
  odds: OddsRow[];
  myBet: BetRow | null;
  visibleBets: VisibleBet[];
  started: boolean;
};

// Reihenfolge + Ausgänge je Wettart. "Standard" und "Handicap" zuerst, dann die
// weiteren Wettarten. Angezeigt werden nur Wettarten, für die Quoten vorliegen.
const MARKETS: { type: BetType; outcomes: Outcome[] }[] = [
  { type: "1x2", outcomes: ["1", "X", "2"] },
  { type: "handicap", outcomes: ["1", "2"] },
  { type: "double_chance", outcomes: ["1X", "X2"] },
  { type: "over_under", outcomes: ["over", "under"] },
  { type: "btts", outcomes: ["yes", "no"] },
];

// AKTIVE Wettarten im UI. Backend/Import enthalten weiterhin ALLE Wettarten –
// zum Wieder-Aktivieren hier einfach ergänzen ("double_chance", "over_under",
// "btts" bzw. "handicap" für asiatisch).
const ENABLED_BET_TYPES: BetType[] = ["1x2", "handicap"];

// Reihenfolge der Handicap-Linien (aus Heim-Sicht): erst Heim-Vorsprung (>0)
// aufsteigend (Heim +0,5, +1,5 …), dann Auswärts-Vorsprung (<0) nach Betrag
// aufsteigend (Ausw. +0,5, +1,5 …). Spread liefert Halbtore (.5).
const sortHcLines = (lines: number[]): number[] =>
  [...lines].sort((a, b) =>
    (a > 0) !== (b > 0) ? (a > 0 ? -1 : 1) : Math.abs(a) - Math.abs(b),
  );

// Kompakte Sicht auf den eigenen Tipp (für die optimistische Auswahl-Anzeige).
type Sel = { bet_type: BetType; pick: Outcome; line: number | null } | null;
const toSel = (b: BetRow | null): Sel =>
  b
    ? {
        bet_type: b.bet_type,
        pick: b.pick,
        line: b.handicap_line != null ? Number(b.handicap_line) : null,
      }
    : null;

export function MatchCard({
  match,
  odds,
  myBet,
  visibleBets,
  started,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Verfügbare Wettarten dieses Spiels (aktiv + mit Quoten); Fallback Standard.
  const markets = useMemo(() => {
    const avail = MARKETS.filter(
      (m) => ENABLED_BET_TYPES.includes(m.type) && odds.some((o) => o.bet_type === m.type),
    );
    return avail.length ? avail : [MARKETS[0]];
  }, [odds]);

  // Verfügbare Handicap-Linien dieses Spiels, direkt aus den vorliegenden Quoten
  // abgeleitet (Spread = Halbtore, z. B. ±0,5/±1,5). Sortiert für die Tab-Leiste.
  const hcLines = useMemo(() => {
    const set = new Set<number>();
    for (const o of odds) {
      if (o.bet_type === "handicap" && o.handicap_line != null) {
        set.add(Number(o.handicap_line));
      }
    }
    return sortHcLines([...set]);
  }, [odds]);

  const [mode, setMode] = useState<BetType>(() => {
    if (myBet && ENABLED_BET_TYPES.includes(myBet.bet_type)) return myBet.bet_type;
    return (markets[0] ?? MARKETS[0]).type;
  });

  // Gewählte Handicap-Linie (nur relevant bei mode === handicap).
  const [hcLine, setHcLine] = useState<number | null>(() => {
    if (myBet?.bet_type === "handicap" && myBet.handicap_line != null) {
      return Number(myBet.handicap_line);
    }
    return hcLines[0] ?? null;
  });

  const activeLine = mode === "handicap" ? hcLine : null;

  // Optimistische Auswahl: zeigt den Tipp SOFORT beim Tippen an, ohne auf den
  // DB-Schreibvorgang + Server-Refresh zu warten. Bei Fehler wird zurückgesetzt.
  const [sel, setSel] = useState<Sel>(() => toSel(myBet));

  const oddsFor = (betType: BetType, outcome: Outcome, line: number | null) =>
    odds.find(
      (o) =>
        o.bet_type === betType &&
        o.outcome === outcome &&
        (betType !== "handicap" || Number(o.handicap_line) === line),
    );

  // Schreiben über Server Actions -> Repository (Produktion: Supabase + RLS,
  // Demo: Besucher-Cookie). Die Action rendert die Seite danach neu.
  async function savePick(betType: BetType, pick: Outcome, line: number | null) {
    if (started || busy) return;
    const prev = sel;
    // Sofort optimistisch anzeigen, dann im Hintergrund speichern.
    setSel({ bet_type: betType, pick, line: betType === "handicap" ? line : null });
    setBusy(true);
    setError(null);
    const result = await saveBetAction({
      match_id: match.id,
      bet_type: betType,
      pick,
      handicap_line: betType === "handicap" ? line : null,
    }).catch(() => ({ ok: false as const, error: "Speichern nicht möglich." }));
    setBusy(false);
    if (!result.ok) {
      setSel(prev); // zurücksetzen
      setError(result.error);
    }
  }

  async function clearPick() {
    if (started || busy) return;
    const prev = sel;
    setSel(null);
    setBusy(true);
    setError(null);
    const result = await deleteBetAction(match.id).catch(() => ({
      ok: false as const,
      error: "Entfernen nicht möglich.",
    }));
    setBusy(false);
    if (!result.ok) {
      setSel(prev);
      setError(result.error);
    }
  }

  const order = (MARKETS.find((m) => m.type === mode) ?? MARKETS[0]).outcomes;
  const multiplierActive = match.multiplier > 1;
  const hasResult = match.result !== null && match.home_score !== null;
  // Runden-Label: KO-Runden explizit benennen, Gruppenphase mit Gruppe.
  const stageLabel =
    match.stage === "group"
      ? match.group_label
        ? `Gruppe ${match.group_label}`
        : "Gruppenphase"
      : STAGE_LABEL[match.stage];
  const isKo = match.stage !== "group";

  return (
    <div className="rounded-lg border border-white/10 bg-[#0E2240] p-3">
      {/* Kopf */}
      <div className="mb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="mb-1">
              <span
                className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  isKo
                    ? "bg-orange-500/15 text-orange-300"
                    : "bg-white/10 text-slate-300"
                }`}
              >
                {stageLabel}
              </span>
            </div>
            <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
              <Flag code={match.home_team_code} />
              <span className="truncate">{match.home_team}</span>
              <span className="text-slate-500">–</span>
              <span className="truncate">{match.away_team}</span>
              <Flag code={match.away_team_code} />
            </div>
            {match.venue && (
              <div className="mt-0.5 truncate text-[10px] text-slate-500">
                📍 {match.venue}
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            {started ? (
              <span className="flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[10px] font-semibold text-slate-300">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-3.5 w-3.5" aria-hidden>
                  <rect x="5" y="11" width="14" height="9" rx="2" strokeWidth="2" />
                  <path d="M8 11V8a4 4 0 018 0v3" strokeWidth="2" />
                </svg>
                GESPERRT
              </span>
            ) : (
              <span className="rounded bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-400">
                OFFEN
              </span>
            )}
            {multiplierActive && (
              <span className="text-[10px] font-medium text-orange-400">
                {fmtMultiplier(match.multiplier)}
              </span>
            )}
          </div>
        </div>
        {/* Zeiten: deine lokale Zeit + Ortszeit im Stadion */}
        <div className="mt-1.5 flex flex-wrap gap-x-3 text-[10px] text-slate-400">
          <span>
            🕒 Anstoß (DE):{" "}
            <span className="text-slate-200">{fmtKickoff(match.kickoff)}</span>
          </span>
          {match.venue_tz && (
            <span>Vor Ort: {fmtKickoffInTz(match.kickoff, match.venue_tz)}</span>
          )}
        </div>
      </div>

      {/* Ergebnis + eigene Punkte (beendete Spiele) */}
      {started && hasResult && (
        <div className="mb-3 flex items-center justify-between rounded-md bg-white/5 px-3 py-2 text-xs">
          <span className="text-slate-300">
            Ergebnis:{" "}
            <strong className="text-slate-100">
              {match.home_score}:{match.away_score}
            </strong>{" "}
            <span className="text-slate-500">({match.result})</span>
          </span>
          {myBet && (
            <span
              className={
                (myBet.points_awarded ?? 0) > 0
                  ? "font-semibold text-emerald-400"
                  : "text-slate-400"
              }
            >
              Deine Punkte:{" "}
              {myBet.points_awarded != null
                ? fmtPoints(myBet.points_awarded)
                : "–"}
            </span>
          )}
        </div>
      )}

      {!started && odds.length === 0 && (
        <p className="rounded-md bg-white/5 px-3 py-2 text-[11px] text-slate-400">
          Paarung bzw. Quoten stehen noch nicht fest – tippbar, sobald die Vorrunde gespielt ist.
        </p>
      )}

      {!started && odds.length > 0 && (
        <>
          {/* Wettart-Auswahl (genau eine Wette pro Spiel) */}
          {markets.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {markets.map((m) => (
                <button
                  key={m.type}
                  type="button"
                  onClick={() => setMode(m.type)}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                    mode === m.type
                      ? "bg-orange-600 text-white"
                      : "bg-white/10 text-slate-300 active:scale-[0.97]"
                  }`}
                >
                  {BET_TYPE_LABEL[m.type]}
                </button>
              ))}
            </div>
          )}

          {/* Handicap-Linien-Auswahl (Heim/Auswärts +1/+2) */}
          {mode === "handicap" && hcLines.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {hcLines.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setHcLine(l)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    hcLine === l
                      ? "bg-white/20 text-white ring-1 ring-orange-500"
                      : "bg-white/5 text-slate-400 active:scale-[0.97]"
                  }`}
                >
                  {handicapLineLabel(l)}
                </button>
              ))}
            </div>
          )}

          {/* Kurze Erklärung – nur für die Linien-Chips, die es hier gibt */}
          {mode === "handicap" && hcLines.length > 0 && (
            <div className="mb-3 rounded-md bg-white/5 p-2 text-[10px] leading-snug text-slate-400">
              <div className="mb-1 font-semibold text-slate-300">
                Was heißt das?
              </div>
              <ul className="space-y-0.5">
                {hcLines.map((l) => (
                  <li key={l}>
                    <span className="font-semibold text-slate-200">
                      {handicapLineLabel(l)}:
                    </span>{" "}
                    {handicapLineExplain(l, match.home_team, match.away_team)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Quoten-Badges */}
          <div className={`grid gap-2 ${order.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
            {order.map((outcome) => {
              const o = oddsFor(mode, outcome, activeLine);
              const selected =
                sel?.bet_type === mode &&
                sel?.pick === outcome &&
                (mode !== "handicap" || sel?.line === activeLine);
              const label = outcomeLabel(
                outcome,
                mode,
                match.home_team,
                match.away_team,
                activeLine,
              );
              return (
                <button
                  key={outcome}
                  type="button"
                  disabled={!o || busy}
                  onClick={() => savePick(mode, outcome, activeLine)}
                  className={`flex flex-col items-center rounded-lg border px-2 py-2 transition ${
                    selected
                      ? "border-orange-500 bg-orange-600 text-white"
                      : "border-white/10 bg-[#0B1E36] text-slate-100 active:scale-[0.97]"
                  } ${!o ? "opacity-30" : ""}`}
                >
                  <span className="text-base font-extrabold leading-none">
                    {outcomeShort(outcome, mode)}
                  </span>
                  <span className="mt-1 line-clamp-1 text-[9px] opacity-75">
                    {label}
                  </span>
                  <span className="mt-1 text-sm font-bold tabular-nums">
                    {o ? fmtOdds(o.value) : "–"}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">
              {sel ? (
                <>
                  Dein Tipp:{" "}
                  <strong className="text-orange-400">
                    {BET_TYPE_LABEL[sel.bet_type]}
                    {sel.bet_type === "handicap" && sel.line != null
                      ? ` ${handicapLineShort(sel.line)}`
                      : ""}{" "}
                    · {outcomeShort(sel.pick, sel.bet_type)}
                  </strong>
                </>
              ) : (
                "Noch kein Tipp."
              )}
            </span>
            {sel && (
              <button
                type="button"
                onClick={clearPick}
                disabled={busy}
                className="font-medium text-red-400 hover:underline"
              >
                entfernen
              </button>
            )}
          </div>
          {error && <p className="mt-2 text-[11px] text-red-400">{error}</p>}
        </>
      )}

      {/* Abgegebene Tipps – erst AB Anpfiff sichtbar (vorher komplett verborgen) */}
      {started && (
        <div className="mt-3 border-t border-white/10 pt-2">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Tipps
          </div>
          <ul className="space-y-1">
            {visibleBets.length === 0 && (
              <li className="text-[11px] text-slate-500">Niemand getippt.</li>
            )}
            {visibleBets.map((b) => (
              <li
                key={b.player_id}
                className="flex items-center justify-between text-[11px]"
              >
                <span className="text-slate-300">{b.player_name}</span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums text-slate-400">
                    {BET_TYPE_SHORT[b.bet_type]}
                    {b.bet_type === "handicap" && b.handicap_line != null
                      ? ` ${handicapLineShort(Number(b.handicap_line))}`
                      : ""}{" "}
                    · {outcomeShort(b.pick, b.bet_type)}
                  </span>
                  {b.points != null && (
                    <span
                      className={`tabular-nums font-semibold ${
                        b.points > 0 ? "text-emerald-400" : "text-slate-500"
                      }`}
                    >
                      {b.points > 0 ? "+" : ""}
                      {fmtPoints(b.points)}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
