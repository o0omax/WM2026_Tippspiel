"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = {
  href: string;
  label: string;
  icon: React.ReactNode;
};

// Schlichte Inline-Icons (kein Icon-Paket) – stroke-basiert, erben currentColor.
const items: Item[] = [
  {
    href: "/tippen",
    label: "Tippen",
    icon: (
      <path d="M4 7h16M4 12h16M4 17h10" strokeWidth="2" strokeLinecap="round" />
    ),
  },
  {
    href: "/leaderboard",
    label: "Tabelle",
    icon: (
      <path
        d="M5 20V10M12 20V4M19 20v-6"
        strokeWidth="2"
        strokeLinecap="round"
      />
    ),
  },
  {
    href: "/sonderwetten",
    label: "Sonderwetten",
    icon: (
      <path
        d="M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 16.5 7.6 18.2l.9-5.5-4-3.9 5.5-.8L12 3z"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    ),
  },
  {
    href: "/auswertung",
    label: "Auswertung",
    icon: (
      <>
        <path
          d="M8 21h8M12 17v4M6 4h12v4a6 6 0 0 1-12 0V4z"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d="M6 5H4v2a3 3 0 0 0 3 3M18 5h2v2a3 3 0 0 1-3 3"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    href: "/profil",
    label: "Profil",
    icon: (
      <>
        <circle cx="12" cy="8" r="3.5" strokeWidth="1.8" />
        <path d="M5 20c0-3.3 3.1-5 7-5s7 1.7 7 5" strokeWidth="1.8" />
      </>
    ),
  },
];

export function BottomNav() {
  const pathname = usePathname();

  // Auf der Login-Seite keine Navigation.
  if (pathname.startsWith("/login")) return null;

  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-[#0B1E36]/95 backdrop-blur">
      <div className="mx-auto flex max-w-md items-stretch justify-around">
        {items.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 py-2.5 text-[10px] font-medium transition ${
                active ? "text-orange-500" : "text-slate-400"
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                className="h-6 w-6"
                aria-hidden
              >
                {item.icon}
              </svg>
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
