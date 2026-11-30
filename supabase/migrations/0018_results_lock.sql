-- =============================================================================
-- WM 2026 Tipprunde – Admin-Ergebnisse vor dem Auto-Import schützen
-- Setzt der Admin ein Ergebnis, wird results_locked=true gesetzt. Der
-- GitHub-Import (import-worldcup) überschreibt dann result/status/scores
-- dieses Spiels nicht mehr.
-- =============================================================================

alter table public.matches
  add column if not exists results_locked boolean not null default false;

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
        result = v_result::public.outcome_1x2, status = 'finished',
        results_locked = true
  where id = p_match_id;
  perform public.award_points_for_match(p_match_id);
end;
$$;
