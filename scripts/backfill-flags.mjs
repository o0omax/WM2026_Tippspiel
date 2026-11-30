// Einmaliger Backfill: setzt home_team_code/away_team_code (ISO2) für bereits
// importierte Spiele. Künftige Importe befüllen die Codes selbst (import-worldcup).
// Aufruf: node scripts/backfill-flags.mjs

import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

const RAW = "https://raw.githubusercontent.com/rezarahiminia/worldcup2026/main";

async function main() {
  const teams = await fetch(`${RAW}/football.teams.json`).then((r) => r.json());
  const codeByName = new Map();
  for (const t of teams) {
    if (t.iso2) codeByName.set(t.name_en, String(t.iso2).toLowerCase());
  }

  const { data: matches, error } = await admin
    .from("matches")
    .select("id, home_team, away_team")
    .not("source_ref", "is", null);
  if (error) throw error;

  let updated = 0;
  for (const m of matches ?? []) {
    const home_team_code = codeByName.get(m.home_team) ?? null;
    const away_team_code = codeByName.get(m.away_team) ?? null;
    const { error: e } = await admin
      .from("matches")
      .update({ home_team_code, away_team_code })
      .eq("id", m.id);
    if (e) throw e;
    updated++;
  }
  console.log(`✓ ${updated} Spiele mit Flaggen-Codes aktualisiert.`);
}

main().catch((err) => {
  console.error("Backfill fehlgeschlagen:", err);
  process.exit(1);
});
