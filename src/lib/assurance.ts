// TARA Agent — ISO/SAE 21434 cybersecurity goals (clause 9.4) and claims (clause 9.5)
//
// Distinct from mitigations: a mitigation is a control the model already has. A
// cybersecurity goal is a required property of the item ("the gateway shall reject
// unsigned firmware"). A cybersecurity claim is an argued assertion about the item,
// supported by evidence and rationale. This module may import from `engine.ts` freely;
// nothing in `engine.ts` may import from here (see the Phase 3 plan's constraint on not
// adding a second import cycle).
import { nowIso, threatRisk, uid } from "./engine";
import type {
  Asset, AssuranceState, CybersecurityClaim, CybersecurityClaimStatus, CybersecurityGoal, Project, ThreatScenario,
} from "./types";

/** Lazily resolves the assurance workspace state. Pure — never assigns to `project`. */
export function assuranceState(project: Project): AssuranceState {
  return {
    goals: project.assurance?.goals ?? [],
    claims: project.assurance?.claims ?? [],
    updatedAt: project.assurance?.updatedAt,
  };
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

/**
 * A claim cannot be `accepted` without a non-blank rationale — enforced here, in the
 * model, not only by the (later) UI. A caller that asks for `status: "accepted"` with
 * no real rationale gets back a claim held at "draft" instead.
 */
export function newClaim(partial: Partial<CybersecurityClaim> = {}): CybersecurityClaim {
  const rationale = partial.rationale ?? "";
  const requestedStatus: CybersecurityClaimStatus = partial.status ?? "draft";
  const status: CybersecurityClaimStatus = requestedStatus === "accepted" && rationale.trim().length === 0
    ? "draft"
    : requestedStatus;
  return {
    id: partial.id ?? uid("claim"),
    statement: partial.statement ?? "",
    goalId: partial.goalId,
    rationale,
    status,
    decidedBy: partial.decidedBy,
    decidedAt: partial.decidedAt,
  };
}

export interface ClaimAcceptanceResult {
  claim: CybersecurityClaim;
  accepted: boolean;
  reason?: string;
}

/**
 * The actual acceptance guard. `newClaim`'s downgrade only holds at construction time —
 * once a claim exists, the app changes its status through `mutateProject`, not through
 * `newClaim` again, so nothing on that path stops `claim.status = "accepted"` on a claim
 * with no rationale. `acceptClaim` is the guard that sits where acceptance actually
 * happens: it refuses to accept a claim with a blank or whitespace-only rationale and
 * reports why, instead of silently doing nothing.
 */
export function acceptClaim(claim: CybersecurityClaim, decidedBy?: string): ClaimAcceptanceResult {
  if (claim.rationale.trim().length === 0) {
    return {
      claim,
      accepted: false,
      reason: "A cybersecurity claim cannot be accepted without a rationale.",
    };
  }
  return {
    claim: {
      ...claim,
      status: "accepted",
      decidedBy: decidedBy ?? claim.decidedBy,
      decidedAt: nowIso(),
    },
    accepted: true,
  };
}

/** A goal is complete once it has a real statement and covers at least one threat scenario. */
export function goalComplete(goal: CybersecurityGoal): boolean {
  return goal.statement.trim().length > 0 && goal.threatScenarioIds.length > 0;
}

/** A claim is complete once it has a real statement and a real rationale. */
export function claimComplete(claim: CybersecurityClaim): boolean {
  return claim.statement.trim().length > 0 && claim.rationale.trim().length > 0;
}

interface RatedThreat {
  asset: Asset;
  threat: ThreatScenario;
}

/** Threat scenarios rated high (4) or critical (5), mirroring `RISK_LABELS`. */
function priorityThreats(project: Project): RatedThreat[] {
  const out: RatedThreat[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        if (threatRisk(asset, threat) >= 4) out.push({ asset, threat });
      }
    }
  }
  return out;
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
 * Integrity checks: every high or critical threat scenario must be covered by a
 * cybersecurity goal ("goal-coverage"), every cybersecurity goal must carry at least
 * one supporting claim ("goal-claim-coverage"), and every claim that links to a goal
 * must link to one that still exists ("claim-goal-link").
 */
export function assuranceReadiness(project: Project): AssuranceReadiness {
  const state = assuranceState(project);

  const priority = priorityThreats(project);
  const coveredThreatIds = new Set(state.goals.flatMap((goal) => goal.threatScenarioIds));
  const uncoveredThreats = priority.filter(({ threat }) => !coveredThreatIds.has(threat.id));

  const incompleteGoals = state.goals.filter((goal) => !goalComplete(goal));

  // CAL is deliberately never auto-written (see the doc comments on `calOf` and
  // `CAL_TABLE` in treatment.ts) -- an engineer must set it explicitly, so a goal can be
  // fully complete by `goalComplete`'s own definition (statement + linked threat) and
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
  // which writes a value straight from `CAL_TABLE` -- transcribed, and by that table's own
  // doc comment NOT verified against the standard text. A wide trigger would create soft
  // pressure to clear the warning by accepting an unverified value. Scoping to "started,
  // not finished" keeps the same signal (a goal an engineer is actively determining CAL
  // for, left half done) without dinging -- or nudging toward an unverified table -- a
  // team that deliberately hasn't started CAL on a goal at all.
  const goalsMissingCal = state.goals.filter((goal) => goalComplete(goal) && !!goal.attackVector && !goal.cal);

  const claimedGoalIds = new Set(
    state.claims.map((claim) => claim.goalId).filter((id): id is string => !!id),
  );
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

  const checks: AssuranceReadinessCheck[] = [
    {
      id: "goal-coverage",
      label: "Cybersecurity goal coverage",
      detail: uncoveredThreats.length
        ? `${uncoveredThreats.length} high or critical threat scenario${uncoveredThreats.length === 1 ? " has" : "s have"} no cybersecurity goal.`
        : "Every high or critical threat scenario is covered by a cybersecurity goal.",
      state: uncoveredThreats.length ? "blocking" : "passed",
      refIds: uncoveredThreats.map(({ threat }) => threat.id),
    },
    {
      id: "goal-definition",
      label: "Goal definition completeness",
      detail: incompleteGoals.length
        ? `${incompleteGoals.length} cybersecurity goal${incompleteGoals.length === 1 ? " needs" : "s need"} a statement and at least one linked threat scenario.`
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
  const score = Math.round(((passed + warnings * 0.5) / checks.length) * 100);
  return { score, passed, warnings, blockers, checks };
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
  const claimedGoalIds = new Set(
    state.claims.map((claim) => claim.goalId).filter((id): id is string => !!id),
  );
  return {
    goalCount: state.goals.length,
    claimCount: state.claims.length,
    acceptedClaimCount: state.claims.filter((claim) => claim.status === "accepted").length,
    draftClaimCount: state.claims.filter((claim) => claim.status === "draft").length,
    rejectedClaimCount: state.claims.filter((claim) => claim.status === "rejected").length,
    goalsWithoutClaimCount: state.goals.filter((goal) => !claimedGoalIds.has(goal.id)).length,
  };
}
