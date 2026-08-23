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
