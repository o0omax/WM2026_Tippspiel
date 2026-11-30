// Startet Next.js im Demo-Modus (plattformunabhängig, ohne cross-env).
//   node scripts/demo.mjs dev|build|start [weitere next-Argumente]
// Der Demo-Modus braucht KEINE Supabase-Variablen.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const [cmd = "dev", ...rest] = process.argv.slice(2);

const child = spawn(process.execPath, [nextBin, cmd, ...rest], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_DEMO_MODE: "1" },
});
child.on("exit", (code) => process.exit(code ?? 0));
