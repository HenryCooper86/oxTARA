// Pure policy mutation and save helpers for ReadinessPolicyEditor
import type { AppContext } from "../lib/commands";
import { isDefaultReadinessPolicy } from "../lib/readiness-policy";
import type { Project, ReadinessPolicy } from "../lib/types";

/** Writes the policy onto the project: the field is deleted for the default and set to a fresh copy otherwise. */
export function applyReadinessPolicy(p: Project, policy: ReadinessPolicy): void {
  if (isDefaultReadinessPolicy(policy)) delete p.readinessPolicy;
  else p.readinessPolicy = { treatment: policy.treatment };
}

export const READINESS_POLICY_EDIT_LABEL = "Update readiness policy";

export function saveReadinessPolicy(app: Pick<AppContext, "mutateProject" | "toast">, policy: ReadinessPolicy): void {
  app.mutateProject((p) => applyReadinessPolicy(p, policy), READINESS_POLICY_EDIT_LABEL);
  app.toast(isDefaultReadinessPolicy(policy)
    ? "Readiness policy reset — any active control counts as treatment"
    : "Readiness policy updated — treatment now requires a verified control with passing evidence");
}
