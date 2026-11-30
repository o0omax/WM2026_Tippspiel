-- =============================================================================
-- WM 2026 Tipprunde – Phase 1: Datenmodell (SPEC.md §9)
-- =============================================================================

-- ---------- Enums ------------------------------------------------------------
create type public.match_stage as enum (
  'group',
  'round_of_32',   -- WM 2026 hat 48 Teams -> Sechzehntelfinale
  'round_of_16',   -- Achtelfinale
  'quarter_final', -- Viertelfinale
  'semi_final',    -- Halbfinale
  'final'
);

create type public.match_status as enum ('scheduled', 'live', 'finished');

create type public.bet_type as enum ('1x2', 'handicap');

-- 1 = Heimsieg, X = Unentschieden, 2 = Auswärtssieg.
-- Handicap nutzt nur '1' und '2' (kein 'X').
create type public.outcome_1x2 as enum ('1', 'X', '2');

create type public.special_bet_type as enum (
  'winner',         -- Turniersieger
  'semifinalists',  -- die vier Halbfinalisten
  'top_scorer',     -- Top-Torschütze
  'top_assists'     -- Top-Vorlagengeber
);

-- ---------- Trigger-Helper: updated_at ---------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- players ----------------------------------------------------------
-- id == auth.users.id (1:1). Login per Zugangscode über synthetische Auth-Mail.
create table public.players (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null,
  access_code text not null unique,
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);
comment on table public.players is
  'Teilnehmer. id == auth.users.id. Login per access_code (synthetische E-Mail + Passwort).';
comment on column public.players.access_code is
  'Persönlicher Zugangscode. Wird Spielern NICHT über die API offengelegt (Spalten-Grant).';

-- ---------- matches ----------------------------------------------------------
create table public.matches (
  id         uuid primary key default gen_random_uuid(),
  home_team  text not null,
  away_team  text not null,
  kickoff    timestamptz not null,
  stage      public.match_stage not null default 'group',
  multiplier numeric(4, 2) not null default 1.00 check (multiplier > 0),
  status     public.match_status not null default 'scheduled',
  result     public.outcome_1x2,        -- 1/X/2 nach 90 Min; null bis ausgewertet
  home_score smallint,                  -- für Handicap-Auswertung (Phase 4)
  away_score smallint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.matches.multiplier is
  'K.o.-Multiplikator: group=1, R16=1.5, QF=2, SF=2.5, Final=3. '
  'round_of_32 ist in SPEC §2.3 nicht definiert -> Default 1.00, bei Bedarf anpassen.';

create index matches_kickoff_idx on public.matches (kickoff);

create trigger matches_set_updated_at
  before update on public.matches
  for each row execute function public.set_updated_at();

-- ---------- odds -------------------------------------------------------------
-- Pro Spiel beide Wettarten möglich: '1x2' (drei Quoten) und 'handicap'
-- (zwei Quoten + Linie). Punkterelevant ist nur frozen = true.
create table public.odds (
  id            uuid primary key default gen_random_uuid(),
  match_id      uuid not null references public.matches (id) on delete cascade,
  bet_type      public.bet_type not null,
  outcome       public.outcome_1x2 not null,
  value         numeric(6, 2) not null check (value > 0),
  handicap_line numeric(4, 2),          -- nur bei bet_type = 'handicap'
  frozen        boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  -- Handicap hat eine Linie, 1x2 nicht.
  constraint odds_handicap_line_chk check (
    (bet_type = '1x2' and handicap_line is null)
    or (bet_type = 'handicap' and handicap_line is not null)
  ),
  -- Handicap kennt kein Unentschieden.
  constraint odds_handicap_no_draw_chk check (
    bet_type = '1x2' or outcome <> 'X'
  ),
  -- Pro Spiel/Wettart/Ausgang genau eine Quote.
  unique (match_id, bet_type, outcome)
);

create index odds_match_id_idx on public.odds (match_id);

create trigger odds_set_updated_at
  before update on public.odds
  for each row execute function public.set_updated_at();

-- ---------- bets -------------------------------------------------------------
-- Der Spieler wählt pro Spiel GENAU EINE Wette (1x2 ODER handicap).
create table public.bets (
  id             uuid primary key default gen_random_uuid(),
  player_id      uuid not null references public.players (id) on delete cascade,
  match_id       uuid not null references public.matches (id) on delete cascade,
  bet_type       public.bet_type not null,   -- welche Wettart gewählt wurde
  pick           public.outcome_1x2 not null,
  points_awarded numeric(8, 2),              -- null bis ausgewertet
  locked         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  -- Max. EIN Tipp pro Spieler & Spiel, egal welcher bet_type.
  unique (player_id, match_id),
  constraint bets_handicap_no_draw_chk check (bet_type = '1x2' or pick <> 'X')
);

create index bets_match_id_idx on public.bets (match_id);
create index bets_player_id_idx on public.bets (player_id);

create trigger bets_set_updated_at
  before update on public.bets
  for each row execute function public.set_updated_at();

-- ---------- special_bets -----------------------------------------------------
create table public.special_bets (
  id               uuid primary key default gen_random_uuid(),
  type             public.special_bet_type not null,
  title            text not null,
  options          jsonb not null default '[]'::jsonb,  -- [{ "key": ..., "label": ... }]
  odds             jsonb not null default '{}'::jsonb,  -- { "<option_key>": <quote> }
  lock_at          timestamptz not null,                -- Abgabeschluss (vor erstem Spiel)
  frozen           boolean not null default false,
  resolved_outcome jsonb,                               -- string | string[]
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create trigger special_bets_set_updated_at
  before update on public.special_bets
  for each row execute function public.set_updated_at();

-- ---------- special_bet_picks ------------------------------------------------
create table public.special_bet_picks (
  id             uuid primary key default gen_random_uuid(),
  player_id      uuid not null references public.players (id) on delete cascade,
  special_bet_id uuid not null references public.special_bets (id) on delete cascade,
  pick           jsonb not null,             -- string | string[] (z. B. 4 Halbfinalisten)
  points_awarded numeric(8, 2),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  unique (player_id, special_bet_id)
);

create index special_bet_picks_special_bet_id_idx
  on public.special_bet_picks (special_bet_id);

create trigger special_bet_picks_set_updated_at
  before update on public.special_bet_picks
  for each row execute function public.set_updated_at();

-- ---------- api_match_map ----------------------------------------------------
-- Verknüpft dieselbe Begegnung über beide APIs (fehleranfälligste Stelle, SPEC §10).
create table public.api_match_map (
  id                       uuid primary key default gen_random_uuid(),
  match_id                 uuid not null unique references public.matches (id) on delete cascade,
  odds_api_event_id        text,
  football_api_fixture_id  text,
  created_at               timestamptz not null default now()
);
