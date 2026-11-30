-- =============================================================================
-- WM 2026 Tipprunde – Phase 4a: Stage "Spiel um Platz 3"
-- Eigene Migration, weil ein neuer Enum-Wert nicht in derselben Transaktion
-- verwendet werden darf, in der er angelegt wird.
-- =============================================================================

alter type public.match_stage add value if not exists 'third_place';
