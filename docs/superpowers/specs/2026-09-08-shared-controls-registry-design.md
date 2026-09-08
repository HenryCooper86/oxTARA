# Shared controls registry — design

Date: 2026-09-08. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Follows the structured-mitigations and
configurable-risk-model increments; delivers what structured mitigations deferred.

## 1. Goal

Make a cybersecurity control a project-wide record that several threats link to, so "Signed
firmware updates" exists once, is tracked once (status, owner) and is quoted once (MT-004), while
each threat still says which of its attack paths the control addresses.

Success: an engineer changes a control's status in one place and every threat that relies on it,
the Controls view, readiness, the report and the baseline comparison agree; adding a control to a
second threat is a pick, not a retype; a reviewer sees one row per control with the threats it
covers.

## 2. Scope

1. **Record.**
   ```ts
   export type ControlStatus = "proposed" | "planned" | "implemented" | "verified" | "rejected";
   export interface Control {
     id: string;                 // migrated records keep their mitigation id; new ones uid("ctl")
     title: string;
     description?: string;
     status: ControlStatus;      // one status per control, project-wide
     owner?: string;
   }
   /** A threat's use of a control. Empty/absent attackPathIds means "the whole threat". */
   export interface ControlLink { controlId: string; attackPathIds?: string[] }
   ```
   `project.controls: Control[]` (the registry) and `ThreatScenario.controlLinks: ControlLink[]`.
   `ThreatScenario.mitigations` is removed from the type; the migration converts it. The
   `Mitigation`/`MitigationStatus` types, `MITIGATION_*` constants and `src/lib/mitigations.ts`
   are renamed to `Control`/`ControlStatus`, `CONTROL_*` and `src/lib/controls.ts` — a link on a
   threat is not a mitigation record any more and the old name would mislead. The MT reference
   prefix and existing MT numbers are kept.
2. **Migration** `ensureProjectControls(project)` at the storage boundary (after
   `ensureProjectMitigations`, which still repairs legacy strings; before `withRecordRefs`).
   Runs when any threat still carries `mitigations`. For every record, in item → asset → threat
   order: the first record with a given normalised title (`normalizeControlTitle`, existing
   trim/case rule) becomes the control and keeps its id; later records with the same title are
   merged into it and their ids retired. Every threat gets one link per distinct control with the
   record's `attackPathIds`. Merge rules: status = the least advanced non-rejected status
   (proposed < planned < implemented < verified); rejected only when all merged records were
   rejected; description and owner = first non-empty. `project.aiEvidence` references whose
   mitigation id was retired are remapped to the surviving control id. `recordRefs.byId` entries
   for retired ids are deleted (numbers are never reused). Returns the same object when nothing
   changed. Every load also repairs: links to missing controls dropped, duplicate links per threat
   collapsed, `attackPathIds` pruned to the threat's paths, invalid status → "proposed",
   `project.controls` defaulted to `[]`.
3. **Resolution.** `controlsOf(project, threat): ResolvedControl[]` where
   `ResolvedControl = { control: Control; link: ControlLink }` in link order, skipping links whose
   control is missing; `activeControls(project, threat)` (status ≠ rejected);
   `isImplemented(control)`; `linkedAttackPathIds(threat, link)`; `controlUsage(project)`:
   `Map<controlId, { threatIds: string[] }>`. Every former reader of `threat.mitigations` uses
   these; no consumer indexes `project.controls` by hand.
4. **Producers.** `linkControlsByTitle(project, threat, titles): { project; created: number;
   linked: number }` — for each title, reuse the control with the same normalised title anywhere
   in the registry, else create a proposed one; add a link when the threat has none. Catalog
   templates, AI generation ("mitigations" and "draft" kinds), architecture-derived threats and
   attack-knowledge application all go through it. Evidence refs for generated controls carry the
   control id.
5. **Threat card** (`AssetEditor.tsx`). "Add control": a text input with a suggestion list of
   registry controls matching the typed text (reference · title · status, excluding controls
   already linked to this threat); choosing one links it, pressing Enter/Add on an unmatched title
   creates and links a new proposed control. Each row: reference, title, status select, owner
   field (edits the shared control; the row shows "shared · N threats" when the control is linked
   to other threats), pencil → modal editing title, description, owner (control) and this threat's
   linked attack paths (link), and remove = unlink. Removing a threat or asset only removes
   links; controls stay in the registry.
6. **Controls view** (`ControlsRegister.tsx`, `controls-register.ts`). One row per control
   (linked or not), sorted as today; columns add **Threats** (linked threat references as jump
   links; "Unlinked" when none). Actions: "New control" (creates an unlinked proposed control),
   inline status/owner (unchanged), **Merge into…** (a select of other controls; moves the source's
   links to the target, dropping duplicates per threat, applies the migration status rule, retires
   the source; label "Merge control"), **Delete** (direct when unlinked; otherwise a confirm
   naming the N threats, then unlinks and deletes; label "Delete control"). CSV gains a "Threats"
   column (references joined with "; ").
7. **Consumers.** Readiness: a threat is treated when `activeControls` is non-empty;
   `ProjectSummary.controlCount` / `implementedControlCount` count distinct registry controls
   (renamed from `mitigationCount` / `implementedMitigationCount`). Search: one hit per control
   (`kind: "control"`, id = control id, context = linked threat references or "Unlinked"),
   navigating to the Controls view row. Evidence: `linkedEntity` resolves a control by id; the
   legacy title fallback is kept. Reports: per-threat control lines as today via `controlsOf`;
   the engineering edition adds a **Controls** appendix table (reference, title, status, owner,
   threats). Baseline comparison: the threat group "Threat and controls" diffs links
   (`controlId`, `attackPathIds`); a new record kind "control" (one per registry control, target =
   its search hit) diffs title, description, status, owner, so a shared status change appears
   once. Continuous operations and the library view read through `controlsOf`.

### Non-goals

- A cross-project or organisation-wide control library (export/import carries the registry).
- Linking test evidence to individual controls; a verified-only readiness gate.
- Control categories (preventive/detective) or cost/effort fields.
- Changing catalog template data (strings stay; they are resolved on instantiation).

## 3. Modules

- `src/lib/types.ts` — `Control`, `ControlStatus`, `ControlLink`; `Project.controls`;
  `ThreatScenario.controlLinks`; `ProjectSummary.controlCount` / `implementedControlCount`;
  search kind `"control"`.
- `src/lib/controls.ts` (renamed from `mitigations.ts`) — statuses and labels, `newControl`,
  `normalizeControlTitle`, `controlsOf`, `activeControls`, `isImplemented`, `linkedAttackPathIds`,
  `controlUsage`, `linkControlsByTitle`, `mergeControls(project, sourceId, targetId)`,
  `deleteControl(project, id)`, `unlinkControl(threat, id)`, `mergedStatus(statuses)`,
  `ensureProjectMitigations` (legacy strings → records, unchanged) and `ensureProjectControls`.
- `src/lib/record-refs.ts` — MT walk over `project.controls` in array order (after the item walk).
- `src/lib/search.ts` — control hits; `src/lib/store.tsx` — boundary order, selection docs,
  navigation of a control hit to the Controls view (register mode "controls", row highlighted).
- `src/lib/engine.ts`, `reporting.ts`, `evidence.ts`, `generation.ts`, `catalog.ts`,
  `architecture-threats.ts`, `continuous-operations.ts`, `ai.ts`, `assessment-changes.ts`,
  `assessment-diff.ts` (labels `controlLinks: "Controls"`, `controlId: "Control"`),
  `controls-register.ts` — read through the resolver / producers through the helper.
- `src/components/builder/AssetEditor.tsx` (add-control input with suggestions, rows, modal),
  `ControlsRegister.tsx` (threats column, new/merge/delete), `ReportDocument.tsx` (appendix),
  `src/views/Library.tsx`, `ContinuousOperations.tsx`.
- `src/lib/__fixtures__/project.ts` — `makeControl`, `makeControlLink`, `makeProject` accepts
  `controls`; every fixture that built `mitigations` is updated.

## 4. Editor behaviour

- Suggestion matching: case-insensitive substring on title or reference, at most 8 rows, ordered
  by title, shown as an "Existing controls" pick list beside the title input; there is no separate
  "Create" row -- pressing Enter or Add on the typed text creates a control (or reuses one with
  the same normalised title, if the text matches one exactly) instead.
- Status/owner edits from a threat row call `mutateProject` with labels "Update control status" /
  "Update control owner"; linking is "Link control", creating is "Add control", unlinking is
  "Unlink control".
- Selection: a control search hit selects its row in the Controls view (highlighted, scrolled into
  view); the threat card highlights only damage, threat and attack-path rows. There is no
  link-row selection: the Controls view's Threats column is the way from a control to a threat.

## 5. Effects and compatibility

- One-time: the migration rewrites `items` and adds `controls`, so `reportFingerprint` changes for
  every project with mitigations (approved reports → needs review once); the first baseline
  comparison after the upgrade shows "Controls" changed on those threats. Both are documented.
- Merged duplicates lose their MT numbers; the surviving control keeps its number and its
  evidence links. Documented in the artifacts README with the rule.
- Export carries `controls`; import runs the boundary (a file with string or record mitigations
  imports and migrates). Rust storage validates only id/name/items — no change.
- Undo/redo snapshots carry `controls` like any analytical state.

## 6. Testing

- `controls.test.ts`: migration on the pre-phase-3 fixture and on a record fixture (ids kept,
  duplicates merged, conservative status incl. all-rejected, first non-empty owner/description,
  evidence remap, retired refs deleted, same object when migrated, repairs); resolver; producers
  reuse by title; merge/delete/unlink helpers.
- `record-refs.test.ts`: MT numbering over the registry; legacy map without MT counter.
- `engine.test.ts` / `reporting.test.ts`: treated semantics through links; distinct counts;
  Markdown control lines; appendix rows.
- `search.test.ts`, `evidence.test.ts`, `generation.test.ts`, `catalog.test.ts`,
  `architecture-threats.test.ts`, `continuous-operations.test.ts`: control ids and reuse.
- `assessment-changes.test.ts`: link change under the threat; shared status change appears once.
- `AssetEditor.test.tsx`: suggestion matching (pure), rows with "shared · N threats", selection
  by control id; `ControlsRegister.test.tsx`: threats column, merge/delete labels;
  `ReportDocument.test.tsx`: appendix.
- Gates and a browser walkthrough under `artifacts/shared-controls-registry-2026-09-08/`.
