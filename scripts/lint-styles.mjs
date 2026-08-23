#!/usr/bin/env node
// Fails the build on untokenized color, font-size and border-radius literals.
// tokens.css is the only file allowed to contain raw color values.
//
// COVERAGE LIMIT: this only scans `.css` files under src/. It does not scan inline
// styles in TSX (e.g. `style={{ color: "var(--accent)" }}` in Assistant.tsx,
// views/Library.tsx, builder/ItemEditor.tsx) or inline numeric spacing, so a literal
// color/size/radius added inline in a component passes this gate silently. This is a
// real, standing blind spot, not a near-term TODO: Phase 2 hand-audited TSX for it
// twice (Task 8 found 5 inline sites referencing tokens that existed only in a block
// about to be deleted; Task 9 separately found a hardcoded rgba color map and two dead
// inline styles) and fixed what it found by eye both times, but never taught this
// script to read `.tsx`. Automating that remains open. Do not treat a clean run of
// this script as proof the whole codebase is tokenized — only that the `.css` files
// are (modulo STRICT above).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const STRICT = true; // Phase 2 completed the migration in its final task; the gate now hard-fails.
// Built with join() (not a string literal) so the separator matches cssFiles()'s
// output on every platform — a literal "src/styles/tokens.css" compared with === would
// never equal the backslash-joined path join() produces on Windows, silently linting
// the token file itself (hundreds of spurious findings) on any Windows machine or CI
// runner once STRICT flips to true.
const TOKENS = join("src", "styles", "tokens.css");
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g;
const FONT_SIZE = /font-size:(?!\s*var\()[^;]+/g;
const RADIUS = /border-radius:(?!\s*var\()[^;]+/g;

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

    // All three rules share STRICT. Phase 2 migrated every color, font-size and
    // border-radius literal outside tokens.css onto a token and flipped STRICT
    // to true in its final task, so any new literal is now a hard failure.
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
