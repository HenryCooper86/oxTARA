import { describe, expect, it } from "vitest";
import {
  reviewerIsOwner, safetyGoalDisplayLabel, suggestedGoalTitle,
  classificationComplete, eventDefinitionComplete, functionalSafetyState,
  safetyDamageTrace, legacyHaraCandidates, newHazardousEvent, safetyFingerprint, safetyGoalAlignment, safetyReadiness, safetySummary,
} from "./safety";
import { makeAsset, makeDamage, makeItem, makeProject } from "./__fixtures__/project";
import type { HaraClassification } from "./types";

const COMPLETE_CLASSIFICATION: HaraClassification = {
  severity: 3, exposure: 4, controllability: 3,
  severityRationale: "Life-threatening injury at road speed.",
  exposureRationale: "Occurs during routine vehicle use.",
  controllabilityRationale: "Driver has insufficient time to recover.",
  calculatedAsil: "D",
  source: "engineer",
  decision: { status: "pending" },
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

  it.each(["severity", "exposure", "controllability"] as const)("accepts an explicitly selected zero %s as QM", (key) => {
    expect(classificationComplete({ ...COMPLETE_CLASSIFICATION, [key]: 0, calculatedAsil: "QM" })).toBe(true);
  });

  it.each([
    ["severity", null], ["severity", -1], ["severity", 4], ["severity", 1.5],
    ["exposure", null], ["exposure", 5], ["exposure", Number.NaN],
    ["controllability", null], ["controllability", 4], ["controllability", Number.POSITIVE_INFINITY],
  ] as const)("keeps invalid or unselected %s=%s unresolved despite rationales", (key, value) => {
    expect(classificationComplete({ ...COMPLETE_CLASSIFICATION, [key]: value })).toBe(false);
  });

  it("refuses a stored calculation that disagrees with S/E/C even with an override", () => {
    expect(classificationComplete({
      ...COMPLETE_CLASSIFICATION, calculatedAsil: "A", assignedAsil: "D", overrideReason: "Do not trust stale calculation",
    })).toBe(false);
  });

  it("does not interpret an unselected new event as a zero-rated QM decision", () => {
    const event = newHazardousEvent({ itemId: "item" });
    Object.assign(event.classification, {
      severityRationale: "No injury", exposureRationale: "Routine", controllabilityRationale: "Controllable",
    });
    expect(classificationComplete(event.classification)).toBe(false);
    Object.assign(event.classification, { severity: 0, exposure: 0, controllability: 0 });
    expect(classificationComplete(event.classification)).toBe(true);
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
      malfunctioningBehavior: "Loss or unintended behaviour of the central gateway",
      operationalSituation: "Vehicle operating within the defined item context",
      hazard: "Compromised content distracts the driver",
      harm: "Severe or fatal injury",
      affectedPersons: "Vehicle occupants and other road users",
    };
    expect(eventDefinitionComplete(event)).toBe(true);
  });
});

describe("safetyReadiness", () => {
  it("blocks a project with no hazardous events", () => {
    const readiness = safetyReadiness(makeProject());
    const coverageCheck = readiness.checks.find((check) => check.id === "hazardous-events");
    expect(coverageCheck?.state).toBe("blocking");
    expect(readiness.started).toBe(false);
    expect(readiness.score).toBe(0);
  });

  it("reports every check with a stable id and a state", () => {
    for (const check of safetyReadiness(makeProject()).checks) {
      expect(check.id).toBeTruthy();
      expect(["passed", "warning", "blocking"]).toContain(check.state);
    }
  });

  it("keeps goal coverage and alignment pending until event ratings can be compared", () => {
    const project = makeProject();
    const item = project.items[0];
    const goal = { id: "display-goal", title: "Display operation", description: "", asil: "A" as const, safeState: "Recorded", verificationCriteria: "Recorded" };
    item.safetyGoals = [goal];
    const event = newHazardousEvent({ itemId: item.id });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    const check = (id: string) => safetyReadiness(project).checks.find((entry) => entry.id === id);
    expect(check("safety-goal-trace")).toMatchObject({ state: "warning", eventIds: [event.id] });
    event.safetyGoalId = goal.id;
    expect(safetyGoalAlignment(goal, event)).toBe("pending");
    expect(check("goal-integrity")).toMatchObject({ state: "warning", eventIds: [event.id] });
    Object.assign(event.classification, { severity: 0, exposure: 0, controllability: 0 });
    expect(safetyGoalAlignment(goal, event)).toBe("aligned");
    expect(check("goal-integrity")?.state).toBe("passed");
    event.safetyGoalId = undefined;
    expect(check("safety-goal-trace")?.state).toBe("passed");
    event.classification = { ...COMPLETE_CLASSIFICATION };
    expect(check("safety-goal-trace")?.state).toBe("blocking");
    event.safetyGoalId = goal.id;
    expect(safetyGoalAlignment(goal, event)).toBe("conflict");
    expect(check("goal-integrity")?.state).toBe("blocking");
  });

  it.each(["itemId", "assetId", "safetyGoalId"] as const)("blocks an unresolved event %s", (key) => {
    const project = makeProject();
    const event = newHazardousEvent({ itemId: project.items[0].id, [key]: "deleted-record" });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    const check = safetyReadiness(project).checks.find((candidate) => candidate.id === "event-references");
    expect(check?.state).toBe("blocking");
    expect(check?.eventIds).toEqual([event.id]);
  });

  it("distinguishes absent cyber links from deleted or out-of-item damage evidence", () => {
    const damage = makeDamage({ id: "damage" });
    const otherItem = makeItem({ id: "other-item", assets: [makeAsset({ damageScenarios: [damage] })] });
    const project = makeProject();
    project.items.push(otherItem);
    const event = newHazardousEvent({ itemId: project.items[0].id });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    const cyberCheck = () => safetyReadiness(project).checks.find((candidate) => candidate.id === "cyber-interface");
    expect(cyberCheck()?.state).toBe("warning");
    event.linkedDamageScenarioIds = ["deleted-damage"];
    expect(cyberCheck()?.state).toBe("blocking");
    event.linkedDamageScenarioIds = [damage.id];
    expect(cyberCheck()?.state).toBe("blocking");
    event.itemId = otherItem.id;
    expect(cyberCheck()?.state).toBe("passed");
    event.assetId = project.items[0].assets[0].id;
    expect(cyberCheck()?.state).toBe("blocking");
  });
});

describe("safetySummary", () => {
  it("counts distinct in-scope damage records while retaining each event's unresolved references", () => {
    const a = makeAsset({ damageScenarios: [makeDamage({ id: "main", title: "Display timing" })] });
    const b = makeAsset({ damageScenarios: [makeDamage({ id: "other", title: "Display timing" })] });
    const item = makeItem({ assets: [a, b] });
    const project = makeProject({ items: [item] });
    const event = newHazardousEvent({ itemId: item.id, assetId: a.id, linkedDamageScenarioIds: ["main", "main", "other", "retired"] });
    const second = newHazardousEvent({ itemId: item.id, linkedDamageScenarioIds: ["main"] });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event, second] };

    const trace = safetyDamageTrace(project);
    expect(trace.byEvent.get(event.id)).toEqual([
      { id: "main", status: "linked", label: "main · Display timing" },
      { id: "other", status: "outside", label: "Outside event scope · other · Display timing" },
      { id: "retired", status: "missing", label: "Missing damage scenario · retired" },
    ]);
    expect(trace.invalidLinkCount).toBe(2);
    expect(safetySummary(project).linkedCyberDamageCount).toBe(1);
    expect(legacyHaraCandidates(project).map(candidate => candidate.linkedDamageScenarioIds)).toEqual([["other"]]);
    second.linkedDamageScenarioIds.push("other");
    expect(safetySummary(project).linkedCyberDamageCount).toBe(2);
    expect(safetyDamageTrace(project).invalidLinkCount).toBe(2);
    expect(legacyHaraCandidates(project)).toEqual([]);
  });

  it("reports zero pending classifications for a project with no events", () => {
    expect(safetySummary(makeProject()).pendingCount).toBe(0);
  });

  it("does not count an unselected event as a QM assessment", () => {
    const project = makeProject();
    const event = newHazardousEvent({ itemId: project.items[0].id });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    expect(safetySummary(project).asilCounts.QM).toBe(0);
    Object.assign(event.classification, { severity: 0, exposure: 0, controllability: 0 });
    expect(safetySummary(project).asilCounts.QM).toBe(1);
  });
});

describe("safetyFingerprint", () => {
  it.each(["name", "description", "components"] as const)("invalidates a safety baseline when item %s changes", (field) => {
    const project = makeProject();
    const before = safetyFingerprint(project);
    if (field === "components") project.items[0].components = ["New braking controller"];
    else project.items[0][field] = "Changed operating context";
    expect(safetyFingerprint(project)).not.toBe(before);
  });

  it.each(["description", "vehicleType"] as const)("invalidates a safety baseline when project %s changes", (field) => {
    const project = makeProject();
    const before = safetyFingerprint(project);
    project[field] = "Changed vehicle operating context";
    expect(safetyFingerprint(project)).not.toBe(before);
  });

  it("tracks the linked asset and damage evidence while ignoring unrelated cyber ratings", () => {
    const linked = makeDamage({ id: "linked-damage", title: "Loss of braking" });
    const unrelated = makeDamage({ id: "unrelated-damage" });
    const asset = makeAsset({ damageScenarios: [linked, unrelated] });
    const item = makeItem({ assets: [asset] });
    const project = makeProject({ items: [item] });
    project.functionalSafety = {
      ...functionalSafetyState(project),
      hazardousEvents: [newHazardousEvent({ itemId: item.id, assetId: asset.id, linkedDamageScenarioIds: [linked.id] })],
    };
    const before = safetyFingerprint(project);
    unrelated.impact.safety = 4;
    expect(safetyFingerprint(project)).toBe(before);
    linked.title = "Unintended braking at motorway speed";
    const afterDamage = safetyFingerprint(project);
    expect(afterDamage).not.toBe(before);
    asset.description = "New actuator boundary";
    expect(safetyFingerprint(project)).not.toBe(afterDamage);
  });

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
  it("returns nothing when the project has no damage scenarios to migrate", () => {
    expect(legacyHaraCandidates(makeProject())).toEqual([]);
  });

  it("derives one candidate per not-yet-migrated damage scenario, whether or not it carries a HARA rating", () => {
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
    const candidates = legacyHaraCandidates(project);
    expect(candidates).toHaveLength(2);
    expect(candidates[0].classification.calculatedAsil).toBe("D");
    expect(candidates[1].classification.severity).toBeNull();
    expect(candidates[1].classification.exposure).toBeNull();
    expect(candidates[1].classification.controllability).toBeNull();
    expect(classificationComplete(candidates[1].classification)).toBe(false);
  });
});

describe("reviewer independence gate", () => {
  const reviewerCheck = (owner: string | undefined, reviewer: string | undefined, status?: "approved") => {
    const project = makeProject();
    const base = functionalSafetyState(project);
    project.functionalSafety = { ...base, owner, reviewer, status: status ?? base.status };
    return safetyReadiness(project).checks.find((check) => check.id === "reviewer")!;
  };

  it("blocks approval when the reviewer is the owner, ignoring case and whitespace", () => {
    const check = reviewerCheck("Alice", "  alice ");
    expect(check.state).toBe("blocking");
    expect(check.detail).toMatch(/also the analysis owner/);
    expect(reviewerIsOwner({ owner: "Alice", reviewer: "ALICE" })).toBe(true);
  });

  it("passes for a distinct reviewer and still blocks an empty one", () => {
    expect(reviewerCheck("Alice", "Bob").state).toBe("passed");
    expect(reviewerCheck(undefined, "Bob").state).toBe("passed");
    expect(reviewerCheck("Alice", "  ").state).toBe("blocking");
  });

  // A baseline approved by an earlier version with owner == reviewer has locked
  // owner/reviewer fields; blocking it would force a new revision to recover.
  it("only warns for a baseline already approved with the owner as reviewer", () => {
    const check = reviewerCheck("Alice", "alice", "approved");
    expect(check.state).toBe("warning");
    expect(check.detail).toMatch(/next revision needs a different reviewer/);
  });

  it("keeps the optional approval timestamp backward compatible", () => {
    expect(functionalSafetyState(makeProject()).approvedAt).toBeUndefined();
    const project = makeProject();
    project.functionalSafety = { ...functionalSafetyState(project), approvedAt: "2026-01-02T03:04:05.000Z" };
    expect(functionalSafetyState(project).approvedAt).toBe("2026-01-02T03:04:05.000Z");
  });
});

describe("goal titles and integrity notes", () => {
  it("reads naturally for typical hazard phrasing", () => {
    expect(suggestedGoalTitle({ hazard: "Vehicle cannot decelerate as requested.", title: "x" })).toBe("Avoid: Vehicle cannot decelerate as requested");
    expect(suggestedGoalTitle({ hazard: "", title: "Unintended braking" })).toBe("Avoid: Unintended braking");
    expect(suggestedGoalTitle({ hazard: " ", title: "" })).toBe("");
    expect(suggestedGoalTitle({ hazard: "  ", title: "Unintended braking" })).toBe("Avoid: Unintended braking");
  });

  it("does not show internal ids in goal labels", () => {
    const label = safetyGoalDisplayLabel({ id: "sg_abc123", title: "Avoid braking loss", description: "", asil: "C", safeState: "", verificationCriteria: "" });
    expect(label).toBe("Avoid braking loss · ASIL C");
  });

  it("mentions missing FTTI informationally", () => {
    const project = makeProject();
    const item = project.items[0];
    item.safetyGoals = [{ id: "g", title: "G", description: "", asil: "B", safeState: "Stop", verificationCriteria: "Test" }];
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [newHazardousEvent({ itemId: item.id })] };
    const check = safetyReadiness(project).checks.find((entry) => entry.id === "goal-integrity")!;
    expect(check.detail).toMatch(/FTTI not specified for 1 goal \(informational\)/);
  });
});
