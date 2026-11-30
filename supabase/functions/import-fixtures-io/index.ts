// Phase 4 (Branch experiment/odds-api-io) – Ergebnisse/Status von odds-api.io.
// Holt /events der WM-Liga und aktualisiert home_score/away_score/result/status
// der gemappten Spiele (per Teamname). Respektiert results_locked (Admin gewinnt).
// Schreibt NUR echte Endstände (status=settled); pending-Spiele bleiben unberührt.
//
// Auth: echtes Schreiben verlangt CRON_SECRET. ?dry=1 = read-only Testmodus.
// Punkte werden vom separaten award-Cron vergeben (award_all_finished), nicht hier.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { BASE, LEAGUE, teamKey } from "../_shared/odds-io.ts";

type SidePair = { home?: number | null; away?: number | null };
type EventRow = {
  id: number;
  home: string;
  away: string;
  date?: string;
  status?: string;
  // Top-Level home/away = Endstand inkl. Verlängerung/Elfmeter.
  // periods.ft = Regulationsergebnis (90 Min) – darauf gelten unsere Tipps.
  scores?: (SidePair & { periods?: Record<string, SidePair> | null }) | null;
};

// Tipps gelten NUR für die reguläre Zeit (90 Min), auch in der K.o.-Phase.
// odds-api.io liefert das Regulationsergebnis unter scores.periods.ft; das Top-Level
// scores.home/away enthält dagegen den Endstand inkl. Verlängerung (ot) und Elfmeter
// (ap). Daher ft bevorzugen und nur als Fallback (Gruppenspiele ohne Verlängerung
// bzw. fehlende periods) auf das Top-Level zurückfallen.
function regulationScore(scores: EventRow["scores"]): SidePair {
  const ft = scores?.periods?.ft;
  if (typeof ft?.home === "number" && typeof ft?.away === "number") return ft;
  return { home: scores?.home, away: scores?.away };
}

const FINISHED = new Set(["settled", "finished", "ended", "complete", "ft", "closed"]);
const LIVE = new Set(["live", "inplay", "in_play", "playing"]);

function resultFrom(hs: number, as: number): "1" | "X" | "2" {
  return hs > as ? "1" : hs === as ? "X" : "2";
}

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
      .select("id, home_team, away_team, results_locked, status, kickoff");
    const index = new Map<
      string,
      { id: string; locked: boolean; kickoff: string | null; status: string }
    >();
    for (const m of matchRows ?? []) {
      index.set(`${teamKey(m.home_team)}|${teamKey(m.away_team)}`, {
        id: m.id,
        locked: m.results_locked ?? false,
        kickoff: m.kickoff ?? null,
        status: String(m.status ?? "scheduled"),
      });
    }

    let matched = 0, finishedInApi = 0, updated = 0, skippedLocked = 0;
    const samples: unknown[] = [];

    for (const ev of events) {
      const m = index.get(`${teamKey(ev.home)}|${teamKey(ev.away)}`);
      if (!m) continue;
      matched++;

      const st = String(ev.status ?? "").toLowerCase();
      const reg = regulationScore(ev.scores);
      const hs = reg.home, as = reg.away;
      const isFinished = FINISHED.has(st) && typeof hs === "number" && typeof as === "number";
      if (!isFinished) continue; // pending/live -> keine Ergebnis-Schreibung
      finishedInApi++;

      if (m.locked) { skippedLocked++; continue; }

      if (samples.length < 10) {
        samples.push({
          match: `${ev.home}-${ev.away}`,
          score: `${hs}:${as}`, // reguläre Zeit (punkterelevant)
          finalScore: `${ev.scores?.home}:${ev.scores?.away}`, // inkl. ot/ap (nur Info)
          result: resultFrom(hs!, as!),
        });
      }

      if (!dry) {
        const { error } = await supabase
          .from("matches")
          .update({
            home_score: hs,
            away_score: as,
            result: resultFrom(hs!, as!),
            status: "finished",
          })
          .eq("id", m.id);
        if (!error) updated++;
      } else {
        updated++;
      }
    }

    // Live-Status separat (nur echtes Schreiben, nicht punkterelevant).
    let liveSet = 0;
    if (!dry) {
      for (const ev of events) {
        const m = index.get(`${teamKey(ev.home)}|${teamKey(ev.away)}`);
        if (!m || m.locked) continue;
        if (LIVE.has(String(ev.status ?? "").toLowerCase())) {
          const { error } = await supabase.from("matches").update({ status: "live" }).eq("id", m.id);
          if (!error) liveSet++;
        }
      }
    }

    // Kickoff-Sync: gespeicherter kickoff vs. odds-api.io date (sauberes UTC).
    // Korrigiert den Zeitzonen-Bug aus dem GitHub-Import, BEVOR ein Spiel anpfeift.
    // Nur status='scheduled' und nicht admin-gesperrte Spiele werden angefasst –
    // laufende/beendete Spiele sowie manuelle Admin-Zeiten bleiben unberührt.
    // ?dry=1 meldet die Abweichungen nur, ohne zu schreiben.
    const kickoffDiffs: Array<{
      match: string;
      db_kickoff: string | null;
      api_date: string;
      diff_min: number;
      synced: boolean;
    }> = [];
    let kickoffUpdated = 0;
    for (const ev of events) {
      const m = index.get(`${teamKey(ev.home)}|${teamKey(ev.away)}`);
      if (!m || !ev.date || !m.kickoff) continue;
      const apiMs = Date.parse(ev.date);
      const dbMs = Date.parse(m.kickoff);
      if (!Number.isFinite(apiMs) || !Number.isFinite(dbMs)) continue;
      const diffMin = Math.round((apiMs - dbMs) / 60000);
      if (Math.abs(diffMin) < 1) continue;

      const syncable = m.status === "scheduled" && !m.locked;
      let synced = false;
      if (syncable && !dry) {
        const { error } = await supabase
          .from("matches")
          .update({ kickoff: ev.date })
          .eq("id", m.id);
        if (!error) {
          synced = true;
          kickoffUpdated++;
        }
      } else if (syncable && dry) {
        synced = true; // würde im Echtbetrieb synchronisiert
      }
      kickoffDiffs.push({
        match: `${ev.home}-${ev.away}`,
        db_kickoff: m.kickoff,
        api_date: ev.date,
        diff_min: diffMin,
        synced,
      });
    }

    return Response.json({
      ok: true,
      dry,
      events: events.length,
      matched,
      finishedInApi,
      updated,
      skippedLocked,
      liveSet,
      kickoffMismatches: kickoffDiffs.length,
      kickoffUpdated,
      kickoffDiffs,
      samples,
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
