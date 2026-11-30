-- =============================================================================
-- WM 2026 Tipprunde – Handicap-Erweiterung: mehrere Linien pro Spiel.
--
-- Bisher gab es pro Spiel genau EINE euro_handicap-Linie (±1). Jetzt sollen
-- Heim +1, Heim +2, Auswärts +1 und Auswärts +2 gleichzeitig tippbar sein
-- (handicap_line aus Heim-Sicht: +1/+2 = Heim-Vorsprung, -1/-2 = Auswärts-
-- Vorsprung). Dafür:
--   - odds: Eindeutigkeit muss die Linie einschließen (mehrere Linien je Spiel).
--   - bets: speichert die GEWÄHLTE Linie, damit die Auswertung weiß, welche.
--   - Punkteberechnung: nutzt die im Tipp gewählte Linie.
-- ADDITIV & rückwärtskompatibel (1x2 etc. bleiben mit handicap_line = NULL).
-- =============================================================================

-- ---------- odds: Linie in die Eindeutigkeit aufnehmen -----------------------
-- NULLS NOT DISTINCT (PG15+) sorgt dafür, dass 1x2 (Linie NULL) weiterhin
-- genau eine Zeile je Ausgang hat, während euro_handicap pro Linie eine Zeile
-- haben darf.
alter table public.odds
  drop constraint if exists odds_match_id_bet_type_outcome_key,
  drop constraint if exists odds_match_bet_outcome_line_key;

alter table public.odds
  add constraint odds_match_bet_outcome_line_key
  unique nulls not distinct (match_id, bet_type, outcome, handicap_line);

-- ---------- bets: gewählte Handicap-Linie festhalten -------------------------
alter table public.bets
  add column if not exists handicap_line numeric(4, 2);

comment on column public.bets.handicap_line is
  'Bei (euro_)handicap die gewählte Linie aus Heim-Sicht (z. B. +1 = Heim +1, '
  '-1 = Auswärts +1). NULL bei 1x2 und den anderen Wettarten.';

-- ---------- Punkteberechnung: Linie aus dem Tipp berücksichtigen ------------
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

    -- Punkterelevante Quote zur gewählten Wette (gefrorene bevorzugt). Bei
    -- (euro_)handicap zählt genau die im Tipp gewählte Linie.
    select value, handicap_line into v_value, v_line
    from public.odds o
    where o.match_id = p_match_id
      and o.bet_type = b.bet_type
      and o.outcome = b.pick
      and (
        b.bet_type not in ('handicap', 'euro_handicap')
        or o.handicap_line is not distinct from b.handicap_line
      )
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
      if (b.pick::text = '1X' and m.result in ('1', 'X'))
         or (b.pick::text = 'X2' and m.result in ('X', '2')) then
        if v_value is not null then v_points := round(v_value * m.multiplier, 2); end if;
      end if;

    elsif b.bet_type = 'over_under' then
      if m.home_score is not null and m.away_score is not null then
        v_total := m.home_score + m.away_score;
        if (b.pick::text = 'over' and v_total > coalesce(v_line, 2.5))
           or (b.pick::text = 'under' and v_total < coalesce(v_line, 2.5)) then
          if v_value is not null then v_points := round(v_value * m.multiplier, 2); end if;
        end if;
      end if;

    elsif b.bet_type = 'btts' then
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
