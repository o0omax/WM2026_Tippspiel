import type { MetadataRoute } from "next";

// Web-App-Manifest – von Next.js automatisch unter /manifest.webmanifest serviert.
// Macht die App über Chrome ("App installieren") bzw. iOS ("Zum Home-Bildschirm")
// als eigenständige App installierbar (Homescreen-Icon + Vollbild-Start).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "WM 2026 Tipprunde",
    short_name: "WM Tipp",
    description: "Private Tipprunde zur Fußball-WM 2026",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    lang: "de",
    background_color: "#0B1E36",
    theme_color: "#0B1E36",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
