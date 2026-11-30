// Legt die Teilnehmer der WM-Tipprunde an (Produktion). Idempotent:
// erstellt je Spieler einen Supabase-Auth-User + players-Zeile. Nutzt den
// service_role key -> NUR hier ausführen, NIEMALS im Frontend.
//
// Aufruf:  node scripts/seed-players.mjs
// Liest NEXT_PUBLIC_SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY aus .env.local.
//
// Login-Modell (siehe lib/auth-codes.ts): der Spieler tippt NUR seinen
// "username" (= access_code). E-Mail/Passwort werden daraus deterministisch
// abgeleitet. "full_name" ist der Anzeigename (players.name, Leaderboard).

import { existsSync, readFileSync } from "node:fs";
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

// --- Separater Admin-/Spielleitungs-Account -------------------------------
// Eigener Account NUR für die Verwaltung (Ergebnisse/Sonderwetten auflösen).
// username/code frei wählbar; ist NICHT in der Spielerliste enthalten.
const ADMIN = { username: "spielleitung", full_name: "Spielleitung", is_admin: true };

// --- Reguläre Spieler ------------------------------------------------------
// Die echte Teilnehmerliste liegt NICHT im Repo (Datenschutz), sondern lokal in
// scripts/players.local.json (gitignored). Format: siehe players.example.json.
const PLAYERS_FILE = new URL("./players.local.json", import.meta.url);
if (!existsSync(PLAYERS_FILE)) {
  console.error(
    "scripts/players.local.json fehlt. Vorlage: scripts/players.example.json kopieren und anpassen.",
  );
  process.exit(1);
}
/** @type {{ username: string; full_name: string }[]} */
const PLAYERS = JSON.parse(readFileSync(PLAYERS_FILE, "utf8"));

async function findUserByEmail(email) {
  // Bei vielen Nutzern ggf. paginieren – hier reichen 1000.
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email === email) ?? null;
}

async function upsertPlayer({ username, full_name, is_admin = false }) {
  const email = codeToEmail(username);
  const password = codeToPassword(username);

  let userId;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createErr) {
    // User existiert schon -> finden und Passwort auf die Ableitung setzen.
    const existing = await findUserByEmail(email);
    if (!existing) throw createErr;
    userId = existing.id;
    await admin.auth.admin.updateUserById(userId, { password });
  } else {
    userId = created.user.id;
  }

  const { error: upsertErr } = await admin.from("players").upsert(
    { id: userId, name: full_name, access_code: username, is_admin },
    { onConflict: "id" },
  );
  if (upsertErr) throw upsertErr;

  console.log(
    `✓ ${full_name} (Login: ${username})${is_admin ? "  [ADMIN]" : ""}`,
  );
}

async function main() {
  console.log("== Admin/Spielleitung ==");
  await upsertPlayer(ADMIN);

  console.log("\n== Spieler ==");
  for (const p of PLAYERS) {
    await upsertPlayer({ ...p, is_admin: false });
  }

  console.log(`\nFertig: 1 Admin + ${PLAYERS.length} Spieler angelegt/aktualisiert.`);
  console.log("Login = username (Klein-/Großschreibung egal), kein Passwort nötig.");
}

main().catch((e) => {
  console.error("Fehler:", e);
  process.exit(1);
});
