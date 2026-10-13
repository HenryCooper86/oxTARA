// oxTARA — the project's readiness policy: what makes a threat count as treated.
//
// One definition, read by the analysis pulse (engine.projectReadiness), the report's
// priority rows and readiness gate (reporting.ts) and the report prose, so switching the
// policy moves every surface together. Absent on a project means today's rule.
import { activeControls, controlsOf, type ResolvedControl } from "./controls";
import { controlEvidenceSummary } from "./control-evidence";
import type { Project, ReadinessPolicy, ThreatScenario, TreatmentPolicy } from "./types";

export const TREATMENT_POLICIES: readonly TreatmentPolicy[] = ["active", "verified"];

export const READINESS_POLICY_LABELS: Record<TreatmentPolicy, string> = {
  active: "Any active control",
  verified: "A verified control with passing evidence",
};

export const DEFAULT_READINESS_POLICY: ReadinessPolicy = Object.freeze<ReadinessPolicy>({ treatment: "active" });

export function isTreatmentPolicy(value: unknown): value is TreatmentPolicy {
  return typeof value === "string" && (TREATMENT_POLICIES as readonly string[]).includes(value);
}

/** The stored policy when valid, else the frozen default singleton. */
export function readinessPolicyOf(project: Pick<Project, "readinessPolicy"> | null | undefined): ReadinessPolicy {
  const policy = project?.readinessPolicy;
  return policy && isTreatmentPolicy(policy.treatment) ? policy : DEFAULT_READINESS_POLICY;
}

export function isDefaultReadinessPolicy(policy: ReadinessPolicy): boolean {
  return policy.treatment === DEFAULT_READINESS_POLICY.treatment;
}

/**
 * The linked controls that count as treating `threat` under `policy`. `active`: every
 * non-rejected control. `verified`: only a verified control whose latest sealed evidence
 * record passed — a status click alone never clears the strict gate.
 */
export function treatingControls(project: Project, threat: ThreatScenario, policy: ReadinessPolicy = DEFAULT_READINESS_POLICY): ResolvedControl[] {
  if (policy.treatment === "active") return activeControls(project, threat);
  return controlsOf(project, threat).filter(({ control }) => {
    if (control.status !== "verified") return false;
    const evidence = controlEvidenceSummary(project, control.id);
    return !evidence.invalid && evidence.latest?.outcome === "passed";
  });
}

export function isTreated(project: Project, threat: ThreatScenario, policy: ReadinessPolicy = DEFAULT_READINESS_POLICY): boolean {
  return treatingControls(project, threat, policy).length > 0;
}

export function readinessPolicySummary(policy: ReadinessPolicy): string {
  return READINESS_POLICY_LABELS[policy.treatment];
}

/** The "Risk treatment" readiness step's hint under the policy. */
export function treatmentPolicyHint(policy: ReadinessPolicy): string {
  return policy.treatment === "verified"
    ? "Verify a control with passing evidence for every risk requiring treatment."
    : "Add controls for every risk requiring treatment.";
}
