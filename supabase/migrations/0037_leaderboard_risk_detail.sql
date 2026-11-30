-- =============================================================================
-- WM 2026 Tipprunde – Leaderboard: Detail zum Risiko-Volltreffer.
--
-- Erweitert get_leaderboard() so, dass zur höchsten getroffenen Einzelquote
-- auch das zugehörige Spiel + der Tipp mitgeliefert wird. Sonst ist die nackte
-- Quoten-Zahl in der "Risiko-Meister"-Tabelle nicht nachvollziehbar.
--
-- Felder: highest_hit_home / _away (Teams), highest_hit_pick (Ausgang),
-- highest_hit_bet_type (Wettart), highest_hit_line (Handicap-Linie).
-- =============================================================================

drop function if exists public.get_leaderboard(text);

create or replace function public.get_leaderboard(stage_filter text default 'all')
returns table (
  player_id uuid,
  name text,
  standard_points numeric,
  standard_count bigint,
  handicap_points numeric,
  handicap_count bigint,
  special_points numeric,
  correct_tips bigint,
  correct_games bigint,
  total_tips bigint,
  highest_hit_odd numeric,
  highest_hit_home text,
  highest_hit_away text,
  highest_hit_pick text,
  highest_hit_bet_type text,
  highest_hit_line numeric,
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
    coalesce(g.std, 0)            as standard_points,
    coalesce(g.std_cnt, 0)        as standard_count,
    coalesce(g.hcp, 0)            as handicap_points,
    coalesce(g.hcp_cnt, 0)        as handicap_count,
    coalesce(s.pts, 0)            as special_points,
    coalesce(g.correct, 0) + coalesce(s.correct, 0) as correct_tips,
    coalesce(g.correct, 0)        as correct_games,
    coalesce(g.total_cnt, 0)      as total_tips,
    coalesce(ho.odd, 0)           as highest_hit_odd,
    ho.home_team                  as highest_hit_home,
    ho.away_team                  as highest_hit_away,
    ho.pick                       as highest_hit_pick,
    ho.bet_type                   as highest_hit_bet_type,
    ho.line                       as highest_hit_line,
    coalesce(g.std, 0) + coalesce(g.hcp, 0) + coalesce(s.pts, 0) as total_points
  from public.players p
  left join (
    select
      b.player_id,
      sum(b.points_awarded) filter (
        where b.bet_type in ('1x2', 'double_chance', 'over_under', 'btts')
      )                                                         as std,
      count(*) filter (
        where b.bet_type in ('1x2', 'double_chance', 'over_under', 'btts')
      )                                                         as std_cnt,
      sum(b.points_awarded) filter (
        where b.bet_type in ('handicap', 'euro_handicap')
      )                                                         as hcp,
      count(*) filter (
        where b.bet_type in ('handicap', 'euro_handicap')
      )                                                         as hcp_cnt,
      count(*)                                                  as total_cnt,
      count(*) filter (where b.points_awarded > 0)              as correct
    from public.bets b
    join public.matches m on m.id = b.match_id
    where b.points_awarded is not null
      and (
        stage_filter = 'all'
        or (stage_filter = 'group' and m.stage = 'group')
        or (stage_filter = 'ko'    and m.stage <> 'group')
      )
    group by b.player_id
  ) g on g.player_id = p.id
  -- bester Einzeltreffer (höchste realisierte Quote) je Spieler
  left join lateral (
    select
      b2.points_awarded / nullif(m2.multiplier, 0) as odd,
      m2.home_team,
      m2.away_team,
      b2.pick::text                                as pick,
      b2.bet_type::text                            as bet_type,
      b2.handicap_line                             as line
    from public.bets b2
    join public.matches m2 on m2.id = b2.match_id
    where b2.player_id = p.id
      and b2.points_awarded > 0
      and (
        stage_filter = 'all'
        or (stage_filter = 'group' and m2.stage = 'group')
        or (stage_filter = 'ko'    and m2.stage <> 'group')
      )
    order by b2.points_awarded / nullif(m2.multiplier, 0) desc nulls last
    limit 1
  ) ho on true
  left join (
    select
      player_id,
      sum(points_awarded)                          as pts,
      count(*) filter (where points_awarded > 0)   as correct
    from public.special_bet_picks
    where points_awarded is not null
      and stage_filter = 'all'
    group by player_id
  ) s on s.player_id = p.id
  where p.is_admin = false
  order by total_points desc, correct_tips desc, p.name asc;
$$;

revoke all on function public.get_leaderboard(text) from public, anon;
grant execute on function public.get_leaderboard(text) to authenticated;
