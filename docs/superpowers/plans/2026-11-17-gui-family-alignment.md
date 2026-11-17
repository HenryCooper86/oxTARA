# GUI Family Alignment Implementation Plan

**Goal:** Align oxTARA's shell, shared controls, Home and guided analysis with oxAudit and oxFuzz.

**Architecture:** Retain React, CSS tokens, existing data and domain logic. Update shared presentation first, use semantic project rows on Home, and condense analysis guidance without changing progression.

**Tech Stack:** React 19, TypeScript, CSS, Vite, Vitest, Tauri.

**Spec:** `docs/product/gui-family-alignment-review.md` (approved in conversation).

## Global constraints

- 240px expanded sidebar, 52px header, 28px status bar; preserve collapse preferences.
- 13px working text, 16–18px page headings, 4px ordinary controls and 8px overlays.
- Explicit theme-aware hover/active surfaces; preserve keyboard focus and status announcements.
- No changes to saved project records, risk calculations, print palettes or application dependencies.
- Keep all project actions and guided questions available. Do not create data in the native user's store for verification.

## Review focus

- Long project names and narrow windows must wrap without hiding actions.
- Save errors remain visible and announced; only one instance of each live region.
- Missing project metadata must not produce an all-clear assessment.
- Keyboard navigation and independent export/delete actions remain reachable.
- Dark/light/system themes, canvas sizing, and report printing retain their intended behavior.

## Task 1: Shell and shared foundation

Files: `src/styles/{tokens,base,primitives,layout,responsive}.css`, `src/components/Shell.tsx`, `src/components/Shell.test.tsx`.

Consumes existing `SaveState`, provider label and navigation. Produces a shared status footer and compact theme-aware shell.

- [x] Add a rendering test for the status footer preserving save failures and provider text; run it red.
- [x] Update shell dimensions, brand, outline icons, neutral selection, pinned Settings, footer and normal save placement. Keep save errors in the header as a visible duplicate without duplicate live announcements.
- [x] Update surface roles in both light blocks, working text, control/panel radii and hover states. Keep report tokens and specialized canvas geometry intact.
- [x] Run Shell tests and style lint.

## Task 2: Compact project portfolio

Files: `src/views/Dashboard.tsx`, `src/views/Dashboard.test.tsx`, `src/styles/{views,responsive}.css`.

Consumes existing `ProjectMeta`, `projectStatus`, import/export/delete and open callbacks. Produces a semantic project list with separate primary and secondary actions; no new data API.

- [x] Add tests for named project rows, attention summary, primary open action and unknown metadata. Run red.
- [x] Replace oversized cards with compact rows containing identity, counts, progress, status, next action, update time and actions. Add a summary that only reports known risk/decision counts, and keep empty state/training entry points.
- [x] Reduce heading size and decorative sections. Reflow rows on narrow windows.
- [x] Run Dashboard tests and style lint.

## Task 3: Analysis and secondary view presentation

Files: `src/components/builder/GuidedJourney.tsx`, `src/styles/{views,primitives,responsive}.css`.

Consumes unchanged guided stages and callbacks. Produces a compact stage strip, contextual instruction and aligned shared panels.

- [x] Preserve existing tests for current/completed/upcoming states and treatment behavior.
- [x] Compact the stage strip, align its action beside the instruction, and flatten nested item/asset/threat presentation.
- [x] Apply shared heading, radius and surface conventions to settings, guidance and assurance chrome; preserve specialized canvas and document styling.
- [x] Run guided journey and TARA interaction tests.

## Task 4: Verification and review

- [x] Run `npm run build`, `npm run lint`, `npm run lint:styles` and `npm run test:run`.
- [ ] Inspect the rendered frontend in both themes and representative window sizes. Blocked: the browser access host remains unavailable; native app access was previously denied. No substitute screenshots or live visual claims were made.
- [x] Obtain one fresh whole-change review, address important findings, and re-run affected checks.
- [x] Update this ledger with results and hand over the changed files.

## Follow-up: appearance and workbench utilities

- [x] Use one header theme button cycling dark/light/system; share the cycle with the command palette and retain direct choices in Settings.
- [x] Cache only theme/density for initial rendering while native settings load. Keep native persisted settings authoritative, support unavailable storage, and keep credential migration intact. Align native controls and browser chrome with the resolved theme.
- [x] Add visible project search and keyboard-help actions; add density and provider-settings actions plus build version to the footer using existing workflows.
- [x] Verify new callback behavior, startup preferences, system resolution and existing settings persistence; run all frontend checks and obtain a fresh review.

Delivery: commit using the configured human identity with no attribution trailers, fast-forward main, and verify origin/main after pushing.

## Execution ledger

- Implemented in the existing workspace. No installation or dependency changes required.
- User approved the direction and requested execution; proceeding without a second plan approval.
- Styling is checked through lint/build and rendering; new tests cover semantic or behavioral changes rather than mirroring CSS values.

- Baseline: 141 files / 2,500 tests passed. New tests were first observed failing for the absent status footer, project list, attention summary and unknown progress display; the targeted checks then passed.
- A legacy responsive assertion expected save status to disappear below 900px. Updated it to preserve footer status while still hiding secondary header content.
- Fresh independent source review found no important introduced functional regressions. Restored the shared Settings status dot and preserved the canvas padding exclusion below 640px.
- Measured representative foreground/background pairs: tertiary text clears 5:1 in both themes. Light gold was below 4.5:1 on panels, so ordinary gold text now uses the stronger accent-text token; primary buttons use a separate darker light-theme action fill. These measurements are not a full accessibility audit.
- Existing issue observed in review: portfolio totals still interpret absent count metadata as zero. Individual status continues to withhold all-clear when assessment metadata is missing; this existing aggregate behavior was not expanded into a domain change.
- Rendered wrapping, clipping, screen-reader delivery, canvas interaction geometry and printed pagination remain unverified because live inspection is unavailable.
- The user explicitly requested committing and pushing the completed changes to main. No deployment or installed application replacement is included.

- Final checks: production build passed; 144 test files / 2,519 tests passed; saved-view, Architecture route and project shutdown browser DOM interactions passed; style lint and diff whitespace checks passed. ESLint: 0 errors, 178 existing warnings. The dependency audit cleared the CI high-severity threshold; nine existing moderate development-dependency advisories remain. Primary-button text contrast is 9.34:1 dark and 4.79:1 light.
- Both sibling apps use a single Dark → Light → System header theme cycle. oxTARA now shares that cycle with its command palette while retaining direct Settings choices. An appearance-only cache restores theme/density before paint and during native settings loading; native settings remain authoritative.
- Header actions open existing command search, project search and shortcut help. The footer exposes density, provider settings and package version. Project search is disabled until a project is open.
- Fresh final source review found no blocking or important introduced regressions. Startup script tests exercise cached appearance, system resolution, malformed data and credential cleanup. A mounted desktop startup test with a stale cache remains a coverage gap; the existing authoritative load/rebase logic was inspected and unchanged.
