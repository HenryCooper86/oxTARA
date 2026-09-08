# Evidence per Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a sealed test-evidence record name the registry controls it verifies, and show per-control evidence (count, latest outcome) on the Controls view, the threat card, the report and an advisory readiness check, with a "Record evidence…" action on every control row.

**Architecture:** `TestEvidenceRecord` gains `controlIds`, validated and sealed by the existing `recordTestEvidence` path (immutable, audited). A new pure module `src/lib/control-evidence.ts` derives per-control summaries and advisories; every consumer reads through it. The evidence form is extracted from the Continuous Assurance view into a shared component so the Controls view can open it in a modal pre-filled with the control. No migration: old records simply have no `controlIds`.

**Tech Stack:** Tauri v2 (Rust storage unchanged), React 19, TypeScript, Vitest (node environment; component tests via `renderToStaticMarkup`), style-token lint.

**Spec:** `docs/superpowers/specs/2026-09-08-evidence-per-control-design.md`

## Global Constraints

- `src/lib/**` never imports from `src/components` or `src/views`; `src/lib/control-evidence.ts` imports only `./continuous-assurance` (labels), `./record-refs` and `./types`.
- Commit messages are the conventional subjects given per task, nothing else — no trailer lines of any kind.
- Tests never assert on generated ids or timestamps; the continuous-assurance tests pass explicit ids and the fixed `T0`/`T3` timestamps their file already defines.
- CSS uses tokens only (`npm run lint:styles` must print `Styles OK.`).
- Strings, verbatim: column header `Evidence`; row action `Record evidence…`; evidence label `${count} · ${outcome label}` (e.g. `2 · Passed`) and `—` for none; readiness check `id: "control-evidence"`, `label: "Control evidence"`, details exactly as written in Task 2; the audit summary of a sealed record stays `<title> recorded as <outcome>`; toast `Test evidence sealed` (existing); form field `Linked controls`; empty registry text `No controls in the registry yet`.
- Tones: passed → `success`, failed → `danger`, blocked → `warn`, notRun → `default`.
- Old evidence records must keep verifying: never write `controlIds` onto a stored record; readers use `record.controlIds ?? []`.
- Gates before every commit: `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`.

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/types.ts` | `TestEvidenceRecord.controlIds?`; `ReportSourceKind` gains `"control"` |
| `src/lib/continuous-assurance.ts` | `recordTestEvidence` validates and seals `controlIds`; `projectControlIds` |
| `src/lib/control-evidence.ts` (new) | `evidenceForControl`, `controlEvidenceSummary`, `controlEvidenceAdvisories`, `evidenceLabel`, `evidenceTone` |
| `src/lib/controls-register.ts` | `ControlsRow.evidence`; CSV columns |
| `src/lib/reporting.ts` | readiness check `control-evidence` |
| `src/lib/engine.ts` | Markdown control line suffix |
| `src/lib/search.ts` | evidence hit context with control refs |
| `src/lib/tara-canvas-impact.ts` | evidence linked through a control is retained |
| `src/components/assurance/TestEvidenceForm.tsx` (new) | the shared evidence form with the Linked controls picker |
| `src/views/ContinuousAssurance.tsx` | renders the shared form; list items show control refs |
| `src/components/builder/ControlsRegister.tsx` | Evidence column; Record evidence… modal |
| `src/components/builder/AssetEditor.tsx` | evidence pill on control rows |
| `src/components/ReportDocument.tsx` | appendix Evidence column |
| `src/styles/views.css` | `.control-evidence-pill` spacing |

---

### Task 1: Sealed control links and the derived module

**Files:**
- Modify: `src/lib/types.ts:596-612` (`TestEvidenceRecord`), `:897-909` (`ReportSourceKind`)
- Modify: `src/lib/continuous-assurance.ts:542-590` (`recordTestEvidence`), after `projectThreatIds` (~line 290)
- Create: `src/lib/control-evidence.ts`, `src/lib/control-evidence.test.ts`
- Test: `src/lib/continuous-assurance.test.ts`

**Interfaces:**
- Produces (types): `TestEvidenceRecord.controlIds?: string[]`; `ReportSourceKind` includes `"control"`.
- Produces (`continuous-assurance.ts`): `recordTestEvidence` input accepts `controlIds?: string[]` (trimmed, deduplicated, each must exist in `project.controls`, error text `Control <id> does not exist in this project.`); the sealed record always carries `controlIds: string[]`.
- Produces (`control-evidence.ts`): `ControlEvidenceSummary = { count: number; passed: number; failed: number; latest?: { id: string; title: string; outcome: TestEvidenceOutcome; executedAt: string } }`; `ControlEvidenceAdvisory = { controlId: string; ref?: string; title: string; kind: "unverified" | "failing" }`; `evidenceForControl(project, controlId): TestEvidenceRecord[]`; `controlEvidenceSummary(project, controlId): ControlEvidenceSummary`; `controlEvidenceAdvisories(project): ControlEvidenceAdvisory[]`; `evidenceLabel(summary): string`; `evidenceTone(outcome): "default" | "success" | "warn" | "danger"`.

- [ ] **Step 1: Types.** In `TestEvidenceRecord` add after `threatIds: string[];`:

```ts
  /** Registry controls this evidence verifies. Absent on records sealed before the field existed; readers treat that as none. */
  controlIds?: string[];
```

In `ReportSourceKind` add `| "control"` after `"attackPath"`.

- [ ] **Step 2: Failing tests.** Create `src/lib/control-evidence.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { controlEvidenceAdvisories, controlEvidenceSummary, evidenceForControl, evidenceLabel, evidenceTone } from "./control-evidence";
import { makeControl, makeProject } from "./__fixtures__/project";
import type { Project, TestEvidenceRecord } from "./types";

function evidence(over: Partial<TestEvidenceRecord> & Pick<TestEvidenceRecord, "id" | "executedAt">): TestEvidenceRecord {
  return {
    title: `Evidence ${over.id}`, type: "integration", outcome: "passed", recordedAt: over.executedAt, recordedBy: "owner",
    componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["c1"], recordDigest: "digest", ...over,
  };
}

function projectWith(records: TestEvidenceRecord[], controls = [makeControl({ id: "c1", title: "Signed firmware", status: "implemented" })]): Project {
  const project = makeProject({ controls });
  project.continuousAssurance = { ...(project.continuousAssurance ?? ({} as never)), testEvidence: records } as Project["continuousAssurance"];
  return project;
}

describe("evidenceForControl", () => {
  it("returns the control's records newest executedAt first, then newest recordedAt", () => {
    const project = projectWith([
      evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z" }),
      evidence({ id: "e2", executedAt: "2026-09-03T00:00:00.000Z", recordedAt: "2026-09-03T01:00:00.000Z" }),
      evidence({ id: "e3", executedAt: "2026-09-03T00:00:00.000Z", recordedAt: "2026-09-03T02:00:00.000Z" }),
      evidence({ id: "other", executedAt: "2026-09-09T00:00:00.000Z", controlIds: ["c2"] }),
      evidence({ id: "legacy", executedAt: "2026-09-09T00:00:00.000Z", controlIds: undefined }),
    ]);
    expect(evidenceForControl(project, "c1").map((r) => r.id)).toEqual(["e3", "e2", "e1"]);
    expect(evidenceForControl(project, "c9")).toEqual([]);
  });
});

describe("controlEvidenceSummary and evidenceLabel", () => {
  it("counts outcomes and names the latest record", () => {
    const project = projectWith([
      evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z", outcome: "failed" }),
      evidence({ id: "e2", executedAt: "2026-09-02T00:00:00.000Z", outcome: "passed", title: "Pen test" }),
    ]);
    const summary = controlEvidenceSummary(project, "c1");
    expect(summary).toEqual({ count: 2, passed: 1, failed: 1, latest: { id: "e2", title: "Pen test", outcome: "passed", executedAt: "2026-09-02T00:00:00.000Z" } });
    expect(evidenceLabel(summary)).toBe("2 · Passed");
    expect(evidenceLabel(controlEvidenceSummary(project, "none"))).toBe("—");
    expect(evidenceLabel({ count: 1, passed: 0, failed: 0, latest: { id: "x", title: "x", outcome: "blocked", executedAt: "2026-09-02T00:00:00.000Z" } })).toBe("1 · Blocked");
  });
  it("maps outcomes to tones", () => {
    expect(evidenceTone("passed")).toBe("success");
    expect(evidenceTone("failed")).toBe("danger");
    expect(evidenceTone("blocked")).toBe("warn");
    expect(evidenceTone("notRun")).toBe("default");
  });
});

describe("controlEvidenceAdvisories", () => {
  it("flags implemented or verified controls without passing evidence, and controls whose latest evidence failed", () => {
    const controls = [
      makeControl({ id: "c1", title: "No evidence yet", status: "implemented" }),
      makeControl({ id: "c2", title: "Verified with a pass", status: "verified" }),
      makeControl({ id: "c3", title: "Latest failed", status: "planned" }),
      makeControl({ id: "c4", title: "Proposed, nothing", status: "proposed" }),
      makeControl({ id: "c5", title: "Passed then failed", status: "implemented" }),
    ];
    const project = projectWith([
      evidence({ id: "e2", executedAt: "2026-09-02T00:00:00.000Z", controlIds: ["c2"] }),
      evidence({ id: "e3", executedAt: "2026-09-02T00:00:00.000Z", controlIds: ["c3"], outcome: "failed" }),
      evidence({ id: "e5a", executedAt: "2026-09-01T00:00:00.000Z", controlIds: ["c5"], outcome: "passed" }),
      evidence({ id: "e5b", executedAt: "2026-09-02T00:00:00.000Z", controlIds: ["c5"], outcome: "failed" }),
    ], controls);
    expect(controlEvidenceAdvisories(project).map((a) => [a.controlId, a.kind])).toEqual([["c1", "unverified"], ["c3", "failing"], ["c5", "failing"]]);
    expect(controlEvidenceAdvisories(project)[0]).toMatchObject({ title: "No evidence yet", ref: undefined });
  });
});
```

Add to `src/lib/continuous-assurance.test.ts` (reuse its `T0`/`T3` constants and helpers; build the project with `makeProject({ controls: [makeControl({ id: "ctl-1" })] })` passed through the same governance/continuous-assurance genesis the file's helpers use, and import `makeControl` from `./__fixtures__/project`):

```ts
  it("seals the controls a test-evidence record verifies and rejects unknown controls", () => {
    let project = governedWithControl(); // the file's governed helper with controls: [makeControl({ id: "ctl-1" })]
    project = recordTestEvidence(project, {
      title: "Firmware signature check", type: "penetration", outcome: "passed", executedAt: T3, controlIds: [" ctl-1 ", "ctl-1"],
    }, "owner", T3, "evidence-ctl", "caudit-evidence-ctl");
    const record = project.continuousAssurance!.testEvidence.at(-1)!;
    expect(record.controlIds).toEqual(["ctl-1"]);
    expect(verifyTestEvidence(record)).toBe(true);
    expect(verifyTestEvidence({ ...record, controlIds: [] })).toBe(false);
    expect(() => recordTestEvidence(project, { title: "Bad", type: "unit", outcome: "passed", executedAt: T3, controlIds: ["ctl-x"] }, "owner", T3, "evidence-bad", "caudit-bad"))
      .toThrow("Control ctl-x does not exist in this project.");
  });

  it("keeps verifying a record sealed before controlIds existed", () => {
    const { recordDigest: _d, ...unsigned } = governedWithControl().continuousAssurance!.testEvidence[0] ?? recordTestEvidence(governedWithControl(), { title: "Old", type: "unit", outcome: "passed", executedAt: T3 }, "owner", T3, "evidence-old", "caudit-old").continuousAssurance!.testEvidence[0];
    delete (unsigned as { controlIds?: string[] }).controlIds;
    const legacy = { ...unsigned, recordDigest: sha256(canonicalJson(unsigned)) } as TestEvidenceRecord;
    expect(legacy.controlIds).toBeUndefined();
    expect(verifyTestEvidence(legacy)).toBe(true);
  });
```

(`sha256`/`canonicalJson` come from `./governance`, as the module under test uses them; if the file already has a helper that seals a record by hand, use it instead of duplicating.)

- [ ] **Step 3: Run** `npx vitest run src/lib/control-evidence.test.ts src/lib/continuous-assurance.test.ts` — expected: module not found; `controlIds` undefined / unknown control not rejected.

- [ ] **Step 4: Recorder.** In `continuous-assurance.ts`: extend the `Partial<Pick<…>>` of `recordTestEvidence`'s input with `"controlIds"`; after `const threatIds = uniqueTrimmed(input.threatIds);` add `const controlIds = uniqueTrimmed(input.controlIds);` and `assertKnownIds("Control", controlIds, projectControlIds(project));`; add `controlIds,` to `unsigned` after `threatIds,`. Next to `projectThreatIds` add:

```ts
function projectControlIds(project: Project): Set<string> {
  return new Set((project.controls ?? []).map((control) => control.id));
}
```

- [ ] **Step 5: Derived module** `src/lib/control-evidence.ts`:

```ts
// oxTARA — per-control test evidence, derived from sealed continuous-assurance records.
//
// Evidence records are immutable and name the registry controls they verify (`controlIds`,
// sealed into the digest). Nothing here writes; every surface that shows evidence on a
// control (Controls view, threat card, report, readiness) reads through these functions so
// the count, the latest outcome and the advisories cannot disagree.
import { TEST_EVIDENCE_OUTCOME_LABELS } from "./continuous-assurance";
import { recordRef } from "./record-refs";
import type { Project, TestEvidenceOutcome, TestEvidenceRecord } from "./types";

export interface ControlEvidenceSummary {
  count: number;
  passed: number;
  failed: number;
  latest?: { id: string; title: string; outcome: TestEvidenceOutcome; executedAt: string };
}

export interface ControlEvidenceAdvisory {
  controlId: string;
  ref?: string;
  title: string;
  /** `unverified`: implemented or verified with no passing record. `failing`: the latest record failed. */
  kind: "unverified" | "failing";
}

/** The control's evidence, newest `executedAt` first, then newest `recordedAt`. Records without `controlIds` never match. */
export function evidenceForControl(project: Pick<Project, "continuousAssurance">, controlId: string): TestEvidenceRecord[] {
  return (project.continuousAssurance?.testEvidence ?? [])
    .filter((record) => (record.controlIds ?? []).includes(controlId))
    .sort((a, b) => b.executedAt.localeCompare(a.executedAt) || b.recordedAt.localeCompare(a.recordedAt));
}

export function controlEvidenceSummary(project: Pick<Project, "continuousAssurance">, controlId: string): ControlEvidenceSummary {
  const records = evidenceForControl(project, controlId);
  const latest = records[0];
  return {
    count: records.length,
    passed: records.filter((record) => record.outcome === "passed").length,
    failed: records.filter((record) => record.outcome === "failed").length,
    ...(latest ? { latest: { id: latest.id, title: latest.title, outcome: latest.outcome, executedAt: latest.executedAt } } : {}),
  };
}

/** Failing wins over unverified: a control whose latest record failed is reported once, as failing. */
export function controlEvidenceAdvisories(project: Project): ControlEvidenceAdvisory[] {
  const out: ControlEvidenceAdvisory[] = [];
  for (const control of project.controls ?? []) {
    const summary = controlEvidenceSummary(project, control.id);
    const ref = recordRef(project, control.id);
    if (summary.latest?.outcome === "failed") out.push({ controlId: control.id, ref, title: control.title, kind: "failing" });
    else if ((control.status === "implemented" || control.status === "verified") && summary.passed === 0) out.push({ controlId: control.id, ref, title: control.title, kind: "unverified" });
  }
  return out;
}

export function evidenceLabel(summary: ControlEvidenceSummary): string {
  return summary.latest ? `${summary.count} · ${TEST_EVIDENCE_OUTCOME_LABELS[summary.latest.outcome]}` : "—";
}

export function evidenceTone(outcome: TestEvidenceOutcome): "default" | "success" | "warn" | "danger" {
  if (outcome === "passed") return "success";
  if (outcome === "failed") return "danger";
  if (outcome === "blocked") return "warn";
  return "default";
}
```

Check `record-refs.ts` imports only `./types` (it does) so no cycle arises; `continuous-assurance.ts` must not import `control-evidence.ts`.

- [ ] **Step 6: Run** the two test files → PASS; then `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`.

- [ ] **Step 7: Commit** — `feat(tara): seal the controls a test-evidence record verifies and derive per-control evidence`.

---

### Task 2: Lib consumers — register rows, readiness check, Markdown, search, change impact

**Files:**
- Modify: `src/lib/controls-register.ts:28-39,57-67,93-100`, `src/lib/reporting.ts` (the `checks` array, between `treatment-decisions` (~line 430) and `architecture` (~448)), `src/lib/engine.ts:611-619`, `src/lib/search.ts:263-269`, `src/lib/tara-canvas-impact.ts:254-275`
- Test: `src/lib/controls-register.test.ts`, `src/lib/reporting.test.ts`, `src/lib/engine.test.ts`, `src/lib/search.test.ts`, `src/lib/tara-canvas-impact.test.ts`

**Interfaces:**
- Consumes: Task 1's module.
- Produces: `ControlsRow.evidence: ControlEvidenceSummary`; CSV headers `["Ref", "Control", "Status", "Owner", "Threats", "Highest threat risk", "Linked attack paths", "Evidence", "Evidence records", "Description", "Control ID"]`; readiness check `control-evidence`; Markdown suffix ` · evidence: 2 · Passed`; search context suffix ` · MT-001, MT-004`; change impact retains evidence linked through a control.
- Note for the implementer: adding a readiness check changes `reportReadiness.score`/counts for every project; existing tests that pin exact scores, `checks.length` or the full list of ids must be updated deliberately (say which in the report).

- [ ] **Step 1: Failing tests.**
  - `controls-register.test.ts`: a project with one control and two evidence records (one passed newer, one failed older) → `row.evidence` equals `{ count: 2, passed: 1, failed: 1, latest: {...passed} }`; a control without evidence → `{ count: 0, passed: 0, failed: 0 }`; CSV header row equals the list above and the row shows `"2 · Passed"` and `2`.
  - `reporting.test.ts` (`reportReadiness`): (a) no controls → check `control-evidence` state `passed`, detail `No controls carry evidence yet.`; (b) an implemented control without evidence → `warning`, detail `1 control marked implemented or verified without passing evidence; 0 with failing latest evidence.`, `sourceRefs` `[{ kind: "control", id, label: title }]`; (c) an implemented control with a passing record → `passed`, detail `Every implemented control has passing evidence.`; (d) two unverified + one failing → detail `2 controls marked implemented or verified without passing evidence; 1 with failing latest evidence.`
  - `engine.test.ts`: the Markdown control line ends with ` · evidence: 1 · Passed` when the control has a passing record and has no suffix when it has none.
  - `search.test.ts`: an evidence hit linked to controls `MT-001` and `MT-004` has context `Passed · pytest · MT-001, MT-004`; without links the context is unchanged.
  - `tara-canvas-impact.test.ts`: evidence with `threatIds: []` and `controlIds: ["c1"]`, where the affected threat links `c1`, yields the `category: "evidence" … consequence: "retain-protected"` entry and the threat's `protectedHistory` entry includes `testEvidence:<id>`; evidence linked to a control no affected threat uses is not listed.

- [ ] **Step 2: Run** the five files — expected failures.

- [ ] **Step 3: Register.** Import `controlEvidenceSummary, evidenceLabel, type ControlEvidenceSummary` from `./control-evidence`. Add `evidence: ControlEvidenceSummary;` to `ControlsRow` after `linkedPaths`; in `buildControlsRegister` set `evidence: controlEvidenceSummary(project, control.id),`. CSV: headers as in Interfaces; values insert `evidenceLabel(row.evidence), row.evidence.count` after `row.linkedPaths`.

- [ ] **Step 4: Readiness check.** In `reportReadiness` (reporting.ts) before the `checks` array compute:

```ts
  const evidenceAdvisories = controlEvidenceAdvisories(project);
  const unverifiedControls = evidenceAdvisories.filter((advisory) => advisory.kind === "unverified");
  const failingControls = evidenceAdvisories.filter((advisory) => advisory.kind === "failing");
  const anyControlEvidence = (project.continuousAssurance?.testEvidence ?? []).some((record) => (record.controlIds ?? []).length > 0);
```

and insert after the `treatment-decisions` check:

```ts
    {
      // Advisory by design (spec §2.2): status stays the engineer's decision; this check only
      // says when an implemented control has never had a passing test, or its latest test failed.
      id: "control-evidence",
      label: "Control evidence",
      detail: evidenceAdvisories.length
        ? `${unverifiedControls.length} control${unverifiedControls.length === 1 ? "" : "s"} marked implemented or verified without passing evidence; ${failingControls.length} with failing latest evidence.`
        : anyControlEvidence ? "Every implemented control has passing evidence." : "No controls carry evidence yet.",
      state: evidenceAdvisories.length ? "warning" : "passed",
      sourceRefs: evidenceAdvisories.map((advisory) => ({ kind: "control" as const, id: advisory.controlId, label: advisory.title })),
    },
```

Import `controlEvidenceAdvisories` from `./control-evidence`.

- [ ] **Step 5: Markdown.** In `engine.ts` inside the `resolved.forEach(({ control }) => …)` loop add `const summary = controlEvidenceSummary(p, control.id); const evidence = summary.count ? ` · evidence: ${evidenceLabel(summary)}` : "";` and append `${evidence}` to the pushed line after `${owner}`. Import both from `./control-evidence`.

- [ ] **Step 6: Search.** In the evidence loop: `const controlRefs = (evidence.controlIds ?? []).map((id) => recordRef(project, id)).filter((ref): ref is string => !!ref);` and `context: \`${TEST_EVIDENCE_OUTCOME_LABELS[evidence.outcome]} · ${evidence.tool || "Tool not recorded"}${controlRefs.length ? \` · ${controlRefs.join(", ")}\` : ""}\``.

- [ ] **Step 7: Change impact.** Before the evidence loop in `tara-canvas-impact.ts` build:

```ts
  const controlIdsByThreat = new Map<string, Set<string>>();
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    controlIdsByThreat.set(threat.id, new Set((threat.controlLinks ?? []).map((link) => link.controlId)));
  }
  const evidenceCovers = (record: TestEvidenceRecord, threatId: string): boolean =>
    record.threatIds.includes(threatId) || (record.controlIds ?? []).some((id) => controlIdsByThreat.get(threatId)?.has(id));
```

and replace both `record.threatIds.includes(ref.id)` / `record.threatIds.includes(threatRef.id)` tests on `testEvidence` with `evidenceCovers(record, ref.id)` / `evidenceCovers(record, threatRef.id)` (the `changeImpacts` and `knowledgeApplications` filters are unchanged). Import the `TestEvidenceRecord` type.

- [ ] **Step 8: Gates and commit** — `feat(tara): surface control evidence in the register, readiness, reports, search and change impact`.

---

### Task 3: Shared evidence form, Controls view action and column, threat-card pill, report column

**Files:**
- Create: `src/components/assurance/TestEvidenceForm.tsx`, `src/components/assurance/TestEvidenceForm.test.tsx`
- Modify: `src/views/ContinuousAssurance.tsx:73-78` (`evidenceTone` → import), `:102` (draft), `:230-248` (`recordEvidence`), `:433-447` (form JSX), `:425-428` (list item meta), `src/components/builder/ControlsRegister.tsx:1-10,12-17,108-140`, `src/components/builder/AssetEditor.tsx:845-849`, `src/components/ReportDocument.tsx:378-390`, `src/styles/views.css` (after `.control-suggestions` rules)
- Test: `src/components/builder/ControlsRegister.test.tsx`, `src/components/builder/AssetEditor.test.tsx`, `src/components/ReportDocument.test.tsx`

**Interfaces:**
- Produces: `TestEvidenceForm({ project, initialControlIds?, lockedControlIds?, onSealed? })` — owns its draft, computes `canRecordEvidence` from `project.governance` (`governanceMemberCan(governance, governance.activeMemberId, "recordEvidence")`), seals through `app.commitContinuousAssurance(recordTestEvidence(...))` with the acting member id, toasts `Test evidence sealed`, resets its text fields, calls `onSealed`. Exports pure `evidenceFormCanSeal(draft: { title: string; executedAt: string }, canRecord: boolean): boolean`.
- `ControlsRegister`: header `Evidence` column after `Owner`; a `Record evidence…` ghost button in Actions (`ariaLabel` `Record evidence for ${row.ref} ${row.title}`); modal titled `Record evidence for ${ref} ${title}` hosting `TestEvidenceForm` with `initialControlIds`/`lockedControlIds` = `[row.id]`.
- `AssetEditor`: after the shared badge, `<Pill className="control-evidence-pill" tone={evidenceTone(latest.outcome)}>{evidenceLabel(summary)}</Pill>` only when `summary.count > 0`.
- `ReportDocument` appendix: header `<th>Evidence</th>` after Threats; cell `evidenceLabel(controlEvidenceSummary(project, control.id))`.

- [ ] **Step 1: Failing tests.**
  - `TestEvidenceForm.test.tsx` (static render with `vi.mock("../../lib/store")` returning `{ commitContinuousAssurance: vi.fn(), toast: vi.fn() }`): a project with two registry controls renders a `Linked controls` field with two checkboxes labelled by reference and title; `initialControlIds=["c1"]` + `lockedControlIds=["c1"]` renders that checkbox `checked` and `disabled`; an empty registry renders `No controls in the registry yet`; `evidenceFormCanSeal({ title: "", executedAt: "x" }, true)` false, `({ title: "T", executedAt: "" }, true)` false, `({ title: "T", executedAt: "x" }, false)` false, all present and permitted → true; a project whose acting member lacks the permission renders the seal button `disabled`.
  - `ControlsRegister.test.tsx`: the table header includes `Evidence`; a row with evidence shows `1 · Passed` inside a `Pill` with the success tone class and a row without shows `—`; each row has a button with `aria-label="Record evidence for MT-001 <title>"`; `colSpan` of the empty row is 7.
  - `AssetEditor.test.tsx`: a control row whose control has a passing record renders `control-evidence-pill` with `1 · Passed`; a control without evidence renders no such pill (extend the hoisted `mockCurrent` with `continuousAssurance.testEvidence`).
  - `ReportDocument.test.tsx`: the engineering appendix has an `Evidence` header and the control's row shows `1 · Passed` / `—`.

- [ ] **Step 2: Run** the four files — expected failures.

- [ ] **Step 3: Shared form.** Create `src/components/assurance/TestEvidenceForm.tsx`:

```tsx
import { useState } from "react";
import { useApp } from "../../lib/store";
import { recordTestEvidence, TEST_EVIDENCE_OUTCOME_LABELS, TEST_EVIDENCE_TYPE_LABELS } from "../../lib/continuous-assurance";
import { governanceMemberCan } from "../../lib/governance";
import { recordRef } from "../../lib/record-refs";
import type { Project, TestEvidenceOutcome, TestEvidenceType } from "../../lib/types";
import { Button, Field, RecordRef, Select, TextArea, TextInput } from "../ui";

export interface TestEvidenceDraft {
  title: string; type: TestEvidenceType; outcome: TestEvidenceOutcome; tool: string; executedAt: string;
  artifactUri: string; artifactHash: string; componentId: string; vulnerabilityId: string; notes: string; controlIds: string[];
}

/** The seal button is enabled only with a title, an execution time and the recordEvidence permission. */
export function evidenceFormCanSeal(draft: Pick<TestEvidenceDraft, "title" | "executedAt">, canRecord: boolean): boolean {
  return canRecord && draft.title.trim().length > 0 && draft.executedAt.length > 0;
}

export function TestEvidenceForm({ project, initialControlIds = [], lockedControlIds = [], onSealed }: {
  project: Project; initialControlIds?: string[]; lockedControlIds?: string[]; onSealed?: () => void;
}) {
  const app = useApp();
  const state = project.continuousAssurance;
  const governance = project.governance;
  const activeId = governance?.activeMemberId;
  const canRecordEvidence = governance ? governanceMemberCan(governance, activeId, "recordEvidence") : false;
  const locked = new Set(lockedControlIds);
  const [draft, setDraft] = useState<TestEvidenceDraft>(() => ({
    title: "", type: "integration", outcome: "passed", tool: "", executedAt: new Date().toISOString().slice(0, 16),
    artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "", controlIds: [...new Set(initialControlIds)],
  }));
  const set = <K extends keyof TestEvidenceDraft>(key: K, value: TestEvidenceDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const toggleControl = (id: string) => setDraft((current) => ({
    ...current, controlIds: current.controlIds.includes(id) ? current.controlIds.filter((x) => x !== id) : [...current.controlIds, id],
  }));

  const seal = () => {
    try {
      app.commitContinuousAssurance((current) => recordTestEvidence(current, {
        title: draft.title, type: draft.type, outcome: draft.outcome, tool: draft.tool,
        executedAt: new Date(draft.executedAt).toISOString(), artifactUri: draft.artifactUri, artifactHash: draft.artifactHash, notes: draft.notes,
        componentIds: draft.componentId ? [draft.componentId] : [],
        vulnerabilityIds: draft.vulnerabilityId ? [draft.vulnerabilityId] : [],
        controlIds: draft.controlIds,
      }, activeId));
      app.toast("Test evidence sealed", "success");
      setDraft((current) => ({ ...current, title: "", tool: "", artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "", controlIds: current.controlIds.filter((id) => locked.has(id)) }));
      onSealed?.();
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
    }
  };

  const controls = project.controls ?? [];
  return (
    <div className="continuous-form">
      <Field label="Evidence title"><TextInput value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder="TLS regression suite" /></Field>
      <div className="continuous-form-row">
        <Field label="Type"><Select value={draft.type} onChange={(e) => set("type", e.target.value as TestEvidenceType)} options={(Object.keys(TEST_EVIDENCE_TYPE_LABELS) as TestEvidenceType[]).map((t) => ({ value: t, label: TEST_EVIDENCE_TYPE_LABELS[t] }))} /></Field>
        <Field label="Outcome"><Select value={draft.outcome} onChange={(e) => set("outcome", e.target.value as TestEvidenceOutcome)} options={(Object.keys(TEST_EVIDENCE_OUTCOME_LABELS) as TestEvidenceOutcome[]).map((o) => ({ value: o, label: TEST_EVIDENCE_OUTCOME_LABELS[o] }))} /></Field>
      </div>
      <Field label="Executed at"><TextInput type="datetime-local" value={draft.executedAt} onChange={(e) => set("executedAt", e.target.value)} /></Field>
      <Field label="Tool or lab"><TextInput value={draft.tool} onChange={(e) => set("tool", e.target.value)} placeholder="pytest 8.3 / supplier lab" /></Field>
      <Field label="Linked controls">
        {controls.length ? (
          <div className="col gap-4">
            {controls.map((control) => (
              <label key={control.id} className="row gap-8">
                <input type="checkbox" checked={draft.controlIds.includes(control.id)} disabled={locked.has(control.id)} onChange={() => toggleControl(control.id)} />
                <span className="small"><RecordRef value={recordRef(project, control.id)} /> · {control.title}</span>
              </label>
            ))}
          </div>
        ) : <span className="muted small">No controls in the registry yet</span>}
      </Field>
      <Field label="Linked component"><Select value={draft.componentId} onChange={(e) => set("componentId", e.target.value)} options={[{ value: "", label: "Project-wide" }, ...(state?.components ?? []).map((c) => ({ value: c.id, label: `${c.name} ${c.version}` }))]} /></Field>
      <Field label="Linked CVE"><Select value={draft.vulnerabilityId} onChange={(e) => set("vulnerabilityId", e.target.value)} options={[{ value: "", label: "None" }, ...(state?.vulnerabilities ?? []).map((v) => ({ value: v.id, label: v.cveId }))]} /></Field>
      <Field label="Artifact URI"><TextInput value={draft.artifactUri} onChange={(e) => set("artifactUri", e.target.value)} placeholder="artifacts://ci/run-1234" /></Field>
      <Field label="Artifact hash"><TextInput value={draft.artifactHash} onChange={(e) => set("artifactHash", e.target.value)} placeholder="sha256:…" /></Field>
      <Field label="Notes"><TextArea rows={3} value={draft.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
      <Button disabled={!evidenceFormCanSeal(draft, canRecordEvidence)} onClick={seal}>Seal evidence record</Button>
    </div>
  );
}
```

Copy the exact option labels/placeholders the Continuous Assurance view uses today for the component and CVE selects (read lines 441–442 before replacing them) rather than the ones sketched above if they differ.

- [ ] **Step 4: Continuous Assurance view.** Delete the local `evidenceTone` (import it from `../lib/control-evidence`), the `evidenceDraft` state and `recordEvidence`; replace the inline form (`<div className="continuous-form"> … Seal evidence record … </div>`) with `<TestEvidenceForm project={project} />`; keep the panel head and the irreversible-action warning. In the evidence list item meta, after the component names, append the linked control references: `{(record.controlIds ?? []).length ? <small>{(record.controlIds ?? []).map((id) => recordRef(project, id) ?? id).join(", ")}</small> : null}`.

- [ ] **Step 5: Controls view.** Import `TestEvidenceForm`, `Modal`, `controlEvidenceSummary`/`evidenceLabel`/`evidenceTone` (from `../../lib/control-evidence`). State `const [evidenceFor, setEvidenceFor] = useState<ControlsRow | null>(null);`. Header: insert `<th scope="col">Evidence</th>` after `Owner`. Row cell after the owner cell: `<td><Pill tone={row.evidence.latest ? evidenceTone(row.evidence.latest.outcome) : "default"}>{evidenceLabel(row.evidence)}</Pill></td>`. Actions cell: add `<Button variant="ghost" size="sm" ariaLabel={`Record evidence for ${row.ref} ${row.title}`} onClick={() => setEvidenceFor(row)}>Record evidence…</Button>` before Delete. Empty-row `colSpan={7}`. After the table: `<Modal open={evidenceFor !== null} title={evidenceFor ? `Record evidence for ${evidenceFor.ref} ${evidenceFor.title}` : ""} onClose={() => setEvidenceFor(null)}>{evidenceFor && <TestEvidenceForm project={project} initialControlIds={[evidenceFor.id]} lockedControlIds={[evidenceFor.id]} onSealed={() => setEvidenceFor(null)} />}</Modal>`.

- [ ] **Step 6: Threat card.** In `AssetEditor.tsx` inside the control-row map, after `const shared = …` add `const evidence = app.current ? controlEvidenceSummary(app.current, control.id) : { count: 0, passed: 0, failed: 0 };` and after the shared `<small>` render `{evidence.latest && <Pill className="control-evidence-pill" tone={evidenceTone(evidence.latest.outcome)}>{evidenceLabel(evidence)}</Pill>}`. Import the three helpers and `Pill` (check `../ui` exports it).

- [ ] **Step 7: Report.** In the appendix header add `<th>Evidence</th>` after `<th>Threats</th>`; in the row add `<td>{evidenceLabel(controlEvidenceSummary(project, control.id))}</td>` after the threats cell. Import from `../lib/control-evidence`.

- [ ] **Step 8: CSS.** In `views.css` after the `.control-suggestions` rules: `.control-evidence-pill { margin-left: var(--space-2); }`.

- [ ] **Step 9: Gates and commit** — `feat(tara): record and show test evidence per control`.

---

### Task 4: Verification, browser walkthrough and documentation

**Files:**
- Create: `artifacts/evidence-per-control-2026-09-08/README.md` plus screenshots
- Modify: `docs/product/2026-09-07-engineering-workflow.md` (append a section), `README.md` (Features: the Controls view bullet mentions evidence)

- [ ] **Step 1: Gates.** `npx tsc --noEmit && npm run lint:styles && npm run test:run && npm run build`; record the totals (main before this branch: 95 files / 1925 tests).

- [ ] **Step 2: Browser walkthrough** (`npm run dev`, Chrome, browser persistence). The project needs a governance owner (the colleague-copy project already has "Walkthrough owner"); if none, add one in Governance first. Capture:
  1. `01-controls-view-evidence-column.jpg` — Controls view with the Evidence column reading "—" and the "Record evidence…" action.
  2. `02-record-evidence-modal.jpg` — the modal from a control row: title, outcome Passed, the Linked controls list with that control checked and locked.
  3. `03-evidence-sealed-column.jpg` — after sealing: the row reads "1 · Passed" (toast "Test evidence sealed").
  4. `04-threat-card-evidence-pill.jpg` — the threat card control row with the "1 · Passed" pill next to the shared badge.
  5. `05-readiness-control-evidence-warning.jpg` — Report Studio readiness with "Control evidence" warning after marking another control Implemented without evidence.
  6. `06-report-appendix-evidence.jpg` — the engineering appendix with the Evidence column.
  7. `07-continuous-assurance-form-and-list.jpg` — Continuous Assurance: the shared form's Linked controls field and the sealed record showing the control reference.
  8. `08-search-evidence-context.jpg` — ⌘F for the evidence title: the hit's context ends with the control reference.
  Also verify without a screenshot: a failed record on a control turns its pill red and adds a "failing" advisory; a project with no controls shows the check passed with "No controls carry evidence yet."

- [ ] **Step 3: Docs.** Artifacts README following `artifacts/shared-controls-registry-2026-09-08/README.md` (summary, verification numbers, walkthrough list, effects: none on fingerprints/baselines; old records untouched; the readiness score gains one advisory check). Product doc section "## Evidence per control delivered": the sealed `controlIds`, the shared form and the Controls view action, the derived summaries and advisories, surfaces, the advisory-only decision, non-goals (no gate, no after-the-fact links, no evidence on paths/claims), validation line. README Features bullet: the Controls view shows each control's latest test-evidence outcome and can seal new evidence for it.

- [ ] **Step 4: Commit** — `docs(tara): record evidence-per-control delivery evidence`.
