"use client";

import { useEffect, useState } from "react";
import type { PlayerTip } from "@/lib/data/repo";
import { fetchPlayerTipsAction } from "@/app/actions";
import {
  BET_TYPE_SHORT,
  STAGE_LABEL,
  fmtKickoff,
  fmtPoints,
  handicapLineShort,
  outcomeShort,
} from "@/lib/format";
import { Flag } from "@/app/_components/flag";

export function PlayerTipsModal({
  player,
  onClose,
}: {
  player: { id: string; name: string };
  onClose: () => void;
}) {
  const [rows, setRows] = useState<PlayerTip[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Escape schließt das Modal; Body-Scroll währenddessen sperren.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  // Laden über die Server Action: das Repository liefert nur bereits
  // angepfiffene Tipps (Produktion: RLS + Zeitfilter, Demo: simulierte Zeit).
  useEffect(() => {
    let active = true;
    fetchPlayerTipsAction(player.id)
      .then((data) => {
        if (!active) return;
        if (data === null) {
          setError("Tipps konnten nicht geladen werden.");
          setRows([]);
        } else {
          setRows(data);
        }
      })
      .catch(() => {
        if (!active) return;
        setError("Tipps konnten nicht geladen werden.");
        setRows([]);
      });
    return () => {
      active = false;
    };
  }, [player.id]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Tipps von ${player.name}`}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl border border-white/10 bg-[#0E2240] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Kopf */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 p-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold">{player.name}</h2>
            <p className="text-[11px] text-slate-400">
              Tipps vergangener Spiele
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium text-slate-200 active:scale-95"
          >
            Schließen
          </button>
        </div>

        {/* Liste */}
        <div className="flex-1 overflow-y-auto p-3">
          {rows === null && (
            <p className="py-8 text-center text-sm text-slate-400">Lädt …</p>
          )}
          {error && (
            <p className="py-8 text-center text-sm text-red-400">{error}</p>
          )}
          {rows !== null && !error && rows.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-400">
              Noch keine vergangenen Tipps.
            </p>
          )}
          {rows !== null && rows.length > 0 && (
            <ul className="flex flex-col gap-2">
              {rows.map((t) => {
                const m = t.match;
                const stageLabel =
                  m.stage === "group" ? "Gruppe" : STAGE_LABEL[m.stage];
                const hasResult =
                  m.result !== null && m.home_score !== null;
                const pts = t.points_awarded;
                return (
                  <li
                    key={t.id}
                    className="rounded-lg border border-white/10 bg-[#0B1E36] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                        <Flag code={m.home_team_code} />
                        <span className="truncate">{m.home_team}</span>
                        <span className="text-slate-500">–</span>
                        <span className="truncate">{m.away_team}</span>
                        <Flag code={m.away_team_code} />
                      </div>
                      {hasResult ? (
                        <span className="shrink-0 text-xs font-bold tabular-nums text-slate-200">
                          {m.home_score}:{m.away_score}
                        </span>
                      ) : m.status === "live" ? (
                        <span className="shrink-0 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-300">
                          läuft
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-400">
                        <span className="text-slate-500">{stageLabel}</span>
                        {" · "}
                        {fmtKickoff(m.kickoff)}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="tabular-nums text-slate-300">
                          {BET_TYPE_SHORT[t.bet_type]}
                          {t.bet_type === "handicap" &&
                          t.handicap_line != null
                            ? ` ${handicapLineShort(Number(t.handicap_line))}`
                            : ""}{" "}
                          · {outcomeShort(t.pick, t.bet_type)}
                        </span>
                        {pts != null ? (
                          <span
                            className={`tabular-nums font-bold ${
                              pts > 0 ? "text-emerald-400" : "text-slate-500"
                            }`}
                          >
                            {pts > 0 ? "+" : ""}
                            {fmtPoints(pts)}
                          </span>
                        ) : (
                          <span className="text-slate-500">ausstehend</span>
                        )}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
