// Gemeinsamer Zugriffsschutz für Edge Functions, die externe API-Kontingente
// verbrauchen oder per service_role schreiben.
//
// Hintergrund: Der anon key ist öffentlich (steckt im Frontend-Bundle). Eine
// Function mit verify_jwt=true ist daher für JEDEN aufrufbar, der die Seite
// kennt. Deshalb zusätzlich ein Shared Secret (CRON_SECRET), das nur pg_cron
// (über den Vault) und die Spielleitung kennen.

/** Liefert eine 401-Response, wenn der Bearer-Token nicht CRON_SECRET ist, sonst null. */
export function rejectUnlessCron(req: Request): Response | null {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("Authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return null;
}
