// Einstiegspunkt der Datenschicht: liefert pro Request genau EIN Repository
// passend zum Build-Modus (React `cache()` = Request-Scope).

import { cache } from "react";
import { cookies } from "next/headers";
import { IS_DEMO } from "@/lib/mode";
import { getNow } from "@/lib/time/server";
import {
  DEMO_BETS_COOKIE,
  DEMO_SPECIALS_COOKIE,
  decodeVisitorBets,
  decodeVisitorSpecials,
} from "@/lib/demo/visitor";
import type { TippRepository } from "./repo";

/**
 * Neues Repository für den aktuellen Request. In Server Actions verwenden
 * (dort gilt kein Render-Cache; nach einem Cookie-Update muss frisch gelesen werden).
 */
export async function createRepo(): Promise<TippRepository> {
  const now = (await getNow()).getTime();
  if (!IS_DEMO) {
    const { SupabaseRepository } = await import("./supabase-repo");
    return new SupabaseRepository(now);
  }
  const { DemoRepository } = await import("./demo-repo");
  const store = await cookies();
  return new DemoRepository(
    now,
    decodeVisitorBets(store.get(DEMO_BETS_COOKIE)?.value),
    decodeVisitorSpecials(store.get(DEMO_SPECIALS_COOKIE)?.value),
  );
}

/** Request-weit gecachtes Repository für Pages/Server Components. */
export const getRepo = cache(createRepo);

export type * from "./repo";
