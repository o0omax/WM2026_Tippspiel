"use client";

import { useId, useMemo } from "react";
import { fmtEuro } from "@/lib/format";
import { APP_TZ } from "@/lib/time/constants";

// Ein Punkt des kumulierten Kontostand-Verlaufs.
export type ChartPoint = {
  kickoff: string; // ISO
  won: boolean;
  balance: number; // Kontostand NACH diesem Tipp (in €, inkl. Startkapital)
};

type Props = {
  points: ChartPoint[];
  playerName: string;
  start: number; // erster Kurvenwert (Startkapital inkl. Sonderwetten)
  reference: number; // Startkapital – Grün/Rot-Grenze (Gewinn/Verlust)
};

// Kompaktes SVG-Flächendiagramm: Kontostand über die Zeit.
// Fläche über dem Startkapital grün (Gewinn), darunter rot (Verlust);
// harte Kante an der Startkapital-Linie. Bewusst ohne externe Chart-Lib.
const W = 320;
const H = 170;
const PAD_L = 8;
const PAD_R = 8;
const PAD_T = 12;
const PAD_B = 16;

export function BalanceChart({ points, playerName, start, reference }: Props) {
  const gradId = useId();

  const geom = useMemo(() => {
    if (points.length === 0) return null;

    // Serie beginnt beim Startwert (inkl. Sonderwetten).
    const series = [start, ...points.map((p) => p.balance)];
    const min = Math.min(reference, ...series);
    const max = Math.max(reference, ...series);
    const span = max - min || 1;
    const yMin = min - span * 0.08;
    const yMax = max + span * 0.08;
    const range = yMax - yMin || 1;

    const plotW = W - PAD_L - PAD_R;
    const plotH = H - PAD_T - PAD_B;

    const n = series.length;
    const x = (i: number) =>
      PAD_L + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const y = (v: number) => PAD_T + ((yMax - v) / range) * plotH;

    // Referenzlinie = Startkapital → harter Farbwechsel im Gradient.
    const baseY = y(reference);
    const baseFrac = (baseY - PAD_T) / plotH;

    const linePts = series.map((v, i) => ({ x: x(i), y: y(v) }));
    const linePath = linePts
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
    const areaPath =
      `M${linePts[0].x.toFixed(1)},${baseY.toFixed(1)} ` +
      linePts.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") +
      ` L${linePts[n - 1].x.toFixed(1)},${baseY.toFixed(1)} Z`;

    const markers = points.map((p, i) => ({
      x: x(i + 1),
      y: y(series[i + 1]),
      won: p.won,
      balance: p.balance,
      kickoff: p.kickoff,
    }));

    // Erster Punkt unter 0 = Pleite (Kapital aufgebraucht) – inkl. Startwert.
    const brokeIdx = series.findIndex((v) => v < 0);
    const broke = brokeIdx >= 0 ? { x: x(brokeIdx) } : null;

    return {
      linePath,
      areaPath,
      baseY,
      baseFrac: Math.max(0, Math.min(1, baseFrac)),
      markers,
      broke,
    };
  }, [points, start, reference]);

  if (!geom || points.length === 0) {
    return (
      <p className="rounded-xl border border-white/10 bg-[#13294B] p-6 text-center text-sm text-slate-400">
        Für {playerName} sind noch keine gewerteten Spiel-Tipps da.
      </p>
    );
  }

  const dfmt = (iso: string) =>
    new Date(iso).toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      timeZone: APP_TZ,
    });

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label={`Kontostand-Verlauf von ${playerName}`}
    >
      <defs>
        <linearGradient
          id={gradId}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1={PAD_T}
          x2="0"
          y2={H - PAD_B}
        >
          <stop offset="0" stopColor="#10b981" stopOpacity="0.35" />
          <stop offset={geom.baseFrac} stopColor="#10b981" stopOpacity="0.05" />
          <stop offset={geom.baseFrac} stopColor="#ef4444" stopOpacity="0.05" />
          <stop offset="1" stopColor="#ef4444" stopOpacity="0.35" />
        </linearGradient>
      </defs>

      {/* Fläche grün/rot */}
      <path d={geom.areaPath} fill={`url(#${gradId})`} />

      {/* Startkapital-Linie */}
      <line
        x1={PAD_L}
        y1={geom.baseY}
        x2={W - PAD_R}
        y2={geom.baseY}
        stroke="#64748b"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <text
        x={PAD_L}
        y={geom.baseY - 3}
        fill="#94a3b8"
        fontSize="8"
      >
        Start {fmtEuro(reference)}
      </text>

      {/* Pleite-Marker: erste Unterschreitung von 0 */}
      {geom.broke && (
        <g>
          <line
            x1={geom.broke.x}
            y1={PAD_T}
            x2={geom.broke.x}
            y2={H - PAD_B}
            stroke="#ef4444"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
          <text
            x={geom.broke.x}
            y={PAD_T + 7}
            fill="#f87171"
            fontSize="8"
            textAnchor="middle"
          >
            💀 pleite
          </text>
        </g>
      )}

      {/* Verlaufslinie */}
      <path
        d={geom.linePath}
        fill="none"
        stroke="#e2e8f0"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      {/* Marker je Tipp (grün Treffer / rot daneben) */}
      {geom.markers.map((m, i) => (
        <circle
          key={i}
          cx={m.x}
          cy={m.y}
          r="2.6"
          fill={m.won ? "#34d399" : "#f87171"}
          stroke="#0B1E36"
          strokeWidth="1"
        >
          {/* Ein einziger String: mehrere Text-Kinder in <title> hydrieren in React 19 nicht sauber. */}
          <title>
            {`${dfmt(m.kickoff)} · ${m.won ? "Treffer" : "daneben"} · Kontostand ${fmtEuro(m.balance)}`}
          </title>
        </circle>
      ))}
    </svg>
  );
}
