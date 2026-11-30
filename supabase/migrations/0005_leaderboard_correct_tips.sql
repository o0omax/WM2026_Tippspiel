-- =============================================================================
-- WM 2026 Tipprunde – Phase 3: Leaderboard um "richtige Tipps" erweitern
-- (Rückgabe-Signatur ändert sich -> drop + recreate statt replace.)
-- =============================================================================

drop function if exists public.get_leaderboard();

create or replace function public.get_leaderboard()
returns table (
  player_id uuid,
  name text,
  game_points numeric,
  special_points numeric,
  correct_tips bigint,    -- Anzahl Tipps mit points_awarded > 0 (Spiele + Sonder)
  total_points numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as player_id,
    p.name,
    coalesce(g.pts, 0) as game_points,
    coalesce(s.pts, 0) as special_points,
    coalesce(g.correct, 0) + coalesce(s.correct, 0) as correct_tips,
    coalesce(g.pts, 0) + coalesce(s.pts, 0) as total_points
  from public.players p
  left join (
    select player_id,
           sum(points_awarded) as pts,
           count(*) filter (where points_awarded > 0) as correct
    from public.bets
    where points_awarded is not null
    group by player_id
  ) g on g.player_id = p.id
  left join (
    select player_id,
           sum(points_awarded) as pts,
           count(*) filter (where points_awarded > 0) as correct
    from public.special_bet_picks
    where points_awarded is not null
    group by player_id
  ) s on s.player_id = p.id
  order by total_points desc, correct_tips desc, p.name asc;
$$;

revoke all on function public.get_leaderboard() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;
