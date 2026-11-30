// Gemeinsame Logik für odds-api.io-Import + -Freeze (Buchmacher Unibet).
// Wird von import-odds-io und freeze-odds-io genutzt, damit das Markt-Parsing
// nur an EINER Stelle gepflegt wird.

export const BASE = "https://api.odds-api.io/v3";
export const LEAGUE = "international-fifa-world-cup";
// Einziger Buchmacher für ALLE Märkte. Unibet liefert ein sauberes, vollständiges
// 3-Weg-European-Handicap; Bet365 lieferte über diese API nur fragmentierte,
// inkohärente Handicap-Linien (Overround < 1). Standard-Quoten (ML) sind bei
// beiden quasi gleich. Daher konsolidiert auf Unibet.
export const BOOKMAKER = "Unibet";

export const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Namensvarianten odds-api.io -> normalisierter Name unserer Quelle (matches).
// Schlüssel = normalisierter odds-api.io-Name, Wert = normalisierter DB-Name.
export const ALIAS: Record<string, string> = {
  usa: "unitedstates",
  bosniaherzegovina: "bosniaandherzegovina",
  drcongo: "democraticrepublicofthecongo",
  congodr: "democraticrepublicofthecongo",
  korearepublic: "southkorea",
  czechia: "czechrepublic",
  turkiye: "turkey",
  iriran: "iran",
  cotedivoire: "ivorycoast",
  caboverde: "capeverde",
};

export const teamKey = (name: string) => {
  const n = norm(name);
  return ALIAS[n] ?? n;
};

export type Market = { name: string; odds: Array<Record<string, unknown>> };
export type OddsResp = { id: number; bookmakers?: Record<string, Market[]> };
export type OddRow = {
  match_id: string;
  bet_type: string;
  outcome: string;
  value: number;
  handicap_line: number | null;
  frozen: boolean;
};

// Quote robust parsen (>0). Linien werden separat als rohe Zahl behandelt.
export function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// Markt-Antwort eines Events -> odds-Zeilen. frozen steuert Import vs. Freeze.
export function parseMarkets(
  matchId: string,
  markets: Market[],
  home: string,
  away: string,
  frozen: boolean,
): OddRow[] {
  const rows: OddRow[] = [];
  const push = (bet_type: string, outcome: string, value: number | null, line: number | null = null) => {
    if (value != null) rows.push({ match_id: matchId, bet_type, outcome, value, handicap_line: line, frozen });
  };
  const find = (name: string) => markets.find((m) => m.name === name);

  // 1x2 (ML): { home, draw, away }.
  const ml = find("ML")?.odds?.[0];
  if (ml) {
    const h = num(ml.home), d = num(ml.draw), a = num(ml.away);
    if (h && d && a) {
      push("1x2", "1", h); push("1x2", "X", d); push("1x2", "2", a);
    }
  }

  // Double Chance: label "X or Y" + Quote im Feld "under".
  const hl = home.toLowerCase(), al = away.toLowerCase();
  for (const e of find("Double Chance")?.odds ?? []) {
    const label = String(e.label ?? "").toLowerCase();
    const val = num(e.under ?? e.over ?? e.price ?? e.value);
    const hasDraw = label.includes("draw");
    if (hasDraw && label.includes(hl)) push("double_chance", "1X", val);
    else if (hasDraw && label.includes(al)) push("double_chance", "X2", val);
  }

  // Über/Unter 2,5: bevorzugt "Goals Over/Under", sonst "Totals"; Linie hdp==2.5.
  const ouMarket = find("Goals Over/Under") ?? find("Totals");
  const ou = (ouMarket?.odds ?? []).find((e) => Number(e.hdp) === 2.5);
  if (ou) {
    const over = num(ou.over), under = num(ou.under);
    if (over && under) { push("over_under", "over", over, 2.5); push("over_under", "under", under, 2.5); }
  }

  // Beide treffen: { yes, no }
  const bt = find("Both Teams To Score")?.odds?.[0];
  if (bt) {
    const yes = num(bt.yes), no = num(bt.no);
    if (yes && no) { push("btts", "yes", yes); push("btts", "no", no); }
  }

  // Spread (= asiatisches 2-Weg-Handicap). hdp ist die Linie aus HEIM-Sicht
  // (negativ = Heim gibt Tore ab / ist Favorit, positiv = Heim-Vorsprung). home und
  // away sind beim Spread stabil zugeordnet – KEIN Umsortieren/Backbone nötig wie
  // beim (kaputten) 3-Weg European Handicap. Pro Linie zwei Zeilen ('1' = Heim
  // deckt, '2' = Ausw. deckt) mit der SIGNIERTEN Linie in handicap_line, weil
  // award_points_for_match exakt damit rechnet:
  //   adj = (home_score - away_score) + handicap_line
  //
  // Nur Halblinien (.5) werden importiert: ganze Linien können pushen (Tordifferenz
  // exakt auf der Linie = Einsatz zurück) und Viertellinien (.25/.75) bedeuten
  // Halbgewinn/-verlust – beides ist im "Quote = Punkte"-Modell nicht abbildbar.
  for (const e of find("Spread")?.odds ?? []) {
    if (e.hdp == null) continue;
    const line = Number(e.hdp);
    const isHalfLine = Number.isInteger(line * 2) && !Number.isInteger(line);
    if (!isHalfLine) continue;
    const h = num(e.home), a = num(e.away);
    if (h && a) {
      push("handicap", "1", h, line);
      push("handicap", "2", a, line);
    }
  }

  return rows;
}
