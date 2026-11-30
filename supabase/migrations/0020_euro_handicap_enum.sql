-- =============================================================================
-- WM 2026 Tipprunde – Europäisches 3-Weg-Handicap als zusätzliche Wettart.
-- ADDITIV: das bestehende (asiatische) 'handicap' bleibt unverändert gültig.
-- Eigene Migration wegen Enum-Regel (neuer Wert nicht in selber Transaktion
-- nutzbar) – siehe 0014_team_progress_enum.sql.
-- =============================================================================

alter type public.bet_type add value if not exists 'euro_handicap';
