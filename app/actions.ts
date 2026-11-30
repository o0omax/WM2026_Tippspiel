"use server";

// Server Actions – der EINZIGE Weg, auf dem Client-Komponenten Daten lesen
// oder schreiben. Sie delegieren an das Repository des aktiven Modus, d. h.
// dieselbe UI funktioniert gegen Supabase (Produktion) und gegen den Snapshot
// (Demo). Server Actions sind öffentliche Endpunkte -> Eingaben hart prüfen.

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { IS_DEMO } from "@/lib/mode";
import { createRepo } from "@/lib/data";
import type { PlayerTip, WriteResult } from "@/lib/data";
import { DEMO_NOW_COOKIE } from "@/lib/time/constants";
import { DEMO_RANGE } from "@/lib/demo/timeline";
import { DEMO_BETS_COOKIE, DEMO_SPECIALS_COOKIE } from "@/lib/demo/visitor";
import type {
  BetType,
  LeaderboardPeriod,
  LeaderboardRow,
  MoneyBalanceRow,
  MoneyTimelineRow,
  Outcome,
  TrendRow,
} from "@/lib/types";

const BET_TYPES: readonly BetType[] = ["1x2", "handicap"];
const OUTCOMES: readonly Outcome[] = ["1", "X", "2"];
const PERIODS: readonly LeaderboardPeriod[] = ["all", "group", "ko"];

const isId = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 64;

const INVALID: WriteResult = { ok: false, error: "Ungültige Eingabe." };

async function authorized(): Promise<boolean> {
  return (await (await createRepo()).getViewer()) !== null;
}

/** Nach jedem Schreibvorgang alle Seiten neu rendern (Tipps wirken überall). */
function refreshAll() {
  revalidatePath("/", "layout");
}

// --- Tipps -------------------------------------------------------------------

export async function saveBetAction(input: {
  match_id: string;
  bet_type: BetType;
  pick: Outcome;
  handicap_line: number | null;
}): Promise<WriteResult> {
  const line = input.handicap_line;
  if (
    !isId(input.match_id) ||
    !BET_TYPES.includes(input.bet_type) ||
    !OUTCOMES.includes(input.pick) ||
    (input.bet_type === "handicap" && input.pick === "X") ||
    (input.bet_type === "handicap" ? typeof line !== "number" || !Number.isFinite(line) : line !== null)
  ) {
    return INVALID;
  }
  if (!(await authorized())) return { ok: false, error: "Nicht angemeldet." };
  const result = await (await createRepo()).saveBet(input);
  if (result.ok) refreshAll();
  return result;
}

export async function deleteBetAction(matchId: string): Promise<WriteResult> {
  if (!isId(matchId)) return INVALID;
  if (!(await authorized())) return { ok: false, error: "Nicht angemeldet." };
  const result = await (await createRepo()).deleteBet(matchId);
  if (result.ok) refreshAll();
  return result;
}

export async function saveSpecialPickAction(
  specialBetId: string,
  pick: string | string[],
): Promise<WriteResult> {
  const keys = Array.isArray(pick) ? pick : [pick];
  if (!isId(specialBetId) || keys.length === 0 || keys.length > 8 || !keys.every(isId)) {
    return INVALID;
  }
  if (!(await authorized())) return { ok: false, error: "Nicht angemeldet." };
  const result = await (await createRepo()).saveSpecialPick(specialBetId, pick);
  if (result.ok) refreshAll();
  return result;
}

// --- Lesen (Client-Nachladen) ------------------------------------------------

export async function fetchLeaderboardAction(
  period: LeaderboardPeriod,
): Promise<{ rows: LeaderboardRow[]; trend: TrendRow[] } | null> {
  if (!PERIODS.includes(period) || !(await authorized())) return null;
  const repo = await createRepo();
  const [rows, trend] = await Promise.all([repo.getLeaderboard(period), repo.getTrend(period)]);
  return { rows, trend };
}

export async function fetchAuswertungAction(): Promise<{
  board: LeaderboardRow[];
  balance: MoneyBalanceRow[];
  timeline: MoneyTimelineRow[];
} | null> {
  if (!(await authorized())) return null;
  const repo = await createRepo();
  const [board, balance, timeline] = await Promise.all([
    repo.getLeaderboard("all"),
    repo.getMoneyBalance(),
    repo.getMoneyTimeline(),
  ]);
  return { board, balance, timeline };
}

export async function fetchPlayerTipsAction(playerId: string): Promise<PlayerTip[] | null> {
  if (!isId(playerId) || !(await authorized())) return null;
  return (await createRepo()).getPlayerTips(playerId);
}

// --- Demo-Steuerung ------------------------------------------------------------

/** Simulierten Zeitpunkt setzen (nur Demo). */
export async function setDemoTimeAction(iso: string): Promise<void> {
  if (!IS_DEMO) return;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return;
  const clamped = new Date(Math.min(DEMO_RANGE.max, Math.max(DEMO_RANGE.min, t)));
  (await cookies()).set(DEMO_NOW_COOKIE, clamped.toISOString(), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
  });
  refreshAll();
}

/** Demo zurücksetzen: Besucher-Tipps + Zeitpunkt löschen (nur Demo). */
export async function resetDemoAction(): Promise<void> {
  if (!IS_DEMO) return;
  const store = await cookies();
  store.delete(DEMO_NOW_COOKIE);
  store.delete(DEMO_BETS_COOKIE);
  store.delete(DEMO_SPECIALS_COOKIE);
  refreshAll();
}
