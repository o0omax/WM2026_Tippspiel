"use client";

import { useTransition } from "react";
import { resetDemoAction } from "@/app/actions";

/** Löscht Demo-Tipps + simulierten Zeitpunkt (nur Cookies des Besuchers). */
export function DemoResetButton() {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(() => resetDemoAction())}
      className="w-full rounded-lg border border-white/10 bg-[#13294B] px-4 py-3 text-sm font-medium text-slate-200 transition hover:border-white/20 active:scale-[0.99] disabled:opacity-50"
    >
      {pending ? "Setze zurück…" : "Demo zurücksetzen (Tipps + Zeit)"}
    </button>
  );
}
