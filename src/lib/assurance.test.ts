import { describe, expect, it } from "vitest";
import {
  acceptClaim, assuranceReadiness, assuranceState, assuranceSummary, claimComplete, goalComplete, newClaim, newGoal,
} from "./assurance";
import { projectReadiness } from "./engine";
import { reportClaims, reportReadiness } from "./reporting";
import { residualRisk, treatmentSummary } from "./treatment";
import {
  FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat,
} from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import type { CybersecurityClaim, Project } from "./types";

/**
 * A realistic pre-Phase-3 project — item, asset, damage scenarios, threat scenarios with
 * attack paths, mitigations, architecture, functionalSafety and reportStudio — built from
 * the real factories in __fixtures__/project.ts and serialized to JSON (see
 * pre-phase-3-project.json). No `assurance` field on the project, no `treatment` on any
 * attack path: exactly the shape a project saved before Phase 3 existed would have.
 *
 * Returns a fresh deep clone every call so no test can leak a mutation into another.
 */
function loadPrePhase3Fixture(): Project {
  return JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
}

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

describe("acceptClaim", () => {
  // The construction-time guard in newClaim only covers claims built through the
  // factory. Once a claim exists, the app changes its status through mutateProject —
  // not through newClaim again — so acceptClaim is the guard that actually sits on
  // the acceptance path. These tests exercise that function directly, not newClaim.
  it("refuses to accept a claim with a blank rationale, and leaves it unchanged", () => {
    const claim = newClaim({ statement: "The gateway rejects unsigned firmware.", rationale: "" });
    const result = acceptClaim(claim, "J. Rivera");
    expect(result.accepted).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(result.claim.status).toBe("draft");
    expect(result.claim.decidedAt).toBeUndefined();
  });

  it("refuses to accept a claim with a whitespace-only rationale", () => {
    const claim = newClaim({ statement: "The gateway rejects unsigned firmware.", rationale: "   " });
    const result = acceptClaim(claim, "J. Rivera");
    expect(result.accepted).toBe(false);
    expect(result.claim.status).toBe("draft");
  });

  it("accepts a claim with a real rationale, recording who decided and when", () => {
    const claim = newClaim({
      statement: "The gateway rejects unsigned firmware.",
      rationale: "Verified against three firmware samples.",
    });
    const result = acceptClaim(claim, "J. Rivera");
    expect(result.accepted).toBe(true);
    expect(result.claim.status).toBe("accepted");
    expect(result.claim.decidedBy).toBe("J. Rivera");
    expect(result.claim.decidedAt).toBeTruthy();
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

  // "goal-cal" is the one check in this readiness gate that is advisory, not blocking —
  // see the comment on `goalsMissingCal` in assurance.ts for why, including why it's
  // narrowed to "attack vector chosen, CAL not set" rather than "no CAL at all". These
  // tests pin that tier directly: it must warn (never block) once CAL determination has
  // started but not finished, it must not fire before CAL determination has even started
  // (an attack vector was never chosen) or on an otherwise-incomplete goal (that gap is
  // goal-definition's, not this check's), and a warning must actually raise
  // `readiness.warnings` and lower `readiness.score` — the whole reason this tier is
  // reachable rather than dead code in the workspace UI.
  it("warns, but does not block, once an attack vector is chosen and CAL determination is left unfinished", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"], attackVector: "network" });
    const claim = newClaim({ goalId: goal.id, statement: "Bench testing confirms the behaviour.", rationale: "Verified against three firmware samples." });
    const project = makeProject({ assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project);
    const cal = readiness.checks.find((check) => check.id === "goal-cal");
    expect(cal?.state).toBe("warning");
    expect(cal?.refIds).toEqual([goal.id]);
    expect(readiness.blockers).toBe(0);
    expect(readiness.warnings).toBe(1);
    expect(readiness.score).toBeLessThan(100);
  });

  it("does not warn on goal-cal when CAL determination has not started at all — no attack vector chosen", () => {
    // The narrowed trigger's whole point: a team that hasn't touched CAL yet gets no
    // warning and no nudge toward accepting an unverified CAL_TABLE value just to
    // silence one. Only a goal that already started (attackVector set) but didn't
    // finish (no cal) should warn — see goalsMissingCal's comment in assurance.ts.
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    const claim = newClaim({ goalId: goal.id, statement: "Bench testing confirms the behaviour.", rationale: "Verified against three firmware samples." });
    const project = makeProject({ assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project);
    const cal = readiness.checks.find((check) => check.id === "goal-cal");
    expect(cal?.state).toBe("passed");
    expect(readiness.score).toBe(100);
  });

  it("does not warn on goal-cal for a goal that is already incomplete — that gap belongs to goal-definition", () => {
    const goal = newGoal({ statement: "", threatScenarioIds: [], attackVector: "network" });
    const project = makeProject({ assurance: { goals: [goal], claims: [] } });
    const cal = assuranceReadiness(project).checks.find((check) => check.id === "goal-cal");
    expect(cal?.state).toBe("passed");
  });

  it("does not warn on goal-cal once the goal has a CAL set", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"], attackVector: "network", cal: "CAL2" });
    const claim = newClaim({ goalId: goal.id, statement: "Bench testing confirms the behaviour.", rationale: "Verified against three firmware samples." });
    const project = makeProject({ assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project);
    const cal = readiness.checks.find((check) => check.id === "goal-cal");
    expect(cal?.state).toBe("passed");
    expect(readiness.score).toBe(100);
  });

  it("blocks claim coverage when a complete goal carries no claim", () => {
    // No attackVector set, so this goal can't trip the separate "goal-cal" warning
    // either (that check requires CAL determination to have started) -- this is
    // purely a claim-coverage test.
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

  it("blocks accepted-claim justification when an accepted claim has no rationale, even if newClaim's guard is bypassed", () => {
    // Simulates data that reached the model without going through newClaim/acceptClaim
    // (e.g. an imported project file) — a plain object literal, not a factory call.
    // This is the backstop the readiness gate relies on for exactly that case.
    const bypassedClaim: CybersecurityClaim = {
      id: "clm_bypassed",
      statement: "The gateway rejects unsigned firmware.",
      rationale: "",
      status: "accepted",
    };
    const project = makeProject({ assurance: { goals: [], claims: [bypassedClaim] } });
    const readiness = assuranceReadiness(project);
    const acceptance = readiness.checks.find((check) => check.id === "claim-acceptance");
    expect(acceptance?.state).toBe("blocking");
    expect(acceptance?.refIds).toEqual(["clm_bypassed"]);
    // A claim-side violation only — the goal checks are unaffected.
    for (const goalCheckId of ["goal-coverage", "goal-definition", "goal-claim-coverage"]) {
      expect(readiness.checks.find((check) => check.id === goalCheckId)?.state).toBe("passed");
    }
  });

  it("does not block accepted-claim justification for an accepted claim with a real rationale", () => {
    const claim = newClaim({
      statement: "The gateway rejects unsigned firmware.",
      rationale: "Verified against three firmware samples.",
      status: "accepted",
    });
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    const acceptance = assuranceReadiness(project).checks.find((check) => check.id === "claim-acceptance");
    expect(acceptance?.state).toBe("passed");
  });

  // "claim-goal-link": deleting a goal does not clear `goalId` on any claim that
  // referenced it, so a claim can carry a `goalId` that resolves to nothing — a
  // severed trace. Distinct from every other check above, which all pass on this data.
  it("blocks the claim-goal link check when a claim's goalId points at a goal that no longer exists", () => {
    const claim = newClaim({
      goalId: "goal_deleted_by_someone_else",
      statement: "Bench testing confirms rejection of unsigned images.",
      rationale: "Verified against three firmware samples.",
    });
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    const readiness = assuranceReadiness(project);
    const link = readiness.checks.find((check) => check.id === "claim-goal-link");
    expect(link?.state).toBe("blocking");
    expect(link?.refIds).toEqual([claim.id]);
    for (const check of readiness.checks.filter((c) => c.id !== "claim-goal-link")) {
      expect(check.state).toBe("passed");
    }
  });

  it("does not block the claim-goal link check when every claim's goalId resolves to an existing goal", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    const claim = newClaim({
      goalId: goal.id,
      statement: "Bench testing confirms rejection of unsigned images.",
      rationale: "Verified against three firmware samples.",
    });
    const project = makeProject({ assurance: { goals: [goal], claims: [claim] } });
    const link = assuranceReadiness(project).checks.find((check) => check.id === "claim-goal-link");
    expect(link?.state).toBe("passed");
    expect(link?.refIds).toEqual([]);
  });

  // A claim that never linked to a goal at all is not a severed trace — nothing was
  // broken, because nothing was ever claimed. This is the distinction the whole check
  // exists to draw, so it gets its own test rather than folding into the case above.
  it("does not block the claim-goal link check when no claim has a goalId at all", () => {
    const claim = newClaim({
      statement: "Bench testing confirms rejection of unsigned images.",
      rationale: "Verified against three firmware samples.",
    });
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    expect(claim.goalId).toBeUndefined();
    const link = assuranceReadiness(project).checks.find((check) => check.id === "claim-goal-link");
    expect(link?.state).toBe("passed");
    expect(link?.refIds).toEqual([]);
  });

  it("names exactly the severed claims in refIds, leaving healthy and unlinked claims out", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    const healthyClaim = newClaim({
      goalId: goal.id,
      statement: "Bench testing confirms rejection of unsigned images.",
      rationale: "Verified against three firmware samples.",
    });
    const unlinkedClaim = newClaim({
      statement: "Rate limiting holds under load.",
      rationale: "Load test in progress; interim result.",
    });
    const severedClaim = newClaim({
      goalId: "goal_deleted_by_someone_else",
      statement: "Fuzzing did not surface a bypass.",
      rationale: "Fuzz campaign complete; no crash found.",
    });
    const project = makeProject({
      assurance: { goals: [goal], claims: [healthyClaim, unlinkedClaim, severedClaim] },
    });
    const link = assuranceReadiness(project).checks.find((check) => check.id === "claim-goal-link");
    expect(link?.state).toBe("blocking");
    expect(link?.refIds).toEqual([severedClaim.id]);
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

describe("pre-phase-3 project fixture — migration safety", () => {
  // This task exists to prove — or disprove — that every Phase 3 model addition is
  // additive against a project written before Phase 3 existed. The fixture has real,
  // non-trivial TARA content (see pre-phase-3-project.json) but no `assurance` field on
  // the project and no `treatment` on any attack path.
  it("has non-trivial content and carries no assurance field", () => {
    const fixture = loadPrePhase3Fixture();
    expect(fixture.assurance).toBeUndefined();
    const assets = fixture.items.flatMap((item) => item.assets);
    const threats = assets.flatMap((asset) => asset.threatScenarios);
    const paths = threats.flatMap((threat) => threat.attackPaths);
    // Empty arrays everywhere would make every assertion below vacuously true.
    expect(fixture.items.length).toBeGreaterThan(1);
    expect(assets.length).toBeGreaterThan(1);
    expect(threats.length).toBeGreaterThan(1);
    expect(paths.length).toBeGreaterThan(1);
    expect(fixture.functionalSafety?.hazardousEvents.length).toBeGreaterThan(0);
    expect(fixture.reportStudio).toBeDefined();
    expect(fixture.architecture?.elements.length).toBeGreaterThan(0);
  });

  it("assuranceState treats the missing field as an empty workspace", () => {
    const fixture = loadPrePhase3Fixture();
    const state = assuranceState(fixture);
    expect(state.goals).toEqual([]);
    expect(state.claims).toEqual([]);
    expect(fixture.assurance).toBeUndefined();
  });

  it("projectReadiness returns the treatmentDecision step without throwing", () => {
    const fixture = loadPrePhase3Fixture();
    const readiness = projectReadiness(fixture);
    const step = readiness.steps.find((s) => s.id === "treatmentDecision");
    expect(step).toBeDefined();
    expect(typeof step?.progress).toBe("number");
    expect(typeof step?.complete).toBe("boolean");
  });

  it("reportClaims and reportReadiness still run against a pre-phase-3 project and return real content", () => {
    const fixture = loadPrePhase3Fixture();
    const claims = reportClaims(fixture);
    const readiness = reportReadiness(fixture);
    // Both are fixed-length lists of named checks/claims in this codebase (see
    // reporting.ts), so a non-empty fixture always produces a non-empty result here —
    // this is not a claim about fixture size, only that the calls actually ran.
    expect(claims.length).toBeGreaterThan(0);
    expect(readiness.checks.length).toBeGreaterThan(0);
  });

  it("leaves the fixture deeply unchanged after every Phase 3 accessor and reporting function runs against it", () => {
    const fixture = loadPrePhase3Fixture();
    const before = JSON.parse(JSON.stringify(fixture));

    assuranceState(fixture);
    for (const item of fixture.items) {
      for (const asset of item.assets) {
        for (const threat of asset.threatScenarios) {
          for (const path of threat.attackPaths) residualRisk(asset, path);
        }
      }
    }
    treatmentSummary(fixture);
    projectReadiness(fixture);
    reportClaims(fixture);
    reportReadiness(fixture);

    // Full structural comparison against a snapshot taken before any call, not just a
    // check that `assurance` is still undefined — a mutating accessor could touch any
    // field, not only the one this task is centered on.
    expect(fixture).toEqual(before);
  });
});
