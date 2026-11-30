"use client";

// Client-Seite der zentralen Zeitquelle. Der Server reicht seinen getNow()-Wert
// als ISO-String herein; Client-Komponenten lesen ihn per useNow(). Dadurch
// rendern Server und Client mit EXAKT demselben Zeitpunkt (kein
// Hydration-Mismatch) und der Demo-Zeitpunkt gilt überall.

import { createContext, useContext } from "react";

const NowContext = createContext<number | null>(null);

export function NowProvider({
  nowIso,
  children,
}: {
  nowIso: string;
  children: React.ReactNode;
}) {
  return (
    <NowContext.Provider value={Date.parse(nowIso)}>{children}</NowContext.Provider>
  );
}

/** Aktueller (ggf. simulierter) Zeitpunkt in ms seit Epoch. */
export function useNow(): number {
  const now = useContext(NowContext);
  if (now === null) throw new Error("useNow() außerhalb von <NowProvider>");
  return now;
}
