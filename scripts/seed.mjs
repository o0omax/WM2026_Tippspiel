// Seed-Skript (NUR lokal). Idempotent: legt Auth-User + players, Spiele, Quoten
// und ein paar Demo-Tipps an (für den Anonymitäts-Test). Nutzt den service_role
// key -> NIEMALS im Frontend, nur hier.
//
// Aufruf:  npm run seed
// Liest NEXT_PUBLIC_SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY aus .env.local.

import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || url.includes("YOUR_PROJECT_REF") || !serviceKey || serviceKey.includes("YOUR_")) {
  console.error(
    "Fehlende Werte. Bitte NEXT_PUBLIC_SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY in .env.local setzen.",
  );
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// --- Ableitung muss zu lib/auth-codes.ts passen! --------------------------
const DOMAIN = "wm-tipprunde.local";
const codeToEmail = (code) => `${code.trim().toLowerCase()}@${DOMAIN}`;
const codeToPassword = (code) => `wmtipp_${code.trim().toLowerCase()}`;

// --- Test-Spieler ---------------------------------------------------------
const players = [
  { name: "Admin", code: "admin01", is_admin: true },
  { name: "Spieler Eins", code: "spieler1", is_admin: false },
  { name: "Spieler Zwei", code: "spieler2", is_admin: false },
];

async function findUserByEmail(email) {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email === email) ?? null;
}

async function upsertPlayer(p) {
  const email = codeToEmail(p.code);
  const password = codeToPassword(p.code);

  let userId;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createErr) {
    const existing = await findUserByEmail(email);
    if (!existing) throw createErr;
    userId = existing.id;
    await admin.auth.admin.updateUserById(userId, { password });
  } else {
    userId = created.user.id;
  }

  const { error: upsertErr } = await admin.from("players").upsert(
    { id: userId, name: p.name, access_code: p.code, is_admin: p.is_admin },
    { onConflict: "id" },
  );
  if (upsertErr) throw upsertErr;

  console.log(`✓ Spieler '${p.name}' (Code: ${p.code})${p.is_admin ? " [Admin]" : ""}`);
  return userId;
}

// idempotent: nach (home_team, away_team) suchen, sonst anlegen.
async function upsertMatch(m) {
  const { data: existing } = await admin
    .from("matches")
    .select("id")
    .eq("home_team", m.home_team)
    .eq("away_team", m.away_team)
    .maybeSingle();

  if (existing) {
    await admin
      .from("matches")
      .update({
        kickoff: m.kickoff,
        stage: m.stage,
        status: "scheduled",
        group_label: m.group_label ?? null,
        multiplier: m.multiplier ?? 10,
        home_team_code: m.home_team_code ?? null,
        away_team_code: m.away_team_code ?? null,
      })
      .eq("id", existing.id);
    return existing.id;
  }

  const { data: ins, error } = await admin
    .from("matches")
    .insert({
      home_team: m.home_team,
      away_team: m.away_team,
      kickoff: m.kickoff,
      stage: m.stage,
      group_label: m.group_label ?? null,
      multiplier: m.multiplier ?? 10,
      home_team_code: m.home_team_code ?? null,
      away_team_code: m.away_team_code ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return ins.id;
}

async function setOdds(matchId, rows) {
  await admin.from("odds").delete().eq("match_id", matchId);
  if (rows.length === 0) return;
  const { error } = await admin
    .from("odds")
    .insert(rows.map((r) => ({ match_id: matchId, frozen: true, ...r })));
  if (error) throw error;
}

async function setBet(playerId, matchId, betType, pick) {
  const { error } = await admin.from("bets").upsert(
    { player_id: playerId, match_id: matchId, bet_type: betType, pick },
    { onConflict: "player_id,match_id" },
  );
  if (error) throw error;
}

// Tipp inkl. vergebener Punkte (Phase-3-Demo; echte Berechnung kommt in Phase 4).
async function scoreBet(playerId, matchId, betType, pick, points) {
  const { error } = await admin.from("bets").upsert(
    {
      player_id: playerId,
      match_id: matchId,
      bet_type: betType,
      pick,
      points_awarded: points,
      locked: true,
    },
    { onConflict: "player_id,match_id" },
  );
  if (error) throw error;
}

async function finishMatch(matchId, result, home, away) {
  const { error } = await admin
    .from("matches")
    .update({ status: "finished", result, home_score: home, away_score: away })
    .eq("id", matchId);
  if (error) throw error;
}

// Idempotent über den Typ (für die Demo gibt es je Typ höchstens eine Sonderwette).
async function upsertSpecialBet(sb) {
  const { data: ex } = await admin
    .from("special_bets")
    .select("id")
    .eq("type", sb.type)
    .eq("title", sb.title)
    .limit(1)
    .maybeSingle();

  const payload = {
    type: sb.type,
    title: sb.title,
    options: sb.options,
    odds: sb.odds,
    lock_at: sb.lock_at,
    frozen: true,
    resolved_outcome: sb.resolved_outcome ?? null,
  };

  if (ex) {
    await admin.from("special_bets").update(payload).eq("id", ex.id);
    return ex.id;
  }
  const { data: ins, error } = await admin
    .from("special_bets")
    .insert(payload)
    .select("id")
    .single();
  if (error) throw error;
  return ins.id;
}

async function scoreSpecialPick(playerId, specialBetId, pick, points) {
  const { error } = await admin.from("special_bet_picks").upsert(
    { player_id: playerId, special_bet_id: specialBetId, pick, points_awarded: points },
    { onConflict: "player_id,special_bet_id" },
  );
  if (error) throw error;
}

const ODDS_1X2 = [
  { bet_type: "1x2", outcome: "1", value: 2.1 },
  { bet_type: "1x2", outcome: "X", value: 3.3 },
  { bet_type: "1x2", outcome: "2", value: 3.4 },
];

// Eine Handicap-Linie pro Spiel (SPEC §2.2). handicap_line = Heim-Handicap:
//  negativ -> Heim muss mit X Toren gewinnen (Favorit -1.5)
//  positiv -> Heim bekommt Vorsprung (+1 = startet praktisch mit 1:0)
const hcp = (line, homeVal, awayVal) => [
  { bet_type: "handicap", outcome: "1", value: homeVal, handicap_line: line },
  { bet_type: "handicap", outcome: "2", value: awayVal, handicap_line: line },
];

async function main() {
  const ids = {};
  for (const p of players) {
    ids[p.code] = await upsertPlayer(p);
  }

  const now = Date.now();
  const inDays = (d) => new Date(now + d * 86_400_000).toISOString();
  const hoursAgo = (h) => new Date(now - h * 3_600_000).toISOString();

  // 1) Tippbar, klassisches Favoriten-Handicap (Heim -1.5).
  const ger = await upsertMatch({
    home_team: "Deutschland",
    away_team: "Frankreich",
    kickoff: inDays(1),
    stage: "group",
    group_label: "0",
    home_team_code: "de",
    away_team_code: "fr",
  });
  await setOdds(ger, [...ODDS_1X2, ...hcp(-1.5, 2.5, 1.5)]);

  // 2) Tippbar, OHNE Handicap (testet "nur Standardwette wählbar").
  const esp = await upsertMatch({
    home_team: "Spanien",
    away_team: "Portugal",
    kickoff: inDays(2),
    stage: "group",
    group_label: "0",
    home_team_code: "es",
    away_team_code: "pt",
  });
  await setOdds(esp, [...ODDS_1X2]);

  // 3) Tippbar, Vorsprung-Handicap (Heim +1 -> startet praktisch mit 1:0).
  const ned = await upsertMatch({
    home_team: "Niederlande",
    away_team: "Belgien",
    kickoff: inDays(3),
    stage: "group",
    group_label: "0",
    home_team_code: "nl",
    away_team_code: "be",
  });
  await setOdds(ned, [...ODDS_1X2, ...hcp(1, 1.4, 2.9)]);

  // 4) Bereits angepfiffen (gesperrt) – für den Anonymitäts-Test.
  const bra = await upsertMatch({
    home_team: "Brasilien",
    away_team: "Argentinien",
    kickoff: hoursAgo(2),
    stage: "group",
    group_label: "0",
    home_team_code: "br",
    away_team_code: "ar",
  });
  await setOdds(bra, [...ODDS_1X2, ...hcp(-1.5, 2.5, 1.5)]);

  console.log("✓ 4 Spiele + Quoten gesetzt.");

  // --- Demo-Tipps für die Anonymität --------------------------------------
  // Angepfiffenes Spiel: beide Spieler haben getippt -> ab Anpfiff für alle sichtbar.
  await setBet(ids.spieler1, bra, "1x2", "1");
  await setBet(ids.spieler2, bra, "handicap", "2");
  // Zukünftiges Spiel: nur Spieler 2 hat getippt -> für Spieler 1 VERBORGEN.
  await setBet(ids.spieler2, ger, "1x2", "2");

  console.log("✓ Demo-Tipps gesetzt (für Anonymitäts-Test).");

  // --- Punkte-Demo fürs Leaderboard (Phase 3) -----------------------------
  // Echte Punkte werden erst in Phase 4 berechnet – hier feste Demo-Werte.
  // Abgeschlossenes Spiel mit Punkten für mehrere Spieler.
  const ita = await upsertMatch({
    home_team: "Italien",
    away_team: "England",
    kickoff: hoursAgo(26),
    stage: "group",
    group_label: "0",
    home_team_code: "it",
    away_team_code: "eng",
  });
  await setOdds(ita, [...ODDS_1X2, ...hcp(-0.5, 1.9, 1.9)]);
  await finishMatch(ita, "2", 0, 1);
  await finishMatch(bra, "1", 2, 0);

  // Spiel-Punkte (Demo): Spieler 1 vorne, Admin Mitte, Spieler 2 leer.
  await scoreBet(ids.spieler1, bra, "1x2", "1", 2.1); // richtig
  await scoreBet(ids.spieler2, bra, "handicap", "2", 0); // falsch
  await scoreBet(ids.spieler1, ita, "1x2", "2", 3.4); // richtig
  await scoreBet(ids.spieler2, ita, "1x2", "1", 0); // falsch
  await scoreBet(ids.admin01, ita, "handicap", "1", 2.5); // richtig

  // Sonderwette inkl. Auswertung.
  const winner = await upsertSpecialBet({
    type: "winner",
    title: "Turniersieger",
    options: [
      { key: "BRA", label: "Brasilien" },
      { key: "GER", label: "Deutschland" },
      { key: "FRA", label: "Frankreich" },
    ],
    odds: { BRA: 5.0, GER: 6.5, FRA: 7.0 },
    lock_at: hoursAgo(48), // Abgabe längst geschlossen
    resolved_outcome: "BRA",
  });
  await scoreSpecialPick(ids.spieler1, winner, "BRA", 5.0); // richtig
  await scoreSpecialPick(ids.admin01, winner, "BRA", 5.0); // richtig
  await scoreSpecialPick(ids.spieler2, winner, "GER", 0); // falsch

  // Offene Sonderwetten (lock_at in der Zukunft) -> im UI auswählbar.
  await upsertSpecialBet({
    type: "top_scorer",
    title: "Top-Torschütze",
    options: [
      { key: "MBAPPE", label: "K. Mbappé" },
      { key: "HAALAND", label: "E. Haaland" },
      { key: "KANE", label: "H. Kane" },
      { key: "VINI", label: "Vini Jr." },
      { key: "BELLINGHAM", label: "J. Bellingham" },
      { key: "LAUTARO", label: "L. Martínez" },
      { key: "MUSIALA", label: "J. Musiala" },
      { key: "ALVAREZ", label: "J. Álvarez" },
      { key: "GRIEZMANN", label: "A. Griezmann" },
      { key: "SAKA", label: "B. Saka" },
    ],
    odds: {
      MBAPPE: 4.5, HAALAND: 5.0, KANE: 7.0, VINI: 8.0, BELLINGHAM: 11,
      LAUTARO: 12, MUSIALA: 13, ALVAREZ: 13, GRIEZMANN: 17, SAKA: 19,
    },
    lock_at: inDays(5),
  });
  await upsertSpecialBet({
    type: "top_assists",
    title: "Top-Vorlagengeber",
    options: [
      { key: "DEBRUYNE", label: "K. De Bruyne" },
      { key: "MUSIALA", label: "J. Musiala" },
      { key: "BELLINGHAM", label: "J. Bellingham" },
      { key: "PEDRI", label: "Pedri" },
      { key: "WIRTZ", label: "F. Wirtz" },
      { key: "ODEGAARD", label: "M. Ødegaard" },
      { key: "GRIEZMANN", label: "A. Griezmann" },
      { key: "SAKA", label: "B. Saka" },
    ],
    odds: {
      DEBRUYNE: 5.0, MUSIALA: 7.0, BELLINGHAM: 6.0, PEDRI: 9,
      WIRTZ: 10, ODEGAARD: 12, GRIEZMANN: 9, SAKA: 13,
    },
    lock_at: inDays(5),
  });
  // Halbfinalisten – Mehrfachauswahl (bis zu 4 Teams).
  await upsertSpecialBet({
    type: "semifinalists",
    title: "Halbfinalisten (bis zu 4)",
    options: [
      { key: "BRA", label: "Brasilien" },
      { key: "FRA", label: "Frankreich" },
      { key: "ESP", label: "Spanien" },
      { key: "ENG", label: "England" },
      { key: "ARG", label: "Argentinien" },
      { key: "GER", label: "Deutschland" },
      { key: "POR", label: "Portugal" },
      { key: "NED", label: "Niederlande" },
    ],
    odds: {
      BRA: 2.5, FRA: 2.8, ESP: 3.0, ENG: 3.2,
      ARG: 3.0, GER: 3.5, POR: 4.0, NED: 4.5,
    },
    lock_at: inDays(5),
  });

  // "Wie weit kommt Team X?" – Optionen = Turnier-Phasen, Admin löst auf.
  const PROGRESS_OPTIONS = [
    { key: "group", label: "Vorrunden-Aus" },
    { key: "r32", label: "Sechzehntelfinale" },
    { key: "r16", label: "Achtelfinale" },
    { key: "qf", label: "Viertelfinale" },
    { key: "sf", label: "Halbfinale" },
    { key: "final", label: "Finale" },
    { key: "winner", label: "Weltmeister" },
  ];
  const PROGRESS_ODDS = { group: 1.4, r32: 2.5, r16: 4.5, qf: 9, sf: 18, final: 35, winner: 70 };
  for (const team of ["Österreich", "Deutschland"]) {
    await upsertSpecialBet({
      type: "team_progress",
      title: `Wie weit kommt ${team}?`,
      options: PROGRESS_OPTIONS,
      odds: PROGRESS_ODDS,
      lock_at: inDays(5),
    });
  }

  console.log("✓ Punkte-Demo + Sonderwetten gesetzt (Leaderboard + offene Wetten).");
  console.log("\nFertig. Login z. B. mit Code 'spieler1' oder 'spieler2'.");
}

main().catch((err) => {
  console.error("Seed fehlgeschlagen:", err);
  process.exit(1);
});
