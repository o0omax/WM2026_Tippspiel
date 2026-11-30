// Die Revolutionäre Einheits-Tabelle (rein kosmetisch, rein clientseitig).
//
// Sozialisiert die Gesamtpunkte der aktuell geladenen Tabelle und verteilt sie
// gleichmäßig auf alle Spieler. Es wird NICHTS in die DB geschrieben – die
// echten (kapitalistischen) Punkte bleiben unberührt, `get_leaderboard` bleibt
// die einzige Wahrheit.

import type { LeaderboardRow } from "@/lib/types";

export interface ComradeRow {
  player_id: string;
  name: string;
  /** Einheits-Punktestand – für jeden Genossen identisch. */
  sharedPoints: number;
  /** Ursprünglicher Punktestand aus der kapitalistischen Tabelle. */
  originalPoints: number;
  /** sharedPoints - originalPoints: negativ = enteignet, positiv = befreit. */
  delta: number;
  /** Platz in der kapitalistischen Tabelle (1-basiert). */
  originalRank: number;
  /** Bissiger Kommentar zur tatsächlichen bisherigen Performance. */
  comment: string;
}

/** Einheits-Punktestand: Summe aller Punkte ÷ Anzahl Spieler, 1 Nachkommastelle. */
export function socializedShare(rows: LeaderboardRow[]): number {
  if (rows.length === 0) return 0;
  const total = rows.reduce((sum, r) => sum + r.total_points, 0);
  return Math.round((total / rows.length) * 10) / 10;
}

// Enteignungs-Urteile nach Rolle in der kapitalistischen Tabelle – bewusst
// NICHT personenbezogen, sondern aus Rang + Delta abgeleitet (Datenschutz: es
// werden keine Spieler-IDs oder Namen im Code hinterlegt).
//
// Zahlen NICHT hart eintragen: die Platzhalter werden live aus den echten
// Punkten gefüllt, damit die Sprüche nach dem nächsten Spiel nicht lügen.
//   {orig}  ursprüngliche Punkte   {share} Einheits-Punktestand
//   {loss}  Betrag der Enteignung  {gain}  Betrag des Zugewinns   (beide ohne Vorzeichen)
const VERDICT_LEADER =
  "Klassischer Großgrundbesitzer. Hat sich mit perfiden Handicap-Wetten an die Spitze gesaugt. Die Geschichte hat dich eingeholt – −{loss} Punkte fließen zurück ans Volk.";
const VERDICT_RUNNER_UP =
  "Zweitbester Blutsauger. Akkumulierte schamlos Mehrwert aus den Tränen der Arbeiterklasse. Deine {orig} Punkte werden hiermit verstaatlicht.";
const VERDICT_UPPER =
  "Der feine Herr Oligarch. Dachte wohl, er könnte sich auf seinem Punkte-Polster ausruhen. Ab an den Webstuhl, Genosse! Luxussteuer: −{loss} Punkte.";
const VERDICT_MIDDLE_LOSS =
  "Der Steuerflüchtling. Dachte, er kommt knapp unter dem Radar der Enteignung durch. Falsch gedacht – auch −{loss} Punkte sind ein Beitrag für die Staatskasse.";
const VERDICT_MIDDLE_GAIN =
  "Das administrative Zahnrad. So nah am Mittelwert, dass er fast als statistischer Fehler durchging. Ein winziger Nachschlag von +{gain} – nicht zu wild feiern.";
const VERDICT_LOWER =
  "Das gebeutelte Proletariat. Schuftete im Tipp-Bergwerk für einen Hungerlohn. Hier ist dein Solidaritäts-Zuschlag von +{gain} Punkten!";
const VERDICT_LAST =
  "Die absolute Null, die durch die Decke geht. Die reine soziale Gerechtigkeit katapultiert dich auf {share} Punkte. Willkommen im Schlaraffenland, Genosse!";

/** Urteil aus Platz (1-basiert), Feldgröße und Delta ableiten. */
function verdictFor(rank: number, total: number, delta: number): string {
  if (rank === 1 && delta < 0) return VERDICT_LEADER;
  if (rank === total && total > 1 && delta > 0) return VERDICT_LAST;
  if (rank === 2 && delta < 0) return VERDICT_RUNNER_UP;
  const third = total / 3;
  if (delta < 0) return rank <= third ? VERDICT_UPPER : VERDICT_MIDDLE_LOSS;
  return rank > 2 * third ? VERDICT_LOWER : VERDICT_MIDDLE_GAIN;
}

function fill(
  tpl: string,
  vals: { orig: number; delta: number; share: number },
): string {
  const fmt = (n: number) => n.toFixed(1).replace(".", ",");
  const abs = fmt(Math.abs(vals.delta));
  return tpl
    .replaceAll("{orig}", fmt(vals.orig))
    .replaceAll("{share}", fmt(vals.share))
    .replaceAll("{loss}", abs)
    .replaceAll("{gain}", abs);
}

/**
 * Kapitalistische Tabelle ⇒ Einheits-Tabelle. Reihenfolge = ursprünglicher Rang,
 * denn punktemäßig sind jetzt alle gleich; die Historie bleibt als Mahnmal.
 */
export function redistribute(rows: LeaderboardRow[]): ComradeRow[] {
  const share = socializedShare(rows);
  const ranked = [...rows].sort((a, b) => b.total_points - a.total_points);

  return ranked.map((r, i) => {
    const delta = Math.round((share - r.total_points) * 10) / 10;
    const tpl = verdictFor(i + 1, ranked.length, delta);

    return {
      player_id: r.player_id,
      name: r.name,
      sharedPoints: share,
      originalPoints: r.total_points,
      delta,
      originalRank: i + 1,
      comment: fill(tpl, { orig: r.total_points, delta, share }),
    };
  });
}
