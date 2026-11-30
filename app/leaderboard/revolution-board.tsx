"use client";

import type { ComradeRow } from "./revolution";

type Props = {
  comrades: ComradeRow[];
  currentUserId: string;
};

const fmt1 = (n: number) => n.toFixed(1).replace(".", ",");
const fmtDelta = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${fmt1(Math.abs(n))}`;

export function RevolutionBoard({ comrades, currentUserId }: Props) {
  if (comrades.length === 0) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-[#2B0B0B] p-6 text-center text-sm text-red-200/70">
        Keine Genossen erfasst. Die Revolution vertagt sich.
      </div>
    );
  }

  const share = comrades[0].sharedPoints;
  const total = comrades.reduce((s, c) => s + c.originalPoints, 0);

  return (
    <div>
      {/* Bilanz der Umverteilung */}
      <div className="mb-3 rounded-xl border border-red-500/40 bg-red-950/40 p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-red-300">
            Volksvermögen
          </span>
          <span className="text-lg font-extrabold tabular-nums text-red-100">
            {fmt1(total)} Pkt
          </span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-red-200/70">
          Beschlagnahmt und durch {comrades.length} Genossen geteilt ⇒{" "}
          <strong className="text-red-100">{fmt1(share)} Punkte</strong> für jeden.
          Keine Spitze, kein Keller, keine Ausreden.
        </p>
      </div>

      <ul className="flex flex-col gap-2">
        {comrades.map((c) => {
          const isMe = c.player_id === currentUserId;
          return (
            <li
              key={c.player_id}
              className={`rounded-xl border p-3 ${
                isMe
                  ? "border-red-400/70 bg-red-500/10"
                  : "border-red-500/20 bg-[#2B0B0B]"
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-red-50">
                  ☭
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold text-red-50">
                  {c.name}
                  {isMe && (
                    <span className="ml-1 text-[10px] text-red-300">(du)</span>
                  )}
                </span>
                <span className="flex flex-col items-end leading-tight">
                  <span className="text-lg font-extrabold tabular-nums text-red-100">
                    {fmt1(c.sharedPoints)}
                  </span>
                  <span
                    className={`text-[10px] tabular-nums ${
                      c.delta < 0 ? "text-red-400" : "text-emerald-400"
                    }`}
                  >
                    {fmtDelta(c.delta)} · vorher {fmt1(c.originalPoints)}
                  </span>
                </span>
              </div>
              <p className="mt-2 pl-10 text-[11px] italic leading-snug text-red-200/70">
                {c.comment}
              </p>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 text-[11px] leading-snug text-red-300/50">
        ☭ Alle Genossen sind gleich. Rangfolge der Anzeige = ehemalige
        kapitalistische Platzierung, rein zu Dokumentationszwecken der überwundenen
        Verhältnisse. Diese Ansicht ist reine Propaganda – gewertet wird weiterhin
        die kapitalistische Tabelle.
      </p>
    </div>
  );
}
