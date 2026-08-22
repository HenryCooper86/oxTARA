# Tara Workbench Elevation — Design

Date: 2026-08-23
Status: approved for planning

## Goal

Raise Tara from a strong internal tool to a product an OEM cybersecurity team would
choose over commercial alternatives. Four workstreams: brand identity, a real design
system with a full visual overhaul, deeper ISO/SAE 21434 work-product coverage, and
the engineering substrate (tests, CI) plus pro-tool interaction affordances.

## Current state

10,474 lines across 20 `.tsx` and 12 `.ts` files, plus a Rust Tauri v2 backend.
Seven workspaces (Command center, TARA workspace, Architecture, Functional safety,
Threat library, Risk evidence, Settings). A deterministic ISO/SAE 21434 risk engine,
an ISO 26262 HARA/ASIL calculator, a versioned automotive DFD rule pack, an AI
evidence ledger with drift detection, and a reviewer-gated Report Studio.

Measured problems this design addresses:

| Problem | Evidence |
|---|---|
| No brand identity | `src-tauri/icons/*` are the stock Tauri spiral; brand mark is a generic Feather shield |
| No design system | 31 distinct `font-size` values, 16 distinct `border-radius` values, 403 hardcoded color literals outside `:root`, 408 classes in one 1,195-line stylesheet |
| No light theme | Zero `prefers-color-scheme` / `data-theme` usage, yet Report Studio prints engineering documents |
| Zero tests | No test file, no runner, no CI, for a deterministic risk engine and ASIL calculator |
| Missing 21434 work products | No cybersecurity goals, claims, CAL, or explicit risk-treatment decisions |
| Missing pro affordances | No command palette, undo/redo, global search, or `aria-live` regions |

## Non-goals

- No change to the Rust backend beyond what icon bundling and new persisted fields require.
- No new AI providers, no change to the streaming or routing model.
- No multi-user, server, or sync features. Tara stays local-first.
- No change to the existing 5×5 risk matrix values or the ISO 26262 ASIL table. Both
  are locked by characterization tests in phase 1 and must not drift.

## Phasing

Dependency-ordered. Each phase is independently shippable.

1. **Foundation** — characterization tests + CI, brand identity, design tokens
2. **Visual overhaul** — rebuild the UI layer on tokens, light theme, density
3. **Standards depth** — cybersecurity goals, claims, CAL, risk treatment, residual risk
4. **Pro-tool UX** — command palette, undo/redo, shortcuts, global search, accessibility

Rationale for the order: tokens must exist before the overhaul or the inconsistency is
merely relocated. Phase 3 adds new screens, so it must follow the design system to
avoid designing them twice. Characterization tests precede phase 3 because phase 3
extends `engine.ts` and `safety.ts` — the tests lock today's correct behavior first.

---

## Phase 1 — Foundation

### 1.1 Characterization tests

Vitest, `jsdom` only where a component test needs it. Pure-logic modules first; these
carry the product's correctness claims.

`src/lib/engine.test.ts`
- All 25 cells of `RISK_MATRIX` via `riskValue(af, impact)`, asserted against a literal
  expected table duplicated in the test (so a source edit fails the test rather than
  silently redefining truth).
- `riskValue` clamping for out-of-range inputs (0, 6, negative, non-integer).
- `impactValue` — maximum across safety/financial/operational/privacy, 0..4 → 1..5 mapping.
- `attackFeasibility` — `max` and `average` methods, including rounding behavior at .5.
- `isRiskAcceptable` boundary: 2 acceptable, 3 not.
- `asilOf` — all 36 S1..S3 × C1..C3 × E1..E4 combinations against a literal expected
  table; plus S0/E0/C0 → `QM` short-circuit and out-of-range clamping.
- `asilRank` ordering QM < A < B < C < D.
- `damageAsil` undefined when no `hara`.
- `threatAsil` — picks the highest ASIL among linked damage scenarios; falls back to all
  asset damage scenarios when no attack path declares a `damageScenarioId`.
- `assetMaxImpact` returns 1 for an asset with no damage scenarios.
- `attackPathRisk` / `threatRisk` composition.
- `summarizeProject` / `projectReadiness` counts on a fixture project.

`src/lib/safety.test.ts`
- `classificationComplete` — false when any of the three rationales is blank or whitespace.
- `eventDefinitionComplete` — every required field.
- `safetyReadiness` — each gate independently blocking; approval blocked while any
  classification is incomplete; approval blocked without an assigned reviewer.
- `safetyFingerprint` — stable across irrelevant edits, changes on any S/E/C or
  acceptance change.
- `legacyHaraCandidates` — derives pending candidates from damage scenarios carrying
  `hara` on a pre-migration project fixture.

`src/lib/evidence.test.ts`
- Prompt and context fingerprint stability and sensitivity.
- Drift detection: accepted content later edited, and accepted content later removed.

`src/lib/reporting.test.ts`
- Publication gates pass/fail per edition.
- Claim source-reference counts.
- Approved report falls back to draft presentation when the analysis fingerprint no
  longer matches the baseline.
- An accepted narrative for one audience is not reused for another.

`src/lib/dfd.test.ts`
- Determinism: the same architecture produces identical findings in identical order
  across repeated runs.
- Rule-pack version stamped on every finding.
- Boundary-crossing detection for flows entering and leaving a trust boundary.

Shared fixtures in `src/lib/__fixtures__/` — a minimal project, and the zonal-gateway
reference project already used by the "Guided reference TARA" feature, so tests exercise
realistic shapes.

Target: every exported function in `engine.ts`, `safety.ts`, `evidence.ts`,
`reporting.ts` and `dfd.ts` has at least one assertion. No coverage percentage gate —
the named cases above are the contract.

### 1.2 CI

`package.json` has no `test` script today; phase 1 adds `"test": "vitest"` alongside
`vitest` and `@vitest/coverage-v8` as dev dependencies.

`.github/workflows/ci.yml`, on push and pull request:
- `npm ci`
- `npx tsc --noEmit`
- `npm test -- --run`
- `npm run build`
- `cargo check --manifest-path src-tauri/Cargo.toml`

Rust and Node caches keyed on lockfiles. Single `ubuntu-latest` job; the Tauri bundle
itself is not built in CI (platform-specific and slow), only `cargo check`.

### 1.3 Type hygiene

Remove `any` from the five files that use it. `icons.tsx` is the bulk (24 occurrences,
all `(p: any)`); replace with a shared `IconProps` type. `ai.ts`, `providers.ts`,
`generation.ts` and `Assistant.tsx` get narrow types or `unknown` with a validating
narrow at the boundary.

### 1.4 Brand identity

**Concept.** An angular shield with a negative-space `T`, constructed on a strict
geometric grid. Chosen over a threat-graph or aperture mark because it stays legible at
16px, reads as both protection and instrumentation, and does not compete with the
diagrammatic language already used inside the Architecture canvas.

**Construction.** 24×24 base grid. The shield is a hexagonal escutcheon: flat top edge,
straight parallel sides, chamfered lower corners meeting at a centered point. The `T` is
knocked out as negative space — a horizontal bar spanning the shield's upper third and a
centered vertical stem descending to the lower chamfer. Drawn as a single filled path
using `fill-rule="evenodd"` rather than strokes, so it scales without stroke-width
compensation and renders identically at every size.

**Files.**
- `brand/tara-mark.svg` — the glyph alone, monochrome, `currentColor`
- `brand/tara-mark-color.svg` — the glyph with the app gradient
- `brand/tara-lockup.svg` — glyph + `TARA` wordmark, for the sidebar
- `brand/tara-lockup-full.svg` — glyph + `TARA` + `AUTOMOTIVE SECURITY WORKBENCH`, for
  the report cover and the window splash
- `brand/tara-icon-1024.png` — the app-icon master: glyph on a rounded-rect field with
  the platform-correct safe-area inset

**Generated icon set.** From the 1024px master via `npx tauri icon brand/tara-icon-1024.png`,
which writes `src-tauri/icons/`: `icon.icns` (macOS), `icon.ico` (Windows), `32x32.png`,
`128x128.png`, `128x128@2x.png`, and the `Square*Logo.png` set for MSIX. Plus, written
manually to `public/`: `favicon.svg`, `favicon.ico`, `apple-touch-icon.png`,
`icon-192.png`, `icon-512.png`, referenced from `index.html`.

**SVG rasterization.** The 1024px master must be produced from the SVG. Preference
order, first available wins: `rsvg-convert`, ImageMagick `magick`, `inkscape`, macOS
`qlmanage -t -s 1024`, or headless Chrome via the browser tooling. The chosen method is
recorded in the brand README so the set is reproducible.

**In-app usage.** `Shell.tsx` replaces `<IconShield />` in `.brand-logo` with the real
mark. `ReportDocument.tsx` replaces its inline shield with the full lockup on the cover.
`index.html` gains the favicon links and an accurate `theme-color` per theme.

### 1.5 Design tokens

New file `src/styles/tokens.css`, imported first by `styles.css`. Every token defined on
bare `:root` (dark, the default), with light-theme overrides in two places so both the
explicit toggle and the OS preference work:

```
:root { /* complete dark palette */ }
:root[data-theme="light"] { /* light overrides */ }
@media (prefers-color-scheme: light) {
  :root:not([data-theme="dark"]) { /* same light overrides */ }
}
```

No color may be defined only inside a media or attribute block.

**Color — semantic, never literal.**

- Surface: `--surface-canvas`, `--surface-sunken`, `--surface-raised`, `--surface-overlay`, `--surface-inset`
- Border: `--border-subtle`, `--border-default`, `--border-strong`, `--border-focus`
- Text: `--text-primary`, `--text-secondary`, `--text-tertiary`, `--text-inverse`, `--text-on-accent`
- Accent: `--accent`, `--accent-hover`, `--accent-active`, `--accent-subtle`, `--accent-border`, `--accent-text`
- Risk ramp, five steps, each with `-fg` / `-bg` / `-border`: `--risk-none-*`, `--risk-low-*`, `--risk-medium-*`, `--risk-high-*`, `--risk-critical-*`
- Status, each with `-fg` / `-bg` / `-border`: `--status-success-*`, `--status-warning-*`, `--status-danger-*`, `--status-info-*`
- STRIDE, six low-saturation hues: `--stride-spoofing`, `--stride-tampering`, `--stride-repudiation`, `--stride-disclosure`, `--stride-dos`, `--stride-elevation`
- ASIL, five steps: `--asil-qm`, `--asil-a`, `--asil-b`, `--asil-c`, `--asil-d`

**Saturation discipline.** The governing rule of the overhaul: chrome desaturates to
graphite and slate; exactly one accent hue carries interactive affordance; the risk ramp
holds the only fully saturated color in the product. Risk is the only thing permitted to
shout. STRIDE and ASIL chips are classification, not severity, and stay low-saturation so
they never read as alarm. This is testable — a lint step asserts no chrome token exceeds
a defined saturation ceiling.

**Type scale.** Nine steps, replacing 31 ad hoc values. Each token carries size,
line-height and letter-spacing:

| Token | Size / line-height | Use |
|---|---|---|
| `--text-2xs` | 11 / 16, +0.04em, uppercase | micro-labels, table column heads |
| `--text-xs` | 12 / 16 | metadata, hints, pill text |
| `--text-sm` | 13 / 20 | dense table body, inspector fields |
| `--text-base` | 14 / 21 | body, form controls |
| `--text-md` | 16 / 24 | card titles, section leads |
| `--text-lg` | 18 / 26 | panel headings |
| `--text-xl` | 22 / 30 | view headings |
| `--text-2xl` | 28 / 36 | page titles |
| `--text-3xl` | 36 / 44 | report cover, splash |

**Fonts.** Inter (variable) and JetBrains Mono, both SIL OFL 1.1, bundled as `.woff2`
under `public/fonts/` with `@font-face` and `font-display: swap`. No network fetch — the
app stays fully offline, which is a stated product property. Mono is reserved for
verbatim identifiers: claim IDs (`C-005`), finding IDs (`AUTO-R-001`), fingerprints,
rule-pack versions, ASIL and CAL codes. License texts ship in `public/fonts/LICENSE`.

**Space.** 4pt grid: `--space-1` 4px through `--space-16` 64px, plus `--space-05` 2px.

**Radius.** Four values replacing 16: `--radius-sm` 4, `--radius-md` 8, `--radius-lg` 12,
`--radius-full` 999.

**Elevation.** `--elev-1` (raised card), `--elev-2` (popover, dropdown), `--elev-3`
(modal). Each is theme-aware — light theme uses tighter, darker-alpha shadows.

**Motion.** `--motion-fast` 120ms, `--motion-base` 180ms, `--motion-slow` 260ms;
`--ease-standard`, `--ease-out`, `--ease-spring`. All wrapped by a
`@media (prefers-reduced-motion: reduce)` block that collapses durations to 0.

**Density.** `[data-density="compact"]` on `<html>` overrides the space scale and control
heights only — never the type scale, so text never shrinks below legibility. Default
comfortable.

**Persistence.** Theme (`dark` | `light` | `system`) and density are stored in
`AiSettings` so they persist through the existing settings file, applied to
`document.documentElement` on boot before first paint.

---

## Phase 2 — Visual overhaul

### 2.1 Stylesheet restructure

`src/styles.css` (1,195 lines, 408 classes) splits into `src/styles/`:

```
tokens.css      design tokens, themes, density, fonts
base.css        reset, element defaults, scrollbars, focus, selection
primitives.css  button, input, select, textarea, toggle, pill, card, modal, tabs, table
layout.css      shell, sidebar, topbar, panels, three-column workbench, responsive
views.css       view-specific composition
report.css      the light report sheet + @media print
```

`styles.css` becomes an import manifest. Every one of the 403 hardcoded color literals
is replaced by a token. A CI lint step fails the build on any hex or `rgb()`/`rgba()`
literal outside `tokens.css`, and on any `font-size` or `border-radius` value not
referencing a token — this is what stops the drift from returning.

The 95 inline `style={{...}}` occurrences are audited: dynamic values driven by data
(progress-bar widths, canvas element positions) stay inline; static styling moves to
classes. `AssetEditor.tsx` (28) and `Library.tsx` (21) carry most of it.

### 2.2 Component primitives

`ui.tsx` (19 exports) is rebuilt against tokens and split into `src/components/ui/` —
one file per primitive, re-exported from an index so existing import sites keep working.
Each primitive gains the states currently missing or inconsistent: hover, active,
focus-visible, disabled, loading, and both themes.

New primitives the overhaul needs: `Tooltip`, `Menu` (for command and row actions),
`Table` (a real one — threat and finding tables are currently hand-rolled per view),
`SegmentedControl` (replacing the ad hoc mode switches in Architecture and Reports),
`Banner`, and `Skeleton`.

### 2.3 Light theme

Every surface, border, text, accent, risk, status, STRIDE and ASIL token gets a light
value meeting WCAG AA contrast (4.5:1 body, 3:1 large text and UI boundaries). The risk
ramp is the hard part — amber and orange must stay distinguishable from each other and
legible on light backgrounds, which the current dark-only values are not. Each risk step
is verified against both canvases.

Report Studio already renders a light document sheet inside the dark shell, so its
`report.css` largely becomes theme-independent once tokenized.

A theme toggle lands in the topbar and in Settings; `theme-color` in `index.html`
updates per theme.

### 2.4 Re-verification

The three QA documents (`design-qa.md`, `report-studio-qa.md`,
`functional-safety-qa.md`) record passing visual comparisons that this overhaul
invalidates. Their interaction and workflow verification remains valid. Each is
re-run against the new visual language and its "Visual review" section rewritten, with
fresh captures into `artifacts/design-qa/`. Both themes and both densities are captured.
A fourth document covers the Command center and Threat library, which have no QA record
today.

---

## Phase 3 — Standards depth

All new state is additive and optional on `Project`, following the established pattern of
`architecture?`, `aiEvidence?`, `reportStudio?` and `functionalSafety?`. Old project
files load unchanged; new structures initialize lazily on first use. No migration step
is required, and this is asserted by a test that loads a pre-phase-3 fixture.

### 3.1 Risk treatment decisions

ISO/SAE 21434 requires an explicit treatment decision per risk. Today treatment is
implicit in whether mitigations exist. New model on `AttackPath`:

```ts
export type RiskTreatmentOption = "avoid" | "reduce" | "share" | "retain";

export interface RiskTreatmentDecision {
  option: RiskTreatmentOption;
  rationale: string;              // mandatory, non-empty
  decidedBy?: string;
  decidedAt?: string;
  residualImpact?: ImpactRating;
  residualFeasibility?: FeasibilityMetrics;
}
```

`residualRisk(path, asset, method)` recomputes through the same `riskValue` matrix using
the residual ratings where present, falling back to the initial ratings. Residual risk
gets its own accept/review/treat decision on the same ≤2 / 3 / ≥4 thresholds.

A decision is incomplete without a rationale. `projectReadiness` gains a treatment-decision
gate, and Report Studio gains a claim covering treatment-decision completeness.

### 3.2 Cybersecurity goals and claims

Clause 9.4 and 9.5 work products, distinct from mitigations — a mitigation is a control,
a goal is a required property, a claim is an argued assertion about the item.

```ts
export interface CybersecurityGoal {
  id: string;
  statement: string;
  securityProperties: SecProp[];
  threatScenarioIds: string[];    // upward traceability
  cal?: Cal;
  owner?: string;
  createdAt: string;
}

export interface CybersecurityClaim {
  id: string;
  statement: string;
  goalId?: string;
  rationale: string;
  status: "draft" | "accepted" | "rejected";
  decidedBy?: string;
  decidedAt?: string;
}

export interface AssuranceState {
  goals: CybersecurityGoal[];
  claims: CybersecurityClaim[];
  updatedAt?: string;
}
```

Added to `Project` as `assurance?: AssuranceState`.

Traceability runs threat scenario → goal → claim → report claim, mirroring how the
functional-safety workbench already traces hazardous event → safety goal. Integrity
checks match the existing safety ones: every high or critical threat scenario should be
covered by a goal; every goal should carry at least one claim; a claim cannot be accepted
without a rationale.

### 3.3 CAL

```ts
export type Cal = "CAL1" | "CAL2" | "CAL3" | "CAL4";
export type AttackVector = "physical" | "local" | "adjacent" | "network";
```

`calOf(impact, vector)` resolves a documented lookup table in the style of ISO/SAE 21434
Annex D, following the precedent already set in this codebase where `RISK_MATRIX` is
labeled "ISO/SAE 21434 style". The table is a named exported constant, rendered in full
in the report alongside the risk matrix and the rating scales, so a reader can audit the
derivation.

**Assumption to confirm before release.** The exact Annex D cell values are transcribed
from the standard and must be verified by an engineer holding a copy of ISO/SAE
21434:2021 before this ships. The table is defined as a single constant specifically so
that verification is a one-place edit, and the characterization test asserts against a
literal duplicate so a correction cannot pass silently. Until confirmed, the UI labels
the derivation "Annex D style" and the report carries the same qualifier, consistent
with the existing risk-matrix wording.

`AttackVector` is derived from an attack path's entry point where the architecture makes
it inferable, and is otherwise engineer-set — never silently guessed.

### 3.4 Surfacing

A new **Assurance** workspace, reached from the sidebar, with three tabs mirroring the
Functional safety workbench: **Goals**, **Claims**, **Treatment**. Built in the phase-2
visual language. Report Studio gains an assurance section and new claims; the Markdown
and JSON exports carry goals, claims, treatment decisions, residual risk and CAL.

---

## Phase 4 — Pro-tool UX

### 4.1 Command palette

`⌘K` / `Ctrl+K`. `src/lib/commands.ts` holds a registry; views contribute contextual
commands on mount and withdraw them on unmount.

Base commands: navigate to each workspace; create, open (fuzzy over project names) and
close a project; add asset, damage scenario, threat scenario, attack path; toggle theme;
toggle density; toggle the assistant; export JSON and Markdown; print the report; open
settings.

Fuzzy matching is a small local subsequence scorer — no dependency. Results group by
category, keyboard-navigable, `aria-activedescendant` on the input with the list as a
`listbox`.

### 4.2 Undo and redo

Every project mutation already funnels through `updateProject(fn)` and
`mutateProject(mutate)` in `store.tsx`. That single choke point is where history is
captured — no call-site changes.

Ring buffer of 50 `structuredClone` snapshots. `⌘Z` / `⌘⇧Z` (`Ctrl` on Windows and
Linux). Rapid successive mutations within 500ms coalesce into one entry so typing does
not flood the stack. The stack clears on project open and close. When focus is inside a
text input, the native undo handles the first step and app-level undo takes over once
the field's own history is exhausted — implemented by not preventing default until the
input reports no further native undo.

A toast confirms what was undone, naming the action.

### 4.3 Global search

`⌘F` opens a project-wide search across items, assets, damage scenarios, threat
scenarios, attack paths, mitigations, architecture elements, flows, hazardous events,
goals and claims. Results are grouped by type and navigate directly to the record with
it selected.

### 4.4 Keyboard shortcuts

`⌘K` palette, `⌘F` search, `⌘S` force save, `⌘Z`/`⌘⇧Z` undo/redo, `⌘1`–`⌘8` workspace
switching, `⌘\` toggle assistant, `?` shortcut reference overlay, `Esc` closes the
topmost overlay. A shortcuts sheet is reachable from the palette and Settings.

### 4.5 Accessibility

- `aria-live="polite"` on the assistant's streaming region, the save indicator and the
  toast host; `aria-live="assertive"` on save errors.
- Focus trap and restore in `Modal`; the palette and search inherit it.
- Roving tabindex on the sidebar nav.
- A skip link to main content.
- Every icon-only control carries an `aria-label`; several currently rely on `title` alone.
- The Architecture canvas gains a keyboard path: elements and flows are reachable in a
  documented order, selectable with `Enter`, and the selected interaction is announced.
- Verified with the existing focus-visible rings against both themes, and by an
  accessibility snapshot in the QA pass.

---

## Testing strategy

Phase 1 establishes Vitest and the characterization suite over the deterministic core.
Every later phase is test-first: phase 3's `residualRisk`, `calOf`, goal and claim
integrity checks, and the treatment-completeness gate each get failing tests before
implementation. Phase 4's fuzzy scorer, command registry, undo coalescing and history
bounds are unit-tested; the store's history behavior is tested through
`updateProject`/`mutateProject` directly rather than through the UI.

Visual and interaction verification stays where it already lives — the QA documents,
re-run per phase 2.4, extended with an Assurance workspace document in phase 3.

CI runs typecheck, tests, the style lint, the web build and `cargo check` on every push.

## Risks

**Overhaul regression.** Rebuilding 408 classes risks breaking layouts the QA documents
proved. Mitigated by keeping class names stable where behavior is unchanged, so diffs are
value-level, and by re-running all three QA documents plus the new one.

**Standards accuracy.** The CAL table is transcribed and needs engineer verification
(§3.3). The risk matrix and ASIL table are locked by phase-1 tests and must not drift.

**Scope.** Four phases is a large body of work. Each is independently shippable, and
phases 3 and 4 can be deferred without leaving phases 1 and 2 incomplete.

## Out of scope, noted for later

Attack-tree visualization, cross-project portfolio comparison, requirement-management
import/export (ReqIF), CVE and vulnerability-feed integration, and multi-user review
workflows. None are needed for the four approved workstreams.
