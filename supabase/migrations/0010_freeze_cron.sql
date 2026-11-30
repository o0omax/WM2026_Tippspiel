-- =============================================================================
-- WM 2026 Tipprunde – Phase 4b/2: Quoten-Freeze-Cron
-- Ruft alle 30 Min die Edge Function freeze-odds auf. Diese friert ~90 Min vor
-- Anpfiff die aktuellen Quoten ein (frozen=true) – quota-schonend (API-Call nur,
-- wenn Spiele im Fenster anstehen).
--
-- VORAUSSETZUNG (einmalig, NICHT ins Repo): einen eigenen Cron-Token anlegen –
-- KEIN service_role key. Als Edge-Function-Secret UND im Vault hinterlegen:
--   supabase secrets set CRON_SECRET=<zufallswert>
--   select vault.create_secret('<zufallswert>', 'cron_secret');
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Alten Job (falls vorhanden) entfernen, dann neu planen -> idempotent.
select cron.unschedule('freeze-odds-30min')
where exists (select 1 from cron.job where jobname = 'freeze-odds-30min');

select cron.schedule(
  'freeze-odds-30min',
  '*/30 * * * *',
  $cron$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/freeze-odds',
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
