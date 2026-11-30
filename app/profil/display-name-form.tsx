"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function DisplayNameForm({ currentName }: { currentName: string }) {
  const router = useRouter();
  const [name, setName] = useState(currentName);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    const { error } = await createClient().rpc("update_my_name", {
      p_name: name,
    });
    setBusy(false);
    if (error) {
      setError("Speichern fehlgeschlagen.");
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="rounded-xl border border-white/10 bg-[#13294B] p-4">
      <label className="mb-1 block text-xs uppercase tracking-wide text-slate-400">
        Anzeigename (so sehen dich die anderen)
      </label>
      <div className="flex gap-2">
        <input
          value={name}
          maxLength={40}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
          }}
          className="flex-1 rounded-lg border border-white/10 bg-[#0B1E36] px-3 py-2 text-sm text-slate-100 outline-none focus:border-orange-500"
          placeholder="z. B. Max"
        />
        <button
          type="button"
          onClick={save}
          disabled={busy || !name.trim() || name === currentName}
          className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
        >
          {busy ? "…" : "Speichern"}
        </button>
      </div>
      {saved && <p className="mt-1 text-[11px] text-emerald-400">Gespeichert.</p>}
      {error && <p className="mt-1 text-[11px] text-red-400">{error}</p>}
    </div>
  );
}
