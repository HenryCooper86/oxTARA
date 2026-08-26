import { describe, expect, it } from "vitest";
import type { ProjectReadiness, ReadinessStep } from "./types";
import * as guidedExperience from "./guided-experience";

const STEP_IDS: readonly ReadinessStep["id"][] = [
  "scope",
  "assets",
  "damage",
  "threats",
  "paths",
  "treatment",
  "treatmentDecision",
];

function readiness(overrides: Partial<Record<ReadinessStep["id"], Pick<ReadinessStep, "progress" | "complete">>> = {}): ProjectReadiness {
  return {
    score: 42,
    nextAction: "Add assets",
    openTreatmentCount: 0,
    steps: STEP_IDS.map((id) => ({
      id,
      label: id,
      detail: `${id} detail`,
      progress: overrides[id]?.progress ?? 0,
      complete: overrides[id]?.complete ?? false,
    })),
  };
}

describe("analysis setup examples", () => {
  it("offers three editable examples with complete project drafts", () => {
    const examples = guidedExperience.ANALYSIS_SETUP_EXAMPLES;
    expect(examples.map((example) => example.label)).toEqual([
      "Connected passenger vehicle",
      "Central gateway ECU",
      "EV charging station",
    ]);
    for (const example of examples) {
      expect(example.name.trim()).not.toBe("");
      expect(example.vehicleType.trim()).not.toBe("");
      expect(example.description.trim()).not.toBe("");
    }
  });
});

describe("buildGuidedJourney", () => {
  it("projects the seven readiness steps into the approved five-stage journey", () => {
    const build = (guidedExperience as typeof guidedExperience & {
      buildGuidedJourney?: (value: ProjectReadiness) => {
        stages: readonly { question: string; professionalTerm: string; readinessIds: readonly ReadinessStep["id"][] }[];
      };
    }).buildGuidedJourney;
    expect(build).toBeTypeOf("function");
    const stages = build?.(readiness()).stages;
    expect(stages?.map(({ question, professionalTerm, readinessIds }) => ({ question, professionalTerm, readinessIds }))).toEqual([
      { question: "What are you assessing?", professionalTerm: "System boundary", readinessIds: ["scope"] },
      { question: "What needs protection?", professionalTerm: "Assets", readinessIds: ["assets"] },
      { question: "What harm could occur?", professionalTerm: "Damage scenarios", readinessIds: ["damage"] },
      { question: "How could it happen?", professionalTerm: "Threats and attack paths", readinessIds: ["threats", "paths"] },
      { question: "What will you do about it?", professionalTerm: "Risk treatment", readinessIds: ["treatment", "treatmentDecision"] },
    ]);
  });

  it("averages combined readiness progress and uses the first incomplete detail", () => {
    const journey = guidedExperience.buildGuidedJourney(readiness({
      scope: { progress: 1, complete: true },
      assets: { progress: 1, complete: true },
      damage: { progress: 1, complete: true },
      threats: { progress: 0.25, complete: false },
      paths: { progress: 0.75, complete: false },
    }));
    const attack = journey.stages[3];
    expect(attack.progress).toBe(0.5);
    expect(attack.complete).toBe(false);
    expect(attack.detail).toBe("threats detail");
  });

  it("marks the first incomplete stage current and later stages upcoming", () => {
    const journey = guidedExperience.buildGuidedJourney(readiness({
      scope: { progress: 1, complete: true },
      assets: { progress: 0.4, complete: false },
    }));
    expect(journey.stages.map((stage) => stage.status)).toEqual([
      "complete",
      "current",
      "upcoming",
      "upcoming",
      "upcoming",
    ]);
    expect(journey.activeStage.id).toBe("assets");
    expect(journey.reviewReady).toBe(false);
  });

  it("keeps Treatment displayed with a review-ready message when all steps are complete", () => {
    const complete = Object.fromEntries(STEP_IDS.map((id) => [id, { progress: 1, complete: true }])) as Record<ReadinessStep["id"], Pick<ReadinessStep, "progress" | "complete">>;
    const journey = guidedExperience.buildGuidedJourney(readiness(complete));
    expect(journey.reviewReady).toBe(true);
    expect(journey.activeStage.id).toBe("treatment");
    expect(journey.activeStage.status).toBe("current");
    expect(journey.activeStage.detail).toBe("Ready for review.");
    expect(journey.stages.slice(0, -1).every((stage) => stage.status === "complete")).toBe(true);
  });
});
