import type { BetType, MatchStage, Outcome } from "./types";
import { APP_TZ } from "./time/constants";

export const STAGE_LABEL: Record<MatchStage, string> = {
  group: "Gruppenphase",
  round_of_32: "Sechzehntelfinale",
  round_of_16: "Achtelfinale",
  quarter_final: "Viertelfinale",
  semi_final: "Halbfinale",
  third_place: "Spiel um Platz 3",
  final: "Finale",
};

// Name einer Wettart (für Auswahl + Tipp-Anzeige).
export const BET_TYPE_LABEL: Record<BetType, string> = {
  "1x2": "Standard",
  handicap: "Handicap",
  euro_handicap: "Handicap (Euro)",
  double_chance: "Doppelte Chance",
  over_under: "Über/Unter",
  btts: "Beide treffen",
};

// Kurzform einer Wettart (kompakte Tipp-Liste).
export const BET_TYPE_SHORT: Record<BetType, string> = {
  "1x2": "Std",
  handicap: "HC",
  euro_handicap: "HC-E",
  double_chance: "DC",
  over_under: "Ü/U",
  btts: "BTS",
};

export function fmtLineNum(line: number | null): string {
  return (line ?? 2.5).toString().replace(".", ",");
}

// Kurzes Button-Label (großer, fetter Text auf dem Quoten-Button).
export function outcomeShort(outcome: Outcome, betType: BetType): string {
  if (betType === "over_under") return outcome === "over" ? "Über" : "Unter";
  if (betType === "btts") return outcome === "yes" ? "Ja" : "Nein";
  return outcome; // 1 | X | 2 | 1X | X2
}

// Beschreibung eines Ausgangs – kontextabhängig (Teamnamen + Wettart).
export function outcomeLabel(
  outcome: Outcome,
  betType: BetType,
  home: string,
  away: string,
  handicapLine: number | null,
): string {
  const line = handicapLine ?? 0;
  switch (betType) {
    case "1x2":
      if (outcome === "1") return home;
      if (outcome === "X") return "Unentschieden";
      return away;
    case "euro_handicap":
      if (outcome === "1") return `${home} (${fmtLine(line)})`;
      if (outcome === "X") return `Remis (${fmtLine(line)})`;
      return `${away} (${fmtLine(-line)})`;
    case "handicap":
      if (outcome === "1") return `${home} (${fmtLine(line)})`;
      return `${away} (${fmtLine(-line)})`;
    case "double_chance":
      return outcome === "1X" ? `${home} oder Remis` : `${away} oder Remis`;
    case "over_under":
      return outcome === "over"
        ? `Über ${fmtLineNum(handicapLine)} Tore`
        : `Unter ${fmtLineNum(handicapLine)} Tore`;
    case "btts":
      return outcome === "yes" ? "Beide treffen" : "Nicht beide";
    default:
      return outcome;
  }
}

export function fmtLine(line: number): string {
  return line > 0 ? `+${line}` : `${line}`;
}

// Handicap-Linie aus HEIM-Sicht: +n = Heim startet mit +n, -n = Auswärts +n.
// Lange Form für die Linien-Auswahl ("Heim +1", "Ausw. +2").
export function handicapLineLabel(line: number): string {
  const n = Math.abs(line);
  return line >= 0 ? `Heim +${n}` : `Ausw. +${n}`;
}

// Kurzform für die Tipp-Liste ("H+1", "A+2").
export function handicapLineShort(line: number | null): string {
  if (line == null) return "";
  const n = Math.abs(line);
  return line >= 0 ? `H+${n}` : `A+${n}`;
}

// Kurze Klartext-Erklärung einer Handicap-Linie für die Erklär-Box unter den
// Chips. Spread liefert Halbtore (.5) → es gibt nie ein Remis/Einsatz zurück.
// "lead" ist die Mannschaft mit dem Vorsprung, "other" der Gegenpart – mit den
// echten Teamnamen, damit man nicht in "Heim/Auswärts" umdenken muss.
export function handicapLineExplain(
  line: number,
  home: string,
  away: string,
): string {
  const n = Math.abs(line);
  const lead = line >= 0 ? home : away;
  const other = line >= 0 ? away : home;
  if (n === 0.5) {
    return `Tipp auf ${lead} gewinnt, wenn ${lead} gewinnt oder Remis; Tipp auf ${other} nur bei ${other}-Sieg.`;
  }
  const need = n + 0.5; // Tordifferenz, die der Gegen-Tipp mindestens braucht
  return `Tipp auf ${other} gewinnt nur bei ${other}-Sieg mit ${need}+ Toren, sonst gewinnt Tipp auf ${lead}.`;
}

export function fmtOdds(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

// Punkte: numerische Werte kommen aus PostgREST evtl. als string -> robust casten.
export function fmtPoints(value: number | string | null): string {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return n.toFixed(2).replace(".", ",");
}

export function fmtMultiplier(m: number): string {
  return `×${m.toString().replace(".", ",")}`;
}

// Geldbetrag in Euro (deutsches Format, 2 Nachkommastellen).
export function fmtEuro(value: number): string {
  return value.toLocaleString("de-DE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Geldbetrag mit explizitem Vorzeichen (+/−) – für Gewinn/Verlust-Anzeige.
export function fmtEuroSigned(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${fmtEuro(Math.abs(value))}`;
}

// Anstoß in der festen App-Zeitzone (APP_TZ). Bewusst NICHT die Browser-
// Zeitzone: SSR läuft in UTC, der Browser lokal – unterschiedliche Texte würden
// beim Hydrieren kollidieren.
export function fmtKickoff(iso: string): string {
  return new Date(iso).toLocaleString("de-DE", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TZ,
  });
}

/** Kurzes Datum (03.07.26) in der App-Zeitzone. */
export function fmtShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    timeZone: APP_TZ,
  });
}

/** Kalendertag (YYYY-MM-DD) in der App-Zeitzone – Schlüssel für Tages-Gruppen. */
export function dayKey(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: APP_TZ });
}

/** Tages-Label ("Mo., 15.06.") in der App-Zeitzone. */
export function fmtDayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("de-DE", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    timeZone: APP_TZ,
  });
}

// Anstoß in der Zeitzone des Stadions (Ortszeit) – ergänzt die lokale Zeit
// (fmtKickoff liefert die App-Zeitzone, siehe APP_TZ).
export function fmtKickoffInTz(iso: string, tz: string): string {
  return new Date(iso).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  });
}
