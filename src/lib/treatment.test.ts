import { describe, expect, it } from "vitest";
import { CAL_QUALIFIER, CAL_TABLE, calOf, recordedResidualRisk, residualRisk, treatmentComplete, treatmentSummary } from "./treatment";
import { attackPathRisk, projectReadiness } from "./engine";
import { treatmentDecisionRows } from "./reporting";
import {
  FEAS, IMPACT, LENIENT_RISK_MODEL, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat, STRICT_RISK_MODEL,
} from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import { ensureProjectControls } from "./controls";
import type { Project } from "./types";

/**
 * A realistic pre-Phase-3 project: item, asset, damage scenarios, threat scenarios with
 * attack paths, mitigations, architecture, functionalSafety and reportStudio, all built
 * from the real factories in __fixtures__/project.ts and then serialized — see
 * pre-phase-3-project.json. It carries no `assurance` field and no `treatment` on any
 * attack path, exactly as a project saved before Phase 3 existed would.
 *
 * Returns a fresh deep clone every call so no test can leak a mutation into another.
 */
function loadPrePhase3Fixture(): Project {
  // Its mitigations are still bare strings on disk; `ensureProjectControls` is what
  // store.tsx runs at the storage boundary, so this is the shape every consumer of a
  // loaded legacy project actually sees.
  return ensureProjectControls(JSON.parse(JSON.stringify(prePhase3Fixture)) as Project);
}

describe("residualRisk", () => {
  it("equals the initial risk when no treatment is recorded", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({ feasibility: FEAS(5) });
    expect(residualRisk(asset, path, "max")).toBe(5);
  });

  it("equals the initial risk when the decision carries no residual ratings", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: FEAS(5),
      treatment: { option: "reduce", rationale: "Signed firmware." },
    });
    expect(residualRisk(asset, path, "max")).toBe(5);
  });

  it("uses the residual feasibility when present", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: FEAS(5),
      treatment: { option: "reduce", rationale: "Signed firmware.", residualFeasibility: FEAS(1) },
    });
    // AF 1, impact 5 -> RISK_MATRIX[0][4]
    expect(residualRisk(asset, path, "max")).toBe(2);
  });

  it("uses the residual impact when present", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: FEAS(5),
      treatment: { option: "reduce", rationale: "Isolated.", residualImpact: IMPACT(0) },
    });
    // AF 5, impact 1 -> RISK_MATRIX[4][0]
    expect(residualRisk(asset, path, "max")).toBe(2);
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
    expect(residualRisk(asset, path, "max")).toBe(5);
  });

  it("mirrors attackPathRisk's impact resolution — linked damage scenario wins over asset max", () => {
    const low = makeDamage({ impact: IMPACT(0) });
    const high = makeDamage({ impact: IMPACT(4) });
    const asset = makeAsset({ damageScenarios: [low, high] });
    const path = makeAttackPath({ feasibility: FEAS(5), damageScenarioId: low.id });
    // linked scenario gives impact 1, not the asset max of 5 -> RISK_MATRIX[4][0]
    expect(residualRisk(asset, path, "max")).toBe(2);
  });

  it("applies the method it is given to the residual rating", () => {
    // FEAS(n) sets all five metrics identically, so every other test here would pass
    // whether residualRisk used "max" or "average" — it can't distinguish the two.
    // This metric set is deliberately asymmetric: max = 5, average = (1+1+1+1+5)/5 = 1.8 -> rounds to 2.
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(0) })] });
    const path = makeAttackPath({
      feasibility: FEAS(1),
      treatment: {
        option: "reduce",
        rationale: "Partial mitigation, equipment barrier remains.",
        residualFeasibility: { ...FEAS(1), equipment: 5 },
      },
    });
    // impact 1 (IMPACT(0)); max AF 5 -> RISK_MATRIX[4][0] = 2; average AF 2 -> RISK_MATRIX[1][0] = 1.
    expect(residualRisk(asset, path, "max")).toBe(2);
  });

  it("uses the project's risk model, not the default", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: FEAS(1),
      treatment: { option: "reduce", rationale: "Documented.", residualFeasibility: FEAS(1) },
    });
    // Residual feasibility AF 1, impact 5 -> risk 2 by default, risk 5 under STRICT_RISK_MODEL.
    expect(recordedResidualRisk(asset, path, "max")).toBe(2);
    expect(recordedResidualRisk(asset, path, "max", STRICT_RISK_MODEL)).toBe(5);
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

describe("treatmentSummary", () => {
  it("reports zero required and zero decided for a project with no attack paths", () => {
    const project = makeProject({
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [] })] })],
    });
    const summary = treatmentSummary(project, "max");
    expect(summary.required).toBe(0);
    expect(summary.decided).toBe(0);
  });

  it("does not require a decision when the project's only path is low risk", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(0) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const summary = treatmentSummary(project, "max");
    // AF 1, impact 1 -> RISK_MATRIX[0][0] = 1, which is <= 2 (isRiskAcceptable) and needs no decision.
    expect(summary.required).toBe(0);
    expect(summary.decided).toBe(0);
  });

  it("requires a decision for a high-risk path that has none recorded", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const summary = treatmentSummary(project, "max");
    // AF 5, impact 5 -> RISK_MATRIX[4][4] = 5, above the acceptable threshold.
    expect(summary.required).toBe(1);
    expect(summary.decided).toBe(0);
  });

  it("counts the same high-risk path as decided once it carries a complete decision", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({
        attackPaths: [makeAttackPath({
          feasibility: FEAS(5),
          treatment: { option: "retain", rationale: "Accepted by the OEM security board." },
        })],
      })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const summary = treatmentSummary(project, "max");
    expect(summary.required).toBe(1);
    expect(summary.decided).toBe(1);
  });

  it("still counts a high-risk path as undecided when its decision has an empty rationale", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({
        attackPaths: [makeAttackPath({
          feasibility: FEAS(5),
          treatment: { option: "retain", rationale: "" },
        })],
      })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const summary = treatmentSummary(project, "max");
    expect(summary.required).toBe(1);
    expect(summary.decided).toBe(0);
  });

  // The acceptability threshold boundary (Task 2 review gap): treatmentSummary skips a
  // path with `attackPathRisk(asset, path) <= 2`, which is exactly isRiskAcceptable's own
  // threshold (engine.ts: `r <= 2`; see engine.test.ts's "accepts 1 and 2, rejects 3 and
  // above"). Every test above this point uses risk 1 or risk 5 — never exactly 2 or 3 — so
  // an off-by-one to `< 2` (over-counts 2 as required) or `<= 3` (under-counts 3 as not
  // required) would still pass the whole suite above. These two pin both sides.
  it("does not require a decision when a path's risk lands exactly on the acceptable threshold (2)", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(3) })], // impactValue = 3 + 1 = 4
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 1, impact 4 -> RISK_MATRIX[0][3] = 2 (row 0 = AF 1: [1, 1, 1, 2, 2]).
    expect(attackPathRisk(asset, path, "max")).toBe(2);
    const summary = treatmentSummary(project, "max");
    expect(summary.required).toBe(0);
    expect(summary.decided).toBe(0);
  });

  it("requires a decision when a path's risk is exactly one above the acceptable threshold (3)", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })], // impactValue = 4 + 1 = 5
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(2) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 2, impact 5 -> RISK_MATRIX[1][4] = 3 (row 1 = AF 2: [1, 1, 2, 2, 3]).
    expect(attackPathRisk(asset, path, "max")).toBe(3);
    const summary = treatmentSummary(project, "max");
    expect(summary.required).toBe(1);
    expect(summary.decided).toBe(0);
  });

  it("uses the project's risk model, not the default", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
    });
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 1, impact 5 -> risk 2 (acceptable) by default, risk 5 (above threshold) under STRICT_RISK_MODEL.
    expect(attackPathRisk(asset, path, "max")).toBe(2);
    expect(attackPathRisk(asset, path, "max", STRICT_RISK_MODEL)).toBe(5);
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    expect(treatmentSummary(project, "max")).toEqual({ required: 0, decided: 0 });
    expect(treatmentSummary({ ...project, riskModel: STRICT_RISK_MODEL }, "max")).toEqual({ required: 1, decided: 0 });
  });

  // Pins `isRiskAcceptable(initialRisk, model)` at this function's own call site
  // (treatment.ts): dropping the `model` argument there would silently keep judging against
  // the default's threshold of 2, and the straddling case above only ever raises the
  // threshold (STRICT_RISK_MODEL lowers it to 1) -- this one lowers required count to zero
  // instead, the direction a dropped argument would get backwards.
  it("does not require a decision for risk 4 once the project raises its threshold to 4", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
    });
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 4, impact 5 -> risk 4 under the default matrix, which LENIENT_RISK_MODEL reuses.
    expect(attackPathRisk(asset, path, "max")).toBe(4);
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    expect(treatmentSummary(project, "max").required).toBe(1);
    expect(treatmentSummary({ ...project, riskModel: LENIENT_RISK_MODEL }, "max").required).toBe(0);
  });
});

describe("treatmentSummary and treatmentDecisionRows select the same population", () => {
  // Three surfaces decide which attack paths require an ISO/SAE 21434 treatment decision:
  // `treatmentSummary` (this module — drives projectReadiness's gate, the Assurance tab
  // count and the TREATMENT metric strip), `treatmentDecisionRows` (reporting.ts — drives
  // the report's treatment table and claim C-008) and `TreatmentPanel`'s own list. They
  // must select exactly the same paths. `treatmentDecisionRows`'s doc comment asserts this
  // in prose ("the same population `treatmentSummary` counts"); until `treatmentSummary`
  // called `isRiskAcceptable` instead of re-deriving `<= 2`, that agreement rested on two
  // independent literals happening to hold the same number. These tests hold the two
  // implementations against each other over a population that straddles the threshold on
  // both sides, so a divergence in either one fails here.

  /** One asset per risk level: a single damage scenario, threat and attack path each. */
  function spanningProject(): Project {
    const rated = (impact: number, feas: number, label: string) => makeAsset({
      name: label,
      damageScenarios: [makeDamage({ impact: IMPACT(impact) })],
      threatScenarios: [makeThreat({
        title: label,
        attackPaths: [makeAttackPath({ title: `${label} path`, feasibility: FEAS(feas) })],
      })],
    });
    return makeProject({
      items: [makeItem({
        assets: [
          rated(0, 1, "Risk 1"), // AF 1, impact 1 -> RISK_MATRIX[0][0] = 1 (acceptable)
          rated(3, 1, "Risk 2"), // AF 1, impact 4 -> RISK_MATRIX[0][3] = 2 (acceptable, on the boundary)
          rated(4, 2, "Risk 3"), // AF 2, impact 5 -> RISK_MATRIX[1][4] = 3 (requires a decision)
          rated(4, 5, "Risk 5"), // AF 5, impact 5 -> RISK_MATRIX[4][4] = 5 (requires a decision)
        ],
      })],
    });
  }

  function everyPath(project: Project) {
    return project.items.flatMap((item) => item.assets.flatMap((asset) =>
      asset.threatScenarios.flatMap((threat) => threat.attackPaths.map((path) => ({ asset, path })))));
  }

  it("straddles the threshold — the fixture itself has paths on both sides", () => {
    // Guards the two tests below from passing vacuously: if every path were above (or
    // below) the threshold, "the same population" would hold for any threshold at all.
    const paths = everyPath(spanningProject());
    expect(paths.map(({ asset, path }) => attackPathRisk(asset, path, "max"))).toEqual([1, 2, 3, 5]);
  });

  it("counts exactly the paths reporting.ts puts in the report's treatment table", () => {
    const project = spanningProject();
    const rows = treatmentDecisionRows(project, "max");
    const summary = treatmentSummary(project, "max");

    expect(rows.map((row) => row.pathTitle).sort()).toEqual(["Risk 3 path", "Risk 5 path"]);
    expect(summary.required).toBe(rows.length);
    expect(summary.required).toBeLessThan(everyPath(project).length);
  });

  it("agrees on the decided count once one of those paths carries a decision", () => {
    const project = spanningProject();
    const risk3 = project.items[0].assets[2].threatScenarios[0].attackPaths[0];
    risk3.treatment = { option: "retain", rationale: "Accepted by the OEM security board." };

    const summary = treatmentSummary(project, "max");
    const rows = treatmentDecisionRows(project, "max");
    expect(summary.decided).toBe(rows.filter((row) => row.decisionComplete).length);
    expect(summary.decided).toBe(1);
    expect(summary.decided).toBeLessThan(summary.required);
  });

  it("agrees on the pre-phase-3 fixture, whose paths were rated without either function in mind", () => {
    const fixture = loadPrePhase3Fixture();
    expect(treatmentSummary(fixture, "max").required).toBe(treatmentDecisionRows(fixture, "max").length);
    // 5 of the fixture's 6 paths — pinned so an agreement of two zeros cannot pass.
    expect(treatmentSummary(fixture, "max").required).toBe(5);
  });
});

describe("projectReadiness — treatmentDecision step, the vacuously-complete case", () => {
  // Task 2 review gap: projectReadiness's treatmentDecisionProgress is
  //   decisions.required > 0 ? ratio(decided, required) : (threats.length > 0 ? 1 : 0)
  // The existing empty-project characterization test (engine.test.ts, "scores an empty
  // project at zero...") and makeProject()'s own default both have zero threat scenarios,
  // so for both of them `threats.length > 0` is false and the ternary's two branches
  // collapse to the same value (0) — the `threats.length > 0 ? 1 : 0` distinction is never
  // actually exercised. This test has a real threat scenario (threats.length === 1) whose
  // only attack path is low risk (decisions.required === 0), so it can only read complete
  // via the `threats.length > 0 ? 1` branch specifically.
  it("is complete for a project with threat scenarios that are all low risk, not just an empty project", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(0) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    // AF 1, impact 1 -> RISK_MATRIX[0][0] = 1, well under the threshold.
    const summary = treatmentSummary(project, "max");
    expect(summary.required).toBe(0);

    const step = projectReadiness(project, "max").steps.find((s) => s.id === "treatmentDecision");
    expect(step?.complete).toBe(true);
    expect(step?.progress).toBe(1);
  });
});

describe("pre-phase-3 project fixture — treatment.ts stays additive", () => {
  it("residualRisk equals the initial attackPathRisk for every attack path, since none carries a treatment", () => {
    const fixture = loadPrePhase3Fixture();
    let checked = 0;
    for (const item of fixture.items) {
      for (const asset of item.assets) {
        for (const threat of asset.threatScenarios) {
          for (const path of threat.attackPaths) {
            expect(path.treatment).toBeUndefined();
            expect(residualRisk(asset, path, "max")).toBe(attackPathRisk(asset, path, "max"));
            checked++;
          }
        }
      }
    }
    // Guards against the loop above silently checking nothing if the fixture were empty.
    expect(checked).toBeGreaterThan(0);
  });

  it("treatmentSummary reports the correct required count and zero decided", () => {
    const fixture = loadPrePhase3Fixture();
    // Each attack path's AF (max of its five feasibility metrics) x impact (linked damage
    // scenario's max category + 1) against RISK_MATRIX (engine.ts):
    //   V2X spoofing / rogue RSU:         AF 3, impact 4 -> RISK_MATRIX[2][3] = 3 (required)
    //   V2X spoofing / SDR injection:     AF 4, impact 4 -> RISK_MATRIX[3][3] = 3 (required)
    //   V2X tracking / passive RF:        AF 2, impact 5 -> RISK_MATRIX[1][4] = 3 (required)
    //   OTA tamper / MITM substitution:   AF 4, impact 4 -> RISK_MATRIX[3][3] = 3 (required)
    //   OTA tamper / forced rollback:     AF 3, impact 4 -> RISK_MATRIX[2][3] = 3 (required)
    //   CAN gateway / cross-domain flood: AF 3, impact 3 -> RISK_MATRIX[2][2] = 2 (acceptable)
    // 5 of the fixture's 6 attack paths require a decision; none carries a `treatment`.
    const summary = treatmentSummary(fixture, "max");
    expect(summary.required).toBe(5);
    expect(summary.decided).toBe(0);
  });
});

// Literal, independently-typed duplicate of CAL_TABLE in treatment.ts. This is deliberate
// duplication, not DRY-able: it exists so an unreviewed change to the source table cannot pass
// silently. The cells are the ISO/SAE 21434:2021 Annex E (informative) Table E.1 example CAL
// determination, verified against the standard text on 2026-09-08 (severe x adjacent was CAL3
// in the original transcription and is CAL4 in the standard). Do not "fix" this by importing
// CAL_TABLE and comparing it to itself — that would make every test below vacuous.
const EXPECTED_CAL: Record<string, Record<string, string>> = {
  severe: { network: "CAL4", adjacent: "CAL4", local: "CAL3", physical: "CAL2" },
  major: { network: "CAL3", adjacent: "CAL3", local: "CAL2", physical: "CAL1" },
  moderate: { network: "CAL2", adjacent: "CAL2", local: "CAL1", physical: "CAL1" },
  negligible: { network: "CAL1", adjacent: "CAL1", local: "CAL1", physical: "CAL1" },
};

// A representative impact value (1..5) that lands in each band, for exercising calOf's table
// lookup independently of the "band mapping" tests below.
const BAND_IMPACT: Record<string, number> = { severe: 5, major: 4, moderate: 3, negligible: 1 };

const BANDS = ["severe", "major", "moderate", "negligible"] as const;
const VECTORS = ["network", "adjacent", "local", "physical"] as const;

describe("calOf — the ISO/SAE 21434 Annex E Table E.1 CAL table", () => {
  it("qualifies every CAL value as the verified Annex E example, never as unverified", () => {
    expect(CAL_QUALIFIER).toMatch(/Annex E/);
    expect(CAL_QUALIFIER).toMatch(/Table E\.1/);
    expect(CAL_QUALIFIER).toMatch(/verified against the standard text/);
    expect(CAL_QUALIFIER).not.toMatch(/not verified/i);
    expect(CAL_QUALIFIER).not.toMatch(/Annex D/);
  });

  for (const band of BANDS) {
    for (const vector of VECTORS) {
      const expected = EXPECTED_CAL[band][vector];
      it(`${band} x ${vector} = ${expected}`, () => {
        expect(calOf(BAND_IMPACT[band], vector)).toBe(expected);
      });
    }
  }

  describe("impactValue band mapping", () => {
    // network is the only column where every band has a distinct CAL, so it is the one that
    // can actually distinguish "5 -> severe" from "4 -> major" from "3 -> moderate" from
    // "2 and 1 -> negligible" rather than passing by coincidence.
    it("5 -> severe (CAL4)", () => expect(calOf(5, "network")).toBe("CAL4"));
    it("4 -> major (CAL3)", () => expect(calOf(4, "network")).toBe("CAL3"));
    it("3 -> moderate (CAL2)", () => expect(calOf(3, "network")).toBe("CAL2"));
    it("2 -> negligible (CAL1)", () => expect(calOf(2, "network")).toBe("CAL1"));
    it("1 -> negligible (CAL1)", () => expect(calOf(1, "network")).toBe("CAL1"));
  });

  describe("out-of-range impact clamps into the table", () => {
    it("clamps impact below 1 up to 1 (negligible)", () => {
      expect(calOf(0, "network")).toBe("CAL1");
      expect(calOf(-9, "physical")).toBe("CAL1");
    });

    it("clamps impact above 5 down to 5 (severe)", () => {
      expect(calOf(6, "network")).toBe("CAL4");
      expect(calOf(99, "physical")).toBe("CAL2");
    });
  });

  describe("CAL_TABLE shape", () => {
    it("has exactly the four impact-band rows, in severity order, and no others", () => {
      expect(Object.keys(CAL_TABLE)).toEqual(["severe", "major", "moderate", "negligible"]);
    });

    it("has exactly the four attack-vector columns on every row, and no others", () => {
      for (const band of Object.keys(CAL_TABLE) as (keyof typeof CAL_TABLE)[]) {
        expect(Object.keys(CAL_TABLE[band])).toEqual(["network", "adjacent", "local", "physical"]);
      }
    });
  });
});

/**
 * residualRisk must apply the method it is handed, and must agree with attackPathRisk
 * on an untreated path.
 *
 * A review found the parameter completely dead: reverting `treatment.ts` to a hardcoded
 * "max" left all 963 tests green. The existing "equals the initial risk when no treatment
 * is recorded" sweep above does not catch it for two compounding reasons -- it passes the
 * same literal to both sides, AND the shared fixture uses FEAS(n), which sets all five
 * metrics identically so the two methods agree on every path in it. (Adding a both-methods
 * loop to that sweep therefore also passes under the mutation; I tried it, and it does.)
 *
 * The consequence of the dead parameter, on this grid under "average": initial risk 3,
 * residual risk 5 -- a residual ABOVE the initial on a path with no treatment recorded,
 * which is nonsense in the treatment model.
 */
describe("residualRisk carries its feasibility method", () => {
  // Deliberately lopsided: max = 5, mean = 9/5 = 1.8 -> 2. FEAS(n) cannot show this.
  const LOPSIDED = { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };

  it("agrees with attackPathRisk under BOTH methods on an untreated path", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({ feasibility: LOPSIDED });
    expect(path.treatment).toBeUndefined();
    for (const method of ["max", "average"] as const) {
      expect(residualRisk(asset, path, method)).toBe(attackPathRisk(asset, path, method));
    }
    // And the two methods must actually differ here, or the loop above proves nothing.
    expect(residualRisk(asset, path, "max")).not.toBe(residualRisk(asset, path, "average"));
  });

  it("applies the method to a recorded residual feasibility too", () => {
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })] });
    const path = makeAttackPath({
      feasibility: { elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 },
      treatment: { option: "reduce", rationale: "hardened", decidedBy: "eng", residualFeasibility: LOPSIDED },
    });
    expect(residualRisk(asset, path, "max")).not.toBe(residualRisk(asset, path, "average"));
  });
});
