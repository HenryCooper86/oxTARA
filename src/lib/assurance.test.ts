import { describe, expect, it, vi } from "vitest";
import {
  acceptClaim, assuranceReadiness, assuranceState, assuranceSummary, claimComplete, consumeAssuranceSelection,
  goalThreatTrace, newClaim, newGoal, returnClaimToDraft, shouldConsumeAssuranceSelection,
} from "./assurance";
import { attackPathRisk, projectReadiness } from "./engine";
import { reportClaims, reportReadiness } from "./reporting";
import { residualRisk, treatmentSummary } from "./treatment";
import {
  FEAS, IMPACT, LENIENT_RISK_MODEL, makeAssessedScenarioItem, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat, STRICT_RISK_MODEL,
} from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import { ensureProjectControls } from "./controls";
import type { SearchHit } from "./search";
import type { CybersecurityClaim, CybersecurityGoal, Project } from "./types";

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
  // Its mitigations are still bare strings on disk; `ensureProjectControls` is what
  // store.tsx runs at the storage boundary, so this is the shape every consumer of a
  // loaded legacy project actually sees.
  return ensureProjectControls(JSON.parse(JSON.stringify(prePhase3Fixture)) as Project);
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

describe("assuranceState — normalization of stored records", () => {
  // A stored project is JSON: a goal written by an older build, hand-edited, or produced
  // by anything that never went through `newGoal` can be missing a required field that
  // TypeScript still believes is present. Before normalization, one such goal reaching
  // GoalsPanel's `goal.securityProperties.includes(sp)` threw a TypeError and took the
  // whole Assurance view down to its error boundary — on a file that opened fine
  // everywhere else in the app. These fixtures are cast, not built by the factories, on
  // purpose: the factories cannot produce the shape under test.
  function malformedGoal(over: Partial<Record<keyof CybersecurityGoal, unknown>> = {}): CybersecurityGoal {
    return { id: "goal_stored", createdAt: "2026-01-01T00:00:00.000Z", ...over } as unknown as CybersecurityGoal;
  }

  it("gives a stored goal with no securityProperties array an empty one", () => {
    const project = makeProject({ assurance: { goals: [malformedGoal({ statement: "S", threatScenarioIds: [] })], claims: [] } });
    const goal = assuranceState(project).goals[0];
    expect(goal.securityProperties).toEqual([]);
    // The array is real, not just non-null: this is the exact call that crashed.
    expect(goal.securityProperties.includes("integrity")).toBe(false);
  });

  it("gives a stored goal with no threatScenarioIds array an empty one, so its completeness check answers instead of throwing", () => {
    const project = makeProject({ assurance: { goals: [malformedGoal({ statement: "S", securityProperties: [] })], claims: [] } });
    const goal = assuranceState(project).goals[0];
    expect(goal.threatScenarioIds).toEqual([]);
    expect(goalThreatTrace(goal, new Map([["thr_1", "Workshop scenario"]])).complete).toBe(false);
  });

  it("gives a stored goal with no statement an empty string, and preserves every field it did carry", () => {
    const project = makeProject({
      assurance: { goals: [malformedGoal({ owner: "J. Rivera", cal: "CAL3" })], claims: [] },
    });
    const goal = assuranceState(project).goals[0];
    expect(goal.statement).toBe("");
    expect(goal.owner).toBe("J. Rivera");
    expect(goal.cal).toBe("CAL3");
    // Identity is never invented — a repaired shape must still be the same record.
    expect(goal.id).toBe("goal_stored");
    expect(goal.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("gives a stored claim with no rationale an empty string, so claimComplete answers instead of throwing", () => {
    const claim = { id: "clm_stored", statement: "S", status: "draft" } as unknown as CybersecurityClaim;
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    const normalized = assuranceState(project).claims[0];
    expect(normalized.rationale).toBe("");
    expect(claimComplete(normalized)).toBe(false);
  });

  it("defaults a stored claim with no status to draft, never leaving it undefined", () => {
    const claim = { id: "clm_stored", statement: "S", rationale: "R" } as unknown as CybersecurityClaim;
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    expect(assuranceState(project).claims[0].status).toBe("draft");
  });

  it("treats a stored goals/claims field that is not an array at all as empty", () => {
    const project = makeProject({ assurance: { goals: "corrupt", claims: null } as unknown as Project["assurance"] });
    const state = assuranceState(project);
    expect(state.goals).toEqual([]);
    expect(state.claims).toEqual([]);
  });

  it("returns a well-formed goal by reference — normalization adds no per-render object churn", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    const project = makeProject({ assurance: { goals: [goal], claims: [] } });
    // `toBe`, not `toEqual`: a copy would pass an equality check and still churn the
    // object identity both panels' render paths hold across renders.
    expect(assuranceState(project).goals[0]).toBe(goal);
  });

  it("repairs its result without writing the repair back into the project", () => {
    const project = makeProject({ assurance: { goals: [malformedGoal()], claims: [] } });
    const before = JSON.parse(JSON.stringify(project));
    const state = assuranceState(project);
    expect(state.goals[0].securityProperties).toEqual([]);
    // Still pure: the repair lands on the returned copy, never on `project` during a
    // render (a render-path write loops against the autosave debounce).
    expect(project).toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Global-search selection: which assurance panel consumes a pending hit.
// ---------------------------------------------------------------------------

function hitOfKind(kind: SearchHit["kind"], id: string): SearchHit {
  return { kind, id, label: `label of ${id}`, context: "", view: "assurance" };
}

/**
 * `createPendingSelectionMutators`' read-and-clear contract (store.tsx), reduced to what
 * a panel's effect actually touches: `peek` is what the panel's render closure sees in
 * `app.pendingSelection`, `consume` is `app.consumePendingSelection` — it returns the
 * pending hit and clears it, so the *second* caller gets null.
 */
function pendingSelectionStore(initial: SearchHit | null) {
  let pending = initial;
  return {
    peek: () => pending,
    consume: () => { const hit = pending; pending = null; return hit; },
  };
}

describe("shouldConsumeAssuranceSelection", () => {
  it("lets the goals panel consume a goal hit", () => {
    expect(shouldConsumeAssuranceSelection(hitOfKind("goal", "goal_9"), "goal")).toBe(true);
  });

  it("lets the claims panel consume a claim hit", () => {
    expect(shouldConsumeAssuranceSelection(hitOfKind("claim", "clm_9"), "claim")).toBe(true);
  });

  // The two cases the bug turned on: the panel that is merely *still mounted* when a hit
  // for the other panel arrives must not touch it.
  it("stops the claims panel from consuming a goal hit", () => {
    expect(shouldConsumeAssuranceSelection(hitOfKind("goal", "goal_9"), "claim")).toBe(false);
  });

  it("stops the goals panel from consuming a claim hit", () => {
    expect(shouldConsumeAssuranceSelection(hitOfKind("claim", "clm_9"), "goal")).toBe(false);
  });

  it("consumes nothing when nothing is pending", () => {
    expect(shouldConsumeAssuranceSelection(null, "goal")).toBe(false);
    expect(shouldConsumeAssuranceSelection(null, "claim")).toBe(false);
  });

  // Not routed to this workspace today (only goal/claim hits carry view "assurance"),
  // but an assurance panel destroying a hit another view is about to mount for would be
  // the same failure one layer out — so neither panel claims a kind that isn't its own.
  it("stops either panel from consuming a hit belonging to another view", () => {
    const assetHit = hitOfKind("asset", "ast_1");
    expect(shouldConsumeAssuranceSelection(assetHit, "goal")).toBe(false);
    expect(shouldConsumeAssuranceSelection(assetHit, "claim")).toBe(false);
  });
});

describe("consumeAssuranceSelection", () => {
  it("returns the pending record's id and clears the store when the hit is this panel's", () => {
    const store = pendingSelectionStore(hitOfKind("goal", "goal_9"));
    expect(consumeAssuranceSelection(store.peek(), "goal", store.consume)).toBe("goal_9");
    expect(store.peek()).toBeNull();
  });

  it("never calls the store's read-and-clear for a hit of the other kind", () => {
    const store = pendingSelectionStore(hitOfKind("goal", "goal_9"));
    const consume = vi.fn(store.consume);
    expect(consumeAssuranceSelection(store.peek(), "claim", consume)).toBeNull();
    // The call count is the assertion that matters: `consumePendingSelection` clears on
    // *every* call, so calling it at all — even discarding the result — destroys the hit.
    expect(consume).toHaveBeenCalledTimes(0);
  });

  it("never calls the store's read-and-clear when nothing is pending", () => {
    const consume = vi.fn(() => null);
    expect(consumeAssuranceSelection(null, "goal", consume)).toBeNull();
    expect(consume).toHaveBeenCalledTimes(0);
  });

  // The guard reads the panel's render-time closure; `consume` reads the store's live
  // ref. StrictMode's dev-only double invoke re-runs an effect body against the stale
  // closure after the ref is already cleared, so the kind is re-checked on what came
  // back, not assumed from what the closure saw.
  it("trusts what the store actually returned, not the stale value the guard saw", () => {
    const stale = hitOfKind("goal", "goal_9");
    expect(consumeAssuranceSelection(stale, "goal", () => null)).toBeNull();
    expect(consumeAssuranceSelection(stale, "goal", () => hitOfKind("claim", "clm_1"))).toBeNull();
  });
});

describe("pending-selection hand-off between the two assurance panels", () => {
  // React flushes effects child-first, and Assurance.tsx's tab switch is a *parent*
  // effect — so when a search runs from inside the assurance workspace, the panel
  // already on screen gets its effect run first, while the panel the hit belongs to has
  // not mounted yet. Both panels used to consume unconditionally and discard a hit of
  // the wrong kind, which meant the loser cleared it: the winner then mounted, found
  // nothing pending, and its reconcile effect fell back to `records[0]`, opening a
  // plausible *wrong record* in an editor whose writes land in a clause 9.4/9.5 record.
  // These four cases are the four cross-kind directions, driven through the same shared
  // function both panels' effects call.
  it("a goal searched from the claims tab reaches the goals panel, not the mounted claims panel", () => {
    const hit = hitOfKind("goal", "goal_9");
    const store = pendingSelectionStore(hit);

    // 1. ClaimsPanel is still mounted; its effect flushes first.
    expect(consumeAssuranceSelection(store.peek(), "claim", store.consume)).toBeNull();
    // 2. It must have left the hit intact — this is the assertion the bug failed.
    expect(store.peek()).toBe(hit);
    // 3. Assurance.tsx switches the tab; GoalsPanel mounts and its effect runs.
    expect(consumeAssuranceSelection(store.peek(), "goal", store.consume)).toBe("goal_9");
    expect(store.peek()).toBeNull();
  });

  it("a claim searched from the goals tab reaches the claims panel, not the mounted goals panel", () => {
    const hit = hitOfKind("claim", "clm_9");
    const store = pendingSelectionStore(hit);

    expect(consumeAssuranceSelection(store.peek(), "goal", store.consume)).toBeNull();
    expect(store.peek()).toBe(hit);
    expect(consumeAssuranceSelection(store.peek(), "claim", store.consume)).toBe("clm_9");
    expect(store.peek()).toBeNull();
  });

  it("a goal searched from the goals tab is applied on the spot by the panel already showing", () => {
    const store = pendingSelectionStore(hitOfKind("goal", "goal_7"));
    expect(consumeAssuranceSelection(store.peek(), "goal", store.consume)).toBe("goal_7");
    // The echo: clearing the value re-fires the same effect (it is keyed on
    // `app.pendingSelection`). It must be a stable no-op, not a second selection.
    expect(consumeAssuranceSelection(store.peek(), "goal", store.consume)).toBeNull();
  });

  it("a claim searched from the claims tab is applied on the spot by the panel already showing", () => {
    const store = pendingSelectionStore(hitOfKind("claim", "clm_3"));
    expect(consumeAssuranceSelection(store.peek(), "claim", store.consume)).toBe("clm_3");
    expect(consumeAssuranceSelection(store.peek(), "claim", store.consume)).toBeNull();
  });

  it("the losing panel's echo firing leaves the waiting hit alone however many times it runs", () => {
    const hit = hitOfKind("goal", "goal_9");
    const store = pendingSelectionStore(hit);
    for (let i = 0; i < 3; i += 1) {
      expect(consumeAssuranceSelection(store.peek(), "claim", store.consume)).toBeNull();
    }
    expect(store.peek()).toBe(hit);
  });
});

describe("goal definition and scenario links", () => {
  it("is false when the statement is empty", () => {
    const goal = newGoal({ statement: "", threatScenarioIds: ["thr_1"] });
    expect(goalThreatTrace(goal, new Map([["thr_1", "Workshop scenario"]])).complete).toBe(false);
  });

  it("is false when the statement is whitespace only", () => {
    const goal = newGoal({ statement: "   ", threatScenarioIds: ["thr_1"] });
    expect(goalThreatTrace(goal, new Map([["thr_1", "Workshop scenario"]])).complete).toBe(false);
  });

  it("is false when no threat scenario is linked", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [] });
    expect(goalThreatTrace(goal, new Map([["thr_1", "Workshop scenario"]])).complete).toBe(false);
  });

  it("is true when a real statement and at least one linked threat scenario are present", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    expect(goalThreatTrace(goal, new Map([["thr_1", "Workshop scenario"]])).complete).toBe(true);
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

describe("claim revisions", () => {
  it("preserves reviewed wording and attribution when a decision is reopened", () => {
    const original = newClaim({ statement: "Display timing reviewed", rationale: "Workshop notes",
      goalId: "display", status: "accepted", decidedBy: "First reviewer", decidedAt: "2026-11-12" });
    expect(acceptClaim(original, "Second reviewer").claim).toBe(original);
    const draft = returnClaimToDraft(original);
    expect(returnClaimToDraft(draft)).toBe(draft);
    expect(draft.decidedBy).toBeUndefined();
    expect(draft.decidedAt).toBeUndefined();
    const revised = acceptClaim({ ...draft, statement: "Timing recorded", rationale: "Second review", goalId: "new-goal" }, "Second reviewer").claim;
    expect(revised.status).toBe("accepted");
    expect(revised.decidedBy).toBe("Second reviewer");
    const { id: _id, ...previous } = original;
    expect(revised.decisionHistory).toEqual([previous]);
    expect(original.decisionHistory).toBeUndefined();
  });

  it("retains an undated rejection and requires reopening before acceptance", () => {
    const claim = newClaim({ statement: "Timing recorded", rationale: "Workshop notes", status: "rejected" });
    expect(acceptClaim(claim).accepted).toBe(false);
    const draft = returnClaimToDraft(claim);
    expect(draft.decisionHistory?.[0]).toMatchObject({ status: "rejected", decidedAt: undefined });
    const accepted = acceptClaim(draft, "Reviewer").claim;
    expect(returnClaimToDraft(accepted).decisionHistory?.map(d => d.status)).toEqual(["rejected", "accepted"]);
  });

  it("requires a statement before acceptance, including on construction", () => {
    const claim = newClaim({ statement: "  ", rationale: "Workshop notes", status: "accepted" });
    expect(claim.status).toBe("draft");
    expect(acceptClaim(claim).reason).toMatch(/statement/);
  });
});

/** A high-risk asset with one attack path rated risk 5 (critical): AF 5, impact 5. */
function highRiskAsset() {
  return makeAsset({
    damageScenarios: [makeDamage({ impact: IMPACT(4) })],
    threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({
      feasibility: FEAS(5),
      treatment: { option: "retain", rationale: "Accepted by the OEM security board." },
    })] })],
  });
}

describe("assuranceReadiness", () => {
  it("reports an empty assurance case as not started with zero readiness", () => {
    const readiness = assuranceReadiness(makeProject(), "max");
    expect(readiness.blockers).toBe(0);
    expect(readiness.started).toBe(false);
    expect(readiness.score).toBe(0);
    expect(readiness.checks.find((check) => check.id === "case-started")?.state).toBe("warning");
    for (const check of readiness.checks.filter((candidate) => candidate.id !== "case-started")) {
      expect(check.state).toBe("passed");
    }
  });

  it("blocks goal coverage when a threat above the acceptable-risk threshold has no linked goal", () => {
    const project = makeProject({ items: [makeItem({ assets: [highRiskAsset()] })] });
    const readiness = assuranceReadiness(project, "max");
    const coverage = readiness.checks.find((check) => check.id === "goal-coverage");
    expect(coverage?.state).toBe("blocking");
    expect(readiness.checks.find((check) => check.id === "case-started")?.state).toBe("warning");
    for (const check of readiness.checks.filter((c) => c.id !== "goal-coverage" && c.id !== "case-started")) {
      expect(check.state).toBe("passed");
    }
  });

  it("blocks readiness while an unacceptable attack path has no treatment decision", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
    });
    const threatId = asset.threatScenarios[0].id;
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId] });
    const claim = newClaim({ goalId: goal.id, statement: "Bench testing confirms the behaviour.", rationale: "Verified against three firmware samples." });
    const readiness = assuranceReadiness(makeProject({ items: [makeItem({ assets: [asset] })], assurance: { goals: [goal], claims: [claim] } }), "max");
    const treatment = readiness.checks.find((check) => check.id === "treatment-decisions");
    expect(treatment?.state).toBe("blocking");
    expect(treatment?.refIds).toEqual([asset.threatScenarios[0].attackPaths[0].id]);
  });

  // Pins `isRiskAcceptable(initialRisk, model)` at this gate's own call site
  // (assurance.ts): dropping the `model` argument there would silently keep judging against
  // the default's threshold of 2 regardless of the project's own model, and the case above
  // only ever tightens the threshold (risk 5 is unacceptable under any model) -- this one
  // loosens it instead, the direction a dropped argument would get backwards.
  it("passes the treatment-decisions gate for risk 4 once the project raises its threshold to 4, with no decision recorded", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
    });
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 4, impact 5 -> risk 4 under the default matrix, which LENIENT_RISK_MODEL reuses.
    expect(attackPathRisk(asset, path, "max")).toBe(4);
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const defaultGate = assuranceReadiness(project, "max").checks.find((check) => check.id === "treatment-decisions");
    expect(defaultGate?.state).toBe("blocking");
    const lenientGate = assuranceReadiness({ ...project, riskModel: LENIENT_RISK_MODEL }, "max").checks.find((check) => check.id === "treatment-decisions");
    expect(lenientGate?.state).toBe("passed");
  });

  it("does not block goal coverage once the priority threat is linked to a goal", () => {
    const asset = highRiskAsset();
    const threatId = asset.threatScenarios[0].id;
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId] });
    const project = makeProject({
      items: [makeItem({ assets: [asset] })],
      assurance: { goals: [goal], claims: [] },
    });
    const coverage = assuranceReadiness(project, "max").checks.find((check) => check.id === "goal-coverage");
    expect(coverage?.state).toBe("passed");
  });

  it("uses the project's risk model, not the default", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
    });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    expect(assuranceReadiness(project, "max").checks.find((check) => check.id === "goal-coverage")?.state).toBe("passed");
    const strict = assuranceReadiness({ ...project, riskModel: STRICT_RISK_MODEL }, "max").checks.find((check) => check.id === "goal-coverage");
    expect(strict?.state).toBe("blocking");
    expect(strict?.refIds).toEqual([asset.threatScenarios[0].id]);
  });

  it("blocks a missing scenario link even when another link resolves and a claim supports the goal", () => {
    const goal = newGoal({ statement: "Maintain display timing", threatScenarioIds: ["display", "retired"] });
    const claim = newClaim({ goalId: goal.id, statement: "Timing reviewed", rationale: "Workshop observations" });
    const project = makeProject({ items: [makeAssessedScenarioItem("display")], assurance: { goals: [goal], claims: [claim] } });
    const check = () => assuranceReadiness(project, "max").checks.find(c => c.id === "goal-definition");
    expect(check()).toMatchObject({ state: "blocking", refIds: [goal.id], detail: expect.stringContaining("1 missing scenario link") });
    expect(reportReadiness(project, "max").checks.find(c => c.id === "assurance-case")?.sourceRefs).toContainEqual(
      { kind: "cybersecurityGoal", id: goal.id, label: goal.statement },
    );
    goal.threatScenarioIds = ["retired"];
    expect(check()?.state).toBe("blocking");
    goal.threatScenarioIds = ["display"];
    expect(check()?.state).toBe("passed");
  });

  it("blocks goal definition when a goal is incomplete, independent of coverage or claims", () => {
    const goal = newGoal({ statement: "", threatScenarioIds: [] });
    const claim = newClaim({
      goalId: goal.id,
      statement: "Bench testing confirms the behaviour.",
      rationale: "Verified against three firmware samples.",
    });
    const project = makeProject({ assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project, "max");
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
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project, "max");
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
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project, "max");
    const cal = readiness.checks.find((check) => check.id === "goal-cal");
    expect(cal?.state).toBe("passed");
    expect(readiness.score).toBe(100);
  });

  it("does not warn on goal-cal for a goal that is already incomplete — that gap belongs to goal-definition", () => {
    const goal = newGoal({ statement: "", threatScenarioIds: [], attackVector: "network" });
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [] } });
    const cal = assuranceReadiness(project, "max").checks.find((check) => check.id === "goal-cal");
    expect(cal?.state).toBe("passed");
  });

  it("does not warn on goal-cal once the goal has a CAL set", () => {
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"], attackVector: "network", cal: "CAL2" });
    const claim = newClaim({ goalId: goal.id, statement: "Bench testing confirms the behaviour.", rationale: "Verified against three firmware samples." });
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [claim] } });
    const readiness = assuranceReadiness(project, "max");
    const cal = readiness.checks.find((check) => check.id === "goal-cal");
    expect(cal?.state).toBe("passed");
    expect(readiness.score).toBe(100);
  });

  it("blocks claim coverage when a complete goal carries no claim", () => {
    // No attackVector set, so this goal can't trip the separate "goal-cal" warning
    // either (that check requires CAL determination to have started) -- this is
    // purely a claim-coverage test.
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [] } });
    const readiness = assuranceReadiness(project, "max");
    const claimCoverage = readiness.checks.find((check) => check.id === "goal-claim-coverage");
    expect(claimCoverage?.state).toBe("blocking");
    for (const check of readiness.checks.filter((c) => c.id !== "goal-claim-coverage")) {
      expect(check.state).toBe("passed");
    }
  });

  // Which claim statuses count as *support* for the goal they link to — the standards
  // judgment argued on `claimSupportsGoal` in assurance.ts. "goal-claim-coverage" is a
  // blocking publication gate on a document an OEM signs off, and it used to count every
  // claim carrying a `goalId` regardless of status: a goal whose only argument had been
  // explicitly *rejected* passed the check asserting it "carries at least one supporting
  // claim". Each status gets its own case, with the same goal and the same claim text, so
  // the only thing separating the expectations is the status itself.
  const supportedGoal = () => newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: ["thr_1"] });
  const supportingClaim = (goalId: string, status: CybersecurityClaim["status"]) => newClaim({
    goalId,
    status,
    statement: "Bench testing confirms unsigned firmware is rejected.",
    rationale: "Verified against three firmware samples.",
  });
  const claimCoverageOf = (project: Project) => assuranceReadiness(project, "max").checks.find((check) => check.id === "goal-claim-coverage");

  it("blocks claim coverage when a goal's only supporting claim was rejected", () => {
    const goal = supportedGoal();
    const project = makeProject({ assurance: { goals: [goal], claims: [supportingClaim(goal.id, "rejected")] } });
    const claimCoverage = claimCoverageOf(project);
    expect(claimCoverage?.state).toBe("blocking");
    // Named, not just counted: the workspace banner and the report both list these.
    expect(claimCoverage?.refIds).toEqual([goal.id]);
    expect(claimCoverage?.detail).toBe("1 cybersecurity goal has no supporting claim.");
  });

  it("does not block claim coverage when the supporting claim is accepted", () => {
    const goal = supportedGoal();
    const project = makeProject({ assurance: { goals: [goal], claims: [supportingClaim(goal.id, "accepted")] } });
    expect(claimCoverageOf(project)?.state).toBe("passed");
  });

  // Deliberate: this check asks whether a goal is argued at all, not whether the argument
  // has been signed off — acceptance is reported separately. Blocking on a draft would
  // also mean the fastest way to publish is to accept a claim.
  it("does not block claim coverage when the supporting claim is still a draft", () => {
    const goal = supportedGoal();
    const project = makeProject({ assurance: { goals: [goal], claims: [supportingClaim(goal.id, "draft")] } });
    expect(claimCoverageOf(project)?.state).toBe("passed");
  });

  it("a rejected claim does not cancel out a second, still-live claim on the same goal", () => {
    const goal = supportedGoal();
    const project = makeProject({
      assurance: { goals: [goal], claims: [supportingClaim(goal.id, "rejected"), supportingClaim(goal.id, "draft")] },
    });
    expect(claimCoverageOf(project)?.state).toBe("passed");
  });

  it("names only the goals left unsupported when one goal's claim was rejected and another's was not", () => {
    const rejectedOnly = supportedGoal();
    const stillSupported = newGoal({ statement: "The gateway shall rate-limit diagnostic sessions.", threatScenarioIds: ["thr_2"] });
    const project = makeProject({
      assurance: {
        goals: [rejectedOnly, stillSupported],
        claims: [supportingClaim(rejectedOnly.id, "rejected"), supportingClaim(stillSupported.id, "accepted")],
      },
    });
    expect(claimCoverageOf(project)?.refIds).toEqual([rejectedOnly.id]);
  });

  it("assuranceSummary counts a rejected-only goal as uncovered too — the metric strip cannot contradict the gate", () => {
    const goal = supportedGoal();
    const project = makeProject({ assurance: { goals: [goal], claims: [supportingClaim(goal.id, "rejected")] } });
    expect(assuranceSummary(project).goalsWithoutClaimCount).toBe(1);
    expect(assuranceSummary(project).rejectedClaimCount).toBe(1);
  });

  it("blocks claim definition when a claim has a blank rationale, independent of goal checks", () => {
    const claim = newClaim({ statement: "Bench testing confirms the behaviour.", rationale: "" });
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    const readiness = assuranceReadiness(project, "max");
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
    const readiness = assuranceReadiness(project, "max");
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
    const acceptance = assuranceReadiness(project, "max").checks.find((check) => check.id === "claim-acceptance");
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
    const readiness = assuranceReadiness(project, "max");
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
    const link = assuranceReadiness(project, "max").checks.find((check) => check.id === "claim-goal-link");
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
    const link = assuranceReadiness(project, "max").checks.find((check) => check.id === "claim-goal-link");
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
    const link = assuranceReadiness(project, "max").checks.find((check) => check.id === "claim-goal-link");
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
    const readiness = projectReadiness(fixture, "max");
    const step = readiness.steps.find((s) => s.id === "treatmentDecision");
    expect(step).toBeDefined();
    expect(typeof step?.progress).toBe("number");
    expect(typeof step?.complete).toBe("boolean");
  });

  it("reportClaims and reportReadiness still run against a pre-phase-3 project and return real content", () => {
    const fixture = loadPrePhase3Fixture();
    const claims = reportClaims(fixture, "max");
    const readiness = reportReadiness(fixture, "max");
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
          for (const path of threat.attackPaths) residualRisk(asset, path, "max");
        }
      }
    }
    treatmentSummary(fixture, "max");
    projectReadiness(fixture, "max");
    reportClaims(fixture, "max");
    reportReadiness(fixture, "max");

    // Full structural comparison against a snapshot taken before any call, not just a
    // check that `assurance` is still undefined — a mutating accessor could touch any
    // field, not only the one this task is centered on.
    expect(fixture).toEqual(before);
  });
});

/**
 * The `goal-coverage` publication gate moves with the feasibility method.
 *
 * `priorityThreats` uses the same acceptable-risk threshold as treatment decisions, and
 * `threatRisk` takes the configured method. A settings toggle may change the risk value,
 * but a medium risk of 3 is still above the accepted threshold and still needs coverage.
 *
 * That is intended: the gate should reflect the risk model the analysis is actually using.
 * It is pinned here because it was entirely unasserted (a review noted `assurance.test.ts`
 * contained zero occurrences of "average"), and because a publication gate that changes on
 * a settings toggle is exactly the kind of behaviour a future reader must find documented
 * rather than discover from a signed report.
 */
describe("goal-coverage responds to the feasibility method", () => {
  // Lopsided: max = 5, mean = 9/5 = 1.8 -> 2. Against impact 5 that is risk 5 vs risk 3
  // (RISK_MATRIX[1][4]). Both remain above the acceptable threshold of risk <= 2.
  const LOPSIDED = { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };

  function uncoveredHighRiskProject(): Project {
    return makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: LOPSIDED })] })],
        })],
      })],
    });
  }

  function coverageCheck(project: Project, method: "max" | "average") {
    const check = assuranceReadiness(project, method).checks.find((c) => c.id === "goal-coverage");
    if (!check) throw new Error("goal-coverage check missing");
    return check;
  }

  it("blocks under both methods while each result remains above the acceptable threshold", () => {
    const project = uncoveredHighRiskProject();
    expect(coverageCheck(project, "max").state).toBe("blocking");
    expect(coverageCheck(project, "average").state).toBe("blocking");
    // The refIds are what the report links a reader to, so pin that they follow too --
    // a gate that flipped state while still citing the threat would be worse than either.
    expect(coverageCheck(project, "max").refIds).toHaveLength(1);
    expect(coverageCheck(project, "average").refIds).toHaveLength(1);
  });
});
