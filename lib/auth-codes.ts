// Login per persönlichem Zugangscode (kein Passwort-Stress für den Spieler).
//
// Hintergrund: RLS braucht eine echte Identität (auth.uid()). Die gibt es nur mit
// einer echten Supabase-Auth-Session. Deshalb läuft der Code-Login unter der Haube
// über Supabase Auth: aus dem Zugangscode wird deterministisch eine synthetische
// E-Mail + ein Passwort abgeleitet. Der Spieler tippt NUR seinen Code.
//
// WICHTIG: Dieselbe Ableitung muss im Seed-Skript (scripts/seed.mjs) stehen,
// sonst passen Login und angelegter Auth-User nicht zusammen.

const PLAYER_EMAIL_DOMAIN = "wm-tipprunde.local";

export function normalizeCode(code: string): string {
  return code.trim().toLowerCase();
}

export function codeToEmail(code: string): string {
  return `${normalizeCode(code)}@${PLAYER_EMAIL_DOMAIN}`;
}

export function codeToPassword(code: string): string {
  // Präfix sorgt für Mindestlänge (Supabase verlangt >= 6 Zeichen).
  return `wmtipp_${normalizeCode(code)}`;
}
