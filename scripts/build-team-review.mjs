import { build } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await build({ configFile: false, logLevel: "error", ssr: { noExternal: true }, build: {
  ssr: path.join(repo, "src/lib/team-review-snapshot.ts"),
  outDir: path.join(repo, "services/team-review/generated"), emptyOutDir: true, minify: false,
  rollupOptions: { output: { entryFileNames: "snapshot.mjs" } },
} });
