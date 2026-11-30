"use client";

import { useState } from "react";
import { saveSpecialPickAction } from "@/app/actions";
import type { SpecialBetRow } from "@/lib/types";
import { fmtOdds, fmtPoints } from "@/lib/format";

const MULTI_TYPES = new Set<string>(["semifinalists"]);
const MAX_MULTI = 4;

// Ein Tipp eines (Mit-)Spielers zu dieser Sonderwette.
export type SpecialPickEntry = {
  player_id: string;
  name: string;
  pick: string | string[];
  points: number | null;
  isMe: boolean;
};

type Props = {
  bet: SpecialBetRow;
  myPick: string | string[] | null;
  picks: SpecialPickEntry[];
  locked: boolean;
  defaultOpen?: boolean;
};

export function SpecialBetCard({
  bet,
  myPick,
  picks,
  locked,
  defaultOpen = false,
}: Props) {
  const multi = MULTI_TYPES.has(bet.type);
  const initial = Array.isArray(myPick) ? myPick : myPick ? [myPick] : [];
  const [open, setOpen] = useState(defaultOpen);
  const [showOptions, setShowOptions] = useState(false);
  const [sel, setSel] = useState<string[]>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nur Optionen mit gültiger Quote (>0) sind tippbar. Teams/Optionen ohne
  // aktive Quote von der API (null/undefined/0) werden ausgeblendet.
  const validOptions = bet.options.filter((o) => {
    const q = bet.odds?.[o.key];
    return typeof q === "number" && q > 0;
  });

  const resolvedSet = new Set<string>(
    Array.isArray(bet.resolved_outcome)
      ? bet.resolved_outcome
      : typeof bet.resolved_outcome === "string"
        ? [bet.resolved_outcome]
        : [],
  );

  // Option-Key -> Anzeige-Label.
  const labelOf = (key: string) =>
    bet.options.find((o) => o.key === key)?.label ?? key;

  // Tipps der Mitspieler: nach Lock sichtbar (vorher liefert die RLS ohnehin
  // nur den eigenen). Eigener Tipp zuerst, dann alphabetisch.
  const otherPicks = locked
    ? [...picks].sort((a, b) =>
        a.isMe === b.isMe
          ? a.name.localeCompare(b.name, "de")
          : a.isMe
            ? -1
            : 1,
      )
    : [];

  // Vorschau (Header, zugeklappt). Einzelwette: optimistische Auswahl (sel);
  // Mehrfachwette: der zuletzt GESPEICHERTE Tipp (gespeichert wird per Button).
  const pickedKeys = multi
    ? Array.isArray(myPick)
      ? myPick
      : myPick
        ? [myPick]
        : []
    : sel;
  const previewParts = bet.options
    .filter((o) => pickedKeys.includes(o.key))
    .map((o) => {
      const q = bet.odds?.[o.key];
      return multi
        ? o.label
        : `${o.label}${q !== undefined ? ` (${fmtOdds(q)})` : ""}`;
    });
  const preview = previewParts.length ? previewParts.join(", ") : null;

  // Ist mein eigener Tipp (mindestens eine Option) aufgegangen?
  const myWon = pickedKeys.some((k) => resolvedSet.has(k));

  async function upsertPick(pick: string | string[]): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    // Den Quoten-Snapshot (Quote zum Abgabezeitpunkt) bildet der SERVER aus
    // der Sonderwette – ein vom Client gesendeter Wert wäre manipulierbar.
    const result = await saveSpecialPickAction(bet.id, pick).catch(() => ({
      ok: false as const,
      error: "Nicht möglich (evtl. geschlossen).",
    }));
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    return true;
  }

  function onOption(key: string) {
    if (locked || busy) return;
    if (multi) {
      setSel((prev) =>
        prev.includes(key)
          ? prev.filter((k) => k !== key)
          : prev.length >= MAX_MULTI
            ? prev
            : [...prev, key],
      );
    } else {
      // Optimistisch: sofort markieren, im Hintergrund speichern, bei Fehler zurück.
      const prev = sel;
      setSel([key]);
      void upsertPick(key).then((ok) => {
        if (!ok) setSel(prev);
      });
    }
  }

  const isSelected = (key: string) => sel.includes(key);

  return (
    <section className="overflow-hidden rounded-xl border border-white/10 bg-[#13294B]">
      {/* Header (Trigger) */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left"
      >
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="text-sm font-semibold">{bet.title}</span>
          {locked && (
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold text-slate-300">
              ZU
            </span>
          )}
        </span>

        <span className="ml-auto max-w-[48%] truncate text-right text-xs text-slate-400">
          {preview ? (
            <>
              Dein Tipp:{" "}
              <span
                className={`font-semibold ${
                  bet.resolved_outcome
                    ? myWon
                      ? "text-emerald-400"
                      : "text-slate-500 line-through"
                    : "text-slate-200"
                }`}
              >
                {preview}
              </span>
            </>
          ) : (
            "Kein Tipp"
          )}
        </span>

        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          className={`h-5 w-5 shrink-0 text-slate-400 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        >
          <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>

      {/* Inhalt – weiche Höhen-Animation via grid-rows */}
      <div
        className={`grid transition-all duration-300 ease-in-out ${
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden">
          <div className="flex flex-col gap-1.5 px-3 pb-3">
            {/* Tipps der Mitspieler – direkt sichtbar (nach Abgabeschluss) */}
            {otherPicks.length > 0 && (
              <div className="mb-1">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Tipps der Mitspieler ({otherPicks.length})
                </p>
                <ul className="flex flex-col gap-1">
                  {otherPicks.map((pk) => {
                      const keys = Array.isArray(pk.pick) ? pk.pick : [pk.pick];
                      return (
                        <li
                          key={pk.player_id}
                          className="flex items-start justify-between gap-2 text-xs"
                        >
                          <span
                            className={`shrink-0 truncate ${
                              pk.isMe
                                ? "font-semibold text-orange-300"
                                : "text-slate-300"
                            }`}
                          >
                            {pk.name}
                            {pk.isMe && " (du)"}
                          </span>
                          <span className="flex flex-wrap justify-end gap-x-1.5 text-right">
                            {keys.map((k) => {
                              const correct = resolvedSet.has(k);
                              return (
                                <span
                                  key={k}
                                  className={
                                    correct
                                      ? "font-semibold text-emerald-400"
                                      : bet.resolved_outcome
                                        ? "text-slate-500 line-through"
                                        : "text-slate-200"
                                  }
                                >
                                  {correct && "✓ "}
                                  {labelOf(k)}
                                </span>
                              );
                            })}
                            {bet.resolved_outcome &&
                              pk.points !== null &&
                              pk.points > 0 && (
                                <span className="font-bold tabular-nums text-emerald-400">
                                  +{fmtPoints(pk.points)}
                                </span>
                              )}
                          </span>
                        </li>
                      );
                    })}
                </ul>
              </div>
            )}

            {/* Quoten & Tippoptionen – eingeklappt, da nicht mehr tippbar */}
            {locked && (
              <button
                type="button"
                onClick={() => setShowOptions((o) => !o)}
                className="mt-1 flex w-full items-center justify-between rounded-lg border border-white/10 bg-[#0B1E36] px-3 py-2 text-left"
              >
                <span className="text-xs font-medium text-slate-400">
                  Quoten &amp; Tippoptionen
                </span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                    showOptions ? "rotate-180" : ""
                  }`}
                  aria-hidden
                >
                  <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            )}
            {(!locked || showOptions) && (
              <div className="flex flex-col gap-1.5">
                {validOptions.map((opt) => {
              const selected = isSelected(opt.key);
              const isResult = resolvedSet.has(opt.key);
              const quote = bet.odds?.[opt.key];
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={locked || busy}
                  onClick={() => onOption(opt.key)}
                  className={`flex min-h-[44px] w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                    selected
                      ? "border-orange-500 bg-orange-600 text-white"
                      : "border-white/10 bg-[#0B1E36] text-slate-200"
                  } ${isResult ? "ring-2 ring-emerald-400" : ""} ${
                    locked ? "opacity-70" : "active:scale-[0.99]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                        selected ? "border-white bg-white/20" : "border-white/30"
                      }`}
                    >
                      {selected && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-3.5 w-3.5" aria-hidden>
                          <path d="M5 13l4 4L19 7" strokeWidth="3" strokeLinecap="round" />
                        </svg>
                      )}
                    </span>
                    <span className="text-sm font-medium leading-tight">
                      {opt.label}
                    </span>
                  </span>
                  {quote !== undefined && (
                    <span className="shrink-0 text-sm font-bold tabular-nums opacity-90">
                      {fmtOdds(quote)}
                    </span>
                  )}
                </button>
              );
            })}

            {multi && (
              <p className="mt-1 text-[11px] leading-snug text-slate-400">
                Wähle 4 Teams. Punkte erst ab 2 Treffern: Summe der Quoten der
                richtigen Teams ×10.
              </p>
            )}

            {multi && !locked && (
              <button
                type="button"
                onClick={() => upsertPick(sel)}
                disabled={busy}
                className="mt-1 min-h-[44px] rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
              >
                Auswahl speichern ({sel.length}/{MAX_MULTI})
              </button>
            )}
              </div>
            )}

            {bet.resolved_outcome && (
              <p className="text-[11px] text-emerald-400">
                Aufgegangene Tipps sind grün markiert.
              </p>
            )}
            {error && <p className="text-[11px] text-red-400">{error}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
