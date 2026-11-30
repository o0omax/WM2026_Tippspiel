"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { SpecialBetRow } from "@/lib/types";

const MULTI_TYPES = new Set<string>(["semifinalists"]);

export function SpecialResolve({ bet }: { bet: SpecialBetRow }) {
  const router = useRouter();
  const multi = MULTI_TYPES.has(bet.type);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initial = Array.isArray(bet.resolved_outcome)
    ? bet.resolved_outcome
    : typeof bet.resolved_outcome === "string"
      ? [bet.resolved_outcome]
      : [];
  const [sel, setSel] = useState<string[]>(initial);

  async function resolve(outcome: string | string[]) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error } = await createClient().rpc("admin_resolve_special_bet", {
      p_id: bet.id,
      p_outcome: outcome,
    });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    router.refresh();
  }

  function onOption(key: string) {
    if (busy) return;
    if (multi) {
      setSel((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
      );
    } else {
      resolve(key);
    }
  }

  const selected = (key: string) =>
    multi
      ? sel.includes(key)
      : typeof bet.resolved_outcome === "string" && bet.resolved_outcome === key;

  return (
    <div className="rounded-lg border border-white/10 bg-[#13294B] p-3">
      <div className="mb-2 text-sm font-medium">{bet.title}</div>
      <div className="flex flex-wrap gap-1.5">
        {bet.options.map((opt) => {
          const isSel = selected(opt.key);
          return (
            <button
              key={opt.key}
              type="button"
              disabled={busy}
              onClick={() => onOption(opt.key)}
              className={`rounded-md border px-2.5 py-1 text-xs transition ${
                isSel
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                  : "border-white/10 bg-[#0B1E36] text-slate-200 hover:border-white/30"
              }`}
            >
              {opt.label}
              {isSel && " ✓"}
            </button>
          );
        })}
      </div>
      {multi && (
        <button
          type="button"
          onClick={() => resolve(sel)}
          disabled={busy}
          className="mt-2 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
        >
          Auflösen speichern ({sel.length})
        </button>
      )}
      <p className="mt-2 text-[10px] text-slate-500">
        {multi
          ? "Mehrere Optionen wählen, dann speichern."
          : bet.resolved_outcome
            ? "Aufgelöst – Klick aktualisiert."
            : "Gewinner-Option wählen, um aufzulösen."}
      </p>
      {error && <p className="mt-1 text-[10px] text-red-400">{error}</p>}
    </div>
  );
}
