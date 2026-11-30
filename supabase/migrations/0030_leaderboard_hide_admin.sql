-- =============================================================================
-- WM 2026 Tipprunde – Spielleitung/Admin aus der Tabelle ausblenden.
-- Der Admin-Account ("spielleitung") tippt nicht mit und soll nicht im
-- Leaderboard erscheinen. Reine View-Änderung an get_leaderboard().
-- =============================================================================

create or replace function public.get_leaderboard()
returns table (
  player_id uuid,
  name text,
  standard_points numeric,
  handicap_points numeric,
  special_points numeric,
  correct_tips bigint,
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
    coalesce(g.std, 0)  as standard_points,
    coalesce(g.hcp, 0)  as handicap_points,
    coalesce(s.pts, 0)  as special_points,
    coalesce(g.correct, 0) + coalesce(s.correct, 0) as correct_tips,
    coalesce(g.std, 0) + coalesce(g.hcp, 0) + coalesce(s.pts, 0) as total_points
  from public.players p
  left join (
    select player_id,
           sum(points_awarded) filter (
             where bet_type in ('1x2', 'double_chance', 'over_under', 'btts')
           ) as std,
           sum(points_awarded) filter (
             where bet_type in ('handicap', 'euro_handicap')
           ) as hcp,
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
  where p.is_admin = false
  order by total_points desc, correct_tips desc, p.name asc;
$$;

revoke all on function public.get_leaderboard() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;
