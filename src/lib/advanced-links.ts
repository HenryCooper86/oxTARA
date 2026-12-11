// Pure "should we show this pointer" rules for the contextual links that lead engineers from
// the everyday Analysis workspace to the Advanced workspaces. Kept free of React so the
// conditions are testable and shared by every surface that shows the same link.
import { uncoveredGoalThreatIds } from "./assurance";
import { buildGuidedJourney } from "./guided-experience";
import type { View } from "./store-context";
import type { DamageScenario, FeasibilityMethod, Project, ProjectReadiness } from "./types";

/** A damage scenario whose safety impact is rated above 0 (unrated/blank does not count). */
export function damageHasSafetyImpact(damage: Pick<DamageScenario, "impact">): boolean {
  const safety = damage.impact?.safety;
  return typeof safety === "number" && safety > 0;
}

/** Ids of threats above the acceptance threshold that no cybersecurity goal covers yet. */
export function uncoveredThreatIdSet(project: Project | null | undefined, method: FeasibilityMethod): Set<string> {
  return project ? new Set(uncoveredGoalThreatIds(project, method)) : new Set();
}

/** True once every guided core stage (boundary through treatment) is recorded. */
export function coreStepsRecorded(readiness: ProjectReadiness | null | undefined): boolean {
  return !!readiness && buildGuidedJourney(readiness).stages.every((stage) => stage.complete);
}

export interface AdvancedWorkspaceLink {
  view: Extract<View, "architecture" | "safety" | "assurance" | "governance" | "continuousAssurance">;
  label: string;
  hint: string;
}

export const ADVANCED_WORKSPACE_LINKS: readonly AdvancedWorkspaceLink[] = [
  { view: "architecture", label: "TARA Canvas", hint: "Draw data flows and derive threats." },
  { view: "safety", label: "Functional safety", hint: "Run a HARA for safety-relevant damage." },
  { view: "assurance", label: "Assurance case", hint: "Record goals and claims for the report." },
  { view: "governance", label: "Governance", hint: "Set owners, baselines and approvals." },
  { view: "continuousAssurance", label: "Product assurance", hint: "Track the BOM, vulnerabilities and monitoring." },
];
