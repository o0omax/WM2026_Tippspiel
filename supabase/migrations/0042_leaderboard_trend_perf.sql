-- =============================================================================
-- WM 2026 Tipprunde – get_leaderboard_trend() entzerren (reine Performance).
--
-- Problem: die cum-CTE aus 0040 baute `players cross join finished` (17 Spieler
-- × 101 beendete Spiele = 1717 Zeilen) und feuerte pro Zeile ZWEI korrelierte
-- Subqueries ab, die jedes Mal match_pts über alle ~1400 Tipps neu aggregierten.
-- Aufwand also ≈ Spieler × beendete Spiele × Tipps – quadratisch wachsend mit
-- dem Turnierfortschritt. Messung vor dem Halbfinale: 3426 ms (get_leaderboard
-- daneben: 21 ms). Die Leaderboard-Seite wartet per Promise.all auf beide und
-- war damit ~3,4 s langsam; jedes Realtime-Event auf bets löste das erneut aus.
--
-- Fix: die kumulierten Summen als Fensterfunktion über einen einzigen Join
-- laufen lassen (running sum) statt pro Zeile neu zu aggregieren:
--   sum(...) over (partition by player order by seq
--                  rows between unbounded preceding and current row)
-- Ein Durchlauf statt tausende. Messung danach: 15,5 ms (Faktor ~220).
--
-- KEINE Verhaltensänderung: Rangfolge, Tiebreaker (cum_pts desc, cum_correct
-- desc, name asc), row_number, das neutrale erste Spiel und das 5er-Fenster
-- bleiben identisch. Gegen die Produktionsdaten geprüft – alle 17 Trend-Arrays
-- sind bit-identisch zur Vorgängerversion.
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
    -- Laufende Summe per Fenster – kein Re-Aggregat je Zeile.
    select p.id as player_id,
           p.name,
           f.seq,
           sum(coalesce(mp.pts, 0)) over (
             partition by p.id order by f.seq
             rows between unbounded preceding and current row
           )
           + case when stage_filter = 'all' then coalesce(s.pts, 0) else 0 end
             as cum_pts,
           sum(coalesce(mp.correct, 0)) over (
             partition by p.id order by f.seq
             rows between unbounded preceding and current row
           )
           + case when stage_filter = 'all' then coalesce(s.correct, 0) else 0 end
             as cum_correct
    from public.players p
    cross join finished f
    left join match_pts mp on mp.player_id = p.id and mp.match_id = f.id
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
