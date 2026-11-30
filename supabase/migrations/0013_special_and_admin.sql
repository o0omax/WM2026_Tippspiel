-- =============================================================================
-- WM 2026 Tipprunde – Phase 4d: Sonderwetten-Auswertung + Admin-Override
--
-- Sonderwetten werden vom Admin aufgelöst (resolved_outcome). Auto-Auswertung
-- via API-Football entfällt (nicht genutzt) -> Admin ist der Resolver.
-- Bei korrektem Tipp: Quote als Punkte, OHNE Multiplikator (SPEC §3).
-- =============================================================================

-- ---------- Sonderwetten-Punkte ----------------------------------------------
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

  -- resolved_outcome kann String oder Array sein.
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

    -- Summe der Quoten für getippte Optionen, die korrekt sind.
    select coalesce(sum((sb.odds ->> k)::numeric), 0) into v_points
    from unnest(picked_keys) as k
    where k = any (resolved_keys) and (sb.odds ? k);

    update public.special_bet_picks set points_awarded = v_points where id = pk.id;
    n := n + 1;
  end loop;

  return n;
end;
$$;

create or replace function public.award_all_special()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare r record; total integer := 0;
begin
  for r in select id from public.special_bets where resolved_outcome is not null loop
    total := total + public.award_special_bet(r.id);
  end loop;
  return total;
end;
$$;

-- ---------- Admin-Override (self-guarded mit is_admin) ------------------------
create or replace function public.admin_set_match_result(
  p_match_id uuid, p_home integer, p_away integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_result text;
begin
  if not public.is_admin() then
    raise exception 'not authorized';
  end if;
  v_result := case when p_home > p_away then '1'
                   when p_home = p_away then 'X'
                   else '2' end;
  update public.matches
    set home_score = p_home, away_score = p_away,
        result = v_result::public.outcome_1x2, status = 'finished'
  where id = p_match_id;
  perform public.award_points_for_match(p_match_id);
end;
$$;

create or replace function public.admin_resolve_special_bet(p_id uuid, p_outcome jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized';
  end if;
  update public.special_bets set resolved_outcome = p_outcome where id = p_id;
  perform public.award_special_bet(p_id);
end;
$$;

-- ---------- Grants -----------------------------------------------------------
revoke all on function public.award_special_bet(uuid) from public, anon, authenticated;
revoke all on function public.award_all_special() from public, anon, authenticated;
-- Admin-RPCs: aufrufbar für eingeloggte Nutzer, aber intern auf Admin geprüft.
revoke all on function public.admin_set_match_result(uuid, integer, integer) from public, anon;
revoke all on function public.admin_resolve_special_bet(uuid, jsonb) from public, anon;
grant execute on function public.admin_set_match_result(uuid, integer, integer) to authenticated;
grant execute on function public.admin_resolve_special_bet(uuid, jsonb) to authenticated;
