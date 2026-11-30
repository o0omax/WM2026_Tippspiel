-- =============================================================================
-- WM 2026 Tipprunde – Ergebnis- + Punkte-Cron von 30 auf 10 Minuten verdichten.
--  Jeder import-fixtures-io-Lauf = genau 1 odds-api.io-Request (Limit 100/h),
--  10-Min-Takt (6/h) bleibt also weit im Limit und verkürzt die Verzögerung
--  zwischen Abpfiff (status=settled) und sichtbaren Punkten auf ~10 statt 30 Min.
--  award_all_finished ist reine DB-Arbeit und läuft im selben Takt mit.
--  Idempotent: alte 30-Min- und etwaige 10-Min-Jobs werden vorher entfernt.
-- =============================================================================

-- 1) Ergebnis-Import: 30-Min-Job abschalten, 10-Min planen.
select cron.unschedule('import-fixtures-io-30min')
where exists (select 1 from cron.job where jobname = 'import-fixtures-io-30min');

select cron.unschedule('import-fixtures-io-10min')
where exists (select 1 from cron.job where jobname = 'import-fixtures-io-10min');

select cron.schedule(
  'import-fixtures-io-10min',
  '*/10 * * * *',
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

-- 2) Punktevergabe: 30-Min-Job abschalten, 10-Min planen.
select cron.unschedule('award-points-30min')
where exists (select 1 from cron.job where jobname = 'award-points-30min');

select cron.unschedule('award-points-10min')
where exists (select 1 from cron.job where jobname = 'award-points-10min');

select cron.schedule(
  'award-points-10min',
  '*/10 * * * *',
  $cron$ select public.award_all_finished(); $cron$
);
