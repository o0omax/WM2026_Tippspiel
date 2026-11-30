"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { IS_DEMO } from "@/lib/mode";
import { fetchLeaderboardAction } from "@/app/actions";
import type {
  LeaderboardPeriod,
  LeaderboardRow,
  LeaderboardSort,
  TrendDir,
  TrendRow,
} from "@/lib/types";
import { fmtOdds, fmtPoints, outcomeShort } from "@/lib/format";
import { PlayerTipsModal } from "./player-tips-modal";
import { TrendBadges } from "./trend-badges";
import { redistribute } from "./revolution";
import { RevolutionBoard } from "./revolution-board";

type Props = {
  initial: LeaderboardRow[];
  initialTrends?: TrendRow[];
  currentUserId: string;
};

// Mindestzahl gewerteter Tipps, damit eine normalisierte Wertung (Ø / Quote)
// gilt – verhindert, dass ein einzelner Glückstreffer Platz 1 belegt.
const MIN_TIPS = 3;

// -- Zeitraum-Tabs -----------------------------------------------------------
const PERIODS: { key: LeaderboardPeriod; label: string }[] = [
  { key: "all", label: "Gesamt" },
  { key: "group", label: "Gruppenphase" },
  { key: "ko", label: "KO-Phase" },
];

// -- Sortier-/Wertungsmodi ---------------------------------------------------
// `desc` erklärt direkt in der UI, was die Wertung misst.
const SORTS: {
  key: LeaderboardSort;
  label: string;
  hint: string;
  desc: string;
}[] = [
  {
    key: "total",
    label: "Gesamtpunkte",
    hint: "Absolute Punkte",
    desc: "Alle erspielten Punkte zusammengezählt – die offizielle Tabelle.",
  },
  {
    key: "hcp_avg",
    label: "Handicap 👑",
    hint: `Ø pro HC-Tipp · min. ${MIN_TIPS}`,
    desc: `Wer holt im Schnitt die meisten Punkte pro Handicap-Tipp? Handicap-Punkte ÷ abgegebene HC-Tipps. Mindestens ${MIN_TIPS} gewertete HC-Tipps – sonst zählt ein einzelner Glückstreffer nicht.`,
  },
  {
    key: "std_avg",
    label: "Klassisch 🎓",
    hint: `Ø pro Std-Tipp · min. ${MIN_TIPS}`,
    desc: `Schnitt pro klassischem Tipp (1/X/2 & Co.): Standard-Punkte ÷ abgegebene Std-Tipps. Mindestens ${MIN_TIPS} gewertete Tipps.`,
  },
  {
    key: "hit_rate",
    label: "Scharfschütze 🎯",
    hint: `Trefferquote % · min. ${MIN_TIPS}`,
    desc: `Trefferquote: Anteil der Spiel-Tipps, die Punkte gebracht haben (richtige ÷ gewertete Tipps). Mindestens ${MIN_TIPS} gewertete Tipps.`,
  },
  {
    key: "risk",
    label: "Risiko 🎲",
    hint: "Höchste getroffene Quote",
    desc: "Die höchste Quote, die jemand tatsächlich getroffen hat – der mutigste Volltreffer. Das zugehörige Spiel + der Tipp stehen jeweils dabei.",
  },
  {
    key: "most_correct",
    label: "Treffersammler ✅",
    hint: "Meiste richtige Tipps",
    desc: "Wer hat absolut die meisten richtigen Tipps gelandet? Anzahl der Tipps mit Punkten (Spiele + Sonderwetten).",
  },
];

// Spezial-Kategorien, deren Führender ein Emoji-Badge bekommt.
const BADGES: { key: LeaderboardSort; emoji: string; title: string }[] = [
  { key: "hcp_avg", emoji: "👑", title: "Handicap-Spezialist" },
  { key: "std_avg", emoji: "🎓", title: "Klassisch-Experte" },
  { key: "hit_rate", emoji: "🎯", title: "Scharfschütze" },
  { key: "risk", emoji: "🎲", title: "Risiko-Meister" },
  { key: "most_correct", emoji: "✅", title: "Treffersammler" },
];

// Rang-Badge-Farben für Top 3 (Gold / Silber / Bronze).
const RANK_STYLE: Record<number, string> = {
  1: "bg-amber-400 text-amber-950",
  2: "bg-slate-300 text-slate-800",
  3: "bg-orange-700 text-orange-100",
};

// --- Normalisierungs-Formeln (pure) ----------------------------------------
const hcpAvg = (r: LeaderboardRow) =>
  r.handicap_count > 0 ? r.handicap_points / r.handicap_count : 0;
const stdAvg = (r: LeaderboardRow) =>
  r.standard_count > 0 ? r.standard_points / r.standard_count : 0;
const hitRate = (r: LeaderboardRow) =>
  r.total_tips > 0 ? (r.correct_games / r.total_tips) * 100 : 0;

// Kennzahl je Sortiermodus (für Sortierung + Anzeige).
function metric(r: LeaderboardRow, mode: LeaderboardSort): number {
  switch (mode) {
    case "hcp_avg":
      return hcpAvg(r);
    case "std_avg":
      return stdAvg(r);
    case "hit_rate":
      return hitRate(r);
    case "risk":
      return r.highest_hit_odd;
    case "most_correct":
      return r.correct_tips;
    default:
      return r.total_points;
  }
}

// Erfüllt der Spieler die Mindestvoraussetzung für diese Wertung?
function eligible(r: LeaderboardRow, mode: LeaderboardSort): boolean {
  switch (mode) {
    case "hcp_avg":
      return r.handicap_count >= MIN_TIPS;
    case "std_avg":
      return r.standard_count >= MIN_TIPS;
    case "hit_rate":
      return r.total_tips >= MIN_TIPS;
    case "risk":
      return r.highest_hit_odd > 0;
    default:
      return true;
  }
}

// Anzeigewert der aktiven Kennzahl (mit Einheit) bzw. "—" wenn nicht qualifiziert.
function formatMetric(r: LeaderboardRow, mode: LeaderboardSort): string {
  if (!eligible(r, mode)) return "—";
  switch (mode) {
    case "hcp_avg":
      return `${fmtPoints(hcpAvg(r))} ⌀`;
    case "std_avg":
      return `${fmtPoints(stdAvg(r))} ⌀`;
    case "hit_rate":
      return `${Math.round(hitRate(r))}%`;
    case "risk":
      return fmtOdds(r.highest_hit_odd);
    case "most_correct":
      return `${r.correct_tips}`;
    default:
      return fmtPoints(r.total_points);
  }
}

// Beschreibung des besten Risiko-Treffers ("Brasilien – Serbien · Tipp 2").
function bestHitLabel(r: LeaderboardRow): string | null {
  if (!r.highest_hit_home || !r.highest_hit_away || !r.highest_hit_pick) {
    return null;
  }
  const pick = r.highest_hit_bet_type
    ? outcomeShort(r.highest_hit_pick, r.highest_hit_bet_type)
    : r.highest_hit_pick;
  return `${r.highest_hit_home} – ${r.highest_hit_away} · Tipp ${pick}`;
}

// Clientseitige Sortierung: qualifizierte Spieler nach Kennzahl, danach die
// nicht qualifizierten ans Ende (untereinander nach Gesamtpunkten).
function sortRows(rows: LeaderboardRow[], mode: LeaderboardSort): LeaderboardRow[] {
  return [...rows].sort((a, b) => {
    const ea = eligible(a, mode);
    const eb = eligible(b, mode);
    if (ea !== eb) return ea ? -1 : 1;
    if (!ea) return b.total_points - a.total_points;

    const d = metric(b, mode) - metric(a, mode);
    if (d !== 0) return d;
    // Tiebreaker: Gesamtpunkte → richtige Tipps → Name
    if (b.total_points !== a.total_points) return b.total_points - a.total_points;
    if (b.correct_tips !== a.correct_tips) return b.correct_tips - a.correct_tips;
    return a.name.localeCompare(b.name);
  });
}

// Führenden jeder Spezial-Kategorie ermitteln → player_id ⇒ Emojis.
function computeLeaders(rows: LeaderboardRow[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const b of BADGES) {
    const top = sortRows(rows, b.key).find((r) => eligible(r, b.key));
    if (top && metric(top, b.key) > 0) {
      (out[top.player_id] ??= []).push(b.emoji);
    }
  }
  return out;
}

// TrendRow[] in eine schnelle Lookup-Map nach player_id verwandeln.
function toTrendMap(rows: TrendRow[]): Record<string, TrendDir[]> {
  const map: Record<string, TrendDir[]> = {};
  for (const r of rows) map[r.player_id] = r.trend ?? [];
  return map;
}

// numerische Felder robust casten (PostgREST liefert numeric/bigint als string).
const num = (v: number | string | null | undefined): number =>
  typeof v === "number" ? v : Number(v ?? 0);

function normalize(rows: LeaderboardRow[]): LeaderboardRow[] {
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
    highest_hit_line: r.highest_hit_line == null ? null : num(r.highest_hit_line),
    total_points: num(r.total_points),
  }));
}

export function LeaderboardLive({
  initial,
  initialTrends = [],
  currentUserId,
}: Props) {
  const [rows, setRows] = useState<LeaderboardRow[]>(() => normalize(initial));
  const [trends, setTrends] = useState<Record<string, TrendDir[]>>(
    toTrendMap(initialTrends),
  );
  const [period, setPeriod] = useState<LeaderboardPeriod>("all");
  const [sort, setSort] = useState<LeaderboardSort>("total");
  // Rein kosmetischer Ansichtsmodus – schreibt nichts, ändert keine Punkte.
  const [isRevolutionActive, setIsRevolutionActive] = useState(false);
  const [live, setLive] = useState(false);
  const [flash, setFlash] = useState(false);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(
    null,
  );
  // Aktuellen Zeitraum in einer Ref spiegeln, damit der Realtime-Callback
  // (stabil über useCallback) immer den frischen Wert verwendet.
  const periodRef = useRef(period);
  periodRef.current = period;

  // Monotone Request-ID: bei jedem refetch hochgezählt. So darf immer nur die
  // ZULETZT gestartete Abfrage den State schreiben – schützt zusätzlich zum
  // Phasen-Check vor OUT-OF-ORDER-Antworten (mehrere schnelle Realtime-Events
  // während Live-Spielen), bei denen sonst eine ältere Antwort eine neuere
  // überschreibt und eine veraltete Zahl "kleben" bleibt.
  const reqIdRef = useRef(0);

  const refetch = useCallback(async (p: LeaderboardPeriod) => {
    const myReq = ++reqIdRef.current;
    const data = await fetchLeaderboardAction(p);
    // Veraltete Antwort verwerfen: entweder wurde inzwischen ein anderer
    // Zeitraum gewählt (falsche Phase) ODER es wurde eine neuere Abfrage
    // gestartet (out-of-order Antwort). Nur die aktuellste darf schreiben.
    if (myReq !== reqIdRef.current || p !== periodRef.current) return;
    if (data) {
      setRows(normalize(data.rows));
      setTrends(toTrendMap(data.trend));
      setFlash(true);
      setTimeout(() => setFlash(false), 700);
    } else {
      // Lieber leere (neutrale) Badges zeigen als Trends der falschen Phase –
      // sonst überleben beim Tab-Wechsel die alten Daten und führen in die Irre.
      setTrends({});
    }
  }, []);

  // Realtime (nur Produktion): bei Änderungen den gewählten Zeitraum neu laden.
  useEffect(() => {
    if (IS_DEMO) return;
    const supabase = createClient();
    const channel = supabase
      .channel("leaderboard")
      .on("postgres_changes", { event: "*", schema: "public", table: "bets" }, () =>
        refetch(periodRef.current),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "special_bet_picks" },
        () => refetch(periodRef.current),
      )
      .subscribe((status) => setLive(status === "SUBSCRIBED"));
    return () => {
      supabase.removeChannel(channel);
    };
  }, [refetch]);

  // Zeitraum-Wechsel → neu laden. Ersten Lauf (Mount, 'all') überspringen,
  // da die Initialdaten bereits vom Server kommen.
  const didMount = useRef(false);
  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }
    refetch(period);
  }, [period, refetch]);

  // Abgeleitete Ansicht: clientseitig sortieren + Kategorie-Führende ermitteln.
  const displayRows = useMemo(() => sortRows(rows, sort), [rows, sort]);
  const leaders = useMemo(() => computeLeaders(rows), [rows]);
  // Einheits-Tabelle aus denselben Live-Daten – folgt Realtime + Zeitraum-Tab.
  const comrades = useMemo(() => redistribute(rows), [rows]);

  const myIndex = displayRows.findIndex((r) => r.player_id === currentUserId);
  const me = myIndex >= 0 ? displayRows[myIndex] : null;
  const isSpecialSort = sort !== "total";

  return (
    <div>
      {/* Socialism-Toggle: schaltet zwischen kapitalistischer und Einheits-Tabelle */}
      <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 p-2">
        <span className="min-w-0 truncate text-xs font-semibold">
          {isRevolutionActive ? (
            <span className="text-red-300">☭ Revolutionäre Einheits-Tabelle</span>
          ) : (
            <span className="text-slate-200">🎩 Kapitalistische Tabelle</span>
          )}
        </span>
        <button
          type="button"
          onClick={() => setIsRevolutionActive((v) => !v)}
          aria-pressed={isRevolutionActive}
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold transition active:scale-95 ${
            isRevolutionActive
              ? "bg-slate-200 text-slate-900"
              : "bg-red-600 text-red-50"
          }`}
        >
          {isRevolutionActive ? "Konterrevolution" : "Punkte sozialisieren"}
        </button>
      </div>

      {/* Zeitraum-Tabs (Segmented Control) */}
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPeriod(p.key)}
            aria-pressed={period === p.key}
            className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
              period === p.key
                ? "bg-orange-500 text-white"
                : "text-slate-300 active:bg-white/10"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {isRevolutionActive ? (
        <RevolutionBoard comrades={comrades} currentUserId={currentUserId} />
      ) : (
        <>
      {/* Sortier-/Wertungs-Pills (horizontal scrollbar) */}
      <div className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {SORTS.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSort(s.key)}
            aria-pressed={sort === s.key}
            title={s.hint}
            className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition ${
              sort === s.key
                ? "border-orange-500 bg-orange-500/20 text-orange-300"
                : "border-white/10 text-slate-300 active:bg-white/10"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Erklärung des aktiven Modus */}
      <p className="mb-3 rounded-lg bg-white/5 px-3 py-2 text-[11px] leading-snug text-slate-300">
        <span className="font-semibold text-slate-100">
          {SORTS.find((s) => s.key === sort)?.label}:
        </span>{" "}
        {SORTS.find((s) => s.key === sort)?.desc}
      </p>

      <div className="mb-3 flex items-center gap-2 text-xs text-slate-400">
        <span
          className={`inline-block h-2 w-2 rounded-full ${
            live || IS_DEMO ? "bg-emerald-500" : "bg-slate-500"
          } ${flash ? "ring-4 ring-emerald-500/30" : ""}`}
          aria-hidden
        />
        {IS_DEMO ? "Demo-Stand" : live ? "Live" : "Verbinde…"}
      </div>

      <ul className="flex flex-col gap-2">
        {displayRows.map((r, i) => {
          const rank = i + 1;
          const isMe = r.player_id === currentUserId;
          const playerBadges = leaders[r.player_id] ?? [];
          const bestHit =
            sort === "risk" && eligible(r, "risk") ? bestHitLabel(r) : null;
          return (
            <li
              key={r.player_id}
              className={`rounded-xl border ${
                isMe
                  ? "border-orange-500/60 bg-orange-500/10"
                  : "border-white/10 bg-[#13294B]"
              }`}
            >
              <button
                type="button"
                onClick={() => setSelected({ id: r.player_id, name: r.name })}
                className="w-full rounded-xl p-3 text-left transition active:scale-[0.99]"
                aria-label={`Tipps von ${r.name} ansehen`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      RANK_STYLE[rank] ?? "bg-white/10 text-slate-300"
                    }`}
                  >
                    {rank}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {r.name}
                    {playerBadges.length > 0 && (
                      <span className="ml-1" aria-hidden>
                        {playerBadges.join(" ")}
                      </span>
                    )}
                    {isMe && (
                      <span className="ml-1 text-[10px] text-orange-400">(du)</span>
                    )}
                  </span>
                  <span className="flex flex-col items-end leading-tight">
                    <span className="text-lg font-extrabold tabular-nums">
                      {formatMetric(r, sort)}
                    </span>
                    {isSpecialSort && (
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {fmtPoints(r.total_points)} ges.
                      </span>
                    )}
                  </span>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    className="h-4 w-4 shrink-0 text-slate-500"
                    aria-hidden
                  >
                    <path d="M9 6l6 6-6 6" strokeWidth="2" />
                  </svg>
                </div>
                {/* Risiko-Modus: bestes getroffenes Spiel + Tipp */}
                {bestHit && (
                  <div className="mt-1 pl-10 text-[11px] text-orange-300">
                    🎲 Beste Quote {fmtOdds(r.highest_hit_odd)} · {bestHit}
                  </div>
                )}
                {/* Punkte-Aufschlüsselung + Trendverlauf */}
                <div className="mt-2 flex items-end justify-between gap-3 pl-10">
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">
                    <span>
                      Std {fmtPoints(r.standard_points)}
                      <span className="text-slate-600"> /{r.standard_count}</span>
                    </span>
                    <span>
                      HC {fmtPoints(r.handicap_points)}
                      <span className="text-slate-600"> /{r.handicap_count}</span>
                    </span>
                    {period === "all" && (
                      <span>Sonder {fmtPoints(r.special_points)}</span>
                    )}
                    <span className="text-slate-500">✓ {r.correct_tips}</span>
                  </div>
                  <TrendBadges trend={trends[r.player_id] ?? []} />
                </div>
              </button>
            </li>
          );
        })}
        {displayRows.length === 0 && (
          <li className="rounded-xl border border-white/10 bg-[#13294B] p-6 text-center text-slate-400">
            Noch keine Spieler/Punkte.
          </li>
        )}
      </ul>

      {/* Eigene Position kompakt */}
      {me && (
        <div className="mt-4 rounded-xl border border-orange-500/40 bg-[#13294B] p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-300">
              Deine Position:{" "}
              <strong className="text-orange-400">{myIndex + 1}.</strong>
            </span>
            <span className="font-bold tabular-nums">
              {isSpecialSort
                ? formatMetric(me, sort)
                : `${fmtPoints(me.total_points)} Pkt`}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Std {fmtPoints(me.standard_points)} · HC{" "}
            {fmtPoints(me.handicap_points)}
            {period === "all" && <> · Sonder {fmtPoints(me.special_points)}</>} · ✓{" "}
            {me.correct_tips} richtige
          </div>
        </div>
      )}

      <p className="mt-3 text-[11px] text-slate-500">
        Std = Standard (1/X/2) · HC = Handicap · Sonder = Sonderwetten · ✓ =
        richtige Tipps · /n = abgegebene Tipps. 👑 Handicap-Spezialist · 🎓
        Klassisch-Experte · 🎯 Scharfschütze · 🎲 Risiko-Meister · ✅ Treffersammler.
        Tippe auf einen Spieler, um seine vergangenen Tipps zu sehen.
      </p>
        </>
      )}

      {selected && (
        <PlayerTipsModal player={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
