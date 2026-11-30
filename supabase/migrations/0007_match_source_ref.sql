-- =============================================================================
-- WM 2026 Tipprunde – Phase 4a: stabile Quell-ID für den Spielplan-Import
-- Quelle: github.com/rezarahiminia/worldcup2026 (statische JSON-Daten).
-- source_ref = die match-id aus der Quelle -> idempotenter Upsert.
-- =============================================================================

alter table public.matches
  add column if not exists source_ref text;

-- Voller Unique-Index: mehrere NULLs (Demo-Spiele ohne Quelle) sind erlaubt,
-- echte Quell-IDs aber eindeutig. Nötig als ON-CONFLICT-Ziel beim Upsert.
create unique index if not exists matches_source_ref_key
  on public.matches (source_ref);
