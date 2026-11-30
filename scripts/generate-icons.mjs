// Einmaliger Generator für die PWA-App-Icons (Platzhalter).
// Rendert ein simples Fußball-Motiv im App-Farbschema als SVG und schreibt
// daraus per `sharp` die benötigten PNGs nach `public/`.
//
// Ausführen:  node scripts/generate-icons.mjs
// Später durch echtes Logo ersetzbar: einfach die PNGs in public/ überschreiben.

import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = join(__dirname, "..", "public");

const BG = "#0B1E36"; // App-Hintergrund
const BALL = "#F8FAFC"; // helles Weiß
const SEAM = "#0B1E36"; // Nähte/Pentagon in BG-Farbe
const RING = "#FFD23F"; // goldener Akzentring

// Liefert das SVG (viewBox 512x512). `scale` steuert die Ballgröße relativ zur
// Fläche – für "maskable" kleiner, damit das Motiv in der Safe-Zone bleibt.
function buildSvg(scale) {
  const C = 256; // Mittelpunkt
  const r = 200 * scale; // Ballradius
  const rp = r * 0.42; // Pentagon-Umkreis

  // Reguläres Pentagon (Spitze oben)
  const pent = Array.from({ length: 5 }, (_, k) => {
    const a = (-90 + k * 72) * (Math.PI / 180);
    return `${(C + rp * Math.cos(a)).toFixed(1)},${(C + rp * Math.sin(a)).toFixed(1)}`;
  }).join(" ");

  // Nähte: von jeder Pentagon-Ecke nach außen zum Ballrand
  const seams = Array.from({ length: 5 }, (_, k) => {
    const a = (-90 + k * 72) * (Math.PI / 180);
    const x1 = C + rp * Math.cos(a);
    const y1 = C + rp * Math.sin(a);
    const x2 = C + r * 0.97 * Math.cos(a);
    const y2 = C + r * 0.97 * Math.sin(a);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${SEAM}" stroke-width="${(r * 0.05).toFixed(1)}" stroke-linecap="round"/>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${BG}"/>
  <circle cx="${C}" cy="${C}" r="${(r + r * 0.06).toFixed(1)}" fill="${RING}"/>
  <circle cx="${C}" cy="${C}" r="${r.toFixed(1)}" fill="${BALL}"/>
  <polygon points="${pent}" fill="${SEAM}"/>
  ${seams}
</svg>`;
}

async function png(svg, size) {
  return sharp(Buffer.from(svg)).resize(size, size).png().toBuffer();
}

async function main() {
  await mkdir(publicDir, { recursive: true });

  const normal = buildSvg(1); // randvoll
  const masked = buildSvg(0.66); // Safe-Zone für Android maskable

  const targets = [
    ["icon-192.png", await png(normal, 192)],
    ["icon-512.png", await png(normal, 512)],
    ["icon-maskable-512.png", await png(masked, 512)],
    ["apple-touch-icon.png", await png(normal, 180)],
  ];

  for (const [name, buf] of targets) {
    await writeFile(join(publicDir, name), buf);
    console.log("geschrieben:", name);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
