import { describe, expect, it } from "vitest";
import { residualRisk, treatmentComplete, treatmentSummary } from "./treatment";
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
