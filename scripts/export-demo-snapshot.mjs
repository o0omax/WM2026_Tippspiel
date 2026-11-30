// Exportiert einen PSEUDONYMISIERTEN Snapshot der Turnierdaten für den
// Demo-/Preview-Modus nach data/demo-snapshot.json.
//
// Aufruf:  node scripts/export-demo-snapshot.mjs
// Liest NEXT_PUBLIC_SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY aus .env.local.
// NUR LESEND – schreibt nichts in die Datenbank.
//
// Anonymisierung:
//   * Spielernamen  -> fiktive Pseudonyme (Zuordnung über sortierte UUIDs,
//                      also ohne Bezug zu Name oder Rang)
//   * Alle IDs      -> kurze synthetische IDs (p01, m001, s01 …), damit nichts
//                      auf Zeilen der Live-DB zurückführt
//   * access_code, is_admin, Zeitstempel der Tipps -> werden nicht exportiert
//   * Admin-/Spielleitungs-Account -> nicht exportiert
// Öffentliche Turnierdaten (Teams, Anstoßzeiten, Ergebnisse, Quoten) bleiben.

import { mkdirSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey || serviceKey.includes("YOUR_")) {
  console.error("Bitte NEXT_PUBLIC_SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY in .env.local setzen.");
  process.exit(1);
}

const db = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Fiktive Pseudonyme – bewusst Fantasie-Namen ohne Nachnamen.
const PSEUDONYMS = [
  "Kalle Konter", "Paula Pressing", "Toni Tiki-Taka", "Lena Libero",
  "Ole Abseits", "Mia Manndeckung", "Ben Bananenflanke", "Jule Joker",
  "Finn Fallrückzieher", "Nora Nachspielzeit", "Emil Elfmeter", "Ida Innenpfosten",
  "Paul Pass", "Greta Grätsche", "Jonte Jubel", "Hanna Hackentrick",
  "Linus Lattenkreuz", "Rosa Rudelbildung", "Matti Mauer", "Wanda Weitschuss",
];

/** Alle Zeilen einer Tabelle seitenweise laden (PostgREST-Limit 1000). */
async function fetchAll(table, columns, order = "id") {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from(table)
      .select(columns)
      .order(order, { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

const num = (v) => (v == null ? null : Number(v));
const pad = (n, w) => String(n).padStart(w, "0");

async function main() {
  const [players, matches, odds, bets, specials, picks] = await Promise.all([
    fetchAll("players", "id, name, is_admin"),
    fetchAll("matches", "*", "kickoff"),
    fetchAll("odds", "match_id, bet_type, outcome, value, handicap_line, frozen"),
    fetchAll("bets", "player_id, match_id, bet_type, pick, handicap_line, points_awarded"),
    fetchAll("special_bets", "*"),
    fetchAll("special_bet_picks", "player_id, special_bet_id, pick, odds_snapshot, points_awarded"),
  ]);

  // --- Spieler: pseudonymisieren -------------------------------------------
  const regular = players.filter((p) => !p.is_admin).sort((a, b) => a.id.localeCompare(b.id));
  if (regular.length > PSEUDONYMS.length) throw new Error("Zu wenige Pseudonyme.");
  const playerId = new Map();
  const outPlayers = regular.map((p, i) => {
    const id = `p${pad(i + 1, 2)}`;
    playerId.set(p.id, id);
    return { id, name: PSEUDONYMS[i] };
  });

  // --- Spiele: synthetische IDs in Anstoß-Reihenfolge ----------------------
  matches.sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.id.localeCompare(b.id));
  const matchId = new Map();
  const outMatches = matches.map((m, i) => {
    const id = `m${pad(i + 1, 3)}`;
    matchId.set(m.id, id);
    return {
      id,
      home_team: m.home_team,
      away_team: m.away_team,
      home_team_code: m.home_team_code ?? null,
      away_team_code: m.away_team_code ?? null,
      kickoff: new Date(m.kickoff).toISOString(),
      stage: m.stage,
      group_label: m.group_label ?? null,
      multiplier: Number(m.multiplier),
      status: m.status,
      result: m.result,
      home_score: m.home_score,
      away_score: m.away_score,
      venue: m.venue ?? null,
      venue_tz: m.venue_tz ?? null,
    };
  });

  // --- Quoten: je (Spiel, Wettart, Ausgang, Linie) die gefrorene bevorzugt ---
  const oddsKey = (o) => `${o.match_id}|${o.bet_type}|${o.outcome}|${o.handicap_line ?? ""}`;
  const bestOdds = new Map();
  for (const o of odds) {
    const k = oddsKey(o);
    const prev = bestOdds.get(k);
    if (!prev || (o.frozen && !prev.frozen)) bestOdds.set(k, o);
  }
  const outOdds = [...bestOdds.values()]
    .filter((o) => matchId.has(o.match_id))
    .map((o) => ({
      match_id: matchId.get(o.match_id),
      bet_type: o.bet_type,
      outcome: o.outcome,
      value: Number(o.value),
      handicap_line: num(o.handicap_line),
      frozen: o.frozen,
    }))
    .sort((a, b) => a.match_id.localeCompare(b.match_id));

  // --- Tipps -----------------------------------------------------------------
  const outBets = bets
    .filter((b) => playerId.has(b.player_id) && matchId.has(b.match_id))
    .map((b) => ({
      player_id: playerId.get(b.player_id),
      match_id: matchId.get(b.match_id),
      bet_type: b.bet_type,
      pick: b.pick,
      handicap_line: num(b.handicap_line),
      points_awarded: num(b.points_awarded),
    }))
    .sort((a, b) => a.match_id.localeCompare(b.match_id) || a.player_id.localeCompare(b.player_id));

  // --- Sonderwetten ---------------------------------------------------------
  specials.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const specialId = new Map();
  const outSpecials = specials.map((s, i) => {
    const id = `s${pad(i + 1, 2)}`;
    specialId.set(s.id, id);
    return {
      id,
      type: s.type,
      title: s.title,
      options: s.options,
      odds: s.odds,
      lock_at: new Date(s.lock_at).toISOString(),
      frozen: s.frozen,
      resolved_outcome: s.resolved_outcome,
    };
  });
  const outPicks = picks
    .filter((p) => playerId.has(p.player_id) && specialId.has(p.special_bet_id))
    .map((p) => ({
      player_id: playerId.get(p.player_id),
      special_bet_id: specialId.get(p.special_bet_id),
      pick: p.pick,
      odds_snapshot: p.odds_snapshot,
      points_awarded: num(p.points_awarded),
    }))
    .sort((a, b) => a.special_bet_id.localeCompare(b.special_bet_id) || a.player_id.localeCompare(b.player_id));

  // --- Referenzwerte der SQL-Funktionen (für den Engine-Abgleichstest) -------
  const reference = {};
  for (const stage of ["all", "group", "ko"]) {
    const { data, error } = await db.rpc("get_leaderboard", { stage_filter: stage });
    if (error) throw new Error(`get_leaderboard: ${error.message}`);
    reference[`leaderboard_${stage}`] = data
      .filter((r) => playerId.has(r.player_id))
      .map((r) => ({
        player_id: playerId.get(r.player_id),
        total_points: Number(r.total_points),
        standard_points: Number(r.standard_points),
        handicap_points: Number(r.handicap_points),
        special_points: Number(r.special_points),
        correct_tips: Number(r.correct_tips),
        total_tips: Number(r.total_tips),
        highest_hit_odd: Number(r.highest_hit_odd),
      }));
  }
  {
    const { data, error } = await db.rpc("get_money_balance");
    if (error) throw new Error(`get_money_balance: ${error.message}`);
    reference.money_balance = data
      .filter((r) => playerId.has(r.player_id))
      .map((r) => ({
        player_id: playerId.get(r.player_id),
        game_staked: Number(r.game_staked),
        game_return: Number(r.game_return),
        special_staked: Number(r.special_staked),
        special_return: Number(r.special_return),
      }));
  }

  const snapshot = {
    version: 1,
    note: "Pseudonymisierter Export der WM-2026-Tipprunde für den Demo-Modus. Spielernamen sind fiktiv.",
    players: outPlayers,
    matches: outMatches,
    odds: outOdds,
    bets: outBets,
    specials: outSpecials,
    specialPicks: outPicks,
    reference,
  };

  mkdirSync("data", { recursive: true });
  writeFileSync("data/demo-snapshot.json", JSON.stringify(snapshot));
  console.log(
    `✓ data/demo-snapshot.json: ${outPlayers.length} Spieler, ${outMatches.length} Spiele, ` +
      `${outOdds.length} Quoten, ${outBets.length} Tipps, ${outSpecials.length} Sonderwetten, ${outPicks.length} Sonder-Tipps`,
  );
}

main().catch((e) => {
  console.error("Fehler:", e.message ?? e);
  process.exit(1);
});
