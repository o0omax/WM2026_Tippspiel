// Phase 7 – K.o.-Paarungen aus odds-api.io auflösen.
// Sobald Gruppen durch sind, stehen die K.o.-Spiele fest. Unsere matches-Zeilen
// existieren bereits (aus dem GitHub-Import) – aber mit PLATZHALTER-Namen wie
// "Runner-up Group A" oder "Winner Match 73". Die übrige Pipeline (import-odds-io,
// freeze-odds-io, import-fixtures-io) mappt odds-api.io-Events NUR per echtem
// Teamnamen; solange der Platzhalter steht, bekommt ein K.o.-Spiel keine Quoten.
//
// Diese Function ersetzt die Platzhalter durch die echten Teams. odds-api.io-Events
// liefern KEIN Runden-/Slot-Feld (nur home/away/date/status), daher matchen wir den
// Platzhalter-Slot über die ANSTOSSZEIT (kickoff) auf das passende reale Event.
// Geschrieben werden NUR home/away-Team + Team-Codes; kickoff/result/status/scores
// bleiben unberührt (die machen import-fixtures-io / Admin).
//
// Auth: echtes Schreiben verlangt CRON_SECRET. ?dry=1 = read-only Vorschau.
// Konservativ: nur EINDEUTIGE Treffer (genau 1 unbenutztes Event im Zeitfenster)
// werden geschrieben; mehrdeutige/fehlende werden nur protokolliert (Admin-Sache).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { BASE, LEAGUE, teamKey } from "../_shared/odds-io.ts";

type EventRow = {
  id: number;
  home: string;
  away: string;
  date?: string;
  status?: string;
};

type MatchRow = {
  id: string;
  home_team: string;
  away_team: string;
  home_team_code: string | null;
  away_team_code: string | null;
  stage: string;
  kickoff: string;
  source_ref: string | null;
  results_locked: boolean | null;
  status: string;
};

const KO_STAGES = new Set([
  "round_of_32",
  "round_of_16",
  "quarter_final",
  "semi_final",
  "third_place",
  "final",
]);

// Platzhalter erkennen: echte Ländernamen enthalten keine Ziffern, kein "/", und
// keines dieser Slot-Wörter. Damit bleiben "Winner Group C", "Runner-up Group A",
// "3rd Group A/B/...", "Winner Match 73", "Loser ...", "TBD" alle als Platzhalter.
function isPlaceholder(name: string): boolean {
  return /\b(group|match|runner|winner|loser|3rd|tbd|placeholder)\b/i.test(name) ||
    /[\/\d]/.test(name);
}

// Zeitfenster (Minuten), in dem ein odds-api.io-Event als "selber Slot" gilt.
// K.o.-Spiele liegen zeitlich weit auseinander; ein großzügiges Fenster fängt
// kleine Abweichungen zwischen GitHub-Anstoß (in der DB) und odds-api.io ab, ohne
// benachbarte Spiele zu verwechseln (Eindeutigkeit wird zusätzlich verlangt).
const WINDOW_MIN = 180;

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";

  if (!dry) {
    const cronSecret = Deno.env.get("CRON_SECRET");
    if (!cronSecret || req.headers.get("Authorization") !== `Bearer ${cronSecret}`) {
      return new Response("Unauthorized", { status: 401 });
    }
  }

  const key = Deno.env.get("ODDS_API_IO_KEY");
  if (!key) return Response.json({ ok: false, error: "ODDS_API_IO_KEY fehlt" }, { status: 500 });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const evRes = await fetch(`${BASE}/events?apiKey=${key}&sport=football&league=${LEAGUE}`);
    if (!evRes.ok) {
      return Response.json({ ok: false, stage: "events", body: (await evRes.text()).slice(0, 300) }, { status: 502 });
    }
    const events = (await evRes.json()) as EventRow[];

    const { data: matchRows } = await supabase
      .from("matches")
      .select("id, home_team, away_team, home_team_code, away_team_code, stage, kickoff, source_ref, results_locked, status");
    const matches = (matchRows ?? []) as MatchRow[];

    // Kanonische Anzeige-Namen + Codes (Flaggen) aus bereits aufgelösten Spielen.
    // Schlüssel = teamKey (Alias-normalisiert), damit "USA" -> "United States".
    const canonical = new Map<string, { name: string; code: string | null }>();
    for (const m of matches) {
      if (!isPlaceholder(m.home_team)) canonical.set(teamKey(m.home_team), { name: m.home_team, code: m.home_team_code });
      if (!isPlaceholder(m.away_team)) canonical.set(teamKey(m.away_team), { name: m.away_team, code: m.away_team_code });
    }
    const canon = (raw: string) => canonical.get(teamKey(raw)) ?? { name: raw, code: null };

    // Welche (home|away)-Paare gibt es schon als reale Match-Zeile? Solche Events
    // sind bereits zugeordnet (Gruppenspiele / schon aufgelöste K.o.) und dürfen
    // keinem Platzhalter-Slot mehr zugewiesen werden.
    const existingPairs = new Set<string>();
    for (const m of matches) {
      if (!isPlaceholder(m.home_team) && !isPlaceholder(m.away_team)) {
        existingPairs.add(`${teamKey(m.home_team)}|${teamKey(m.away_team)}`);
        existingPairs.add(`${teamKey(m.away_team)}|${teamKey(m.home_team)}`);
      }
    }

    // Kandidaten-Events: gültige Zeit, beide Teams real, noch keinem Slot zugeordnet.
    type Cand = { ev: EventRow; ms: number };
    const candidates: Cand[] = [];
    for (const ev of events) {
      if (!ev.date) continue;
      const ms = Date.parse(ev.date);
      if (!Number.isFinite(ms)) continue;
      if (isPlaceholder(ev.home) || isPlaceholder(ev.away)) continue;
      if (existingPairs.has(`${teamKey(ev.home)}|${teamKey(ev.away)}`)) continue;
      candidates.push({ ev, ms });
    }

    const placeholders = matches
      .filter((m) => KO_STAGES.has(m.stage) && (isPlaceholder(m.home_team) || isPlaceholder(m.away_team)))
      .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));

    const used = new Set<number>(); // Event-IDs, die schon einem Slot zugeordnet sind
    const resolved: unknown[] = [];
    const ambiguous: unknown[] = [];
    const unresolved: unknown[] = [];
    let written = 0;

    for (const m of placeholders) {
      const slotMs = Date.parse(m.kickoff);
      const near = candidates
        .filter((c) => !used.has(c.ev.id) && Math.abs(c.ms - slotMs) <= WINDOW_MIN * 60000)
        .sort((a, b) => Math.abs(a.ms - slotMs) - Math.abs(b.ms - slotMs));

      const slotLabel = `${m.home_team} vs ${m.away_team}`;

      if (near.length === 0) {
        unresolved.push({ source_ref: m.source_ref, slot: slotLabel, kickoff: m.kickoff, stage: m.stage });
        continue;
      }
      if (near.length > 1) {
        ambiguous.push({
          source_ref: m.source_ref,
          slot: slotLabel,
          kickoff: m.kickoff,
          candidates: near.map((c) => ({ id: c.ev.id, match: `${c.ev.home} - ${c.ev.away}`, date: c.ev.date })),
        });
        continue;
      }

      const ev = near[0].ev;
      used.add(ev.id);
      const h = canon(ev.home), a = canon(ev.away);
      const locked = m.results_locked === true || m.status !== "scheduled";

      const entry = {
        source_ref: m.source_ref,
        slot: slotLabel,
        kickoff: m.kickoff,
        event_id: ev.id,
        event_date: ev.date,
        resolved_to: `${h.name} vs ${a.name}`,
        home_code: h.code,
        away_code: a.code,
        locked,
        written: false as boolean,
      };

      if (locked) {
        // Admin-gesperrt oder schon live/beendet -> Namen nicht anfassen.
        resolved.push(entry);
        continue;
      }

      if (!dry) {
        const { error } = await supabase
          .from("matches")
          .update({
            home_team: h.name,
            away_team: a.name,
            home_team_code: h.code,
            away_team_code: a.code,
          })
          .eq("id", m.id);
        if (!error) { written++; entry.written = true; }
      } else {
        entry.written = true; // würde im Echtbetrieb geschrieben
      }
      resolved.push(entry);
    }

    return Response.json({
      ok: true,
      dry,
      events: events.length,
      candidateEvents: candidates.length,
      placeholderSlots: placeholders.length,
      resolvedCount: resolved.length,
      written,
      ambiguousCount: ambiguous.length,
      unresolvedCount: unresolved.length,
      resolved,
      ambiguous,
      unresolved,
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
