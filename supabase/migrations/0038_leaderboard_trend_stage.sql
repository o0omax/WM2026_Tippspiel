-- =============================================================================
-- WM 2026 Tipprunde – Trendverlauf phasen-abhängig machen.
--
-- Bisher rankte get_leaderboard_trend() IMMER über alle beendeten Spiele –
-- unabhängig vom aktiven Phasen-Tab. Auf dem KO-Tab (evtl. nur 1 Spiel) wurden
-- so 5 Trend-Slots aus Gruppenphasen-Spielen gezeigt, die nicht zur Tabelle
-- passen. Jetzt nimmt der Trend denselben stage_filter wie get_leaderboard():
--   * 'all'   – alle beendeten Spiele
--   * 'group' – nur Gruppenphase
--   * 'ko'    – alle K.-o.-Spiele (alles außer 'group')
-- Der Trend zeigt also die Rang-Änderung INNERHALB der gerade gewählten Tabelle.
-- =============================================================================

-- Alte 0-Argument-Variante entfernen (sonst Overload-Konflikt durch Default).
drop function if exists public.get_leaderboard_trend();

create or replace function public.get_leaderboard_trend(stage_filter text default 'all')
returns table (
  player_id uuid,
  trend text[]
)
language sql
stable
security definer
set search_path = public
as $$
  with finished as (
    -- beendete Spiele der gewählten Phase, chronologisch durchnummeriert
    select m.id,
           row_number() over (order by m.kickoff, m.id) as seq
    from public.matches m
    where m.status = 'finished'
      and (
        stage_filter = 'all'
        or (stage_filter = 'group' and m.stage = 'group')
        or (stage_filter = 'ko'    and m.stage <> 'group')
      )
  ),
  match_pts as (
    -- Punkte je Spieler und Spiel (Standard + Handicap)
    select b.player_id, b.match_id, sum(b.points_awarded) as pts
    from public.bets b
    where b.points_awarded is not null
    group by b.player_id, b.match_id
  ),
  cum as (
    -- kumulierter Punktestand jedes Spielers nach jedem beendeten Spiel
    select p.id as player_id,
           f.seq,
           coalesce((
             select sum(mp.pts)
             from match_pts mp
             join finished f2 on f2.id = mp.match_id
             where mp.player_id = p.id
               and f2.seq <= f.seq
           ), 0) as cum_pts
    from public.players p
    cross join finished f
    where p.is_admin = false
  ),
  ranked as (
    select player_id,
           seq,
           rank() over (partition by seq order by cum_pts desc) as rnk
    from cum
  ),
  deltas as (
    select player_id,
           seq,
           rnk,
           -- vor dem ersten Spiel sind alle gleichauf (Rang 1)
           coalesce(
             lag(rnk) over (partition by player_id order by seq),
             1
           ) as prev_rnk
    from ranked
  ),
  windowed as (
    select d.player_id,
           d.seq,
           case
             when d.rnk < d.prev_rnk then 'up'
             when d.rnk > d.prev_rnk then 'down'
             else 'equal'
           end as dir,
           row_number() over (
             partition by d.player_id order by d.seq desc
           ) as rn_desc
    from deltas d
  )
  select w.player_id,
         array_agg(w.dir order by w.seq) as trend
  from windowed w
  where w.rn_desc <= 5     -- nur die letzten 5 gewerteten Spiele der Phase
  group by w.player_id;
$$;

revoke all on function public.get_leaderboard_trend(text) from public, anon;
grant execute on function public.get_leaderboard_trend(text) to authenticated;
