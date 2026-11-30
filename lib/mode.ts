// Betriebsmodus der App – zur BUILD-Zeit festgelegt.
//
//   NEXT_PUBLIC_DEMO_MODE=1  -> Portfolio-Demo: kein Login, keine Supabase-
//                               Verbindung, Daten aus data/demo-snapshot.json,
//                               simulierte Zeit + Besucher-Tipps im Cookie.
//   sonst                    -> Produktion (Supabase Auth + RLS + Realtime).
export const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "1";
