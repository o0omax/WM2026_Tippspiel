-- =============================================================================
-- WM 2026 Tipprunde – Länder-Codes für Flaggen
-- ISO2-Code je Team (z. B. "de") -> Flaggen-Bild via flagcdn.com.
-- =============================================================================

alter table public.matches
  add column if not exists home_team_code text;
alter table public.matches
  add column if not exists away_team_code text;
