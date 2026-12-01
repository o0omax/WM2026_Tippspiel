# ⚽ WM 2026 Tipprunde

Mobile-first Web-App für eine private Tipprunde zur Fußball-WM 2026: Gewettet wird
auf 1/X/2 oder ein asiatisches Handicap. Wer richtig liegt, bekommt die **echte
Buchmacher-Quote als Punkte**. Die App lief das ganze Turnier über produktiv mit
17 Spielern, 104 Spielen und rund 1.400 Tipps.

Dieses Repository ist die **Portfolio-Fassung**. Die App startet ohne Backend in
einem Demo-Modus mit **Zeitreise**: Du springst an einen beliebigen Zeitpunkt des
Turniers, tippst offene Spiele und siehst die Tabelle exakt so, wie sie in diesem
Moment aussah.

> 🔗 **Live-Demo:** `<LINK EINFÜGEN>`

| Tippen | Tabelle | Zeitreise | Auswertung |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/tippen.jpg" width="200" alt="Offenes Spiel mit Quoten für 1/X/2 und Handicap"> | <img src="docs/screenshots/tabelle.jpg" width="200" alt="Tabelle zum simulierten Zeitpunkt"> | <img src="docs/screenshots/zeitreise.jpg" width="200" alt="Zeitreise-Switcher mit Turnierphasen und Slider"> | <img src="docs/screenshots/auswertung.jpg" width="200" alt="Endstand und Wettkasse zum Turnierende"> |
| Offenes Spiel: Standard oder Handicap | Stand zum gewählten Zeitpunkt | Sprung in jede Turnierphase | Endstand und Wettkasse |

---

## Highlights

- **Quoten = Punkte:** Punkterelevant ist immer die eingefrorene Quote. Ein
  Cron-Job schreibt sie kurz vor Anpfiff fest (`odds.frozen`), damit Live-Quoten
  nach Spielbeginn nichts mehr verfälschen.
- **Anonymität per Row Level Security:** Vor Anpfiff sieht jeder Spieler nur die
  eigenen Tipps, ab Anpfiff alle. Das erzwingt Postgres, nicht das Frontend.
- **Zeitreise-Demo** mit einer einzigen Zeitquelle für Server und Client: kein
  Hydration-Mismatch und keine Ergebnisse aus der Zukunft, auch nicht im
  RSC-Payload oder im JS-Bundle.
- **Scoring in SQL und TypeScript, per Test abgeglichen:** Die TS-Portierung
  reproduziert alle 1.424 von Postgres vergebenen Punktwerte und die Endtabelle
  der SQL-Funktionen exakt.
- **Leaderboard mit Extras:** Realtime-Updates, Spezialwertungen (Ø pro Tipp,
  Trefferquote, höchste getroffene Quote), Trendpfeile, eine Wettkassen-Simulation
  („Was hättest du mit echtem Geld?“) und eine satirische Einheits-Tabelle.

---

## Scoring

| Wette | Punkte bei Treffer |
|---|---|
| Standard (1/X/2 nach 90 Min.) | gefrorene Quote × Runden-Faktor |
| Asiatisches Handicap (Linie aus Heimsicht, z. B. Heim −1,5) | gefrorene Quote × Runden-Faktor; Tordifferenz genau auf der Linie = Push (0) |
| Sonderwetten (Weltmeister, Gruppensieger, Teamfortschritt) | Σ Quoten der richtigen Optionen × 10 |
| Halbfinalisten (bis zu 4 Teams) | ab 2 Treffern: Σ Quoten der Treffer × 10 |

**Runden-Faktor:** Gruppe ×10 · Sechzehntelfinale ×15 · Achtelfinale ×20 ·
Viertelfinale ×25 · Halbfinale und Spiel um Platz 3 ×30 · Finale ×40

Pro Spiel zählt genau **ein** Tipp, Standard *oder* Handicap. Die DB erzwingt das
mit `unique (player_id, match_id)`.

> Beispiel: Spanien – Saudi-Arabien, Tipp „1“ zur Quote 1,08, Gruppenphase →
> 1,08 × 10 = **10,80 Punkte**.

Referenz-Implementierung: `award_points_for_match` / `award_special_bet` in
[`supabase/migrations`](supabase/migrations). Die TS-Portierung liegt in
[`lib/scoring`](lib/scoring).

---

## Architektur

```
            Produktion                                   Demo (NEXT_PUBLIC_DEMO_MODE=1)
 ┌──────────────────────────────┐
 │ odds-api.io  ·  WC-Fixtures  │
 └──────────────┬───────────────┘
                │ pg_cron → Edge Functions (Deno, CRON_SECRET)
                ▼
 ┌──────────────────────────────┐              ┌───────────────────────────────┐
 │ Supabase Postgres            │              │ data/demo-snapshot.json       │
 │  · RLS (Anonymität)          │              │  (pseudonymisierter Export)   │
 │  · SQL: Scoring + Tabellen   │              │ + Besucher-Tipps im Cookie    │
 └──────────────┬───────────────┘              └───────────────┬───────────────┘
                │ SupabaseRepository                           │ DemoRepository
                └──────────────────┬───────────────────────────┘
                                   ▼
                    lib/data · TippRepository (Interface)
                                   ▼
            Next.js App Router: Server Components + Server Actions
                                   ▼
                    Client Components (identische UI)
```

- **Repository-Pattern** ([`lib/data`](lib/data)): Pages und Server Actions kennen
  nur das Interface `TippRepository`. Welche Implementierung läuft, entscheidet ein
  Build-Flag. Die UI ist in beiden Modi identisch.
- **Server Actions** ([`app/actions.ts`](app/actions.ts)) sind der einzige
  Lese-/Schreibweg für Client-Komponenten. Eingaben werden dort validiert, denn
  Actions sind öffentliche Endpunkte.
- **Edge Functions** ([`supabase/functions`](supabase/functions)) importieren
  Spielplan, Quoten und K.-o.-Bracket, frieren Quoten ein und werten aus. Jede
  Function prüft ein `CRON_SECRET`. Der anon key ist öffentlich und schützt sie
  deshalb nicht.

### Zeitreise-Modus

| Baustein | Aufgabe |
|---|---|
| [`lib/time/server.ts`](lib/time/server.ts) `getNow()` | einzige Zeitquelle im Server: echte Uhr oder simulierter Zeitpunkt aus dem Cookie, request-weit gecacht |
| [`lib/time/now-context.tsx`](lib/time/now-context.tsx) `useNow()` | reicht genau diesen Wert an Client-Komponenten weiter, sodass SSR und Hydration denselben Zeitpunkt sehen |
| [`lib/demo/timeline.ts`](lib/demo/timeline.ts) | projiziert den Snapshot auf Zeitpunkt T (rein funktional, getestet) |
| [`app/_components/demo-time-bar.tsx`](app/_components/demo-time-bar.tsx) | Switcher mit Presets (Gruppenphase … Finale) und Slider |

Regeln zum Zeitpunkt T:
- **Vor Anpfiff:** Das Spiel ist tippbar, die Quoten sind sichtbar, fremde Tipps
  bleiben verborgen.
- **Bis 2 h nach Anpfiff:** Das Spiel läuft, ein Ergebnis gibt es noch nicht.
- **Danach:** Ergebnis und Punkte sind sichtbar.
- **K.-o.-Paarungen** erscheinen erst, wenn die vorherige Runde komplett gespielt
  ist. Sonst würde die Paarung verraten, wer weiterkommt.
- **Sonderwetten** gelten erst als aufgelöst, wenn ihr Ergebnis tatsächlich
  feststand.

Anstoßzeiten werden in einer festen Zeitzone (`Europe/Berlin`) formatiert, damit
der Server-Render (UTC) und der Browser denselben Text erzeugen.

**Besucher-Tipps** liegen nur in Cookies des Besuchers, eine Verbindung zu Supabase
gibt es nicht. Cookies statt localStorage, weil der Server sie beim Rendern kennen
muss: Die Tabelle zum Zeitpunkt T enthält „Du (Demo)“ ohne Flackern und ohne
Hydration-Mismatch.

---

## Tech-Stack

- **Frontend:** Next.js 15 (App Router, Server Components, Server Actions),
  React 19, TypeScript strict, Tailwind CSS 4, PWA-Manifest
- **Backend:** Supabase mit Postgres, Auth, Realtime und RLS sowie Edge Functions
  (Deno) und `pg_cron` + `pg_net`
- **Daten:** odds-api.io (Quoten, Buchmacher Unibet) und ein WM-Spielplan-Feed
- **Tests:** Vitest. Scoring-Parität SQL ↔ TS und Zeitkonsistenz („keine Leaks“)
- **Hosting:** Vercel (Frontend), Supabase (Backend/Cron)

---

## Lokal starten: Demo-Modus (ohne Backend)

```bash
npm install
npm run dev:demo      # http://localhost:3000
npm test              # Scoring- und Zeitreise-Tests
```

Supabase-Variablen sind dafür nicht nötig. Deployment der Demo auf Vercel: die
Umgebungsvariable `NEXT_PUBLIC_DEMO_MODE=1` setzen, fertig.

## Lokal starten: Produktion (mit Supabase)

1. `.env.example` nach `.env.local` kopieren und URL und anon key eintragen.
2. Migrationen anwenden: `npx supabase db push`. In den Cron-Migrationen
   `YOUR_PROJECT_REF` durch die eigene Projekt-Referenz ersetzen.
3. Secrets setzen: `npx supabase secrets set ODDS_API_IO_KEY=… CRON_SECRET=…`.
   Denselben `CRON_SECRET` im Vault als `cron_secret` hinterlegen.
4. Spieler anlegen: `scripts/players.example.json` nach `scripts/players.local.json`
   kopieren (gitignored), dann `npm run seed:players`.
5. `npm run dev`

Den Demo-Snapshot aus einer laufenden Instanz neu erzeugen (nur lesend, mit
Pseudonymisierung): `npm run export:demo`.

---

## Datenschutz

- Die Demo-Daten sind **pseudonymisiert**: Spielernamen sind fiktiv, alle IDs
  synthetisch, Zugangscodes und Admin-Accounts werden nicht exportiert. Öffentlich
  bleiben nur die Turnierdaten (Teams, Ergebnisse, Quoten).
- Die echte Teilnehmerliste liegt nur lokal (`scripts/players.local.json`,
  gitignored).
- API-Keys liegen ausschließlich als Supabase-Secrets vor, `.env*` ist ignoriert.

## Projektstruktur

```
app/                 Routen (tippen, leaderboard, sonderwetten, auswertung, profil, admin)
app/actions.ts       Server Actions (einziger Lese-/Schreibweg für Client-Komponenten)
lib/data/            Repository-Interface + Supabase- und Demo-Implementierung
lib/scoring/         Scoring + Tabellen als reine Funktionen (Port der SQL-Logik)
lib/demo/            Snapshot, Zeitachse, Besucher-Cookies
lib/time/            zentrale Zeitquelle (Server + Client)
supabase/migrations/ Schema, RLS, SQL-Scoring, Cron-Jobs
supabase/functions/  Edge Functions (Import, Freeze, Auswertung)
tests/               Vitest
```
