# Verified-only Readiness Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a project choose a stricter meaning of "treated" (a verified control with passing sealed evidence) as a per-project readiness policy that every readiness surface, the report and the fingerprint follow consistently.

**Architecture:** `project.readinessPolicy` (absent = today's rule) mirrors the risk-model pattern. A pure module `src/lib/readiness-policy.ts` owns the policy lookup and the single `isTreated` definition; the analysis pulse, the report's priority rows, the report readiness gate, the narrative and the Markdown report read through it. A small editor card under the risk-matrix heatmap sets the policy with one undo-able edit.

**Tech Stack:** Tauri v2 (Rust unchanged), React 19, TypeScript, Vitest (node environment; component tests via `renderToStaticMarkup`), style-token lint.

**Spec:** `docs/superpowers/specs/2026-09-08-verified-only-readiness-gate-design.md`

## Global Constraints

- `src/lib/**` never imports from components/views; `src/lib/readiness-policy.ts` imports only `./controls`, `./control-evidence`, `./types` (no engine/reporting import — those import it).
- Commit messages are the conventional subjects given per task, nothing else — no trailer lines of any kind.
- Tests never assert on generated ids or timestamps. CSS uses tokens only (`npm run lint:styles` → `Styles OK.`).
- Strings verbatim: policy labels `Any active control` / `A verified control with passing evidence`; readiness hints `Add controls for every risk requiring treatment.` / `Verify a control with passing evidence for every risk requiring treatment.`; select `aria-label="Treatment counts as done when"`; warning `Switching the readiness policy demotes an approved report and can reopen treatment gaps.`; mutation label `Update readiness policy`; toasts `Readiness policy updated — treatment now requires a verified control with passing evidence` / `Readiness policy reset — any active control counts as treatment`; report/Markdown line `Readiness policy: <label>`; strict readiness detail `${n} risk${n === 1 ? " has" : "s have"} no verified, tested control.`; strict passed detail `Every assessed risk above the acceptance threshold has a verified control with passing evidence.`; strict narrative gap phrase `a verified, tested control`; strict coverage sentence `Verified controls with passing evidence cover every threat scenario above the acceptable risk threshold; residual-risk decisions still require engineering review.`
- The field is written only when the policy is `verified` and deleted on reset; projects without the field must keep their fingerprint byte-identical (the fingerprint spread is conditional on the field).
- Gates before every commit: `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`.

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/types.ts` | `TreatmentPolicy`, `ReadinessPolicy`, `Project.readinessPolicy?` |
| `src/lib/readiness-policy.ts` (new) | defaults, lookup, `treatingControls`/`isTreated`, labels, summary, hint |
| `src/lib/engine.ts` | `projectReadiness` treated/hint; Markdown treatment line and methodology line |
| `src/lib/reporting.ts` | `priorityRisks`, `reportReadiness` treatment check, `deterministicNarrative`, `reportFingerprint` |
| `src/components/ReportDocument.tsx` | methodology line |
| `src/components/ReadinessPolicyEditor.tsx` (new) | the card; `applyReadinessPolicy`, `saveReadinessPolicy` |
| `src/views/Reports.tsx` | renders the card under `RiskModelEditor` |
| `src/styles/report.css` | card spacing |

---

### Task 1: Policy type and the readiness-policy module

**Files:**
- Modify: `src/lib/types.ts` (after `riskModel?: RiskModel;` at ~line 401; add the two types next to `RiskModel`)
- Create: `src/lib/readiness-policy.ts`, `src/lib/readiness-policy.test.ts`

**Interfaces:**
- Produces (types): `TreatmentPolicy = "active" | "verified"`; `ReadinessPolicy { treatment: TreatmentPolicy }`; `Project.readinessPolicy?: ReadinessPolicy`.
- Produces (module): `TREATMENT_POLICIES: readonly TreatmentPolicy[]`; `READINESS_POLICY_LABELS: Record<TreatmentPolicy, string>`; `DEFAULT_READINESS_POLICY` (frozen `{ treatment: "active" }`); `isTreatmentPolicy(v): v is TreatmentPolicy`; `readinessPolicyOf(project | null | undefined): ReadinessPolicy`; `isDefaultReadinessPolicy(policy): boolean`; `treatingControls(project, threat, policy?): ResolvedControl[]`; `isTreated(project, threat, policy?): boolean`; `readinessPolicySummary(policy): string`; `treatmentPolicyHint(policy): string`.

- [ ] **Step 1: Types.** In `src/lib/types.ts` next to `RiskModel` add:

```ts
/** What makes a threat above the acceptable risk threshold count as treated. */
export type TreatmentPolicy = "active" | "verified";
export interface ReadinessPolicy {
  /** `active` (default): any non-rejected linked control. `verified`: a verified control whose latest sealed evidence passed. */
  treatment: TreatmentPolicy;
}
```

and in `Project` after `riskModel?: RiskModel;`:

```ts
  /** Readiness policy. Absent means the default (`treatment: "active"`); written only when stricter. */
  readinessPolicy?: ReadinessPolicy;
```

- [ ] **Step 2: Failing tests** — `src/lib/readiness-policy.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_READINESS_POLICY, isDefaultReadinessPolicy, isTreated, readinessPolicyOf, readinessPolicySummary, treatingControls, treatmentPolicyHint,
} from "./readiness-policy";
import { makeControl, makeControlLink, makeProject, makeThreat } from "./__fixtures__/project";
import type { Project, TestEvidenceRecord } from "./types";

function evidence(controlId: string, outcome: TestEvidenceRecord["outcome"], executedAt: string): TestEvidenceRecord {
  return {
    id: `${controlId}-${executedAt}`, title: "Test", type: "integration", outcome, executedAt, recordedAt: executedAt, recordedBy: "owner",
    componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: [controlId], recordDigest: "digest",
  };
}

function projectWith(records: TestEvidenceRecord[], controls: Project["controls"]): Project {
  const project = makeProject({ controls });
  project.continuousAssurance = { ...(project.continuousAssurance ?? ({} as never)), testEvidence: records } as Project["continuousAssurance"];
  return project;
}

const VERIFIED = { treatment: "verified" as const };

describe("readinessPolicyOf", () => {
  it("returns the frozen default when the field is absent or invalid", () => {
    expect(readinessPolicyOf(makeProject())).toBe(DEFAULT_READINESS_POLICY);
    expect(readinessPolicyOf({ readinessPolicy: { treatment: "strict" as never } })).toBe(DEFAULT_READINESS_POLICY);
    expect(readinessPolicyOf(null)).toBe(DEFAULT_READINESS_POLICY);
    expect(Object.isFrozen(DEFAULT_READINESS_POLICY)).toBe(true);
    expect(isDefaultReadinessPolicy({ treatment: "active" })).toBe(true);
    expect(isDefaultReadinessPolicy(VERIFIED)).toBe(false);
  });
  it("returns the stored policy when valid", () => {
    expect(readinessPolicyOf({ readinessPolicy: VERIFIED })).toEqual(VERIFIED);
  });
});

describe("treatingControls / isTreated", () => {
  const link = (id: string) => makeControlLink({ controlId: id });
  it("under the default policy any non-rejected control treats", () => {
    const project = projectWith([], [makeControl({ id: "p", status: "proposed" }), makeControl({ id: "r", status: "rejected" })]);
    expect(treatingControls(project, makeThreat({ controlLinks: [link("p"), link("r")] })).map((r) => r.control.id)).toEqual(["p"]);
    expect(isTreated(project, makeThreat({ controlLinks: [link("r")] }))).toBe(false);
  });
  it("under the verified policy only a verified control whose latest evidence passed treats", () => {
    const controls = [
      makeControl({ id: "v-pass", status: "verified" }),
      makeControl({ id: "v-fail", status: "verified" }),
      makeControl({ id: "v-blocked", status: "verified" }),
      makeControl({ id: "v-none", status: "verified" }),
      makeControl({ id: "i-pass", status: "implemented" }),
      makeControl({ id: "rej-pass", status: "rejected" }),
    ];
    const project = projectWith([
      evidence("v-pass", "passed", "2026-09-02T00:00:00.000Z"),
      evidence("v-fail", "passed", "2026-09-01T00:00:00.000Z"), evidence("v-fail", "failed", "2026-09-02T00:00:00.000Z"),
      evidence("v-blocked", "blocked", "2026-09-02T00:00:00.000Z"),
      evidence("i-pass", "passed", "2026-09-02T00:00:00.000Z"),
      evidence("rej-pass", "passed", "2026-09-02T00:00:00.000Z"),
    ], controls);
    const all = makeThreat({ controlLinks: controls.map((c) => link(c.id)) });
    expect(treatingControls(project, all, VERIFIED).map((r) => r.control.id)).toEqual(["v-pass"]);
    for (const id of ["v-fail", "v-blocked", "v-none", "i-pass", "rej-pass"]) {
      expect(isTreated(project, makeThreat({ controlLinks: [link(id)] }), VERIFIED)).toBe(false);
    }
    expect(isTreated(project, makeThreat({ controlLinks: [link("i-pass")] }))).toBe(true); // default policy still counts it
  });
});

describe("labels", () => {
  it("summarises and hints per policy", () => {
    expect(readinessPolicySummary(DEFAULT_READINESS_POLICY)).toBe("Any active control");
    expect(readinessPolicySummary(VERIFIED)).toBe("A verified control with passing evidence");
    expect(treatmentPolicyHint(DEFAULT_READINESS_POLICY)).toBe("Add controls for every risk requiring treatment.");
    expect(treatmentPolicyHint(VERIFIED)).toBe("Verify a control with passing evidence for every risk requiring treatment.");
  });
});
```

- [ ] **Step 3: Run** `npx vitest run src/lib/readiness-policy.test.ts` — expected: module not found.

- [ ] **Step 4: Implement** `src/lib/readiness-policy.ts`:

```ts
// oxTARA — the project's readiness policy: what makes a threat count as treated.
//
// One definition, read by the analysis pulse (engine.projectReadiness), the report's
// priority rows and readiness gate (reporting.ts) and the report prose, so switching the
// policy moves every surface together. Absent on a project means today's rule.
import { activeControls, controlsOf, type ResolvedControl } from "./controls";
import { controlEvidenceSummary } from "./control-evidence";
import type { Project, ReadinessPolicy, ThreatScenario, TreatmentPolicy } from "./types";

export const TREATMENT_POLICIES: readonly TreatmentPolicy[] = ["active", "verified"];

export const READINESS_POLICY_LABELS: Record<TreatmentPolicy, string> = {
  active: "Any active control",
  verified: "A verified control with passing evidence",
};

export const DEFAULT_READINESS_POLICY: ReadinessPolicy = Object.freeze<ReadinessPolicy>({ treatment: "active" });

export function isTreatmentPolicy(value: unknown): value is TreatmentPolicy {
  return typeof value === "string" && (TREATMENT_POLICIES as readonly string[]).includes(value);
}

/** The stored policy when valid, else the frozen default singleton. */
export function readinessPolicyOf(project: Pick<Project, "readinessPolicy"> | null | undefined): ReadinessPolicy {
  const policy = project?.readinessPolicy;
  return policy && isTreatmentPolicy(policy.treatment) ? policy : DEFAULT_READINESS_POLICY;
}

export function isDefaultReadinessPolicy(policy: ReadinessPolicy): boolean {
  return policy.treatment === DEFAULT_READINESS_POLICY.treatment;
}

/**
 * The linked controls that count as treating `threat` under `policy`. `active`: every
 * non-rejected control. `verified`: only a verified control whose latest sealed evidence
 * record passed — a status click alone never clears the strict gate.
 */
export function treatingControls(project: Project, threat: ThreatScenario, policy: ReadinessPolicy = DEFAULT_READINESS_POLICY): ResolvedControl[] {
  if (policy.treatment === "active") return activeControls(project, threat);
  return controlsOf(project, threat).filter(({ control }) =>
    control.status === "verified" && controlEvidenceSummary(project, control.id).latest?.outcome === "passed");
}

export function isTreated(project: Project, threat: ThreatScenario, policy: ReadinessPolicy = DEFAULT_READINESS_POLICY): boolean {
  return treatingControls(project, threat, policy).length > 0;
}

export function readinessPolicySummary(policy: ReadinessPolicy): string {
  return READINESS_POLICY_LABELS[policy.treatment];
}

/** The "Risk treatment" readiness step's hint under the policy. */
export function treatmentPolicyHint(policy: ReadinessPolicy): string {
  return policy.treatment === "verified"
    ? "Verify a control with passing evidence for every risk requiring treatment."
    : "Add controls for every risk requiring treatment.";
}
```

- [ ] **Step 5: Run** the test → PASS; `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`.

- [ ] **Step 6: Commit** — `feat(tara): add the per-project readiness policy and its single definition of treated`.

---

### Task 2: Readiness, report rows, gate, prose, fingerprint and methodology follow the policy

**Files:**
- Modify: `src/lib/engine.ts:302` (`treated`), `:335` (the treatment definition tuple), `:636-640` (Markdown treatment line), `:752-756` (methodology), `src/lib/reporting.ts:220` (`treatmentState`), `:359` (`highWithoutTreatment`), `:424-428` (treatment check detail), `:688-691` (narrative sentences), `:156` (fingerprint spread), `src/components/ReportDocument.tsx:272-276`
- Test: `src/lib/engine.test.ts`, `src/lib/reporting.test.ts`, `src/components/ReportDocument.test.tsx`

**Interfaces:**
- Consumes: Task 1.
- Produces: `projectReadiness(...).openTreatmentCount`/`steps[treatment].detail` follow the policy; `PriorityRiskRow.treatmentState` follows it; `reportReadiness` treatment check detail strings; `reportFingerprint` includes `readinessPolicy` when set; Markdown methodology line `Readiness policy: <label>.`; Report Studio methodology line `Readiness policy: <label>`.

- [ ] **Step 1: Failing tests.**
  - `engine.test.ts`: reuse the "closes the treatment gap once a control exists" fixture (proposed control, one threat needing treatment): with `readinessPolicy: { treatment: "verified" }` → `openTreatmentCount` 1 and the treatment step detail is the strict hint; make the control `verified` with a passing evidence record (`continuousAssurance.testEvidence` as in `control-evidence.test.ts`) → 0; the default project's step detail is the default hint. Markdown: under the strict policy the treatment line reads `controls defined (1, 0 implemented, 0 verified with evidence)` when the control is proposed, and the methodology contains `Readiness policy: A verified control with passing evidence.`; the default project prints `Readiness policy: Any active control.` and the treatment line has no `verified with evidence` part.
  - `reporting.test.ts`: `priorityRisks` `treatmentState` is `gap` under the strict policy for a proposed control and `covered` once verified + passing evidence; `reportReadiness` treatment check under the strict policy: blocking with detail `1 risk has no verified, tested control.`, passed with `Every assessed risk above the acceptance threshold has a verified control with passing evidence.` (default details unchanged — keep the existing tests green); `deterministicNarrative` under the strict policy contains `a verified, tested control` when a gap exists and the strict coverage sentence when none; `reportFingerprint` differs between a project without the field and the same project with `{ treatment: "verified" }`; the existing legacy golden `fp1-aa5da715210e13f2` (project without the field) stays unchanged.
  - `ReportDocument.test.tsx`: the methodology block contains `Readiness policy: Any active control` for a default project and `Readiness policy: A verified control with passing evidence` for a strict one.

- [ ] **Step 2: Run** the three files — expected failures.

- [ ] **Step 3: Engine.** Import `isTreated, readinessPolicyOf, readinessPolicySummary, treatingControls, treatmentPolicyHint` from `./readiness-policy`. In `projectReadiness` after `const model = riskModelOf(p);` add `const policy = readinessPolicyOf(p);` and change `treated` to `treatmentRequired.filter(({ threat }) => isTreated(p, threat, policy))`. The `definitions` tuple list is `as const`; replace its treatment entry's literal detail with `treatmentPolicyHint(policy)` (keep `as const` on the other entries by building the array as `[...] as const` is no longer possible with a computed value — declare it `readonly (readonly [string, string, string])[]` or type the tuple explicitly; keep `id` values unchanged). In `generateReport` the treatment line: compute `const policy = readinessPolicyOf(p);` once near `model`; when `policy.treatment === "verified"` append `, ${treatingControls(p, threat, policy).length} verified with evidence` inside the `controls defined (…)` parentheses after `M implemented`; leave the default line unchanged. Methodology: after the risk-matrix prose `push(...)` at ~755 and its blank line, add `push(\`Readiness policy: ${readinessPolicySummary(policy)}.\`); push();`.

- [ ] **Step 4: Reporting.** Import `isTreated, readinessPolicyOf` from `./readiness-policy`. `priorityRisks`: `const policy = readinessPolicyOf(project);` and `treatmentState: … : isTreated(project, threat, policy) ? "covered" : "gap"`. `reportReadiness`: `const policy = readinessPolicyOf(project);`; `highWithoutTreatment` uses `!isTreated(project, threat, policy)` in place of the `activeControls(...).length === 0` test; the treatment check detail:

```ts
      detail: highWithoutTreatment.length
        ? (policy.treatment === "verified"
          ? `${highWithoutTreatment.length} risk${highWithoutTreatment.length === 1 ? " has" : "s have"} no verified, tested control.`
          : /* existing default sentence unchanged */)
        : (policy.treatment === "verified"
          ? "Every assessed risk above the acceptance threshold has a verified control with passing evidence."
          : /* existing default passed sentence unchanged */),
```

`deterministicNarrative`: `const policy = readinessPolicyOf(project);` then the gap sentence uses `${policy.treatment === "verified" ? "a verified, tested control" : "a proposed mitigation"}` and the coverage sentence is the strict one under `verified`, the existing one otherwise. `reportFingerprint`: after the `riskModel` spread add

```ts
      // The readiness policy changes what the report claims about treatment, so an approved
      // report must notice a switch — conditional on the field so untouched projects keep their
      // fingerprint.
      ...(project.readinessPolicy ? { readinessPolicy: project.readinessPolicy } : {}),
```

- [ ] **Step 5: Report Studio.** In `ReportDocument.tsx` after `<p>{riskModelSummary(model)}</p>` add `<p>Readiness policy: {readinessPolicySummary(readinessPolicyOf(project))}</p>` (import both from `../lib/readiness-policy`).

- [ ] **Step 6: Gates and commit** — `feat(tara): make every treatment gate, claim and methodology line follow the readiness policy`.

---

### Task 3: Readiness policy editor card

**Files:**
- Create: `src/components/ReadinessPolicyEditor.tsx`, `src/components/ReadinessPolicyEditor.test.tsx`
- Modify: `src/views/Reports.tsx:359` (render after `RiskModelEditor`), `src/styles/report.css` (next to `.report-matrix-card`)
- Test: `src/components/ReadinessPolicyEditor.test.tsx`

**Interfaces:**
- Produces: `applyReadinessPolicy(p: Project, policy: ReadinessPolicy): void` (deletes the field when default, else sets `{ treatment }` fresh); `READINESS_POLICY_EDIT_LABEL = "Update readiness policy"`; `saveReadinessPolicy(app: Pick<AppContext, "mutateProject" | "toast">, policy: ReadinessPolicy): void`; `ReadinessPolicyEditor({ project, initialDraft? })` where `initialDraft?: TreatmentPolicy` is a test seam.

- [ ] **Step 1: Failing tests** — `src/components/ReadinessPolicyEditor.test.tsx` (mock `../lib/store` like `RiskModelEditor.test.tsx` does: `useApp: () => ({ mutateProject, toast })` with `vi.fn()` spies):

```ts
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadinessPolicyEditor, READINESS_POLICY_EDIT_LABEL, applyReadinessPolicy, saveReadinessPolicy } from "./ReadinessPolicyEditor";
import { makeProject } from "../lib/__fixtures__/project";

vi.mock("../lib/store", () => ({ useApp: () => ({ mutateProject: vi.fn(), toast: vi.fn(), current: null }) }));

describe("ReadinessPolicyEditor", () => {
  it("renders the default policy with Save disabled and the caption", () => {
    const html = renderToStaticMarkup(<ReadinessPolicyEditor project={makeProject()} />);
    expect(html).toContain('aria-label="Treatment counts as done when"');
    expect(html).toMatch(/<option value="active" selected="">Any active control<\/option>/);
    expect(html).toContain("Readiness policy: Any active control");
    expect(html).not.toContain("Switching the readiness policy");
    const save = html.split("<button").find((chunk) => chunk.includes(">Save<") || chunk.includes(">Save "));
    expect(save).toContain("disabled");
  });
  it("renders the warning and an enabled Save for a changed draft, and the strict caption for a strict project", () => {
    const html = renderToStaticMarkup(<ReadinessPolicyEditor project={makeProject()} initialDraft="verified" />);
    expect(html).toContain("Switching the readiness policy demotes an approved report and can reopen treatment gaps.");
    const save = html.split("<button").find((chunk) => chunk.includes(">Save<") || chunk.includes(">Save "));
    expect(save).not.toContain("disabled");
    const strict = renderToStaticMarkup(<ReadinessPolicyEditor project={makeProject({ readinessPolicy: { treatment: "verified" } })} />);
    expect(strict).toContain("Readiness policy: A verified control with passing evidence");
  });
});

describe("applyReadinessPolicy / saveReadinessPolicy", () => {
  it("deletes the field for the default and sets a fresh copy for verified", () => {
    const project = makeProject({ readinessPolicy: { treatment: "verified" } });
    applyReadinessPolicy(project, { treatment: "active" });
    expect("readinessPolicy" in project).toBe(false);
    const policy = { treatment: "verified" as const };
    applyReadinessPolicy(project, policy);
    expect(project.readinessPolicy).toEqual(policy);
    expect(project.readinessPolicy).not.toBe(policy);
  });
  it("saves under the exact label and toasts per outcome", () => {
    const mutateProject = vi.fn((fn: (p: ReturnType<typeof makeProject>) => void) => { fn(makeProject()); });
    const toast = vi.fn();
    saveReadinessPolicy({ mutateProject, toast } as never, { treatment: "verified" });
    expect(mutateProject).toHaveBeenCalledWith(expect.any(Function), READINESS_POLICY_EDIT_LABEL);
    expect(toast).toHaveBeenCalledWith("Readiness policy updated — treatment now requires a verified control with passing evidence");
    saveReadinessPolicy({ mutateProject, toast } as never, { treatment: "active" });
    expect(toast).toHaveBeenLastCalledWith("Readiness policy reset — any active control counts as treatment");
  });
});
```

- [ ] **Step 2: Run** — expected: module not found.

- [ ] **Step 3: Implement** `src/components/ReadinessPolicyEditor.tsx`:

```tsx
// oxTARA — the Risk matrix tab's readiness-policy card (what counts as "treated").
import React, { useEffect, useState } from "react";
import { IconCheck, IconWarning } from "./icons";
import { Button, Card, Field, Select } from "./ui";
import type { AppContext } from "../lib/commands";
import { useApp } from "../lib/store";
import { isDefaultReadinessPolicy, READINESS_POLICY_LABELS, readinessPolicyOf, readinessPolicySummary, TREATMENT_POLICIES } from "../lib/readiness-policy";
import type { Project, ReadinessPolicy, TreatmentPolicy } from "../lib/types";

/** Writes the policy onto the project: the field is deleted for the default and set to a fresh copy otherwise. */
export function applyReadinessPolicy(p: Project, policy: ReadinessPolicy): void {
  if (isDefaultReadinessPolicy(policy)) delete p.readinessPolicy;
  else p.readinessPolicy = { treatment: policy.treatment };
}

export const READINESS_POLICY_EDIT_LABEL = "Update readiness policy";

export function saveReadinessPolicy(app: Pick<AppContext, "mutateProject" | "toast">, policy: ReadinessPolicy): void {
  app.mutateProject((p) => applyReadinessPolicy(p, policy), READINESS_POLICY_EDIT_LABEL);
  app.toast(isDefaultReadinessPolicy(policy)
    ? "Readiness policy reset — any active control counts as treatment"
    : "Readiness policy updated — treatment now requires a verified control with passing evidence");
}

export function ReadinessPolicyEditor({ project, initialDraft }: { project: Project; initialDraft?: TreatmentPolicy }) {
  const app = useApp();
  const current = readinessPolicyOf(project);
  const [draft, setDraft] = useState<TreatmentPolicy>(initialDraft ?? current.treatment);
  // Follow an external change (undo, import) so the select never shows a stale draft.
  useEffect(() => { setDraft(current.treatment); }, [current.treatment]);
  const changed = draft !== current.treatment;
  return (
    <Card className="report-matrix-card readiness-policy-card">
      <div className="risk-model-toolbar">
        <Field label="Treatment counts as done when">
          <Select aria-label="Treatment counts as done when" value={draft} onChange={(e) => setDraft(e.target.value as TreatmentPolicy)}
            options={TREATMENT_POLICIES.map((policy) => ({ value: policy, label: READINESS_POLICY_LABELS[policy] }))} />
        </Field>
        <Button variant="primary" size="sm" icon={<IconCheck size={13} />} disabled={!changed} onClick={() => saveReadinessPolicy(app, { treatment: draft })}>Save</Button>
      </div>
      {changed && <p className="risk-model-warning"><IconWarning size={14} /> Switching the readiness policy demotes an approved report and can reopen treatment gaps.</p>}
      <p className="risk-model-caption">Readiness policy: {readinessPolicySummary(current)}</p>
    </Card>
  );
}
```

`risk-model-caption` does not exist yet: add `.risk-model-caption { margin: 0; color: var(--text-tertiary); font-size: var(--text-sm-size); }` to `report.css` next to `.risk-model-warning`. `Select` (from `./ui`) takes `options: { value: string; label: string }[]` plus native select props; `Field` takes `label`.

- [ ] **Step 4: Wire and style.** In `Reports.tsx` after `<RiskModelEditor project={project} heat={heat} />` add `<ReadinessPolicyEditor project={project} />` (import from `../components/ReadinessPolicyEditor`). In `report.css` next to `.report-matrix-card`: `.readiness-policy-card { margin-top: var(--space-4); }`.

- [ ] **Step 5: Gates and commit** — `feat(tara): choose the project's readiness policy in the Risk matrix tab`.

---

### Task 4: Verification, browser walkthrough and documentation

**Files:**
- Create: `artifacts/verified-only-readiness-gate-2026-09-08/README.md` plus screenshots
- Modify: `docs/product/2026-09-07-engineering-workflow.md` (append a section), `README.md` (Methodology: one sentence on the readiness policy)

- [ ] **Step 1: Gates.** `npx tsc --noEmit && npm run lint:styles && npm run test:run && npm run build`; record totals (main before this branch: 97 files / 1981 tests).

- [ ] **Step 2: Browser walkthrough** (`npm run dev`, Chrome, browser persistence, the colleague-copy project which has a control with passing evidence). Capture:
  1. `01-readiness-policy-card-default.jpg` — Reports → Risk matrix: the card under the heatmap, "Any active control", Save disabled, caption.
  2. `02-policy-switched-warning.jpg` — select "A verified control with passing evidence": the warning line and Save enabled.
  3. `03-saved-treatment-gaps-reopen.jpg` — after Save: toast; Analysis pulse and the dashboard tile show treatment gaps for threats whose controls are only proposed/implemented; the "Risk treatment" step hint reads the strict sentence.
  4. `04-report-readiness-strict-detail.jpg` — Report Studio readiness: "Priority-risk treatment" blocking with "N risks have no verified, tested control." and the fingerprint changed.
  5. `05-methodology-readiness-policy.jpg` — the methodology block: "Readiness policy: A verified control with passing evidence" under the risk model summary.
  6. `06-gap-closed-by-verified-evidence.jpg` — set the tested control (MT-004) to Verified: its threat's gap closes (Analysis pulse / register), the others stay open.
  7. `07-policy-reset.jpg` — reset to "Any active control": toast, gaps back to the default rule, field removed.
  Verify without a screenshot: the Markdown export contains the policy line and the `verified with evidence` count.

- [ ] **Step 3: Docs.** Artifacts README in the established format (summary, verification numbers, walkthrough list, effects: fingerprint moves only when the policy is set; open-treatment counts may rise; no migration). Product doc section "## Verified-only readiness gate delivered": the per-project policy, the single definition of treated, the surfaces that follow it, what does not (decision gates, assurance case, canvas lens keyed on threat status, baseline comparison), the editor, non-goals, validation line. README Methodology paragraph: one sentence that a project can require a verified control with passing evidence for a risk to count as treated (Reports → Risk matrix).

- [ ] **Step 4: Commit** — `docs(tara): record verified-only readiness gate delivery evidence`.
