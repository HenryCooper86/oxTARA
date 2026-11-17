import { build } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { cp, mkdir } from "node:fs/promises";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await build({ configFile: false, logLevel: "error", ssr: { noExternal: true }, build: {
  ssr: path.join(repo, "src/lib/team-review-snapshot.ts"),
  outDir: path.join(repo, "services/team-review/generated"), emptyOutDir: true, minify: false,
  rollupOptions: { output: { entryFileNames: "snapshot.mjs" } },
} });
const portal = path.join(repo, "services/team-review/generated/portal");
await build({ root: path.join(repo, "services/team-review/portal"), configFile: false, publicDir: false, plugins: [react()], logLevel: "error", build: { outDir: portal, emptyOutDir: true } });
await mkdir(path.join(portal, "fonts"), { recursive: true });
for (const name of ["InterVariable.woff2", "InterVariable-Italic.woff2", "JetBrainsMono[wght].woff2", "LICENSE"]) await cp(path.join(repo, "public/fonts", name), path.join(portal, "fonts", name));
