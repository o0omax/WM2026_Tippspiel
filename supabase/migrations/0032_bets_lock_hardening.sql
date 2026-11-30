-- =============================================================================
-- WM 2026 Tipprunde – Tipp-Lock härten (defense in depth).
--
-- Vorfall 12.06.: Ein falscher kickoff (Zeitzonen-Bug im Alt-Import) stand 2 h
-- zu spät -> das RLS-Lock hing ALLEIN am kickoff-Zeitstempel und griff zu spät,
-- Tipps liessen sich während des laufenden Spiels noch ändern.
--
-- Fix: Tippen ist nur noch offen, wenn der Anpfiff in der Zukunft liegt UND das
-- Spiel weiterhin status='scheduled' hat. Sobald import-fixtures-io ein Spiel auf
-- 'live' (oder 'finished') setzt, ist das Lock dicht – unabhängig vom kickoff.
-- Die Kickoff-Korrektur selbst kommt aus import-fixtures-io (odds-api.io date).
-- =============================================================================

-- Helper: kapselt die Lock-Logik an EINER Stelle (security definer gegen RLS-Rekursion).
create or replace function public.match_open_for_bets(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select kickoff > now() and status = 'scheduled'
       from public.matches where id = p_match_id),
    false
  );
$$;

-- ---------- bets: Schreib-Policies auf den neuen Helper umstellen ------------
drop policy if exists "bets: insert own before kickoff" on public.bets;
create policy "bets: insert own before kickoff"
  on public.bets for insert to authenticated
  with check (
    player_id = auth.uid()
    and public.match_open_for_bets(match_id)
  );

drop policy if exists "bets: update own before kickoff" on public.bets;
create policy "bets: update own before kickoff"
  on public.bets for update to authenticated
  using (
    player_id = auth.uid()
    and locked = false
    and public.match_open_for_bets(match_id)
  )
  with check (
    player_id = auth.uid()
    and public.match_open_for_bets(match_id)
  );

drop policy if exists "bets: delete own before kickoff" on public.bets;
create policy "bets: delete own before kickoff"
  on public.bets for delete to authenticated
  using (
    player_id = auth.uid()
    and locked = false
    and public.match_open_for_bets(match_id)
  );
