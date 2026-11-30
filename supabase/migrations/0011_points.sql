-- =============================================================================
-- WM 2026 Tipprunde – Phase 4c: Punkteberechnung für Spielwetten
--
-- Bei korrektem Tipp: punkterelevante (möglichst gefrorene) Quote × K.o.-
-- Multiplikator. Sonst 0. Handicap wird gegen das tatsächliche Ergebnis
-- aufgelöst (asiatisch, Linie = Heim-Handicap).
--
-- Handicap-Grenzfall (ganze Linie, Tordifferenz trifft die Linie genau) = PUSH:
-- definiert als 0 Punkte (kein Gewinn). Bei halben Linien gibt es keinen Push.
-- =============================================================================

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
    end if;

    update public.bets
      set points_awarded = v_points, locked = true
    where id = b.id;
    n := n + 1;
  end loop;

  return n;
end;
$$;

-- Alle beendeten Spiele neu auswerten (idempotent; greift auch nach Admin-
-- Korrekturen). Für den Punkte-Cron und manuelle Re-Berechnung.
create or replace function public.award_all_finished()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r     record;
  total integer := 0;
begin
  for r in select id from public.matches where status = 'finished' and result is not null loop
    total := total + public.award_points_for_match(r.id);
  end loop;
  return total;
end;
$$;

-- Nur serverseitig (Cron/Admin). Kein Zugriff für anon/authenticated.
revoke all on function public.award_points_for_match(uuid) from public, anon, authenticated;
revoke all on function public.award_all_finished() from public, anon, authenticated;
