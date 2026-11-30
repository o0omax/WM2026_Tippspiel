"use client";

// Dezenter Zeit-Switcher für den Demo-Modus ("Time Travel").
//
// Der gewählte Zeitpunkt wird per Server Action als Cookie gespeichert; der
// Server rendert daraufhin ALLES neu (getNow() liest das Cookie). Der Client
// rechnet nie selbst mit einer eigenen Uhr – er zeigt nur, was der Server
// zum simulierten Zeitpunkt freigegeben hat.

import { useState, useTransition } from "react";
import { setDemoTimeAction } from "@/app/actions";
import { fmtKickoff } from "@/lib/format";
import { useNow } from "@/lib/time/now-context";

type Preset = { key: string; label: string; iso: string };

const HOUR = 60 * 60 * 1000;

export function DemoTimeBar({
  presets,
  min,
  max,
}: {
  presets: readonly Preset[];
  min: number;
  max: number;
}) {
  const now = useNow();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();

  const shown = draft ?? now;
  const phase =
    [...presets].reverse().find((p) => Date.parse(p.iso) <= shown)?.label ?? "Vor dem Turnier";

  const commit = (t: number) => {
    setDraft(t);
    startTransition(async () => {
      await setDemoTimeAction(new Date(t).toISOString());
      setDraft(null);
    });
  };

  return (
    <div className="sticky top-0 z-40 border-b border-orange-500/30 bg-[#0B1E36]/95 backdrop-blur">
      <div className="mx-auto max-w-md px-4">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center gap-2 py-2 text-left text-xs"
        >
          <span className="rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
            DEMO
          </span>
          <span className="min-w-0 flex-1 truncate text-slate-300">
            🕒 <strong className="text-slate-100">{fmtKickoff(new Date(shown).toISOString())}</strong>
            <span className="text-slate-500"> · {phase}</span>
          </span>
          {pending && <span className="text-[10px] text-orange-300">lädt…</span>}
          <span className="text-slate-400">{open ? "▴" : "▾"}</span>
        </button>

        {open && (
          <div className="pb-3">
            <p className="mb-2 text-[11px] leading-snug text-slate-400">
              Zeitreise durchs Turnier: Spiele vor dem Zeitpunkt zeigen Ergebnis
              und Punkte, spätere sind offen und tippbar. Die Tabelle zeigt exakt
              den damaligen Stand.
            </p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {presets.map((p) => {
                const t = Date.parse(p.iso);
                const active = Math.abs(t - shown) < HOUR;
                return (
                  <button
                    key={p.key}
                    type="button"
                    disabled={pending}
                    onClick={() => commit(t)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? "bg-orange-600 text-white"
                        : "bg-white/10 text-slate-300 active:scale-[0.97]"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => commit(Math.max(min, shown - 24 * HOUR))}
                className="rounded bg-white/10 px-2 py-1 text-[11px] text-slate-200"
                aria-label="Einen Tag zurück"
              >
                −1 T
              </button>
              <input
                type="range"
                min={min}
                max={max}
                step={HOUR}
                value={shown}
                aria-label="Simulierter Zeitpunkt"
                onChange={(e) => setDraft(Number(e.target.value))}
                onPointerUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
                onKeyUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
                className="h-1 flex-1 accent-orange-600"
              />
              <button
                type="button"
                disabled={pending}
                onClick={() => commit(Math.min(max, shown + 24 * HOUR))}
                className="rounded bg-white/10 px-2 py-1 text-[11px] text-slate-200"
                aria-label="Einen Tag vor"
              >
                +1 T
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
