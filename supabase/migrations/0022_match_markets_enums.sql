-- =============================================================================
-- WM 2026 Tipprunde – Neue Match-Wettarten (ADDITIV):
--   double_chance (Doppelte Chance, 1X / X2)
--   over_under    (Über/Unter Tore, Linie 2,5)
--   btts          (Beide Mannschaften treffen, ja/nein)
-- Eigene Migration wegen Enum-Regel (neuer Wert nicht in selber Transaktion
-- nutzbar) – siehe 0014/0020.
-- =============================================================================

alter type public.bet_type add value if not exists 'double_chance';
alter type public.bet_type add value if not exists 'over_under';
alter type public.bet_type add value if not exists 'btts';

-- Neue Ausgänge für diese Wettarten (Enum outcome_1x2 wird generischer genutzt).
alter type public.outcome_1x2 add value if not exists '1X';
alter type public.outcome_1x2 add value if not exists 'X2';
alter type public.outcome_1x2 add value if not exists 'over';
alter type public.outcome_1x2 add value if not exists 'under';
alter type public.outcome_1x2 add value if not exists 'yes';
alter type public.outcome_1x2 add value if not exists 'no';
