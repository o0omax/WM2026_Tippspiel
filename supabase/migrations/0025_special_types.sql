-- =============================================================================
-- WM 2026 Tipprunde – neue Sonderwetten-Typen (ADDITIV):
--   group_winner  (Gruppensieger A–L)
--   golden_glove  (Bester Torwart)
--   golden_ball   (Bester Spieler)
-- Eigene Migration wegen Enum-Regel (neuer Wert nicht in selber Transaktion
-- nutzbar) – siehe 0014/0020/0022.
-- =============================================================================

alter type public.special_bet_type add value if not exists 'group_winner';
alter type public.special_bet_type add value if not exists 'golden_glove';
alter type public.special_bet_type add value if not exists 'golden_ball';
