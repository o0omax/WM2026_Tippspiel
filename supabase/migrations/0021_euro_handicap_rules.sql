-- =============================================================================
-- WM 2026 Tipprunde – Regeln für das europäische 3-Weg-Handicap ('euro_handicap').
-- ADDITIV & rückwärtskompatibel:
--   - Constraints werden so erweitert, dass euro_handicap eine Linie hat UND
--     den Ausgang 'X' erlauben darf (asiatisches 'handicap' bleibt 2-Weg).
--   - Punkteberechnung: bei euro_handicap zählt eine Tordifferenz EXAKT auf der
--     Linie als Unentschieden ('X') – kein Push (das ist der Unterschied zum
--     asiatischen Handicap).
--   - Leaderboard: euro_handicap-Punkte zählen mit in den Handicap-Topf.
-- Bestehende Daten/Logik (1x2, asiatisches handicap) bleiben unberührt.
-- =============================================================================

-- ---------- odds: Constraints erweitern -------------------------------------
alter table public.odds
  drop constraint if exists odds_handicap_line_chk,
  add constraint odds_handicap_line_chk check (
    (bet_type = '1x2' and handicap_line is null)
    or (bet_type in ('handicap', 'euro_handicap') and handicap_line is not null)
  );

alter table public.odds
  drop constraint if exists odds_handicap_no_draw_chk,
  add constraint odds_handicap_no_draw_chk check (
    -- 1x2 und euro_handicap kennen 'X'; asiatisches handicap nicht.
    bet_type in ('1x2', 'euro_handicap') or outcome <> 'X'
  );

-- ---------- bets: Constraint erweitern --------------------------------------
alter table public.bets
  drop constraint if exists bets_handicap_no_draw_chk,
  add constraint bets_handicap_no_draw_chk check (
    bet_type in ('1x2', 'euro_handicap') or pick <> 'X'
  );

-- ---------- Punkteberechnung: euro_handicap ergänzen ------------------------
create or replace function public.award_points_for_match(p_match_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  m         record;
  b         record;
  v_value   numeric;
  v_line    numeric;
  v_points  numeric;
  v_margin  integer;
  v_adj     numeric;
  v_win     text;
  n         integer := 0;
begin
  select * into m from public.matches where id = p_match_id;
  if m is null or m.status <> 'finished' or m.result is null then
    return 0;
  end if;

  for b in select * from public.bets where match_id = p_match_id loop
    v_points := 0;

    -- Punkterelevante Quote zur gewählten Wette (gefrorene bevorzugt).
    select value, handicap_line into v_value, v_line
    from public.odds
    where match_id = p_match_id and bet_type = b.bet_type and outcome = b.pick
    order by frozen desc
    limit 1;

    if b.bet_type = '1x2' then
      if b.pick = m.result and v_value is not null then
        v_points := round(v_value * m.multiplier, 2);
      end if;

    elsif b.bet_type = 'handicap' then
      -- Asiatisch: Tordifferenz exakt auf der Linie = Push (0 Punkte).
      if m.home_score is not null and m.away_score is not null then
        v_margin := m.home_score - m.away_score;
        v_adj := v_margin + coalesce(v_line, 0);  -- Heim-Handicap anwenden
        if v_adj > 0 then
          v_win := '1';
        elsif v_adj < 0 then
          v_win := '2';
        else
          v_win := null;  -- Push
        end if;
        if v_win is not null and b.pick::text = v_win and v_value is not null then
          v_points := round(v_value * m.multiplier, 2);
        end if;
      end if;

    elsif b.bet_type = 'euro_handicap' then
      -- Europäisch (3-Weg): Tordifferenz exakt auf der Linie = Unentschieden 'X'.
      if m.home_score is not null and m.away_score is not null then
        v_margin := m.home_score - m.away_score;
        v_adj := v_margin + coalesce(v_line, 0);  -- Heim-Handicap anwenden
        if v_adj > 0 then
          v_win := '1';
        elsif v_adj < 0 then
          v_win := '2';
        else
          v_win := 'X';  -- kein Push – das Remis ist ein wettbarer Ausgang
        end if;
        if b.pick::text = v_win and v_value is not null then
          v_points := round(v_value * m.multiplier, 2);
        end if;
      end if;
    end if;

    update public.bets
      set points_awarded = v_points, locked = true
    where id = b.id;
    n := n + 1;
  end loop;

  return n;
end;
$$;

revoke all on function public.award_points_for_match(uuid) from public, anon, authenticated;

-- ---------- Leaderboard: euro_handicap in den Handicap-Topf ------------------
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
           sum(points_awarded) filter (where bet_type = '1x2')                          as std,
           sum(points_awarded) filter (where bet_type in ('handicap', 'euro_handicap')) as hcp,
           count(*) filter (where points_awarded > 0)                                   as correct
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
