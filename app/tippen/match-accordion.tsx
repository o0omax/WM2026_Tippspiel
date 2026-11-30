"use client";

import { useState } from "react";
import { Flag } from "@/app/_components/flag";

type Props = {
  label: string;
  count: number;
  sub?: string;
  flags?: (string | null)[];
  defaultOpen?: boolean;
  children: React.ReactNode;
};

export function MatchAccordion({
  label,
  count,
  sub,
  flags,
  defaultOpen = false,
  children,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="overflow-hidden rounded-xl border border-white/10 bg-[#13294B]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{label}</span>
          {flags && flags.length > 0 && (
            <span className="flex items-center gap-1">
              {flags.map((c, i) => (
                <Flag key={`${c}-${i}`} code={c} />
              ))}
            </span>
          )}
          {sub && (
            <span className="rounded-full bg-orange-500/15 px-2 py-0.5 text-[11px] font-medium text-orange-300">
              {sub}
            </span>
          )}
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-slate-300">
            {count}
          </span>
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          className={`h-5 w-5 text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        >
          <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>

      {open && <div className="px-3 pb-3">{children}</div>}
    </section>
  );
}
