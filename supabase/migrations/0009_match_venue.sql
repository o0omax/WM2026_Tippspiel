-- =============================================================================
-- WM 2026 Tipprunde – Phase 4a: Spielort + Zeitzone
--  venue    = Stadionname (Anzeige)
--  venue_tz = IANA-Zeitzone des Stadions -> korrekte UTC-Anstoßzeit + Anzeige
--             der Ortszeit zusätzlich zur lokalen Zeit des Nutzers.
-- =============================================================================

alter table public.matches add column if not exists venue text;
alter table public.matches add column if not exists venue_tz text;
