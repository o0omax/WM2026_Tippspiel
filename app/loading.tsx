// Sofortiges Lade-Feedback bei Navigation zwischen den Tabs. Next.js zeigt dies
// augenblicklich beim Klick an, während die Server-Seite noch lädt.
export default function Loading() {
  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <div className="mb-6 space-y-2">
        <div className="h-7 w-2/3 animate-pulse rounded bg-white/10" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-white/5" />
      </div>
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-16 animate-pulse rounded-xl border border-white/10 bg-[#13294B]"
          />
        ))}
      </div>
      <p className="mt-6 text-center text-xs text-slate-500">Lädt …</p>
    </main>
  );
}
