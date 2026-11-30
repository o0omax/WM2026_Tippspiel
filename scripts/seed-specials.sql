-- Seed echter Team-Sonderwetten aus der matches-Tabelle (Phase 5, schlank).
-- Quoten bleiben leer ({}) und werden später gepflegt. Wiederholbar (idempotent).
-- Voraussetzung: Migration 0025 (Enum-Typen) ist angewendet.
-- Spieler-Wetten (top_scorer, golden_glove, golden_ball) brauchen eine
-- Spielerliste und werden hier NICHT geseedet.

-- Gruppen-Teams (dedupliziert) aus den echten Gruppenspielen.
with gt as (
  select distinct group_label, team from (
    select group_label, home_team as team from public.matches
      where stage = 'group' and source_ref is not null and group_label is not null
    union
    select group_label, away_team from public.matches
      where stage = 'group' and source_ref is not null and group_label is not null
  ) x
),
all_opts as (
  select jsonb_agg(jsonb_build_object('key', team, 'label', team) order by team) as opts
  from (select distinct team from gt) t
)
update public.special_bets
  set options = (select opts from all_opts), odds = '{}'::jsonb, frozen = false
where type in ('winner', 'semifinalists');

-- Gruppensieger A–L: pro Gruppe die 4 Teams (nur anlegen, falls noch nicht da).
with gt as (
  select distinct group_label, team from (
    select group_label, home_team as team from public.matches
      where stage = 'group' and source_ref is not null and group_label is not null
    union
    select group_label, away_team from public.matches
      where stage = 'group' and source_ref is not null and group_label is not null
  ) x
),
g as (
  select group_label,
         jsonb_agg(jsonb_build_object('key', team, 'label', team) order by team) as opts
  from gt group by group_label
)
insert into public.special_bets (type, title, options, odds, lock_at, frozen)
select 'group_winner'::public.special_bet_type,
       'Gruppensieger ' || group_label,
       opts,
       '{}'::jsonb,
       (select min(kickoff) from public.matches where source_ref is not null),
       false
from g
where not exists (
  select 1 from public.special_bets sb
  where sb.type = 'group_winner' and sb.title = 'Gruppensieger ' || g.group_label
);
