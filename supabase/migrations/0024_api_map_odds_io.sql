-- =============================================================================
-- WM 2026 Tipprunde – eigene Spalte für die odds-api.io-Event-ID.
-- ADDITIV: getrennt von odds_api_event_id (the-odds-api.com), damit beide
-- Import-Pfade (main + experiment) koexistieren können.
-- =============================================================================

alter table public.api_match_map
  add column if not exists odds_io_event_id text;
