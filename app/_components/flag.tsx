"use client";

// Flaggen-Bild via flagcdn.com (Gratis-CDN), per ISO2-Code (z. B. "de").
// Bricht ein Code mal nicht, wird das Bild still ausgeblendet.
// flagcdn nutzt für die UK-Teams Unter-Codes (gb-eng usw.).
const FLAG_ALIAS: Record<string, string> = {
  eng: "gb-eng",
  sct: "gb-sct",
  wls: "gb-wls",
  nir: "gb-nir",
};

export function Flag({ code }: { code: string | null }) {
  if (!code) return null;
  const lower = code.toLowerCase();
  const c = FLAG_ALIAS[lower] ?? lower;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://flagcdn.com/h20/${c}.png`}
      srcSet={`https://flagcdn.com/h40/${c}.png 2x`}
      alt=""
      width={20}
      height={14}
      loading="lazy"
      onError={(e) => {
        e.currentTarget.style.display = "none";
      }}
      className="inline-block h-[14px] w-auto rounded-[2px] align-[-1px]"
    />
  );
}
