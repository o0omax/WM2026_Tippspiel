import Link from "next/link";
import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { IS_DEMO } from "@/lib/mode";
import { fmtPoints } from "@/lib/format";
import LogoutButton from "../logout-button";
import { DisplayNameForm } from "./display-name-form";
import { DemoResetButton } from "@/app/_components/demo-reset-button";

export const dynamic = "force-dynamic";

export default async function ProfilPage() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) redirect("/login");

  const rows = await repo.getLeaderboard("all");
  const idx = rows.findIndex((r) => r.player_id === viewer.id);
  const me = idx >= 0 ? rows[idx] : null;
  const player = { name: viewer.name, is_admin: viewer.isAdmin };

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold">Mein Profil</h1>
      </header>

      <section className="rounded-xl border border-white/10 bg-[#13294B] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-orange-600 text-lg font-bold">
            {(player?.name ?? "?").charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="text-lg font-bold">
              {player?.name ?? "Unbekannt"}
            </div>
            {player?.is_admin && (
              <span className="rounded bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                Admin
              </span>
            )}
          </div>
        </div>
      </section>

      {IS_DEMO ? (
        <p className="mt-3 rounded-xl border border-white/10 bg-[#13294B] p-4 text-sm text-slate-300">
          Du bist als Demo-Besucher unterwegs. Deine Tipps liegen nur in diesem
          Browser (Cookies) und werden zum gewählten Demo-Zeitpunkt gewertet –
          die echte Datenbank wird nie berührt.
        </p>
      ) : (
        <div className="mt-3">
          <DisplayNameForm currentName={player?.name ?? ""} />
        </div>
      )}

      {me && (
        <section className="mt-3 grid grid-cols-2 gap-3">
          <Stat label="Position" value={`${idx + 1}.`} />
          <Stat label="Gesamtpunkte" value={fmtPoints(me.total_points)} />
          <Stat label="Standard" value={fmtPoints(me.standard_points)} />
          <Stat label="Handicap" value={fmtPoints(me.handicap_points)} />
          <Stat label="Sonderwetten" value={fmtPoints(me.special_points)} />
          <Stat label="Richtige Tipps" value={String(Number(me.correct_tips))} />
        </section>
      )}

      {player?.is_admin && (
        <Link
          href="/admin"
          className="mt-3 block rounded-xl border border-orange-500/40 bg-[#13294B] px-4 py-3 text-center text-sm font-semibold text-orange-300 active:scale-[0.99]"
        >
          Admin-Bereich →
        </Link>
      )}

      <div className="mt-6">{IS_DEMO ? <DemoResetButton /> : <LogoutButton />}</div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#13294B] p-3">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">
        {label}
      </div>
      <div className="mt-1 text-xl font-extrabold tabular-nums">{value}</div>
    </div>
  );
}
