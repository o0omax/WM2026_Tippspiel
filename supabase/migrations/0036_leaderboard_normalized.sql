-- =============================================================================
-- WM 2026 Tipprunde – Leaderboard: normalisierte Spezial-Tabellen.
--
-- Erweitert get_leaderboard() um:
--   * stage_filter ('all' | 'group' | 'ko') – Zeitraum-Filter (Phasen-Tabs).
--     'ko' = alle K.-o.-Spiele (alles außer 'group'). Sonderwetten zählen nur
--     in der Gesamttabelle ('all'), da sie keinen Phasenbezug haben.
--   * Anzahl ABGEGEBENER (= gewerteter) Tipps je Kategorie, damit der Client
--     fair normalisieren kann (Ø Punkte pro Tipp, Trefferquote).
--   * highest_hit_odd – höchste TATSÄCHLICH GETROFFENE Einzelquote (Risiko).
--
-- Hinweis zur Quote: points_awarded = round(quote * matches.multiplier, 2).
-- Die realisierte Einzelquote ist also points_awarded / multiplier.
--
-- Genormt wird über GEWERTETE Tipps (points_awarded is not null), nicht über
-- alle je abgegebenen – sonst würden Spieler für noch nicht gespielte Tipps
-- bestraft. Das ist die mathematisch faire Normalisierung.
-- =============================================================================

-- Alte 0-Argument-Variante entfernen, sonst ist get_leaderboard() durch den
-- Default-Parameter mehrdeutig (Overload-Konflikt).
drop function if exists public.get_leaderboard();

create or replace function public.get_leaderboard(stage_filter text default 'all')
returns table (
  player_id uuid,
  name text,
  standard_points numeric,
  standard_count bigint,
  handicap_points numeric,
  handicap_count bigint,
  special_points numeric,
  correct_tips bigint,    -- erfolgreiche Tipps gesamt (Spiele + Sonderwetten), für ✓-Anzeige
  correct_games bigint,   -- erfolgreiche SPIEL-Tipps (Zähler der Trefferquote)
  total_tips bigint,      -- gewertete SPIEL-Tipps gesamt (Nenner der Trefferquote)
  highest_hit_odd numeric,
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
    coalesce(g.max_odd, 0)        as highest_hit_odd,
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
      count(*) filter (where b.points_awarded > 0)              as correct,
      -- höchste realisierte Einzelquote unter den Treffern
      max(b.points_awarded / nullif(m.multiplier, 0))
        filter (where b.points_awarded > 0)                     as max_odd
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
  left join (
    select
      player_id,
      sum(points_awarded)                          as pts,
      count(*) filter (where points_awarded > 0)   as correct
    from public.special_bet_picks
    where points_awarded is not null
      and stage_filter = 'all'   -- Sonderwetten nur in der Gesamttabelle
    group by player_id
  ) s on s.player_id = p.id
  where p.is_admin = false
  order by total_points desc, correct_tips desc, p.name asc;
$$;

revoke all on function public.get_leaderboard(text) from public, anon;
grant execute on function public.get_leaderboard(text) to authenticated;
