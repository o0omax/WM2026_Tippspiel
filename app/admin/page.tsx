import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { IS_DEMO } from "@/lib/mode";
import type { MatchRow, SpecialBetRow } from "@/lib/types";
import { ResultForm } from "./result-form";
import { SpecialResolve } from "./special-resolve";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  // Im Demo-Modus gibt es keine Verwaltung (keine Datenbank).
  if (IS_DEMO) redirect("/tippen");

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: player } = await supabase
    .from("players")
    .select("is_admin")
    .eq("id", user.id)
    .single();
  if (!player?.is_admin) redirect("/");

  const [matchesRes, specialsRes] = await Promise.all([
    supabase
      .from("matches")
      .select("*")
      .order("kickoff", { ascending: true })
      .limit(300),
    supabase.from("special_bets").select("*").order("created_at"),
  ]);
  const matches = (matchesRes.data ?? []) as MatchRow[];
  const specials = (specialsRes.data ?? []) as SpecialBetRow[];

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold">Admin</h1>
        <p className="text-sm text-slate-400">
          Ergebnisse korrigieren &amp; Sonderwetten auflösen.
        </p>
      </header>

      <section className="mb-6">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">
          Ergebnisse (alle Spiele)
        </h2>
        <div className="flex flex-col gap-2">
          {matches.map((m) => (
            <ResultForm key={m.id} match={m} />
          ))}
          {matches.length === 0 && (
            <p className="text-xs text-slate-500">
              Noch keine angepfiffenen Spiele.
            </p>
          )}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">
          Sonderwetten auflösen
        </h2>
        <div className="flex flex-col gap-2">
          {specials.map((sb) => (
            <SpecialResolve key={sb.id} bet={sb} />
          ))}
          {specials.length === 0 && (
            <p className="text-xs text-slate-500">Keine Sonderwetten.</p>
          )}
        </div>
      </section>
    </main>
  );
}
