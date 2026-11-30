"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { IS_DEMO } from "@/lib/mode";
import { fetchAuswertungAction } from "@/app/actions";
import type {
  LeaderboardRow,
  MoneyBalanceRow,
  MoneyTimelineRow,
} from "@/lib/types";
import { fmtEuro, fmtEuroSigned, fmtOdds, fmtPoints, fmtShortDate } from "@/lib/format";
import { BalanceChart, type ChartPoint } from "./balance-chart";

type Props = {
  board: LeaderboardRow[];
  balance: MoneyBalanceRow[];
  timeline: MoneyTimelineRow[];
  currentUserId: string;
  /** Finale gespielt (zum ggf. simulierten Zeitpunkt)? */
  tournamentOver: boolean;
};

// PostgREST liefert numeric/bigint als string → robust casten.
const num = (v: number | string | null | undefined): number =>
  typeof v === "number" ? v : Number(v ?? 0);

// Startkapital, mit dem jeder ins Turnier geht.
const START = 20;

// Wählbare Einsätze pro Tipp.
const STAKES = [1, 5, 10] as const;
type Stake = (typeof STAKES)[number];

const MIN_TIPS = 3;

// --- abgeleitete Geld-Kennzahlen je Spieler (Einsatz 1 €, roh) -------------
type Purse = {
  player_id: string;
  name: string;
  staked: number; // gewertete Tipps gesamt (Spiel + Sonder)
  won: number;
  lost: number;
  gameNetUnit: number; // Netto der Spiel-Tipps bei 1 €
  specialNetUnit: number; // Netto der Sonderwetten bei 1 €
  netUnit: number; // Gesamt-Netto bei 1 €
  bestOdd: number;
};

// Alle gewerteten Tipps zählen (Spiel + Sonderwetten). Für Verlauf/Pleite
// werden die Sonderwetten als "Runde 0" vor dem Turnier behandelt (siehe
// chartPoints), da sie keinen eigenen Anstoß-Zeitpunkt haben.
function toPurse(r: MoneyBalanceRow): Purse {
  const gs = num(r.game_staked);
  const ss = num(r.special_staked);
  const gw = num(r.game_won);
  const sw = num(r.special_won);
  const gameNetUnit = num(r.game_return) - gs;
  const specialNetUnit = num(r.special_return) - ss;
  return {
    player_id: r.player_id,
    name: r.name,
    staked: gs + ss,
    won: gw + sw,
    lost: gs + ss - gw - sw,
    gameNetUnit,
    specialNetUnit,
    netUnit: gameNetUnit + specialNetUnit,
    bestOdd: num(r.best_odd),
  };
}

// Erster Zeitpunkt, an dem der Kontostand unter 0 fällt (Pleite) – oder null.
// Sonderwetten wirken wie eine Runde 0 (Startkapital + Sonder-Netto), danach
// die Spiel-Tipps chronologisch. Liefert "special", wenn schon die
// Sonderwetten das Startkapital auffressen, sonst das Anstoß-Datum.
function firstBrokeAt(
  events: MoneyTimelineRow[],
  stake: number,
  specialNetUnit: number,
): string | null {
  let bal = START + specialNetUnit * stake;
  if (bal < 0) return "special";
  for (const e of events) {
    bal += (e.won ? num(e.odd) - 1 : -1) * stake;
    if (bal < 0) return e.kickoff;
  }
  return null;
}


// --- Kategorie-Sieger aus dem Leaderboard ----------------------------------
type Winner = {
  emoji: string;
  title: string;
  desc: string;
  name: string | null;
  value: string;
};

function nz(rows: LeaderboardRow[]): LeaderboardRow[] {
  return rows.map((r) => ({
    ...r,
    standard_points: num(r.standard_points),
    standard_count: num(r.standard_count),
    handicap_points: num(r.handicap_points),
    handicap_count: num(r.handicap_count),
    special_points: num(r.special_points),
    correct_tips: num(r.correct_tips),
    correct_games: num(r.correct_games),
    total_tips: num(r.total_tips),
    highest_hit_odd: num(r.highest_hit_odd),
    total_points: num(r.total_points),
  }));
}

// Sieger = höchster Wert von `val` unter allen `eligible`-Spielern.
function topBy(
  rows: LeaderboardRow[],
  val: (r: LeaderboardRow) => number,
  eligible: (r: LeaderboardRow) => boolean,
): { name: string; value: number } | null {
  let best: { name: string; value: number } | null = null;
  for (const r of rows) {
    if (!eligible(r)) continue;
    const v = val(r);
    if (v <= 0) continue;
    if (!best || v > best.value) best = { name: r.name, value: v };
  }
  return best;
}

export function AuswertungClient({
  board,
  balance,
  timeline,
  currentUserId,
  tournamentOver,
}: Props) {
  const [rowsBoard, setRowsBoard] = useState<LeaderboardRow[]>(() => nz(board));
  const [rowsBal, setRowsBal] = useState<MoneyBalanceRow[]>(balance);
  const [rowsTl, setRowsTl] = useState<MoneyTimelineRow[]>(timeline);
  const [stake, setStake] = useState<Stake>(1);

  // Live nachladen, wenn Tipps gewertet werden (wie im Leaderboard).
  const refetch = useCallback(async () => {
    const data = await fetchAuswertungAction();
    if (!data) return;
    setRowsBoard(nz(data.board));
    setRowsBal(data.balance);
    setRowsTl(data.timeline);
  }, []);

  // Realtime nur in Produktion – die Demo ändert sich nur über den
  // Zeit-Switcher, der die Seite ohnehin neu rendert.
  useEffect(() => {
    if (IS_DEMO) return;
    const supabase = createClient();
    const channel = supabase
      .channel("auswertung")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "bets" },
        () => refetch(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "special_bet_picks" },
        () => refetch(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [refetch]);

  // Kassen je Spieler, sortiert nach Netto (bei 1 € – Reihenfolge stabil).
  const purses = useMemo(
    () => rowsBal.map(toPurse).sort((a, b) => b.netUnit - a.netUnit),
    [rowsBal],
  );

  const maxAbs = useMemo(
    () => Math.max(1, ...purses.map((p) => Math.abs(p.netUnit))),
    [purses],
  );

  const plusCount = purses.filter((p) => p.netUnit > 0.0001).length;
  const minusCount = purses.filter((p) => p.netUnit < -0.0001).length;

  // Preisgeld-Podium: Top 3 der Gesamtwertung (nur die bekommen echtes Geld).
  const podium = useMemo(
    () =>
      [...rowsBoard]
        .sort(
          (a, b) =>
            b.total_points - a.total_points ||
            b.correct_tips - a.correct_tips ||
            a.name.localeCompare(b.name, "de"),
        )
        .slice(0, 3),
    [rowsBoard],
  );

  // Kategorie-Sieger ("Sieger der Herzen" – Ruhm, kein Geld).
  const winners: Winner[] = useMemo(() => {
    const rows = rowsBoard;
    const hcp = topBy(
      rows,
      (r) => (r.handicap_count > 0 ? r.handicap_points / r.handicap_count : 0),
      (r) => r.handicap_count >= MIN_TIPS,
    );
    const std = topBy(
      rows,
      (r) => (r.standard_count > 0 ? r.standard_points / r.standard_count : 0),
      (r) => r.standard_count >= MIN_TIPS,
    );
    const hit = topBy(
      rows,
      (r) => (r.total_tips > 0 ? (r.correct_games / r.total_tips) * 100 : 0),
      (r) => r.total_tips >= MIN_TIPS,
    );
    const risk = topBy(
      rows,
      (r) => r.highest_hit_odd,
      () => true,
    );
    const coll = topBy(
      rows,
      (r) => r.correct_tips,
      () => true,
    );

    const bestPurse = purses[0];
    const richestOdd = [...purses].sort((a, b) => b.bestOdd - a.bestOdd)[0];

    return [
      {
        emoji: "💰",
        title: "Wettkönig",
        desc: "Höchster Kassen-Gewinn (1 € Einsatz)",
        name: bestPurse && bestPurse.netUnit > 0 ? bestPurse.name : null,
        value:
          bestPurse && bestPurse.netUnit > 0
            ? fmtEuroSigned(bestPurse.netUnit)
            : "—",
      },
      {
        emoji: "👑",
        title: "Handicap-Spezialist",
        desc: `Ø Punkte pro HC-Tipp · min. ${MIN_TIPS}`,
        name: hcp?.name ?? null,
        value: hcp ? `${hcp.value.toFixed(2)} ⌀` : "—",
      },
      {
        emoji: "🎓",
        title: "Klassisch-Experte",
        desc: `Ø Punkte pro Std-Tipp · min. ${MIN_TIPS}`,
        name: std?.name ?? null,
        value: std ? `${std.value.toFixed(2)} ⌀` : "—",
      },
      {
        emoji: "🎯",
        title: "Scharfschütze",
        desc: `Beste Trefferquote · min. ${MIN_TIPS}`,
        name: hit?.name ?? null,
        value: hit ? `${Math.round(hit.value)} %` : "—",
      },
      {
        emoji: "🎲",
        title: "Risiko-Meister",
        desc: "Höchste getroffene Quote",
        name: richestOdd && richestOdd.bestOdd > 0 ? richestOdd.name : risk?.name ?? null,
        value:
          richestOdd && richestOdd.bestOdd > 0
            ? fmtOdds(richestOdd.bestOdd)
            : risk
              ? fmtOdds(risk.value)
              : "—",
      },
      {
        emoji: "✅",
        title: "Treffersammler",
        desc: "Meiste richtige Tipps",
        name: coll?.name ?? null,
        value: coll ? `${coll.value}` : "—",
      },
    ];
  }, [rowsBoard, purses]);

  // --- Verlauf: Spielerauswahl (Default = ich, sonst Erster der Kasse) ------
  const players = useMemo(
    () =>
      [...purses]
        .map((p) => ({ id: p.player_id, name: p.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "de")),
    [purses],
  );

  const [selected, setSelected] = useState<string>(() => {
    const meHasData = balance.some((b) => b.player_id === currentUserId);
    return meHasData ? currentUserId : (balance[0]?.player_id ?? "");
  });

  // Spiel-Tipps je Spieler, chronologisch – Basis für Verlauf + Pleite-Moment.
  const eventsByPlayer = useMemo(() => {
    const m = new Map<string, MoneyTimelineRow[]>();
    for (const e of rowsTl) {
      const arr = m.get(e.player_id);
      if (arr) arr.push(e);
      else m.set(e.player_id, [e]);
    }
    for (const arr of m.values())
      arr.sort(
        (a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime(),
      );
    return m;
  }, [rowsTl]);

  const selectedName = players.find((p) => p.id === selected)?.name ?? "—";
  const selectedPurse = purses.find((p) => p.player_id === selected) ?? null;

  // Startpunkt der Kurve = Startkapital + Sonderwetten-Netto (Runde 0).
  const chartStart = START + (selectedPurse?.specialNetUnit ?? 0) * stake;

  const chartPoints: ChartPoint[] = useMemo(() => {
    const evts = eventsByPlayer.get(selected) ?? [];
    let bal = chartStart;
    return evts.map((e) => {
      // Delta je Tipp: Treffer → (Quote-1)×Einsatz, daneben → -Einsatz.
      bal += (e.won ? num(e.odd) - 1 : -1) * stake;
      return { kickoff: e.kickoff, won: e.won, balance: bal };
    });
  }, [eventsByPlayer, selected, stake, chartStart]);

  return (
    <div className="flex flex-col gap-8">
      {/* ============================ PREISGELD =========================== */}
      <section>
        <h2 className="text-lg font-bold">💶 Preisgeld – das echte Geld</h2>
        <p className="mb-3 mt-1 text-[11px] leading-snug text-slate-400">
          Nur die <span className="font-semibold text-slate-200">Top 3</span> der
          Gesamtwertung werden ausgezahlt.{" "}
          {tournamentOver
            ? "Endstand – das Turnier ist entschieden."
            : "Zwischenstand – das Finale steht noch aus, die Plätze können sich also noch drehen."}
        </p>

        {podium.length === 0 && (
          <p className="rounded-xl border border-white/10 bg-[#13294B] p-6 text-center text-slate-400">
            Noch keine Wertung.
          </p>
        )}

        {/* Platz 1 – hervorgehoben */}
        {podium[0] && (
          <div className="mb-2 flex items-center gap-3 rounded-2xl border border-amber-400/50 bg-gradient-to-br from-amber-400/20 to-amber-600/[0.06] p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-400 text-xl font-black text-amber-950">
              1
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                🏆 1. Platz · Preisgeld
              </div>
              <div className="truncate text-xl font-extrabold">
                {podium[0].name}
                {podium[0].player_id === currentUserId && (
                  <span className="ml-1 text-xs text-orange-400">(du)</span>
                )}
              </div>
            </div>
            <span className="shrink-0 text-sm font-bold tabular-nums text-amber-200">
              {fmtPoints(podium[0].total_points)} Pkt
            </span>
          </div>
        )}

        {/* Platz 2 & 3 */}
        {[podium[1], podium[2]].map((r, idx) => {
          if (!r) return null;
          const rank = idx + 2;
          const style =
            rank === 2
              ? "border-slate-300/40 bg-slate-300/[0.07]"
              : "border-orange-700/50 bg-orange-700/[0.08]";
          const medal =
            rank === 2
              ? "bg-slate-300 text-slate-800"
              : "bg-orange-700 text-orange-100";
          return (
            <div
              key={r.player_id}
              className={`mb-2 flex items-center gap-3 rounded-xl border p-3 ${style}`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black ${medal}`}
              >
                {rank}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {rank}. Platz · Preisgeld
                </div>
                <div className="truncate font-bold">
                  {r.name}
                  {r.player_id === currentUserId && (
                    <span className="ml-1 text-xs text-orange-400">(du)</span>
                  )}
                </div>
              </div>
              <span className="shrink-0 text-sm font-bold tabular-nums text-slate-300">
                {fmtPoints(r.total_points)} Pkt
              </span>
            </div>
          );
        })}
      </section>

      {/* ========================== GELD-BILANZ ========================== */}
      <section>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">Die Wettkasse</h2>
          <span className="text-[11px] text-slate-400">
            {plusCount} im Plus · {minusCount} im Minus
          </span>
        </div>
        <p className="mb-3 text-[11px] leading-snug text-slate-400">
          Jeder startet mit{" "}
          <span className="font-semibold text-slate-200">{fmtEuro(START)}</span>{" "}
          und setzt pro Tipp{" "}
          <span className="font-semibold text-slate-200">{fmtEuro(stake)}</span>{" "}
          – mit der{" "}
          <span className="font-semibold text-slate-200">rohen Quote</span>, ohne
          K.-o.-Multiplikatoren. Treffer zahlt Einsatz × Quote, daneben ist der
          Einsatz weg. Spiel-Tipps <span className="font-semibold">und</span>{" "}
          Sonderwetten zählen – so viel Geld hätte man jetzt noch.
        </p>

        {/* Einsatz-Umschalter */}
        <div className="mb-3 inline-flex rounded-xl bg-white/5 p-1">
          {STAKES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStake(s)}
              aria-pressed={stake === s}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                stake === s
                  ? "bg-orange-500 text-white"
                  : "text-slate-300 active:bg-white/10"
              }`}
            >
              {fmtEuro(s)}
            </button>
          ))}
        </div>

        <ul className="flex flex-col gap-2">
          {purses.map((p, i) => {
            const net = p.netUnit * stake;
            const balance = START + net;
            const staked = p.staked * stake;
            const pos = net >= 0;
            const broke = balance < 0;
            const frac = Math.abs(p.netUnit) / maxAbs; // 0..1
            const isMe = p.player_id === currentUserId;
            // Wann wäre das Startkapital erstmals aufgebraucht?
            const brokeDate = firstBrokeAt(
              eventsByPlayer.get(p.player_id) ?? [],
              stake,
              p.specialNetUnit,
            );
            return (
              <li
                key={p.player_id}
                className={`rounded-xl border p-3 ${
                  isMe
                    ? "border-orange-500/60 bg-orange-500/10"
                    : "border-white/10 bg-[#13294B]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 shrink-0 text-center text-xs font-bold text-slate-400 tabular-nums">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {p.name}
                    {isMe && (
                      <span className="ml-1 text-[10px] text-orange-400">
                        (du)
                      </span>
                    )}
                  </span>
                  <span className="flex flex-col items-end leading-tight">
                    <span
                      className={`text-lg font-extrabold tabular-nums ${
                        broke
                          ? "text-red-500"
                          : pos
                            ? "text-emerald-400"
                            : "text-red-400"
                      }`}
                    >
                      {broke && "💀 "}
                      {fmtEuro(balance)}
                    </span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        pos ? "text-emerald-400/80" : "text-red-400/80"
                      }`}
                    >
                      {fmtEuroSigned(net)}
                    </span>
                  </span>
                </div>

                {/* Diverging-Balken um die Null */}
                <div className="relative mt-2 ml-7 h-1.5 rounded-full bg-white/5">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-white/20" />
                  <span
                    className={`absolute inset-y-0 rounded-full ${
                      pos ? "bg-emerald-500" : "bg-red-500"
                    }`}
                    style={
                      pos
                        ? { left: "50%", width: `${(frac * 50).toFixed(1)}%` }
                        : {
                            right: "50%",
                            width: `${(frac * 50).toFixed(1)}%`,
                          }
                    }
                  />
                </div>

                <div className="mt-1.5 ml-7 flex flex-wrap gap-x-3 text-[11px] text-slate-400">
                  <span>Einsatz {fmtEuro(staked)}</span>
                  <span className="text-emerald-400/80">✓ {p.won}</span>
                  <span className="text-red-400/80">✗ {p.lost}</span>
                  <span>
                    Spiele {fmtEuroSigned(p.gameNetUnit * stake)} · Sonder{" "}
                    {fmtEuroSigned(p.specialNetUnit * stake)}
                  </span>
                  {brokeDate === "special" ? (
                    <span className="font-semibold text-red-400">
                      💀 pleite schon durch Sonderwetten
                    </span>
                  ) : brokeDate ? (
                    <span className="font-semibold text-red-400">
                      💀 pleite am {fmtShortDate(brokeDate)}
                    </span>
                  ) : (
                    <span className="text-emerald-400/70">nie pleite</span>
                  )}
                </div>
              </li>
            );
          })}
          {purses.length === 0 && (
            <li className="rounded-xl border border-white/10 bg-[#13294B] p-6 text-center text-slate-400">
              Noch keine gewerteten Tipps.
            </li>
          )}
        </ul>
      </section>

      {/* ============================ VERLAUF ============================ */}
      <section>
        <h2 className="mb-1 text-lg font-bold">Verlauf über die Zeit</h2>
        <p className="mb-3 text-[11px] leading-snug text-slate-400">
          Kontostand über die Zeit ({fmtEuro(stake)} pro Tipp). Start =
          Startkapital {fmtEuro(START)} plus Sonderwetten (Runde 0 vor dem
          Turnier), danach die Spiel-Tipps in Anstoß-Reihenfolge.
        </p>

        {/* Spielerauswahl */}
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {players.map((pl) => (
            <button
              key={pl.id}
              type="button"
              onClick={() => setSelected(pl.id)}
              aria-pressed={selected === pl.id}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition ${
                selected === pl.id
                  ? "border-orange-500 bg-orange-500/20 text-orange-300"
                  : "border-white/10 text-slate-300 active:bg-white/10"
              }`}
            >
              {pl.name}
              {pl.id === currentUserId ? " (du)" : ""}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#13294B] p-3">
          {selectedPurse && (
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-sm font-semibold">{selectedName}</span>
              <span className="flex items-baseline gap-2">
                <span
                  className={`text-lg font-extrabold tabular-nums ${
                    START + selectedPurse.netUnit * stake < 0
                      ? "text-red-500"
                      : selectedPurse.netUnit >= 0
                        ? "text-emerald-400"
                        : "text-red-400"
                  }`}
                >
                  {fmtEuro(START + selectedPurse.netUnit * stake)}
                </span>
                <span
                  className={`text-[11px] tabular-nums ${
                    selectedPurse.netUnit >= 0
                      ? "text-emerald-400/80"
                      : "text-red-400/80"
                  }`}
                >
                  {fmtEuroSigned(selectedPurse.netUnit * stake)}
                </span>
              </span>
            </div>
          )}
          <BalanceChart
            points={chartPoints}
            playerName={selectedName}
            start={chartStart}
            reference={START}
          />
        </div>

        <p className="mt-3 text-[11px] text-slate-500">
          Grüne Fläche = über dem Startkapital ({fmtEuro(START)}), rote =
          darunter. Punkte sind einzelne Tipps (grün Treffer, rot daneben).
          Tippe/halte auf einen Punkt für Details.
        </p>
      </section>

      {/* ======================= SIEGER DER HERZEN ======================= */}
      <section>
        <h2 className="text-lg font-bold">🏅 Sieger der Herzen</h2>
        <p className="mb-3 mt-1 text-[11px] leading-snug text-slate-400">
          Beste in den einzelnen Kategorien – Ruhm &amp; Ehre, aber{" "}
          <span className="font-semibold text-slate-200">kein Geld</span>.
        </p>
        <ul className="flex flex-col gap-2">
          {winners.map((w) => (
            <li
              key={w.title}
              className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#13294B] p-3"
            >
              <span className="text-2xl" aria-hidden>
                {w.emoji}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{w.title}</div>
                <div className="truncate text-[11px] text-slate-400">
                  {w.desc}
                </div>
              </div>
              <div className="flex flex-col items-end leading-tight">
                <span className="font-bold">
                  {w.name ?? <span className="text-slate-500">offen</span>}
                </span>
                <span className="text-[11px] tabular-nums text-slate-400">
                  {w.value}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
