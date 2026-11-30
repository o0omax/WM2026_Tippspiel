-- =============================================================================
-- WM 2026 Tipprunde – neues Punkte-Schema (Auftraggeber-Vorgabe)
--   Multiplikatoren je Phase auf matches.multiplier:
--     Gruppe 10 · 16tel 15 · 8tel 20 · VF 25 · HF 30 · Platz 3 30 · Finale 40
--   Sonderwetten: Faktor 10 (in award_special_bet).
-- =============================================================================

update public.matches set multiplier = case stage
  when 'group'         then 10
  when 'round_of_32'   then 15
  when 'round_of_16'   then 20
  when 'quarter_final' then 25
  when 'semi_final'    then 30
  when 'third_place'   then 30
  when 'final'         then 40
  else multiplier
end;

-- Sonderwetten: Quote × 10 (kein Phasen-Multiplikator, fester Faktor).
create or replace function public.award_special_bet(p_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  sb record; pk record; v_points numeric;
  resolved_keys text[]; picked_keys text[]; n integer := 0;
  c_factor constant numeric := 10;
begin
  select * into sb from public.special_bets where id = p_id;
  if sb is null then return 0; end if;
  if sb.resolved_outcome is null then
    update public.special_bet_picks set points_awarded = null where special_bet_id = p_id;
    return 0;
  end if;

  if jsonb_typeof(sb.resolved_outcome) = 'array' then
    select array_agg(value) into resolved_keys from jsonb_array_elements_text(sb.resolved_outcome) as value;
  else
    resolved_keys := array[ sb.resolved_outcome #>> '{}' ];
  end if;

  for pk in select * from public.special_bet_picks where special_bet_id = p_id loop
    if jsonb_typeof(pk.pick) = 'array' then
      select array_agg(value) into picked_keys from jsonb_array_elements_text(pk.pick) as value;
    else
      picked_keys := array[ pk.pick #>> '{}' ];
    end if;

    select coalesce(sum((sb.odds ->> k)::numeric), 0) * c_factor into v_points
    from unnest(picked_keys) as k
    where k = any (resolved_keys) and (sb.odds ? k);

    update public.special_bet_picks set points_awarded = v_points where id = pk.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.award_special_bet(uuid) from public, anon, authenticated;
