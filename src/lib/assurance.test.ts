import { describe, expect, it } from "vitest";
import {
  assuranceReadiness, assuranceState, assuranceSummary, claimComplete, goalComplete, newClaim, newGoal,
} from "./assurance";
import {
  FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat,
} from "./__fixtures__/project";

describe("assuranceState", () => {
  it("initializes lazily for a project that has never used the assurance workspace", () => {
    const state = assuranceState(makeProject());
    expect(state.goals).toEqual([]);
    expect(state.claims).toEqual([]);
  });

  it("does not mutate a project with no assurance field", () => {
    const project = makeProject();
    const before = JSON.parse(JSON.stringify(project));
    assuranceState(project);
    expect(project.assurance).toBeUndefined();
    // Full structural comparison, not just the one field: a lazily-mutating accessor
    // could touch anything on the object, not only `assurance`.
    expect(project).toEqual(before);
  });
});

describe("goalComplete", () => {
  it("is false when the statement is empty", () => {
    const goal = newGoal({ statement: "", threatScenarioIds: ["thr_1"] });
    expect(goalComplete(goal)).toBe(false);
  });

  it("is false when the statement is whitespace only", () => {
    const goal = newGoal({ statement: "   ", threatScenarioIds: ["thr_1"] });
    expect(goalComplete(goal)).toBe(false);
  });

  it("is false when no threat scenario is linked", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [] });
    expect(goalComplete(goal)).toBe(false);
  });

  it("is true when a real statement and at least one linked threat scenario are present", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    expect(goalComplete(goal)).toBe(true);
  });
});

describe("claimComplete", () => {
  it("is false without a rationale", () => {
    const claim = newClaim({ statement: "Bench testing confirms rejection of unsigned images.", rationale: "" });
    expect(claimComplete(claim)).toBe(false);
  });

  it("treats a whitespace-only rationale as missing", () => {
    const claim = newClaim({ statement: "Bench testing confirms rejection of unsigned images.", rationale: "   " });
    expect(claimComplete(claim)).toBe(false);
  });

  it("is false without a statement", () => {
    const claim = newClaim({ statement: "", rationale: "Verified against three firmware samples." });
    expect(claimComplete(claim)).toBe(false);
  });

  it("is true when both a statement and a rationale are present", () => {
    const claim = newClaim({
      statement: "Bench testing confirms rejection of unsigned images.",
      rationale: "Verified against three firmware samples.",
    });
    expect(claimComplete(claim)).toBe(true);
  });
});

describe("newClaim — accepted status requires a rationale", () => {
  it("refuses to construct an accepted claim with no rationale", () => {
    const claim = newClaim({ statement: "The gateway rejects unsigned firmware.", status: "accepted", rationale: "" });
    expect(claim.status).not.toBe("accepted");
  });

  it("refuses to construct an accepted claim with a whitespace-only rationale", () => {
    const claim = newClaim({ statement: "The gateway rejects unsigned firmware.", status: "accepted", rationale: "   " });
    expect(claim.status).not.toBe("accepted");
  });

  it("allows accepted status when a real rationale is present", () => {
    const claim = newClaim({
      statement: "The gateway rejects unsigned firmware.",
      status: "accepted",
      rationale: "Verified against three firmware samples.",
    });
    expect(claim.status).toBe("accepted");
  });
});

/** A high-risk asset with one attack path rated risk 5 (critical): AF 5, impact 5. */
function highRiskAsset() {
  return makeAsset({
    damageScenarios: [makeDamage({ impact: IMPACT(4) })],
    threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
  });
}

describe("assuranceReadiness", () => {
  it("has no blocking checks for an empty project", () => {
    const readiness = assuranceReadiness(makeProject());
    expect(readiness.blockers).toBe(0);
    for (const check of readiness.checks) expect(check.state).toBe("passed");
  });

  it("blocks goal coverage when a high or critical threat scenario has no linked goal", () => {
    const project = makeProject({ items: [makeItem({ assets: [highRiskAsset()] })] });
    const readiness = assuranceReadiness(project);
    const coverage = readiness.checks.find((check) => check.id === "goal-coverage");
    expect(coverage?.state).toBe("blocking");
    for (const check of readiness.checks.filter((c) => c.id !== "goal-coverage")) {
      expect(check.state).toBe("passed");
    }
  });

  it("does not block goal coverage once the priority threat is linked to a goal", () => {
    const asset = highRiskAsset();
    const threatId = asset.threatScenarios[0].id;
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId] });
    const project = makeProject({
      items: [makeItem({ assets: [asset] })],
      assurance: { goals: [goal], claims: [] },
    });
    const coverage = assuranceReadiness(project).checks.find((check) => check.id === "goal-coverage");
    expect(coverage?.state).toBe("passed");
  });

  it("blocks goal definition when a goal is incomplete, independent of coverage or claims", () => {
    const goal = newGoal({ statement: "", threatScenarioIds: [] });
    const claim = newClaim({
      goalId: goal.id,
      statement: "Bench testing confirms the behaviour.",
      rationale: "Verified against three firmware samples.",
    });
    const project = makeProject({ assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project);
    const definition = readiness.checks.find((check) => check.id === "goal-definition");
    expect(definition?.state).toBe("blocking");
    for (const check of readiness.checks.filter((c) => c.id !== "goal-definition")) {
      expect(check.state).toBe("passed");
    }
  });

  it("blocks claim coverage when a complete goal carries no claim", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    const project = makeProject({ assurance: { goals: [goal], claims: [] } });
    const readiness = assuranceReadiness(project);
    const claimCoverage = readiness.checks.find((check) => check.id === "goal-claim-coverage");
    expect(claimCoverage?.state).toBe("blocking");
    for (const check of readiness.checks.filter((c) => c.id !== "goal-claim-coverage")) {
      expect(check.state).toBe("passed");
    }
  });

  it("blocks claim definition when a claim has a blank rationale, independent of goal checks", () => {
    const claim = newClaim({ statement: "Bench testing confirms the behaviour.", rationale: "" });
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    const readiness = assuranceReadiness(project);
    const claimDefinition = readiness.checks.find((check) => check.id === "claim-definition");
    expect(claimDefinition?.state).toBe("blocking");
    for (const check of readiness.checks.filter((c) => c.id !== "claim-definition")) {
      expect(check.state).toBe("passed");
    }
  });
});

describe("assuranceSummary", () => {
  it("counts goals and claims by status, and goals without a supporting claim", () => {
    const goalWithClaim = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    const goalWithoutClaim = newGoal({ statement: "The gateway shall rate-limit diagnostic sessions.", threatScenarioIds: ["thr_2"] });
    const acceptedClaim = newClaim({
      goalId: goalWithClaim.id,
      statement: "Bench testing confirms unsigned firmware is rejected.",
      rationale: "Verified against three firmware samples.",
      status: "accepted",
    });
    const draftClaim = newClaim({
      goalId: goalWithClaim.id,
      statement: "Fuzzing did not surface a bypass.",
      rationale: "Fuzz campaign in progress; interim result.",
      status: "draft",
    });
    const rejectedClaim = newClaim({
      statement: "Rate limiting holds under load.",
      rationale: "Load test failed to reproduce the vendor's claim.",
      status: "rejected",
    });
    const project = makeProject({
      assurance: {
        goals: [goalWithClaim, goalWithoutClaim],
        claims: [acceptedClaim, draftClaim, rejectedClaim],
      },
    });
    const summary = assuranceSummary(project);
    expect(summary.goalCount).toBe(2);
    expect(summary.claimCount).toBe(3);
    expect(summary.acceptedClaimCount).toBe(1);
    expect(summary.draftClaimCount).toBe(1);
    expect(summary.rejectedClaimCount).toBe(1);
    expect(summary.goalsWithoutClaimCount).toBe(1);
  });
});
