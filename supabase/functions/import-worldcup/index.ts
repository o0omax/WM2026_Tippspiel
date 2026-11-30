// Phase 4a – Spielplan-Import aus github.com/rezarahiminia/worldcup2026
// (statische JSON-Dateien, frei, ohne Key). Idempotenter Upsert in matches
// über source_ref. Dient später auch dem Ergebnis-Update (Scores/Status).
//
// Nutzt den automatisch bereitgestellten SUPABASE_SERVICE_ROLE_KEY (umgeht RLS).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const RAW = "https://raw.githubusercontent.com/rezarahiminia/worldcup2026/main";

const STAGE_MAP: Record<string, { stage: string; mult: number }> = {
  group: { stage: "group", mult: 10 },
  r32: { stage: "round_of_32", mult: 15 },
  r16: { stage: "round_of_16", mult: 20 },
  qf: { stage: "quarter_final", mult: 25 },
  sf: { stage: "semi_final", mult: 30 },
  third: { stage: "third_place", mult: 30 },
  final: { stage: "final", mult: 40 },
};

// stadium_id -> IANA-Zeitzone (DST wird über die Intl-API automatisch beachtet).
const STADIUM_TZ: Record<string, string> = {
  "1": "America/Mexico_City", // Mexico City
  "2": "America/Mexico_City", // Guadalajara
  "3": "America/Monterrey", // Monterrey
  "4": "America/Chicago", // Dallas
  "5": "America/Chicago", // Houston
  "6": "America/Chicago", // Kansas City
  "7": "America/New_York", // Atlanta
  "8": "America/New_York", // Miami
  "9": "America/New_York", // Boston
  "10": "America/New_York", // Philadelphia
  "11": "America/New_York", // New York/New Jersey
  "12": "America/Toronto", // Toronto
  "13": "America/Vancouver", // Vancouver
  "14": "America/Los_Angeles", // Seattle
  "15": "America/Los_Angeles", // San Francisco Bay Area
  "16": "America/Los_Angeles", // Los Angeles
};
const DEFAULT_TZ = "America/New_York";

type TeamJson = { id: string; name_en: string; iso2?: string };
type StadiumJson = { id: string; name_en: string };
type MatchJson = {
  id: string;
  home_team_id: string;
  away_team_id: string;
  home_score: string;
  away_score: string;
  group: string;
  local_date: string; // "MM/DD/YYYY HH:MM" (Ortszeit des Stadions)
  finished: string; // "TRUE" | "FALSE"
  time_elapsed: string;
  type: string;
  stadium_id: string;
  home_team_label?: string;
  away_team_label?: string;
};

// Offset (ms) der Zeitzone gegenüber UTC zum Zeitpunkt ts.
function tzOffset(ts: number, tz: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(
    dtf.formatToParts(new Date(ts)).map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return asUtc - ts;
}

// Wanduhrzeit (Ortszeit) im Stadion -> korrekte UTC-ISO.
function wallTimeToUtc(local: string, tz: string): string | null {
  const m = local.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, mm, dd, yyyy, hh, min] = m;
  const guess = Date.UTC(+yyyy, +mm - 1, +dd, +hh, +min);
  let utc = guess - tzOffset(guess, tz);
  const off2 = tzOffset(utc, tz); // DST-Randfälle korrigieren
  utc = guess - off2;
  return new Date(utc).toISOString();
}

Deno.serve(async (req) => {
  // Cron-Auth über einen eigenen Token (kein service_role key).
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!cronSecret || req.headers.get("Authorization") !== `Bearer ${cronSecret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const [teamsRes, stadiumsRes, matchesRes] = await Promise.all([
      fetch(`${RAW}/football.teams.json`),
      fetch(`${RAW}/football.stadiums.json`),
      fetch(`${RAW}/football.matches.json`),
    ]);
    const teams = (await teamsRes.json()) as TeamJson[];
    const stadiums = (await stadiumsRes.json()) as StadiumJson[];
    const matches = (await matchesRes.json()) as MatchJson[];

    // Admin-gesperrte Spiele: deren Ergebnis/Status NICHT überschreiben.
    const { data: existingRows } = await supabase
      .from("matches")
      .select("source_ref, results_locked, result, status, home_score, away_score")
      .not("source_ref", "is", null);
    const lockMap = new Map<
      string,
      { result: string | null; status: string; home_score: number | null; away_score: number | null }
    >();
    for (const e of existingRows ?? []) {
      if (e.results_locked) lockMap.set(String(e.source_ref), e);
    }

    const teamName = new Map<string, string>();
    const teamCode = new Map<string, string>();
    for (const t of teams) {
      teamName.set(String(t.id), t.name_en);
      if (t.iso2) teamCode.set(String(t.id), t.iso2.toLowerCase());
    }
    const stadiumName = new Map<string, string>();
    for (const s of stadiums) stadiumName.set(String(s.id), s.name_en);

    const resolve = (id: string, label?: string) =>
      id && id !== "0"
        ? (teamName.get(id) ?? label ?? `Team ${id}`)
        : (label ?? "n/a");
    const codeOf = (id: string) =>
      id && id !== "0" ? (teamCode.get(id) ?? null) : null;

    let skipped = 0;
    const rows = [];
    for (const m of matches) {
      const map = STAGE_MAP[m.type];
      if (!map) {
        skipped++;
        continue;
      }
      const tz = STADIUM_TZ[String(m.stadium_id)] ?? DEFAULT_TZ;
      const kickoff = wallTimeToUtc(m.local_date, tz);
      if (!kickoff) {
        skipped++;
        continue;
      }

      const finished = m.finished === "TRUE";
      const hs = parseInt(m.home_score, 10);
      const as = parseInt(m.away_score, 10);
      const haveScores = finished && Number.isFinite(hs) && Number.isFinite(as);
      const result = haveScores ? (hs > as ? "1" : hs === as ? "X" : "2") : null;
      const status = finished
        ? "finished"
        : m.time_elapsed && m.time_elapsed !== "notstarted"
          ? "live"
          : "scheduled";

      // Admin-gesperrtes Ergebnis erhalten (sonst Quelle).
      const lock = lockMap.get(String(m.id));

      rows.push({
        source_ref: String(m.id),
        home_team: resolve(m.home_team_id, m.home_team_label),
        away_team: resolve(m.away_team_id, m.away_team_label),
        home_team_code: codeOf(m.home_team_id),
        away_team_code: codeOf(m.away_team_id),
        kickoff,
        stage: map.stage,
        group_label: m.type === "group" ? m.group : null,
        multiplier: map.mult,
        status: lock ? lock.status : status,
        result: lock ? lock.result : result,
        home_score: lock ? lock.home_score : haveScores ? hs : null,
        away_score: lock ? lock.away_score : haveScores ? as : null,
        venue: stadiumName.get(String(m.stadium_id)) ?? null,
        venue_tz: tz,
      });
    }

    const { error } = await supabase
      .from("matches")
      .upsert(rows, { onConflict: "source_ref" });

    if (error) {
      return Response.json({ ok: false, error: error.message }, { status: 500 });
    }

    return Response.json({
      ok: true,
      teams: teams.length,
      stadiums: stadiums.length,
      matchesInSource: matches.length,
      upserted: rows.length,
      skipped,
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
