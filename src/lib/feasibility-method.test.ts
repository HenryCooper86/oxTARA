// oxTARA — feasibility-method resolution and stamping
//
// The reliability contract these tests pin: identical project data yields
// identical risks regardless of which device default it is read under. The
// stored method wins over any fallback; an absent or corrupt value falls back
// instead of throwing; stamping is idempotent so a legacy capture happens
// exactly once and is reproducible.
import { describe, expect, it } from "vitest";
import {
  legacyImportMethod,
  ATTACK_POTENTIAL_WEIGHTS,
  attackPotentialFeasibility,
  DEFAULT_NEW_ANALYSIS_METHOD,
  describeAttackPotentialAdaptation,
  LEGACY_FEASIBILITY_METHOD,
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

describe("new-analysis default versus legacy fallback", () => {
  it("defaults new analyses to attackPotential but resolves and stamps unstamped legacy projects as average", () => {
    expect(DEFAULT_NEW_ANALYSIS_METHOD).toBe("attackPotential");
    expect(LEGACY_FEASIBILITY_METHOD).toBe("average");
    const legacy = { ...newProject() } as Project;
    delete (legacy as { feasibilityMethod?: unknown }).feasibilityMethod;
    expect(feasibilityMethodOf(legacy)).toBe("average");
    expect(withFeasibilityMethod(legacy).feasibilityMethod).toBe("average");
    // Explicit stored choices are never overridden by either default.
    for (const method of FEASIBILITY_METHODS) {
      expect(feasibilityMethodOf({ feasibilityMethod: method })).toBe(method);
    }
  });

  it("leaves a legacy project's rated risks unchanged by the new default", () => {
    const metrics = { elapsedTime: 3, specialistExpertise: 2, knowledge: 4, windowOfOpportunity: 3, equipment: 5 };
    const legacy = { feasibilityMethod: undefined };
    expect(attackFeasibility(metrics, feasibilityMethodOf(legacy))).toBe(attackFeasibility(metrics, "average"));
    expect(feasibilityMethodOf(legacy)).not.toBe(DEFAULT_NEW_ANALYSIS_METHOD);
  });
});

describe("describeAttackPotentialAdaptation", () => {
  const levels = [1, 2, 3, 4, 5];
  it("reproduces attackPotentialFeasibility for every level combination", () => {
    const adaptation = describeAttackPotentialAdaptation();
    const pointsOf = (metric: string, level: number) => adaptation.factors.find((f) => f.metric === metric)!.points[level - 1];
    const ratingOf = (sum: number) => {
      const band = adaptation.bands.find((b) => {
        const [lo, hi] = b.range.startsWith("≥") ? [Number(b.range.slice(2)), Infinity] : b.range.split("–").map(Number);
        return sum >= lo && sum <= hi;
      })!;
      return band.rating;
    };
    expect(adaptation.factors.map((f) => f.points)).toEqual(Object.values(ATTACK_POTENTIAL_WEIGHTS));
    for (const a of levels) for (const b of levels) for (const c of levels) for (const d of levels) for (const e of levels) {
      const m = { elapsedTime: a, specialistExpertise: b, knowledge: c, windowOfOpportunity: d, equipment: e };
      const sum = pointsOf("elapsedTime", a) + pointsOf("specialistExpertise", b) + pointsOf("knowledge", c) + pointsOf("windowOfOpportunity", d) + pointsOf("equipment", e);
      expect(sum).toBe(attackPotentialSum(m));
      expect(ratingOf(sum)).toBe(attackPotentialFeasibility(m));
    }
  });
});

describe("legacyImportMethod", () => {
  it("keeps the old default for a file that states no method when the device has no explicit choice", () => {
    expect(legacyImportMethod(null)).toBe("average");
    expect(legacyImportMethod(undefined)).toBe("average");
    expect(legacyImportMethod("minimum")).toBe("average");
  });
  it("honours an explicit device choice, including attack potential", () => {
    expect(legacyImportMethod("max")).toBe("max");
    expect(legacyImportMethod("average")).toBe("average");
    expect(legacyImportMethod("attackPotential")).toBe("attackPotential");
  });
});
