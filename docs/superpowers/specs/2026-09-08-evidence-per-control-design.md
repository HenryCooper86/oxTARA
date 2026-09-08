# Evidence per control — design

Date: 2026-09-08. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Follows the shared-controls-registry
increment; delivers what structured mitigations and the registry deferred.

## 1. Goal

Let a sealed test-evidence record name the registry controls it verifies, so an engineer can see
on any control whether it has been tested, with what outcome and when, and a reviewer can read the
same on the Controls view, in the report and in the readiness checks — without changing the
immutability of evidence or turning status into a computed value.

Success: an engineer records a penetration-test result against "Signed firmware updates" from the
Controls view in one action; every threat that relies on that control shows "1 · Passed" next to
it; the readiness panel warns when a control marked implemented has never had a passing test.

## 2. Scope

1. **Record.** `TestEvidenceRecord.controlIds: string[]` — registry control ids the evidence
   verifies, chosen at record time next to the existing component and vulnerability links,
   validated against `project.controls` (`assertKnownIds("Control", …)`) and sealed into the
   record digest exactly like `threatIds`. Records written before this field exists carry no
   `controlIds` key; every reader uses `record.controlIds ?? []`. No migration writes the key
   onto old records, so their stored digests and the audit chain keep verifying.
2. **Recording.** `recordTestEvidence(project, input, …)` accepts `controlIds`. The evidence form
   in Continuous Assurance gains a "Linked controls" multi-select of registry controls
   (`MT-nnn · title`). The form is extracted into `src/components/assurance/TestEvidenceForm.tsx`
   (draft state, fields, the seal button and its permission/validation gating) so the Controls
   view can open the same form in a modal from a per-row "Record evidence…" action, pre-filled
   with that control. Both entry points commit through `app.commitContinuousAssurance` with the
   governance acting member; without the `recordEvidence` permission the seal button is disabled
   and the hint reads as it does in Continuous Assurance today.
3. **Derived module** `src/lib/control-evidence.ts` (pure; imports `./continuous-assurance`
   (labels), `./controls` (`findControl`, to resolve a merge's `mergedIds`), `./record-refs` and
   `./types` only):
   - `evidenceForControl(project, controlId): TestEvidenceRecord[]` — newest `executedAt` first.
     A record naming an id in the control's `mergedIds` (a control merged into it by
     `mergeControls`) counts too, so evidence sealed against a since-retired id stays attributed
     to the survivor; a `controlId` with no registry entry falls back to matching the plain id.
   - `controlEvidenceSummary(project, controlId): ControlEvidenceSummary` where
     `ControlEvidenceSummary = { count: number; passed: number; failed: number; latest?: { id;
     title; outcome; executedAt } }`.
   - `controlEvidenceAdvisories(project): ControlEvidenceAdvisory[]` where
     `ControlEvidenceAdvisory = { controlId; ref?: string; title; kind: "unverified" | "failing" }`:
     `unverified` = status implemented or verified with no passing record; `failing` = the latest
     record's outcome is failed (any status). A control can carry both only if it has a passing
     record older than a failing one — then only `failing` is reported.
   - `evidenceLabel(summary): string` — "—" for none, else `${count} · ${outcome label}` of the
     latest record (e.g. "2 · Passed", "1 · Failed", "1 · Blocked").
4. **Surfaces.**
   - Controls view (`controls-register.ts` / `ControlsRegister.tsx`): `ControlsRow.evidence:
     ControlEvidenceSummary`; an **Evidence** column showing `evidenceLabel` with a tone (passed
     → success, failed → danger, blocked → warn, notRun → default (muted), none → muted); CSV gains "Evidence"
     (the same label) and "Evidence records" (count). Row action "Record evidence…" opens the
     modal; the label of the resulting audit entry is unchanged ("<title> recorded as passed").
   - Threat card control rows: after the shared badge, a hint `· 2 · Passed` / `· 1 · Failed`
     (nothing when none), same tones.
   - Report: the engineering appendix gains an **Evidence** column (label); the Markdown controls
     lines append ` · evidence: 2 · Passed` when any. `reportReadiness` gains the check
     `control-evidence` ("Control evidence"): `warning` when advisories exist with detail
     "N control(s) marked implemented or verified without passing evidence; M with failing latest
     evidence", `passed` otherwise (detail "Every implemented control has passing evidence" or
     "No controls carry evidence yet" when the registry has none with evidence — still passed).
     `sourceRefs` name the advisory controls (`kind: "control"`).
   - Search: the evidence hit's `context` appends the linked control references (" · MT-001,
     MT-004").
   - Canvas change impact (`tara-canvas-impact.ts`): evidence whose `controlIds` intersect an
     affected threat's `controlLinks` is listed as sealed evidence to retain, and its id joins
     that threat's protected-history set, in addition to evidence linked to the threat directly.

### Non-goals

- Editing or removing links after sealing (a correction is a new evidence record, as today).
- A hard gate: "verified" remains selectable without evidence; the readiness check is advisory.
- Evidence on attack paths, on damage scenarios or on the assurance-case claims.
- Evidence in the baseline comparison or the report fingerprint (continuous-assurance state
  stays outside both, as today).
- Linking threats from the evidence form (the model supports `threatIds`; the form does not
  expose it today and this increment does not add it).

## 3. Modules

- `src/lib/types.ts` — `TestEvidenceRecord.controlIds?: string[]` (optional in the type because
  older records lack it; `recordTestEvidence` always writes an array).
- `src/lib/continuous-assurance.ts` — `recordTestEvidence` input gains `controlIds`; validation
  via `projectControlIds(project)`; sealed as part of `unsigned`.
- `src/lib/control-evidence.ts` (new) — as in §2.3.
- `src/lib/types.ts` — `Control.mergedIds?: string[]`, the ids of controls merged into this one
  (never the control's own id); `src/lib/controls.ts` — `mergeControls` appends the source id and
  its own `mergedIds` onto the target's, deduplicated, before removing the source, so sealed
  evidence naming a merged-away id still counts for the survivor.
- `src/lib/controls-register.ts` — `evidence` on the row; CSV columns.
- `src/lib/reporting.ts` — `control-evidence` readiness check; `src/lib/engine.ts` — Markdown line.
- `src/lib/search.ts` — evidence hit context; `src/lib/tara-canvas-impact.ts` — control-linked
  evidence.
- `src/components/assurance/TestEvidenceForm.tsx` (new) — the extracted form; props
  `{ project, initialControlIds?, onSealed?, compact? }`; owns its draft state and calls
  `app.commitContinuousAssurance`.
- `src/views/ContinuousAssurance.tsx` — renders `TestEvidenceForm` in the side panel.
- `src/components/builder/ControlsRegister.tsx` — Evidence column, "Record evidence…" modal.
- `src/components/builder/AssetEditor.tsx` — evidence hint on control rows.
- `src/components/ReportDocument.tsx` — appendix column.
- `src/styles/views.css` / `report.css` — evidence tone classes (tokens only).

## 4. Behaviour details

- The multi-select is a list of checkboxes (one per registry control, reference + title), not a
  native `<select multiple>`; an empty registry shows "No controls in the registry yet".
- Pre-fill from the Controls view: the row's control is checked and cannot be unchecked in that
  modal (the action is "record evidence for this control"); other controls can be added.
- Sealing from the modal closes it and toasts the existing success message; the new record
  appears in the Controls view column immediately.
- Tones: passed → `success`, failed → `danger`, blocked → `warn`, notRun → `default`, none → muted "—".
- Ordering inside `evidenceForControl`: `executedAt` descending, then `recordedAt` descending.

## 5. Effects and compatibility

- No migration, no fingerprint or baseline effect, no Rust change; export/import carry
  `continuousAssurance` as today. Old records keep verifying (no key added).
- The readiness score gains one check for every project: a project with no advisories scores
  slightly higher than before, one with an implemented control never tested slightly lower; the
  check never blocks.

## 6. Testing

- `control-evidence.test.ts`: ordering, summary counts, `latest`, advisories (unverified /
  failing / both-with-passing-older / none), label text.
- `continuous-assurance.test.ts` / `continuous-operations.test.ts`: `controlIds` validated
  (unknown id throws), trimmed and deduplicated, sealed into the digest (a record with different
  `controlIds` has a different digest); a stored record without the key still verifies.
- `controls-register.test.ts`: `evidence` on rows; CSV columns. `reporting.test.ts`: the
  `control-evidence` check in all three states with `sourceRefs`. `engine.test.ts`: Markdown
  line. `search.test.ts`: context with control refs. `tara-canvas-impact.test.ts`: evidence
  linked through a control is retained.
- `TestEvidenceForm.test.tsx`: static render with the control list, pre-filled and locked
  control, disabled seal without permission. `ControlsRegister.test.tsx`: Evidence column and
  action. `AssetEditor.test.tsx`: hint. `ReportDocument.test.tsx`: appendix column.
- Gates and a browser walkthrough under `artifacts/evidence-per-control-2026-09-08/`.
