# Configurable Risk Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a project carry its own 5×5 risk matrix and acceptance threshold, threaded through every risk consumer, editable from the Risk matrix tab, printed in reports, and absent-means-default so existing projects are untouched.

**Architecture:** A pure module `src/lib/risk-model.ts` owns the default, the project accessor, validation and the summary text. The six engine leaf functions gain a trailing `model = DEFAULT_RISK_MODEL` parameter (so test call sites keep compiling); every project-level function derives `riskModelOf(project)` once; every component passes the model at its call site. The editor lives in the existing Reports → Risk matrix tab.

**Tech Stack:** React 19 + TypeScript, Vitest (node, `renderToStaticMarkup`). No Rust change.

**Spec:** `docs/superpowers/specs/2026-09-07-configurable-risk-model-design.md`

## Global Constraints

- `RiskModel = { matrix: RiskValue[][] /* [feasibility-1][impact-1] */, acceptableMax: 1|2|3|4 }`; `project.riskModel` is written only when it differs from the default and deleted on reset.
- Validation: 5 rows × 5 integers in 1..5, non-decreasing left→right per row and top→bottom per column, `acceptableMax` in 1..4. An invalid stored model falls back to the default via `riskModelOf`.
- Every risk-deriving call site in `src/` (non-test) passes the project's model; none is left on the default when a project is in scope.
- Derived prose never hard-codes "2"/"≤ 2"/"> 2": use `model.acceptableMax` and `RISK_NAMES`.
- `src/lib/**` must not import from components/views. CSS tokens only. Tests never assert on generated ids or timestamps.
- Commit after every task with NO trailer lines. Run `npx tsc --noEmit`, the task's tests, then `npm run test:run` before each commit.

---

### Task 1: Risk model module and engine threading

**Files:**
- Modify: `src/lib/types.ts`
- Create: `src/lib/risk-model.ts`, `src/lib/risk-model.test.ts`
- Modify: `src/lib/engine.ts` (leaf functions, `summarizeProject`, `projectReadiness`, `generateReport`), `src/lib/engine.test.ts`

**Interfaces:**
- `types.ts`: `AcceptableRiskMax = 1 | 2 | 3 | 4`; `RiskModel { matrix: RiskValue[][]; acceptableMax: AcceptableRiskMax }`; `Project.riskModel?: RiskModel`.
- `risk-model.ts`: `DEFAULT_RISK_MATRIX`, `DEFAULT_RISK_MODEL`, `riskModelOf(project)`, `isDefaultRiskModel(model)`, `validateRiskModel(model: unknown): string | null`, `riskModelSummary(model): string`, `ACCEPTABLE_MAX_OPTIONS: AcceptableRiskMax[] = [1, 2, 3, 4]`.
- `engine.ts`: `riskValue(af, impact, model = DEFAULT_RISK_MODEL)`, `isRiskAcceptable(r, model = DEFAULT_RISK_MODEL)`, `attackPathRisk(asset, path, method, model = DEFAULT_RISK_MODEL)`, `threatRisk(asset, threat, method, model = DEFAULT_RISK_MODEL)`; `RISK_MATRIX` constant removed.

- [ ] **Step 1: Types.** Add to `types.ts` before `Project`:

```ts
export type AcceptableRiskMax = 1 | 2 | 3 | 4;

/**
 * A project's risk rating policy. Absent means the ISO/SAE 21434-style default
 * (DEFAULT_RISK_MODEL in risk-model.ts). Written only when it differs from the default,
 * so untouched projects keep their report fingerprints and baselines.
 */
export interface RiskModel {
  /** [feasibility - 1][impact - 1] → risk value. Non-decreasing along both axes. */
  matrix: RiskValue[][];
  /** Risk values ≤ this are acceptable; above it an attack path needs a treatment decision. */
  acceptableMax: AcceptableRiskMax;
}
```

and `riskModel?: RiskModel;` on `Project` after `recordRefs`.

- [ ] **Step 2: Failing tests.** Create `src/lib/risk-model.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_MODEL, isDefaultRiskModel, riskModelOf, riskModelSummary, validateRiskModel } from "./risk-model";
import { makeProject } from "./__fixtures__/project";
import type { RiskModel } from "./types";

const custom = (): RiskModel => ({ matrix: DEFAULT_RISK_MODEL.matrix.map((row) => [...row]), acceptableMax: 3 });

describe("riskModelOf", () => {
  it("returns the default when the project has none or an invalid one", () => {
    expect(riskModelOf(makeProject())).toBe(DEFAULT_RISK_MODEL);
    expect(riskModelOf(null)).toBe(DEFAULT_RISK_MODEL);
    expect(riskModelOf({ riskModel: { matrix: [[1]], acceptableMax: 2 } as RiskModel })).toBe(DEFAULT_RISK_MODEL);
  });
  it("returns the project's valid model", () => {
    const model = custom();
    expect(riskModelOf(makeProject({ riskModel: model }))).toBe(model);
  });
});

describe("validateRiskModel", () => {
  it("accepts the default and a valid custom model", () => {
    expect(validateRiskModel(DEFAULT_RISK_MODEL)).toBeNull();
    expect(validateRiskModel(custom())).toBeNull();
  });
  it("names the first violation", () => {
    expect(validateRiskModel(null)).toBe("The risk model must be an object.");
    expect(validateRiskModel({ matrix: [[1, 1, 1, 1, 1]], acceptableMax: 2 })).toBe("The matrix must have 5 rows.");
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 2 ? [1, 2, 2, 3] : [...r])), acceptableMax: 2 })).toBe("Row 3 must have 5 cells.");
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 0 ? [1, 1, 6, 2, 2] : [...r])), acceptableMax: 2 })).toBe("Row 1, column 3 must be a risk value from 1 to 5.");
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 2 ? [1, 2, 1, 3, 3] : [...r])), acceptableMax: 2 })).toBe("Row 3, column 3 is lower than the cell to its left.");
    expect(validateRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r, i) => (i === 3 ? [1, 1, 1, 1, 1] : [...r])), acceptableMax: 2 })).toBe("Row 4, column 1 is lower than the cell above it.");
    expect(validateRiskModel({ ...custom(), acceptableMax: 5 })).toBe("The acceptable maximum must be a risk value from 1 to 4.");
  });
});

describe("summary and equality", () => {
  it("recognises the default by value and describes both cases", () => {
    expect(isDefaultRiskModel({ matrix: DEFAULT_RISK_MODEL.matrix.map((r) => [...r]), acceptableMax: 2 })).toBe(true);
    expect(isDefaultRiskModel(custom())).toBe(false);
    expect(riskModelSummary(DEFAULT_RISK_MODEL)).toBe("ISO/SAE 21434 default · acceptable up to low (2)");
    expect(riskModelSummary(custom())).toBe("Custom matrix · acceptable up to medium (3)");
  });
});
```

Append to `src/lib/engine.test.ts`:

```ts
describe("custom risk model", () => {
  const strict: RiskModel = { matrix: [[1, 2, 3, 4, 5], [2, 2, 3, 4, 5], [3, 3, 3, 4, 5], [4, 4, 4, 4, 5], [5, 5, 5, 5, 5]], acceptableMax: 1 };
  it("rates through the project's matrix and threshold", () => {
    expect(riskValue(1, 5)).toBe(2);
    expect(riskValue(1, 5, strict)).toBe(5);
    expect(isRiskAcceptable(2)).toBe(true);
    expect(isRiskAcceptable(2, strict)).toBe(false);
  });
  it("moves the treatment population and risk counts with the project's model", () => {
    const path = makeAttackPath({ feasibility: FEAS(1) });
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [makeThreat({ attackPaths: [path] })] });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    expect(summarizeProject(project, "max").riskCounts[2]).toBe(1);
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(0);
    project.riskModel = strict;
    expect(summarizeProject(project, "max").riskCounts[5]).toBe(1);
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(1);
  });
  it("prints the project's matrix and threshold in the Markdown report", () => {
    const project = makeProject({ riskModel: strict });
    const md = generateReport(project, "max");
    expect(md).toContain("| 1 | 1 | 2 | 3 | 4 | 5 |");
    expect(md).toContain("Values ≤ 1 are considered acceptable");
    expect(md).toContain("custom risk model");
    expect(generateReport(makeProject(), "max")).toContain("Values ≤ 2 are considered acceptable");
  });
});
```

(Import `RiskModel` type, `riskValue`, `isRiskAcceptable`, `summarizeProject`, `projectReadiness`, `generateReport` as needed.)

- [ ] **Step 3: Run to verify they fail.**

- [ ] **Step 4: Implement `src/lib/risk-model.ts`**

```ts
// oxTARA — a project's risk rating policy: the 5x5 matrix and the acceptance threshold.
// Absent on a project means the ISO/SAE 21434-style default below, so nothing migrates.
import { RISK_NAMES } from "./engine";
import type { AcceptableRiskMax, Project, RiskModel, RiskValue } from "./types";

export const DEFAULT_RISK_MATRIX: RiskValue[][] = [
  [1, 1, 1, 2, 2],
  [1, 1, 2, 2, 3],
  [1, 2, 2, 3, 3],
  [2, 2, 3, 3, 4],
  [2, 3, 3, 4, 5],
];

export const DEFAULT_RISK_MODEL: RiskModel = { matrix: DEFAULT_RISK_MATRIX, acceptableMax: 2 };
export const ACCEPTABLE_MAX_OPTIONS: AcceptableRiskMax[] = [1, 2, 3, 4];

const isRiskValue = (v: unknown): v is RiskValue => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;

/** A sentence naming the first rule the model breaks, or null when it is valid. */
export function validateRiskModel(model: unknown): string | null {
  if (typeof model !== "object" || model === null) return "The risk model must be an object.";
  const { matrix, acceptableMax } = model as Partial<RiskModel>;
  if (!Array.isArray(matrix) || matrix.length !== 5) return "The matrix must have 5 rows.";
  for (const [r, row] of matrix.entries()) {
    if (!Array.isArray(row) || row.length !== 5) return `Row ${r + 1} must have 5 cells.`;
    for (const [c, cell] of row.entries()) {
      if (!isRiskValue(cell)) return `Row ${r + 1}, column ${c + 1} must be a risk value from 1 to 5.`;
      if (c > 0 && cell < row[c - 1]) return `Row ${r + 1}, column ${c + 1} is lower than the cell to its left.`;
      if (r > 0 && cell < matrix[r - 1][c]) return `Row ${r + 1}, column ${c + 1} is lower than the cell above it.`;
    }
  }
  if (!Number.isInteger(acceptableMax) || (acceptableMax as number) < 1 || (acceptableMax as number) > 4) return "The acceptable maximum must be a risk value from 1 to 4.";
  return null;
}

/** The project's model when present and valid, else the default. */
export function riskModelOf(project: Pick<Project, "riskModel"> | null | undefined): RiskModel {
  const model = project?.riskModel;
  return model && validateRiskModel(model) === null ? model : DEFAULT_RISK_MODEL;
}

export function isDefaultRiskModel(model: RiskModel): boolean {
  return model.acceptableMax === DEFAULT_RISK_MODEL.acceptableMax
    && model.matrix.every((row, r) => row.every((cell, c) => cell === DEFAULT_RISK_MATRIX[r][c]));
}

export function riskModelSummary(model: RiskModel): string {
  const threshold = `acceptable up to ${RISK_NAMES[model.acceptableMax]} (${model.acceptableMax})`;
  return `${isDefaultRiskModel(model) ? "ISO/SAE 21434 default" : "Custom matrix"} · ${threshold}`;
}
```

`RISK_NAMES` lives in `engine.ts`, and `engine.ts` must import `DEFAULT_RISK_MODEL` from this module — a runtime cycle. Break it the way `uid` was: move `RISK_NAMES`, `RISK_LABELS` and `RISK_ORDER` into `src/lib/risk-labels.ts` (verbatim) and have `engine.ts` re-export them (`export { RISK_NAMES, RISK_LABELS, RISK_ORDER } from "./risk-labels";`) so every existing importer keeps working; `risk-model.ts` imports from `./risk-labels`.

- [ ] **Step 5: Engine.** In `engine.ts`: delete the private `RISK_MATRIX`; import `DEFAULT_RISK_MODEL, riskModelOf` from `./risk-model`;

```ts
export function riskValue(af: number, impact: number, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue {
  return model.matrix[clamp(af, 1, 5) - 1][clamp(impact, 1, 5) - 1];
}
export function isRiskAcceptable(r: RiskValue | null, model: RiskModel = DEFAULT_RISK_MODEL): boolean {
  return r !== null && r <= model.acceptableMax;
}
export function attackPathRisk(asset: Asset, path: AttackPath, method: FeasibilityMethod, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue | null { /* pass model to riskValue */ }
export function threatRisk(asset: Asset, threat: ThreatScenario, method: FeasibilityMethod, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue | null { /* pass model to attackPathRisk */ }
```

In `summarizeProject`, `projectReadiness` and `generateReport` add `const model = riskModelOf(p)` (or `project`) at the top and pass it to every `threatRisk`/`attackPathRisk`/`isRiskAcceptable`/`recordedResidualRisk` call. In `generateReport`'s methodology section print `model.matrix` rows, prefix the sentence with `Risk value = f(...) using the 5×5 matrix below (${isDefaultRiskModel(model) ? "ISO/SAE 21434 style" : "custom risk model"}).`, and replace the three "≤ 2" strings with `` `Values ≤ ${model.acceptableMax} are considered acceptable.` `` / `` `(risk value ≤ ${model.acceptableMax})` ``.

- [ ] **Step 6: Run tests, typecheck, full suite.** Expect other lib callers to still compile (they use the default for now; Task 2 threads them). Commit — `feat(tara): add a per-project risk model to the engine`.

---

### Task 2: Thread the model through every lib consumer

**Files:**
- Modify: `src/lib/treatment.ts`, `src/lib/reporting.ts`, `src/lib/risk-register.ts`, `src/lib/controls-register.ts`, `src/lib/assurance.ts`, `src/lib/canvas-overlays.ts`, `src/lib/assessment-changes.ts`, `src/lib/assessment-diff.ts`
- Test: one custom-model case in each of `treatment.test.ts`, `reporting.test.ts`, `risk-register.test.ts`, `controls-register.test.ts`, `assurance.test.ts`, `canvas-overlays.test.ts`, `assessment-changes.test.ts`

**Interfaces:**
- `treatment.ts`: `residualRisk(asset, path, method, model = DEFAULT_RISK_MODEL)`, `recordedResidualRisk(asset, path, method, model = DEFAULT_RISK_MODEL)`; `treatmentSummary(project, method)` derives the model internally.
- `reporting.ts`: `priorityRisks`, `treatmentDecisionRows`, `reportReadiness`, `reportClaims`, `deterministicNarrative` derive `riskModelOf(project)`; `reportFingerprint` adds `...(project.riskModel ? { riskModel: project.riskModel } : {})` (conditional, like `assurance`).
- `risk-register.ts` and `controls-register.ts`: derive the model inside `buildRiskRegister` / `buildControlsRegister`; `RiskRegisterRow` gains `acceptable: boolean` (so the component no longer calls `isRiskAcceptable` itself).
- `assurance.ts`: `priorityThreats` and `assuranceReadiness` derive the model.
- `canvas-overlays.ts` `buildThreatIndex(project, method, …)`: derive the model.
- `assessment-changes.ts`: project scope group gains `riskModel: project.riskModel`.
- `assessment-diff.ts`: labels `riskModel: "Risk model"`, `acceptableMax: "Acceptable up to"`, `matrix: "Matrix"`.

- [ ] **Step 1: Failing tests** — for each file, one test of this shape (adapt fixtures to the file's helpers):

```ts
it("uses the project's risk model, not the default", () => {
  const strict: RiskModel = { matrix: [[1, 2, 3, 4, 5], [2, 2, 3, 4, 5], [3, 3, 3, 4, 5], [4, 4, 4, 4, 5], [5, 5, 5, 5, 5]], acceptableMax: 1 };
  // a path with FEAS(1) and IMPACT(4) is risk 2 (acceptable) by default and risk 5 under `strict`
  …assert the function's output flips (treatment required / status "treatment" / row.risk 5 / register acceptable=false / overlay "unacceptable" focus includes it / assurance goal coverage counts it)…
});
```

`assessment-changes.test.ts`: seal a baseline, set `project.riskModel = strict`, assert every path change lists "Scope" in `fields`, `details` contain a `Risk model`-group/field entry, and a path with a recorded decision has `decisionNeedsReview: true`. `reporting.test.ts`: `reportFingerprint` differs after setting `riskModel` and is unchanged when the field is absent.

- [ ] **Step 2: Implement** exactly as the Interfaces list; every call site listed by `grep -n "isRiskAcceptable(\|attackPathRisk(\|threatRisk(\|riskValue(\|residualRisk(\|recordedResidualRisk(" src/lib/*.ts` must pass `model`. `RiskRegister.tsx` will switch to `row.acceptable` in Task 3.

- [ ] **Step 3: Tests, typecheck, full suite. Commit** — `feat(tara): rate every projection through the project's risk model`.

---

### Task 3: Components and Report Studio

**Files:**
- Modify: `src/components/builder/AssetEditor.tsx`, `src/components/builder/RiskRegister.tsx`, `src/components/builder/AssessmentChanges.tsx`, `src/components/assurance/TreatmentPanel.tsx`, `src/components/assurance/GoalsPanel.tsx`, `src/components/ReportDocument.tsx`, `src/views/Reports.tsx` (heatmap only)
- Test: `src/components/ReportDocument.test.tsx`, `src/components/builder/AssetEditor.test.tsx`

**Interfaces:** every component call passes `riskModelOf(project)` (prop) or `riskModelOf(app.current)`; `RiskRegister.tsx` uses `row.acceptable`; `TreatmentPanel.collectTreatmentEntries` and `residualStatus` take the model; `ReportDocument` prints the derived threshold sentence (`Every risk requiring treatment (risk value > ${model.acceptableMax}) …`) and a compact "Risk model" block in the methodology area: `riskModelSummary(model)` plus a 5×5 table `report-risk-model-table` (rows AF 1–5, columns impact 1–5, cell = risk name) — always printed so a reader can see the policy; `Reports.tsx` heatmap uses `riskValue(f, i, model)`.

- [ ] **Step 1: Failing tests.** `ReportDocument.test.tsx`: a project with `riskModel: strict` renders `Custom matrix · acceptable up to none (1)` and `risk value &gt; 1`, and the default project renders `ISO/SAE 21434 default` and `risk value &gt; 2`. `AssetEditor.test.tsx`: extend the mock's `current` with `riskModel: strict` in one test and assert an attack-path row of FEAS(1)/IMPACT(4) shows `risk 5` (the row prints `AF x · risk y`).

- [ ] **Step 2: Implement** every listed site; grep the components for the six function names to make sure none is missed.

- [ ] **Step 3: Tests, typecheck, style lint, full suite. Commit** — `feat(tara): show the project's risk model across the workspace and reports`.

---

### Task 4: Risk model editor

**Files:**
- Create: `src/components/RiskModelEditor.tsx`, `src/components/RiskModelEditor.test.tsx`
- Modify: `src/views/Reports.tsx` (Risk matrix tab), `src/styles/views.css`

**Interfaces:**
- `RiskModelEditor({ project, heat }: { project: Project; heat: number[][] })` — reads `riskModelOf(project)`, holds `draft` state, `editing` boolean; exports pure `applyRiskModel(p: Project, draft: RiskModel): void` (deletes `p.riskModel` when default, else sets it) for testing.
- Read mode: heatmap grid as today (cell = count + risk name, tinted), caption `riskModelSummary(model)`, "Edit risk model" button.
- Edit mode: same grid with a `Select` per cell (`aria-label="Feasibility ${f}, impact ${i}"`, options 1–5 labelled `${v} · ${RISK_NAMES[v]}`), threshold `Select` (`aria-label="Acceptable up to"`, options from `ACCEPTABLE_MAX_OPTIONS` labelled `${RISK_NAMES[v]} (${v})`), a validation line (`role="alert"` when non-null), warning copy "Changing the model re-rates every attack path and demotes an approved report.", buttons Save (disabled when invalid or `isDefault === current is default` unchanged), Cancel, "Reset to ISO/SAE 21434 default".
- Save: `app.mutateProject((p) => applyRiskModel(p, draft), "Update risk model")`, toast "Risk model updated — every risk value now follows it" (or "Risk model reset to the ISO/SAE 21434 default" when `isDefaultRiskModel(draft)`).

- [ ] **Step 1: Failing tests** (`RiskModelEditor.test.tsx`, `vi.mock("../lib/store")` with `useApp` returning `{ mutateProject, toast }`):
  - read mode renders `ISO/SAE 21434 default · acceptable up to low (2)` and an "Edit risk model" button; a project with `riskModel: strict` renders `Custom matrix`.
  - `applyRiskModel` deletes `riskModel` when the draft equals the default and sets it otherwise.
  - the validation helper is exercised through `validateRiskModel` (already tested) — assert the editor renders the sentence for a seeded invalid draft by exporting a pure `editorValidation(draft)` if needed.
- [ ] **Step 2: Implement** the component (move the heatmap markup from `Reports.tsx` into it; `Reports.tsx` renders `<RiskModelEditor project={project} heat={heat} />`), CSS: `.risk-model-cell select { width: 100%; }`, `.risk-model-toolbar { display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: center; }`, `.risk-model-warning { color: var(--status-warning-fg); font-size: var(--text-sm-size); }`.
- [ ] **Step 3: Tests, typecheck, style lint, full suite. Commit** — `feat(tara): edit the project's risk matrix and threshold in the Risk matrix tab`.

---

### Task 5: Verification, browser check and documentation

- [ ] **Step 1:** `npx tsc --noEmit && npm run lint:styles && npm run test:run && npm run build`.
- [ ] **Step 2: Browser check** (dev server + Chrome): Reports → Risk matrix: default caption; Edit → raise the AF 1 / impact 5 cell to 5 and set threshold to none (1); Save → toast; Analysis → Risk register: the previously acceptable/medium rows now show higher risk and "Needs decision"; treatment count in the Assurance readiness changes; Report Studio methodology shows "Custom matrix" and the derived threshold sentence; Reset to default → back. Screenshots under `artifacts/configurable-risk-model-2026-09-07/`.
- [ ] **Step 3: Docs** — artifacts README; product-doc section "Configurable risk model delivered" (per-project, absent = default, effects on fingerprints/baselines, out of scope: feasibility method stays app-wide); README methodology paragraph mentions the per-project matrix.
- [ ] **Step 4: Commit** — `docs(tara): record configurable risk model delivery evidence`.
