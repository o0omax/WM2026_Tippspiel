-- =============================================================================
-- WM 2026 Tipprunde – Halbfinalisten-Scoring wieder flach (Fix).
--
-- Migration 0029 hatte den Stufen-Faktor bei den Halbfinalisten bewusst
-- entfernt (>= 2 richtig -> Summe der Quoten * 10, kein Kombi-Faktor).
-- Migration 0035 (eigentlich nur fuer den x10-Faktor der Standard-Sonderwetten)
-- hat die Funktion versehentlich mitueberschrieben und dabei den Stufen-Faktor
-- (x1 / x2 / x3) wieder eingefuehrt – entgegen der Entscheidung aus 0029.
--
-- Diese Migration stellt die gewollte flache Logik wieder her:
--   Halbfinalisten:  < 2 richtig -> 0 Punkte
--                    >= 2 richtig -> Summe(Quoten der richtigen) * 10
--   Standard-Sonderwetten: Summe(Quoten korrekt getippter Optionen) * 10
-- (Quote = Snapshot zum Tippzeitpunkt, sonst gefrorene Quote der Sonderwette.)
-- =============================================================================

create or replace function public.award_special_bet(p_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  sb            record;
  pk            record;
  v_points      numeric;
  v_sum         numeric;
  v_hits        integer;
  resolved_keys text[];
  picked_keys   text[];
  n             integer := 0;
begin
  select * into sb from public.special_bets where id = p_id;
  if sb is null then
    return 0;
  end if;

  -- Nicht aufgelöst -> Punkte zurücksetzen.
  if sb.resolved_outcome is null then
    update public.special_bet_picks set points_awarded = null where special_bet_id = p_id;
    return 0;
  end if;

  if jsonb_typeof(sb.resolved_outcome) = 'array' then
    select array_agg(value) into resolved_keys
    from jsonb_array_elements_text(sb.resolved_outcome) as value;
  else
    resolved_keys := array[ sb.resolved_outcome #>> '{}' ];
  end if;

  for pk in select * from public.special_bet_picks where special_bet_id = p_id loop
    if jsonb_typeof(pk.pick) = 'array' then
      select array_agg(value) into picked_keys
      from jsonb_array_elements_text(pk.pick) as value;
    else
      picked_keys := array[ pk.pick #>> '{}' ];
    end if;

    if sb.type = 'semifinalists' then
      -- Treffer zählen + Summe der Quoten (Snapshot bevorzugt) der richtigen.
      select count(*),
             coalesce(sum(coalesce(
               (pk.odds_snapshot ->> k)::numeric,
               (sb.odds ->> k)::numeric,
               0
             )), 0)
        into v_hits, v_sum
      from unnest(picked_keys) as k
      where k = any (resolved_keys);

      -- Ab 2 Treffern: Σ Quoten * 10 (kein Stufen-Faktor).
      v_points := case when v_hits >= 2 then v_sum * 10 else 0 end;
    else
      -- Standard: Summe der Quoten korrekt getippter Optionen (Snapshot
      -- bevorzugt) ×10.
      select coalesce(sum(coalesce(
               (pk.odds_snapshot ->> k)::numeric,
               (sb.odds ->> k)::numeric,
               0
             )), 0) * 10
        into v_points
      from unnest(picked_keys) as k
      where k = any (resolved_keys);
    end if;

    update public.special_bet_picks set points_awarded = v_points where id = pk.id;
    n := n + 1;
  end loop;

  return n;
end;
$$;

revoke all on function public.award_special_bet(uuid) from public, anon, authenticated;
