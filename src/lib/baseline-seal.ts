// oxTARA — seal a baseline from the Changes tab.
//
// The Changes tab used to send people to Governance to add a local owner and seal a baseline
// before any comparison was possible. This composes the SAME governance functions Governance
// itself uses (genesis, first owner, baseline seal), so permissions, audit entries and
// verification are identical whichever screen the baseline is sealed from.
import type { Project } from "./types";
import {
  GOVERNANCE_ROLE_LABELS,
  addGovernanceMember,
  createProjectBaseline,
  ensureProjectGovernance,
  governanceMemberCan,
} from "./governance";

/** One plain definition, shared by Governance and the Changes tab so the wording cannot drift. */
export const BASELINE_EXPLANATION = "A baseline is a fixed, tamper-evident copy of the assessment to compare later changes against. It can't be edited or deleted.";

export type BaselineSealAccess =
  | { kind: "ready" }
  /** No roster yet: sealing first creates the local owner, exactly as Governance's first run does. */
  | { kind: "needsOwner" }
  /** A roster exists but the active identity cannot seal; Governance is where roles are changed. */
  | { kind: "denied"; reason: string };

export function baselineSealAccess(project: Project): BaselineSealAccess {
  const governance = project.governance;
  if (!governance || governance.members.length === 0) return { kind: "needsOwner" };
  if (governanceMemberCan(governance, governance.activeMemberId, "createBaselines")) return { kind: "ready" };
  const active = governance.members.find((member) => member.id === governance.activeMemberId && member.active);
  return {
    kind: "denied",
    reason: active
      ? `The active role, ${active.name} (${GOVERNANCE_ROLE_LABELS[active.role]}), cannot seal baselines.`
      : "No active governance identity is selected, so no one can seal baselines yet.",
  };
}

export function defaultBaselineName(existingCount: number, now = new Date()): string {
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(now);
  return `Baseline ${existingCount + 1} · ${date}`;
}

/**
 * Ensure the governance ledger and (if the roster is empty) a local owner, then seal a baseline.
 * Throws the same errors Governance would (blank name, missing permission). Pure: callers commit
 * the result through `commitGovernance` so it is validated as one governance transition.
 */
export function sealBaselineFromChanges(
  project: Project,
  input: { name: string; ownerName?: string },
  occurredAt = new Date().toISOString(),
): Project {
  let next = ensureProjectGovernance(project, occurredAt);
  if (next.governance!.members.length === 0) {
    const ownerName = input.ownerName?.trim();
    if (!ownerName) throw new Error("Your name is required to set up the local project owner.");
    next = addGovernanceMember(next, { name: ownerName, role: "owner" }, undefined, occurredAt);
  }
  // Same actor Governance passes: the roster's active identity (the first owner is selected on creation).
  return createProjectBaseline(next, { name: input.name }, next.governance!.activeMemberId, occurredAt);
}
