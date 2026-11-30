import { createBrowserClient } from "@supabase/ssr";

// Browser-Client: nutzt ausschließlich den anon key. DB-Zugriff ist durch RLS
// abgesichert. Niemals den service_role key hier verwenden.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
