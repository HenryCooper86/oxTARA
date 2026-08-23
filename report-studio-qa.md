# Report Studio QA

## Visual review (Phase 2 re-verification, 2026-08-23)

Captured via headless Chrome + CDP against the reference project ("Zonal Gateway Reference
TARA"), 1920x936, dark and light. Two verification gaps this phase left open -- both closed
this pass, detailed below.

- Report Studio tab, dark, 1920×936: `artifacts/design-qa/report-studio-dark.png`
- Report Studio tab, light, 1920×936: `artifacts/design-qa/report-studio-light.png`
- Risk matrix tab, dark, 1920×936: `artifacts/design-qa/report-studio-risk-matrix-dark.png`
- Risk matrix tab, light, 1920×936: `artifacts/design-qa/report-studio-risk-matrix-light.png`
- HARA table rendered with real content, dark, 1920×936: `artifacts/design-qa/report-safety-table-gap1-dark.png`
- AI narrative provenance rendered with deliberately long content, dark, 1920×936: `artifacts/design-qa/report-narrative-provenance-gap1-dark.png`
- Live `Page.printToPDF` of the driven app (Report Studio tab, reference project) — print media, not a viewport breakpoint: `artifacts/design-qa/report-print-preview.pdf` (5 pages)

### General visual pass

The three-panel production workspace (claim rail, document canvas, trace inspector) renders
correctly in both themes: the dark cover sheet stays visually distinct from the white paper
body underneath it in both dark and light UI theme (the report document itself does not
re-theme -- it is always a light printed page, by design, and that held). Status, baseline,
edition, claim references and the analysis-fingerprint panel stay legible and don't compete
with the document. Report claims C-001 through C-007+ list correctly in the left rail; the
trace inspector's evidence-reference and AI-narrative-review sections render without layout
breakage in either theme.

### Gap 1 -- the two never-exercised truncation sites

Task 7 re-typeset the report onto a print scale and named two sites it could not exercise with
real long content: `.report-safety-table code` (0 HARA events in the reference project) and
`.report-narrative-provenance code` (no AI narrative drafted). Both remained open through Task
11's fix. This pass closes both.

**How the content was produced.** The reference project ships with no hazardous events and no
drafted narrative, and the offline built-in provider always yields the same short strings
(`"Automotive threat knowledge base"`), so neither site could be stress-tested through the UI
alone. Per the task brief's explicit allowance, I seeded the running app's `localStorage`
(`tara-agent.projects.v1`, browser/web-fallback persistence mode) over CDP with:
- one `functionalSafety.hazardousEvent` (S3/E4/C3, ASIL D, linked safety goal, `accepted`
  decision) -- the content shape here (`S{n} . E{n} . C{n}`) is fixed by the type system
  (severity S0-S3, exposure E0-E4, controllability C0-C3 are all single-digit enums --
  `src/lib/types.ts:107-109`), so it can never actually be "long"; the gap was that the table
  had *never rendered at all*, not that its content might overflow.
- one `reportStudio.narrative` draft whose `provider.model` is a deliberately long, fabricated
  91-character string (`openrouter/anthropic/claude-3.7-sonnet-thinking-2025-06-20-extended-
  context-preview-build-7`) -- chosen to be far longer than anything the real offline provider
  or any real model identifier would produce, to genuinely stress the ellipsis mechanism rather
  than merely exercise it.

The page was reloaded, the project reopened through the UI, and both sites were then measured
live via `getBoundingClientRect`/`scrollWidth`/`clientWidth` and screenshotted.

**Site 1 -- `.report-safety-table code`.** Now renders (1 row, "Unintended braking torque
during highway merge"). Measured content `"S3 . E4 . C3"` at **50.4px**, inside a `td` of
**80px** (the `th:nth-child(2)` column width) with 8px padding each side (64px available
content width) -- **13.6px of real, live-measured slack (~21%)**, exactly matching Task 11's
prior font-measurement prediction, now confirmed by direct observation rather than inference.
Also confirmed in the printed PDF (page 5, "HARA and cybersecurity interface" section):
legible, single line, no overflow. **No truncation.**

**Site 2 -- `.report-narrative-provenance code`.** Rendered the 91-character fabricated model
string. Measured `clientWidth: 233px`, `scrollWidth: 437px` -- the text is **204px wider than
its box**. The element has `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`
(confirmed via computed style), so the display is visually shortened with an ellipsis -- this is
the intended, designed-for fallback for this site (unlike site 1, this selector has always had
the ellipsis pair). Critically, the box itself does **not** grow, spill into the pill or the
provider-name span next to it, or otherwise break the layout -- confirmed both by the DOM
measurement (`clientWidth` stays fixed at 233px) and by direct visual inspection of the
screenshot in both dark and light theme. **This is graceful degradation working as designed,
not a truncation defect.** No claim ID or fingerprint is lost from the underlying data -- only
the on-screen display of one long value is shortened, exactly as the ellipsis mechanism is
meant to do.

**Net for Gap 1: nothing truncated in a way that constitutes a defect.** Site 1 fits with
comfortable, now-observed margin. Site 2's ellipsis works correctly and contains its overflow.

### Gap 2 -- the risk matrix, unseen since Task 5/Task 11

**Correction to the task framing, found while investigating:** the task brief describes this as
"Task 5 changed `.matrix-cell`'s border ... to an opaque `--border-subtle`". That is accurate
for the literal `.matrix-cell` selector, but that selector (`src/styles/views.css:104`, along
with its siblings `.matrix` and `.matrix-label`) **is dead CSS** -- `git log --all -p -S
"matrix-cell" -- '*.tsx'` returns zero hits; no component in this codebase has ever rendered a
`className="matrix-cell"` element. Task 11's own report independently noted it "did not appear
on screen in this reference project" for the same reason.

The risk matrix a user actually sees is `.report-matrix-cell` (`src/views/Reports.tsx:384`,
Report Studio -> Risk matrix tab), styled in `src/styles/report.css`. Its border token is
`--diagram-matrix-border`, not `--border-subtle` -- and that token is **still a translucent
overlay**, not opaque: `rgba(255, 255, 255, 0.06)` in dark, `rgba(16, 22, 30, 0.08)` in light
(`src/styles/tokens.css:145` and `:442`). So the specific characteristic the task brief
describes ("apparent brightness varies per risk-cell fill") is structurally still true of the
*live* matrix's border today -- it just was never actually opaque-ized, because the token that
carries it was never `--border-subtle` to begin with. This is worth a design glance, not
something I'm fixing here.

**What it looks like, directly observed in both captures:**
- **Dark** (`report-studio-risk-matrix-dark.png`): 25 cells in a clear ascending gradient --
  slate-gray (none) -> dim green (low) -> olive/amber (medium) -> burnt orange (high) -> dark
  magenta-red (critical). Populated cells (2, 3, 1 counts) are bold and legible in
  near-white text; empty cells show an em-dash. Every cell's border is visible as a thin,
  consistent outline against its neighbors and against the panel background -- I did not find a
  cell where the hairline became invisible or, conversely, stood out as a bright seam.
- **Light** (`report-studio-risk-matrix-light.png`): the same 25-cell gradient in pale tints --
  pale green (none/low) -> pale khaki/tan (medium) -> pale coral (high) -> pale pink-red
  (critical). Text is dark ink on every fill and stays clearly legible (matches Task 11's
  contrast work: light heat-bg alpha was tuned to 0.14-0.19 specifically so the 7px uppercase
  cell label clears 4.5:1 on every band). Cell borders are visible throughout, slightly more
  subdued than dark theme's but not absent on any cell.

**Judgment: the matrix still reads clearly as a heatmap in both themes.** The severity ramp is
immediately legible at a glance in both captures; the still-translucent border is a genuine,
narrow inconsistency with the task's border narrative but was not visually disruptive in
either capture at this viewport and data set.

## Interaction verification

- Switched among Report Studio, Risk matrix and AI evidence views.
- Switched from Engineering TARA to the Assurance evidence pack and verified the assurance section appeared.
- Selected claim `C-005` and verified its deterministic statement and architecture evidence reference appeared in the inspector.
- Generated an offline narrative with Tara's built-in intelligence and verified provider provenance, evidence references and declared gaps.
- Accepted the narrative and verified it entered the report only after the engineer decision.
- Moved a report from Draft → In review → Approved and verified the analysis fingerprint became the approved baseline.
- Added the reviewer gate, created revision R2, assigned a review board, approved it and verified report controls locked afterward.
- Verified an accepted narrative for one audience is not silently reused for another audience.
- Verified approved live reports fall back to a draft presentation when the analysis fingerprint no longer matches the baseline.
- Verified Markdown/JSON export paths remain available and print-specific A4/PDF styles isolate the report document.

## Iteration history

1. Fixed singular/plural wording in deterministic narratives and risk decisions.
2. Corrected the approval-note control so it uses Tara's dark textarea styling.
3. Removed decorative CSS artwork from the cover and retained the existing icon system.
4. Added a mandatory accountable reviewer before approval and locked report-changing controls on approved baselines.
5. Rebuilt, recaptured and repeated the core workflow checks. No P0, P1 or P2 issues remain for this reporting foundation.
6. Phase 2 visual overhaul (2026-08-23): stylesheet, typefaces, print type scale and light theme changed underneath this workspace. Interaction verification above stays valid -- no workflow changed. The visual-review section above was replaced with a fresh capture in both themes and closes the two truncation-risk gaps (`.report-safety-table code`, `.report-narrative-provenance code`) and the unverified risk-matrix heatmap that Phase 2's own tasks left open; see that section for detail.

final result: passed
