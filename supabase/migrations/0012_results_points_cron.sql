-- =============================================================================
-- WM 2026 Tipprunde – Phase 4c: Cron für Ergebnisse + Punkte
--  1) import-results: zieht alle 30 Min Spielplan/Ergebnisse aus GitHub
--     (kostet keine externe Quota – statische Daten).
--  2) award-points: berechnet alle 30 Min die Punkte neu (rein in der DB).
-- Setzt pg_cron/pg_net (0010) und award_all_finished (0011) voraus.
-- Cron-Token (cron_secret) kommt aus dem Vault (siehe 0010_freeze_cron.sql).
-- =============================================================================

select cron.unschedule('import-results-30min')
where exists (select 1 from cron.job where jobname = 'import-results-30min');

select cron.schedule(
  'import-results-30min',
  '*/30 * * * *',
  $cron$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/import-worldcup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                    where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);

select cron.unschedule('award-points-30min')
where exists (select 1 from cron.job where jobname = 'award-points-30min');

select cron.schedule(
  'award-points-30min',
  '*/30 * * * *',
  $cron$ select public.award_all_finished(); $cron$
);
