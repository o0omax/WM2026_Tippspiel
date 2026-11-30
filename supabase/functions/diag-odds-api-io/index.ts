// Experiment (Branch experiment/odds-api-io) – Diagnose odds-api.io:
// Key gültig? Gibt es eine WM-2026-Liga? Liefert /events Spielplan + Scores?
// Sind ML (1X2) und Asian Handicap vorhanden? Rate-Limit-Verbrauch?
// Gibt NUR eine Zusammenfassung zurück – niemals den Key.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { rejectUnlessCron } from "../_shared/auth.ts";

const BASE = "https://api.odds-api.io/v3";

function rateLimit(res: Response) {
  return {
    limit: res.headers.get("x-ratelimit-limit"),
    remaining: res.headers.get("x-ratelimit-remaining"),
    reset: res.headers.get("x-ratelimit-reset"),
  };
}

Deno.serve(async (req) => {
  const denied = rejectUnlessCron(req);
  if (denied) return denied;
  const key = Deno.env.get("ODDS_API_IO_KEY");
  const out: Record<string, unknown> = { checkedAt: new Date().toISOString() };

  if (!key) {
    return Response.json({ ...out, error: "ODDS_API_IO_KEY fehlt" });
  }

  // --- Fokus-Modus: ?eventId=<id>&bookmakers=Bet365  -------------------------
  // Gibt die ROHE Struktur von ML + European Handicap für GENAU dieses Event
  // zurück (zum Debuggen des Handicap-Parsings). Vergleich verschiedener
  // Buchmacher via &bookmakers=Unibet.
  const focusUrl = new URL(req.url);
  const focusEventId = focusUrl.searchParams.get("eventId");
  if (focusEventId) {
    const bm = focusUrl.searchParams.get("bookmakers") ?? "Bet365";
    const oRes = await fetch(
      `${BASE}/odds/multi?apiKey=${key}&eventIds=${focusEventId}&bookmakers=${encodeURIComponent(bm)}`,
    );
    if (!oRes.ok) {
      return Response.json({
        eventId: focusEventId,
        bookmakers: bm,
        httpStatus: oRes.status,
        body: (await oRes.text()).slice(0, 500),
      });
    }
    const arr = (await oRes.json()) as Array<{
      id: number;
      bookmakers?: Record<string, Array<Record<string, unknown>>>;
    }>;
    const ev = arr.find((o) => String(o.id) === String(focusEventId)) ?? arr[0];

    // Roh-Quote robust zu Zahl.
    const toNum = (v: unknown): number | null => {
      const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
      return Number.isFinite(n) ? n : null;
    };

    // Kurz-Auswertung des Spread-Markts gegen die ML: existiert er, welche
    // Halblinien (.5) liefert er, passt das Vorzeichen zum Favoriten (Favorit aus
    // HEIM-Sicht = negatives hdp, da er Tore abgibt), ist die Heim-Quote mit
    // steigendem hdp monoton fallend? Das ist genau das, was unser Import annimmt.
    const summarizeSpread = (
      oddsArr: Array<Record<string, unknown>> | undefined,
      ml: Record<string, unknown> | undefined,
    ) => {
      if (!oddsArr) return null;
      const rows = oddsArr
        .map((e) => ({ hdp: toNum(e.hdp), home: toNum(e.home), away: toNum(e.away) }))
        .filter((r) => r.hdp != null && r.home != null && r.away != null)
        .sort((a, b) => (a.hdp as number) - (b.hdp as number));
      const half = rows.filter(
        (r) => Number.isInteger((r.hdp as number) * 2) && !Number.isInteger(r.hdp as number),
      );
      const mlHome = toNum(ml?.home), mlAway = toNum(ml?.away);
      const mlFavorite = mlHome != null && mlAway != null
        ? (mlHome <= mlAway ? "home" : "away")
        : null;
      let monotonicHalfLines = true;
      for (let i = 1; i < half.length; i++) {
        if ((half[i].home as number) > (half[i - 1].home as number)) monotonicHalfLines = false;
      }
      // Erwartung: Favorit trägt ein negatives Heim-hdp. Heuristik: existiert
      // mind. eine Halblinie, deren Vorzeichen den Favoriten "bestraft"?
      const favoriteHasNegativeHomeLine = mlFavorite === "home"
        ? half.some((r) => (r.hdp as number) < 0)
        : mlFavorite === "away"
        ? half.some((r) => (r.hdp as number) > 0)
        : null;
      return {
        lineCount: rows.length,
        halfLineCount: half.length,
        mlFavorite,
        monotonicHalfLines,
        favoriteHasNegativeHomeLine,
        halfLines: half,
        allLines: rows,
      };
    };

    const byBm: Record<string, unknown> = {};
    for (const [bmName, markets] of Object.entries(ev?.bookmakers ?? {})) {
      const ml = (markets.find((m) => m.name === "ML")?.odds as
        | Array<Record<string, unknown>>
        | undefined)?.[0];
      const spreadOdds = markets.find((m) => m.name === "Spread")?.odds as
        | Array<Record<string, unknown>>
        | undefined;
      byBm[bmName] = {
        marketNames: markets.map((m) => String(m.name)),
        ML: markets.find((m) => m.name === "ML") ?? null,
        europeanHandicap: markets.find((m) => m.name === "European Handicap") ?? null,
        asianHandicap: markets.find((m) => m.name === "Asian Handicap") ?? null,
        spread: markets.find((m) => m.name === "Spread") ?? null,
        spreadSummary: summarizeSpread(spreadOdds, ml),
        // KO-Probe: Sieg-Art (90 Min / Verlängerung / Elfmeter) + verwandte Märkte.
        methodOfVictory: markets.find((m) => m.name === "Method of Victory") ?? null,
        goalMethod: markets.find((m) => m.name === "Goal Method") ?? null,
        drawNoBet: markets.find((m) => m.name === "Draw No Bet") ?? null,
        halfTimeFullTime: markets.find((m) => m.name === "Half Time / Full Time") ?? null,
      };
    }
    return Response.json({ eventId: focusEventId, bookmakers: bm, byBookmaker: byBm });
  }

  // Optional: ?select=Bet365  -> Buchmacher serverseitig auswählen (Free-Plan
  // verlangt eine explizite Auswahl über die API, nicht nur über die Website).
  const select = new URL(req.url).searchParams.get("select");
  if (select) {
    const selPut = await fetch(
      `${BASE}/bookmakers/selected/select?apiKey=${key}&bookmakers=${
        encodeURIComponent(select)
      }`,
      { method: "PUT" },
    );
    out.selectAttempt = {
      bookmakers: select,
      httpStatus: selPut.status,
      body: (await selPut.text()).slice(0, 300),
    };
  }

  // 1) Fußball-Ligen -> WM-Liga finden + Key validieren.
  const leaguesRes = await fetch(
    `${BASE}/leagues?apiKey=${key}&sport=football`,
  );
  out.leaguesHttpStatus = leaguesRes.status;
  out.rateLimit = rateLimit(leaguesRes);

  if (leaguesRes.status === 401 || leaguesRes.status === 403) {
    return Response.json({ ...out, keyValid: false });
  }

  const leagues = (await leaguesRes.json()) as Array<Record<string, unknown>>;
  out.keyValid = Array.isArray(leagues);
  out.footballLeagueCount = Array.isArray(leagues) ? leagues.length : 0;

  const isWc = (l: Record<string, unknown>) => {
    const name = String(l.name ?? "");
    const slug = String(l.slug ?? "");
    return (
      /world cup|wm|fifa/i.test(name) ||
      /world-cup|fifa|world_cup/i.test(slug)
    );
  };
  const wc = (Array.isArray(leagues) ? leagues : []).filter(isWc);
  out.worldCupLeagues = wc.map((l) => ({
    name: l.name,
    slug: l.slug,
    eventsCount: l.eventsCount,
  }));

  // Falls keine WM-Liga erkannt: ein paar Liga-Namen mitgeben (Debug-Hilfe).
  if (wc.length === 0 && Array.isArray(leagues)) {
    out.sampleLeagues = leagues.slice(0, 25).map((l) => l.name);
  }

  // Outright-/Futures-Probe: gibt es Ligen für Turniersieger/Top-Torschütze etc.?
  const outright = (Array.isArray(leagues) ? leagues : []).filter((l) => {
    const s = `${l.name ?? ""} ${l.slug ?? ""}`.toLowerCase();
    return /outright|winner|to win|top scorer|golden|special|futures|antepost/.test(s);
  });
  out.outrightLeagues = outright.slice(0, 40).map((l) => ({
    name: l.name,
    slug: l.slug,
    eventsCount: l.eventsCount,
  }));

  // 2) Events der WM-Liga -> Spielplan + Scores?
  const wcSlug = wc[0]?.slug ? String(wc[0].slug) : null;
  out.usedLeagueSlug = wcSlug;

  if (wcSlug) {
    const evRes = await fetch(
      `${BASE}/events?apiKey=${key}&sport=football&league=${wcSlug}`,
    );
    out.eventsHttpStatus = evRes.status;

    if (evRes.ok) {
      const events = (await evRes.json()) as Array<Record<string, unknown>>;
      out.eventCount = events.length;
      out.statusBreakdown = events.reduce((acc: Record<string, number>, ev) => {
        const s = String(ev.status ?? "unknown");
        acc[s] = (acc[s] ?? 0) + 1;
        return acc;
      }, {});
      const withScores = events.filter(
        (ev) => ev.scores && (ev.scores as Record<string, unknown>).home != null,
      ).length;
      out.eventsWithScores = withScores;

      const first = events[0];
      if (first) {
        out.sampleEvent = {
          id: first.id,
          home: first.home,
          away: first.away,
          date: first.date,
          status: first.status,
          scores: first.scores ?? null,
        };
        out.rawEventKeys = Object.keys(first); // alle Felder eines Events sehen

        // 3) Märkte für ein Event prüfen (ML + Asian Handicap?).
        // Free-Plan: max. 2 Buchmacher, und es zählen die im Account AUSGEWÄHLTEN.
        const selRes = await fetch(`${BASE}/bookmakers/selected?apiKey=${key}`);
        const selRaw = selRes.ok ? await selRes.json() : [];
        out.selectedRaw = selRaw; // Debug: echte Antwortstruktur sehen
        const selArr = Array.isArray(selRaw)
          ? selRaw
          : Array.isArray((selRaw as { bookmakers?: unknown[] })?.bookmakers)
          ? (selRaw as { bookmakers: unknown[] }).bookmakers
          : [];
        let selNames = selArr
          .map((b) => (typeof b === "string" ? b : String((b as { name?: string }).name ?? "")))
          .filter((n) => n.length > 0);
        // Fallback: gerade eben per ?select=... gesetzte Buchmacher verwenden.
        if (selNames.length === 0 && select) {
          selNames = select.split(",").map((s) => s.trim()).filter(Boolean);
        }
        out.selectedBookmakers = selNames;
        const bmNames = selNames.join(",");

        if (!bmNames) {
          out.oddsNote =
            "Keine Buchmacher ausgewählt. Auf odds-api.io 1-2 Buchmacher auswählen (z.B. Pinnacle, Bet365), dann erneut aufrufen.";
        } else {
          const oddsRes = await fetch(
            `${BASE}/odds?apiKey=${key}&eventId=${first.id}&bookmakers=${
              encodeURIComponent(bmNames)
            }`,
          );
          out.oddsHttpStatus = oddsRes.status;
          if (oddsRes.ok) {
            const odds = (await oddsRes.json()) as {
              bookmakers?: Record<string, Array<Record<string, unknown>>>;
            };
            const marketKeys = new Set<string>();
            const samples: Record<string, unknown> = {};
            for (const markets of Object.values(odds.bookmakers ?? {})) {
              for (const m of markets) {
                const name = String(m.name);
                marketKeys.add(name);
                // Roh-Struktur der für uns relevanten Märkte fürs Mapping festhalten.
                if (
                  [
                    "ML",
                    "European Handicap",
                    "Double Chance",
                    "Totals",
                    "Goals Over/Under",
                    "Both Teams To Score",
                  ].includes(name)
                ) {
                  samples[name] = m;
                }
              }
            }
            out.sampleMarkets = samples;
            const all = [...marketKeys];
            out.marketsSeen = all;
            out.hasML = marketKeys.has("ML");
            // Alle Handicap-Varianten mit echtem Namen zeigen (wir wollen das
            // EUROPÄISCHE 3-Weg-Handicap, nicht Asian Handicap).
            out.handicapMarkets = all.filter((m) => /handicap/i.test(m));
          } else {
            out.oddsBody = (await oddsRes.text()).slice(0, 500);
          }
        }
      }
    } else {
      out.eventsBody = (await evRes.text()).slice(0, 500);
    }
  }

  return Response.json(out, {
    headers: { "Content-Type": "application/json" },
  });
});
