// Gemeinsame Zeit-Konstanten (Client + Server).

/**
 * Anzeige-Zeitzone für Anstoßzeiten und Tages-Gruppierung. Fest statt
 * "Browser-Zeitzone", damit Server-Render (SSR, läuft in UTC) und Client exakt
 * denselben Text/dieselbe Gruppierung erzeugen – sonst Hydration-Mismatch.
 */
export const APP_TZ = "Europe/Berlin";

/** Cookie mit dem simulierten Zeitpunkt (ISO-String) im Demo-Modus. */
export const DEMO_NOW_COOKIE = "demo_now";

/**
 * Wie lange nach Anpfiff ein Spiel als "läuft" gilt, bevor das Ergebnis
 * feststeht (90 Min + Halbzeit + Nachspielzeit, großzügig gerundet).
 */
export const RESULT_DELAY_MS = 2 * 60 * 60 * 1000;
