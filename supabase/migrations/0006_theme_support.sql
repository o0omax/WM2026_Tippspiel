-- =============================================================================
-- WM 2026 Tipprunde – Phase 3.5: UI-Support
--  - Gruppen-Label an matches (für Akkordeons "Gruppe A/B/...")
--  - Leaderboard splittet Spiel-Punkte in Standard (1x2) vs. Handicap
-- =============================================================================

-- Gruppen-Label (nur Gruppenphase relevant; KO-Spiele = null).
alter table public.matches
  add column if not exists group_label text;

-- get_leaderboard neu: Standard- und Handicap-Punkte getrennt ausweisen.
drop function if exists public.get_leaderboard();

create or replace function public.get_leaderboard()
returns table (
  player_id uuid,
  name text,
  standard_points numeric,   -- Punkte aus 1x2-Tipps
  handicap_points numeric,   -- Punkte aus Handicap-Tipps
  special_points numeric,    -- Punkte aus Sonderwetten
  correct_tips bigint,       -- Anzahl Tipps mit points_awarded > 0 (Spiele + Sonder)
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
           sum(points_awarded) filter (where bet_type = '1x2')      as std,
           sum(points_awarded) filter (where bet_type = 'handicap') as hcp,
           count(*) filter (where points_awarded > 0)               as correct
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
