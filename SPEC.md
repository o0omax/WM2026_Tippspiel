# SPEC.md – WM 2026 Tipprunde (vollständige Anforderungen)

> Gesamtbild des Projekts. Claude Code liest dies als Kontext; gebaut wird in Phasen
> (siehe Abschnitt "Bau-Reihenfolge"). Kurzer Dauerkontext steht in `CLAUDE.md`.

---

## 1. Überblick & Ziel

Private, mobile-first Web-App für eine Fußball-Tipprunde unter ~10 Freunden zur
WM 2026. Spieler tippen auf den Ausgang von Spielen und sammeln Punkte in Höhe der
Wettquote. Es gibt zusätzlich Sonderwetten vor Turnierstart und einen
Punkte-Multiplikator in der K.-o.-Phase. Eine Live-Tabelle zeigt den Punktestand.

Kein kommerzielles Produkt – Komfort und Spielspaß vor Perfektion. Trotzdem müssen
zwei Dinge sauber sein: die korrekte Punkteberechnung und die Tipp-Anonymität.

---

## 2. Wett-Typen & Punktelogik

### 2.1 Standardwette (1/X/2)
- Getippt wird auf Heimsieg (1), Unentschieden (X) oder Auswärtssieg (2) nach
  90 Minuten regulärer Spielzeit. Keine Ergebnis- oder Tordifferenz-Tipps.
- Pro Spiel drei Quoten (Sieg Heim / Unentschieden / Sieg Auswärts).
- Bei korrektem Tipp bekommt der Spieler die zugehörige Quote als Punkte gutgeschrieben
  (Quote 2,40 → 2,40 Punkte). Falscher Tipp = 0 Punkte.

### 2.2 Handicap-Wette
- Bei JEDEM Spiel gibt es zusätzlich zur Standardwette eine Handicap-Wette, basierend
  auf dem Spreads-Markt von The Odds API (z.B. Favorit -1.5).
- Der Spieler WÄHLT pro Spiel, ob er die Standardwette ODER die Handicap-Wette spielt.
  Nicht beide. Pro Spieler und Spiel zählt genau EIN Tipp → keine Doppelpunkte.
- Bei korrektem Handicap-Tipp bekommt der Spieler die Handicap-Quote als Punkte.
- Liefert die API für ein Spiel keinen Spread, steht nur die Standardwette zur Wahl
  (+ Log-Eintrag, damit man es nachvollziehen kann).
- Auswertung der Handicap-Wette erfolgt anhand des tatsächlichen Endergebnisses
  (Tordifferenz vs. Handicap-Linie).

### 2.3 Punkte-Multiplikator (K.-o.-Phase)
Auf die in einem Spiel erzielten Punkte wird je nach Turnierphase ein Faktor angewendet:
- Gruppenphase: ×1
- Achtelfinale: ×1,5
- Viertelfinale: ×2
- Halbfinale: ×2,5
- Finale: ×3

Der Multiplikator gilt für Standard- und Handicap-Wette gleichermaßen.

### 2.4 Quoten-Freeze
- Es zählt immer die zum Freeze-Zeitpunkt gespeicherte Quote, NICHT die Live-Quote bei
  Tippabgabe.
- Ein Cron-Job zieht pro Spiel die Quoten einmalig ~90 Min vor Anpfiff und schreibt sie
  fest (`frozen = true`). Danach keine Updates mehr für dieses Spiel.
- Vor dem Freeze dürfen aktuelle Quoten angezeigt werden (gecacht), sind aber nicht
  punkterelevant.

---

## 3. Sonderwetten (vor Turnierstart)

Vier Sonderwetten, alle automatisch über API-Football validierbar:
- **Turniersieger** – aus dem Finale / Bracket ableitbar.
- **Halbfinalisten** – die vier Teams im Halbfinale (Bracket-Struktur).
- **Top-Torschütze** – API-Football `topscorers`.
- **Top-Vorlagengeber** – API-Football `topassists`.

Regeln:
- Quoten werden einmalig zum Turnierstart festgeschrieben (Outright-Märkte, wo verfügbar).
- Abgabe nur vor dem ersten Spiel des Turniers; danach gesperrt.
- Bei korrektem Tipp: Quote als Punkte (analog zu Spielwetten, ohne Multiplikator).
- Auswertung primär automatisch via API-Football; Admin-Override für Notfälle.

---

## 4. Spielbetrieb & Auswertung

- Spielplan, Ergebnisse, Top-Scorer/Assists und Bracket kommen aus API-Football
  (league=1, season=2026).
- Ein Cron-Job zieht nach Spielende die Ergebnisse, berechnet die Punkte und vergibt sie.
- **Admin-Override:** Ein einfaches `is_admin`-Flag erlaubt manuelles Eintragen/Korrigieren
  von Ergebnissen, falls die API fehlerhaft oder unvollständig ist. Kein komplexes
  Rollensystem.

---

## 5. Tippabgabe & Anonymität

- Spieler können tippen bis zum Anpfiff des jeweiligen Spiels; danach gesperrt.
- Möglich sein muss: einzelne Spiele tippen UND alle Spiele einer Runde im Voraus.
- **Anonymität:** Tipps anderer Spieler sind bis zum Anpfiff verborgen. Ab Anpfiff
  werden alle Tipps des Spiels sichtbar. Umsetzung zwingend über Row Level Security.

---

## 6. Leaderboard

- Live-aktualisierende Punktetabelle aller Spieler (Supabase Realtime), sortiert nach
  Gesamtpunkten.
- Aufschlüsselbar: Punkte aus Spielen vs. Punkte aus Sonderwetten.

---

## 7. Auth

- ~10 bekannte Spieler. Simpel halten: persönlicher Zugangscode pro Spieler, kein
  Passwort-Stress. Ein `is_admin`-Flag für den Verwalter.

---

## 8. Tech-Stack & Hosting

- Frontend: Next.js (App Router), React, TypeScript strict, Tailwind. Mobile-first.
- Backend/DB: Supabase (Postgres, Auth, Realtime, Edge Functions).
- Cron: Supabase Edge Functions + pg_cron.
- Hosting: Frontend → Vercel, Backend/Cron → Supabase.
- Externe APIs:
  - The Odds API → Quoten (Standard + Spreads/Handicap). Limit 100 req/h.
  - API-Football (api-sports.io v3) → Ergebnisse, Scorer, Assists, Bracket. 100 req/Tag.
- API-Keys als Supabase Secrets: `ODDS_API_KEY`, `API_FOOTBALL_KEY`. Im Code via
  `Deno.env.get(...)`. Niemals im Frontend/Repo.
- API-Dokumentation liegt lokal in `API_Football_Documentation/` und
  `ODDSAPI_Documentation/` – vor API-Code dort nachschlagen.

---

## 9. Datenmodell (Vorschlag, anpassbar)

- `players` (id, name, access_code, is_admin)
- `matches` (id, home_team, away_team, kickoff, stage, multiplier, status, result)
- `odds` (id, match_id, bet_type ['1x2' | 'handicap'], outcome, value, handicap_line, frozen)
- `bets` (id, player_id, match_id, bet_type, pick, points_awarded, locked)
  - Constraint: max. ein Tipp pro (player_id, match_id), egal welcher bet_type.
- `special_bets` (id, type, options, odds, resolved_outcome)
- `special_bet_picks` (id, player_id, special_bet_id, pick, points_awarded)
- `api_match_map` (id, match_id, odds_api_event_id, football_api_fixture_id)
  - Verknüpft dieselbe Begegnung über beide APIs hinweg.

---

## 10. Wichtige Stolperfallen

- **API-Matching** (Mapping-Tabelle) ist die fehleranfälligste Stelle – Team-Namen/IDs
  unterscheiden sich zwischen den APIs. Sorgfältig bauen und testen.
- **Free-Tier-Saisons** von API-Football können eingeschränkt sein – prüfen, ob
  season=2026 abrufbar ist, bevor man sich darauf verlässt.
- **Rate-Limits:** alles in Supabase cachen, niemals live pollen.
- **Handicap-Auswertung:** Tordifferenz-Logik testen (Grenzfälle bei .0-Linien:
  Push/Rückerstattung definieren oder bewusst ausschließen).

---

## 11. Bau-Reihenfolge (Phasen)

1. **Phase 1:** Projekt-Grundgerüst + Datenmodell + RLS + simple Auth.
2. **Phase 2:** Tippabgabe (Standard + Handicap-Wahl) + Anonymität (RLS-getestet).
3. **Phase 3:** Leaderboard (Realtime), Aufschlüsselung Spiele/Sonderwetten.
4. **Phase 4:** API-Anbindung (beide APIs + Mapping), Quoten-Freeze-Cron,
   Ergebnis-Cron, Punkteberechnung, Sonderwetten-Auswertung, Admin-Override.

Nach jeder Phase: stoppen, Zusammenfassung, testen, committen.
