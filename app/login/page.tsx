"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { codeToEmail, codeToPassword } from "@/lib/auth-codes";

export default function LoginPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: codeToEmail(code),
      password: codeToPassword(code),
    });

    if (error) {
      setError("Ungültiger Zugangscode.");
      setLoading(false);
      return;
    }

    // Middleware leitet eingeloggte Nutzer von /login auf / weiter.
    router.replace("/");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mb-3 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-600 text-2xl">
            ⚽
          </div>
          <h1 className="text-2xl font-bold">WM 2026 Tipprunde</h1>
          <p className="mt-1 text-sm text-slate-400">
            Melde dich mit deinem persönlichen Zugangscode an.
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="code"
              className="mb-1 block text-sm font-medium text-slate-300"
            >
              Zugangscode
            </label>
            <input
              id="code"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#13294B] px-4 py-3 text-base text-slate-100 placeholder:text-slate-500 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
              placeholder="z. B. spieler1"
              required
            />
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={loading || code.trim().length === 0}
            className="w-full rounded-lg bg-orange-600 px-4 py-3 text-base font-semibold text-white transition hover:bg-orange-500 active:scale-[0.99] disabled:opacity-50"
          >
            {loading ? "Anmelden…" : "Anmelden"}
          </button>
        </form>
      </div>
    </main>
  );
}
