import { describe, expect, it } from "vitest";
import { newProject, newItem, newAsset, newDamage, newThreat, newAttackPath, projectMeta, generateReport } from "./engine";
import { FEAS } from "./__fixtures__/project";
import { newControl } from "./controls";
import { nextGuidedTask } from "./guided-next-task";
import { buildRiskRegister } from "./risk-register";
import { reportReadiness, reportPublicationState } from "./reporting";
import { parseProjectFile, projectPackage } from "./project-file";

describe("Engineering journey from an empty analysis", () => {
  it("guides scope through treatment and review without treating a saved decision as accepted residual risk", () => {
    const project = newProject({ name: "Workflow test", description: "Fictional gateway diagnostic boundary", feasibilityMethod: "max" });
    expect(nextGuidedTask(project, "max").kind).toBe("boundary");
    const item = newItem({ name: "Gateway", description: "Telematics ingress to a safety domain" });
    project.items.push(item);
    expect(nextGuidedTask(project, "max")).toMatchObject({ kind: "record", target: { id: item.id } });
    const asset = newAsset({ name: "Routing policy" });
    item.assets.push(asset);
    expect(nextGuidedTask(project, "max").detail).toContain("harm");
    const damage = { ...newDamage({ title: "Unavailable braking", impact: { safety: 4, financial: 1, operational: 3, privacy: 0 } }), impactRationale: "Fictional consequence for this test." };
    asset.damageScenarios.push(damage);
    expect(nextGuidedTask(project, "max").detail).toContain("threat scenario");
    const threat = newThreat({ title: "Unauthorized diagnostics" });
    asset.threatScenarios.push(threat);
    expect(nextGuidedTask(project, "max").detail).toContain("attack path");
    const path = { ...newAttackPath({ title: "Route a forged request", feasibility: FEAS(3) }), damageScenarioId: damage.id, feasibilityRationale: "Assumed medium feasibility for all five factors." };
    threat.attackPaths.push(path);
    expect(nextGuidedTask(project, "max").detail).toContain("Add a control");
    const control = newControl({ title: "Diagnostic allowlist" });
    project.controls.push(control);
    threat.controlLinks.push({ controlId: control.id, attackPathIds: [path.id] });
    expect(nextGuidedTask(project, "max")).toMatchObject({ kind: "treatment", target: { id: path.id, assetId: asset.id } });
    expect(projectMeta(project, "max").pendingDecisionCount).toBe(1);
    path.treatment = { option: "reduce", rationale: "Introduce the diagnostic allowlist; residual testing is still outstanding." };
    expect(nextGuidedTask(project, "max").kind).toBe("reports");
    expect(projectMeta(project, "max")).toMatchObject({ pendingDecisionCount: 0, aboveThresholdPathCount: 1 });
    expect(buildRiskRegister(project, "max")[0]).toMatchObject({ status: "recorded", residual: null, acceptable: false });
    expect(reportReadiness(project, "max").checks.find((check) => check.id === "review-assignment")?.state).toBe("blocking");
    expect(reportPublicationState(project, "max").status).toBe("draft");
    const exported = generateReport(project, "max");
    expect(exported).toContain("**Status:** draft");
    expect(exported).toContain(path.treatment.rationale);
    const parsed = parseProjectFile(projectPackage(project, "max"));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.project.trainingExample).toBeUndefined();
      expect(buildRiskRegister(parsed.project, "average")[0]).toMatchObject({ status: "recorded", residual: null });
    }
  });
});
