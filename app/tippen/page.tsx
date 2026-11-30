import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { getNow } from "@/lib/time/server";
import { IS_DEMO } from "@/lib/mode";
import type { BetRow, VisibleBet } from "@/lib/types";
import { TippenView, type CardModel } from "./tippen-view";

export const dynamic = "force-dynamic";

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export default async function TippenPage() {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) redirect("/login");

  const [matches, odds, bets, now] = await Promise.all([
    repo.listMatches(),
    repo.listOdds(),
    repo.listVisibleBets(),
    getNow(),
  ]);
  const nowMs = now.getTime();

  const oddsByMatch = groupBy(odds, (o) => o.match_id);
  const betsByMatch = groupBy(bets, (b) => b.match_id);

  const cards: CardModel[] = matches.map((match) => {
    const matchBets = betsByMatch.get(match.id) ?? [];
    const mine = matchBets.find((b) => b.player_id === viewer.id);
    const myBet: BetRow | null = mine
      ? {
          id: mine.id,
          player_id: mine.player_id,
          match_id: mine.match_id,
          bet_type: mine.bet_type,
          pick: mine.pick,
          handicap_line: mine.handicap_line,
          points_awarded: mine.points_awarded,
          locked: mine.locked,
        }
      : null;

    const visibleBets: VisibleBet[] = matchBets.map((b) => ({
      player_id: b.player_id,
      player_name: b.player_id === viewer.id ? "Du" : b.player_name,
      bet_type: b.bet_type,
      pick: b.pick,
      handicap_line: b.handicap_line,
      points: b.points_awarded,
    }));

    return {
      match,
      odds: oddsByMatch.get(match.id) ?? [],
      myBet,
      visibleBets,
      started: Date.parse(match.kickoff) <= nowMs,
    };
  });

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <header className="mb-6">
        <h1 className="text-3xl font-extrabold tracking-tight">
          WM Tippspiel 2026
        </h1>
        <p className="mt-1 text-sm font-medium text-orange-400">
          Das ultimative Tippspiel für die Fußball-Weltmeisterschaft – wer
          rasiert die Rangliste?
        </p>
        <p className="mt-3 text-sm text-slate-400">
          Pro Spiel zählt genau eine Wette – Standard oder Handicap.
          {IS_DEMO &&
            " Deine Demo-Tipps bleiben nur in deinem Browser und werden zum gewählten Zeitpunkt gewertet."}
        </p>
      </header>

      {/* key: bei neuem (simuliertem) Zeitpunkt frisch aus den Props starten */}
      <TippenView key={now.toISOString()} cards={cards} />
    </main>
  );
}
