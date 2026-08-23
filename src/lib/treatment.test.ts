import { describe, expect, it } from "vitest";
import { CAL_TABLE, calOf, residualRisk, treatmentComplete, treatmentSummary } from "./treatment";
import {
  FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat,
} from "./__fixtures__/project";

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

  it("uses the max feasibility metric for the residual rating, not the average", () => {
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

describe("treatmentSummary", () => {
  it("reports zero required and zero decided for a project with no attack paths", () => {
    const project = makeProject({
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [] })] })],
    });
    const summary = treatmentSummary(project);
    expect(summary.required).toBe(0);
    expect(summary.decided).toBe(0);
  });

  it("does not require a decision when the project's only path is low risk", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(0) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const summary = treatmentSummary(project);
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
    const summary = treatmentSummary(project);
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
    const summary = treatmentSummary(project);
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
    const summary = treatmentSummary(project);
    expect(summary.required).toBe(1);
    expect(summary.decided).toBe(0);
  });
});

// Literal, independently-transcribed duplicate of CAL_TABLE in treatment.ts. This is
// deliberate duplication, not DRY-able: it exists so an unreviewed change to the source table
// cannot pass silently. See the CAL_TABLE comment in treatment.ts for the full rationale — the
// cell values are transcribed in the style of ISO/SAE 21434 Annex D and are NOT yet verified
// against the standard text. Do not "fix" this by importing CAL_TABLE and comparing it to
// itself — that would make every test below vacuous.
const EXPECTED_CAL: Record<string, Record<string, string>> = {
  severe: { network: "CAL4", adjacent: "CAL3", local: "CAL3", physical: "CAL2" },
  major: { network: "CAL3", adjacent: "CAL3", local: "CAL2", physical: "CAL1" },
  moderate: { network: "CAL2", adjacent: "CAL2", local: "CAL1", physical: "CAL1" },
  negligible: { network: "CAL1", adjacent: "CAL1", local: "CAL1", physical: "CAL1" },
};

// A representative impact value (1..5) that lands in each band, for exercising calOf's table
// lookup independently of the "band mapping" tests below.
const BAND_IMPACT: Record<string, number> = { severe: 5, major: 4, moderate: 3, negligible: 1 };

const BANDS = ["severe", "major", "moderate", "negligible"] as const;
const VECTORS = ["network", "adjacent", "local", "physical"] as const;

describe("calOf — the ISO/SAE 21434 Annex D style CAL table", () => {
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
