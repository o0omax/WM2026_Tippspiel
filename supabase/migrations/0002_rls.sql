-- =============================================================================
-- WM 2026 Tipprunde – Phase 1: Row Level Security + Grants
--
-- Kernregel (Anonymität, SPEC §5): fremde Tipps sind erst ab Anpfiff sichtbar,
-- vorher sieht ein Spieler nur die eigenen.
--
-- Identität: auth.uid() == players.id. Login läuft über synthetische Auth-User.
-- Schreibrechte für Admins werden über das is_admin-Flag gesteuert (kein Rollensystem).
-- =============================================================================

-- ---------- SECURITY DEFINER Helper ------------------------------------------
-- Vermeiden RLS-Rekursion und kapseln die Anonymitäts-Logik.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_admin from public.players where id = auth.uid()), false);
$$;

create or replace function public.match_kickoff(p_match_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select kickoff from public.matches where id = p_match_id;
$$;

create or replace function public.special_bet_lock(p_special_bet_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select lock_at from public.special_bets where id = p_special_bet_id;
$$;

-- =============================================================================
-- RLS aktivieren (Pflicht auf allen Tabellen, CLAUDE.md)
-- =============================================================================
alter table public.players           enable row level security;
alter table public.matches           enable row level security;
alter table public.odds              enable row level security;
alter table public.bets              enable row level security;
alter table public.special_bets      enable row level security;
alter table public.special_bet_picks enable row level security;
alter table public.api_match_map     enable row level security;

-- =============================================================================
-- Grants: Standardrechte wegnehmen, gezielt vergeben.
-- anon (vor Login) braucht KEINE Tabellenrechte – der Code-Login läuft über die
-- Auth-API, nicht über diese Tabellen.
-- =============================================================================
revoke all on all tables in schema public from anon, authenticated;

-- ---------- players ----------------------------------------------------------
-- access_code wird NIE per API offengelegt -> nur unkritische Spalten granten.
grant select (id, name, is_admin, created_at) on public.players to authenticated;

-- Jeder eingeloggte Spieler darf Namen aller Spieler sehen (Leaderboard, Phase 3).
create policy "players: authenticated can read all"
  on public.players for select to authenticated
  using (true);

-- Schreiben am Spielerdatensatz nur Admin (Seeding ohnehin via service_role).
grant insert, update, delete on public.players to authenticated;
create policy "players: admin insert"
  on public.players for insert to authenticated
  with check (public.is_admin());
create policy "players: admin update"
  on public.players for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "players: admin delete"
  on public.players for delete to authenticated
  using (public.is_admin());

-- ---------- matches ----------------------------------------------------------
grant select on public.matches to authenticated;
grant insert, update, delete on public.matches to authenticated;

create policy "matches: authenticated can read"
  on public.matches for select to authenticated
  using (true);
create policy "matches: admin insert"
  on public.matches for insert to authenticated
  with check (public.is_admin());
create policy "matches: admin update"
  on public.matches for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "matches: admin delete"
  on public.matches for delete to authenticated
  using (public.is_admin());

-- ---------- odds -------------------------------------------------------------
grant select on public.odds to authenticated;
grant insert, update, delete on public.odds to authenticated;

create policy "odds: authenticated can read"
  on public.odds for select to authenticated
  using (true);
create policy "odds: admin insert"
  on public.odds for insert to authenticated
  with check (public.is_admin());
create policy "odds: admin update"
  on public.odds for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "odds: admin delete"
  on public.odds for delete to authenticated
  using (public.is_admin());

-- ---------- bets (Anonymitäts-Kern) ------------------------------------------
grant select, insert, update, delete on public.bets to authenticated;

-- Eigene Tipps immer; fremde erst ab Anpfiff; Admin alles.
create policy "bets: own always, others after kickoff"
  on public.bets for select to authenticated
  using (
    player_id = auth.uid()
    or public.match_kickoff(match_id) <= now()
    or public.is_admin()
  );

-- Tippen nur für sich selbst und nur solange das Spiel nicht angepfiffen ist.
create policy "bets: insert own before kickoff"
  on public.bets for insert to authenticated
  with check (
    player_id = auth.uid()
    and public.match_kickoff(match_id) > now()
  );

-- Ändern nur eigener, nicht gesperrter Tipps vor Anpfiff.
create policy "bets: update own before kickoff"
  on public.bets for update to authenticated
  using (
    player_id = auth.uid()
    and locked = false
    and public.match_kickoff(match_id) > now()
  )
  with check (
    player_id = auth.uid()
    and public.match_kickoff(match_id) > now()
  );

create policy "bets: delete own before kickoff"
  on public.bets for delete to authenticated
  using (
    player_id = auth.uid()
    and locked = false
    and public.match_kickoff(match_id) > now()
  );

-- ---------- special_bets -----------------------------------------------------
grant select on public.special_bets to authenticated;
grant insert, update, delete on public.special_bets to authenticated;

create policy "special_bets: authenticated can read"
  on public.special_bets for select to authenticated
  using (true);
create policy "special_bets: admin insert"
  on public.special_bets for insert to authenticated
  with check (public.is_admin());
create policy "special_bets: admin update"
  on public.special_bets for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "special_bets: admin delete"
  on public.special_bets for delete to authenticated
  using (public.is_admin());

-- ---------- special_bet_picks ------------------------------------------------
grant select, insert, update, delete on public.special_bet_picks to authenticated;

-- Eigene Picks immer; fremde erst ab Abgabeschluss (lock_at); Admin alles.
create policy "special_bet_picks: own always, others after lock"
  on public.special_bet_picks for select to authenticated
  using (
    player_id = auth.uid()
    or public.special_bet_lock(special_bet_id) <= now()
    or public.is_admin()
  );
create policy "special_bet_picks: insert own before lock"
  on public.special_bet_picks for insert to authenticated
  with check (
    player_id = auth.uid()
    and public.special_bet_lock(special_bet_id) > now()
  );
create policy "special_bet_picks: update own before lock"
  on public.special_bet_picks for update to authenticated
  using (
    player_id = auth.uid()
    and public.special_bet_lock(special_bet_id) > now()
  )
  with check (
    player_id = auth.uid()
    and public.special_bet_lock(special_bet_id) > now()
  );
create policy "special_bet_picks: delete own before lock"
  on public.special_bet_picks for delete to authenticated
  using (
    player_id = auth.uid()
    and public.special_bet_lock(special_bet_id) > now()
  );

-- ---------- api_match_map ----------------------------------------------------
-- Reines Internas-Mapping: nur Admin (sonst service_role im Cron).
grant select, insert, update, delete on public.api_match_map to authenticated;
create policy "api_match_map: admin only"
  on public.api_match_map for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
