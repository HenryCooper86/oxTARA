import { describe, expect, it } from "vitest";
import { attackPathRisk, generateReport, isRiskAcceptable, summarizeProject, threatRisk } from "./engine";
import { priorityRisks, reportClaims, reportExport, reportReadiness } from "./reporting";
import { residualRisk } from "./treatment";
import { buildRiskRegister } from "./risk-register";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";

function fixture() {
  const path = makeAttackPath({ feasibility: FEAS(5) });
  const threat = makeThreat({ title: "Gateway compromise", attackPaths: [path] });
  const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [threat] });
  const project = makeProject({ items: [makeItem({ assets: [asset] })] });
  return { project, asset, threat, path };
}

describe("assessment quality across product surfaces", () => {
  it.each(["no paths", "no damage", "broken link", "invalid impact", "invalid feasibility"])("keeps %s out of numeric risk and blocks report approval", (gap) => {
    const { project, asset, threat, path } = fixture();
    if (gap === "no paths") threat.attackPaths = [];
    if (gap === "no damage") asset.damageScenarios = [];
    if (gap === "broken link") path.damageScenarioId = "deleted";
    if (gap === "invalid impact") asset.damageScenarios[0].impact.safety = 9;
    if (gap === "invalid feasibility") path.feasibility.equipment = NaN;
    expect(threatRisk(asset, threat, "max")).toBeNull();
    if (gap !== "no paths") expect(attackPathRisk(asset, path, "max")).toBeNull();
    expect(summarizeProject(project, "max")).toMatchObject({ unassessedThreatCount: 1, riskCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
    expect(priorityRisks(project, "max")[0]).toMatchObject({ risk: null, treatmentState: "assessment" });
    expect(buildRiskRegister(project, "max")[0].risk).toBeNull();
    const check = reportReadiness(project, "max").checks.find((entry) => entry.id === "assessment-quality");
    expect(check).toMatchObject({ state: "blocking", sourceRefs: [{ kind: "threat", id: threat.id }] });
    const report = generateReport(project, "max");
    expect(report).toContain("Needs assessment");
    expect(report).not.toContain("All risks are within acceptable range");
    expect(report).not.toContain("undefined");
    expect(reportClaims(project, "max").find((claim) => claim.id === "C-002")?.statement).toContain("1 threat scenario needs assessment");
  });

  it("does not hide an unassessed path behind its assessed sibling", () => {
    const { project, asset, threat } = fixture();
    threat.attackPaths.push(makeAttackPath({ damageScenarioId: "deleted" }));
    expect(threatRisk(asset, threat, "max")).toBeNull();
    expect(buildRiskRegister(project, "max").map((row) => row.risk)).toEqual([null, 5]);
  });

  it("retains valid legacy ratings and raw records while exporting the calculation version", () => {
    const { project, asset, path } = fixture();
    const before = JSON.stringify(project);
    expect(attackPathRisk(asset, path, "max")).toBe(5);
    const exported = reportExport(project, "max");
    expect(exported.meta).toMatchObject({ assessmentModelVersion: 2 });
    expect(JSON.stringify(project)).toBe(before);
    expect(exported.project).toBe(project);
  });

  it("exports residual risk only with a complete decision and explicit valid residual evidence", () => {
    const { project, path } = fixture();
    path.treatment = { option: "reduce", rationale: "Isolate the gateway" };
    expect(reportExport(project, "max").treatmentDecisions[0]).not.toHaveProperty("residualRisk");
    path.treatment.residualFeasibility = FEAS(1);
    expect(reportExport(project, "max").treatmentDecisions[0].residualRisk).toBe(2);
    path.treatment.rationale = " ";
    expect(reportExport(project, "max").treatmentDecisions[0]).not.toHaveProperty("residualRisk");
    path.treatment.rationale = "Reviewed";
    path.treatment.residualFeasibility.equipment = 99;
    expect(reportExport(project, "max").treatmentDecisions[0]).not.toHaveProperty("residualRisk");
    path.treatment.residualFeasibility.equipment = NaN;
    expect(residualRisk(project.items[0].assets[0], path, "max")).toBeNull();
  });

  it("keeps unknown risk outside the acceptable population", () => {
    expect(isRiskAcceptable(null)).toBe(false);
  });
});
