import { describe, expect, it } from "vitest";
import {
  classificationComplete, eventDefinitionComplete, functionalSafetyState,
  legacyHaraCandidates, newHazardousEvent, safetyFingerprint, safetyReadiness, safetySummary,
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
});

describe("safetySummary", () => {
  it("reports zero pending classifications for a project with no events", () => {
    expect(safetySummary(makeProject()).pendingCount).toBe(0);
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
  // Real behavior differs from the brief's assumption: this derives a migration
  // candidate for every not-yet-linked damage scenario, not only HARA-rated ones —
  // a damage scenario with no prior HARA rating still becomes a QM-defaulted
  // candidate for engineer review. See src/lib/safety.ts:154-190.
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
    expect(candidates.map((candidate) => candidate.classification.calculatedAsil)).toEqual(["D", "QM"]);
  });
});
