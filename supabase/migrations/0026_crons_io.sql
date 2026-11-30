-- =============================================================================
-- WM 2026 Tipprunde – Cutover der Crons auf odds-api.io (Phase 6).
--  - Freeze: freeze-odds (the-odds-api.com)  -> freeze-odds-io (Bet365)
--  - Ergebnisse: import-worldcup (GitHub)     -> import-fixtures-io (odds-api.io)
--  - NEU: import-odds-io täglich (Anzeige-Quoten auffrischen)
--  - award-points-30min bleibt unverändert.
-- Cron-Token kommt wie bisher aus vault 'cron_secret'. Idempotent.
--
-- ROLLBACK auf alt: diese Migration-Effekte rückgängig -> 0010 + 0012 erneut
-- ausführen (re-scheduled freeze-odds / import-worldcup) und die -io-Jobs
-- unschedulen. Code zurück via git checkout des Archiv-Branches.
-- =============================================================================

-- 1) Alten Freeze abschalten, neuen (-io) planen.
select cron.unschedule('freeze-odds-30min')
where exists (select 1 from cron.job where jobname = 'freeze-odds-30min');

select cron.unschedule('freeze-odds-io-30min')
where exists (select 1 from cron.job where jobname = 'freeze-odds-io-30min');

select cron.schedule(
  'freeze-odds-io-30min',
  '*/30 * * * *',
  $cron$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/freeze-odds-io',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);

-- 2) GitHub-Ergebnis-Import abschalten, odds-api.io-Ergebnisse planen.
select cron.unschedule('import-results-30min')
where exists (select 1 from cron.job where jobname = 'import-results-30min');

select cron.unschedule('import-fixtures-io-30min')
where exists (select 1 from cron.job where jobname = 'import-fixtures-io-30min');

select cron.schedule(
  'import-fixtures-io-30min',
  '*/30 * * * *',
  $cron$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/import-fixtures-io',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);

-- 3) NEU: Anzeige-Quoten täglich auffrischen (Bet365 via odds-api.io).
select cron.unschedule('import-odds-io-daily')
where exists (select 1 from cron.job where jobname = 'import-odds-io-daily');

select cron.schedule(
  'import-odds-io-daily',
  '17 4 * * *',
  $cron$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/import-odds-io',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);

-- 4) Aufräumen: alte asiatische Handicap-Anzeigequoten (the-odds-api.com) entfernen.
delete from public.odds where bet_type = 'handicap';
