-- =============================================================================
-- WM 2026 Tipprunde – Admin: Ergebnis zurücksetzen
-- Setzt ein Spiel auf "scheduled" zurück, löscht Ergebnis/Punkte und hebt die
-- Ergebnis-Sperre auf (z. B. nach einem Test oder Fehleintrag).
-- =============================================================================

create or replace function public.admin_reset_match_result(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized';
  end if;
  update public.matches
    set result = null, home_score = null, away_score = null,
        status = 'scheduled', results_locked = false
  where id = p_match_id;
  update public.bets set points_awarded = null where match_id = p_match_id;
end;
$$;

revoke all on function public.admin_reset_match_result(uuid) from public, anon;
grant execute on function public.admin_reset_match_result(uuid) to authenticated;
