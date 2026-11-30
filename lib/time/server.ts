// EINZIGE Zeitquelle für Server-Code. Niemals `Date.now()` / `new Date()` direkt
// in Pages oder Komponenten verwenden – immer getNow().
//
// Produktion: echte Uhrzeit. Demo: simulierter Zeitpunkt aus dem Cookie
// (geklemmt auf den Turnierzeitraum), Fallback auf den Standard-Zeitpunkt.
// `cache()` sorgt dafür, dass alle Aufrufe innerhalb EINES Requests denselben
// Wert sehen (Pages, Repository und Layout rechnen mit identischem "jetzt").

import { cache } from "react";
import { cookies } from "next/headers";
import { IS_DEMO } from "@/lib/mode";
import { DEMO_NOW_COOKIE } from "./constants";
import { resolveDemoNow } from "@/lib/demo/timeline";

export const getNow = cache(async (): Promise<Date> => {
  if (!IS_DEMO) return new Date();
  const store = await cookies();
  return resolveDemoNow(store.get(DEMO_NOW_COOKIE)?.value);
});
