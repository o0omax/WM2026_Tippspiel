import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { getNow } from "@/lib/time/server";
import { IS_DEMO } from "@/lib/mode";
import { LeaderboardLive } from "./leaderboard-live";

export const dynamic = "force-dynamic";

export default async function LeaderboardPage() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) redirect("/login");

  const [initial, initialTrends, now] = await Promise.all([
    repo.getLeaderboard("all"),
    repo.getTrend("all"),
    getNow(),
  ]);

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold">Tabelle</h1>
        <p className="text-sm text-slate-400">
          {IS_DEMO
            ? "Stand zum gewählten Demo-Zeitpunkt. Umschaltbar auf die Einheits-Tabelle."
            : "Live – aktualisiert automatisch. Umschaltbar auf die Einheits-Tabelle."}
        </p>
      </header>

      {/* key: bei neuem (simuliertem) Zeitpunkt frisch aus den Props starten */}
      <LeaderboardLive
        key={now.toISOString()}
        initial={initial}
        initialTrends={initialTrends}
        currentUserId={viewer.id}
      />
    </main>
  );
}
