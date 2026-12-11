import { describe, expect, it } from "vitest";
import { ADVANCED_WORKSPACE_LINKS, coreStepsRecorded, damageHasSafetyImpact, uncoveredThreatIdSet } from "./advanced-links";
import { newGoal } from "./assurance";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import type { ProjectReadiness, ReadinessStep } from "./types";

const STEP_IDS: readonly ReadinessStep["id"][] = ["scope", "assets", "damage", "threats", "paths", "treatment", "treatmentDecision"];
const readiness = (complete: (id: ReadinessStep["id"]) => boolean): ProjectReadiness => ({
  score: 0, nextAction: "", openTreatmentCount: 0,
  steps: STEP_IDS.map((id) => ({ id, label: id, detail: id, progress: complete(id) ? 1 : 0, complete: complete(id) })),
});

describe("damageHasSafetyImpact", () => {
  it("is true only when the safety rating is above 0", () => {
    expect(damageHasSafetyImpact(makeDamage({ impact: IMPACT(2) }))).toBe(true);
    expect(damageHasSafetyImpact(makeDamage({ impact: IMPACT(0) }))).toBe(false);
    expect(damageHasSafetyImpact(makeDamage({ impact: { ...IMPACT(0), safety: null } }))).toBe(false);
  });
});

describe("uncoveredThreatIdSet", () => {
  const asset = () => makeAsset({
    damageScenarios: [makeDamage({ impact: IMPACT(4) })],
    threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
  });
  it("lists a threat above the threshold with no goal, and drops it once a goal covers it", () => {
    const a = asset();
    const id = a.threatScenarios[0].id;
    const project = makeProject({ items: [makeItem({ assets: [a] })] });
    expect([...uncoveredThreatIdSet(project, "max")]).toEqual([id]);
    const covered = { ...project, assurance: { goals: [newGoal({ statement: "g", threatScenarioIds: [id] })], claims: [] } };
    expect(uncoveredThreatIdSet(covered, "max").size).toBe(0);
  });
  it("is empty without a project", () => expect(uncoveredThreatIdSet(null, "max").size).toBe(0));
});

describe("coreStepsRecorded", () => {
  it("requires every core step", () => {
    expect(coreStepsRecorded(readiness(() => true))).toBe(true);
    expect(coreStepsRecorded(readiness((id) => id !== "treatmentDecision"))).toBe(false);
    expect(coreStepsRecorded(null)).toBe(false);
  });
});

describe("ADVANCED_WORKSPACE_LINKS", () => {
  it("covers the five advanced workspaces", () => {
    expect(ADVANCED_WORKSPACE_LINKS.map((l) => l.view)).toEqual(["architecture", "safety", "assurance", "governance", "continuousAssurance"]);
  });
});
