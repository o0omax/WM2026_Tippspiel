import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { getNow } from "@/lib/time/server";
import { AuswertungClient } from "./auswertung-client";

export const dynamic = "force-dynamic";

export default async function AuswertungPage() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) redirect("/login");

  const [board, balance, timeline, matches, now] = await Promise.all([
    repo.getLeaderboard("all"),
    repo.getMoneyBalance(),
    repo.getMoneyTimeline(),
    repo.listMatches(),
    getNow(),
  ]);
  const final = matches.find((m) => m.stage === "final");
  const tournamentOver = final?.status === "finished";

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold">Auswertung &amp; Gewinner</h1>
        <p className="text-sm text-slate-400">
          Sieger der Kategorien und die große Was-wäre-wenn-Wettkasse.
        </p>
      </header>

      {/* key: bei neuem (simuliertem) Zeitpunkt frisch aus den Props starten */}
      <AuswertungClient
        key={now.toISOString()}
        board={board}
        balance={balance}
        timeline={timeline}
        currentUserId={viewer.id}
        tournamentOver={tournamentOver}
      />
    </main>
  );
}
