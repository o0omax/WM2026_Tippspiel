import type { TrendDir } from "@/lib/types";

// Anzeige je Richtung: Farbe, Glyph und Vorlese-Label.
const STYLE: Record<TrendDir, { cls: string; glyph: string; label: string }> = {
  up: {
    cls: "bg-emerald-500/90 text-white",
    glyph: "▲",
    label: "aufgestiegen",
  },
  down: {
    cls: "bg-rose-500/90 text-white",
    glyph: "▼",
    label: "abgestiegen",
  },
  equal: {
    cls: "bg-slate-600/70 text-slate-300",
    glyph: "–",
    label: "unverändert",
  },
};

type Props = {
  /** Letzte (bis zu) 5 Spiele, chronologisch von links (älter) nach rechts. */
  trend: TrendDir[];
};

/**
 * Fünf kompakte Trend-Kreise: zeigt pro Spiel, ob der Spieler in der Tabelle
 * auf-/abgestiegen oder gleich geblieben ist. Es werden immer 5 Slots gezeigt;
 * fehlen Spiele, wird links mit neutralen Platzhaltern aufgefüllt.
 */
export function TrendBadges({ trend }: Props) {
  const padCount = Math.max(0, 5 - trend.length);
  const slots: (TrendDir | null)[] = [
    ...Array<null>(padCount).fill(null),
    ...trend.slice(-5),
  ];

  return (
    <div
      className="flex items-center justify-end gap-1"
      role="img"
      aria-label={`Trend der letzten ${trend.length} Spiele`}
    >
      {slots.map((dir, i) =>
        dir === null ? (
          <span
            key={i}
            aria-hidden
            className="h-5 w-5 rounded-full border border-dashed border-white/10"
          />
        ) : (
          <span
            key={i}
            title={STYLE[dir].label}
            className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold leading-none ${STYLE[dir].cls}`}
          >
            {STYLE[dir].glyph}
          </span>
        ),
      )}
    </div>
  );
}
