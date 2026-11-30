-- =============================================================================
-- WM 2026 Tipprunde – "Auswertung & Gewinner": Wett-Kassen-Simulation.
--
-- Idee: Was wäre, wenn man pro Tipp einen festen Betrag (z. B. 1 €) gesetzt
-- hätte – OHNE die K.-o.-Multiplikatoren, also mit der ROHEN Quote?
--   * Gewonnener Tipp: Rückzahlung = Einsatz × Quote  (Gewinn = Einsatz×(Quote-1))
--   * Verlorener Tipp: Rückzahlung = 0                (Verlust = Einsatz)
--   Netto (Einsatz 1 €) = Σ(rohe Quote der Treffer) − Anzahl gewerteter Tipps.
--
-- Rohe Quote je Tipp:
--   * Spiel-Tipp:  points_awarded / matches.multiplier
--   * Sonderwette: points_awarded / 10   (fester Faktor aus award_special_bet)
-- Nur GEWERTETE Tipps zählen (points_awarded is not null). Admin ausgenommen.
--
-- Zwei Funktionen:
--   get_money_balance()  – Aggregat je Spieler (für Bilanz-Tabelle + Plus/Minus)
--   get_money_timeline() – ein Datensatz je gewertetem SPIEL-Tipp (für Verlauf)
-- =============================================================================

-- --- Aggregat je Spieler -----------------------------------------------------
create or replace function public.get_money_balance()
returns table (
  player_id uuid,
  name text,
  game_staked bigint,     -- Anzahl gewerteter Spiel-Tipps (= Einsätze)
  game_return numeric,    -- Σ roher Quoten der getroffenen Spiel-Tipps (Rückfluss)
  game_won bigint,        -- getroffene Spiel-Tipps
  special_staked bigint,  -- Anzahl gewerteter Sonderwetten-Tipps
  special_return numeric, -- Σ roher Quoten der getroffenen Sonderwetten
  special_won bigint,     -- getroffene Sonderwetten
  best_odd numeric        -- höchste getroffene rohe Einzelquote (Spiel oder Sonder)
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as player_id,
    p.name,
    coalesce(g.staked, 0)         as game_staked,
    coalesce(g.ret, 0)            as game_return,
    coalesce(g.won, 0)            as game_won,
    coalesce(s.staked, 0)         as special_staked,
    coalesce(s.ret, 0)            as special_return,
    coalesce(s.won, 0)            as special_won,
    greatest(coalesce(g.best, 0), coalesce(s.best, 0)) as best_odd
  from public.players p
  left join (
    select
      b.player_id,
      count(*)                                              as staked,
      count(*) filter (where b.points_awarded > 0)          as won,
      coalesce(sum(b.points_awarded / nullif(m.multiplier, 0))
        filter (where b.points_awarded > 0), 0)             as ret,
      coalesce(max(b.points_awarded / nullif(m.multiplier, 0))
        filter (where b.points_awarded > 0), 0)             as best
    from public.bets b
    join public.matches m on m.id = b.match_id
    where b.points_awarded is not null
    group by b.player_id
  ) g on g.player_id = p.id
  left join (
    select
      sp.player_id,
      count(*)                                              as staked,
      count(*) filter (where sp.points_awarded > 0)         as won,
      coalesce(sum(sp.points_awarded / 10.0)
        filter (where sp.points_awarded > 0), 0)            as ret,
      coalesce(max(sp.points_awarded / 10.0)
        filter (where sp.points_awarded > 0), 0)            as best
    from public.special_bet_picks sp
    where sp.points_awarded is not null
    group by sp.player_id
  ) s on s.player_id = p.id
  where p.is_admin = false
  order by p.name asc;
$$;

revoke all on function public.get_money_balance() from public, anon;
grant execute on function public.get_money_balance() to authenticated;

-- --- Verlauf: ein Datensatz je gewertetem Spiel-Tipp -------------------------
-- Nach Anstoß geordnet ergibt die laufende Summe von (Quote-1) bzw. -1 den
-- Kontostand-Verlauf. Sonderwetten fehlen hier bewusst (kein sauberer
-- Zeitpunkt) – sie fließen nur in die Gesamt-Bilanz ein.
create or replace function public.get_money_timeline()
returns table (
  player_id uuid,
  name text,
  kickoff timestamptz,
  won boolean,
  odd numeric            -- rohe Quote bei Treffer, sonst 0
)
language sql
stable
security definer
set search_path = public
as $$
  select
    b.player_id,
    p.name,
    m.kickoff,
    (b.points_awarded > 0)                                     as won,
    case when b.points_awarded > 0
      then b.points_awarded / nullif(m.multiplier, 0)
      else 0 end                                               as odd
  from public.bets b
  join public.matches m on m.id = b.match_id
  join public.players p on p.id = b.player_id
  where b.points_awarded is not null
    and p.is_admin = false
  order by m.kickoff asc, p.name asc;
$$;

revoke all on function public.get_money_timeline() from public, anon;
grant execute on function public.get_money_timeline() to authenticated;
