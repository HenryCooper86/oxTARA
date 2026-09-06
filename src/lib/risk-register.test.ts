import { describe, expect, it } from "vitest";
import { newAsset, newAttackPath, newDamage, newItem, newProject, newThreat } from "./engine";
import { buildRiskRegister, filterRiskRegister, riskRegisterCsv } from "./risk-register";
import { assuranceTabForPendingSelection } from "./store";
import type { Asset } from "./types";

const high = { elapsedTime: 5, specialistExpertise: 5, knowledge: 5, windowOfOpportunity: 5, equipment: 5 };
const projectOf = (asset: Asset) => newProject({ items: [newItem({ name: "Vehicle", assets: [asset] })] });
const assetOf = () => newAsset({ name: "Gateway", damageScenarios: [newDamage({ impact: { safety: 4, financial: 0, operational: 0, privacy: 0 } })], threatScenarios: [newThreat({ title: "Remote compromise", attackPaths: [newAttackPath({ feasibility: high })] })] });

describe("project risk register", () => {
  it("keeps threats without paths visible as unassessed, never risk none", () => {
    const rows = buildRiskRegister(projectOf(newAsset({ threatScenarios: [newThreat()] })), "max");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ risk: null, status: "assessment", assessmentGap: "No attack path", target: { kind: "threat" } });
  });

  it("does not calculate a reassuring risk when impact evidence is absent or its link is broken", () => {
    const asset = assetOf();
    asset.damageScenarios = [];
    expect(buildRiskRegister(projectOf(asset), "max")[0].risk).toBeNull();
    asset.damageScenarios = [newDamage()];
    asset.threatScenarios[0].attackPaths[0].damageScenarioId = "deleted-damage";
    expect(buildRiskRegister(projectOf(asset), "max")[0]).toMatchObject({ risk: null, assessmentGap: "Linked damage scenario is missing" });
  });

  it("uses the linked damage scenario and the selected feasibility method", () => {
    const asset = assetOf();
    const damage = newDamage({ impact: { safety: 0, financial: 0, operational: 0, privacy: 0 } });
    asset.damageScenarios.push(damage);
    const path = asset.threatScenarios[0].attackPaths[0];
    path.damageScenarioId = damage.id;
    path.feasibility = { ...high, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    expect(buildRiskRegister(projectOf(asset), "max")[0].risk).toBe(2);
    expect(buildRiskRegister(projectOf(asset), "average")[0].risk).toBe(1);
  });

  it("requires a rationale for treatment completion and never invents residual ratings", () => {
    const asset = assetOf();
    const path = asset.threatScenarios[0].attackPaths[0];
    path.treatment = { option: "reduce", rationale: "  " };
    expect(buildRiskRegister(projectOf(asset), "max")[0]).toMatchObject({ status: "treatment", risk: 5, residual: null });
    path.treatment.rationale = "Isolate the gateway";
    expect(buildRiskRegister(projectOf(asset), "max")[0]).toMatchObject({ status: "recorded", residual: null });
    path.treatment.residualFeasibility = { elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    expect(buildRiskRegister(projectOf(asset), "max")[0].residual).toBe(2);
  });

  it("returns every path with the complete editor navigation target, without mutating the project", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths.push(newAttackPath({ title: "Second path", feasibility: high }));
    const project = projectOf(asset);
    const before = JSON.stringify(project);
    const rows = buildRiskRegister(project, "max");
    expect(rows).toHaveLength(2);
    expect(rows[1].target).toMatchObject({ kind: "attackPath", itemId: project.items[0].id, assetId: asset.id, threatId: asset.threatScenarios[0].id, id: asset.threatScenarios[0].attackPaths[1].id, view: "tara" });
    expect(JSON.stringify(project)).toBe(before);
  });

  it("prioritizes assessment gaps and supports combined status/search filters", () => {
    const asset = assetOf();
    asset.threatScenarios.push(newThreat({ title: "Unknown entry point" }));
    const rows = buildRiskRegister(projectOf(asset), "max");
    expect(rows[0].status).toBe("assessment");
    expect(filterRiskRegister(rows, "  GATEWAY  ", "treatment")).toHaveLength(1);
    expect(filterRiskRegister(rows, "unknown", "treatment")).toHaveLength(0);
    expect(filterRiskRegister(rows, "", "assessment")).toHaveLength(1);
  });

  it("combines initial-risk filtering with review status without treating unknown risk as none", () => {
    const asset = assetOf();
    asset.threatScenarios.push(newThreat());
    const rows = buildRiskRegister(projectOf(asset), "max");
    expect(filterRiskRegister(rows, "", "all", "5")).toHaveLength(1);
    expect(filterRiskRegister(rows, "", "all", "1")).toHaveLength(0);
    expect(filterRiskRegister(rows, "", "all", "unassessed")).toHaveLength(1);
    expect(filterRiskRegister(rows, "", "recorded", "5")).toHaveLength(0);
  });

  it("rejects invalid ratings as incomplete evidence", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths[0].feasibility.equipment = Number.NaN;
    expect(buildRiskRegister(projectOf(asset), "max")[0].risk).toBeNull();
  });

  it("routes a treatment action to Assurance without rerouting ordinary editor links", () => {
    const row = buildRiskRegister(projectOf(assetOf()), "max")[0];
    expect(assuranceTabForPendingSelection({ ...row.target, view: "assurance" })).toBe("treatment");
    expect(assuranceTabForPendingSelection(row.target)).toBeNull();
  });

  it("labels invalid residual inputs for review instead of claiming they were never rated", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths[0].treatment = { option: "reduce", rationale: "Gateway isolation", residualFeasibility: { ...high, equipment: 9 } };
    const row = buildRiskRegister(projectOf(asset), "max")[0];
    expect(row.residual).toBeNull();
    expect(row.residualNote).toBe("Ratings need review");
    expect(riskRegisterCsv([row])).toContain("Ratings need review");
  });

  it("exports quoted, formula-neutralized cells, stable IDs, and explicit unknown values", () => {
    const asset = assetOf();
    asset.name = '=HYPERLINK("bad")';
    asset.threatScenarios[0].title = 'One, "two"\nthree';
    const project = projectOf(asset);
    const rows = buildRiskRegister(project, "max");
    const csv = riskRegisterCsv(rows);
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"');
    expect(csv).toContain('"One, ""two""\nthree"');
    expect(csv).toContain(asset.threatScenarios[0].attackPaths[0].id);
    expect(csv).toContain('"Not rated"');
    expect(riskRegisterCsv([])).toContain('"Initial risk"');
  });
});
