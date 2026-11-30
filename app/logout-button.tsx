"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LogoutButton() {
  const router = useRouter();

  async function onLogout() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <button
      onClick={onLogout}
      className="w-full rounded-lg border border-white/10 bg-[#13294B] px-4 py-3 text-sm font-medium text-slate-200 transition hover:border-white/20 active:scale-[0.99]"
    >
      Abmelden
    </button>
  );
}
