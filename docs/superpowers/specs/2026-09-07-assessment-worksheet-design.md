# Assessment worksheet — design

Date: 2026-09-07. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`).

## 1. Goal

Cut the time between looking at an attack path and having a defensible, reviewable rating on it.
Today one rating costs about nine interactions through a modal, no rating carries a justification,
and no record has an identifier a reviewer can say out loud. This increment fixes those three
things in the existing Analysis workspace and repairs two silent data-loss bugs in the same editor.

Success is measured the way the product direction already states: clicks to record a rating,
time to find unjustified or incomplete paths, and traceability from an export back to the record.

## 2. Scope

1. **Editor data-loss fixes.** Saving the threat-scenario modal drops `status`, `justification`,
   `attackMethod` and `architectureSource`; saving the attack-path modal drops `treatment`
   (`src/components/builder/AssetEditor.tsx`, `ThreatModal.save` and `PathModal.save`). Both
   modals — and `DamageModal` for symmetry — spread the record being edited before overriding the
   fields they own. Regression tests pin every dropped field.
2. **Record references.** Every item, asset, damage scenario, threat scenario and attack path gets
   a short, stable, human-readable reference (`IT-001`, `AS-001`, `DS-001`, `TS-001`, `AP-001`)
   shown wherever the record is named: editor rows, item editor, risk register, CSV export, both
   report formats and global search.
3. **Rating rationale.** A damage scenario gets an optional impact rationale; an attack path gets
   an optional feasibility rationale. Editable in the existing modals, visible on the rows, exported
   in the CSV, printed in both reports, filterable in the register. Never a readiness gate.
4. **Inline feasibility editing.** The five feasibility metrics on each attack-path row become
   editable in place, so one metric changes with one click and the risk pill updates immediately.

### Non-goals

- Editable or user-defined reference numbering (system-assigned only; future).
- Rationale per impact category or per feasibility metric (one text per rating group; future).
- Structured mitigations/controls, configurable risk matrix, project import — separate increments.
- The risk register stays a read-only projection (deliberate, per the product direction).

## 3. Data model (`src/lib/types.ts`)

```ts
export type RecordRefPrefix = "IT" | "AS" | "DS" | "TS" | "AP";

/** Project-scoped display references, kept beside the records rather than on them. */
export interface RecordRefState {
  schemaVersion: 1;
  /** Next sequence number per prefix. Never decremented; deleted numbers are never reused. */
  next: Record<RecordRefPrefix, number>;
  /** Record id -> reference, e.g. "atk_mf3k…" -> "AP-007". Pruned to records that still exist. */
  byId: Record<string, string>;
}

interface Project { /* … */ recordRefs?: RecordRefState; }
interface DamageScenario { /* … */ impactRationale?: string; }
interface AttackPath { /* … */ feasibilityRationale?: string; }
```

**Why references live in a map and not on the records.** `reportFingerprint` (`src/lib/reporting.ts`)
hashes `project.items` wholesale and the baseline comparison (`src/lib/assessment-changes.ts`)
walks the records. A field on every record would (a) change the fingerprint of every existing
project on first open and demote every approved report, and (b) list "Reference: Not recorded →
AP-001" for every record against every existing baseline. A sibling map is outside both by
construction, needs no change in any factory or catalog/AI/canvas creation path, and is trivially
pruned. The cost is a lookup, `recordRef(project, id)`, at display sites.

Rationale, by contrast, *is* assessment evidence: it deliberately changes the report fingerprint
(a rewritten justification must demote an approved report) and appears in the baseline field
comparison as "Impact rationale" / "Feasibility rationale" with no extra code, because
`assessmentFieldChanges` already walks every field.

## 4. Record references — `src/lib/record-refs.ts`

- `withRecordRefs(project): Project` — pure. Returns the same object when every record already has
  a reference and no stale entries exist; otherwise a shallow copy with an updated `recordRefs`.
  Assignment order is document order (items, then each item's assets, then each asset's damage
  scenarios, threat scenarios and their attack paths), so a pre-existing project reads top-down.
  Missing `recordRefs` is initialised with counters at 1 before assigning.
- `recordRef(project, id): string | undefined` — lookup for display sites.
- `formatRecordRef(prefix, n)` — zero-padded to three digits (`AP-007`, `AP-1234` beyond 999).
- `parseRecordRefQuery(query)` — normalises a user query such as `ap7`, `AP-7`, `ap-007` to a
  comparable form for search; returns `null` when the query does not look like a reference.

**Choke points.** Two, both already existing:

1. Storage boundary: `ensureProtectedProjectState` (`src/lib/store.tsx`) gains `withRecordRefs`, so
   every project — legacy, browser-preview or fresh — has complete references before the UI sees it.
2. Mutation boundary: `createProjectMutators.updateProject` applies `withRecordRefs` to the result of
   the caller's function before `applyCurrent`/`scheduleSave`. Every analytical edit (editor modals,
   catalog insertion, AI generation, canvas commands, command palette) already goes through it, and
   nothing outside the store calls `updateProject`. Undo/redo restore snapshots that already carry
   their own `recordRefs`, but `restoreWithProtectedState` (`src/lib/store.tsx`) treats the counters
   (`recordRefs.next`) as protected state, the same way it treats governance and continuous
   assurance: it takes the per-prefix max of the snapshot's and the current project's counters. So
   undo still drops the mapping — the created record is gone, and its id has no reference again —
   but the counter that minted its number does not roll back, and that number is never reused by a
   later create even after the undo.

**Guarantees.** A reference never changes once assigned. A number is never reused after deletion
(counters only grow). References are unique per project. Baseline snapshots taken after this
change carry their own map, so a removed record in the baseline comparison is labelled with the
reference it had.

**Display.** A `RecordRef` pill (`<code class="record-ref">`) precedes the title in: damage rows,
threat card heads, attack-path rows, the asset header (AssetEditor), the item header and asset
cards (ItemEditor), register rows (path or threat reference, with the threat reference on the
second line), the global search option, both report formats, and the register CSV ("Record ref",
"Threat ref" columns). Register search also matches references.

**Global search.** `SearchHit` gains optional `ref`. `rankSearchHits` adds a first tier: when
`parseRecordRefQuery` recognises the query, hits whose reference starts with it come first, in
reference order; the existing label and label+context tiers follow unchanged. `GlobalSearch`
renders the reference as a small code chip before the label when present.

## 5. Rating rationale

- `DamageModal` gains a "Impact rationale" text area under the four impact selects with the hint
  "Why these ratings? Reviewers read this." `PathModal` gains "Feasibility rationale" under the
  metric grid with the equivalent hint. Both optional; both trimmed on save, and an empty string is
  stored as `undefined` so a blank never differs from absent.
- Rows: a damage row and an attack-path row show the rationale as a muted line when present, and a
  small warning-toned "No rationale" pill when absent. The threat card head shows nothing extra.
- Register: `RiskRegisterRow` gains `rationaleGaps: ("impact" | "feasibility")[]`. Feasibility is
  missing when the path has no trimmed rationale; impact is missing only when the path is linked to
  a specific damage scenario without a trimmed rationale (with max-impact basis the responsibility
  sits on each damage scenario, which the asset editor already flags). The Initial column shows a
  small "No rationale" note under the pill when any gap exists. A toolbar checkbox "Needs rationale"
  filters to rows with gaps; `filterRiskRegister` gains a boolean parameter for it.
- CSV: "Feasibility rationale" and "Impact rationale" columns (linked damage scenario's rationale, or
  blank for max-impact basis), through the same quoting/formula-neutralising cell function.
- Reports: see §7.
- Readiness, report publication gates and `assessmentGap` are unchanged. Missing rationale is
  surfaced, never enforced.
- AI generation and catalog templates do not populate rationale in this increment; a template's
  rating is the template author's, and a generated one is recorded in the evidence ledger already.

## 6. Inline feasibility editing

- Each attack-path row in `AssetEditor` renders `FeasGrid` with `editable` and an `onChange` that
  mutates the path in place with the label "Rate attack feasibility". The 500 ms history coalescing
  on same-label pushes means rapid successive changes to one path collapse into one undo entry.
- `FeasGrid` gains an optional `ariaLabelPrefix` so each select is announced as
  "<metric label> — <path title>"; the modal passes none and keeps today's labels.
- The path modal is unchanged apart from the rationale field; it remains the place to edit title,
  description, vector, damage link and rationale.
- The risk pill, the AF/risk text, the register, readiness and the analysis pulse all derive from
  the project and update without further work.

## 7. Reports

**Markdown (`generateReport`, `src/lib/engine.ts`).** Positional numbers (`| 1 |`, `T1:`,
`1. title`) become references. The damage table gains a "Rationale" column; the attack-path table
gains a "Rationale" column. Threat headings read `**TS-003: title**`.

**Report Studio (`src/components/ReportDocument.tsx`).** The engineering edition's per-asset block
gains two tables so the edition finally shows what its purpose line promises ("attack paths,
feasibility and control coverage"):

- Damage scenarios: Ref · Scenario · S/F/O/P · Impact · Rationale.
- Per threat, attack paths: Ref · Attack path · Vector · ET/SE/KI/WO/EQ · AF · Impact · Risk ·
  Rationale.

Threat lines and the treatment table show references before titles. Other editions are unchanged.
Table styling reuses the existing report table rules in `src/styles/report.css`.

## 8. Baseline comparison and evidence

- `AssessmentChange` gains optional `ref`, resolved from the live project for added/changed records
  and from `baseline.snapshot.recordRefs` for removed ones. `AssessmentChanges` shows it as the same
  chip. Comparison logic itself is unchanged; `recordRefs` is not a compared group.
- `assessment-diff` `FIELD_LABELS` gains `impactRationale: "Impact rationale"` and
  `feasibilityRationale: "Feasibility rationale"` (the automatic label would already produce these;
  pinning them keeps the wording stable).

## 9. Compatibility

- Projects saved before this change open unchanged except for the added `recordRefs` map, which is
  written on the next save. No record is rewritten. The Rust storage layer validates only id, name
  and items and stores the document as opaque JSON, so no backend change is needed.
- `src/lib/__fixtures__/pre-phase-3-project.json` must still load; the migration test asserts the
  map is complete and deterministic for it.
- Report fingerprints of existing projects are unaffected by references; they change only when an
  engineer writes or edits a rationale, which is the intended semantics.

## 10. Testing

Unit (Vitest, existing node environment):

- `record-refs.test.ts`: assignment order, zero padding, idempotence (same object returned),
  non-reuse after deletion, pruning, initialisation from a project with no map, uniqueness,
  `parseRecordRefQuery` cases, and the pre-phase-3 fixture.
- `store.test.ts`: `updateProject` result carries references for records created by the mutation;
  undo restores the previous map.
- `AssetEditor.test.tsx`: the three modal save functions preserve every field of the edited record
  (extract the record-building step into pure `buildThreatRecord`, `buildPathRecord`,
  `buildDamageRecord` helpers so the assertion needs no DOM, following the file's existing pattern).
- `risk-register.test.ts`: `rationaleGaps` for linked and max-impact rows, the "Needs rationale"
  filter, reference columns and search on references, CSV columns.
- `search.test.ts`: reference tier ordering and `ref` on hits.
- `engine.test.ts` / `reporting.test.ts` / `ReportDocument.test.tsx`: references and rationale in
  the Markdown tables and the engineering edition tables; other editions unchanged.
- `assessment-changes.test.ts`: `ref` on added, changed and removed changes.

Gates before merge: `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`, `npm run build`,
plus a browser check of the reference TARA (rate a metric inline, add a rationale, filter the
register, export CSV) with screenshots under `artifacts/assessment-worksheet-2026-09-07/`.

## 11. Files touched

`src/lib/types.ts`, `src/lib/record-refs.ts` (new), `src/lib/store.tsx`, `src/lib/search.ts`,
`src/lib/risk-register.ts`, `src/lib/assessment-changes.ts`, `src/lib/assessment-diff.ts`,
`src/lib/engine.ts` (report only), `src/components/builder/AssetEditor.tsx`,
`src/components/builder/ItemEditor.tsx`, `src/components/builder/RiskRegister.tsx`,
`src/components/builder/AssessmentChanges.tsx`, `src/components/overlay/GlobalSearch.tsx`,
`src/components/ReportDocument.tsx`, `src/components/ui/pill.tsx` (RecordRef), `src/styles/views.css`,
`src/styles/report.css`, and the matching tests.
