-- =============================================================================
-- WM 2026 Tipprunde – eigener Anzeigename
-- Login bleibt der access_code; den Anzeigenamen (players.name) setzt der Spieler
-- selbst im Profil. Über eine SECURITY-DEFINER-RPC, damit nur der eigene Name
-- geändert werden kann – niemals is_admin oder access_code.
-- =============================================================================

create or replace function public.update_my_name(p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'name empty';
  end if;
  update public.players
    set name = left(trim(p_name), 40)
  where id = auth.uid();
end;
$$;

revoke all on function public.update_my_name(text) from public, anon;
grant execute on function public.update_my_name(text) to authenticated;
