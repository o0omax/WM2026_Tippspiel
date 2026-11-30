-- =============================================================================
-- WM 2026 Tipprunde – Trend-Rangfolge exakt an die angezeigte Tabelle koppeln.
--
-- Problem: get_leaderboard_trend() rankte je Spiel mit
--   rank() over (order by cum_pts desc)
-- also NUR nach Punkten und mit ties = gleicher Rang. Die sichtbare Tabelle
-- (get_leaderboard) sortiert dagegen strikt nach
--   total_points desc, correct_tips desc, name asc
-- Bei Punktgleichstand teilen sich im Trend mehrere Spieler denselben Rang,
-- während die Tabelle sie gestapelt (eindeutige Position) zeigt. Dann können
-- die Auf-/Abstiegs-Pfeile der sichtbaren Position widersprechen.
--
-- Fix: pro Spiel dieselben Tiebreaker wie die Tabelle verwenden und eine STRIKTE
-- Position vergeben (row_number statt rank):
--   order by cum_pts desc, cum_correct desc, name asc
-- cum_correct = kumulierte korrekte SPIEL-Tipps bis zum Spiel + (im 'all'-Filter)
-- die konstanten korrekten Sonderwetten – analog zu correct_tips der Tabelle.
-- Damit ist die Trend-Position je Spiel identisch zur Tabellen-Position; ein
-- Positionstausch erzeugt genau ein up und ein down passend zur Anzeige.
--
-- Zusätzlich: prev_rnk beim allerersten gewerteten Spiel = eigener Rang (statt 1)
-- -> das erste Spiel zeigt neutral 'equal' statt für fast alle künstlich 'down'.
-- =============================================================================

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
    -- Punkte + Treffer je Spieler und Spiel (Standard + Handicap)
    select b.player_id,
           b.match_id,
           sum(b.points_awarded)                        as pts,
           count(*) filter (where b.points_awarded > 0) as correct
    from public.bets b
    where b.points_awarded is not null
    group by b.player_id, b.match_id
  ),
  special as (
    -- konstante Sonderwetten-Basis je Spieler (Punkte + Treffer)
    select sp.player_id,
           sum(sp.points_awarded)                        as pts,
           count(*) filter (where sp.points_awarded > 0) as correct
    from public.special_bet_picks sp
    where sp.points_awarded is not null
    group by sp.player_id
  ),
  cum as (
    -- kumulierter Punktestand + kumulierte Treffer nach jedem beendeten Spiel;
    -- in 'all' inkl. konstanter Sonderwetten-Basis (wie in get_leaderboard()).
    select p.id as player_id,
           p.name,
           f.seq,
           coalesce((
             select sum(mp.pts)
             from match_pts mp
             join finished f2 on f2.id = mp.match_id
             where mp.player_id = p.id and f2.seq <= f.seq
           ), 0)
           + case when stage_filter = 'all' then coalesce(s.pts, 0) else 0 end
             as cum_pts,
           coalesce((
             select sum(mp.correct)
             from match_pts mp
             join finished f2 on f2.id = mp.match_id
             where mp.player_id = p.id and f2.seq <= f.seq
           ), 0)
           + case when stage_filter = 'all' then coalesce(s.correct, 0) else 0 end
             as cum_correct
    from public.players p
    cross join finished f
    left join special s on s.player_id = p.id
    where p.is_admin = false
  ),
  ranked as (
    -- STRIKTE Position je Spiel – exakt die Sortierung der angezeigten Tabelle.
    select player_id,
           seq,
           row_number() over (
             partition by seq
             order by cum_pts desc, cum_correct desc, name asc
           ) as rnk
    from cum
  ),
  deltas as (
    select player_id,
           seq,
           rnk,
           -- erstes gewertetes Spiel: kein Vergleich -> neutral (eigener Rang)
           coalesce(
             lag(rnk) over (partition by player_id order by seq),
             rnk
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
