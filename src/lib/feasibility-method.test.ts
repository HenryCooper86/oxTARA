// oxTARA — feasibility-method resolution and stamping
//
// The reliability contract these tests pin: identical project data yields
// identical risks regardless of which device default it is read under. The
// stored method wins over any fallback; an absent or corrupt value falls back
// instead of throwing; stamping is idempotent so a legacy capture happens
// exactly once and is reproducible.
import { describe, expect, it } from "vitest";
import {
  attackPotentialFeasibility,
  attackPotentialSum,
  FEASIBILITY_METHODS,
  feasibilityMethodOf,
  isFeasibilityMethod,
  withFeasibilityMethod,
} from "./feasibility-method";
import { attackFeasibility, newProject } from "./engine";
import type { Project } from "./types";

describe("isFeasibilityMethod", () => {
  it("accepts the three supported methods", () => {
    expect(FEASIBILITY_METHODS).toEqual(["max", "average", "attackPotential"]);
    for (const method of FEASIBILITY_METHODS) expect(isFeasibilityMethod(method)).toBe(true);
  });

  it("rejects anything a JSON blob or older store could carry", () => {
    // "median" is the important one: a plausible-looking method from a newer
    // build must not silently meter an import under a string no switch in the
    // engine ever matches — it resolves as absent, and import validation
    // (project-validate.ts) rejects it outright.
    for (const value of ["median", "Max", "", null, undefined, 1, {}, []]) {
      expect(isFeasibilityMethod(value)).toBe(false);
    }
  });
});

describe("feasibilityMethodOf", () => {
  it("returns the stored method over any fallback", () => {
    const project = { ...newProject(), feasibilityMethod: "max" as const };
    expect(feasibilityMethodOf(project, "average")).toBe("max");
  });

  it("falls back for absent, null-prototype and unrecognized values", () => {
    const bare = newProject();
    expect(feasibilityMethodOf(bare, "max")).toBe("max");
    expect(feasibilityMethodOf(null, "max")).toBe("max");
    expect(feasibilityMethodOf(undefined, "max")).toBe("max");
    expect(feasibilityMethodOf({ feasibilityMethod: "median" } as unknown as Partial<Project>, "average")).toBe("average");
    expect(feasibilityMethodOf({ feasibilityMethod: null as unknown as Project["feasibilityMethod"] }, "max")).toBe("max");
  });

  it("defaults the fallback to average, the store's own default", () => {
    expect(feasibilityMethodOf(newProject())).toBe("average");
    expect(feasibilityMethodOf(null)).toBe("average");
  });
});

describe("withFeasibilityMethod", () => {
  it("stamps the fallback onto a legacy project without mutating it", () => {
    const legacy = newProject();
    const stamped = withFeasibilityMethod(legacy, "max");
    expect(stamped).not.toBe(legacy);
    expect(stamped.feasibilityMethod).toBe("max");
    expect(legacy.feasibilityMethod).toBeUndefined();
  });

  it("returns the same object when the stored method already matches", () => {
    const project = { ...newProject(), feasibilityMethod: "average" as const };
    expect(withFeasibilityMethod(project, "max")).toBe(project);
  });

  it("keeps a stored method over the fallback — the capture is never recomputed", () => {
    // The reproducible-migration property: once a legacy project captures the
    // device default, later saves under a DIFFERENT default must not re-stamp.
    const captured = withFeasibilityMethod(newProject(), "max");
    expect(withFeasibilityMethod(captured, "average")).toBe(captured);
  });

  it("normalizes an unrecognized stored value to the fallback", () => {
    const corrupt = { ...newProject(), feasibilityMethod: "median" as never };
    expect(withFeasibilityMethod(corrupt, "average").feasibilityMethod).toBe("average");
  });
});

describe("ISO/SAE 21434 Annex G weighted attack potential", () => {
  it("maps effort sums to the five feasibility bands consistently", () => {
    // Trivial attack: all 5s -> 0 effort -> feasibility 5 (Very High)
    const trivial = { elapsedTime: 5, specialistExpertise: 5, knowledge: 5, windowOfOpportunity: 5, equipment: 5 };
    expect(attackPotentialSum(trivial)).toBe(0);
    expect(attackPotentialFeasibility(trivial)).toBe(5);
    expect(attackFeasibility(trivial, "attackPotential")).toBe(5);

    // High feasibility (sum 10..13 -> 4)
    const high = { elapsedTime: 4, specialistExpertise: 4, knowledge: 4, windowOfOpportunity: 4, equipment: 4 };
    expect(attackPotentialSum(high)).toBe(10);
    expect(attackPotentialFeasibility(high)).toBe(4);

    // Medium feasibility (sum 14..19 -> 3)
    const medium = { elapsedTime: 3, specialistExpertise: 4, knowledge: 3, windowOfOpportunity: 4, equipment: 5 };
    expect(attackPotentialSum(medium)).toBe(15);
    expect(attackPotentialFeasibility(medium)).toBe(3);

    // Low feasibility (sum 20..24 -> 2)
    const low = { elapsedTime: 3, specialistExpertise: 3, knowledge: 3, windowOfOpportunity: 4, equipment: 4 };
    expect(attackPotentialSum(low)).toBe(20);
    expect(attackPotentialFeasibility(low)).toBe(2);

    // Very Low feasibility (sum >= 25 -> 1)
    const hard = { elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    expect(attackPotentialSum(hard)).toBe(57);
    expect(attackPotentialFeasibility(hard)).toBe(1);
    expect(attackFeasibility(hard, "attackPotential")).toBe(1);
  });

  it("keeps unrated metrics returning null under attackPotential", () => {
    expect(attackFeasibility({ elapsedTime: 4, specialistExpertise: null, knowledge: 4, windowOfOpportunity: 4, equipment: 4 }, "attackPotential")).toBeNull();
  });
});
