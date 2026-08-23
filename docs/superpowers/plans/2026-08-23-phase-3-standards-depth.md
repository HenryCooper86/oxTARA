# Phase 3: Standards Depth — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the ISO/SAE 21434 work products Tara does not yet cover — explicit risk-treatment decisions with residual risk, cybersecurity goals and claims, and CAL derivation — and surface them in a new Assurance workspace traced through to Report Studio.

**Architecture:** Every addition is a new optional field on `Project` or `AttackPath`, following the pattern already set by `architecture?`, `aiEvidence?`, `reportStudio?` and `functionalSafety?`. Old project files load untouched and no migration step exists — a test asserts this against a pre-phase-3 fixture. The domain and engine work is **strict TDD** (unlike Phase 1's characterization tests): these functions do not exist yet, so every task writes a failing test first and shows the red.

**Tech Stack:** React 19 + TypeScript, Vite 7, Vitest 3, Tauri v2.

**Spec:** `docs/superpowers/specs/2026-08-23-tara-workbench-elevation-design.md` (§3)

## Global Constraints

- **Do not change any value in `RISK_MATRIX` (`src/lib/engine.ts:64-70`) or `ASIL_TABLE` (`src/lib/engine.ts:105-110`).** Locked by tests since Phase 1. Phase 3 builds *around* them.
- All 191 existing tests keep passing. Tests are only added, never weakened.
- **`npm run lint:styles` must stay exit 0 with zero warnings.** The gate is `STRICT`: every colour, `font-size` and `border-radius` outside `src/styles/tokens.css` must reference a token.
- The lint gate reads `.css` only — **inline `style={{...}}` in TSX is unguarded.** Two Phase 2 tasks found real breakage there. Data-driven values may stay inline; a hardcoded colour or size never may.
- New tokens go in bare `:root` if theme-invariant, or in bare `:root` **and both light blocks with identical values** if theme-dependent.
- No new dependencies. Fonts stay local.
- All new state is **optional** on its parent type. A required field would break every saved project.
- Conventional commit prefixes.

---

## A note on how the tests are specified

Task 1 gives full test code. Tasks 2–4 specify the **behaviours to cover** precisely but do
not hand you the code. That is deliberate, and it is a change from how Phase 1 was planned.

Phase 1's plan supplied complete test code for every task, written against function
signatures I had only partly read. It contained roughly a dozen defects — wrong field names,
a non-existent enum value, and three assertions that would have **passed while testing
nothing**. Every one had to be caught in review or pre-dispatch verification.

Here the functions do not exist yet. Writing their tests *and* their signatures in advance
would mean inventing both and then discovering the mismatch during implementation. So: the
required coverage is stated exactly, and you write the test against the signature you are
about to create.

**What does not relax:** every test must genuinely constrain the source. An assertion that
would hold regardless of what the code does is a defect, not coverage. If you find yourself
writing `expect(x).toBeTruthy()` on something the fixture guarantees, or asserting on a
field that does not exist, stop and rewrite it. Task 1's "reports what the recorded ratings
say" test carries a comment explaining *why* it asserts what it does — hold that standard.

---

## The standards context, stated once

Read this before Task 1; the later tasks assume it.

**Risk treatment is not "has mitigations".** Today `projectReadiness` treats a threat as handled when `threat.mitigations.length > 0` (`engine.ts:240-241`). ISO/SAE 21434 requires an explicit, recorded **decision** per risk — avoid, reduce, share, or retain — with a rationale. A threat with three controls and no recorded decision is not treated; a risk deliberately *retained* with a written justification is.

Phase 3 **adds** that as a separate gate. It does not replace the existing controls-coverage gate — both are real, and they answer different questions.

**Granularity: the decision attaches to the attack path, not the threat.** Risk is computed per attack path (`attackPathRisk`), so treatment decisions and residual ratings belong there. A threat's residual risk is the worst across its paths, mirroring `threatRisk`.

**Goals and claims are distinct from mitigations.** A mitigation is a control. A **cybersecurity goal** (clause 9.4) is a required property of the item — "the gateway shall reject unsigned firmware". A **cybersecurity claim** (clause 9.5) is an argued assertion about the item, supported by evidence. The existing model has only controls.

**CAL is not risk.** Cybersecurity Assurance Level expresses how much rigour the *development* of a component needs. It derives from impact and attack vector — not from the risk value.

---

## The CAL table — read this before Task 4

The spec flags this and it must not be quietly forgotten.

`calOf(impact, vector)` resolves a lookup table **in the style of ISO/SAE 21434 Annex D**. The precedent is already set in this codebase: `RISK_MATRIX` is labelled "ISO/SAE 21434 style" (`engine.ts:63`).

**The cell values below are transcribed and have NOT been verified against the standard text.** They must be checked by an engineer holding a copy of ISO/SAE 21434:2021 before this ships to a customer.

The table is therefore a **single exported constant** so that correction is a one-place edit, and the characterization test asserts against a **literal duplicate** so a correction cannot pass silently.

|  | network | adjacent | local | physical |
|---|---|---|---|---|
| **severe** | CAL4 | CAL3 | CAL3 | CAL2 |
| **major** | CAL3 | CAL3 | CAL2 | CAL1 |
| **moderate** | CAL2 | CAL2 | CAL1 | CAL1 |
| **negligible** | CAL1 | CAL1 | CAL1 | CAL1 |

Impact band derives from `impactValue` (1–5): **5 → severe, 4 → major, 3 → moderate, 1–2 → negligible.**

**Every UI and report surface that displays a CAL must carry the "Annex D style" qualifier**, exactly as the risk matrix already does. Do not present it as certified.

`AttackVector` is engineer-set. It may be *suggested* from an attack path's `vector` string, but never silently inferred — a wrong CAL is worse than an absent one.

---

## File Structure

| Path | Responsibility |
|---|---|
| `src/lib/types.ts` | Modify — `RiskTreatmentDecision`, `CybersecurityGoal`, `CybersecurityClaim`, `AssuranceState`, `Cal`, `AttackVector` |
| `src/lib/treatment.ts` | Create — residual risk, treatment completeness, CAL derivation |
| `src/lib/treatment.test.ts` | Create — TDD for the above |
| `src/lib/assurance.ts` | Create — goals/claims state, factories, integrity checks |
| `src/lib/assurance.test.ts` | Create — TDD for the above |
| `src/lib/engine.ts` | Modify — treatment-decision gate in `projectReadiness` |
| `src/lib/reporting.ts` | Modify — assurance claims, residual risk in the report |
| `src/views/Assurance.tsx` | Create — the workspace |
| `src/components/assurance/*` | Create — Goals, Claims, Treatment tab panels |
| `src/components/Shell.tsx`, `src/lib/store.tsx` | Modify — nav entry and `View` type |
| `src/styles/views.css` | Modify — workspace styling, tokenized |

---

## Task 1: Risk treatment domain and residual risk

**Files:**
- Modify: `src/lib/types.ts`
- Create: `src/lib/treatment.ts`, `src/lib/treatment.test.ts`

**Interfaces:**
- Consumes: `riskValue`, `impactValue`, `attackFeasibility`, `assetMaxImpact` from `src/lib/engine.ts`.
- Produces: `RiskTreatmentDecision`, `RiskTreatmentOption` types; `residualRisk`, `treatmentComplete`, `TREATMENT_LABELS` from `src/lib/treatment.ts`.

- [ ] **Step 1: Add the types**

In `src/lib/types.ts`:

```ts
export type RiskTreatmentOption = "avoid" | "reduce" | "share" | "retain";

export interface RiskTreatmentDecision {
  option: RiskTreatmentOption;
  rationale: string;
  decidedBy?: string;
  decidedAt?: string;
  /** Optional re-rating after treatment. Falls back to the initial rating when absent. */
  residualImpact?: ImpactRating;
  residualFeasibility?: FeasibilityMetrics;
}
```

Add to `AttackPath` as **optional**: `treatment?: RiskTreatmentDecision;`

- [ ] **Step 2: Write the failing tests**

`src/lib/treatment.test.ts`. This is genuine TDD — the module does not exist.

```ts
import { describe, expect, it } from "vitest";
import { residualRisk, treatmentComplete } from "./treatment";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage } from "./__fixtures__/project";

describe("residualRisk", () => {
  it("equals the initial risk when no treatment is recorded", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({ feasibility: FEAS(5) });
    expect(residualRisk(asset, path)).toBe(5);
  });

  it("equals the initial risk when the decision carries no residual ratings", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: FEAS(5),
      treatment: { option: "reduce", rationale: "Signed firmware." },
    });
    expect(residualRisk(asset, path)).toBe(5);
  });

  it("uses the residual feasibility when present", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: FEAS(5),
      treatment: { option: "reduce", rationale: "Signed firmware.", residualFeasibility: FEAS(1) },
    });
    // AF 1, impact 5 -> RISK_MATRIX[0][4]
    expect(residualRisk(asset, path)).toBe(2);
  });

  it("uses the residual impact when present", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: FEAS(5),
      treatment: { option: "reduce", rationale: "Isolated.", residualImpact: IMPACT(0) },
    });
    // AF 5, impact 1 -> RISK_MATRIX[4][0]
    expect(residualRisk(asset, path)).toBe(2);
  });

  it("reports what the recorded ratings say, even if they are worse than the initial risk", () => {
    // Deliberate: the function does NOT clamp. If an engineer records residual ratings
    // worse than the initial ones, that is a data error the editor should prevent — but
    // the engine must report the data faithfully rather than hide it behind a Math.min.
    // A silently clamped value would make a mis-entered residual look correct in the report.
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(0) })] });
    const path = makeAttackPath({
      feasibility: FEAS(1),
      treatment: {
        option: "reduce",
        rationale: "Mis-entered on purpose.",
        residualFeasibility: FEAS(5),
        residualImpact: IMPACT(4),
      },
    });
    // initial: AF 1, impact 1 -> RISK_MATRIX[0][0] = 1
    // residual: AF 5, impact 5 -> RISK_MATRIX[4][4] = 5
    expect(residualRisk(asset, path)).toBe(5);
  });

  it("mirrors attackPathRisk's impact resolution — linked damage scenario wins over asset max", () => {
    const low = makeDamage({ impact: IMPACT(0) });
    const high = makeDamage({ impact: IMPACT(4) });
    const asset = makeAsset({ damageScenarios: [low, high] });
    const path = makeAttackPath({ feasibility: FEAS(5), damageScenarioId: low.id });
    // linked scenario gives impact 1, not the asset max of 5 -> RISK_MATRIX[4][0]
    expect(residualRisk(asset, path)).toBe(2);
  });
});

describe("treatmentComplete", () => {
  it("is false when no decision is recorded", () => {
    expect(treatmentComplete(makeAttackPath())).toBe(false);
  });

  it("is false when the rationale is empty", () => {
    expect(treatmentComplete(makeAttackPath({ treatment: { option: "retain", rationale: "" } }))).toBe(false);
  });

  it("treats a whitespace-only rationale as missing", () => {
    expect(treatmentComplete(makeAttackPath({ treatment: { option: "retain", rationale: "   " } }))).toBe(false);
  });

  it("is true for any option with a real rationale", () => {
    for (const option of ["avoid", "reduce", "share", "retain"] as const) {
      expect(treatmentComplete(makeAttackPath({ treatment: { option, rationale: "Documented." } }))).toBe(true);
    }
  });
});
```

- [ ] **Step 3: Run it and see RED**

Run: `npm run test:run -- src/lib/treatment.test.ts`
Expected: FAIL — `Failed to resolve import "./treatment"`. **Capture this output; it is required evidence.**

- [ ] **Step 4: Write the module**

`src/lib/treatment.ts`. Mirror how `attackPathRisk` resolves impact (`engine.ts:187-195`) — linked damage scenario if the path declares one, else `assetMaxImpact`.

Residual feasibility uses the `"max"` method, exactly as `attackPathRisk` does, so initial and residual are computed the same way.

- [ ] **Step 5: Run it and see GREEN**

Run: `npm run test:run -- src/lib/treatment.test.ts`
Expected: PASS.

- [ ] **Step 6: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/types.ts src/lib/treatment.ts src/lib/treatment.test.ts
git commit -m "feat: add ISO/SAE 21434 risk treatment decisions and residual risk"
```

---

## Task 2: The treatment-decision readiness gate

**Files:**
- Modify: `src/lib/engine.ts`, `src/lib/treatment.ts`
- Modify: `src/lib/engine.test.ts`, `src/lib/treatment.test.ts`

**Interfaces:**
- Consumes: `treatmentComplete`, `residualRisk` from Task 1.
- Produces: `treatmentSummary` from `treatment.ts`; a new readiness step id.

- [ ] **Step 1: Read the existing gate before changing it**

`projectReadiness` (`src/lib/engine.ts:236-281`) computes six steps whose ids are typed as a union on `ReadinessStep` (`src/lib/types.ts`). The existing `"treatment"` step counts threats with `mitigations.length > 0` — **controls coverage**. You are adding **decision coverage** as a seventh step, not replacing it.

Widen the `ReadinessStep["id"]` union with `"treatmentDecision"`.

- [ ] **Step 2: Write the failing tests**

Append to `src/lib/treatment.test.ts` a `treatmentSummary` block covering: a project with no paths (zero required, zero decided); a project whose only path is low-risk (**not** required — decisions are required for risk > 2, matching `isRiskAcceptable`); a high-risk path with no decision (required, undecided); the same path with a complete decision (required, decided); and a path whose decision has an empty rationale (required, still undecided).

Append to `src/lib/engine.test.ts` a block asserting `projectReadiness` now returns a `treatmentDecision` step, that it is incomplete for a high-risk undecided project, and complete once decided.

- [ ] **Step 3: Run, see RED, implement, see GREEN**

Capture both outputs.

- [ ] **Step 4: Confirm you did not move the existing gate**

The pre-existing `"treatment"` step must keep its current semantics and its current values on an unchanged project. Run the full suite — the Phase 1 characterization tests over `projectReadiness` are the guard, and **they must not need editing**. If one fails, you changed existing behaviour; revert and add rather than modify.

- [ ] **Step 5: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/engine.ts src/lib/treatment.ts src/lib/engine.test.ts src/lib/treatment.test.ts
git commit -m "feat: gate project readiness on explicit risk-treatment decisions"
```

---

## Task 3: Cybersecurity goals and claims

**Files:**
- Modify: `src/lib/types.ts`
- Create: `src/lib/assurance.ts`, `src/lib/assurance.test.ts`

**Interfaces:**
- Produces: `AssuranceState`, `CybersecurityGoal`, `CybersecurityClaim` types; `assuranceState`, `newGoal`, `newClaim`, `goalComplete`, `claimComplete`, `assuranceReadiness`, `assuranceSummary` from `src/lib/assurance.ts`.

- [ ] **Step 1: Add the types**

Declare the two CAL enums here — `CybersecurityGoal` references them, and Task 4 adds the
lookup table and `calOf` that consume them:

```ts
export type Cal = "CAL1" | "CAL2" | "CAL3" | "CAL4";
export type AttackVector = "physical" | "local" | "adjacent" | "network";
```

```ts
export interface CybersecurityGoal {
  id: string;
  statement: string;
  securityProperties: SecProp[];
  threatScenarioIds: string[];
  cal?: Cal;
  attackVector?: AttackVector;
  owner?: string;
  createdAt: string;
}

export type CybersecurityClaimStatus = "draft" | "accepted" | "rejected";

export interface CybersecurityClaim {
  id: string;
  statement: string;
  goalId?: string;
  rationale: string;
  status: CybersecurityClaimStatus;
  decidedBy?: string;
  decidedAt?: string;
}

export interface AssuranceState {
  goals: CybersecurityGoal[];
  claims: CybersecurityClaim[];
  updatedAt?: string;
}
```

Add to `Project` as **optional**: `assurance?: AssuranceState;`

- [ ] **Step 2: Mirror the functional-safety pattern**

`assuranceState(project)` must be **pure** — return a fresh object with defaults, never assign to `project`. `functionalSafetyState` (`src/lib/safety.ts:69-81`) is the exact pattern; follow it. A Phase 1 test asserts that pattern for safety and you will write the equivalent here.

- [ ] **Step 3: Write the failing tests, run, see RED**

Cover: lazy initialization returning empty arrays; **non-mutation** of a project with no `assurance` field; `goalComplete` false on an empty statement, on whitespace, and with no linked threat scenario; `claimComplete` false without a rationale; a claim cannot be `accepted` without a rationale; `assuranceReadiness` checks each independently blocking; `assuranceSummary` counts.

Integrity checks, mirroring the safety ones: **every high or critical threat scenario should be covered by a goal**; **every goal should carry at least one claim**.

Capture the RED output.

- [ ] **Step 4: Implement, see GREEN, verify, commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/types.ts src/lib/assurance.ts src/lib/assurance.test.ts
git commit -m "feat: add ISO/SAE 21434 cybersecurity goals and claims"
```

---

## Task 4: CAL derivation

**Files:**
- Modify: `src/lib/types.ts`, `src/lib/treatment.ts`, `src/lib/treatment.test.ts`

**Read "The CAL table" section above before starting. It is not optional.**

- [ ] **Step 1: Confirm the types exist**

`Cal` and `AttackVector` were declared in Task 3 because `CybersecurityGoal` references them.
Confirm they are present in `src/lib/types.ts` and do not redeclare them.

- [ ] **Step 2: Write the failing tests**

Assert against a **literal duplicate** of the table, exactly as `engine.test.ts` does for `RISK_MATRIX` and `ASIL_TABLE`. All 16 impact-band × vector combinations, plus:

- `impactValue` band mapping: 5 → severe, 4 → major, 3 → moderate, 2 and 1 → negligible
- out-of-range impact clamps into the table
- the exported constant's shape is stable (a test that fails if a row is added or removed)

- [ ] **Step 3: Run, see RED, implement, see GREEN**

Export `CAL_TABLE` as a single named constant. Include a comment recording that the values are **transcribed in the style of ISO/SAE 21434 Annex D and require engineer verification against the standard text before release**, and that the test holds a literal duplicate so a correction cannot pass silently.

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/types.ts src/lib/treatment.ts src/lib/treatment.test.ts
git commit -m "feat: derive Cybersecurity Assurance Level from impact and attack vector"
```

---

## Task 5: Migration safety

**Files:**
- Create: `src/lib/__fixtures__/pre-phase-3-project.json`
- Modify: `src/lib/assurance.test.ts`, `src/lib/treatment.test.ts`

**This task exists because the whole additive-schema claim is worthless unless something proves it.**

- [ ] **Step 1: Capture a genuine pre-phase-3 project**

Build a realistic project fixture — item, asset, damage scenarios, threat scenarios with attack paths, mitigations, architecture, `functionalSafety`, `reportStudio` — with **no** `assurance` field and **no** `treatment` on any attack path. Save it as JSON.

Do not hand-write it from the type definitions; that would test your reading of the types rather than the real shape. Generate it from the existing factories, or take the reference project's shape.

- [ ] **Step 2: Write the tests**

Assert that loading the fixture and calling every new function works without error and without mutation:

- `assuranceState(fixture)` returns empty goals and claims, and `fixture.assurance` stays `undefined`
- `residualRisk` on a path with no `treatment` equals its initial risk
- `treatmentSummary` reports zero decided, and the correct required count
- `projectReadiness(fixture)` returns the new `treatmentDecision` step without throwing
- `reportClaims(fixture)` and `reportReadiness(fixture)` still work
- **The fixture object is deeply unchanged after all of the above** — snapshot it before and compare after

- [ ] **Step 3: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/__fixtures__/pre-phase-3-project.json src/lib/assurance.test.ts src/lib/treatment.test.ts
git commit -m "test: prove phase 3 state is additive against a pre-phase-3 project"
```

---

## Task 6: The Assurance workspace shell

**Files:**
- Create: `src/views/Assurance.tsx`
- Modify: `src/lib/store.tsx`, `src/components/Shell.tsx`, `src/App.tsx`, `src/styles/views.css`, `src/components/icons.tsx`

- [ ] **Step 1: Wire the view**

Add `"assurance"` to the `View` union (`src/lib/store.tsx:9`), a `viewTitle` entry, a nav item in `Shell.tsx`'s `NAV` array (`projectRequired: true`, placed between Functional safety and Threat library), and the route in `App.tsx`.

Add an icon to `src/components/icons.tsx` following the existing stroke-icon pattern — it takes `IconProps`, unlike the filled `IconTaraMark`.

- [ ] **Step 2: Build the shell with three tabs**

Use the existing `Tabs` primitive from `"./ui"`. Tabs: **Goals**, **Claims**, **Treatment**. Mirror the Functional Safety workbench's structure — a header with standard/status metadata, a readiness strip, and a three-panel body.

Style it in `src/styles/views.css`. **The lint gate is STRICT** — every colour, size and radius must reference a token, and the gate fails the build otherwise.

- [ ] **Step 3: Capture and look at it**

The `claude-in-chrome` tool cannot reach the dev server (it refuses `localhost`). Use headless Chrome:

```bash
cd <worktree>
pkill -f vite; pkill -f "remote-debugging-port=9222"; sleep 1
nohup npm run dev > /tmp/p3-dev.log 2>&1 &
sleep 5
nohup "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu \
  --remote-debugging-port=9222 --user-data-dir=/tmp/p3chrome --window-size=1440,900 \
  http://localhost:1420/ > /tmp/chrome.log 2>&1 &
sleep 6
curl -s http://127.0.0.1:9222/json/list
```

Node 22 has a global `WebSocket`, so a small script against `webSocketDebuggerUrl` drives the app with no dependency. **Use the Read tool on the PNG** — it renders images visually. Capture in **both themes**. Kill both processes when done.

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/views/Assurance.tsx src/lib/store.tsx src/components/Shell.tsx src/App.tsx src/styles/views.css src/components/icons.tsx
git commit -m "feat: add the Assurance workspace shell"
```

---

## Task 7: The Treatment tab

**Files:**
- Create: `src/components/assurance/TreatmentPanel.tsx`
- Modify: `src/views/Assurance.tsx`, `src/styles/views.css`

- [ ] **Step 1: Build it**

List every attack path whose risk requires treatment (`> 2`), grouped by asset and threat. For each: the initial risk pill, the recorded decision (or an empty state), and the residual risk pill once residual ratings exist.

The editor records: **option** (avoid / reduce / share / retain, via `SegmentedControl`), **rationale** (mandatory — the save control stays disabled while it is blank), optional `decidedBy`, and optional residual impact and feasibility ratings reusing the existing rating controls from the TARA workspace.

Show initial → residual as a visible transition, and label the residual decision using the same accept/review/treat thresholds (`isRiskAcceptable`).

- [ ] **Step 2: Persist through the store**

Mutations go through `app.mutateProject` — the existing choke point. Do not add a parallel persistence path.

- [ ] **Step 3: Capture, verify, commit**

Drive the app to the Treatment tab with the reference project and look at it in both themes. Report what you saw.

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/components/assurance src/views/Assurance.tsx src/styles/views.css
git commit -m "feat: record and display risk treatment decisions"
```

---

## Task 8: The Goals and Claims tabs

**Files:**
- Create: `src/components/assurance/GoalsPanel.tsx`, `src/components/assurance/ClaimsPanel.tsx`
- Modify: `src/views/Assurance.tsx`, `src/styles/views.css`

- [ ] **Step 1: Goals**

List, create, edit and delete goals. Each carries a statement, security properties (reuse `SEC_PROP_LABELS` from `engine.ts`), linked threat scenarios, an optional owner, and an optional CAL.

**CAL is engineer-set.** Offer a derived suggestion from the linked threats' impact and a chosen attack vector, shown as a suggestion the engineer accepts — never applied silently. Label every CAL display **"Annex D style"**, matching how the risk matrix is qualified.

Surface the integrity checks from Task 3: high and critical threats with no covering goal.

- [ ] **Step 2: Claims**

List, create, edit and delete claims. Each carries a statement, an optional linked goal, a mandatory rationale, and a status. **A claim cannot be accepted without a rationale** — enforce it in the UI as well as the model.

Surface the integrity check: goals with no claim.

- [ ] **Step 3: Capture, verify, commit**

Both tabs, both themes. Report what you saw.

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/components/assurance src/views/Assurance.tsx src/styles/views.css
git commit -m "feat: manage cybersecurity goals and claims"
```

---

## Task 9: Report Studio integration and exports

**Files:**
- Modify: `src/lib/reporting.ts`, `src/lib/engine.ts`, `src/components/ReportDocument.tsx`, `src/lib/reporting.test.ts`, `src/styles/report.css`

- [ ] **Step 1: Add the claims**

`reportClaims` (`reporting.ts:280`) gains: **treatment-decision completeness** (every risk requiring treatment has a recorded decision) and **assurance coverage** (goals cover the priority threats; claims support the goals). `ReportClaim["kind"]` already includes `"treatment"`; add `"assurance"` to the union.

Each new claim needs real `sourceRefs` so it stays traceable — that is the point of the claim system.

- [ ] **Step 2: Add the report section**

`ReportDocument.tsx` gains an assurance section: goals with their CAL (**"Annex D style"** qualified), claims with status, and the treatment decisions with initial → residual risk.

**The report sheet must stay light in both app themes.** Use the `--report-*` token namespace; a `var(--surface-*)` or `var(--text-*)` inside `.report-document` would make it follow the app theme and destroy the print deliverable.

Respect the print type scale (`--text-print-*`), not the UI scale — the report is a dense A4 document.

- [ ] **Step 3: Extend the exports**

`generateReport` (the Markdown generator, `engine.ts:394`) gains the same content. The JSON export carries `assurance` and the treatment decisions.

**Include the CAL table in the report**, rendered in full alongside the risk matrix and rating scales that are already there — so a reader can audit the derivation. Carry the "Annex D style" qualifier and the not-yet-verified note.

- [ ] **Step 4: Test it**

Extend `reporting.test.ts`: the new claims appear with non-empty statements and source refs; they are deterministic; the report renders for a project with **no** assurance data (the empty case must not throw).

- [ ] **Step 5: Capture the report, verify, commit**

Drive to Report Studio with the reference project, capture in both themes, **and render the print PDF** — the assurance section must paginate without overflow.

Check the five known truncation sites still hold: `.report-studio-meta code`, `.report-threat-line code`, `.report-safety-table code`, `.report-source-list code`, `.report-narrative-provenance code`.

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/reporting.ts src/lib/engine.ts src/components/ReportDocument.tsx src/lib/reporting.test.ts src/styles/report.css
git commit -m "feat: trace assurance and treatment decisions through Report Studio"
```

---

## Phase 3 Definition of Done

- [ ] `npm run test:run` passes; new tests cover residual risk, treatment gates, goals, claims, CAL and migration safety
- [ ] Every new engine function was written **test-first with captured RED output**
- [ ] `RISK_MATRIX` and `ASIL_TABLE` are unchanged, and no Phase 1 characterization test needed editing
- [ ] A pre-phase-3 project fixture loads, works and is **deeply unmutated**
- [ ] `npm run lint:styles` exits 0 with zero warnings; no hardcoded colour or size in any inline style
- [ ] The Assurance workspace renders correctly in both themes at 1440, verified from captures
- [ ] The report sheet stays light in both themes and the print PDF paginates without overflow
- [ ] Every CAL surface carries the **"Annex D style"** qualifier
- [ ] The CAL table is a single exported constant with a literal-duplicate test and a written note that it needs engineer verification against ISO/SAE 21434:2021
