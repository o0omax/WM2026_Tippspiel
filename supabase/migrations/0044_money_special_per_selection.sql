-- =============================================================================
-- WM 2026 Tipprunde – Wettkasse: Sonderwetten "1 € pro Auswahl".
--
-- Bisher zählte jeder Sonderwetten-Pick als EIN Einsatz. Bei Mehrfach-Wetten
-- (z. B. "Halbfinalisten – bis zu 4") ist ein Pick aber mehrere Einzelwetten.
-- Ab jetzt gilt: JEDE getippte Auswahl = ein eigener 1-€-Einsatz.
--   * staked  = Anzahl aller getippten Auswahlen (nicht der Picks)
--   * won     = Anzahl der RICHTIGEN Auswahlen
--   * return  = Σ roher Quoten der richtigen Auswahlen (= points_awarded/10)
--   * best    = höchste getroffene EINZEL-Quote (nicht mehr die Pick-Summe)
--
-- Spiel-Tipps unverändert. Nur die Sonderwetten-Teilabfrage wird ersetzt.
-- =============================================================================

create or replace function public.get_money_balance()
returns table (
  player_id uuid,
  name text,
  game_staked bigint,
  game_return numeric,
  game_won bigint,
  special_staked bigint,
  special_return numeric,
  special_won bigint,
  best_odd numeric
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
    -- Jede einzelne getippte Auswahl (Team/Option) als eigener Einsatz.
    select
      sel.player_id,
      count(*)                                              as staked,
      count(*) filter (where sel.correct)                   as won,
      coalesce(sum(sel.odd) filter (where sel.correct), 0)  as ret,
      coalesce(max(sel.odd) filter (where sel.correct), 0)  as best
    from (
      select
        sp.player_id,
        (sb.resolved_outcome @> to_jsonb(k.value)) as correct,
        (sb.odds ->> k.value)::numeric             as odd
      from public.special_bet_picks sp
      join public.special_bets sb on sb.id = sp.special_bet_id
      cross join lateral jsonb_array_elements_text(
        case when jsonb_typeof(sp.pick) = 'array'
             then sp.pick
             else jsonb_build_array(sp.pick) end
      ) as k(value)
      where sp.points_awarded is not null
    ) sel
    group by sel.player_id
  ) s on s.player_id = p.id
  where p.is_admin = false
  order by p.name asc;
$$;

revoke all on function public.get_money_balance() from public, anon;
grant execute on function public.get_money_balance() to authenticated;
