-- =============================================================================
-- WM 2026 Tipprunde – Regeln für die neuen Match-Wettarten.
-- ADDITIV & rückwärtskompatibel: 1x2, handicap (asiatisch), euro_handicap bleiben.
--   - odds/bets-Constraints durch eine saubere Whitelist (bet_type -> Ausgänge) ersetzt.
--   - over_under braucht eine Linie (2,5); double_chance/btts keine.
--   - Punktelogik um double_chance / over_under / btts ergänzt.
--   - Leaderboard zählt die neuen Wettarten in den Standard-Topf.
-- =============================================================================

-- ---------- odds: Linie je Wettart -------------------------------------------
alter table public.odds
  drop constraint if exists odds_handicap_line_chk,
  add constraint odds_handicap_line_chk check (
    (bet_type in ('1x2', 'double_chance', 'btts') and handicap_line is null)
    or (bet_type in ('handicap', 'euro_handicap', 'over_under') and handicap_line is not null)
  );

-- ---------- odds: gültige Ausgänge je Wettart (Whitelist) --------------------
-- Ersetzt den bisherigen odds_handicap_no_draw_chk durch eine vollständige Liste.
alter table public.odds
  drop constraint if exists odds_handicap_no_draw_chk,
  drop constraint if exists odds_outcome_valid_chk,
  add constraint odds_outcome_valid_chk check (
    (bet_type = '1x2'           and outcome in ('1', 'X', '2'))
    or (bet_type = 'handicap'      and outcome in ('1', '2'))
    or (bet_type = 'euro_handicap' and outcome in ('1', 'X', '2'))
    or (bet_type = 'double_chance' and outcome in ('1X', 'X2'))
    or (bet_type = 'over_under'    and outcome in ('over', 'under'))
    or (bet_type = 'btts'          and outcome in ('yes', 'no'))
  );

-- ---------- bets: gültige Picks je Wettart -----------------------------------
alter table public.bets
  drop constraint if exists bets_handicap_no_draw_chk,
  drop constraint if exists bets_outcome_valid_chk,
  add constraint bets_outcome_valid_chk check (
    (bet_type = '1x2'           and pick in ('1', 'X', '2'))
    or (bet_type = 'handicap'      and pick in ('1', '2'))
    or (bet_type = 'euro_handicap' and pick in ('1', 'X', '2'))
    or (bet_type = 'double_chance' and pick in ('1X', 'X2'))
    or (bet_type = 'over_under'    and pick in ('over', 'under'))
    or (bet_type = 'btts'          and pick in ('yes', 'no'))
  );

-- ---------- Punkteberechnung: neue Wettarten ergänzen ------------------------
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
  v_total   integer;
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
        v_adj := v_margin + coalesce(v_line, 0);
        if v_adj > 0 then v_win := '1';
        elsif v_adj < 0 then v_win := '2';
        else v_win := null; -- Push
        end if;
        if v_win is not null and b.pick::text = v_win and v_value is not null then
          v_points := round(v_value * m.multiplier, 2);
        end if;
      end if;

    elsif b.bet_type = 'euro_handicap' then
      -- Europäisch (3-Weg): exakt auf der Linie = Unentschieden 'X', kein Push.
      if m.home_score is not null and m.away_score is not null then
        v_margin := m.home_score - m.away_score;
        v_adj := v_margin + coalesce(v_line, 0);
        if v_adj > 0 then v_win := '1';
        elsif v_adj < 0 then v_win := '2';
        else v_win := 'X';
        end if;
        if b.pick::text = v_win and v_value is not null then
          v_points := round(v_value * m.multiplier, 2);
        end if;
      end if;

    elsif b.bet_type = 'double_chance' then
      -- 1X gewinnt bei Ergebnis 1 oder X; X2 bei X oder 2.
      if (b.pick::text = '1X' and m.result in ('1', 'X'))
         or (b.pick::text = 'X2' and m.result in ('X', '2')) then
        if v_value is not null then v_points := round(v_value * m.multiplier, 2); end if;
      end if;

    elsif b.bet_type = 'over_under' then
      -- Über/Unter Gesamttore gegen die Linie (Default 2,5 -> kein Push).
      if m.home_score is not null and m.away_score is not null then
        v_total := m.home_score + m.away_score;
        if (b.pick::text = 'over' and v_total > coalesce(v_line, 2.5))
           or (b.pick::text = 'under' and v_total < coalesce(v_line, 2.5)) then
          if v_value is not null then v_points := round(v_value * m.multiplier, 2); end if;
        end if;
      end if;

    elsif b.bet_type = 'btts' then
      -- Beide treffen: yes = beide >0, no = mind. eines = 0.
      if m.home_score is not null and m.away_score is not null then
        if (b.pick::text = 'yes' and m.home_score > 0 and m.away_score > 0)
           or (b.pick::text = 'no' and (m.home_score = 0 or m.away_score = 0)) then
          if v_value is not null then v_points := round(v_value * m.multiplier, 2); end if;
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

-- ---------- Leaderboard: neue Wettarten in den Standard-Topf ------------------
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
  order by total_points desc, correct_tips desc, p.name asc;
$$;

revoke all on function public.get_leaderboard() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;
