# Phase 1: Foundation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish the substrate the rest of the elevation depends on — a characterization test suite locking today's risk and ASIL behavior, CI, the Tara brand identity, and a complete design-token layer.

**Architecture:** Tests come first and are *characterization* tests, not TDD — they capture behavior that already exists and is already correct, so they pass on first run. They are verified by mutation (break the source, watch the test fail, restore). Only after the deterministic core is locked do we touch the brand and token layers, which are purely additive: `tokens.css` is created and imported but nothing consumes it until Phase 2.

**Tech Stack:** Vitest 3, TypeScript 5.8, React 19, Vite 7, Tauri v2 CLI (icon generation), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-08-23-tara-workbench-elevation-design.md`

## Global Constraints

- Node ≥ 18, npm. Existing `package-lock.json` must stay valid — use `npm install` locally, CI uses `npm ci`.
- **Do not change any value in `RISK_MATRIX` (`src/lib/engine.ts:64-70`) or `ASIL_TABLE` (`src/lib/engine.ts:105-110`).** Phase 1 locks them; Phase 3 extends around them.
- No new runtime dependencies. Vitest and its coverage provider are `devDependencies` only.
- Fonts are bundled locally under `public/fonts/`. The app must never fetch a font over the network — offline operation is a stated product property.
- All new CSS custom properties are defined on bare `:root` first. No color may be defined *only* inside a media query or attribute selector.
- Tests must never assert on values produced by `uid()`, `evidenceId()`, `nowIso()` or `new Date()` — all are non-deterministic.
- Commit after every task. Conventional commit prefixes (`test:`, `feat:`, `chore:`, `ci:`, `refactor:`).

---

## File Structure

| Path | Responsibility |
|---|---|
| `vitest.config.ts` | Create — standalone test config; pure-logic tests need no React plugin |
| `src/lib/__fixtures__/project.ts` | Create — deterministic project builders shared by all test files |
| `src/lib/engine.test.ts` | Create — risk matrix, feasibility, impact, ASIL, aggregation |
| `src/lib/safety.test.ts` | Create — HARA completeness, readiness gates, fingerprint |
| `src/lib/evidence.test.ts` | Create — fingerprints, drift detection |
| `src/lib/reporting.test.ts` | Create — publication gates, claims, baseline fallback |
| `src/lib/dfd.test.ts` | Create — rule-pack determinism, boundary detection |
| `.github/workflows/ci.yml` | Create — typecheck, test, style lint, build, cargo check |
| `src/components/icons.tsx` | Modify — remove 24 `any`, add `IconProps` |
| `brand/*.svg`, `brand/README.md` | Create — master mark, lockups, reproduction notes |
| `src-tauri/icons/*` | Replace — generated from the brand master |
| `src/components/Shell.tsx`, `ReportDocument.tsx` | Modify — use the real mark |
| `public/fonts/*`, `public/favicon.*` | Create — bundled Inter + JetBrains Mono, favicons |
| `src/styles/tokens.css` | Create — the entire token layer, both themes, density |
| `scripts/lint-styles.mjs` | Create — fails on untokenized color / size / radius literals |

---

## Task 1: Test infrastructure and risk-engine core characterization

**Files:**
- Create: `vitest.config.ts`
- Create: `src/lib/__fixtures__/project.ts`
- Create: `src/lib/engine.test.ts`
- Modify: `package.json` (scripts, devDependencies)

**Interfaces:**
- Consumes: nothing (first task).
- Produces: `makeAsset`, `makeProject`, `FEAS` from `src/lib/__fixtures__/project.ts`; the `npm test` and `npm run test:run` scripts used by every later task and by CI.

- [ ] **Step 1: Install Vitest**

```bash
npm install -D vitest@^3 @vitest/coverage-v8@^3
```

- [ ] **Step 2: Add test scripts to `package.json`**

In the `"scripts"` block, alongside the existing entries:

```json
    "test": "vitest",
    "test:run": "vitest run",
    "test:coverage": "vitest run --coverage",
```

- [ ] **Step 3: Create `vitest.config.ts`**

A standalone config. Phase 1 tests are all pure logic, so the React plugin and jsdom
are deliberately not loaded — this keeps the suite fast and avoids pulling the Tauri
dev-server settings from `vite.config.ts`.

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/**/*.test.ts", "src/lib/__fixtures__/**"],
    },
  },
});
```

- [ ] **Step 4: Create the shared fixtures**

`src/lib/__fixtures__/project.ts`. These compose the real factories from `engine.ts`
so fixtures stay in sync with the domain model automatically.

```ts
// Deterministic builders for tests. Never assert on generated ids or timestamps.
import { newAsset, newAttackPath, newDamage, newItem, newProject, newThreat } from "../engine";
import type {
  Asset, AttackPath, DamageScenario, FeasibilityMetrics, ImpactRating, Item, Project, ThreatScenario,
} from "../types";

/** Feasibility where every metric is the same value — makes `max` and `average` agree. */
export const FEAS = (n: number): FeasibilityMetrics => ({
  elapsedTime: n, specialistExpertise: n, knowledge: n, windowOfOpportunity: n, equipment: n,
});

/** Impact where only `safety` is set; impactValue = safety + 1. */
export const IMPACT = (safety: number): ImpactRating => ({
  safety, financial: 0, operational: 0, privacy: 0,
});

// IMPORTANT: every builder spreads `over` AFTER the factory call.
// The factories in engine.ts copy only a fixed set of fields — newAttackPath, for
// example, never copies `damageScenarioId`. Passing it through the factory would
// silently drop it and the test would assert against the fallback path instead of
// the linked one, passing for the wrong reason. Spreading afterwards preserves
// every field the caller sets.

export function makeAttackPath(over: Partial<AttackPath> = {}): AttackPath {
  return { ...newAttackPath({ feasibility: FEAS(3) }), ...over };
}

export function makeThreat(over: Partial<ThreatScenario> = {}): ThreatScenario {
  return { ...newThreat(), ...over };
}

export function makeDamage(over: Partial<DamageScenario> = {}): DamageScenario {
  return { ...newDamage({ impact: IMPACT(0) }), ...over };
}

export function makeAsset(over: Partial<Asset> = {}): Asset {
  return { ...newAsset(), ...over };
}

export function makeItem(over: Partial<Item> = {}): Item {
  return { ...newItem(), ...over };
}

/** A project with one item and one asset; pass `items` to override. */
export function makeProject(over: Partial<Project> = {}): Project {
  return {
    ...newProject({
      name: "Fixture project",
      description: "Fixture description",
      vehicleType: "Connected passenger vehicle",
    }),
    items: [makeItem({ name: "Fixture item", assets: [makeAsset()] })],
    ...over,
  };
}
```

- [ ] **Step 5: Write the risk-engine core characterization tests**

`src/lib/engine.test.ts`. Note the expected risk matrix is written out as a **literal
duplicate** of the source table. That is deliberate: if someone edits `RISK_MATRIX`,
this test fails rather than silently redefining what the product claims.

```ts
import { describe, expect, it } from "vitest";
import {
  assetMaxImpact, attackFeasibility, attackPathRisk, clamp, impactValue,
  isRiskAcceptable, riskValue, threatRisk,
} from "./engine";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeThreat } from "./__fixtures__/project";

// Literal duplicate of RISK_MATRIX in engine.ts. Rows = attack feasibility 1..5,
// columns = impact value 1..5. A change to the source must fail here.
const EXPECTED_RISK: number[][] = [
  [1, 1, 1, 2, 2],
  [1, 1, 2, 2, 3],
  [1, 2, 2, 3, 3],
  [2, 2, 3, 3, 4],
  [2, 3, 3, 4, 5],
];

describe("riskValue — the 5x5 ISO/SAE 21434 matrix", () => {
  for (let af = 1; af <= 5; af++) {
    for (let impact = 1; impact <= 5; impact++) {
      it(`AF ${af} x impact ${impact} = ${EXPECTED_RISK[af - 1][impact - 1]}`, () => {
        expect(riskValue(af, impact)).toBe(EXPECTED_RISK[af - 1][impact - 1]);
      });
    }
  }

  it("clamps inputs below 1 up to 1", () => {
    expect(riskValue(0, 0)).toBe(EXPECTED_RISK[0][0]);
    expect(riskValue(-4, -9)).toBe(EXPECTED_RISK[0][0]);
  });

  it("clamps inputs above 5 down to 5", () => {
    expect(riskValue(9, 9)).toBe(EXPECTED_RISK[4][4]);
  });

  it("rounds fractional inputs before indexing", () => {
    expect(riskValue(4.4, 5)).toBe(EXPECTED_RISK[3][4]);
    expect(riskValue(4.6, 5)).toBe(EXPECTED_RISK[4][4]);
  });
});

describe("clamp", () => {
  it("rounds to the nearest integer inside the bounds", () => {
    expect(clamp(2.4, 1, 5)).toBe(2);
    expect(clamp(2.5, 1, 5)).toBe(3);
  });

  it("respects the lower and upper bound", () => {
    expect(clamp(-10, 1, 5)).toBe(1);
    expect(clamp(10, 1, 5)).toBe(5);
  });
});

describe("impactValue", () => {
  it("is the highest category plus one, so 0..4 maps to 1..5", () => {
    expect(impactValue({ safety: 0, financial: 0, operational: 0, privacy: 0 })).toBe(1);
    expect(impactValue({ safety: 4, financial: 0, operational: 0, privacy: 0 })).toBe(5);
  });

  it("takes the maximum across all four categories, not the sum", () => {
    expect(impactValue({ safety: 0, financial: 3, operational: 1, privacy: 2 })).toBe(4);
    expect(impactValue({ safety: 3, financial: 3, operational: 3, privacy: 3 })).toBe(4);
  });

  it("clamps a category above 4", () => {
    expect(impactValue({ safety: 9, financial: 0, operational: 0, privacy: 0 })).toBe(5);
  });
});

describe("attackFeasibility", () => {
  it("max method returns the highest metric", () => {
    expect(attackFeasibility({ ...FEAS(1), equipment: 5 }, "max")).toBe(5);
  });

  it("average method returns the rounded mean", () => {
    expect(attackFeasibility(FEAS(3), "average")).toBe(3);
    // (1+1+1+1+5)/5 = 1.8 -> 2
    expect(attackFeasibility({ ...FEAS(1), equipment: 5 }, "average")).toBe(2);
    // (4+4+4+4+5)/5 = 4.2 -> 4
    expect(attackFeasibility({ ...FEAS(4), equipment: 5 }, "average")).toBe(4);
  });

  it("average clamps into 1..5", () => {
    expect(attackFeasibility(FEAS(0), "average")).toBe(1);
    expect(attackFeasibility(FEAS(9), "average")).toBe(5);
  });

  it("max does not clamp — riskValue clamps downstream", () => {
    expect(attackFeasibility(FEAS(9), "max")).toBe(9);
    expect(riskValue(attackFeasibility(FEAS(9), "max"), 5)).toBe(EXPECTED_RISK[4][4]);
  });
});

describe("isRiskAcceptable", () => {
  it("accepts 1 and 2, rejects 3 and above", () => {
    expect(isRiskAcceptable(1)).toBe(true);
    expect(isRiskAcceptable(2)).toBe(true);
    expect(isRiskAcceptable(3)).toBe(false);
    expect(isRiskAcceptable(5)).toBe(false);
  });
});

describe("assetMaxImpact", () => {
  it("returns 1 when the asset has no damage scenarios", () => {
    expect(assetMaxImpact(makeAsset({ damageScenarios: [] }))).toBe(1);
  });

  it("returns the highest impact value across damage scenarios", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(1) }), makeDamage({ impact: IMPACT(3) })],
    });
    expect(assetMaxImpact(asset)).toBe(4);
  });
});

describe("attackPathRisk", () => {
  it("uses the linked damage scenario's impact when the path declares one", () => {
    const low = makeDamage({ impact: IMPACT(0) });
    const high = makeDamage({ impact: IMPACT(4) });
    const asset = makeAsset({ damageScenarios: [low, high] });
    const path = makeAttackPath({ feasibility: FEAS(5), damageScenarioId: low.id });
    // AF 5, impact 1 -> EXPECTED_RISK[4][0]
    expect(attackPathRisk(asset, path)).toBe(EXPECTED_RISK[4][0]);
  });

  it("falls back to the asset's worst impact when no damage scenario is linked", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(0) }), makeDamage({ impact: IMPACT(4) })],
    });
    const path = makeAttackPath({ feasibility: FEAS(5) });
    expect(attackPathRisk(asset, path)).toBe(EXPECTED_RISK[4][4]);
  });

  it("always uses the max feasibility method regardless of settings", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({ feasibility: { ...FEAS(1), equipment: 5 } });
    expect(attackPathRisk(asset, path)).toBe(EXPECTED_RISK[4][4]);
  });
});

describe("threatRisk", () => {
  it("returns 1 for a threat with no attack paths", () => {
    expect(threatRisk(makeAsset(), makeThreat({ attackPaths: [] }))).toBe(1);
  });

  it("returns the worst risk across the threat's attack paths", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const threat = makeThreat({
      attackPaths: [makeAttackPath({ feasibility: FEAS(1) }), makeAttackPath({ feasibility: FEAS(5) })],
    });
    expect(threatRisk(asset, threat)).toBe(EXPECTED_RISK[4][4]);
  });
});
```

- [ ] **Step 6: Run the tests — they should PASS**

Run: `npm run test:run -- src/lib/engine.test.ts`
Expected: PASS. These are characterization tests over behavior that already exists and
is already correct. A failure here means either the test encodes the wrong expectation
or the source has a real bug — investigate before proceeding, do not edit the source
to make a test pass.

- [ ] **Step 7: Verify the tests are meaningful by mutation**

A test that passes trivially is worthless. Prove each guard actually bites:

```bash
# Break the matrix
sed -i '' 's/^  \[2, 3, 3, 4, 5\],/  [2, 3, 3, 4, 4],/' src/lib/engine.ts
npm run test:run -- src/lib/engine.test.ts   # EXPECT: "AF 5 x impact 5 = 5" fails
git checkout src/lib/engine.ts

# Break the impact offset
sed -i '' 's/impact.privacy) + 1, 1, 5)/impact.privacy), 1, 5)/' src/lib/engine.ts
npm run test:run -- src/lib/engine.test.ts   # EXPECT: impactValue tests fail
git checkout src/lib/engine.ts
```

Confirm `git status` is clean for `src/lib/engine.ts` before moving on.

- [ ] **Step 8: Commit**

```bash
git add vitest.config.ts package.json package-lock.json src/lib/__fixtures__/project.ts src/lib/engine.test.ts
git commit -m "test: characterize the ISO/SAE 21434 risk engine core

Locks the 5x5 risk matrix, impact and feasibility math against drift.
Adds Vitest and shared deterministic project fixtures."
```

---

## Task 2: ASIL determination characterization

**Files:**
- Modify: `src/lib/engine.test.ts` (append)

**Interfaces:**
- Consumes: `makeAsset`, `makeDamage`, `makeThreat`, `makeAttackPath`, `IMPACT` from `src/lib/__fixtures__/project.ts`.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Append the ASIL tests**

Add to `src/lib/engine.test.ts`. Extend the existing import from `./engine` to include
`asilOf`, `asilRank`, `damageAsil`, `isSafetyRelevant`, `threatAsil`, and extend the
fixtures import to include `makeAttackPath` if not already present.

```ts
// Literal duplicate of ASIL_TABLE in engine.ts, indexed [S-1][C-1][E-1].
const EXPECTED_ASIL: string[][][] = [
  [["QM", "QM", "QM", "QM"], ["QM", "QM", "QM", "A"], ["QM", "QM", "A", "B"]],
  [["QM", "QM", "QM", "A"], ["QM", "QM", "A", "B"], ["QM", "A", "B", "C"]],
  [["QM", "QM", "A", "B"], ["QM", "A", "B", "C"], ["A", "B", "C", "D"]],
];

describe("asilOf — the ISO 26262 ASIL determination table", () => {
  for (let s = 1; s <= 3; s++) {
    for (let c = 1; c <= 3; c++) {
      for (let e = 1; e <= 4; e++) {
        const expected = EXPECTED_ASIL[s - 1][c - 1][e - 1];
        it(`S${s} E${e} C${c} = ${expected}`, () => {
          expect(asilOf(s, e, c)).toBe(expected);
        });
      }
    }
  }

  it("returns QM when severity, exposure or controllability is zero", () => {
    expect(asilOf(0, 4, 3)).toBe("QM");
    expect(asilOf(3, 0, 3)).toBe("QM");
    expect(asilOf(3, 4, 0)).toBe("QM");
  });

  it("clamps out-of-range inputs into the table", () => {
    expect(asilOf(9, 9, 9)).toBe("D");
  });

  it("gives ASIL D only for S3 E4 C3", () => {
    const combos: string[] = [];
    for (let s = 1; s <= 3; s++)
      for (let e = 1; e <= 4; e++)
        for (let c = 1; c <= 3; c++)
          if (asilOf(s, e, c) === "D") combos.push(`S${s}E${e}C${c}`);
    expect(combos).toEqual(["S3E4C3"]);
  });
});

describe("asilRank", () => {
  it("orders QM below A below B below C below D", () => {
    const ranks = (["QM", "A", "B", "C", "D"] as const).map((a) => asilRank(a));
    expect(ranks).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("damageAsil", () => {
  it("is undefined when the damage scenario carries no HARA rating", () => {
    expect(damageAsil(makeDamage())).toBeUndefined();
  });

  it("derives the ASIL from the HARA rating", () => {
    const damage = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    expect(damageAsil(damage)).toBe("D");
  });
});

describe("threatAsil", () => {
  it("is undefined when no damage scenario has a HARA rating", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage()] });
    expect(threatAsil(asset, makeThreat())).toBeUndefined();
  });

  it("uses only the damage scenarios its attack paths link to", () => {
    const lowDamage = makeDamage({ hara: { severity: 1, exposure: 1, controllability: 1 } });
    const highDamage = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    const asset = makeAsset({ damageScenarios: [lowDamage, highDamage] });
    const threat = makeThreat({ attackPaths: [makeAttackPath({ damageScenarioId: lowDamage.id })] });
    expect(threatAsil(asset, threat)).toBe("QM");
  });

  it("falls back to every asset damage scenario when no path declares a link", () => {
    const lowDamage = makeDamage({ hara: { severity: 1, exposure: 1, controllability: 1 } });
    const highDamage = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    const asset = makeAsset({ damageScenarios: [lowDamage, highDamage] });
    const threat = makeThreat({ attackPaths: [makeAttackPath()] });
    expect(threatAsil(asset, threat)).toBe("D");
  });

  it("picks the highest ASIL among the linked scenarios", () => {
    const b = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 1 } });
    const d = makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } });
    const asset = makeAsset({ damageScenarios: [b, d] });
    const threat = makeThreat({
      attackPaths: [makeAttackPath({ damageScenarioId: b.id }), makeAttackPath({ damageScenarioId: d.id })],
    });
    expect(threatAsil(asset, threat)).toBe("D");
  });
});

describe("isSafetyRelevant", () => {
  it("is true only for ASIL C and D", () => {
    expect(isSafetyRelevant("QM")).toBe(false);
    expect(isSafetyRelevant("A")).toBe(false);
    expect(isSafetyRelevant("B")).toBe(false);
    expect(isSafetyRelevant("C")).toBe(true);
    expect(isSafetyRelevant("D")).toBe(true);
  });

  it("is false when the ASIL is undefined", () => {
    expect(isSafetyRelevant(undefined)).toBe(false);
  });
});
```

- [ ] **Step 2: Run the tests — they should PASS**

Run: `npm run test:run -- src/lib/engine.test.ts`
Expected: PASS, with 36 generated ASIL cases plus the named ones.

- [ ] **Step 3: Verify by mutation**

```bash
sed -i '' 's/\[\["QM", "QM", "A", "B"\], \["QM", "A", "B", "C"\], \["A", "B", "C", "D"\]\]/[["QM", "QM", "A", "B"], ["QM", "A", "B", "C"], ["A", "B", "C", "C"]]/' src/lib/engine.ts
npm run test:run -- src/lib/engine.test.ts   # EXPECT: "S3 E4 C3 = D" and the D-combos test fail
git checkout src/lib/engine.ts
```

- [ ] **Step 4: Commit**

```bash
git add src/lib/engine.test.ts
git commit -m "test: characterize ISO 26262 ASIL determination

Covers all 36 S/E/C combinations plus QM short-circuit, clamping and
the safety-relevance threshold."
```

---

## Task 3: Project aggregation characterization

**Files:**
- Modify: `src/lib/engine.test.ts` (append)

**Interfaces:**
- Consumes: `makeProject`, `makeItem`, `makeAsset`, `makeThreat`, `makeAttackPath`, `makeDamage`, `IMPACT`, `FEAS`.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Read the functions under test**

Before writing assertions, read `summarizeProject` (`src/lib/engine.ts:201-235`) and
`projectReadiness` (`src/lib/engine.ts:236-281`) and confirm the exact field names on
`ProjectSummary` and `ProjectReadiness` in `src/lib/types.ts`. The assertions below use
`itemCount`, `assetCount`, `threatCount`, `attackPathCount`, `mitigationCount`,
`riskCounts`, `worst`, `score`, `openTreatmentCount` and `steps`. **If a name differs,
use the real one** — do not rename the source.

- [ ] **Step 2: Append the aggregation tests**

Extend the `./engine` import with `countByStride`, `projectReadiness`, `summarizeProject`.

```ts
describe("summarizeProject", () => {
  it("counts an empty project as all zeroes", () => {
    const summary = summarizeProject(makeProject({ items: [] }));
    expect(summary.itemCount).toBe(0);
    expect(summary.assetCount).toBe(0);
    expect(summary.threatCount).toBe(0);
    expect(summary.attackPathCount).toBe(0);
  });

  it("counts items, assets, threats, paths and mitigations across the tree", () => {
    const project = makeProject({
      items: [
        makeItem({
          assets: [
            makeAsset({
              damageScenarios: [makeDamage({ impact: IMPACT(4) })],
              threatScenarios: [
                makeThreat({ attackPaths: [makeAttackPath(), makeAttackPath()], mitigations: ["Sign firmware"] }),
              ],
            }),
            makeAsset(),
          ],
        }),
      ],
    });
    const summary = summarizeProject(project);
    expect(summary.itemCount).toBe(1);
    expect(summary.assetCount).toBe(2);
    expect(summary.threatCount).toBe(1);
    expect(summary.attackPathCount).toBe(2);
    expect(summary.mitigationCount).toBe(1);
  });

  it("buckets threats into riskCounts by their computed risk value", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
        })],
      })],
    });
    // AF 5, impact 5 -> risk 5
    expect(summarizeProject(project).riskCounts[5]).toBe(1);
  });

  it("surfaces the worst threats with their asset name", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          name: "Central Gateway",
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            title: "Firmware tampering",
            attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
          })],
        })],
      })],
    });
    const worst = summarizeProject(project).worst;
    expect(worst.length).toBeGreaterThan(0);
    expect(worst[0].assetName).toBe("Central Gateway");
    expect(worst[0].threatTitle).toBe("Firmware tampering");
    expect(worst[0].risk).toBe(5);
  });
});

describe("projectReadiness", () => {
  it("scores an empty project at zero and reports every step incomplete", () => {
    const readiness = projectReadiness(makeProject({ items: [] }));
    expect(readiness.score).toBe(0);
    expect(readiness.steps.every((step) => !step.done)).toBe(true);
  });

  it("counts unmitigated high and critical threats as open treatment gaps", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })], mitigations: [] })],
        })],
      })],
    });
    expect(projectReadiness(project).openTreatmentCount).toBe(1);
  });

  it("closes the treatment gap once a mitigation exists", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
            mitigations: ["Secure boot with rollback protection"],
          })],
        })],
      })],
    });
    expect(projectReadiness(project).openTreatmentCount).toBe(0);
  });

  it("produces a score between 0 and 100", () => {
    const score = projectReadiness(makeProject()).score;
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });
});

describe("countByStride", () => {
  it("returns a zero count for every STRIDE category on an empty project", () => {
    const counts = countByStride(makeProject({ items: [] }));
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
  });

  it("counts threats under their declared STRIDE category", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          threatScenarios: [makeThreat({ stride: "spoofing" }), makeThreat({ stride: "spoofing" }), makeThreat({ stride: "tampering" })],
        })],
      })],
    });
    const counts = countByStride(project);
    expect(counts.spoofing).toBe(2);
    expect(counts.tampering).toBe(1);
    expect(counts.repudiation).toBe(0);
  });
});
```

- [ ] **Step 3: Run the tests**

Run: `npm run test:run -- src/lib/engine.test.ts`
Expected: PASS. If a field name assertion fails, correct the *test* to the real field
name from Step 1 — never the source.

- [ ] **Step 4: Commit**

```bash
git add src/lib/engine.test.ts
git commit -m "test: characterize project summary and readiness aggregation"
```

---

## Task 4: Functional-safety characterization

**Files:**
- Create: `src/lib/safety.test.ts`

**Interfaces:**
- Consumes: fixtures from Task 1.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Read the module surface**

Read `src/lib/safety.ts`. Confirm the exact shapes of `HazardousEvent`,
`HaraClassification` and `SafetyGoal` in `src/lib/types.ts`, and the required-argument
shape of `newHazardousEvent` (`src/lib/safety.ts:119`). Confirm the field names on
`SafetyReadiness` and `SafetySummary` (`src/lib/safety.ts:44-68`). Adapt the code below
to the real names if any differ.

- [ ] **Step 2: Write the tests**

```ts
import { describe, expect, it } from "vitest";
import {
  classificationComplete, eventDefinitionComplete, functionalSafetyState,
  legacyHaraCandidates, newHazardousEvent, safetyFingerprint, safetyReadiness, safetySummary,
} from "./safety";
import { makeAsset, makeDamage, makeItem, makeProject } from "./__fixtures__/project";
import type { HaraClassification } from "./types";

const COMPLETE_CLASSIFICATION: HaraClassification = {
  severity: 3, exposure: 4, controllability: 3,
  severityRationale: "Life-threatening injury at road speed.",
  exposureRationale: "Occurs during routine vehicle use.",
  controllabilityRationale: "Driver has insufficient time to recover.",
  calculatedAsil: "D",
};

describe("functionalSafetyState", () => {
  it("initializes lazily for a project that has never used the workbench", () => {
    const state = functionalSafetyState(makeProject());
    expect(state.hazardousEvents).toEqual([]);
    expect(state.status).toBe("draft");
  });

  it("does not mutate a project that has no functionalSafety field", () => {
    const project = makeProject();
    functionalSafetyState(project);
    expect(project.functionalSafety).toBeUndefined();
  });
});

describe("classificationComplete", () => {
  it("is true when all three rationales are present", () => {
    expect(classificationComplete(COMPLETE_CLASSIFICATION)).toBe(true);
  });

  it("is false when the severity rationale is empty", () => {
    expect(classificationComplete({ ...COMPLETE_CLASSIFICATION, severityRationale: "" })).toBe(false);
  });

  it("is false when the exposure rationale is empty", () => {
    expect(classificationComplete({ ...COMPLETE_CLASSIFICATION, exposureRationale: "" })).toBe(false);
  });

  it("is false when the controllability rationale is empty", () => {
    expect(classificationComplete({ ...COMPLETE_CLASSIFICATION, controllabilityRationale: "" })).toBe(false);
  });

  it("treats a whitespace-only rationale as missing", () => {
    expect(classificationComplete({ ...COMPLETE_CLASSIFICATION, severityRationale: "   " })).toBe(false);
  });
});

describe("eventDefinitionComplete", () => {
  it("is false for a freshly created event with no narrative fields", () => {
    const event = newHazardousEvent({ itemId: "itm_1" });
    expect(eventDefinitionComplete(event)).toBe(false);
  });

  it("is true once every required narrative field is filled", () => {
    const event = {
      ...newHazardousEvent({ itemId: "itm_1" }),
      malfunction: "Loss or unintended behaviour of the central gateway",
      operationalSituation: "Vehicle operating within the defined item context",
      hazard: "Compromised content distracts the driver",
      potentialHarm: "Severe or fatal injury",
      affectedPersons: "Vehicle occupants and other road users",
    };
    expect(eventDefinitionComplete(event)).toBe(true);
  });
});

describe("safetyReadiness", () => {
  it("blocks a project with no hazardous events", () => {
    const readiness = safetyReadiness(makeProject());
    expect(readiness.checks.some((check) => check.state === "blocking")).toBe(true);
  });

  it("reports every check with a stable id and a state", () => {
    for (const check of safetyReadiness(makeProject()).checks) {
      expect(check.id).toBeTruthy();
      expect(["passed", "advisory", "blocking"]).toContain(check.state);
    }
  });
});

describe("safetySummary", () => {
  it("reports zero pending classifications for a project with no events", () => {
    expect(safetySummary(makeProject()).pendingCount).toBe(0);
  });
});

describe("safetyFingerprint", () => {
  it("is stable across repeated calls on the same project", () => {
    const project = makeProject();
    expect(safetyFingerprint(project)).toBe(safetyFingerprint(project));
  });

  it("is unchanged by an edit outside the functional-safety state", () => {
    const project = makeProject();
    const before = safetyFingerprint(project);
    project.name = "Renamed project";
    expect(safetyFingerprint(project)).toBe(before);
  });

  it("changes when a hazardous event is added", () => {
    const project = makeProject();
    const before = safetyFingerprint(project);
    project.functionalSafety = {
      ...functionalSafetyState(project),
      hazardousEvents: [newHazardousEvent({ itemId: project.items[0].id })],
    };
    expect(safetyFingerprint(project)).not.toBe(before);
  });
});

describe("legacyHaraCandidates", () => {
  it("returns nothing when no damage scenario carries a HARA rating", () => {
    expect(legacyHaraCandidates(makeProject())).toEqual([]);
  });

  it("derives one candidate per HARA-rated damage scenario", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [
            makeDamage({ hara: { severity: 3, exposure: 4, controllability: 3 } }),
            makeDamage(),
          ],
        })],
      })],
    });
    expect(legacyHaraCandidates(project)).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Run and adapt**

Run: `npm run test:run -- src/lib/safety.test.ts`
Expected: PASS. Where a field name or a default differs from the assumption above, fix
the test to match the source. Where a test reveals genuinely surprising behavior, stop
and report it rather than adjusting the assertion to fit.

- [ ] **Step 4: Verify by mutation**

```bash
# Make classificationComplete ignore the severity rationale
sed -i '' 's/classification.severityRationale.trim()/true/' src/lib/safety.ts
npm run test:run -- src/lib/safety.test.ts   # EXPECT: severity-rationale tests fail
git checkout src/lib/safety.ts
```

If the `sed` pattern does not match, read the function and make an equivalent
single-line edit by hand. The point is to see red, then restore.

- [ ] **Step 5: Commit**

```bash
git add src/lib/safety.test.ts
git commit -m "test: characterize HARA completeness, readiness gates and fingerprinting"
```

---

## Task 5: AI evidence characterization

**Files:**
- Create: `src/lib/evidence.test.ts`

**Interfaces:**
- Consumes: fixtures from Task 1.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Read the module surface**

Read `src/lib/evidence.ts`. Confirm the shapes of `GenContext`, `GenResult`,
`AiEvidenceEntityRef` and `AiEvidenceRecord`.

`createEvidenceEntityRef` has an easily-transposed signature — note the argument order:

```ts
createEvidenceEntityRef(kind, entity, label, id?, parentId?)
```

The **second** argument is the entity itself (it is fingerprinted into
`snapshotFingerprint`); the id comes fourth. Passing the id second would fingerprint
the id string rather than the entity, and every drift test would pass vacuously.

- [ ] **Step 2: Write the tests**

```ts
import { describe, expect, it } from "vitest";
import {
  createEvidenceEntityRef, evidenceCounts, evidenceFingerprint,
  evidenceReviewStatus, updateEvidenceDecision,
} from "./evidence";
import { makeAsset, makeItem, makeProject } from "./__fixtures__/project";
import type { AiEvidenceRecord, Project } from "./types";

describe("evidenceFingerprint", () => {
  it("is deterministic for the same value", () => {
    expect(evidenceFingerprint({ a: 1, b: "x" })).toBe(evidenceFingerprint({ a: 1, b: "x" }));
  });

  it("ignores key order — the JSON is canonicalized", () => {
    expect(evidenceFingerprint({ a: 1, b: 2 })).toBe(evidenceFingerprint({ b: 2, a: 1 }));
  });

  it("changes when any value changes", () => {
    expect(evidenceFingerprint({ a: 1 })).not.toBe(evidenceFingerprint({ a: 2 }));
  });

  it("distinguishes a number from its string form", () => {
    expect(evidenceFingerprint({ a: 1 })).not.toBe(evidenceFingerprint({ a: "1" }));
  });

  it("carries the fp1 prefix and a fixed-width hex body", () => {
    expect(evidenceFingerprint({})).toMatch(/^fp1-[0-9a-f]{16}$/);
  });
});

/** Builds a project with one accepted evidence record linked to its asset. */
function projectWithAcceptedEvidence(): { project: Project; record: AiEvidenceRecord } {
  const asset = makeAsset({ name: "Telematics control unit" });
  const project = makeProject({ items: [makeItem({ assets: [asset] })] });
  const record: AiEvidenceRecord = {
    id: "evi-test-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    generationKind: "assets",
    actionLabel: "Draft assets",
    source: "built-in",
    provider: undefined,
    context: {
      projectId: project.id,
      summary: "Project-level generation",
      fingerprint: evidenceFingerprint({ kind: "assets" }),
    },
    promptVersion: "tara-structured-v2",
    output: [],
    outputFingerprint: evidenceFingerprint([]),
    durationMs: 10,
    decision: { status: "accepted", decidedAt: "2026-01-01T00:01:00.000Z" },
    linkedEntities: [createEvidenceEntityRef("asset", asset, asset.name, asset.id)],
  } as AiEvidenceRecord;
  project.aiEvidence = [record];
  return { project, record };
}

describe("evidenceReviewStatus", () => {
  it("returns the raw decision status while pending", () => {
    const { project, record } = projectWithAcceptedEvidence();
    record.decision = { status: "pending" };
    expect(evidenceReviewStatus(project, record)).toBe("pending");
  });

  it("returns rejected for a rejected record without checking drift", () => {
    const { project, record } = projectWithAcceptedEvidence();
    record.decision = { status: "rejected" };
    expect(evidenceReviewStatus(project, record)).toBe("rejected");
  });

  it("returns accepted while the linked entity is unchanged", () => {
    const { project, record } = projectWithAcceptedEvidence();
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
  });

  it("detects drift when accepted content is later edited", () => {
    const { project, record } = projectWithAcceptedEvidence();
    project.items[0].assets[0].name = "Renamed after acceptance";
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });

  it("detects drift when accepted content is later removed", () => {
    const { project, record } = projectWithAcceptedEvidence();
    project.items[0].assets = [];
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });
});

describe("updateEvidenceDecision", () => {
  it("records the decision status on the matching record", () => {
    const { project, record } = projectWithAcceptedEvidence();
    updateEvidenceDecision(project, record.id, "rejected", [], "Not applicable to this item.");
    expect(project.aiEvidence?.[0].decision.status).toBe("rejected");
    expect(project.aiEvidence?.[0].decision.note).toBe("Not applicable to this item.");
  });

  it("is a no-op for an unknown record id", () => {
    const { project } = projectWithAcceptedEvidence();
    updateEvidenceDecision(project, "evi-does-not-exist", "rejected");
    expect(project.aiEvidence?.[0].decision.status).toBe("accepted");
  });

  it("is a no-op for an undefined record id", () => {
    const { project } = projectWithAcceptedEvidence();
    updateEvidenceDecision(project, undefined, "rejected");
    expect(project.aiEvidence?.[0].decision.status).toBe("accepted");
  });
});

describe("evidenceCounts", () => {
  it("returns all zeroes for a project with no evidence", () => {
    expect(evidenceCounts(makeProject())).toEqual({ pending: 0, accepted: 0, edited: 0, rejected: 0 });
  });

  it("counts an edited record under edited, not accepted", () => {
    const { project } = projectWithAcceptedEvidence();
    project.items[0].assets[0].name = "Renamed after acceptance";
    expect(evidenceCounts(project)).toMatchObject({ accepted: 0, edited: 1 });
  });
});
```

- [ ] **Step 3: Run and adapt**

Run: `npm run test:run -- src/lib/evidence.test.ts`
Expected: PASS. The hand-built `AiEvidenceRecord` is the likely friction point — if
TypeScript rejects it, add the missing required fields rather than widening the cast.

- [ ] **Step 4: Commit**

```bash
git add src/lib/evidence.test.ts
git commit -m "test: characterize evidence fingerprinting and acceptance drift detection"
```

---

## Task 6: Report Studio characterization

**Files:**
- Create: `src/lib/reporting.test.ts`

**Interfaces:**
- Consumes: fixtures from Task 1.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Read the module surface**

Read `src/lib/reporting.ts`, in particular `reportReadiness` (line 174),
`reportClaims` (line 280) and `deterministicNarrative` (line 356). Confirm the
`ReportReadinessCheck` and `ReportClaim` field names.

- [ ] **Step 2: Write the tests**

```ts
import { describe, expect, it } from "vitest";
import {
  deterministicNarrative, priorityRisks, reportClaims, reportFingerprint,
  reportReadiness, reportStudioState,
} from "./reporting";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";

/** A project that should clear the basic publication gates. */
function completeProject() {
  return makeProject({
    items: [makeItem({
      assets: [makeAsset({
        name: "Central Gateway",
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({
          title: "Firmware tampering",
          attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
          mitigations: ["Secure boot with rollback protection"],
        })],
      })],
    })],
  });
}

describe("reportStudioState", () => {
  it("initializes lazily and starts in draft", () => {
    expect(reportStudioState(makeProject()).status).toBe("draft");
  });

  it("does not mutate a project that has no reportStudio field", () => {
    const project = makeProject();
    reportStudioState(project);
    expect(project.reportStudio).toBeUndefined();
  });
});

describe("reportFingerprint", () => {
  it("is stable across repeated calls", () => {
    const project = completeProject();
    expect(reportFingerprint(project, "max")).toBe(reportFingerprint(project, "max"));
  });

  it("changes when the analysis content changes", () => {
    const project = completeProject();
    const before = reportFingerprint(project, "max");
    project.items[0].assets[0].name = "Renamed gateway";
    expect(reportFingerprint(project, "max")).not.toBe(before);
  });

  it("is unaffected by the updatedAt timestamp", () => {
    const project = completeProject();
    const before = reportFingerprint(project, "max");
    project.updatedAt = new Date(Date.now() + 60_000).toISOString();
    expect(reportFingerprint(project, "max")).toBe(before);
  });
});

describe("reportReadiness", () => {
  it("blocks scope when the project has no items", () => {
    const checks = reportReadiness(makeProject({ items: [] })).checks;
    expect(checks.find((check) => check.id === "scope")?.state).toBe("blocking");
  });

  it("blocks scope when the project has no description", () => {
    const project = completeProject();
    project.description = "";
    expect(reportReadiness(project).checks.find((check) => check.id === "scope")?.state).toBe("blocking");
  });

  it("passes asset coverage once an asset exists", () => {
    expect(reportReadiness(completeProject()).checks.find((check) => check.id === "assets")?.state).toBe("passed");
  });

  it("blocks asset coverage for a project with no assets", () => {
    const project = makeProject({ items: [makeItem({ assets: [] })] });
    expect(reportReadiness(project).checks.find((check) => check.id === "assets")?.state).toBe("blocking");
  });

  it("gives every check a stable id, a label and a valid state", () => {
    for (const check of reportReadiness(completeProject()).checks) {
      expect(check.id).toBeTruthy();
      expect(check.label).toBeTruthy();
      expect(["passed", "advisory", "blocking"]).toContain(check.state);
    }
  });

  it("attaches source references to each check so claims stay traceable", () => {
    const scope = reportReadiness(completeProject()).checks.find((check) => check.id === "scope");
    expect(scope?.sourceRefs.length).toBeGreaterThan(0);
  });
});

describe("priorityRisks", () => {
  it("is empty when every threat is acceptable", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(0) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
        })],
      })],
    });
    expect(priorityRisks(project)).toEqual([]);
  });

  it("surfaces high and critical threats", () => {
    const rows = priorityRisks(completeProject());
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe("reportClaims", () => {
  it("returns claims with unique ids", () => {
    const ids = reportClaims(completeProject()).map((claim) => claim.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every claim a non-empty statement", () => {
    for (const claim of reportClaims(completeProject())) {
      expect(claim.statement.trim().length).toBeGreaterThan(0);
    }
  });

  it("is deterministic for the same project", () => {
    const project = completeProject();
    expect(reportClaims(project)).toEqual(reportClaims(project));
  });
});

describe("deterministicNarrative", () => {
  it("produces a non-empty narrative for every audience", () => {
    const project = completeProject();
    for (const audience of ["executive", "engineering", "audit", "supplier"] as const) {
      expect(deterministicNarrative(project, audience).trim().length).toBeGreaterThan(0);
    }
  });

  it("is deterministic — the same project yields identical text", () => {
    const project = completeProject();
    expect(deterministicNarrative(project, "engineering")).toBe(deterministicNarrative(project, "engineering"));
  });

  it("differentiates audiences", () => {
    const project = completeProject();
    expect(deterministicNarrative(project, "executive")).not.toBe(deterministicNarrative(project, "engineering"));
  });
});
```

- [ ] **Step 3: Run and adapt**

Run: `npm run test:run -- src/lib/reporting.test.ts`
Expected: PASS. Check-id assertions (`"scope"`, `"assets"`) come from the source — if
an id differs, use the real one.

- [ ] **Step 4: Commit**

```bash
git add src/lib/reporting.test.ts
git commit -m "test: characterize report readiness gates, claims and narratives"
```

---

## Task 7: DFD rule-pack characterization

**Files:**
- Create: `src/lib/dfd.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks (builds its own `Architecture` fixtures).
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Write the tests**

```ts
import { describe, expect, it } from "vitest";
import {
  AUTOMOTIVE_RULE_PACK, elementKindFor, flowSecurityCoverage,
  generateThreatsFromArchitecture, protocolClasses, validateArchitecture,
} from "./dfd";
import type { Architecture } from "./types";

/** Cloud -> TCU over mTLS, crossing the vehicle perimeter. */
function crossBoundaryArchitecture(): Architecture {
  return {
    elements: [
      { id: "el_cloud", name: "Connected services cloud", kind: "externalInteractor", description: "", boundaries: [] },
      { id: "el_tcu", name: "Telematics control unit", kind: "process", description: "", boundaries: ["Vehicle perimeter"] },
    ],
    flows: [
      {
        id: "fl_1", name: "Remote commands", sourceId: "el_cloud", targetId: "el_tcu",
        protocol: "mTLS / HTTPS", crossesBoundary: true, authenticated: false, description: "",
      },
    ],
  };
}

describe("generateThreatsFromArchitecture", () => {
  it("returns nothing for an empty architecture", () => {
    expect(generateThreatsFromArchitecture({ elements: [], flows: [] })).toEqual([]);
  });

  it("generates findings for a cross-boundary unauthenticated flow", () => {
    expect(generateThreatsFromArchitecture(crossBoundaryArchitecture()).length).toBeGreaterThan(0);
  });

  it("is deterministic — identical input yields identical output and order", () => {
    const architecture = crossBoundaryArchitecture();
    expect(generateThreatsFromArchitecture(architecture)).toEqual(generateThreatsFromArchitecture(architecture));
  });

  it("stamps the rule pack id and version on every finding", () => {
    for (const threat of generateThreatsFromArchitecture(crossBoundaryArchitecture())) {
      expect(threat.rulePackId).toBe(AUTOMOTIVE_RULE_PACK.id);
      expect(threat.rulePackVersion).toBe(AUTOMOTIVE_RULE_PACK.version);
      expect(threat.ruleId).toBeTruthy();
    }
  });

  it("gives every finding a unique id", () => {
    const ids = generateThreatsFromArchitecture(crossBoundaryArchitecture()).map((threat) => threat.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("links every finding to a real interaction", () => {
    const architecture = crossBoundaryArchitecture();
    const elementIds = new Set(architecture.elements.map((element) => element.id));
    for (const threat of generateThreatsFromArchitecture(architecture)) {
      expect(elementIds.has(threat.interaction.sourceId)).toBe(true);
      if (threat.interaction.targetId) expect(elementIds.has(threat.interaction.targetId)).toBe(true);
    }
  });

  it("skips flows whose source is out of scope", () => {
    const architecture = crossBoundaryArchitecture();
    architecture.elements[0].security = { outOfScope: true };
    const flowFindings = generateThreatsFromArchitecture(architecture).filter((threat) => threat.interaction.flowId);
    expect(flowFindings).toEqual([]);
  });

  it("skips flows whose target is out of scope", () => {
    const architecture = crossBoundaryArchitecture();
    architecture.elements[1].security = { outOfScope: true };
    const flowFindings = generateThreatsFromArchitecture(architecture).filter((threat) => threat.interaction.flowId);
    expect(flowFindings).toEqual([]);
  });

  it("ignores a flow referencing an element that does not exist", () => {
    const architecture = crossBoundaryArchitecture();
    architecture.flows[0].targetId = "el_missing";
    const flowFindings = generateThreatsFromArchitecture(architecture).filter((threat) => threat.interaction.flowId);
    expect(flowFindings).toEqual([]);
  });

  it("gives every finding a feasibility rating in range", () => {
    for (const threat of generateThreatsFromArchitecture(crossBoundaryArchitecture())) {
      for (const value of Object.values(threat.feasibility)) {
        expect(value).toBeGreaterThanOrEqual(1);
        expect(value).toBeLessThanOrEqual(5);
      }
    }
  });
});

describe("AUTOMOTIVE_RULE_PACK", () => {
  it("declares an id and a version", () => {
    expect(AUTOMOTIVE_RULE_PACK.id).toBeTruthy();
    expect(AUTOMOTIVE_RULE_PACK.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("gives every rule a unique id", () => {
    const ids = AUTOMOTIVE_RULE_PACK.rules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("protocolClasses", () => {
  it("classifies a vehicle bus protocol", () => {
    expect(protocolClasses("CAN FD")).toContain("vehicleBus");
  });

  it("classifies an internet protocol", () => {
    expect(protocolClasses("HTTPS")).toContain("internet");
  });

  it("falls back to generic for an unknown protocol", () => {
    expect(protocolClasses("zzz-unknown-protocol")).toContain("generic");
  });

  it("is case-insensitive", () => {
    expect(protocolClasses("can fd")).toEqual(protocolClasses("CAN FD"));
  });
});

describe("elementKindFor", () => {
  it("returns a valid element kind for any name", () => {
    for (const name of ["Central gateway", "Telematics control unit", "zzz-unknown"]) {
      expect(["process", "dataStore", "externalInteractor", "trustBoundary"]).toContain(elementKindFor(name));
    }
  });
});

describe("flowSecurityCoverage", () => {
  it("reports zero of the total controls for a flow with no security profile", () => {
    const coverage = flowSecurityCoverage(crossBoundaryArchitecture().flows[0]);
    expect(coverage.protected).toBe(0);
    expect(coverage.total).toBeGreaterThan(0);
    expect(coverage.missing).toHaveLength(coverage.total);
  });

  it("counts each enabled control and drops it from missing", () => {
    const flow = { ...crossBoundaryArchitecture().flows[0], security: { sourceAuthenticated: true } };
    const coverage = flowSecurityCoverage(flow);
    expect(coverage.protected).toBe(1);
    expect(coverage.missing).toHaveLength(coverage.total - 1);
  });
});

describe("validateArchitecture", () => {
  it("returns no errors for a well-formed architecture", () => {
    const messages = validateArchitecture(crossBoundaryArchitecture());
    expect(messages.filter((message) => message.severity === "error")).toEqual([]);
  });

  it("gives every message an id, a severity and a title", () => {
    for (const message of validateArchitecture({ elements: [], flows: [] })) {
      expect(message.id).toBeTruthy();
      expect(["error", "warning", "info"]).toContain(message.severity);
      expect(message.title).toBeTruthy();
    }
  });
});
```

- [ ] **Step 2: Run and adapt**

Run: `npm run test:run -- src/lib/dfd.test.ts`
Expected: PASS. `protocolClasses` and `elementKindFor` assertions depend on the real
matching tables (`src/lib/dfd.ts:227` and `:219`) — read them and adjust the expected
classes if `"CAN FD"` or `"HTTPS"` map differently.

- [ ] **Step 3: Run the whole suite and commit**

Run: `npm run test:run`
Expected: every test file passes.

```bash
git add src/lib/dfd.test.ts
git commit -m "test: characterize the automotive DFD rule pack and model validation"
```

---

## Task 8: Continuous integration

**Files:**
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: the `test:run` script from Task 1.
- Produces: a CI pipeline every later task and phase relies on.

- [ ] **Step 1: Confirm the build works locally first**

Run each command and confirm it exits zero before wiring CI:

```bash
npx tsc --noEmit
npm run test:run
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
```

If any fails, fix it now — CI should be green on its first run.

- [ ] **Step 2: Write the workflow**

`.github/workflows/ci.yml`. The Tauri bundle is deliberately not built — it is
platform-specific and slow; `cargo check` catches Rust regressions at a fraction of
the cost.

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  frontend:
    name: Typecheck, test and build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - run: npm ci

      - name: Typecheck
        run: npx tsc --noEmit

      - name: Test
        run: npm run test:run

      - name: Build
        run: npm run build

  rust:
    name: Cargo check
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: dtolnay/rust-toolchain@stable

      - name: Install Linux WebKit dependencies
        run: |
          sudo apt-get update
          sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev \
            librsvg2-dev patchelf libssl-dev

      - uses: Swatinem/rust-cache@v2
        with:
          workspaces: src-tauri

      - name: Cargo check
        run: cargo check --manifest-path src-tauri/Cargo.toml --all-targets
```

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: typecheck, test, build and cargo check on every push"
```

Note: the style-lint step is added to this workflow in Task 15, once the linter exists.

---

## Task 9: Type hygiene

**Files:**
- Modify: `src/components/icons.tsx` (24 occurrences of `any`)
- Modify: `src/lib/ai.ts`, `src/lib/providers.ts`, `src/lib/generation.ts`, `src/components/Assistant.tsx`

**Interfaces:**
- Consumes: nothing.
- Produces: `IconProps` exported from `src/components/icons.tsx`, used by every icon component.

- [ ] **Step 1: Add `IconProps` and retype the icon components**

In `src/components/icons.tsx`, add below the `Icon` component:

```tsx
export interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}
```

Then replace every `(p: any)` with `(p: IconProps)`. There are 24. Do it with a single
substitution and verify the count:

```bash
grep -c '(p: any)' src/components/icons.tsx        # expect 24
sed -i '' 's/(p: any)/(p: IconProps)/g' src/components/icons.tsx
grep -c '(p: IconProps)' src/components/icons.tsx  # expect 24
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS. `Icon` already accepts exactly these three props plus `children`, so
the spread stays valid.

- [ ] **Step 3: Add a record-narrowing helper**

Every remaining `any` is a type-guard predicate or a normalizer over JSON parsed from a
model response — untrusted, arbitrarily shaped data. The correct type is `unknown` plus
an explicit narrow. Add this helper at the top of `src/lib/ai.ts` and export it:

```ts
/** Narrows unknown parsed JSON to an indexable record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Reads a string property from unknown parsed JSON, or undefined. */
export function strProp(value: unknown, key: string): string | undefined {
  return isRecord(value) && typeof value[key] === "string" ? (value[key] as string) : undefined;
}

/** Reads a finite number property from unknown parsed JSON, or undefined. */
export function numProp(value: unknown, key: string): number | undefined {
  return isRecord(value) && typeof value[key] === "number" && Number.isFinite(value[key])
    ? (value[key] as number)
    : undefined;
}
```

- [ ] **Step 4: Convert the predicates in `src/lib/ai.ts`**

The guards at lines 169-188 change from `(x: any)` to `(x: unknown)`. Because the return
type is already `x is T`, the narrow is the whole point — the parameter must be
`unknown` for the guard to be meaningful. Example, for `isImpact`:

```ts
const isImpact = (x: unknown): x is ImpactRating =>
  isRecord(x) &&
  ["safety", "financial", "operational", "privacy"].every((k) => typeof x[k] === "number");
```

Apply the same shape to `isSecProp`, `isStride` and `isFeas`. Change `sanitize`'s
predicate parameter to `(x: unknown) => boolean`.

For the normalizers `normDamage`, `normPath`, `normThreat` (lines 189-230) and the
inline `.map((x: any) => ...)` calls at lines 302, 316-317, change the parameter to
`unknown` and read fields through `strProp` / `numProp` / `isRecord` instead of direct
property access.

- [ ] **Step 5: Convert `providers.ts`, `generation.ts` and `Assistant.tsx`**

- `src/lib/providers.ts:99-100` — `(provider: any)` becomes `(provider: unknown)`; the
  existing `typeof provider.id === "string"` filter becomes `strProp(provider, "id") !== undefined`,
  and the `.map` reads fields through the helpers.
- `src/lib/generation.ts:15,28,43,54` — `toDamage`, `toPath`, `toThreat`, `toAsset` take
  `unknown` and read through the helpers. Each already supplies defaults for missing
  fields, so the narrowing slots in without changing behavior.
- `src/components/Assistant.tsx:176` — `(it: any, i)` becomes `(it: unknown, i: number)`;
  render through `strProp(it, "title") ?? strProp(it, "name") ?? ""`. Confirm the real
  field names by reading what `m.gen.items` holds first.

Do not use `as any` to silence an error, and do not widen a return type to make a call
site compile. If a site genuinely cannot be typed without a larger refactor, leave it,
note it in the commit body, and move on — it is not worth blocking Phase 1.

- [ ] **Step 6: Verify no behavior changed**

Run: `npx tsc --noEmit && npm run test:run`
Expected: both PASS.

The normalizers are defensive by design — they already tolerate missing and wrong-typed
fields. If a test fails, the narrowing has changed a default; compare against the
original branch and restore the original fallback value.

- [ ] **Step 7: Commit**

```bash
git add src/components/icons.tsx src/lib/ai.ts src/lib/providers.ts src/lib/generation.ts src/components/Assistant.tsx
git commit -m "refactor: replace any with explicit types across icons and AI client"
```

---

## Task 10: Brand mark and lockups

**Files:**
- Create: `brand/tara-mark.svg`, `brand/tara-mark-color.svg`, `brand/tara-lockup.svg`, `brand/README.md`

**Interfaces:**
- Consumes: nothing.
- Produces: `brand/tara-mark-color.svg` (the icon master, consumed by Task 11) and the
  path data reused by the inline React mark.

- [ ] **Step 1: Create the monochrome mark**

`brand/tara-mark.svg`. A 24×24 grid. The shield is a five-vertex angular escutcheon:
flat top, straight parallel sides, two chamfers meeting at a centered point. The `T` is
knocked out as negative space via `fill-rule="evenodd"`, and its stem terminates in a
chevron that echoes the shield's point. One path, no strokes — so it scales to any size
without stroke-width compensation.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <path
    fill="currentColor"
    fill-rule="evenodd"
    d="M4 3h16v9.5L12 21.5 4 12.5V3Zm3.5 4v2.5h3.25v7L12 17.9l1.25-1.4v-7H16.5V7H7.5Z"
  />
</svg>
```

- [ ] **Step 2: Verify it renders**

Open `brand/tara-mark.svg` in a browser. Confirm: the shield reads as a shield, the `T`
is clearly legible as negative space, and the stem's chevron foot points down. Then
shrink the browser zoom to check it survives at roughly 16px.

If the `T` is too thin or too heavy at small size, adjust only the bar and stem
coordinates (`7.5`/`16.5` for bar width, `10.75`/`13.25` for stem width) and keep the
shield outline fixed.

- [ ] **Step 3: Create the color mark**

`brand/tara-mark-color.svg` — the same path on a gradient, for the app icon and any
place the mark appears without inheriting color.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <defs>
    <linearGradient id="tara-mark" x1="4" y1="3" x2="20" y2="21.5" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#5FD3C6" />
      <stop offset="1" stop-color="#2A8C88" />
    </linearGradient>
  </defs>
  <path
    fill="url(#tara-mark)"
    fill-rule="evenodd"
    d="M4 3h16v9.5L12 21.5 4 12.5V3Zm3.5 4v2.5h3.25v7L12 17.9l1.25-1.4v-7H16.5V7H7.5Z"
  />
</svg>
```

- [ ] **Step 4: Create the sidebar lockup**

`brand/tara-lockup.svg` — mark plus wordmark, for reference. The app renders its own
lockup in JSX (Task 11); this file is the design source of truth.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 132 24" fill="none">
  <path
    fill="currentColor"
    fill-rule="evenodd"
    d="M4 3h16v9.5L12 21.5 4 12.5V3Zm3.5 4v2.5h3.25v7L12 17.9l1.25-1.4v-7H16.5V7H7.5Z"
  />
  <text
    x="30" y="17"
    font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    font-size="17" font-weight="700" letter-spacing="1.6" fill="currentColor"
  >TARA</text>
</svg>
```

- [ ] **Step 5: Create the full lockup**

`brand/tara-lockup-full.svg` — mark, wordmark and descriptor, for the report cover and
the window splash. The descriptor sits on its own baseline in `--text-2xs` proportions
with wide tracking, matching how the sidebar already sets `SECURITY WORKBENCH`.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 32" fill="none">
  <g transform="translate(0 4)">
    <path
      fill="currentColor"
      fill-rule="evenodd"
      d="M4 3h16v9.5L12 21.5 4 12.5V3Zm3.5 4v2.5h3.25v7L12 17.9l1.25-1.4v-7H16.5V7H7.5Z"
    />
  </g>
  <text
    x="34" y="17"
    font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    font-size="17" font-weight="700" letter-spacing="1.6" fill="currentColor"
  >TARA</text>
  <text
    x="34" y="28"
    font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    font-size="8.5" font-weight="500" letter-spacing="1.5" fill="currentColor" opacity="0.62"
  >AUTOMOTIVE SECURITY WORKBENCH</text>
</svg>
```

Open it in a browser and confirm the two baselines sit comfortably and the descriptor
does not overrun the 300-unit viewBox. If it does, widen the viewBox rather than
shrinking the text below 8px.

- [ ] **Step 6: Write the brand README**

`brand/README.md`:

```markdown
# Tara brand assets

## The mark

An angular shield with a negative-space `T`, drawn on a 24x24 grid.

- Shield: flat top edge (y=3), straight parallel sides (x=4 and x=20) descending to
  y=12.5, then two chamfers meeting at a centered point (12, 21.5).
- `T`: horizontal bar from x=7.5 to x=16.5, y=7 to y=9.5. Vertical stem from x=10.75
  to x=13.25, descending to y=16.5 and terminating in a 1.4-unit chevron at (12, 17.9)
  that echoes the shield's point.
- Rendered as one filled path with `fill-rule="evenodd"`. No strokes — the mark scales
  without stroke-width compensation and rasterizes identically at every size.

## Files

| File | Use |
|---|---|
| `tara-mark.svg` | Monochrome, inherits `currentColor`. In-app and favicon. |
| `tara-mark-color.svg` | Gradient. App-icon master and standalone placements. |
| `tara-lockup.svg` | Mark + `TARA` wordmark. Design reference for the sidebar. |
| `tara-lockup-full.svg` | Mark + wordmark + descriptor. Report cover and splash. |
| `tara-icon-1024.svg` | The app-icon artwork: glyph on a rounded-rect field. |
| `tara-icon-1024.png` | Generated from the SVG. The app-icon master — see below. |

## Colors

Gradient: `#5FD3C6` to `#2A8C88`, along the mark's diagonal.
App-icon field: `#0E1A22` to `#152A32`, vertical.

## Regenerating the app icons

The 1024px master is rasterized from `tara-icon-1024.svg`. Use the first tool
available:

```bash
rsvg-convert -w 1024 -h 1024 brand/tara-icon-1024.svg -o brand/tara-icon-1024.png
# or
magick -background none brand/tara-icon-1024.svg -resize 1024x1024 brand/tara-icon-1024.png
# or
inkscape brand/tara-icon-1024.svg -w 1024 -h 1024 -o brand/tara-icon-1024.png
# or, on macOS with no other tool installed
qlmanage -t -s 1024 -o brand brand/tara-icon-1024.svg && mv brand/tara-icon-1024.svg.png brand/tara-icon-1024.png
```

Then generate the platform set:

```bash
npx tauri icon brand/tara-icon-1024.png
```

This writes `src-tauri/icons/`. Record which tool you used in the commit message so
the set stays reproducible.
```

- [ ] **Step 7: Commit**

```bash
git add brand/
git commit -m "feat: add the Tara brand mark and lockups

Angular shield with a negative-space T on a 24x24 geometric grid.
Single evenodd path, no strokes, legible from 16px to 1024px."
```

---

## Task 11: App icons and in-app brand

**Files:**
- Create: `brand/tara-icon-1024.svg`, `brand/tara-icon-1024.png`
- Replace: `src-tauri/icons/*`
- Create: `public/favicon.svg`
- Modify: `index.html`, `src/components/icons.tsx`, `src/components/Shell.tsx`

**Interfaces:**
- Consumes: the path data and `IconProps` from Tasks 9 and 10.
- Produces: `IconTaraMark` exported from `src/components/icons.tsx`.

- [ ] **Step 1: Create the app-icon master SVG**

`brand/tara-icon-1024.svg`. A full-bleed rounded-rect field with the glyph centered at
50% of the canvas width — the proportion that still reads once macOS applies its
squircle mask and the platform adds its own padding.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="none">
  <defs>
    <linearGradient id="field" x1="0" y1="0" x2="0" y2="1024" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#152A32" />
      <stop offset="1" stop-color="#0E1A22" />
    </linearGradient>
    <linearGradient id="glyph" x1="256" y1="216" x2="768" y2="808" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#6FE0D2" />
      <stop offset="1" stop-color="#2A8C88" />
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" rx="228" fill="url(#field)" />
  <g transform="translate(128 120) scale(32)">
    <path
      fill="url(#glyph)"
      fill-rule="evenodd"
      d="M4 3h16v9.5L12 21.5 4 12.5V3Zm3.5 4v2.5h3.25v7L12 17.9l1.25-1.4v-7H16.5V7H7.5Z"
    />
  </g>
</svg>
```

The transform math, so it can be re-derived if the glyph changes: the shield occupies
grid x=4..20 (16 units) and y=3..21.5 (18.5 units). At `scale(32)` that is 512 × 592px.
Centering on 1024 gives `translate(128 120)` — x runs 256..768 and y runs 216..808, both
centered on 512. The glyph gradient spans exactly that box.

- [ ] **Step 2: Rasterize to 1024px PNG**

Try each in order until one succeeds:

```bash
rsvg-convert -w 1024 -h 1024 brand/tara-icon-1024.svg -o brand/tara-icon-1024.png \
  || magick -background none brand/tara-icon-1024.svg -resize 1024x1024 brand/tara-icon-1024.png \
  || inkscape brand/tara-icon-1024.svg -w 1024 -h 1024 -o brand/tara-icon-1024.png \
  || (qlmanage -t -s 1024 -o brand brand/tara-icon-1024.svg && mv brand/tara-icon-1024.svg.png brand/tara-icon-1024.png)
```

Verify: `file brand/tara-icon-1024.png` should report `PNG image data, 1024 x 1024`.
If every tool is missing, stop and report — do not ship a low-resolution master.

- [ ] **Step 3: Generate the platform icon set**

```bash
npx tauri icon brand/tara-icon-1024.png
```

This overwrites `src-tauri/icons/`. Confirm the stock Tauri spiral is gone:

```bash
ls -la src-tauri/icons/
```

Open `src-tauri/icons/128x128.png` and confirm it shows the Tara shield, not the
cyan-and-yellow Tauri logo.

- [ ] **Step 4: Add the web favicon**

Copy the mark to `public/favicon.svg`:

```bash
cp brand/tara-mark-color.svg public/favicon.svg
```

In `index.html`, inside `<head>`, above the `<title>`:

```html
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
```

Generate the raster web icons from the master:

```bash
sips -z 180 180 brand/tara-icon-1024.png --out public/apple-touch-icon.png
sips -z 192 192 brand/tara-icon-1024.png --out public/icon-192.png
sips -z 512 512 brand/tara-icon-1024.png --out public/icon-512.png
cp src-tauri/icons/icon.ico public/favicon.ico
```

(On Linux, substitute `magick brand/tara-icon-1024.png -resize NxN public/<name>.png`
for each `sips` call.)

The `.ico` is reused from the set `tauri icon` already generated in Step 3 rather than
built separately, so both stay in sync. Add the fallback link to `index.html` beneath
the SVG icon — browsers that ignore SVG favicons fall back to it:

```html
    <link rel="alternate icon" href="/favicon.ico" sizes="any" />
```

- [ ] **Step 5: Add the in-app mark component**

In `src/components/icons.tsx`, add:

```tsx
/** The Tara brand mark. Not part of the stroke icon set — it is a filled glyph. */
export function IconTaraMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label="Tara"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M4 3h16v9.5L12 21.5 4 12.5V3Zm3.5 4v2.5h3.25v7L12 17.9l1.25-1.4v-7H16.5V7H7.5Z"
      />
    </svg>
  );
}
```

- [ ] **Step 6: Use the mark in the sidebar**

In `src/components/Shell.tsx`, add `IconTaraMark` to the import from `./icons` and
replace the brand-logo contents:

```tsx
          <div className="brand-logo"><IconTaraMark size={20} /></div>
```

Remove `IconShield` from the import only if nothing else in the file uses it — it is
still used by the sidebar-project footer, so it stays.

- [ ] **Step 7: Use the mark on the report cover**

`src/components/ReportDocument.tsx:82` currently renders the generic shield. Change the
import on line 2 to `import { IconTaraMark } from "./icons";` and replace line 82:

```tsx
          <span className="report-cover-mark"><IconTaraMark size={18} /></span>
```

Leave the adjacent `<div><b>TARA</b><span>Cybersecurity engineering</span></div>` as-is —
it is already the lockup structure, and Phase 2 restyles it against the type tokens.
Confirm `IconShield` is no longer referenced anywhere in this file before removing it
from the import:

```bash
grep -n "IconShield" src/components/ReportDocument.tsx
```

- [ ] **Step 8: Verify in the running app**

Run: `npm run dev` and open http://localhost:1420
Expected: the sidebar shows the Tara shield, and the browser tab shows the new favicon.
Open a project and go to Risk evidence — the report cover shows the mark too.

- [ ] **Step 9: Typecheck, test and commit**

```bash
npx tsc --noEmit && npm run test:run
git add brand/ src-tauri/icons/ public/ index.html \
  src/components/icons.tsx src/components/Shell.tsx src/components/ReportDocument.tsx
git commit -m "feat: replace the stock Tauri icon with the Tara brand mark

Generates the full macOS, Windows and MSIX icon set from a 1024px master,
adds the web favicon and uses the mark in the sidebar.

Rasterized with: <record the tool you used>"
```

---

## Task 12: Color tokens

**Files:**
- Create: `src/styles/tokens.css`
- Modify: `src/styles.css` (import only)

**Interfaces:**
- Consumes: nothing.
- Produces: the complete color-token vocabulary that Phase 2 consumes. Token names are
  a published contract — Phase 2's plan is written against these exact names.

- [ ] **Step 1: Create the token file with the dark palette**

`src/styles/tokens.css`. This is additive — nothing consumes these until Phase 2, so
the app is unchanged after this task.

The governing rule: chrome is desaturated graphite, one accent hue carries interactive
affordance, and the risk ramp holds the only fully saturated color in the product.

```css
/* Tara design tokens — the single source of truth for color, type, space and motion.
   Dark is the default and is defined on bare :root. Light overrides appear twice:
   once for the explicit toggle, once for the OS preference. No color is defined
   only inside a media query. */

:root {
  /* ---- surface ---- */
  --surface-canvas: #0a0d12;
  --surface-sunken: #070a0e;
  --surface-raised: #12171f;
  --surface-overlay: #1a212b;
  --surface-inset: #0d1116;

  /* ---- border ---- */
  --border-subtle: #1a212b;
  --border-default: #253040;
  --border-strong: #35435a;
  --border-focus: #4dbcb2;

  /* ---- text ---- */
  --text-primary: #e8edf4;
  --text-secondary: #98a5b8;
  --text-tertiary: #64748b;
  --text-inverse: #0a0d12;
  --text-on-accent: #041518;

  /* ---- accent: the only interactive hue ---- */
  --accent: #3ba9a0;
  --accent-hover: #4dbcb2;
  --accent-active: #2f8d85;
  --accent-subtle: rgba(59, 169, 160, 0.12);
  --accent-border: rgba(59, 169, 160, 0.32);
  --accent-text: #6fd0c6;

  /* ---- risk ramp: the only fully saturated color in the product ---- */
  --risk-none-fg: #8b97a8;
  --risk-none-bg: rgba(139, 151, 168, 0.1);
  --risk-none-border: rgba(139, 151, 168, 0.34);
  --risk-low-fg: #35c281;
  --risk-low-bg: rgba(53, 194, 129, 0.11);
  --risk-low-border: rgba(53, 194, 129, 0.36);
  --risk-medium-fg: #f0bd2e;
  --risk-medium-bg: rgba(240, 189, 46, 0.11);
  --risk-medium-border: rgba(240, 189, 46, 0.36);
  --risk-high-fg: #fa8b34;
  --risk-high-bg: rgba(250, 139, 52, 0.11);
  --risk-high-border: rgba(250, 139, 52, 0.36);
  --risk-critical-fg: #f4595c;
  --risk-critical-bg: rgba(244, 89, 92, 0.12);
  --risk-critical-border: rgba(244, 89, 92, 0.38);

  /* ---- status ---- */
  --status-success-fg: #35c281;
  --status-success-bg: rgba(53, 194, 129, 0.11);
  --status-success-border: rgba(53, 194, 129, 0.34);
  --status-warning-fg: #f0bd2e;
  --status-warning-bg: rgba(240, 189, 46, 0.11);
  --status-warning-border: rgba(240, 189, 46, 0.34);
  --status-danger-fg: #f4595c;
  --status-danger-bg: rgba(244, 89, 92, 0.12);
  --status-danger-border: rgba(244, 89, 92, 0.36);
  --status-info-fg: #55a8dd;
  --status-info-bg: rgba(85, 168, 221, 0.11);
  --status-info-border: rgba(85, 168, 221, 0.34);

  /* ---- STRIDE: classification, not severity — deliberately low saturation ---- */
  --stride-spoofing: #9990d8;
  --stride-tampering: #c9a35a;
  --stride-repudiation: #c67da3;
  --stride-disclosure: #6699c9;
  --stride-dos: #c98d5c;
  --stride-elevation: #c97575;

  /* ---- ASIL: classification, not severity ---- */
  --asil-qm: #8b97a8;
  --asil-a: #74a9cc;
  --asil-b: #d3a95c;
  --asil-c: #dc8a58;
  --asil-d: #dc686b;
}
```

- [ ] **Step 2: Add the light palette**

Append to `src/styles/tokens.css`. The same overrides appear in both blocks so the
explicit toggle and the OS preference behave identically. Risk foregrounds are darkened
to hold 4.5:1 against a light canvas — amber especially.

```css
/* Light theme — explicit toggle */
:root[data-theme="light"] {
  --surface-canvas: #f7f9fb;
  --surface-sunken: #eef2f6;
  --surface-raised: #ffffff;
  --surface-overlay: #ffffff;
  --surface-inset: #f2f5f8;

  --border-subtle: #e4e9ef;
  --border-default: #d0d8e2;
  --border-strong: #aab7c7;
  --border-focus: #1a7f77;

  --text-primary: #10161e;
  --text-secondary: #4a5666;
  --text-tertiary: #6b7889;
  --text-inverse: #ffffff;
  --text-on-accent: #ffffff;

  --accent: #1a7f77;
  --accent-hover: #16706a;
  --accent-active: #125e59;
  --accent-subtle: rgba(26, 127, 119, 0.09);
  --accent-border: rgba(26, 127, 119, 0.28);
  --accent-text: #14655f;

  --risk-none-fg: #5b6878;
  --risk-none-bg: rgba(91, 104, 120, 0.08);
  --risk-none-border: rgba(91, 104, 120, 0.3);
  --risk-low-fg: #157a4d;
  --risk-low-bg: rgba(21, 122, 77, 0.08);
  --risk-low-border: rgba(21, 122, 77, 0.3);
  --risk-medium-fg: #8a6206;
  --risk-medium-bg: rgba(138, 98, 6, 0.09);
  --risk-medium-border: rgba(138, 98, 6, 0.3);
  --risk-high-fg: #b1500b;
  --risk-high-bg: rgba(177, 80, 11, 0.09);
  --risk-high-border: rgba(177, 80, 11, 0.3);
  --risk-critical-fg: #c02026;
  --risk-critical-bg: rgba(192, 32, 38, 0.08);
  --risk-critical-border: rgba(192, 32, 38, 0.3);

  --status-success-fg: #157a4d;
  --status-success-bg: rgba(21, 122, 77, 0.08);
  --status-success-border: rgba(21, 122, 77, 0.3);
  --status-warning-fg: #8a6206;
  --status-warning-bg: rgba(138, 98, 6, 0.09);
  --status-warning-border: rgba(138, 98, 6, 0.3);
  --status-danger-fg: #c02026;
  --status-danger-bg: rgba(192, 32, 38, 0.08);
  --status-danger-border: rgba(192, 32, 38, 0.3);
  --status-info-fg: #1c6ea4;
  --status-info-bg: rgba(28, 110, 164, 0.08);
  --status-info-border: rgba(28, 110, 164, 0.3);

  --stride-spoofing: #5b4fa8;
  --stride-tampering: #8a6206;
  --stride-repudiation: #96437a;
  --stride-disclosure: #1c6ea4;
  --stride-dos: #a25c1e;
  --stride-elevation: #a63f42;

  --asil-qm: #5b6878;
  --asil-a: #1c6ea4;
  --asil-b: #8a6206;
  --asil-c: #a25c1e;
  --asil-d: #c02026;
}
```

- [ ] **Step 3: Mirror the light palette onto the OS preference**

Append the same declarations again, guarded so an explicit dark choice still wins:

```css
@media (prefers-color-scheme: light) {
  :root:not([data-theme="dark"]) {
    /* Repeat every declaration from the :root[data-theme="light"] block above,
       verbatim. Both blocks must stay in sync — Task 15's lint asserts it. */
  }
}
```

Copy every line from the `[data-theme="light"]` block into this block. Do not use a
CSS `@import` or a shared class to deduplicate — the lint in Task 15 compares the two
blocks literally, and any indirection defeats it.

- [ ] **Step 4: Import the tokens**

At the very top of `src/styles.css`, before the existing `:root` block:

```css
@import "./styles/tokens.css";
```

The existing `:root` block stays for now. Phase 2 removes it once every consumer has
migrated. Both defining the old and new names is intentional and temporary.

- [ ] **Step 5: Verify nothing changed visually**

Run: `npm run dev`
Expected: the app looks **exactly** as it did before. Nothing consumes the new tokens
yet. If anything shifted, a new token name has collided with an old one — rename the
new one.

- [ ] **Step 6: Verify the light theme resolves**

In the browser devtools console:

```js
document.documentElement.setAttribute("data-theme", "light");
getComputedStyle(document.documentElement).getPropertyValue("--surface-canvas").trim();
// EXPECT: "#f7f9fb"
document.documentElement.setAttribute("data-theme", "dark");
getComputedStyle(document.documentElement).getPropertyValue("--surface-canvas").trim();
// EXPECT: "#0a0d12"
document.documentElement.removeAttribute("data-theme");
```

The app's appearance will not change — only the token values resolve differently.

- [ ] **Step 7: Commit**

```bash
git add src/styles/tokens.css src/styles.css
git commit -m "feat: add the color token layer with dark and light palettes

Chrome desaturates to graphite, one accent carries interactive affordance,
and the risk ramp holds the only fully saturated color. Additive — nothing
consumes these until phase 2."
```

---

## Task 13: Scale tokens and bundled fonts

**Files:**
- Modify: `src/styles/tokens.css`
- Create: `public/fonts/*.woff2`, `public/fonts/LICENSE`

**Interfaces:**
- Consumes: `src/styles/tokens.css` from Task 12.
- Produces: the type, space, radius, elevation and motion token vocabulary Phase 2 consumes.

- [ ] **Step 1: Download the fonts**

Both are SIL OFL 1.1. Fetch the variable builds and place them in `public/fonts/`:

- Inter: `InterVariable.woff2` and `InterVariable-Italic.woff2` from
  https://github.com/rsms/inter/releases (the `Inter-*.zip` web build)
- JetBrains Mono: `JetBrainsMono[wght].woff2` from
  https://github.com/JetBrains/JetBrainsMono/releases

Save both projects' `OFL.txt` concatenated into `public/fonts/LICENSE`, each preceded
by a line naming the font it covers.

Verify they are real font files, not HTML error pages:

```bash
ls -la public/fonts/
file public/fonts/*.woff2   # EXPECT: "Web Open Font Format (Version 2)"
```

- [ ] **Step 2: Declare the faces**

Prepend to `src/styles/tokens.css`, above the `:root` block. `font-display: swap` keeps
first paint immediate; local files mean no network request, which the offline guarantee
requires.

```css
@font-face {
  font-family: "Inter";
  src: url("/fonts/InterVariable.woff2") format("woff2");
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}

@font-face {
  font-family: "Inter";
  src: url("/fonts/InterVariable-Italic.woff2") format("woff2");
  font-weight: 100 900;
  font-style: italic;
  font-display: swap;
}

@font-face {
  font-family: "JetBrains Mono";
  src: url("/fonts/JetBrainsMono[wght].woff2") format("woff2");
  font-weight: 100 800;
  font-style: normal;
  font-display: swap;
}
```

- [ ] **Step 3: Add the scale tokens**

Append inside the existing bare `:root` block in `src/styles/tokens.css`:

```css
  /* ---- font families ---- */
  --font-sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-mono: "JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace;

  /* ---- type scale: nine steps, replacing 31 ad hoc sizes ---- */
  --text-2xs-size: 11px;   --text-2xs-line: 16px;  --text-2xs-track: 0.04em;
  --text-xs-size: 12px;    --text-xs-line: 16px;   --text-xs-track: 0.01em;
  --text-sm-size: 13px;    --text-sm-line: 20px;   --text-sm-track: 0em;
  --text-base-size: 14px;  --text-base-line: 21px; --text-base-track: 0em;
  --text-md-size: 16px;    --text-md-line: 24px;   --text-md-track: -0.01em;
  --text-lg-size: 18px;    --text-lg-line: 26px;   --text-lg-track: -0.011em;
  --text-xl-size: 22px;    --text-xl-line: 30px;   --text-xl-track: -0.014em;
  --text-2xl-size: 28px;   --text-2xl-line: 36px;  --text-2xl-track: -0.018em;
  --text-3xl-size: 36px;   --text-3xl-line: 44px;  --text-3xl-track: -0.022em;

  /* ---- weight ---- */
  --weight-regular: 400;
  --weight-medium: 500;
  --weight-semibold: 600;
  --weight-bold: 700;

  /* ---- space: 4pt grid ---- */
  --space-05: 2px;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-10: 40px;
  --space-12: 48px;
  --space-16: 64px;

  /* ---- radius: four values, replacing 16 ---- */
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-full: 999px;

  /* ---- control heights ---- */
  --control-sm: 28px;
  --control-md: 34px;
  --control-lg: 42px;

  /* ---- elevation ---- */
  --elev-1: 0 1px 2px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.18);
  --elev-2: 0 4px 12px rgba(0, 0, 0, 0.34), 0 12px 28px rgba(0, 0, 0, 0.22);
  --elev-3: 0 8px 24px rgba(0, 0, 0, 0.42), 0 24px 56px rgba(0, 0, 0, 0.3);

  /* ---- motion ---- */
  --motion-fast: 120ms;
  --motion-base: 180ms;
  --motion-slow: 260ms;
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-spring: cubic-bezier(0.34, 1.4, 0.64, 1);
}
```

- [ ] **Step 4: Add the light elevation override**

Shadows on a light canvas need to be tighter and less opaque. Append these three lines
to **both** light blocks (`[data-theme="light"]` and the `prefers-color-scheme` mirror):

```css
  --elev-1: 0 1px 2px rgba(16, 22, 30, 0.06), 0 2px 6px rgba(16, 22, 30, 0.05);
  --elev-2: 0 4px 10px rgba(16, 22, 30, 0.08), 0 10px 24px rgba(16, 22, 30, 0.06);
  --elev-3: 0 8px 20px rgba(16, 22, 30, 0.1), 0 20px 48px rgba(16, 22, 30, 0.08);
```

- [ ] **Step 5: Add density and reduced motion**

Append at the end of `src/styles/tokens.css`. Density overrides space and control
heights only — never the type scale, so text never drops below legibility.

```css
/* Compact density: tighter space and controls. The type scale is untouched. */
:root[data-density="compact"] {
  --space-2: 6px;
  --space-3: 9px;
  --space-4: 12px;
  --space-5: 15px;
  --space-6: 18px;
  --space-8: 24px;
  --space-10: 30px;
  --space-12: 36px;
  --space-16: 48px;

  --control-sm: 24px;
  --control-md: 29px;
  --control-lg: 36px;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --motion-fast: 0ms;
    --motion-base: 0ms;
    --motion-slow: 0ms;
  }
}
```

- [ ] **Step 6: Verify the fonts load and nothing regressed**

Run: `npm run dev`. In devtools:
- Network tab, filter Font: both `.woff2` files load from `/fonts/`, status 200, and no
  request goes to any external host.
- Console: `document.fonts.check("14px Inter")` → `true`

The app's appearance is unchanged — `body` still uses the old font stack until Phase 2.

- [ ] **Step 7: Commit**

```bash
git add public/fonts/ src/styles/tokens.css
git commit -m "feat: add type, space, radius, elevation and motion tokens

Bundles Inter and JetBrains Mono locally so the app stays fully offline.
Nine type steps replace 31 ad hoc sizes; four radii replace 16."
```

---

## Task 14: Theme and density plumbing

**Files:**
- Modify: `src/lib/types.ts` (`AiSettings`)
- Modify: `src/lib/store.tsx`
- Create: `src/lib/theme.ts`
- Create: `src/lib/theme.test.ts`
- Modify: `index.html`

**Interfaces:**
- Consumes: the `data-theme` and `data-density` contracts from Tasks 12 and 13.
- Produces: `ThemePreference`, `DensityPreference`, `resolveTheme`, `applyAppearance`
  from `src/lib/theme.ts`; `theme` and `density` on `AiSettings`; `setTheme` and
  `setDensity` on the app context. Phase 2's theme toggle consumes all of these.

- [ ] **Step 1: Write the failing test**

`src/lib/theme.test.ts`. This is real TDD — the module does not exist yet.

```ts
import { describe, expect, it } from "vitest";
import { resolveTheme } from "./theme";

describe("resolveTheme", () => {
  it("returns dark for an explicit dark preference regardless of the OS", () => {
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("returns light for an explicit light preference regardless of the OS", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("light", false)).toBe("light");
  });

  it("follows the OS when the preference is system", () => {
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
  });

  it("defaults an unknown preference to dark, the product default", () => {
    expect(resolveTheme(undefined, false)).toBe("dark");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:run -- src/lib/theme.test.ts`
Expected: FAIL — `Failed to resolve import "./theme"`.

- [ ] **Step 3: Write the module**

`src/lib/theme.ts`:

```ts
// Appearance preferences and how they resolve onto the document element.
export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";
export type DensityPreference = "comfortable" | "compact";

export const DEFAULT_THEME: ThemePreference = "system";
export const DEFAULT_DENSITY: DensityPreference = "comfortable";

/** Dark is the product default: an unknown preference resolves to dark. */
export function resolveTheme(preference: ThemePreference | undefined, osPrefersLight: boolean): ResolvedTheme {
  if (preference === "dark") return "dark";
  if (preference === "light") return "light";
  if (preference === "system") return osPrefersLight ? "light" : "dark";
  return "dark";
}

function osPrefersLight(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches === true;
}

/**
 * Stamps the resolved appearance onto <html>.
 *
 * `system` removes data-theme entirely so the tokens' prefers-color-scheme block
 * takes over — that block is guarded with :not([data-theme="dark"]), so leaving a
 * stale attribute behind would defeat it.
 */
export function applyAppearance(theme: ThemePreference, density: DensityPreference): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);

  if (density === "comfortable") root.removeAttribute("data-density");
  else root.setAttribute("data-density", density);

  const resolved = resolveTheme(theme, osPrefersLight());
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", resolved === "light" ? "#f7f9fb" : "#0a0d12");
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm run test:run -- src/lib/theme.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Extend `AiSettings`**

In `src/lib/types.ts`, add two optional fields to `AiSettings` (optional so existing
settings files load unchanged):

```ts
export interface AiSettings {
  activeProviderId: string;
  routingMode: AiRoutingMode;
  providers: AiProviderConfig[];
  temperature: number;
  systemPrompt: string;
  theme?: "dark" | "light" | "system";
  density?: "comfortable" | "compact";
}
```

- [ ] **Step 6: Apply the appearance on boot and expose setters**

In `src/lib/store.tsx`:

Add to the imports:

```tsx
import { applyAppearance, DEFAULT_DENSITY, DEFAULT_THEME, type DensityPreference, type ThemePreference } from "./theme";
```

Add to the `AppCtx` interface, next to `feasibilityMethod`:

```tsx
  theme: ThemePreference;
  setTheme: (t: ThemePreference) => void;
  density: DensityPreference;
  setDensity: (d: DensityPreference) => void;
```

Inside `AppProvider`, after the existing `settings` state declaration, derive the
current values and keep the document in sync:

```tsx
  const theme = settings.theme ?? DEFAULT_THEME;
  const density = settings.density ?? DEFAULT_DENSITY;

  useEffect(() => { applyAppearance(theme, density); }, [theme, density]);

  const setTheme = useCallback((next: ThemePreference) => updateSettings({ theme: next }), [updateSettings]);
  const setDensity = useCallback((next: DensityPreference) => updateSettings({ density: next }), [updateSettings]);
```

Place these **after** `updateSettings` is defined, or `useCallback` will close over an
undefined binding. Then add `theme, setTheme, density, setDensity` to the context value
object passed to the provider.

- [ ] **Step 7: Keep `system` reactive to OS changes**

Still inside `AppProvider`, so a user on `system` sees the theme flip live:

```tsx
  useEffect(() => {
    if (theme !== "system" || typeof window === "undefined") return;
    const query = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyAppearance("system", density);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [theme, density]);
```

- [ ] **Step 8: Prevent a flash of the wrong theme**

In `index.html`, immediately before `</head>`, add a blocking script. It runs before
first paint, so a light-theme user never sees a dark flash. It duplicates a little of
`resolveTheme` deliberately — it cannot import a module.

```html
    <script>
      // Runs before first paint. Mirrors resolveTheme in src/lib/theme.ts.
      try {
        var s = JSON.parse(localStorage.getItem("tara-agent.settings.v1") || "{}");
        if (s.theme === "dark" || s.theme === "light") {
          document.documentElement.setAttribute("data-theme", s.theme);
        }
        if (s.density === "compact") {
          document.documentElement.setAttribute("data-density", "compact");
        }
      } catch (e) { /* first run, or storage unavailable */ }
    </script>
```

The key `"tara-agent.settings.v1"` is `LS_SETTINGS` from `src/lib/store.tsx:18`. If that
constant is ever renamed, this script must be updated with it — it cannot import the
module, so the duplication is deliberate.

In the Tauri build, settings come from a file rather than localStorage, so this script
is a no-op there and the `useEffect` in Step 6 handles it. That is acceptable: the Tauri
window is already configured `"theme": "Dark"` in `src-tauri/tauri.conf.json`.

- [ ] **Step 9: Verify end to end**

Run: `npm run dev`. In the devtools console:

```js
// Nothing should look different yet — no component consumes the tokens until phase 2.
document.documentElement.setAttribute("data-theme", "light");
getComputedStyle(document.documentElement).getPropertyValue("--surface-canvas").trim(); // "#f7f9fb"
document.documentElement.setAttribute("data-density", "compact");
getComputedStyle(document.documentElement).getPropertyValue("--space-4").trim();        // "12px"
document.documentElement.removeAttribute("data-theme");
document.documentElement.removeAttribute("data-density");
```

- [ ] **Step 10: Typecheck, test and commit**

```bash
npx tsc --noEmit && npm run test:run
git add src/lib/theme.ts src/lib/theme.test.ts src/lib/types.ts src/lib/store.tsx index.html
git commit -m "feat: persist and apply theme and density preferences

Adds resolveTheme/applyAppearance, stores the preference in AiSettings and
stamps data-theme/data-density on the document. A pre-paint script prevents
a flash of the wrong theme."
```

---

## Task 15: Style lint gate

**Files:**
- Create: `scripts/lint-styles.mjs`
- Modify: `package.json` (script)
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `src/styles/tokens.css` from Tasks 12 and 13.
- Produces: the `npm run lint:styles` script. Phase 2 relies on this gate to keep the
  overhaul from regressing as it migrates 403 literals.

- [ ] **Step 1: Write the linter**

`scripts/lint-styles.mjs`. Node's built-in modules only — no dependency.

During Phase 1 the old `:root` block in `styles.css` still holds literals, so the
literal rule runs in **warn** mode. Phase 2 flips `STRICT` to `true` in its final task,
once every consumer has migrated.

```js
#!/usr/bin/env node
// Fails the build on untokenized color, font-size and border-radius literals.
// tokens.css is the only file allowed to contain raw color values.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const STRICT = false; // Phase 2 flips this to true in its final task.
const TOKENS = "src/styles/tokens.css";
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g;
const FONT_SIZE = /font-size:\s*(?!var\()[^;]+/g;
const RADIUS = /border-radius:\s*(?!var\()[^;]+/g;

function cssFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return path.endsWith(".css") ? [path] : [];
  });
}

const problems = [];
const warnings = [];

for (const file of cssFiles("src")) {
  if (file === TOKENS) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    const where = `${file}:${index + 1}`;
    const trimmed = line.trim();
    if (trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("@import")) return;

    // All three rules share STRICT. The existing styles.css violates every one of
    // them today (403 color literals, 31 font sizes, 16 radii); phase 2 migrates
    // them together and flips the flag in the same task.
    const report = STRICT ? problems : warnings;
    for (const match of line.match(COLOR) ?? []) {
      report.push(`${where}  color literal '${match}' — use a token from ${TOKENS}`);
    }
    for (const match of line.match(FONT_SIZE) ?? []) {
      report.push(`${where}  ${match.trim()} — use var(--text-*-size)`);
    }
    for (const match of line.match(RADIUS) ?? []) {
      report.push(`${where}  ${match.trim()} — use var(--radius-*)`);
    }
  });
}

// The two light-theme blocks in tokens.css must stay identical.
const tokens = readFileSync(TOKENS, "utf8");
const explicit = tokens.match(/:root\[data-theme="light"\]\s*\{([^}]*)\}/)?.[1];
const media = tokens.match(/:root:not\(\[data-theme="dark"\]\)\s*\{([^}]*)\}/)?.[1];
const declarations = (block) =>
  (block ?? "").split(";").map((s) => s.trim()).filter((s) => s && !s.startsWith("/*")).sort().join(";");

if (!explicit || !media) {
  problems.push(`${TOKENS}  could not find both light-theme blocks`);
} else if (declarations(explicit) !== declarations(media)) {
  problems.push(`${TOKENS}  the two light-theme blocks have diverged — they must declare identically`);
}

for (const warning of warnings) console.warn(`warn  ${warning}`);
for (const problem of problems) console.error(`error ${problem}`);

if (warnings.length) console.warn(`\n${warnings.length} untokenized value(s) pending migration (non-blocking until phase 2).`);
if (problems.length) {
  console.error(`\n${problems.length} style problem(s).`);
  process.exit(1);
}
console.log("Styles OK.");
```

- [ ] **Step 2: Add the script**

In `package.json` `"scripts"`:

```json
    "lint:styles": "node scripts/lint-styles.mjs",
```

- [ ] **Step 3: Run it**

Run: `npm run lint:styles`

Expected: exits **0**, with several hundred warnings from the existing `styles.css` —
that is correct and non-blocking. Phase 2 clears them and flips `STRICT` to `true`.

Sanity-check the warning count is in the right range:

```bash
npm run lint:styles 2>&1 | grep -c '^warn'   # expect roughly 400-500
```

If it reports zero warnings the regexes are not matching — check that `cssFiles`
is actually reaching `src/styles.css`. Do not weaken the regexes to make output quiet.

- [ ] **Step 4: Verify the light-block comparison bites**

```bash
# Diverge the two light blocks
sed -i '' '0,/--surface-canvas: #f7f9fb;/s//--surface-canvas: #ffffff;/' src/styles/tokens.css
npm run lint:styles   # EXPECT: exit 1, "the two light-theme blocks have diverged"
git checkout src/styles/tokens.css
npm run lint:styles   # EXPECT: exit 0
```

- [ ] **Step 5: Add the gate to CI**

In `.github/workflows/ci.yml`, in the `frontend` job between `Typecheck` and `Test`:

```yaml
      - name: Lint styles
        run: npm run lint:styles
```

- [ ] **Step 6: Full verification**

```bash
npx tsc --noEmit
npm run lint:styles
npm run test:run
npm run build
```

All four must exit zero.

- [ ] **Step 7: Commit**

```bash
git add scripts/lint-styles.mjs package.json .github/workflows/ci.yml
git commit -m "ci: gate styles against untokenized literals

Fails on raw font-size and border-radius outside tokens.css, warns on color
literals until phase 2 completes the migration, and asserts the two
light-theme blocks stay identical."
```

---

## Phase 1 Definition of Done

- [ ] `npm run test:run` passes; `engine.test.ts` covers all 25 risk-matrix cells and all 36 ASIL combinations
- [ ] Every mutation check in Tasks 1, 2, 4 and 15 produced a real failure, and every source file was restored
- [ ] `npx tsc --noEmit` passes with no `any` remaining in `icons.tsx`
- [ ] CI is green on GitHub
- [ ] `src-tauri/icons/128x128.png` shows the Tara shield, not the Tauri spiral
- [ ] The sidebar, the report cover and the browser tab all show the new mark
- [ ] `document.fonts.check("14px Inter")` is `true` and no font request leaves the machine
- [ ] Toggling `data-theme` and `data-density` changes resolved token values
- [ ] **The app looks unchanged** — Phase 1 is additive; Phase 2 consumes the tokens

## Handoff to Phase 2

Phase 2's plan is written against the exact token names created in Tasks 12 and 13.
Before writing it, confirm the final names in `src/styles/tokens.css` — if a name
changed during implementation, the Phase 2 plan must use the real one.
