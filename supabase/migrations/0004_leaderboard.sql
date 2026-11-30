-- =============================================================================
-- WM 2026 Tipprunde – Phase 3: Leaderboard + Realtime
-- =============================================================================

-- ---------- Leaderboard-Aggregat ---------------------------------------------
-- Liefert je Spieler die Gesamtpunkte, aufgeschlüsselt nach Spielen vs.
-- Sonderwetten. SECURITY DEFINER: Gesamtpunkte ALLER Spieler sind sichtbar
-- (das ist gewollt – ein Leaderboard). Es werden NUR Aggregate zurückgegeben,
-- nie einzelne Tipps -> die Tipp-Anonymität (RLS auf bets) bleibt unberührt.
-- drop voran, damit die Migration unabhängig vom aktuellen DB-Zustand läuft
-- (Rückgabe-Signatur kann per "create or replace" sonst nicht geändert werden).
drop function if exists public.get_leaderboard();

create or replace function public.get_leaderboard()
returns table (
  player_id uuid,
  name text,
  game_points numeric,
  special_points numeric,
  total_points numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as player_id,
    p.name,
    coalesce(g.pts, 0) as game_points,
    coalesce(s.pts, 0) as special_points,
    coalesce(g.pts, 0) + coalesce(s.pts, 0) as total_points
  from public.players p
  left join (
    select player_id, sum(points_awarded) as pts
    from public.bets
    where points_awarded is not null
    group by player_id
  ) g on g.player_id = p.id
  left join (
    select player_id, sum(points_awarded) as pts
    from public.special_bet_picks
    where points_awarded is not null
    group by player_id
  ) s on s.player_id = p.id
  order by total_points desc, p.name asc;
$$;

revoke all on function public.get_leaderboard() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;

-- ---------- Realtime aktivieren ----------------------------------------------
-- Das Leaderboard lauscht auf Änderungen an bets/special_bet_picks und lädt dann
-- die Aggregat-Funktion neu. Tabellen in die Realtime-Publication aufnehmen
-- (idempotent – nur falls noch nicht enthalten).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'bets'
  ) then
    alter publication supabase_realtime add table public.bets;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'special_bet_picks'
  ) then
    alter publication supabase_realtime add table public.special_bet_picks;
  end if;
end $$;
