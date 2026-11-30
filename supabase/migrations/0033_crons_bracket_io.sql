-- =============================================================================
-- WM 2026 Tipprunde – K.o.-Paarungen automatisch auflösen (import-bracket-io).
--  Sobald Gruppen/Runden durch sind, stehen K.o.-Spiele fest. Diese Function
--  ersetzt die Platzhalter-Namen ("Winner Group C" -> "Brazil") in matches,
--  damit die übrige Pipeline (import-odds-io / freeze-odds-io) automatisch
--  Quoten zieht. Jeder Lauf = genau 1 odds-api.io-Request (Limit 100/h).
--  Alle 6 h (00:05/06:05/12:05/18:05 UTC), kurz vor dem täglichen Quoten-Import
--  (04:17), damit neu aufgelöste Spiele zeitnah Quoten bekommen. Idempotent.
-- =============================================================================

select cron.unschedule('import-bracket-io-6h')
where exists (select 1 from cron.job where jobname = 'import-bracket-io-6h');

select cron.schedule(
  'import-bracket-io-6h',
  '5 */6 * * *',
  $cron$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/import-bracket-io',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);
