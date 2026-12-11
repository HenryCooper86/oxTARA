/**
 * Writes the architecture diagrams (src/architecture/diagrams.ts) to docs/architecture/<id>.svg:
 * the README, docs/architecture.md and the website show these files, and the animation runs
 * inside them. Node 22 runs the TypeScript sources directly (type stripping), so this needs
 * no build step.
 *
 *   npm run docs:architecture     write the files
 *   npm run check:architecture    fail when a file is out of date
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { architectureFile } from "../src/architecture/file.ts";
import { DIAGRAMS } from "../src/architecture/diagrams.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const folder = join(root, "docs", "architecture");
const check = process.argv.includes("--check");

const stale = [];
mkdirSync(folder, { recursive: true });
for (const diagram of DIAGRAMS) {
  const path = join(folder, `${diagram.id}.svg`);
  const wanted = architectureFile(diagram);
  let current = "";
  try {
    current = readFileSync(path, "utf8");
  } catch {
    // Not written yet.
  }
  if (current === wanted) continue;
  if (check) stale.push(`docs/architecture/${diagram.id}.svg`);
  else writeFileSync(path, wanted);
}

if (stale.length) {
  console.error(`Out of date: ${stale.join(", ")}. Run npm run docs:architecture.`);
  process.exit(1);
}
console.log(check ? "Architecture diagrams are up to date." : `Wrote ${DIAGRAMS.length} diagrams to docs/architecture/.`);
