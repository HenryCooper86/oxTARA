#!/usr/bin/env node
// Fails the build on untokenized color, font-size and border-radius literals.
// tokens.css is the only file allowed to contain raw color values.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const STRICT = false; // Phase 2 flips this to true in its final task.
const TOKENS = "src/styles/tokens.css";
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g;
const FONT_SIZE = /font-size:\s*(?!var\()[^;]+/g;
const RADIUS = /border-radius:\s*(?!var\()[^;]+/g;

function cssFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return path.endsWith(".css") ? [path] : [];
  });
}

const problems = [];
const warnings = [];

for (const file of cssFiles("src")) {
  if (file === TOKENS) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    const where = `${file}:${index + 1}`;
    const trimmed = line.trim();
    if (trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("@import")) return;

    // All three rules share STRICT. The existing styles.css violates every one of
    // them today (403 color literals, 31 font sizes, 16 radii); phase 2 migrates
    // them together and flips the flag in the same task.
    const report = STRICT ? problems : warnings;
    for (const match of line.match(COLOR) ?? []) {
      report.push(`${where}  color literal '${match}' — use a token from ${TOKENS}`);
    }
    for (const match of line.match(FONT_SIZE) ?? []) {
      report.push(`${where}  ${match.trim()} — use var(--text-*-size)`);
    }
    for (const match of line.match(RADIUS) ?? []) {
      report.push(`${where}  ${match.trim()} — use var(--radius-*)`);
    }
  });
}

// The two light-theme blocks in tokens.css must stay identical.
const tokens = readFileSync(TOKENS, "utf8");
const explicit = tokens.match(/:root\[data-theme="light"\]\s*\{([^}]*)\}/)?.[1];
const media = tokens.match(/:root:not\(\[data-theme="dark"\]\)\s*\{([^}]*)\}/)?.[1];
const declarations = (block) =>
  (block ?? "").split(";").map((s) => s.trim()).filter((s) => s && !s.startsWith("/*")).sort().join(";");

if (!explicit || !media) {
  problems.push(`${TOKENS}  could not find both light-theme blocks`);
} else if (declarations(explicit) !== declarations(media)) {
  problems.push(`${TOKENS}  the two light-theme blocks have diverged — they must declare identically`);
}

for (const warning of warnings) console.warn(`warn  ${warning}`);
for (const problem of problems) console.error(`error ${problem}`);

if (warnings.length) console.warn(`\n${warnings.length} untokenized value(s) pending migration (non-blocking until phase 2).`);
if (problems.length) {
  console.error(`\n${problems.length} style problem(s).`);
  process.exit(1);
}
console.log("Styles OK.");
