import { describe, expect, it } from "vitest";
import { nextGuidedTask } from "./guided-next-task";
import { FEAS, IMPACT, STRICT_RISK_MODEL, makeAsset, makeAttackPath, makeControl, makeDamage, makeItem, makeProject, makeThreat, sealTestEvidence } from "./__fixtures__/project";
import type { Project } from "./types";
import { ensureProjectContinuousAssurance } from "./continuous-assurance";

function assessedProject(): Project {
  return makeProject({ items: [makeItem({ id: "boundary", description: "Vehicle gateway", assets: [makeAsset({
    id: "asset", damageScenarios: [makeDamage({ id: "damage", impact: IMPACT(4) })],
    threatScenarios: [makeThreat({ id: "threat", attackPaths: [makeAttackPath({ id: "path", feasibility: FEAS(1) })] })],
  })] })] });
}

describe("nextGuidedTask", () => {
  it("walks from an empty project to report review without changing engineering records", () => {
    const project = makeProject({ items: [] });
    expect(nextGuidedTask(project, "max")).toMatchObject({ kind: "boundary", label: "Define system boundary" });
    project.items.push(makeItem({ id: "first", description: "" }));
    expect(nextGuidedTask(project, "max")).toMatchObject({ kind: "record", action: "edit-boundary", label: "Describe this boundary", target: { kind: "item", id: "first" } });
    project.items[0].description = "Vehicle boundary";
    expect(nextGuidedTask(project, "max")).toMatchObject({ action: "add-asset", label: "Add your first asset", target: { kind: "item", id: "first" } });
    project.items[0].assets.push(makeAsset({ id: "asset" }));
    expect(nextGuidedTask(project, "max")).toMatchObject({ label: expect.any(String), target: { kind: "asset", id: "asset" } });
    project.items[0].assets[0].damageScenarios.push(makeDamage({ impact: IMPACT(0) }));
    expect(nextGuidedTask(project, "max")).toMatchObject({ label: expect.any(String), target: { kind: "asset", id: "asset" } });
    project.items[0].assets[0].threatScenarios.push(makeThreat({ id: "threat" }));
    expect(nextGuidedTask(project, "max")).toMatchObject({ target: { kind: "threat", id: "threat", threatId: "threat" } });
    project.items[0].assets[0].threatScenarios[0].attackPaths.push(makeAttackPath({ feasibility: FEAS(1) }));
    const before = structuredClone(project);
    expect(nextGuidedTask(project, "max").kind).toBe("reports");
    expect(project).toEqual(before);
  });

  it("finds the unfinished boundary after a populated first boundary", () => {
    const project = assessedProject();
    project.items.push(makeItem({ id: "second", name: "Second boundary", description: "" }));
    expect(nextGuidedTask(project, "max")).toMatchObject({ target: { kind: "item", itemId: "second" }, detail: expect.stringContaining("Second boundary") });
    project.items[1].description = "Complete scope";
    expect(nextGuidedTask(project, "max")).toMatchObject({ target: { kind: "item", itemId: "second" } });
  });

  it("opens the exact invalid damage record instead of an unrelated asset", () => {
    const project = assessedProject();
    project.items[0].assets.push(makeAsset({ id: "second-asset", damageScenarios: [makeDamage({ id: "bad-impact", impact: IMPACT(9) })] }));
    expect(nextGuidedTask(project, "max")).toMatchObject({ action: "edit-damage", label: "Review impact ratings", target: { kind: "damage", id: "bad-impact", assetId: "second-asset" } });
  });

  it.each(["invalid feasibility", "missing damage link"])("opens an incomplete sibling path with %s", (gap) => {
    const project = assessedProject();
    project.items[0].assets[0].threatScenarios[0].attackPaths.push(makeAttackPath({ id: "bad-path", ...(gap === "invalid feasibility" ? { feasibility: FEAS(0) } : { damageScenarioId: "missing" }) }));
    expect(nextGuidedTask(project, "max")).toMatchObject({ target: { kind: "attackPath", id: "bad-path", threatId: "threat", view: "tara" } });
  });

  it("uses the project risk threshold before recommending controls", () => {
    const project = assessedProject();
    expect(nextGuidedTask(project, "max").kind).toBe("reports");
    project.riskModel = STRICT_RISK_MODEL;
    expect(nextGuidedTask(project, "max")).toMatchObject({ target: { kind: "threat", id: "threat", view: "tara" } });
  });

  it("routes a missing decision to its exact path in the treatment editor", () => {
    const project = assessedProject();
    project.riskModel = STRICT_RISK_MODEL;
    project.controls = [makeControl({ id: "control", status: "proposed" })];
    project.items[0].assets[0].threatScenarios[0].controlLinks = [{ controlId: "control" }];
    expect(nextGuidedTask(project, "max")).toMatchObject({ kind: "treatment", target: { kind: "attackPath", id: "path", view: "tara" } });
    project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "retain", rationale: "Accepted by the owner" };
    expect(nextGuidedTask(project, "max").kind).toBe("reports");
  });

  it("creates a control before reviewing evidence when a verified-policy threat has none", () => {
    const project = assessedProject();
    project.riskModel = STRICT_RISK_MODEL;
    project.readinessPolicy = { treatment: "verified" };
    expect(nextGuidedTask(project, "max")).toMatchObject({ action: "add-control", label: "Add a control" });
  });

  it("keeps a verified-policy control with failing evidence in the work queue", () => {
    const project = assessedProject();
    project.riskModel = STRICT_RISK_MODEL;
    project.readinessPolicy = { treatment: "verified" };
    project.controls = [makeControl({ id: "control", status: "verified" })];
    project.items[0].assets[0].threatScenarios[0].controlLinks = [{ controlId: "control" }];
    project.continuousAssurance = ensureProjectContinuousAssurance(project).continuousAssurance!;
    const evidence = sealTestEvidence({ id: "evidence", controlIds: ["control"], title: "Control test", type: "integration", outcome: "failed", executedAt: "2026-10-13T00:00:00Z", recordedAt: "2026-10-13T00:00:00Z", recordedBy: "Engineer", componentIds: [], vulnerabilityIds: [], threatIds: [] });
    project.continuousAssurance.testEvidence = [evidence];
    expect(nextGuidedTask(project, "max")).toMatchObject({ target: { kind: "threat", id: "threat", view: "tara" } });
    project.continuousAssurance.testEvidence = [sealTestEvidence({ ...evidence, outcome: "passed" })];
    expect(nextGuidedTask(project, "max")).toMatchObject({ kind: "treatment", target: { kind: "attackPath", id: "path", view: "tara" } });
  });
});
