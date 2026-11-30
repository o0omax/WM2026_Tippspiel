import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { getNow } from "@/lib/time/server";
import { SpecialBetCard, type SpecialPickEntry } from "./special-bet-card";

export const dynamic = "force-dynamic";

export default async function SonderwettenPage() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) redirect("/login");

  // Sichtbare Picks: eigene immer, fremde erst ab Abgabeschluss (Produktion:
  // RLS-Policy auf special_bet_picks, Demo: simulierte Zeit im Repository).
  const [specials, allPicks, now] = await Promise.all([
    repo.listSpecials(),
    repo.listVisibleSpecialPicks(),
    getNow(),
  ]);

  // Picks je Sonderwette bündeln (für die Mitspieler-Liste).
  const picksByBet = new Map<string, SpecialPickEntry[]>();
  for (const p of allPicks) {
    const list = picksByBet.get(p.special_bet_id) ?? [];
    list.push({
      player_id: p.player_id,
      name: p.name,
      pick: p.pick,
      points: p.points_awarded,
      isMe: p.player_id === viewer.id,
    });
    picksByBet.set(p.special_bet_id, list);
  }

  const nowMs = now.getTime();

  // Alphabetisch nach Titel, aber die 12 Gruppensieger ans Ende.
  const bets = specials.slice().sort((a, b) => {
    const ga = a.type === "group_winner" ? 1 : 0;
    const gb = b.type === "group_winner" ? 1 : 0;
    if (ga !== gb) return ga - gb;
    return a.title.localeCompare(b.title, "de");
  });

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold">Sonderwetten</h1>
        <p className="text-sm text-slate-400">
          Vor Turnierstart – pro Wette eine Auswahl.
        </p>
      </header>

      {/* key: bei neuem (simuliertem) Zeitpunkt frisch aus den Props starten */}
      <div key={now.toISOString()} className="flex flex-col gap-2">
        {bets.map((bet, i) => {
          const betPicks = picksByBet.get(bet.id) ?? [];
          const myPick = betPicks.find((p) => p.isMe)?.pick ?? null;
          return (
            <SpecialBetCard
              key={bet.id}
              bet={bet}
              myPick={myPick}
              picks={betPicks}
              locked={Date.parse(bet.lock_at) <= nowMs}
              defaultOpen={i === 0}
            />
          );
        })}
        {bets.length === 0 && (
          <p className="text-sm text-slate-400">
            Noch keine Sonderwetten angelegt.
          </p>
        )}
      </div>
    </main>
  );
}
