# Phase 2: Visual Overhaul — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Tara's UI layer on the Phase 1 token system — splitting the monolithic stylesheet, migrating every untokenized value, turning on the bundled typefaces, shipping a working light theme and density toggle, and closing the lint gate behind it all.

**Architecture:** The migration is mechanical but must not be done blind. Task 1 fixes a documented legacy→token mapping that every later task applies; Task 2 splits the stylesheet with **zero value changes** so the split and the migration never appear in the same diff. Sections then migrate one at a time, each independently reviewable. The lint gate flips to `STRICT` only after the last consumer is migrated — that flip is the phase's completion proof.

**Tech Stack:** CSS custom properties, React 19 + TypeScript, Vite 7, Vitest 3.

**Spec:** `docs/superpowers/specs/2026-08-23-tara-workbench-elevation-design.md`

## Global Constraints

- **Do not change any value in `RISK_MATRIX` (`src/lib/engine.ts:64-70`) or `ASIL_TABLE` (`src/lib/engine.ts:105-110`).** Locked by 185 tests.
- No new runtime dependencies.
- Fonts stay local under `public/fonts/`. Never add a CDN `@font-face` or remote `@import` — offline operation is a stated product property.
- All 185 existing tests must keep passing. Tests are only added, never weakened.
- Every color, `font-size` and `border-radius` outside `src/styles/tokens.css` must end the phase referencing a token. The lint gate proves it.
- Both light-theme blocks in `tokens.css` must stay byte-identical. `npm run lint:styles` checks this and it is hard-fail from day one.
- Conventional commit prefixes.

---

## The Migration Map

> **This section is a snapshot, not the source of truth.** The authoritative, current copy is
> `docs/superpowers/MIGRATION-MAP.md` — it has been corrected twice since this section was
> written (the accent-handoff shadowing, the 27-30px type-scale gap) and extended with mappings
> this section never had (the `--text-print-*` scale, `0` → `--radius-none`). Kept in sync here
> for discoverability; where the two differ, the map file wins.

**This table is the contract.** Every task applies it. Do not improvise a mapping; if a value has no entry here, stop and report.

| Legacy (`styles.css` `:root`) | Replacement | Note |
|---|---|---|
| `--bg` `#070b11` | `var(--surface-canvas)` | the work surface |
| `--bg-2` `#0b1119` | `var(--surface-sunken)` | **deliberate inversion** — see below |
| `--panel` `#111924` | `var(--surface-raised)` | cards |
| `--panel-2` `#172231` | `var(--surface-overlay)` | hover, nested, popovers |
| `--border` `#26364a` | `var(--border-default)` | |
| `--border-soft` `#192536` | `var(--border-subtle)` | |
| `--text` `#edf4fa` | `var(--text-primary)` | |
| `--muted` `#91a1b5` | `var(--text-secondary)` | |
| `--muted-2` `#65758b` | `var(--text-tertiary)` | |
| `--accent` `#2dd4bf` | `var(--accent)` | **see the accent handoff below** |
| `--accent-2` `#22d3ee` | `var(--accent-text)` | brighter cyan: links, inline code |
| `--accent-dim` | `var(--accent-subtle)` | |
| `--danger` `#f87171` | `var(--status-danger-fg)` | |
| `--warn` `#fbbf24` | `var(--status-warning-fg)` | |
| `--ok` `#34d399` | `var(--status-success-fg)` | |
| `--r-none` … `--r-critical` | `var(--risk-*-fg)` | one-to-one by name |
| `--radius` `10px` | `var(--radius-lg)` (12px) | |
| `--shadow` | `var(--elev-2)` | |
| `--mono` | `var(--font-mono)` | activates Tara Mono |

**The accent handoff — read before Tasks 3-7.** Phase 1 named the new accent
`--accent-base`, because a bare `--accent` in the token file would have overridden the
legacy `--accent` that `styles.css` still defines. The legacy `:root` block shadows only
three names — `--accent`, `--accent-2`, `--accent-dim` — so only those three are dual-resolved
during Tasks 3-7 and currently resolve to the **legacy** teal `#2dd4bf` family. Every other
accent-family token (`--accent-hover`, `--accent-active`, `--accent-subtle`, `--accent-border`,
`--accent-text`) has no legacy counterpart and already resolves to its new Phase 2 value —
Tasks 4-7 should expect that, not treat it as a bug.

Write `var(--accent)` anyway. Task 8 deletes the legacy block and renames
`--accent-base` → `--accent` in the same commit, at which point every reference you wrote
silently starts resolving to the new desaturated accent. This is deliberate: it keeps
Tasks 3-7 free of a temporary name they would all have to revisit.

The visible consequence is that the `--accent`/`--accent-2`/`--accent-dim` hues change at
Task 8, not before. That is expected, not a regression.

**The sidebar inversion, stated explicitly.** Today `--bg-2` (sidebar) is *lighter* than `--bg` (canvas). Mapping it to `--surface-sunken` makes it *darker*. This is intentional: it establishes one coherent elevation model — chrome recedes, the work surface sits at mid, content cards rise. It is the most visible single change in the phase. If it looks wrong in Task 4's capture, report it rather than silently remapping.

**Raw literals not in this table.** ~400 of the 887 flagged values are literals written inline, not via a legacy token — notably the light report sheet (`#f8fafc`, `#1c2836`, `#0f766e`…) and the STRIDE/ASIL hues. Map those to the nearest semantic token: report-sheet colors to the light-theme surface/text tokens, STRIDE hues to `--stride-*`, ASIL to `--asil-*`. Where genuinely no token fits, **add one to `tokens.css` in both light blocks** and say so in your report — do not leave a literal.

### Type scale mapping

31 ad-hoc sizes collapse to nine steps. Round to the nearest step; never invent an intermediate.

| Legacy px | Token |
|---|---|
| 7, 7.5, 8, 8.2, 8.5, 8.8, 9, 9.5 | `var(--text-2xs-size)` (11px) — but see note |
| 10, 10.5, 10.8, 11, 11.5 | `var(--text-2xs-size)` (11px) |
| 12, 12.5 | `var(--text-xs-size)` (12px) |
| 13, 13.5 | `var(--text-sm-size)` (13px) |
| 14, 14.5 | `var(--text-base-size)` (14px) |
| 15, 16, 17 | `var(--text-md-size)` (16px) |
| 18, 19, 20 | `var(--text-lg-size)` (18px) |
| 21, 22, 23 | `var(--text-xl-size)` (22px) |
| 24–30 | `var(--text-2xl-size)` (28px) |
| 31+ | `var(--text-3xl-size)` (36px) |

**The sub-10px problem.** The report sheet uses 7–9.5px extensively. Bumping those to 11px will reflow the printed document. **Task 7 owns this** and handles it as a deliberate re-typesetting of the report, not a blind substitution — the report is the print-facing deliverable and deserves its own pass.

### Radius mapping

2, 3, 4, 5 → `--radius-sm` · 6, 7, 8, 9 → `--radius-md` · 10, 11, 12, 13, 14, 18 → `--radius-lg` · 99, 999 → `--radius-full`

---

## File Structure

| Path | Responsibility |
|---|---|
| `src/styles/tokens.css` | Modify — rename `--accent-base`→`--accent`, add any tokens the migration needs |
| `src/styles/base.css` | Create — reset, element defaults, scrollbars, focus, selection |
| `src/styles/primitives.css` | Create — button, input, select, textarea, toggle, pill, card, modal, tabs, table |
| `src/styles/layout.css` | Create — shell, sidebar, topbar, panels, responsive |
| `src/styles/views.css` | Create — per-view composition |
| `src/styles/report.css` | Create — the light report sheet + `@media print` |
| `src/styles.css` | Reduce to an import manifest |
| `src/components/ui/*` | Create — one file per primitive, re-exported from `index.ts` |
| `src/components/AppearanceControls.tsx` | Create — theme + density toggles |
| `scripts/lint-styles.mjs` | Modify — flip `STRICT` in the final task |

---

## Task 1: Fix the migration map and migrate the base layer

**Files:**
- Create: `src/styles/base.css`
- Modify: `src/styles.css`, `src/styles/tokens.css`
- Create: `docs/superpowers/MIGRATION-MAP.md`

**Interfaces:**
- Consumes: the Phase 1 token layer.
- Produces: `docs/superpowers/MIGRATION-MAP.md` — the authoritative legacy→token table every later task reads; `src/styles/base.css`.

- [ ] **Step 1: Write the migration map to a file**

Copy the three mapping tables above (token, type scale, radius) verbatim into `docs/superpowers/MIGRATION-MAP.md`, with a header explaining it is the binding contract for the Phase 2 migration and that unmapped values must be reported, not guessed. Later tasks read this file instead of re-deriving the mapping.

- [ ] **Step 2: Create `src/styles/base.css`**

Move lines 28-56 of `src/styles.css` (from `* { box-sizing: border-box; }` through the focus-visible rule) into `src/styles/base.css`, applying the migration map. The `body` rule changes:

```css
body {
  background: var(--surface-canvas);
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-base-size);
  line-height: var(--text-base-line);
  -webkit-font-smoothing: antialiased;
  overflow: hidden;
}
```

This is where **Tara Sans turns on**. It is deliberate and is the phase's first visible change.

- [ ] **Step 3: Import it and remove the moved lines**

In `src/styles.css`, add `@import "./styles/base.css";` immediately after the existing tokens import, and delete the lines you moved. Leave the legacy `:root` block — Task 8 removes it.

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
```

All four exit zero. Then `npm run dev` and confirm the app renders in Inter, backgrounds unchanged, focus rings intact.

- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/MIGRATION-MAP.md src/styles/base.css src/styles.css src/styles/tokens.css
git commit -m "feat: migrate the base layer to design tokens

Turns on the bundled Tara Sans typeface and fixes the legacy-to-token
migration map that the rest of phase 2 applies."
```

---

## Task 2: Split the stylesheet — zero value changes

**Files:**
- Create: `src/styles/primitives.css`, `layout.css`, `views.css`, `report.css`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `base.css` from Task 1.
- Produces: the five-file structure every later migration task edits.

- [ ] **Step 1: Split by section marker, moving lines verbatim**

`src/styles.css` carries 23 section markers. Distribute them **without changing a single character inside any rule**:

| Target | Sections |
|---|---|
| `layout.css` | shell, layout helpers, and the four `@media (max-width: …)` blocks |
| `primitives.css` | buttons, cards, pills, forms, modal, tabs, empty, stats, toasts, dots |
| `views.css` | dashboard, TARA view, assistant, markdown, library, architecture workbench, settings, functional safety workbench |
| `report.css` | reports, report studio, AI evidence ledger, and `@media print` |

- [ ] **Step 2: Reduce `styles.css` to a manifest**

```css
@import "./styles/tokens.css";
@import "./styles/base.css";
@import "./styles/primitives.css";
@import "./styles/layout.css";
@import "./styles/views.css";
@import "./styles/report.css";
```

**The legacy `:root` block stays BELOW the imports, not above.** CSS requires `@import`
to precede every other rule (bar `@charset`/`@layer`); an `@import` after a rule set is
invalid and silently ignored, which would blank the entire stylesheet. The file's current
shape — one `@import`, then `:root` — is already correct; keep that ordering with six
imports instead of one:

```css
@import "./styles/tokens.css";
@import "./styles/base.css";
@import "./styles/primitives.css";
@import "./styles/layout.css";
@import "./styles/views.css";
@import "./styles/report.css";

:root {
  /* legacy tokens — Task 8 deletes this block */
}
```

Placing the legacy block last means it wins equal-specificity ties against `tokens.css`.
That is harmless: the two name sets were verified to have **zero** overlap in Phase 1, so
neither can shadow the other. Task 8 removes the block entirely.

**Import order matters** — later imports override earlier ones, so `report.css` stays last.

- [ ] **Step 3: Prove the split changed nothing**

This is the whole point of doing the split separately. Compare the built CSS before and after:

```bash
git stash && npm run build && cp dist/assets/*.css /tmp/css-before.css && git stash pop
npm run build && cp dist/assets/*.css /tmp/css-after.css
# Normalise ordering, then diff — rule order may shift, content must not
tr '}' '}\n' < /tmp/css-before.css | sed 's/^ *//' | sort > /tmp/a.txt
tr '}' '}\n' < /tmp/css-after.css  | sed 's/^ *//' | sort > /tmp/b.txt
diff /tmp/a.txt /tmp/b.txt && echo "IDENTICAL RULE SET"
```

If the diff is non-empty, a rule was altered or dropped during the move — fix it before committing. Report the diff output either way.

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/styles/ src/styles.css
git commit -m "refactor: split the stylesheet into layered files

Pure move: no rule content changed. Verified by diffing the normalised
built CSS before and after."
```

---

## Task 3: Migrate `primitives.css`

**Files:** Modify `src/styles/primitives.css`, `src/styles/tokens.css` (only if a token must be added)

**Interfaces:**
- Consumes: `docs/superpowers/MIGRATION-MAP.md`.
- Produces: a fully tokenized primitives layer.

- [ ] **Step 1: Read the migration map**

Read `docs/superpowers/MIGRATION-MAP.md` in full before editing. Apply it exactly.

- [ ] **Step 2: Migrate every value**

Replace every color literal, `var(--legacy)` reference, `font-size` and `border-radius` in the file. Use the space scale for padding and gaps where a value matches a step; leave one-off geometric values (widths, `min-height` on a textarea) alone — the lint gate does not check those.

Control heights use `--control-sm/md/lg`. The `.btn-sm/md/lg` paddings should derive from them.

- [ ] **Step 3: Confirm no literals remain in this file**

```bash
node -e '
const s=require("fs").readFileSync("src/styles/primitives.css","utf8");
const bad=s.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|font-size:\s*(?!var\()[^;]+|border-radius:\s*(?!var\()[^;]+/g)||[];
console.log(bad.length?bad.join("\n"):"CLEAN");'
```

Expected: `CLEAN`. Anything listed must be migrated or, if no token fits, a new token added to `tokens.css` **in the bare `:root` and BOTH light blocks**.

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
```

`npm run dev` — check buttons, inputs, pills, cards, modal, tabs in both themes by toggling `data-theme` in devtools. Report what you saw.

```bash
git add src/styles/primitives.css src/styles/tokens.css
git commit -m "feat: tokenize the primitives layer"
```

---

## Task 4: Migrate `layout.css`

**Files:** Modify `src/styles/layout.css`, `src/styles/tokens.css` (only if needed)

- [ ] **Step 1: Read the migration map, then migrate**

Same method as Task 3. This file carries the **sidebar inversion** — `.sidebar`'s background becomes `var(--surface-sunken)`.

- [ ] **Step 2: Judge the inversion honestly**

After migrating, run `npm run dev` and look at the shell. The sidebar is now darker than the canvas rather than lighter. **Report what you actually see**: does it read as a coherent elevation model (chrome recedes, work surface sits forward), or does it look wrong? This is a design decision the plan made deliberately, and the capture is the check on it. Say so plainly either way — "looks fine" without describing it is not a report.

- [ ] **Step 3: Confirm clean, verify, commit**

Run the same no-literals check from Task 3 Step 3 against `layout.css`, then the four verification commands.

```bash
git add src/styles/layout.css src/styles/tokens.css
git commit -m "feat: tokenize the layout layer"
```

---

## Task 5: Migrate `views.css` — part 1 (dashboard, TARA, assistant, markdown, library)

**Files:** Modify `src/styles/views.css`, `src/styles/tokens.css` (only if needed)

- [ ] **Step 1: Migrate only the five named sections**

Leave architecture / settings / functional-safety untouched — Task 6 owns them. Splitting the file's migration across two tasks keeps each diff reviewable.

The markdown section uses `--mono` for inline code → `var(--font-mono)`, **activating Tara Mono**. Check inline code still fits its container.

- [ ] **Step 2: Verify and commit**

Four verification commands, plus `npm run dev` across Command center, TARA workspace and Threat library. Report what you saw.

```bash
git add src/styles/views.css src/styles/tokens.css
git commit -m "feat: tokenize dashboard, TARA, assistant and library views"
```

---

## Task 6: Migrate `views.css` — part 2 (architecture, settings, functional safety)

**Files:** Modify `src/styles/views.css`, `src/styles/tokens.css` (only if needed)

- [ ] **Step 1: Migrate the three remaining sections**

The architecture workbench is the largest section (~180 lines) and carries the DFD canvas — element boxes, flows, trust-boundary strokes, the highlight state. STRIDE category colors map to `--stride-*`. ASIL badges map to `--asil-*`.

- [ ] **Step 2: Confirm the whole file is clean**

Run the no-literals check against `views.css`. Expected `CLEAN` for the entire file now.

- [ ] **Step 3: Verify and commit**

Four commands, plus `npm run dev` on Architecture (both Design and Analyze modes), Settings, and Functional safety. The DFD canvas is the highest-risk surface in this task — confirm elements, flows, boundaries and the selected-finding highlight all still read correctly. Report what you saw.

```bash
git add src/styles/views.css src/styles/tokens.css
git commit -m "feat: tokenize architecture, settings and functional-safety views"
```

---

## Task 7: Re-typeset the report

**Files:** Modify `src/styles/report.css`, `src/styles/tokens.css`

**This task is different from 3-6. Read carefully.**

The report sheet uses 7px–9.5px type extensively and is the product's print-facing deliverable — the document an OEM signs. A blind bump to the 11px floor would reflow it.

- [ ] **Step 1: Inventory the report's type sizes**

```bash
grep -o 'font-size:[^;]*\|font:[^;]*' src/styles/report.css | sort | uniq -c | sort -rn
```

Record the inventory in your report.

- [ ] **Step 2: Add a print type scale to `tokens.css`**

The nine-step UI scale bottoms out at 11px, which is correct for screen UI and wrong for a dense A4 document. Add four print-specific steps to the bare `:root` **and both light blocks**:

```css
  --text-print-2xs-size: 7px;   --text-print-2xs-line: 10px;
  --text-print-xs-size: 8px;    --text-print-xs-line: 11px;
  --text-print-sm-size: 9px;    --text-print-sm-line: 13px;
  --text-print-base-size: 10px; --text-print-base-line: 14px;
```

These are theme-invariant, so the values are identical in all three blocks — but they must be **present** in all three so the light-block symmetry check keeps passing.

- [ ] **Step 3: Migrate `report.css` onto the print scale**

7/7.5 → `--text-print-2xs-size` · 8/8.5 → `--text-print-xs-size` · 9/9.5 → `--text-print-sm-size` · 10/10.5 → `--text-print-base-size`. Above 11px, use the normal UI scale.

Colors: the report sheet's light literals (`#f8fafc`, `#1c2836`, `#0f766e`, `#e0f2ef`, `#b5e3dc`, `#e5eaee`, `#8291a0`, `#2f4353`, `#263646`, `#f6f8fa`) map to the **light-theme** surface/text/accent tokens. The report sheet is light in both app themes — that is intentional and must survive.

- [ ] **Step 4: Check the five ellipsis-risk sites**

Tara Mono turns on here. These five combine `nowrap` + `text-overflow: ellipsis` in fixed-width grid columns and are the known truncation risk:

`.report-studio-meta code`, `.report-threat-line code`, `.report-safety-table code`, `.report-source-list code`, `.report-narrative-provenance code`

Open Report Studio with the reference project and look at each. **If a claim ID or fingerprint now truncates, widen the grid column** (`62px` → whatever fits) rather than shrinking the type. Report exactly what you observed at each of the five.

- [ ] **Step 5: Verify the print output**

`npm run dev` → Risk evidence → Print / Save PDF. Confirm the document paginates sensibly and nothing overflows the A4 width. Report what you saw.

- [ ] **Step 6: Confirm clean, verify, commit**

No-literals check against `report.css`, then the four commands.

```bash
git add src/styles/report.css src/styles/tokens.css
git commit -m "feat: re-typeset the report on a dedicated print scale"
```

---

## Task 8: Retire the legacy tokens and close the gate

**Files:** Modify `src/styles.css`, `src/styles/tokens.css`, `scripts/lint-styles.mjs`

**This task is the phase's completion proof.**

- [ ] **Step 1: Confirm nothing consumes the legacy tokens**

```bash
grep -rn 'var(--bg)\|var(--bg-2)\|var(--panel)\|var(--panel-2)\|var(--border)\|var(--border-soft)\|var(--text)\|var(--muted)\|var(--muted-2)\|var(--accent-2)\|var(--accent-dim)\|var(--danger)\|var(--warn)\|var(--ok)\|var(--r-\|var(--radius)\|var(--shadow)\|var(--mono)' src/
```

**Expected: no output.** Any hit means a section was missed; go back and migrate it.

**`var(--accent)` is deliberately NOT in that list** — see "The accent handoff" in the
migration map. Tasks 3-7 wrote `var(--accent)` on purpose, and those references are
currently resolving to the legacy teal. Step 2 is what re-points them. Do not treat
`var(--accent)` hits as missed migrations; there should be many.

Sanity-check the opposite direction instead — nothing should still reference the
temporary Phase 1 name once Step 2 lands:

```bash
grep -rn 'accent-base' src/    # expected: no output AFTER step 2
```

Also check TSX inline styles:

```bash
grep -rn 'var(--' src --include=*.tsx
```

Every hit must reference a Phase 1 token name. Migrate any legacy reference.

- [ ] **Step 2: Delete the legacy block and rename the accent**

Remove the entire `:root { ... }` block from `src/styles.css`, leaving only the six `@import` lines.

In `src/styles/tokens.css`, rename `--accent-base` → `--accent` in all three blocks (bare `:root`, `[data-theme="light"]`, and the `prefers-color-scheme` mirror), and update `--font-sans`'s sibling tokens if any reference it. This is now safe: the legacy `--accent` no longer exists, so the specificity collision Phase 1 worked around is gone. Delete the comment in `tokens.css` that explains the `--accent-base` workaround, and update the `@font-face` comment — the collision it describes is also gone now that `styles.css` has no `font-family` rules of its own.

- [ ] **Step 3: Flip the gate to STRICT**

In `scripts/lint-styles.mjs`, change `const STRICT = false;` to `const STRICT = true;` and update the adjacent comment to record that Phase 2 completed the migration.

- [ ] **Step 4: Run the gate — this is the proof**

```bash
npm run lint:styles; echo "exit=$?"
```

**Expected: exit 0 with zero warnings and zero problems.** If it reports anything, the migration is incomplete — fix the reported sites. Do not weaken the linter, and do not flip `STRICT` back. Paste the full output into your report.

- [ ] **Step 5: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build
```

```bash
git add src/styles.css src/styles/tokens.css scripts/lint-styles.mjs
git commit -m "feat: retire the legacy token block and close the style gate

Every color, font-size and border-radius outside tokens.css now
references a token. STRICT is on; the gate hard-fails on regression."
```

---

## Task 9: Rebuild the component primitives

**Files:**
- Create: `src/components/ui/` — one file per primitive plus `index.ts`
- Delete: `src/components/ui.tsx`
- Modify: import sites only if the re-export does not cover them

**Interfaces:**
- Consumes: the tokenized `primitives.css`.
- Produces: `src/components/ui/index.ts` re-exporting every existing symbol plus the new primitives, so existing import sites keep working unchanged.

- [ ] **Step 1: Split, preserving the public surface exactly**

`src/components/ui.tsx` exports 18 symbols: `Button`, `IconBtn`, `Card`, `Pill`, `StridePill`, `RiskPill`, `Field`, `TextInput`, `TextArea`, `Select`, `Toggle`, `TagInput`, `Modal`, `Tabs`, `EmptyState`, `StatCard`, `ToastHost`, `RatingDots`.

Move each into its own file under `src/components/ui/`, grouping only where they are genuinely one unit (`TextInput`/`TextArea`/`Select` may share `inputs.tsx`; `Pill`/`StridePill`/`RiskPill` may share `pill.tsx`). Re-export all 18 from `src/components/ui/index.ts`.

**Every existing import must keep working.** Sites import from `"./ui"` or `"../components/ui"`; a directory with an `index.ts` resolves identically. Verify with `npx tsc --noEmit` — a missing export shows up immediately.

- [ ] **Step 2: Add the missing states**

Each primitive gains the states currently inconsistent or absent: `:hover`, `:active`, `:focus-visible`, `:disabled`, and a `loading` prop on `Button` that shows a spinner and blocks the click. Style them in `primitives.css` using tokens.

- [ ] **Step 3: Add the new primitives**

`Tooltip`, `Menu`, `Table`, `SegmentedControl`, `Banner`, `Skeleton` — each in its own file, each exported from the index.

`Table` matters most: the threat and finding tables are hand-rolled per view today. Give it `columns` and `rows` props, optional per-column `width` and `align`, and support for a selected row. Do **not** migrate the existing view tables to it in this task — that is a follow-up and would balloon the diff. Ship the primitive and one usage example in a comment.

- [ ] **Step 4: Audit the inline styles**

The lint gate only reads `.css` files, so inline `style={{...}}` in TSX is the one door it
does not guard — a hardcoded color there passes silently. There are ~95 occurrences:

```bash
grep -c 'style={{' src/**/*.tsx src/*.tsx 2>/dev/null | grep -v ':0'
```

Heaviest: `builder/AssetEditor.tsx` (28), `views/Library.tsx` (21), `builder/ItemEditor.tsx` (14), `views/TARAView.tsx` (11), `components/Assistant.tsx` (8).

Audit every one and apply this rule:

- **Data-driven values stay inline** — progress-bar widths, canvas element positions, anything computed from state. These cannot be classes.
- **Static styling moves to a class** in the owning stylesheet, tokenized.
- **A hardcoded color or size inline is always wrong** — either move it to a class, or if it must stay inline, reference a token: `style={{ color: "var(--accent)" }}`.

Report the count you moved, the count you left inline, and your reason for each file where you left more than two.

- [ ] **Step 5: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
```

`npm run dev` — every view must render unchanged; the split is structural. Report anything that shifted.

```bash
git add src/components/ui src/styles/ src/views src/components
git rm src/components/ui.tsx
git commit -m "refactor: split ui.tsx into focused primitive modules

Adds Tooltip, Menu, Table, SegmentedControl, Banner and Skeleton, fills in
the hover/active/focus/disabled/loading states, and moves static inline
styles into tokenized classes."
```

---

## Task 10: Appearance controls

**Files:**
- Create: `src/components/AppearanceControls.tsx`
- Modify: `src/components/Shell.tsx`, `src/views/Settings.tsx`, `src/styles/layout.css`

**Interfaces:**
- Consumes: `theme`, `setTheme`, `density`, `setDensity` from `useApp()` (Phase 1, `src/lib/store.tsx`), and `SegmentedControl` from Task 9.

- [ ] **Step 1: Build the control**

```tsx
// Theme and density selection. Both persist through AiSettings.
import { useApp } from "../lib/store";
import { SegmentedControl } from "./ui";

export function AppearanceControls({ compact = false }: { compact?: boolean }) {
  const app = useApp();
  return (
    <div className={`appearance-controls ${compact ? "appearance-controls-compact" : ""}`}>
      <SegmentedControl
        aria-label="Theme"
        value={app.theme}
        onChange={(v) => app.setTheme(v as typeof app.theme)}
        options={[
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
          { value: "system", label: "System" },
        ]}
      />
      {!compact && (
        <SegmentedControl
          aria-label="Density"
          value={app.density}
          onChange={(v) => app.setDensity(v as typeof app.density)}
          options={[
            { value: "comfortable", label: "Comfortable" },
            { value: "compact", label: "Compact" },
          ]}
        />
      )}
    </div>
  );
}
```

Adapt the props to `SegmentedControl`'s real signature from Task 9.

- [ ] **Step 2: Close the persistence gap**

Phase 1 left a documented asymmetry: `setTheme`/`setDensity` mutate React state but do not persist, while `setFeasibilityMethod` persists immediately. Now that a UI calls them, fix it — make them call `saveSettingsNow()` after `updateSettings`, matching the sibling. Remove the comment recording the gap.

**Add a test** in `src/lib/theme.test.ts` or a new `store` test asserting a set-then-normalize round trip preserves the value. `normalizeAiSettings` already passes `theme`/`density` through (Phase 1); this test locks that it stays wired.

- [ ] **Step 3: Mount it**

Topbar: theme toggle only, `compact` mode, left of the save indicator. Settings: the full control in a new "Appearance" section above Model providers.

- [ ] **Step 4: Verify the theme actually works end to end**

`npm run dev`. Switch to Light and walk **every** view: Command center, TARA workspace, Architecture (both modes), Functional safety, Threat library, Risk evidence, Settings. Then reload — the choice must survive. Then set System and change your OS appearance — it must follow live.

**Report per view whether the light theme is genuinely legible**, naming anything that reads poorly. This is the first time light has been exercised; expect to find problems and report them rather than smoothing over them.

- [ ] **Step 5: Commit**

```bash
git add src/components/AppearanceControls.tsx src/components/Shell.tsx src/views/Settings.tsx src/styles/layout.css src/lib/store.tsx src/lib/theme.test.ts
git commit -m "feat: add theme and density controls and persist the choice"
```

---

## Task 11: Light-theme contrast pass

**Files:** Modify `src/styles/tokens.css`, and any file whose light rendering Task 10 flagged

- [ ] **Step 1: Fix what Task 10 found**

Read Task 10's report. Fix every legibility problem it named. Token-level fixes go in `tokens.css` **in both light blocks**; rule-level fixes go in the owning stylesheet.

- [ ] **Step 2: Verify contrast numerically**

Check every text-on-surface pairing against WCAG AA — 4.5:1 for body, 3:1 for large text and UI boundaries. Write a throwaway Node script using the WCAG relative-luminance formula; do not add a dependency. Check at minimum: each `--text-*` on `--surface-canvas` and `--surface-raised`; each `--risk-*-fg` on both; each `--status-*-fg` on both; `--accent` and `--accent-text` on both. **Both themes.**

Paste the full ratio table into your report. Fix anything below threshold by adjusting the token, then re-run.

- [ ] **Step 3: Confirm the light blocks are still identical**

Any token you touched must be updated in both. Extract and diff the declaration sets — they must match exactly. `npm run lint:styles` also checks this and is hard-fail.

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/styles/
git commit -m "fix: bring light-theme contrast to WCAG AA"
```

---

## Task 12: Re-verify the QA record

**Files:** Modify `design-qa.md`, `report-studio-qa.md`, `functional-safety-qa.md`; create `command-center-qa.md`; add captures to `artifacts/design-qa/`

- [ ] **Step 1: Recapture**

The three QA documents record passing visual comparisons this phase invalidates. Their **interaction and workflow verification stays valid** — only the visual sections are stale.

Capture each workspace at 1920×936 in dark and light. Use the browser tooling if available; otherwise state plainly in each document that captures could not be regenerated in this environment and which sections are therefore unverified. **Do not claim a visual check you did not perform.**

- [ ] **Step 2: Rewrite the visual sections**

In each document, replace only the visual-review section with what the new language actually shows. Leave the interaction-verification and iteration-history sections intact, appending a line noting the Phase 2 overhaul and the date.

- [ ] **Step 3: Add the missing document**

`command-center-qa.md`, covering the Command center and Threat library, which have no QA record. Follow the existing documents' structure.

- [ ] **Step 4: Commit**

```bash
git add *-qa.md artifacts/
git commit -m "docs: re-verify the QA record against the phase 2 visual language"
```

---

## Phase 2 Definition of Done

- [ ] `npm run lint:styles` exits 0 with **zero warnings** and `STRICT = true`
- [ ] `src/styles.css` is six `@import` lines and nothing else
- [ ] `grep -rn 'var(--bg)\|var(--panel)\|var(--muted)\|var(--mono)' src/` returns nothing
- [ ] 185+ tests pass; `tsc --noEmit` and `npm run build` clean
- [ ] Light theme legible across all seven workspaces, verified per view
- [ ] Every checked contrast pairing meets WCAG AA, table recorded
- [ ] Theme and density persist across reload; `system` follows the OS live
- [ ] The report prints without overflow and no claim ID or fingerprint truncates
- [ ] QA documents reflect the current visual language, or state honestly what could not be verified
