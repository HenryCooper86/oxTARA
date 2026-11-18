// oxTARA — ISO/SAE 21434 cybersecurity goals (clause 9.4) and claims (clause 9.5)
//
// Distinct from mitigations: a mitigation is a control the model already has. A
// cybersecurity goal is a required property of the item ("the gateway shall reject
// unsigned firmware"). A cybersecurity claim is an argued assertion about the item,
// supported by evidence and rationale. This module may import from `engine.ts` freely;
// nothing in `engine.ts` may import from here (see the Phase 3 plan's constraint on not
// adding a second import cycle).
import { attackPathRisk, isRiskAcceptable, nowIso, uid } from "./engine";
import { recordRef } from "./record-refs";
import { riskModelOf } from "./risk-model";
import { pendingTreatmentNote, treatmentComplete } from "./treatment";
import { feasibilityMethodOf } from "./feasibility-method";
// Search uses assuranceState to read older imports. Keep the reverse dependency type-only.
import type { SearchHit } from "./search";
import type {
  AssuranceState, CybersecurityClaim, CybersecurityGoal, Project,
  FeasibilityMethod,
} from "./types";

/**
 * Repairs a stored goal's *shape* — never its identity.
 *
 * `CybersecurityGoal` declares `statement`, `securityProperties` and `threatScenarioIds`
 * as required, and every goal this module builds (`newGoal`) has all three. A *stored*
 * project is JSON, though: one hand-edited, written by an older build, or produced by any
 * path that never went through `newGoal` can be missing any of them. TypeScript still
 * believes they are present, so the first reader that trusts the type crashes on real
 * data — `goal.securityProperties.includes(sp)` in GoalsPanel's security-property toggles
 * throws a TypeError and takes the whole Assurance view down to its error boundary, on a
 * project file that opens fine everywhere else in the app.
 *
 * `id` and `createdAt` are deliberately left alone: a missing id degrades selection, but
 * inventing one here would mint a fresh identity on every render and silently detach the
 * record from anything that references it. Repairing shape is safe; repairing identity is
 * not this function's call to make.
 *
 * A well-formed goal is returned *by reference*, not copied — `assuranceState` runs on
 * every render of both assurance panels, and the common case should add no object churn.
 */
function normalizeGoal(goal: CybersecurityGoal): CybersecurityGoal {
  if (
    typeof goal.statement === "string"
    && Array.isArray(goal.securityProperties)
    && Array.isArray(goal.threatScenarioIds)
  ) return goal;
  return {
    ...goal,
    statement: typeof goal.statement === "string" ? goal.statement : "",
    securityProperties: Array.isArray(goal.securityProperties) ? goal.securityProperties : [],
    threatScenarioIds: Array.isArray(goal.threatScenarioIds) ? goal.threatScenarioIds : [],
  };
}

/**
 * The claim-side counterpart to `normalizeGoal`, same reasoning. `statement` and
 * `rationale` are `.trim()`-ed by `claimComplete`, by the "claim-acceptance" backstop
 * below and by both panels; a missing `status` is worse than a crash — it is silent, and
 * it would fall through `claimSupportsGoal`'s status filter as *supporting* a goal. It
 * normalizes to "draft", the same status `newClaim` gives a claim nobody has decided on.
 */
function normalizeClaim(claim: CybersecurityClaim): CybersecurityClaim {
  if (
    typeof claim.statement === "string"
    && typeof claim.rationale === "string"
    && typeof claim.status === "string"
  ) return claim;
  return {
    ...claim,
    statement: typeof claim.statement === "string" ? claim.statement : "",
    rationale: typeof claim.rationale === "string" ? claim.rationale : "",
    status: typeof claim.status === "string" ? claim.status : "draft",
  };
}

/**
 * Lazily resolves the assurance workspace state, normalizing what it hands back (see
 * `normalizeGoal`). Pure — never assigns to `project`.
 *
 * Every reader in the app goes through this one accessor — both panels, the readiness
 * gate, the summary and the report — so normalizing here covers all of them at once. It
 * also repairs the file for good the next time anything is edited, because both panels'
 * `mutateAssurance` writes `p.assurance = assuranceState(p)` before applying their change.
 */
export function assuranceState(project: Project): AssuranceState {
  const stored = project.assurance;
  return {
    goals: (Array.isArray(stored?.goals) ? stored.goals : []).map(normalizeGoal),
    claims: (Array.isArray(stored?.claims) ? stored.claims : []).map(normalizeClaim),
    updatedAt: stored?.updatedAt,
  };
}

/** Kinds handled by the goals and claims panels, including uncovered threat citations. */
export type AssurancePanelKind = "goal" | "claim" | "threat";

/**
 * Whether the panel showing `panel` records should be the one to consume a pending
 * search selection — the guard that keeps the two assurance panels from stealing each
 * other's search hits.
 *
 * `consumePendingSelection` (store.tsx) is read-and-*clear*: whoever calls it first wins
 * the hit and everyone else gets `null`. Both panels used to call it unconditionally and
 * throw away a hit of the wrong kind — which is fine for a top-level view, whose losing
 * sibling has fully unmounted before the winner's effect runs, but wrong for these two:
 * a search started from the Claims tab commits with ClaimsPanel *still mounted*, and
 * React flushes effects child-first, so ClaimsPanel's effect ran before Assurance.tsx's
 * parent effect could switch `tab` to "goals". The claim panel consumed the goal hit,
 * discarded it, and left nothing for GoalsPanel to find when it mounted a moment later —
 * so GoalsPanel's reconcile effect fell back to `goals[0]` and opened the *wrong goal*
 * in the editor. Not a crash, not a blank screen: a plausible wrong record, in an editor
 * whose writes land in an ISO/SAE 21434 clause 9.4/9.5 record an OEM signs off.
 *
 * So: consume only a hit that is actually this panel's. A hit of the other kind is left
 * pending for the panel that is about to mount, and a hit belonging to some other view
 * entirely (never routed here today, but nothing stops it) is left for that view rather
 * than silently destroyed. `null` — nothing pending, including this effect's own echo
 * once the value has just been cleared back to null — is nothing to consume either.
 */
export function shouldConsumeAssuranceSelection(hit: SearchHit | null, panel: AssurancePanelKind): boolean {
  return hit?.kind === panel && (panel !== "threat" || hit.view === "assurance");
}

/**
 * The whole body of GoalsPanel's and ClaimsPanel's pending-selection effect, shared so
 * the two cannot drift apart again — they carried the same three lines and therefore the
 * same bug. Returns the record id the panel should select, or `null` for "do nothing".
 *
 * `hit` is the panel's render-time read of `app.pendingSelection` (what the guard
 * decides on); `consume` is the store's read-and-clear. They can disagree by one tick —
 * an effect body re-invoked against a stale closure (React StrictMode's dev-only double
 * invoke) sees the old `hit` while the store's ref is already cleared — so the kind is
 * re-checked on what `consume` actually returned, not assumed from `hit`.
 */
export function consumeAssuranceSelection(
  hit: SearchHit | null,
  panel: AssurancePanelKind,
  consume: () => SearchHit | null,
): string | null {
  if (!shouldConsumeAssuranceSelection(hit, panel)) return null;
  const pending = consume();
  return pending && shouldConsumeAssuranceSelection(pending, panel) ? pending.id : null;
}

export function newGoal(partial: Partial<CybersecurityGoal> = {}): CybersecurityGoal {
  return {
    id: partial.id ?? uid("goal"),
    statement: partial.statement ?? "",
    securityProperties: partial.securityProperties ?? [],
    threatScenarioIds: partial.threatScenarioIds ?? [],
    cal: partial.cal,
    attackVector: partial.attackVector,
    owner: partial.owner,
    createdAt: partial.createdAt ?? nowIso(),
  };
}

export function claimAcceptanceProblem(statement: string, rationale: string): string | undefined {
  if (!statement.trim()) return "Enter a statement before accepting this claim.";
  if (!rationale.trim()) return "Enter a rationale before accepting this claim.";
}

export function newClaim(partial: Partial<CybersecurityClaim> = {}): CybersecurityClaim {
  const { statement = "", rationale = "", status = "draft" } = partial;
  return {
    ...partial,
    id: partial.id ?? uid("claim"),
    statement,
    rationale,
    status: status === "accepted" && claimAcceptanceProblem(statement, rationale) ? "draft" : status,
  };
}

/** Keep each superseded decision together with the exact text and goal link it covered. */
export function returnClaimToDraft(claim: CybersecurityClaim): CybersecurityClaim {
  if (claim.status === "draft") return claim;
  const { statement, rationale, goalId, decidedBy, decidedAt, status } = claim;
  return {
    ...claim,
    decisionHistory: [...(claim.decisionHistory ?? []), { statement, rationale, goalId, status, decidedBy, decidedAt }],
    status: "draft",
    decidedBy: undefined,
    decidedAt: undefined,
  };
}

export interface ClaimAcceptanceResult {
  claim: CybersecurityClaim;
  accepted: boolean;
  reason?: string;
}

export function acceptClaim(claim: CybersecurityClaim, decidedBy?: string): ClaimAcceptanceResult {
  const reason = claim.status === "rejected"
    ? "Return this claim to draft before recording another decision."
    : claimAcceptanceProblem(claim.statement, claim.rationale);
  if (reason) return { claim, accepted: false, reason };
  if (claim.status === "accepted") return { claim, accepted: true };
  const accepted: CybersecurityClaim = {
    ...claim, status: "accepted", decidedBy: (decidedBy ?? claim.decidedBy)?.trim() || undefined, decidedAt: nowIso(),
  };
  return { claim: accepted, accepted: true };
}

/**
 * Whether a claim counts as *support* for the goal it links to — the filter behind the
 * blocking "goal-claim-coverage" gate and the `goalsWithoutClaimCount` the workspace
 * metric strip and the report narrative both show. This is a standards judgment, not a
 * mechanical filter, so each status is argued:
 *
 *  - `rejected` does **not** support. This is the case that matters. A rejected claim is
 *    an argument an engineer examined and explicitly found not to hold; counting it is
 *    the exact opposite of what the gate asserts ("every cybersecurity goal carries at
 *    least one supporting claim"), and it let a goal whose only argument was refuted
 *    pass a *blocking* publication gate on a document an OEM signs off. A false negative
 *    in a gate that exists to catch precisely that gap.
 *  - `accepted` supports. Uncontroversial: the argument was made and signed off.
 *  - `draft` supports, deliberately. The question this check asks is "is this goal
 *    argued at all", not "has the argument been signed off" — those are two different
 *    dimensions, and the second one is already surfaced separately and prominently
 *    (`acceptedClaimCount`, the "Claims accepted n/m" metric, and the report's own claim
 *    table). Folding them together would make every goal whose claim is still being
 *    written read as *unsupported* rather than *undecided*, which is a different and
 *    false statement about the case; and because the gate is blocking, it would put
 *    steady pressure on an engineer to accept a claim in order to publish — the same
 *    "clear the gate by rubber-stamping" failure mode `goalsMissingCal`'s narrowing
 *    below exists to avoid. A claim that is still a draft *and* substantively empty is
 *    already caught by the separate blocking "claim-definition" check.
 *
 * A claim with no `goalId` supports nothing: it never claimed to.
 */
export function claimSupportsGoal(claim: CybersecurityClaim): boolean {
  return claim.status !== "rejected";
}

/** The set of goal ids that at least one supporting claim (see `claimSupportsGoal`) links to. */
function supportedGoalIds(claims: CybersecurityClaim[]): Set<string> {
  const ids = new Set<string>();
  for (const claim of claims) {
    const goalId = claim.goalId;
    if (goalId && claimSupportsGoal(claim)) ids.add(goalId);
  }
  return ids;
}

export function goalThreatTrace(goal: CybersecurityGoal, labels: ReadonlyMap<string, string>) {
  const ids = [...new Set(goal.threatScenarioIds)];
  const links = ids.map(id => ({ id, label: labels.get(id) ?? `Missing scenario · ${id}`, missing: !labels.has(id) }));
  const missingIds = links.filter(link => link.missing).map(link => link.id);
  const linkedCount = ids.length - missingIds.length;
  return {
    links,
    missingIds,
    summary: `${linkedCount} threat scenario${linkedCount === 1 ? "" : "s"} linked${missingIds.length ? ` · ${missingIds.length} missing` : ""}`,
    complete: !!goal.statement.trim() && linkedCount > 0 && !missingIds.length,
  };
}

/** Resolve stored IDs against live scenarios, retaining missing IDs for repair and export. */
export function goalsWithThreatTrace(project: Project, goals: CybersecurityGoal[]) {
  const labels = new Map<string, string>();
  if (goals.length) {
    for (const item of project.items) {
      for (const asset of item.assets) {
        for (const threat of asset.threatScenarios) {
          labels.set(threat.id, `${recordRef(project, threat.id) ?? threat.id} · ${threat.title.trim() || "Untitled scenario"}`);
        }
      }
    }
  }
  return goals.map(goal => ({ ...goal, trace: goalThreatTrace(goal, labels) }));
}

/** A claim is complete once it has a real statement and a real rationale. */
export function claimComplete(claim: CybersecurityClaim): boolean {
  return claim.statement.trim().length > 0 && claim.rationale.trim().length > 0;
}

/** Threats with a rated path over the project threshold and no linked cybersecurity goal. */
export function uncoveredGoalThreatIds(project: Project, method: FeasibilityMethod, goals = assuranceState(project).goals): string[] {
  method = feasibilityMethodOf(project, method);
  const covered = new Set(goals.flatMap(goal => goal.threatScenarioIds));
  const model = riskModelOf(project);
  const uncovered: string[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        if (covered.has(threat.id)) continue;
        const aboveThreshold = threat.attackPaths.some(path => {
          const risk = attackPathRisk(asset, path, method, model);
          return risk !== null && !isRiskAcceptable(risk, model);
        });
        if (aboveThreshold) uncovered.push(threat.id);
      }
    }
  }
  return uncovered;
}

export interface AssuranceReadinessCheck {
  id: string;
  label: string;
  detail: string;
  state: "passed" | "warning" | "blocking";
  // Named `refIds`, not `eventIds` (contrast `SafetyReadinessCheck` in safety.ts): an
  // assurance check's failing records can be threat scenarios, cybersecurity goals, or
  // claims depending on the check, whereas every safety check refers only to hazardous
  // events. The generic name reflects that mixed reference space, not an inconsistency.
  refIds: string[];
}

export interface AssuranceReadiness {
  /** False until the case contains at least one cybersecurity goal or claim. */
  started: boolean;
  score: number;
  passed: number;
  warnings: number;
  blockers: number;
  checks: AssuranceReadinessCheck[];
}

/**
 * Readiness gate for the assurance workspace. Each check is evaluated independently —
 * mirrors `safetyReadiness`'s shape (`safety.ts`), including its two-tier severity: most
 * checks here are blocking, but "goal-cal" is advisory ("warning"), same as
 * safetyReadiness's own "goal-integrity" and "cyber-interface" checks.
 *
 * Integrity checks: every threat scenario above the acceptable-risk threshold must be
 * covered by a cybersecurity goal ("goal-coverage"), every required attack path must
 * carry a treatment decision ("treatment-decisions"), every cybersecurity goal must
 * carry at least one supporting claim ("goal-claim-coverage"), and every claim that
 * links to a goal must link to one that still exists ("claim-goal-link").
 */
export function assuranceReadiness(project: Project, method: FeasibilityMethod): AssuranceReadiness {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const model = riskModelOf(project);
  const state = assuranceState(project);
  const started = state.goals.length > 0 || state.claims.length > 0;

  const uncoveredThreatIds = uncoveredGoalThreatIds(project, method, state.goals);

  const goals = goalsWithThreatTrace(project, state.goals);
  const incompleteGoals = goals.filter(goal => !goal.trace.complete);
  const missingLinkCount = incompleteGoals.reduce((sum, goal) => sum + goal.trace.missingIds.length, 0);

  // CAL is deliberately never auto-written (see the doc comments on `calOf` and
  // `CAL_TABLE` in treatment.ts) -- an engineer must set it explicitly, so a goal can be
  // complete with a statement and intact scenario links and
  // still have no CAL. That gap doesn't belong in "goal-definition" (which gates the
  // structural minimum every goal needs) and it isn't an integrity failure like a
  // severed link -- it's a workflow step still open on an otherwise-usable goal, which
  // is exactly what the "warning" tier (mirroring safetyReadiness's "goal-integrity") is
  // for. Only checked once a goal already clears "goal-definition", so the two checks
  // never both fire for the same missing statement.
  //
  // Narrowed to goals where CAL determination has *started* -- `attackVector` chosen --
  // but not finished, rather than every goal with no CAL at all. Two reasons: no existing
  // project sets a CAL, so the wider trigger would warn on every project unconditionally,
  // which is signal for nobody; and the fastest in-app remedy is "Accept suggestion",
  // which writes a value straight from `CAL_TABLE` -- the standard's Annex E example,
  // verified but informative, so choosing a CAL is still an engineering decision about the
  // goal's attack vector, not a lookup to rubber-stamp. A wide trigger would create soft
  // pressure to clear the warning by accepting the suggestion without that decision.
  // Scoping to "started, not finished" keeps the same signal (a goal an engineer is actively
  // determining CAL for, left half done) without dinging a team that deliberately hasn't
  // started CAL on a goal at all.
  const goalsMissingCal = goals.filter((goal) => goal.trace.complete && !!goal.attackVector && !goal.cal);

  const claimedGoalIds = supportedGoalIds(state.claims);
  const goalsWithoutClaim = state.goals.filter((goal) => !claimedGoalIds.has(goal.id));

  const incompleteClaims = state.claims.filter((claim) => !claimComplete(claim));

  // A claim reaching "accepted" without a rationale is not incomplete drafting — it is
  // an unjustified acceptance already sitting in a document an OEM signs off on. It
  // should never happen through `newClaim` or `acceptClaim`, but data can reach this
  // state by other paths (a direct mutation, an imported project). This check is the
  // backstop: distinct from "claim-definition" so an auditor can tell "still being
  // written" apart from "was accepted without justification".
  const unjustifiedAccepted = state.claims.filter(
    (claim) => claim.status === "accepted" && claim.rationale.trim().length === 0,
  );

  // `claim.goalId` records a link the engineer deliberately made. Nothing in this
  // module walks that link back when the goal it points at is deleted — deleting a
  // goal does not touch any claim that referenced it — so a claim can end up carrying
  // a `goalId` that resolves to nothing: a severed trace. That is not the same gap as
  // "no goal linked" (a claim that never claimed a link at all, which this check
  // correctly leaves alone) and it is not caught by "claim-definition" (a claim can
  // have a real statement and rationale and still point at a deleted goal). Left
  // undetected, the UI's "Missing goal (deleted)" label sits next to a case that still
  // reads as fully passing.
  const goalIds = new Set(state.goals.map((goal) => goal.id));
  const severedClaims = state.claims.filter(
    (claim) => !!claim.goalId && !goalIds.has(claim.goalId),
  );

  const undecidedTreatmentPathIds: string[] = [];
  let treatmentRequired = 0;
  let hasThreats = false;
  let incompleteRisk = false;
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        hasThreats = true;
        if (!threat.attackPaths.length) incompleteRisk = true;
        for (const path of threat.attackPaths) {
          const initialRisk = attackPathRisk(asset, path, method, model);
          if (initialRisk === null) { incompleteRisk = true; continue; }
          if (isRiskAcceptable(initialRisk, model)) continue;
          treatmentRequired++;
          if (!treatmentComplete(path)) undecidedTreatmentPathIds.push(path.id);
        }
      }
    }
  }

  const pendingTreatment = incompleteRisk ? pendingTreatmentNote(hasThreats, true) : "";
  const checks: AssuranceReadinessCheck[] = [
    {
      id: "case-started",
      label: "Assurance case started",
      detail: started
        ? `${state.goals.length} cybersecurity goal${state.goals.length === 1 ? "" : "s"} and ${state.claims.length} claim${state.claims.length === 1 ? "" : "s"} are recorded.`
        : "Define at least one cybersecurity goal or claim before treating this assurance case as ready.",
      state: started ? "passed" : "warning",
      refIds: [],
    },
    {
      id: "goal-coverage",
      label: "Cybersecurity goal coverage",
      detail: uncoveredThreatIds.length
        ? `${uncoveredThreatIds.length} threat scenario${uncoveredThreatIds.length === 1 ? " above" : "s above"} the acceptable-risk threshold ${uncoveredThreatIds.length === 1 ? "has" : "have"} no cybersecurity goal.`
        : "Every threat scenario above the acceptable-risk threshold is covered by a cybersecurity goal.",
      state: uncoveredThreatIds.length ? "blocking" : "passed",
      refIds: uncoveredThreatIds,
    },
    {
      id: "treatment-decisions",
      label: "Risk-treatment decisions",
      detail: treatmentRequired === 0
        ? pendingTreatment || (hasThreats ? "No attack path exceeds the acceptable-risk threshold; no treatment decision is required." : "No threat scenarios are recorded for this check.")
        : undecidedTreatmentPathIds.length
          ? `${undecidedTreatmentPathIds.length} of ${treatmentRequired} attack path${treatmentRequired === 1 ? "" : "s"} above the acceptable-risk threshold ${undecidedTreatmentPathIds.length === 1 ? "needs" : "need"} an avoid, reduce, share or retain decision with rationale.`
          : `Every attack path above the acceptable-risk threshold (${treatmentRequired}) carries a treatment decision with rationale.${pendingTreatment ? ` ${pendingTreatment}` : ""}`,
      state: undecidedTreatmentPathIds.length ? "blocking" : pendingTreatment ? "warning" : "passed",
      refIds: undecidedTreatmentPathIds,
    },
    {
      id: "goal-definition",
      label: "Goal definition completeness",
      detail: incompleteGoals.length
        ? `${incompleteGoals.length} cybersecurity goal${incompleteGoals.length === 1 ? " needs" : "s need"} a statement and links to existing threat scenarios.${missingLinkCount ? ` Review ${missingLinkCount} missing scenario link${missingLinkCount === 1 ? "" : "s"}.` : ""}`
        : "Every cybersecurity goal has a statement and at least one linked threat scenario.",
      state: incompleteGoals.length ? "blocking" : "passed",
      refIds: incompleteGoals.map((goal) => goal.id),
    },
    {
      id: "goal-cal",
      label: "CAL determination",
      detail: goalsMissingCal.length
        ? `${goalsMissingCal.length} cybersecurity goal${goalsMissingCal.length === 1 ? " has" : "s have"} an attack vector chosen for CAL determination but no CAL set yet.`
        : "Every cybersecurity goal with an attack vector chosen has a CAL set.",
      state: goalsMissingCal.length ? "warning" : "passed",
      refIds: goalsMissingCal.map((goal) => goal.id),
    },
    {
      id: "goal-claim-coverage",
      label: "Claim coverage",
      detail: goalsWithoutClaim.length
        ? `${goalsWithoutClaim.length} cybersecurity goal${goalsWithoutClaim.length === 1 ? " has" : "s have"} no supporting claim.`
        : "Every cybersecurity goal carries at least one supporting claim.",
      state: goalsWithoutClaim.length ? "blocking" : "passed",
      refIds: goalsWithoutClaim.map((goal) => goal.id),
    },
    {
      id: "claim-definition",
      label: "Claim definition completeness",
      detail: incompleteClaims.length
        ? `${incompleteClaims.length} cybersecurity claim${incompleteClaims.length === 1 ? " needs" : "s need"} a statement and a rationale.`
        : "Every cybersecurity claim has a statement and a rationale.",
      state: incompleteClaims.length ? "blocking" : "passed",
      refIds: incompleteClaims.map((claim) => claim.id),
    },
    {
      id: "claim-acceptance",
      label: "Accepted-claim justification",
      detail: unjustifiedAccepted.length
        ? `${unjustifiedAccepted.length} accepted claim${unjustifiedAccepted.length === 1 ? " has" : "s have"} no rationale — an unjustified acceptance.`
        : "Every accepted cybersecurity claim carries a rationale.",
      state: unjustifiedAccepted.length ? "blocking" : "passed",
      refIds: unjustifiedAccepted.map((claim) => claim.id),
    },
    {
      // A severed trace is not incomplete drafting: the engineer created the link, and
      // it broke without anyone deciding to break it. That is closer to the integrity
      // failure "claim-acceptance" backstops than to the completeness gaps
      // "claim-definition" checks, so this is blocking like both of those, not a
      // warning.
      id: "claim-goal-link",
      label: "Claim-goal link integrity",
      detail: severedClaims.length
        ? `${severedClaims.length} cybersecurity claim${severedClaims.length === 1 ? " links" : "s link"} to a cybersecurity goal that no longer exists.`
        : "Every cybersecurity claim's goal link resolves to a goal that still exists.",
      state: severedClaims.length ? "blocking" : "passed",
      refIds: severedClaims.map((claim) => claim.id),
    },
  ];

  const blockers = checks.filter((check) => check.state === "blocking").length;
  const warnings = checks.filter((check) => check.state === "warning").length;
  const passed = checks.filter((check) => check.state === "passed").length;
  const score = started ? Math.round(((passed + warnings * 0.5) / checks.length) * 100) : 0;
  return { started, score, passed, warnings, blockers, checks };
}

export interface AssuranceSummary {
  goalCount: number;
  claimCount: number;
  acceptedClaimCount: number;
  draftClaimCount: number;
  rejectedClaimCount: number;
  goalsWithoutClaimCount: number;
}

export function assuranceSummary(project: Project): AssuranceSummary {
  const state = assuranceState(project);
  // Same `claimSupportsGoal` filter the "goal-claim-coverage" gate uses, on purpose: the
  // "Goals w/o claim" metric sits inches from that gate's own check row in the workspace,
  // and the report's executive narrative states both. Two different definitions of
  // "supported" would put a contradiction on the same screen and in the same document.
  const claimedGoalIds = supportedGoalIds(state.claims);
  return {
    goalCount: state.goals.length,
    claimCount: state.claims.length,
    acceptedClaimCount: state.claims.filter((claim) => claim.status === "accepted").length,
    draftClaimCount: state.claims.filter((claim) => claim.status === "draft").length,
    rejectedClaimCount: state.claims.filter((claim) => claim.status === "rejected").length,
    goalsWithoutClaimCount: state.goals.filter((goal) => !claimedGoalIds.has(goal.id)).length,
  };
}
