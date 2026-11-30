-- =============================================================================
-- WM 2026 Tipprunde – Sonderwetten-Typ "Wie weit kommt Team X?"
-- Eigene Migration wegen Enum-Regel (neuer Wert nicht in selber Transaktion nutzbar).
-- =============================================================================

alter type public.special_bet_type add value if not exists 'team_progress';
