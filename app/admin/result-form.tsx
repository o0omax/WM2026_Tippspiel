"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { MatchRow } from "@/lib/types";

export function ResultForm({ match }: { match: MatchRow }) {
  const router = useRouter();
  const [home, setHome] = useState(String(match.home_score ?? 0));
  const [away, setAway] = useState(String(match.away_score ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    const { error } = await createClient().rpc("admin_set_match_result", {
      p_match_id: match.id,
      p_home: Number(home),
      p_away: Number(away),
    });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    setSaved(true);
    router.refresh();
  }

  async function reset() {
    setBusy(true);
    setError(null);
    setSaved(false);
    const { error } = await createClient().rpc("admin_reset_match_result", {
      p_match_id: match.id,
    });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    setHome("0");
    setAway("0");
    router.refresh();
  }

  return (
    <div className="rounded-lg border border-white/10 bg-[#13294B] p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="truncate text-sm font-medium">
          {match.home_team} – {match.away_team}
        </span>
        <span className="shrink-0 text-[10px] uppercase text-slate-400">
          {match.status}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={0}
          value={home}
          onChange={(e) => setHome(e.target.value)}
          className="w-14 rounded border border-white/10 bg-[#0B1E36] px-2 py-1.5 text-center text-sm"
        />
        <span className="text-slate-500">:</span>
        <input
          type="number"
          min={0}
          value={away}
          onChange={(e) => setAway(e.target.value)}
          className="w-14 rounded border border-white/10 bg-[#0B1E36] px-2 py-1.5 text-center text-sm"
        />
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="ml-auto rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
        >
          {busy ? "…" : "Speichern"}
        </button>
      </div>
      {match.status === "finished" && (
        <button
          type="button"
          onClick={reset}
          disabled={busy}
          className="mt-2 text-[11px] font-medium text-red-400 hover:underline disabled:opacity-50"
        >
          Ergebnis zurücksetzen
        </button>
      )}
      {saved && <p className="mt-1 text-[10px] text-emerald-400">Gespeichert + Punkte neu berechnet.</p>}
      {error && <p className="mt-1 text-[10px] text-red-400">{error}</p>}
    </div>
  );
}
