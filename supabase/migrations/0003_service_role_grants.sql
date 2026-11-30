-- =============================================================================
-- WM 2026 Tipprunde – Phase 1 Fix: explizite Grants für service_role
--
-- Hintergrund: `supabase db push` führt Migrationen unter einer eigenen Login-/
-- Migrationsrolle aus. Dadurch greifen die Supabase-Default-Privileges (die sonst
-- service_role automatisch berechtigen) nicht. Folge: der Seed-Lauf (service_role)
-- bekam "permission denied for table players".
--
-- service_role umgeht RLS und ist rein serverseitig (Seed, Cron). Sie bekommt hier
-- explizit Vollzugriff – verlässt sich nicht mehr auf implizite Default-Privileges.
-- =============================================================================

grant usage on schema public to service_role;

grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant all privileges on all functions in schema public to service_role;

-- Auch für künftig in dieser Migrationsrolle erstellte Objekte vorsorgen.
alter default privileges in schema public
  grant all on tables to service_role;
alter default privileges in schema public
  grant all on sequences to service_role;
alter default privileges in schema public
  grant all on functions to service_role;
