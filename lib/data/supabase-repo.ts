// Produktions-Implementierung des Repositories: Supabase mit anon key +
// User-Session (Cookies). RLS ist die Sicherheitsgrenze – diese Klasse filtert
// nur zusätzlich, sie ersetzt die Policies nicht.

import { createClient } from "@/lib/supabase/server";
import type {
  BetRow,
  LeaderboardPeriod,
  LeaderboardRow,
  MatchRow,
  MoneyBalanceRow,
  MoneyTimelineRow,
  OddsRow,
  SpecialBetRow,
  TrendRow,
} from "@/lib/types";
import type {
  BetInput,
  PlayerTip,
  PlayerTipMatch,
  TippRepository,
  Viewer,
  VisibleBetRow,
  VisibleSpecialPick,
  WriteResult,
} from "./repo";

type Client = Awaited<ReturnType<typeof createClient>>;

/** PostgREST liefert max. 1000 Zeilen pro Anfrage -> seitenweise laden. */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await page(from, from + 999);
    const chunk = data ?? [];
    out.push(...chunk);
    if (chunk.length < 1000) break;
  }
  return out;
}

export class SupabaseRepository implements TippRepository {
  private clientPromise: Promise<Client> | null = null;
  private viewerPromise: Promise<Viewer | null> | null = null;

  constructor(private readonly now: number) {}

  private client(): Promise<Client> {
    return (this.clientPromise ??= createClient());
  }

  getViewer(): Promise<Viewer | null> {
    return (this.viewerPromise ??= (async () => {
      const supabase = await this.client();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;
      const { data } = await supabase
        .from("players")
        .select("name, is_admin")
        .eq("id", user.id)
        .single();
      return { id: user.id, name: data?.name ?? "Unbekannt", isAdmin: data?.is_admin === true };
    })());
  }

  private async viewerId(): Promise<string> {
    const viewer = await this.getViewer();
    if (!viewer) throw new Error("Nicht angemeldet.");
    return viewer.id;
  }

  async listMatches(): Promise<MatchRow[]> {
    const supabase = await this.client();
    const { data } = await supabase.from("matches").select("*").order("kickoff", { ascending: true });
    return (data ?? []) as MatchRow[];
  }

  async listOdds(): Promise<OddsRow[]> {
    const supabase = await this.client();
    return fetchAll<OddsRow>((from, to) =>
      supabase.from("odds").select("*").order("id", { ascending: true }).range(from, to),
    );
  }

  async listVisibleBets(): Promise<VisibleBetRow[]> {
    const supabase = await this.client();
    type Row = BetRow & { players: { name: string } | null };
    const rows = await fetchAll<Row>((from, to) =>
      supabase.from("bets").select("*, players(name)").order("id", { ascending: true }).range(from, to),
    );
    return rows.map(({ players, ...b }) => ({ ...b, player_name: players?.name ?? "Spieler" }));
  }

  async getLeaderboard(period: LeaderboardPeriod): Promise<LeaderboardRow[]> {
    const supabase = await this.client();
    const { data } = await supabase.rpc("get_leaderboard", { stage_filter: period });
    return (data ?? []) as LeaderboardRow[];
  }

  async getTrend(period: LeaderboardPeriod): Promise<TrendRow[]> {
    const supabase = await this.client();
    const { data } = await supabase.rpc("get_leaderboard_trend", { stage_filter: period });
    return (data ?? []) as TrendRow[];
  }

  async getMoneyBalance(): Promise<MoneyBalanceRow[]> {
    const supabase = await this.client();
    const { data } = await supabase.rpc("get_money_balance");
    return (data ?? []) as MoneyBalanceRow[];
  }

  async getMoneyTimeline(): Promise<MoneyTimelineRow[]> {
    const supabase = await this.client();
    const { data } = await supabase.rpc("get_money_timeline");
    return (data ?? []) as MoneyTimelineRow[];
  }

  async listSpecials(): Promise<SpecialBetRow[]> {
    const supabase = await this.client();
    const { data } = await supabase.from("special_bets").select("*").order("title");
    return (data ?? []) as SpecialBetRow[];
  }

  async listVisibleSpecialPicks(): Promise<VisibleSpecialPick[]> {
    const supabase = await this.client();
    type Row = Omit<VisibleSpecialPick, "name"> & { players: { name: string } | null };
    const { data } = await supabase
      .from("special_bet_picks")
      .select("special_bet_id, player_id, pick, points_awarded, players(name)");
    return ((data ?? []) as unknown as Row[]).map(({ players, ...p }) => ({
      ...p,
      name: players?.name ?? "—",
    }));
  }

  async getPlayerTips(playerId: string): Promise<PlayerTip[]> {
    const supabase = await this.client();
    type Raw = Omit<PlayerTip, "match"> & { matches: PlayerTipMatch | null };
    const { data, error } = await supabase
      .from("bets")
      .select(
        "id, bet_type, pick, handicap_line, points_awarded, matches(home_team, away_team, home_team_code, away_team_code, kickoff, stage, status, result, home_score, away_score)",
      )
      .eq("player_id", playerId);
    if (error) throw new Error(error.message);
    // RLS blendet fremde Tipps vor Anpfiff aus; zusätzlich eigene Zukunfts-Tipps.
    return ((data ?? []) as unknown as Raw[])
      .filter((r): r is Raw & { matches: PlayerTipMatch } =>
        r.matches != null && Date.parse(r.matches.kickoff) <= this.now,
      )
      .map(({ matches, ...r }) => ({ ...r, match: matches }))
      .sort((a, b) => Date.parse(b.match.kickoff) - Date.parse(a.match.kickoff));
  }

  async saveBet(input: BetInput): Promise<WriteResult> {
    const supabase = await this.client();
    const { error } = await supabase.from("bets").upsert(
      {
        player_id: await this.viewerId(),
        match_id: input.match_id,
        bet_type: input.bet_type,
        pick: input.pick,
        handicap_line: input.bet_type === "handicap" ? input.handicap_line : null,
      },
      { onConflict: "player_id,match_id" },
    );
    return error ? { ok: false, error: "Speichern nicht möglich (evtl. schon angepfiffen)." } : { ok: true };
  }

  async deleteBet(matchId: string): Promise<WriteResult> {
    const supabase = await this.client();
    const { error } = await supabase
      .from("bets")
      .delete()
      .eq("player_id", await this.viewerId())
      .eq("match_id", matchId);
    return error ? { ok: false, error: "Entfernen nicht möglich." } : { ok: true };
  }

  async saveSpecialPick(specialBetId: string, pick: string | string[]): Promise<WriteResult> {
    const supabase = await this.client();
    // Quoten-Snapshot SERVERSEITIG aus der Sonderwette ableiten, nicht vom
    // Client übernehmen – sonst ließe sich die Quote im Request manipulieren.
    const { data: bet } = await supabase
      .from("special_bets")
      .select("odds")
      .eq("id", specialBetId)
      .single();
    const odds = (bet?.odds ?? {}) as Record<string, number>;
    const odds_snapshot: Record<string, number> = {};
    for (const k of Array.isArray(pick) ? pick : [pick]) {
      if (typeof odds[k] === "number") odds_snapshot[k] = odds[k];
    }
    const { error } = await supabase.from("special_bet_picks").upsert(
      { player_id: await this.viewerId(), special_bet_id: specialBetId, pick, odds_snapshot },
      { onConflict: "player_id,special_bet_id" },
    );
    return error ? { ok: false, error: "Nicht möglich (evtl. geschlossen)." } : { ok: true };
  }
}
