# Structured mitigations — design

Date: 2026-09-07. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Follows the assessment-worksheet and
project-file-exchange increments.

## 1. Goal

Turn a mitigation from a bare string into a control record an engineer can quote, assign and
track to implementation: a stable reference, a status, an owner, and the attack paths it
addresses. Give the whole project one place to walk the implementation board.

Success: an engineer can answer "which controls are still only proposed, and who owns them?"
without opening a single threat, and a reviewer can cite MT-012 in a meeting.

## 2. Scope

1. **Record.** `ThreatScenario.mitigations` becomes `Mitigation[]`:
   ```ts
   export type MitigationStatus = "proposed" | "planned" | "implemented" | "verified" | "rejected";
   export interface Mitigation {
     id: string;                 // uid("mit")
     title: string;              // the former string
     description?: string;
     status: MitigationStatus;   // migrated strings → "proposed"
     owner?: string;
     /** Attack paths of the same threat this control addresses. Optional; empty means "the threat". */
     attackPathIds?: string[];
   }
   ```
   References get the prefix `MT` (MT-001) through `record-refs.ts`.
2. **Migration.** `ensureProjectMitigations(project)` at the storage boundary wraps every legacy
   string into a record (status "proposed"); no-op when already migrated. Same object back when
   nothing changed.
3. **Editors.** Each mitigation row on the threat card shows its reference, title, an inline
   status select and an owner field; a modal edits title, description, owner and linked attack
   paths. Adding works as today (a title creates a "proposed" record).
4. **Controls view.** Third mode of **Analysis → Risk register**: every mitigation in the project
   with threat, asset, status and owner; status and owner editable inline; search; status filter;
   summary counts; CSV export with references.
5. **Producers.** Catalog templates, AI generation (structured "mitigations" and "draft" kinds),
   architecture-derived threats and attack-knowledge application create records, deduplicated by
   title within a threat.
6. **Consumers.** Search and selection use the record id (the positional `${threat}::mitigation-N`
   scheme is removed). AI evidence links by id, with the string-equality fallback kept for
   evidence recorded before this change. Reports print status and owner and the implemented
   count. The baseline comparison diffs mitigations by id automatically.
7. **Readiness stays continuous.** A threat counts as treated when it has at least one mitigation
   whose status is not `rejected`. Implemented/verified counts are informational.

### Non-goals

- A project-wide reusable controls registry (one control shared by several threats).
- Linking test evidence to individual mitigations (evidence links threats today; unchanged).
- A verified-only readiness or report gate.
- Changing the catalog template data (strings stay; they are converted when instantiated).

## 3. Modules

- `src/lib/types.ts` — `MitigationStatus`, `Mitigation`; `ThreatScenario.mitigations: Mitigation[]`;
  `RecordRefPrefix` gains `"MT"`; `ProjectSummary` gains `implementedMitigationCount`.
- `src/lib/mitigations.ts` (new, pure):
  - `MITIGATION_STATUSES: MitigationStatus[]` in workflow order and `MITIGATION_STATUS_LABELS`.
  - `newMitigation(partial): Mitigation` (`uid("mit")`, status "proposed").
  - `mitigationsFromTitles(titles: string[]): Mitigation[]` — trims, drops blanks, dedupes by
    case-insensitive title.
  - `mergeMitigationTitles(existing: Mitigation[], titles: string[]): Mitigation[]` — appends
    records for titles not already present (case-insensitive), keeps existing records untouched.
  - `activeMitigations(threat)` — status ≠ rejected. `isImplemented(m)` — implemented | verified.
  - `ensureProjectMitigations(project): Project` — the migration.
  - `mitigationEvidenceEntity(m)` — `{ title, description }`, the part of a record whose change
    means the AI-generated content was edited (status/owner changes are not edits).
- `src/lib/record-refs.ts` — `"MT"` prefix; walk `threat.mitigations` after the threat's paths.
- `src/lib/engine.ts` — `summarizeProject` counts `implementedMitigationCount`; `projectReadiness`
  uses `activeMitigations`; `newThreat` unchanged in shape (its partial now carries records);
  Markdown report prints `- [MT-001] title — Status · owner`.
- `src/lib/reporting.ts` — `treatmentState` "covered" uses `activeMitigations`;
  `highWithoutTreatment` likewise; priority rows carry `implementedMitigationCount`.
- `src/lib/search.ts` — mitigation hit `id = mitigation.id`, `ref` from the map.
- `src/lib/store.tsx` — `ensureProtectedProjectState` calls `ensureProjectMitigations` before
  `withRecordRefs`; selection docs updated; `resolveAssetRecordSelection` unchanged.
- `src/components/builder/AssetEditor.tsx` — remove `mitigationSelectionIndex` and
  `mitigationRemovalSelection`; `reconcileRecordSelection` checks mitigation ids; rows and
  `MitigationModal` with pure `buildMitigationRecord(initial, draft)`.
- `src/lib/generation.ts` — "mitigations" kind inserts `mergeMitigationTitles`; evidence refs carry
  `id`; "draft" kind converts drafted titles.
- `src/lib/evidence.ts` — `linkedEntity` for mitigation: by `ref.id` when present (returns
  `mitigationEvidenceEntity`), else legacy title match returning the title string so old
  fingerprints keep matching.
- `src/lib/catalog.ts`, `src/lib/architecture-threats.ts`, `src/lib/continuous-operations.ts` —
  construct records via `mitigationsFromTitles` / `mergeMitigationTitles`.
- `src/lib/controls-register.ts` (new, pure) + `src/components/builder/ControlsRegister.tsx` (new)
  + `RiskRegister.tsx` third mode "Controls".
- `src/lib/assessment-diff.ts` — labels for `attackPathIds` ("Linked attack paths").
- `src/components/ReportDocument.tsx` — threat line shows "N mitigations · k implemented";
  engineering edition lists mitigations (ref · title · status · owner) under each threat.
- `src/lib/__fixtures__/project.ts` — `makeMitigation` builder; all test fixtures updated.

## 4. Controls view

`buildControlsRegister(project, method)` returns one row per mitigation:
`{ id, ref, title, status, owner, description, threatId, threatRef, threatTitle, assetName,
itemName, risk (threat risk or null), linkedPaths (count), target (SearchHit to the mitigation) }`
ordered by status (proposed, planned, implemented, verified, rejected) then risk desc then title.
`filterControlsRegister(rows, query, status)`; `controlsRegisterCsv(rows)` with the same quoting
and formula neutralisation as the risk register.

The component shows summary counts per status, a search box, a status select, the table, and
"Export visible CSV". Status and owner cells are editable: a change calls `app.mutateProject`
with label "Update mitigation status" / "Update mitigation owner". This is deliberate and
documented: implementation tracking is engineering bookkeeping, not risk evidence, so editing it
in a list is the daily workflow; risk values in the register stay read-only.

## 5. Migration and one-time effects

- Detection: any element of `threat.mitigations` that is a string. Records already in the new
  shape are untouched (a partial record missing `status` gets "proposed").
- The migration rewrites `project.items`, so `reportFingerprint` changes for every project with
  mitigations: previously approved reports are demoted to "needs review" once, as the
  calculation-model-v2 change did. Baselines sealed before the migration show "Mitigations"
  changed on every threat in the first comparison after it. Both are stated in the artifacts
  README and the product doc.
- Catalog template strings are unchanged; `pre-phase-3-project.json` (string mitigations) is the
  migration fixture.

## 6. Compatibility

- Rust storage validates only id/name/items and stores opaque JSON; no Rust change.
- Import (project file exchange) runs `ensureProtectedProjectState`, so a file with string
  mitigations imports correctly.
- AI evidence recorded before this change (refs without `id`) keeps resolving by title.
- Undo/redo snapshots carry the records like any other analytical state.

## 7. Testing

- `mitigations.test.ts`: factory, titles → records dedupe, merge keeps existing ids, migration on
  the pre-phase-3 fixture (every string becomes a record with status proposed, ids unique,
  same-object when already migrated, partial records repaired), evidence entity shape.
- `record-refs.test.ts`: MT numbering after AP within a threat; legacy map missing MT counter.
- `engine.test.ts` / `reporting.test.ts`: treated semantics with rejected-only mitigations;
  implemented counts; Markdown lines.
- `search.test.ts`: mitigation hit ids are record ids; ref present.
- `evidence.test.ts`: id-based drift (title edit → edited; status change → still accepted);
  legacy ref without id still accepted when title present, removed when absent.
- `generation.test.ts` (or wherever `applyGeneratedItems` is tested): inserted records, dedupe by
  title, evidence ref carries id.
- `catalog.test.ts`, `architecture-threats.test.ts`, `continuous-operations.test.ts`: records
  produced, merge by title.
- `AssetEditor.test.tsx`: `buildMitigationRecord`; rows render ref/status/owner; removal clears a
  matching selection; `reconcileRecordSelection` by id.
- `controls-register.test.ts`: rows, ordering, filter, CSV; `ControlsRegister` static render.
- `ReportDocument.test.tsx`: implemented count and mitigation list in the engineering edition.
- `assessment-changes.test.ts`: a status change on one mitigation shows as a per-record field
  change, not a whole-list blob.
- Gates and a browser walkthrough with screenshots under `artifacts/structured-mitigations-2026-09-07/`.
