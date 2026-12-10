import { approvalEnvelopeProblem, MAX_TEAM_APPROVALS } from "./team-approval";
// oxTARA — deep structural validation for project files at the import boundary.
//
// The shallow check in project-file.ts only proved the file was *some* oxTARA project;
// anything nested (a null damage scenario, an out-of-domain rating, an unknown enum)
// reached the store and crashed — or worse, was silently clamped into a plausible
// low risk. This module walks the core records once, before any storage mutation,
// and returns the first broken rule as a sentence naming the record.
//
// Boundaries, deliberately:
// - Structure is strict, content is lenient. Empty lists, absent optional fields,
//   empty strings and null HARA ratings are incomplete work, not corruption: they
//   import unchanged and stay unassessed. Nothing is coerced to a "valid" value.
// - Review submissions require complete hazardous-event references. Local working copies
//   can retain a missing damage ID so an engineer can repair evidence deleted during editing.
//   An event must still have its item, selected asset and goal, and live damage must be in scope.
// - Legacy per-threat `mitigations` ARE consumed core input: the shapes the folding
//   migration supports are validated (including status and record-id collisions with
//   the tree), while its designed tolerances — dropping blank entries, re-minting
//   registry id collisions, merging same-title/same-id legacy records — are left to it.
// - Ratings domains stop at membership. Cross-field consistency (e.g. whether a
//   calculatedAsil matches its S/E/C) is safetyReadiness/classificationComplete's
//   job (safety.ts), surfaced as incomplete work — not an import rejection.
// - Supplied optional assessment sections get minimum structural validation so a
//   wrong-typed container or scalar cannot crash Reports/Analysis after import:
//   functionalSafety scalars, reportStudio (incl. the saved narrative),
//   architecture (elements/flows/boundaries/template), assurance goals/claims, and
//   the aiEvidence ledger. Protected governance keeps its own storage-boundary
//   migration (store.tsx's ensureProtectedProjectState, which the import path
//   still runs after this). Continuous assurance keeps its migration there too,
//   but its history is SEALED — every audit entry chains the previous hash and
//   binds a digest of the whole state — so corruption is detectable in the file
//   as supplied: the schema gate and the seal are checked here, and a tampered
//   file is refused, not silently opened.
import { FEAS_METRIC_LABELS, IMPACT_CATEGORY_LABELS } from "./engine";
import { isControlStatus } from "./controls";
import { isFeasibilityMethod } from "./feasibility-method";
import { ASIL_META, eventReferencesComplete } from "./safety";
import { validateRiskModel } from "./risk-model";
import {
  CONTINUOUS_ASSURANCE_SCHEMA_VERSION,
  verifyContinuousAssuranceHistory,
  type ContinuousAssuranceVerification,
} from "./continuous-assurance";
import type { ContinuousAssuranceState, Project } from "./types";

/** The one object guard for untrusted project JSON; every nested walker below reads through it. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Renders an offending value for an error sentence: strings quoted, anything
 * else String()'d. Total on untrusted input — a JSON object can shadow
 * toString with a non-callable and make String() itself throw, and this
 * formatter must never be the reason validation crashes. */
export function displayValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  try {
    return String(value);
  } catch {
    return "[unreadable value]";
  }
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function isAsil(value: unknown): boolean {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ASIL_META, value);
}

const SEC_PROPS = ["confidentiality", "integrity", "availability", "authenticity", "authorization", "nonRepudiation"] as const;
const STRIDE_CATS = ["spoofing", "tampering", "repudiation", "informationDisclosure", "denialOfService", "elevationOfPrivilege"] as const;
const THREAT_STATUSES = ["notStarted", "needsInvestigation", "notApplicable", "mitigated"] as const;
const TREATMENT_OPTIONS = ["avoid", "reduce", "share", "retain"] as const;
const SAFETY_GOAL_STATUSES = ["draft", "reviewed"] as const;
const CLASSIFICATION_SOURCES = ["engineer", "tara-derived", "model"] as const;
const SAFETY_DECISION_STATUSES = ["pending", "accepted", "rejected"] as const;

/** HARA rating bounds, mirroring safety.ts's classificationRatingsComplete (S0–S3, E0–E4, C0–C3).
 *  Null is the app's explicit "not selected yet" — see the HaraClassification doc in types.ts. */
const HARA_BOUNDS: Record<"severity" | "exposure" | "controllability", number> = { severity: 3, exposure: 4, controllability: 3 };

function impactProblem(owner: string, impact: unknown, allowUnrated = false): string | null {
  if (!isRecord(impact)) return `${owner} has no impact ratings.`;
  for (const { key, label } of IMPACT_CATEGORY_LABELS) {
    const value = impact[key];
    if (allowUnrated && value === null) continue;
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 4) {
      return `${owner}: the ${label.toLowerCase()} impact must be an integer from 0 to 4.`;
    }
  }
  return null;
}

function feasibilityProblem(owner: string, feasibility: unknown, allowUnrated = false): string | null {
  if (!isRecord(feasibility)) return `${owner} has no feasibility ratings.`;
  for (const { key, label } of FEAS_METRIC_LABELS) {
    const value = feasibility[key];
    if (allowUnrated && value === null) continue;
    if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 5) {
      return `${owner}: the ${label.toLowerCase()} feasibility must be an integer from 1 to 5.`;
    }
  }
  return null;
}

/** S/E/C membership for both storage shapes of a HARA rating: `null` (not rated yet) or an
 *  integer inside the scale — mirroring safety.ts's classificationRatingsComplete bounds. */
function haraProblem(owner: string, hara: unknown): string | null {
  if (!isRecord(hara)) return `${owner} has a HARA rating that is not an object.`;
  for (const key of ["severity", "exposure", "controllability"] as const) {
    const value = hara[key];
    if (value !== null && (!Number.isInteger(value) || (value as number) < 0 || (value as number) > HARA_BOUNDS[key])) {
      return `${owner}: the HARA ${key} rating must be an integer from 0 to ${HARA_BOUNDS[key]} (or null when not yet rated).`;
    }
  }
  return null;
}

function optionalStringProblem(owner: string, value: unknown, what: string): string | null {
  return value === undefined || typeof value === "string" ? null : `${owner}: the ${what} must be text.`;
}

function optionalIdListProblem(owner: string, value: unknown, what: string): string | null {
  if (value === undefined) return null;
  if (!isStringList(value)) return `${owner}: the ${what} must be a list of record ids.`;
  if (value.some((id) => id.trim() === "")) return `${owner}: the ${what} contains an empty record id.`;
  return null;
}

function optionalLinkProblem(owner: string, value: unknown, what: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.trim() === "") return `${owner} has an invalid ${what} link.`;
  return null;
}

/** Ids are minted uid()-style, so any duplicate is corruption, not coincidence. The six
 *  record-ref kinds (items, assets, damage scenarios, threat scenarios, attack paths,
 *  controls) share ONE set: record-refs.ts keys them all in a single `byId` map, so even a
 *  cross-kind duplicate (an item and an asset with the same id) would overwrite display
 *  references and reassign them on every load. Safety goals and hazardous events keep
 *  their own sets — they carry no record references. */
function duplicateProblem(kind: string, id: string, seen: Set<string>): string | null {
  if (seen.has(id)) return `${kind} ${id} appears more than once in the project.`;
  seen.add(id);
  return null;
}

function validateSafetyGoal(goal: unknown, itemId: string, goalIds: Set<string>): string | null {
  if (!isRecord(goal)) return `Item ${itemId} has a safety goal that is not a record.`;
  if (typeof goal.id !== "string" || goal.id.trim() === "") return `Item ${itemId} has a safety goal with no id.`;
  const duplicate = duplicateProblem("Safety goal", goal.id, goalIds);
  if (duplicate) return duplicate;
  if (typeof goal.title !== "string") return `Safety goal ${goal.id} is missing a title.`;
  if (typeof goal.description !== "string") return `Safety goal ${goal.id} is missing a description.`;
  if (!isAsil(goal.asil)) return `Safety goal ${goal.id} has an unknown ASIL ${displayValue(goal.asil)}.`;
  if (goal.status !== undefined && !(SAFETY_GOAL_STATUSES as readonly string[]).includes(goal.status as string)) {
    return `Safety goal ${goal.id} has an unknown status ${displayValue(goal.status)}.`;
  }
  for (const [key, what] of [["safeState", "safe state"], ["faultTolerantTimeInterval", "fault-tolerant time interval"], ["verificationCriteria", "verification criteria"], ["owner", "owner"]] as const) {
    const problem = optionalStringProblem(`Safety goal ${goal.id}`, goal[key], what);
    if (problem) return problem;
  }
  return optionalIdListProblem(`Safety goal ${goal.id}`, goal.sourceHazardousEventIds, "source hazardous event links");
}

function validateControl(control: unknown, index: number, refIds: Set<string>): string | null {
  if (!isRecord(control) || typeof control.id !== "string") return `Control ${index + 1} is not a record.`;
  if (control.id.trim() === "") return `Control ${index + 1} has an empty id.`;
  const duplicate = duplicateProblem("Control", control.id, refIds);
  if (duplicate) return duplicate;
  if (typeof control.title !== "string") return `Control ${control.id} is missing a title.`;
  if (!isControlStatus(control.status)) return `Control ${control.id} has an unknown status ${displayValue(control.status)}.`;
  const description = optionalStringProblem(`Control ${control.id}`, control.description, "description");
  if (description) return description;
  const owner = optionalStringProblem(`Control ${control.id}`, control.owner, "owner");
  if (owner) return owner;
  return optionalIdListProblem(`Control ${control.id}`, control.mergedIds, "merged control ids");
}

function validateTreatment(owner: string, treatment: unknown): string | null {
  if (!isRecord(treatment)) return `${owner} has a treatment decision that is not an object.`;
  if (!(TREATMENT_OPTIONS as readonly string[]).includes(treatment.option as string)) {
    return `${owner} has an unknown treatment option ${displayValue(treatment.option)}.`;
  }
  if (typeof treatment.rationale !== "string") return `${owner} has a treatment decision without a rationale.`;
  for (const [key, what] of [["decidedBy", "decided-by"], ["decidedAt", "decided-at"]] as const) {
    const problem = optionalStringProblem(owner, treatment[key], what);
    if (problem) return problem;
  }
  if (treatment.residualImpact !== undefined) {
    const impact = impactProblem(`${owner}'s residual rating`, treatment.residualImpact);
    if (impact) return impact;
  }
  if (treatment.residualFeasibility !== undefined) {
    return feasibilityProblem(`${owner}'s residual rating`, treatment.residualFeasibility);
  }
  return null;
}

/**
 * The pre-registry per-threat `mitigations` list the storage migration folds into the
 * controls registry (controls.ts's `legacyRecord`). The migration is deliberately
 * forgiving — blank entries are dropped, absent fields default — but two of its silent
 * conversions change judgments rather than preserving data: an unsupported status
 * becomes "proposed" (a non-rejected control then counts as treatment under the default
 * policy), and a record id that collides with a TREE record id is not re-minted (only
 * collisions with existing registry controls are), so it would corrupt the shared
 * reference map. Validate the shapes the migration actually supports and collect folded
 * record ids for that collision check. Duplicate legacy ids are legitimate — the same
 * legacy control referenced by several threats, and same-title records merging, are the
 * migration's design — so they are not rejected here.
 */
function legacyMitigationsProblem(threatId: string, threat: Record<string, unknown>, legacyIds: string[]): string | null {
  const mitigations = threat.mitigations;
  if (mitigations === undefined) return null;
  if (!Array.isArray(mitigations)) return `Threat scenario ${threatId} has a legacy mitigations field that is not a list.`;
  for (const [index, entry] of mitigations.entries()) {
    if (typeof entry === "string") continue; // bare string: the pre-structured shape; blank ones are dropped by design
    if (!isRecord(entry)) return `Legacy mitigation ${index + 1} of threat ${threatId} is neither text nor a record.`;
    if (entry.title !== undefined && typeof entry.title !== "string") {
      return `Legacy mitigation ${index + 1} of threat ${threatId} has a title that is not text.`;
    }
    if (entry.id !== undefined && (typeof entry.id !== "string" || entry.id.trim() === "")) {
      return `Legacy mitigation ${index + 1} of threat ${threatId} has an invalid id.`;
    }
    const hasId = typeof entry.id === "string" && entry.id.trim() !== "";
    const name = hasId ? (entry.id as string) : `${index + 1}`;
    if (entry.status !== undefined && !isControlStatus(entry.status)) {
      return `Legacy mitigation ${name} of threat ${threatId} has an unknown status ${displayValue(entry.status)}.`;
    }
    for (const key of ["owner", "description"] as const) {
      const problem = optionalStringProblem(`Legacy mitigation ${name} of threat ${threatId}`, entry[key], key);
      if (problem) return problem;
    }
    for (const [key, what] of [["attackPathIds", "attack path list"], ["mergedIds", "merged control ids"]] as const) {
      const problem = optionalIdListProblem(`Legacy mitigation ${name} of threat ${threatId}`, entry[key], what);
      if (problem) return problem;
    }
    // Only records the migration will actually fold (non-blank title) can contribute an id.
    if (hasId && typeof entry.title === "string" && entry.title.trim() !== "") legacyIds.push(name);
  }
  return null;
}

function validateAttackPath(path: unknown, index: number, threatId: string, refIds: Set<string>): string | null {
  if (!isRecord(path)) return `Attack path ${index + 1} of threat ${threatId} is not a record.`;
  if (typeof path.id !== "string" || path.id.trim() === "") return `Attack path ${index + 1} of threat ${threatId} has no id.`;
  const duplicate = duplicateProblem("Attack path", path.id, refIds);
  if (duplicate) return duplicate;
  if (typeof path.title !== "string") return `Attack path ${path.id} is missing a title.`;
  if (typeof path.description !== "string") return `Attack path ${path.id} is missing a description.`;
  if (typeof path.vector !== "string") return `Attack path ${path.id} is missing a vector.`;
  const link = optionalLinkProblem(`Attack path ${path.id}`, path.damageScenarioId, "damage scenario");
  if (link) return link;
  const feasibility = feasibilityProblem(`Attack path ${path.id}`, path.feasibility, true);
  if (feasibility) return feasibility;
  const rationale = optionalStringProblem(`Attack path ${path.id}`, path.feasibilityRationale, "feasibility rationale");
  if (rationale) return rationale;
  if (path.steps !== undefined) {
    if (!Array.isArray(path.steps)) return `Attack path ${path.id} has steps that are not a list.`;
    const stepIds = new Set<string>();
    for (const [stepIndex, step] of path.steps.entries()) {
      if (!isRecord(step)) return `Attack step ${stepIndex + 1} of path ${path.id} is not a record.`;
      if (typeof step.id !== "string" || step.id.trim() === "") return `Attack step ${stepIndex + 1} of path ${path.id} has no id.`;
      if (stepIds.has(step.id)) return `Attack path ${path.id} contains duplicate step id ${step.id}.`;
      stepIds.add(step.id);
      if (typeof step.title !== "string") return `Attack step ${step.id} of path ${path.id} is missing a title.`;
      for (const [key, what] of [["description", "description"], ["elementId", "element link"], ["flowId", "flow link"]] as const) {
        const problem = optionalStringProblem(`Attack step ${step.id}`, step[key], what);
        if (problem) return problem;
      }
      if (step.gate !== undefined && step.gate !== "AND" && step.gate !== "OR") {
        return `Attack step ${step.id} of path ${path.id} has an unsupported gate ${displayValue(step.gate)}.`;
      }
    }
  }
  if (path.treatment !== undefined) return validateTreatment(`Attack path ${path.id}`, path.treatment);
  return null;
}

function validateThreat(threat: unknown, index: number, assetId: string, refIds: Set<string>, legacyIds: string[]): string | null {
  if (!isRecord(threat)) return `Threat scenario ${index + 1} of asset ${assetId} is not a record.`;
  if (typeof threat.id !== "string" || threat.id.trim() === "") return `Threat scenario ${index + 1} of asset ${assetId} has no id.`;
  const duplicate = duplicateProblem("Threat scenario", threat.id, refIds);
  if (duplicate) return duplicate;
  if (typeof threat.title !== "string") return `Threat scenario ${threat.id} is missing a title.`;
  if (typeof threat.description !== "string") return `Threat scenario ${threat.id} is missing a description.`;
  if (!(STRIDE_CATS as readonly string[]).includes(threat.stride as string)) {
    return `Threat scenario ${threat.id} has an unknown STRIDE category ${displayValue(threat.stride)}.`;
  }
  const controlLinks = threat.controlLinks;
  if (controlLinks !== undefined && !Array.isArray(controlLinks)) return `Threat scenario ${threat.id} has no control links list.`;
  // Staged titles are transient producer output, but a file can still carry the key, and
  // the storage migration iterates whatever is here: a bare string silently becomes one
  // control per character and a null entry throws inside the import. Array of text or out.
  const pendingTitles = threat.pendingControlTitles;
  if (pendingTitles !== undefined && !isStringList(pendingTitles)) {
    return `Threat scenario ${threat.id} has staged control titles that are not a list of text.`;
  }
  const legacy = legacyMitigationsProblem(threat.id, threat, legacyIds);
  if (legacy) return legacy;
  const attackPaths = threat.attackPaths;
  if (!Array.isArray(attackPaths)) return `Threat scenario ${threat.id} has no attack paths list.`;
  if (threat.status !== undefined && !(THREAT_STATUSES as readonly string[]).includes(threat.status as string)) {
    return `Threat scenario ${threat.id} has an unknown status ${displayValue(threat.status)}.`;
  }
  for (const [key, what] of [["justification", "justification"], ["attackMethod", "attack method"]] as const) {
    const problem = optionalStringProblem(`Threat scenario ${threat.id}`, threat[key], what);
    if (problem) return problem;
  }
  if (threat.architectureSource !== undefined) {
    const source = threat.architectureSource;
    if (!isRecord(source)) return `Threat scenario ${threat.id} has an architecture source that is not an object.`;
    for (const key of ["generatedThreatId", "ruleId", "rulePackId", "rulePackVersion"] as const) {
      if (typeof source[key] !== "string") return `Threat scenario ${threat.id} has an incomplete architecture source.`;
    }
    if (!isStringList(source.elementIds)) return `Threat scenario ${threat.id} has an architecture source with a malformed element list.`;
    const flow = optionalLinkProblem(`Threat scenario ${threat.id}`, source.flowId, "flow");
    if (flow) return flow;
  }
  for (const link of controlLinks ?? []) {
    if (!isRecord(link)) return `Threat scenario ${threat.id} has a control link that is not a record.`;
    if (typeof link.controlId !== "string" || link.controlId.trim() === "") {
      return `Threat scenario ${threat.id} has a control link without a control id.`;
    }
    const paths = optionalIdListProblem(`Threat scenario ${threat.id}`, link.attackPathIds, "control link attack paths");
    if (paths) return paths;
  }
  for (const [pathIndex, path] of attackPaths.entries()) {
    const problem = validateAttackPath(path, pathIndex, threat.id, refIds);
    if (problem) return problem;
  }
  return null;
}

function validateDamageScenario(damage: unknown, index: number, assetId: string, refIds: Set<string>): string | null {
  if (!isRecord(damage)) return `Damage scenario ${index + 1} of asset ${assetId} is not a record.`;
  if (typeof damage.id !== "string" || damage.id.trim() === "") return `Damage scenario ${index + 1} of asset ${assetId} has no id.`;
  const duplicate = duplicateProblem("Damage scenario", damage.id, refIds);
  if (duplicate) return duplicate;
  if (typeof damage.title !== "string") return `Damage scenario ${damage.id} is missing a title.`;
  if (typeof damage.description !== "string") return `Damage scenario ${damage.id} is missing a description.`;
  const impact = impactProblem(`Damage scenario ${damage.id}`, damage.impact, true);
  if (impact) return impact;
  if (damage.hara !== undefined) {
    const hara = haraProblem(`Damage scenario ${damage.id}`, damage.hara);
    if (hara) return hara;
  }
  const goal = optionalLinkProblem(`Damage scenario ${damage.id}`, damage.safetyGoalId, "safety goal");
  if (goal) return goal;
  return optionalStringProblem(`Damage scenario ${damage.id}`, damage.impactRationale, "impact rationale");
}

function validateHazardousEvent(event: unknown, index: number, eventIds: Set<string>): string | null {
  if (!isRecord(event)) return `Hazardous event ${index + 1} is not a record.`;
  if (typeof event.id !== "string" || event.id.trim() === "") return `Hazardous event ${index + 1} has no id.`;
  const duplicate = duplicateProblem("Hazardous event", event.id, eventIds);
  if (duplicate) return duplicate;
  if (typeof event.itemId !== "string" || event.itemId.trim() === "") return `Hazardous event ${event.id} has no item id.`;
  const asset = optionalLinkProblem(`Hazardous event ${event.id}`, event.assetId, "asset");
  if (asset) return asset;
  for (const [key, what] of [
    ["title", "title"], ["malfunctioningBehavior", "malfunctioning behavior"], ["operationalSituation", "operational situation"],
    ["hazard", "hazard"], ["harm", "harm"], ["affectedPersons", "affected-persons statement"],
  ] as const) {
    if (typeof event[key] !== "string") return `Hazardous event ${event.id} is missing a ${what}.`;
  }
  if (!isStringList(event.linkedDamageScenarioIds)) return `Hazardous event ${event.id} has no damage scenario links list.`;
  if (event.linkedDamageScenarioIds.some(id => !id.trim())) return `Hazardous event ${event.id} has an empty damage scenario link.`;
  const goal = optionalLinkProblem(`Hazardous event ${event.id}`, event.safetyGoalId, "safety goal");
  if (goal) return goal;
  for (const [key, what] of [["createdAt", "creation date"], ["updatedAt", "last-update date"]] as const) {
    if (typeof event[key] !== "string") return `Hazardous event ${event.id} is missing a ${what}.`;
  }
  const classification = event.classification;
  if (!isRecord(classification)) return `Hazardous event ${event.id} has no HARA classification.`;
  const hara = haraProblem(`Hazardous event ${event.id}'s classification`, classification);
  if (hara) return hara;
  for (const [key, what] of [["severityRationale", "severity rationale"], ["exposureRationale", "exposure rationale"], ["controllabilityRationale", "controllability rationale"]] as const) {
    if (typeof classification[key] !== "string") return `Hazardous event ${event.id} is missing a ${what}.`;
  }
  if (!isAsil(classification.calculatedAsil)) {
    return `Hazardous event ${event.id} has an unknown calculated ASIL ${displayValue(classification.calculatedAsil)}.`;
  }
  if (classification.assignedAsil !== undefined && !isAsil(classification.assignedAsil)) {
    return `Hazardous event ${event.id} has an unknown assigned ASIL ${displayValue(classification.assignedAsil)}.`;
  }
  const override = optionalStringProblem(`Hazardous event ${event.id}`, classification.overrideReason, "override reason");
  if (override) return override;
  if (classification.source !== undefined && !(CLASSIFICATION_SOURCES as readonly string[]).includes(classification.source as string)) {
    return `Hazardous event ${event.id} has an unknown classification source ${displayValue(classification.source)}.`;
  }
  if (classification.decision !== undefined) {
    const decision = classification.decision;
    if (!isRecord(decision)) return `Hazardous event ${event.id} has a classification decision that is not an object.`;
    if (!(SAFETY_DECISION_STATUSES as readonly string[]).includes(decision.status as string)) {
      return `Hazardous event ${event.id} has a classification decision with an unknown status ${displayValue(decision.status)}.`;
    }
    for (const key of ["decidedAt", "note"] as const) {
      const problem = optionalStringProblem(`Hazardous event ${event.id}`, decision[key], `decision ${key}`);
      if (problem) return problem;
    }
  }
  return null;
}

const REPORT_AUDIENCES = ["executive", "engineering", "audit", "supplier"] as const;
const REPORT_STATUSES = ["draft", "inReview", "approved"] as const;
const NARRATIVE_SOURCES = ["model", "built-in"] as const;
const NARRATIVE_DECISION_STATUSES = ["pending", "accepted", "rejected"] as const;
const ELEMENT_KINDS = ["process", "dataStore", "externalInteractor", "trustBoundary"] as const;
const CLAIM_STATUSES = ["draft", "accepted", "rejected"] as const;
const CALS = ["CAL1", "CAL2", "CAL3", "CAL4"] as const;
const ATTACK_VECTORS = ["physical", "local", "adjacent", "network"] as const;
const GEN_KINDS = ["assets", "damage", "threats", "attackPaths", "mitigations", "feasibility", "draft"] as const;
const AI_DECISION_STATUSES = ["pending", "accepted", "rejected"] as const;
const AI_CONFIDENCES = ["low", "medium", "high"] as const;
const ENTITY_KINDS = ["asset", "damage", "threat", "attackPath", "mitigation"] as const;
const PROVIDER_PROTOCOLS = ["offline", "openai-compatible", "anthropic", "gemini", "ollama"] as const;
const ROUTING_MODES = ["manual", "priority"] as const;

/** The provider trace is shared verbatim by the saved narrative and every evidence
 *  record, and EvidenceLedger joins `attemptedProviders`, so the whole shape is read
 *  directly. Validated once, reused for both. */
function providerTraceProblem(owner: string, provider: unknown): string | null {
  if (!isRecord(provider)) return `${owner} has no provider trace.`;
  for (const key of ["providerId", "providerName", "model"] as const) {
    if (typeof provider[key] !== "string") return `${owner} has no provider ${key}.`;
  }
  if (!(PROVIDER_PROTOCOLS as readonly string[]).includes(provider.protocol as string)) {
    return `${owner} has an unknown provider protocol ${displayValue(provider.protocol)}.`;
  }
  if (!(ROUTING_MODES as readonly string[]).includes(provider.routingMode as string)) {
    return `${owner} has an unknown routing mode ${displayValue(provider.routingMode)}.`;
  }
  if (!isStringList(provider.attemptedProviders)) return `${owner} has no attempted-provider list.`;
  if (typeof provider.fallbackUsed !== "boolean") return `${owner} has no fallback flag.`;
  return null;
}

/** The assurance block, likewise shared by narrative and evidence records; Reports and
 *  EvidenceLedger read `.notChecked.length`, so every member is required. */
function evidenceAssuranceProblem(owner: string, assurance: unknown): string | null {
  if (!isRecord(assurance)) return `${owner} has no assurance block.`;
  if (!(AI_CONFIDENCES as readonly string[]).includes(assurance.confidence as string)) {
    return `${owner} has an unknown confidence ${displayValue(assurance.confidence)}.`;
  }
  for (const [key, what] of [["assumptions", "assumptions"], ["notChecked", "not-checked"], ["evidence", "evidence"]] as const) {
    if (!isStringList(assurance[key])) return `${owner} has no ${what} list.`;
  }
  return null;
}

/** Wrong-typed scalars here survive `functionalSafetyState`'s `??` defaults only to
 *  surface as rendered objects and NaN revisions — so supplied values must hold up.
 *  Absent scalars stay supported: the accessor defaults them, by design. */
function functionalSafetyScalarsProblem(safety: Record<string, unknown>): string | null {
  if (safety.status !== undefined && !(REPORT_STATUSES as readonly string[]).includes(safety.status as string)) {
    return `The functional-safety status ${displayValue(safety.status)} is not supported; use "draft", "inReview" or "approved".`;
  }
  if (safety.revision !== undefined && !Number.isInteger(safety.revision)) {
    return `The functional-safety revision must be a whole number, not ${displayValue(safety.revision)}.`;
  }
  for (const [key, what] of [["standardVersion", "standard version"], ["owner", "owner"], ["reviewer", "reviewer"], ["approvalNote", "approval note"], ["approvedAt", "approval date"], ["updatedAt", "last-update date"], ["baselineFingerprint", "baseline fingerprint"]] as const) {
    const problem = optionalStringProblem("The functional-safety state", safety[key], what);
    if (problem) return problem;
  }
  return null;
}

function reportNarrativeProblem(narrative: unknown): string | null {
  if (!isRecord(narrative)) return "The saved report narrative must be an object.";
  if (typeof narrative.id !== "string" || narrative.id.trim() === "") return "The saved report narrative has no id.";
  const audience = narrative.audience;
  if (!(REPORT_AUDIENCES as readonly string[]).includes(audience as string)) {
    return audience === undefined
      ? "The saved report narrative has no report edition."
      : `The saved narrative's report edition ${displayValue(audience)} is not supported.`;
  }
  if (typeof narrative.content !== "string") return "The saved report narrative has no content text.";
  if (typeof narrative.createdAt !== "string") return "The saved report narrative has no creation date.";
  if (narrative.source !== undefined && !(NARRATIVE_SOURCES as readonly string[]).includes(narrative.source as string)) {
    return `The saved narrative's source ${displayValue(narrative.source)} is not supported.`;
  }
  const provider = providerTraceProblem("The saved report narrative", narrative.provider);
  if (provider) return provider;
  const assurance = evidenceAssuranceProblem("The saved report narrative", narrative.assurance);
  if (assurance) return assurance;
  const refs = narrative.evidenceRefs;
  if (!Array.isArray(refs)) return "The saved report narrative has no evidence reference list.";
  for (const ref of refs) {
    if (!isRecord(ref) || typeof ref.kind !== "string" || typeof ref.id !== "string" || typeof ref.label !== "string") {
      return "The saved report narrative has a malformed evidence reference.";
    }
  }
  const decision = narrative.decision;
  if (!isRecord(decision)) return "The saved report narrative has no decision.";
  if (!(NARRATIVE_DECISION_STATUSES as readonly string[]).includes(decision.status as string)) {
    return `The saved narrative's decision status ${displayValue(decision.status)} is not supported.`;
  }
  for (const key of ["decidedAt", "note"] as const) {
    const problem = optionalStringProblem("The saved report narrative", decision[key], `decision ${key}`);
    if (problem) return problem;
  }
  return optionalStringProblem("The saved report narrative", narrative.sourceFingerprint, "source fingerprint");
}

/** Report Studio scalars feed `REPORT_EDITIONS[audience].label` lookups and revision
 *  labels directly, so an unsupported enum or a non-number revision renders as a crash
 *  or "R NaN". Absent scalars default in reportStudioState, by design. */
function reportStudioProblem(studio: unknown): string | null {
  if (!isRecord(studio)) return "The report studio state must be an object.";
  if (studio.audience !== undefined && !(REPORT_AUDIENCES as readonly string[]).includes(studio.audience as string)) {
    return `The report edition ${displayValue(studio.audience)} is not supported.`;
  }
  if (studio.status !== undefined && !(REPORT_STATUSES as readonly string[]).includes(studio.status as string)) {
    return `The report status ${displayValue(studio.status)} is not supported.`;
  }
  if (studio.revision !== undefined && !Number.isInteger(studio.revision)) {
    return `The report revision must be a whole number, not ${displayValue(studio.revision)}.`;
  }
  for (const key of ["templateId", "templateVersion"] as const) {
    if (studio[key] !== undefined && typeof studio[key] !== "string") return `The report studio ${key} must be text.`;
  }
  for (const [key, what] of [["owner", "owner"], ["reviewer", "reviewer"], ["approvalNote", "approval note"], ["updatedAt", "last-update date"], ["baselineFingerprint", "baseline fingerprint"]] as const) {
    const problem = optionalStringProblem("The report studio state", studio[key], what);
    if (problem) return problem;
  }
  if (studio.narrative !== undefined) return reportNarrativeProblem(studio.narrative);
  return null;
}

/** Security-profile flag names the rule pack consumes as booleans. A wrong-typed
 * value is truthy and would assert a protection the record does not have. */
const ELEMENT_SECURITY_FLAGS = ["outOfScope", "safetyCritical", "authenticated", "authorization", "secureBoot", "encryptedAtRest", "auditLogging"] as const;
const FLOW_SECURITY_FLAGS = ["sourceAuthenticated", "destinationAuthenticated", "confidentialityProtected", "integrityProtected", "replayProtected", "rateLimited", "auditLogged"] as const;

function securityFlagProblem(what: string, security: Record<string, unknown>, flags: readonly string[]): string | null {
  for (const flag of flags) {
    const value = security[flag];
    if (value === undefined) continue;
    if (typeof value !== "boolean") return `${what} has a non-boolean ${flag} flag (${displayValue(value)}).`;
  }
  return null;
}

/** Minimum structure for the DFD model the canvas and Reports iterate: every element
 * and flow must be a record with the fields those loops read. Deeper invariants
 * (geometry, flow endpoints resolving) stay with the canvas modules that own them. */
function architectureProblem(architecture: unknown): string | null {
  if (!isRecord(architecture)) return "The architecture must be an object.";
  const elements = architecture.elements;
  if (!Array.isArray(elements)) return "The architecture has no elements list.";
  const elementIds = new Set<string>();
  const flowIds = new Set<string>();
  const boundaryIds = new Set<string>();
  const flows = architecture.flows;
  if (!Array.isArray(flows)) return "The architecture has no data flow list.";
  for (const [index, element] of elements.entries()) {
    if (!isRecord(element)) return `Architecture element ${index + 1} is not a record.`;
    if (typeof element.id !== "string" || element.id.trim() === "") return `Architecture element ${index + 1} has no id.`;
    if (elementIds.has(element.id)) return `Architecture element id ${element.id} is used more than once.`;
    elementIds.add(element.id);
    if (typeof element.name !== "string") return `Architecture element ${element.id} is missing a name.`;
    if (!(ELEMENT_KINDS as readonly string[]).includes(element.kind as string)) {
      return `Architecture element ${element.id} has an unknown kind ${displayValue(element.kind)}.`;
    }
    if (typeof element.description !== "string") return `Architecture element ${element.id} is missing a description.`;
    if (!isStringList(element.boundaries)) return `Architecture element ${element.id} has no trust boundary list.`;
    const asset = optionalLinkProblem(`Architecture element ${element.id}`, element.assetId, "asset");
    if (asset) return asset;
    if (element.position !== undefined) {
      const position = element.position;
      if (!isRecord(position) || typeof position.x !== "number" || typeof position.y !== "number") {
        return `Architecture element ${element.id} has a malformed position.`;
      }
    }
    if (element.security !== undefined) {
      if (!isRecord(element.security)) return `Architecture element ${element.id} has a malformed security profile.`;
      // Threat generation reads these flags as booleans; a wrong-typed value
      // (the string "false" from a hand-edited file) is truthy and would
      // silently assert a protection the element does not have.
      const flag = securityFlagProblem(`Architecture element ${element.id}`, element.security, ELEMENT_SECURITY_FLAGS);
      if (flag) return flag;
      if (element.security.outOfScopeReason !== undefined && typeof element.security.outOfScopeReason !== "string") {
        return `Architecture element ${element.id} has a non-string out-of-scope reason.`;
      }
    }
  }
  for (const [index, flow] of flows.entries()) {
    if (!isRecord(flow)) return `Data flow ${index + 1} is not a record.`;
    if (typeof flow.id !== "string" || flow.id.trim() === "") return `Data flow ${index + 1} has no id.`;
    if (flowIds.has(flow.id)) return `Data flow id ${flow.id} is used more than once.`;
    flowIds.add(flow.id);
    if (typeof flow.name !== "string") return `Data flow ${flow.id} is missing a name.`;
    if (typeof flow.sourceId !== "string" || flow.sourceId.trim() === "") return `Data flow ${flow.id} has no source element.`;
    if (typeof flow.targetId !== "string" || flow.targetId.trim() === "") return `Data flow ${flow.id} has no target element.`;
    if (typeof flow.protocol !== "string") return `Data flow ${flow.id} is missing a protocol.`;
    if (typeof flow.description !== "string") return `Data flow ${flow.id} is missing a description.`;
    if (typeof flow.crossesBoundary !== "boolean") return `Data flow ${flow.id} has no boundary-crossing flag.`;
    if (typeof flow.authenticated !== "boolean") return `Data flow ${flow.id} has no authentication flag.`;
    if (flow.security !== undefined) {
      if (!isRecord(flow.security)) return `Data flow ${flow.id} has a malformed security profile.`;
      const flag = securityFlagProblem(`Data flow ${flow.id}`, flow.security, FLOW_SECURITY_FLAGS);
      if (flag) return flag;
    }
  }
  const boundaries = architecture.boundaries;
  if (boundaries !== undefined) {
    if (!Array.isArray(boundaries)) return "The architecture trust boundaries must be a list.";
    for (const [index, boundary] of boundaries.entries()) {
      if (!isRecord(boundary)) return `Trust boundary ${index + 1} is not a record.`;
      if (typeof boundary.id !== "string" || boundary.id.trim() === "") return `Trust boundary ${index + 1} has no id.`;
      if (boundaryIds.has(boundary.id)) return `Trust boundary id ${boundary.id} is used more than once.`;
      boundaryIds.add(boundary.id);
      if (typeof boundary.name !== "string") return `Trust boundary ${boundary.id} is missing a name.`;
      for (const key of ["x", "y", "width", "height"] as const) {
        if (typeof boundary[key] !== "number") return `Trust boundary ${boundary.id} has a malformed ${key}.`;
      }
    }
  }
  if (architecture.template !== undefined) {
    const template = architecture.template;
    if (!isRecord(template)) return "The architecture template must be an object.";
    for (const key of ["id", "name", "version"] as const) {
      if (typeof template[key] !== "string") return "The architecture template is incomplete.";
    }
  }
  return optionalStringProblem("The architecture", architecture.diagramName, "diagram name");
}

/** assuranceState normalizes goals/claims defensively at every read, but a null entry
 *  still crashes its `.map`, and bogus enums/id-less records would normalize into
 *  plausible-but-wrong rows. Minimum: entry shape, id, and enum membership. */
function assuranceProblem(assurance: unknown): string | null {
  if (!isRecord(assurance)) return "The assurance case must be an object.";
  const goals = assurance.goals;
  if (goals !== undefined && !Array.isArray(goals)) return "The assurance goals must be a list.";
  const claims = assurance.claims;
  if (claims !== undefined && !Array.isArray(claims)) return "The assurance claims must be a list.";
  for (const goal of goals ?? []) {
    if (!isRecord(goal)) return "An assurance goal is not a record.";
    if (typeof goal.id !== "string" || goal.id.trim() === "") return "An assurance goal has no id.";
    if (goal.statement !== undefined && typeof goal.statement !== "string") return `Assurance goal ${goal.id} has a statement that is not text.`;
    const properties = goal.securityProperties;
    if (properties !== undefined) {
      if (!isStringList(properties)) return `Assurance goal ${goal.id} has no security property list.`;
      for (const property of properties) {
        if (!(SEC_PROPS as readonly string[]).includes(property)) {
          return `Assurance goal ${goal.id} lists an unknown security property ${displayValue(property)}.`;
        }
      }
    }
    const threats = optionalIdListProblem(`Assurance goal ${goal.id}`, goal.threatScenarioIds, "threat scenario links");
    if (threats) return threats;
    if (goal.cal !== undefined && !(CALS as readonly string[]).includes(goal.cal as string)) {
      return `Assurance goal ${goal.id} has an unknown CAL ${displayValue(goal.cal)}.`;
    }
    if (goal.attackVector !== undefined && !(ATTACK_VECTORS as readonly string[]).includes(goal.attackVector as string)) {
      return `Assurance goal ${goal.id} has an unknown attack vector ${displayValue(goal.attackVector)}.`;
    }
    const owner = optionalStringProblem(`Assurance goal ${goal.id}`, goal.owner, "owner");
    if (owner) return owner;
    const created = optionalStringProblem(`Assurance goal ${goal.id}`, goal.createdAt, "creation date");
    if (created) return created;
  }
  for (const claim of claims ?? []) {
    if (!isRecord(claim)) return "An assurance claim is not a record.";
    if (typeof claim.id !== "string" || claim.id.trim() === "") return "An assurance claim has no id.";
    for (const [key, what] of [["statement", "statement"], ["rationale", "rationale"]] as const) {
      if (claim[key] !== undefined && typeof claim[key] !== "string") return `Assurance claim ${claim.id} has a ${what} that is not text.`;
    }
    if (claim.status !== undefined && !(CLAIM_STATUSES as readonly string[]).includes(claim.status as string)) {
      return `Assurance claim ${claim.id} has an unknown status ${displayValue(claim.status)}.`;
    }
    const goal = optionalLinkProblem(`Assurance claim ${claim.id}`, claim.goalId, "goal");
    if (goal) return goal;
    for (const key of ["decidedBy", "decidedAt"] as const) {
      const problem = optionalStringProblem(`Assurance claim ${claim.id}`, claim[key], key);
      if (problem) return problem;
    }
    if (claim.decisionHistory !== undefined) {
      const owner = `Assurance claim ${claim.id}`;
      if (!Array.isArray(claim.decisionHistory)) return `${owner} must have a list of previous decisions.`;
      for (const [i, decision] of claim.decisionHistory.entries()) {
        const entry = `${owner}, previous decision ${i + 1}`;
        if (!isRecord(decision) || (decision.status !== "accepted" && decision.status !== "rejected")) {
          return `${entry} must record an accepted or rejected decision.`;
        }
        if (typeof decision.statement !== "string" || typeof decision.rationale !== "string") {
          return `${entry} must record the statement and rationale as text.`;
        }
        const problem = optionalLinkProblem(entry, decision.goalId, "goal")
          ?? optionalStringProblem(entry, decision.decidedBy, "reviewer")
          ?? optionalStringProblem(entry, decision.decidedAt, "decision date");
        if (problem) return problem;
      }
    }
  }
  return optionalStringProblem("The assurance case", assurance.updatedAt, "last-update date");
}

/** The evidence ledger is iterated by Reports and the markdown export, which read each
 *  record's decision, provider trace, assurance block and linked entities directly. */
function aiEvidenceProblem(evidence: unknown): string | null {
  if (!Array.isArray(evidence)) return "The AI evidence ledger must be a list.";
  for (const [index, record] of evidence.entries()) {
    if (!isRecord(record)) return `AI evidence record ${index + 1} is not a record.`;
    if (typeof record.id !== "string" || record.id.trim() === "") return `AI evidence record ${index + 1} has no id.`;
    if (!(GEN_KINDS as readonly string[]).includes(record.generationKind as string)) {
      return `AI evidence record ${record.id} has an unknown generation kind ${displayValue(record.generationKind)}.`;
    }
    if (record.source !== "model" && record.source !== "built-in") {
      return `AI evidence record ${record.id} has an unknown source ${displayValue(record.source)}.`;
    }
    for (const [key, what] of [["createdAt", "creation date"], ["actionLabel", "action label"], ["outputFingerprint", "output fingerprint"]] as const) {
      if (typeof record[key] !== "string") return `AI evidence record ${record.id} has no ${what}.`;
    }
    const provider = providerTraceProblem(`AI evidence record ${record.id}`, record.provider);
    if (provider) return provider;
    const context = record.context;
    if (!isRecord(context)) return `AI evidence record ${record.id} has no context block.`;
    for (const key of ["projectId", "summary", "fingerprint"] as const) {
      if (typeof context[key] !== "string") return `AI evidence record ${record.id} has no context ${key}.`;
    }
    for (const [key, what] of [["itemId", "item id"], ["itemName", "item name"], ["assetId", "asset id"], ["assetName", "asset name"], ["threatId", "threat id"], ["threatTitle", "threat title"]] as const) {
      const problem = optionalStringProblem(`AI evidence record ${record.id}`, context[key], what);
      if (problem) return problem;
    }
    if (!Array.isArray(record.output)) return `AI evidence record ${record.id} has no output list.`;
    const assurance = evidenceAssuranceProblem(`AI evidence record ${record.id}`, record.assurance);
    if (assurance) return assurance;
    const decision = record.decision;
    if (!isRecord(decision) || !(AI_DECISION_STATUSES as readonly string[]).includes(decision.status as string)) {
      return `AI evidence record ${record.id} has a decision without a supported status.`;
    }
    const linked = record.linkedEntities;
    if (!Array.isArray(linked)) return `AI evidence record ${record.id} has no linked entity list.`;
    for (const ref of linked) {
      if (!isRecord(ref)) return `AI evidence record ${record.id} has a linked entity that is not a record.`;
      if (!(ENTITY_KINDS as readonly string[]).includes(ref.kind as string)) {
        return `AI evidence record ${record.id} has a linked entity of unknown kind ${displayValue(ref.kind)}.`;
      }
      if (typeof ref.label !== "string" || typeof ref.snapshotFingerprint !== "string") {
        return `AI evidence record ${record.id} has a malformed linked entity.`;
      }
      if (typeof ref.id !== "string" || ref.id.trim() === "") {
        // Legacy string-equality refs carry only the control title and parent threat, no id.
        if (ref.kind !== "mitigation" || typeof ref.parentId !== "string" || ref.parentId.trim() === "") {
          return `AI evidence record ${record.id} has a linked ${ref.kind} entity without an id.`;
        }
      }
    }
    if (record.review !== undefined && !isRecord(record.review)) {
      return `AI evidence record ${record.id} has a malformed review entry.`;
    }
  }
  return null;
}

/**
 * The one protected subsystem whose corruption is detectable in the file as
 * supplied: the history is sealed (each audit entry chains the previous hash
 * and binds a digest of the whole state), so no migration is needed to judge
 * it. Only readability is gated here — this build verifies version 1 and the
 * current schema — and upgrading a VALID v1 chain stays with
 * ensureProjectContinuousAssurance, which the import path runs after this.
 */
function continuousAssuranceProblem(state: unknown): string | null {
  if (!isRecord(state)) return "The project's continuous-assurance state must be an object.";
  const version = state.schemaVersion;
  if (version !== 1 && version !== CONTINUOUS_ASSURANCE_SCHEMA_VERSION) {
    return `The project's continuous-assurance schema version ${displayValue(version)} is not supported; this oxTARA reads versions 1 and ${CONTINUOUS_ASSURANCE_SCHEMA_VERSION}.`;
  }
  // A hand-truncated state can make the verifier throw instead of answering (it
  // reads a structurally complete state); either way it is not a readable
  // history, and this walker never throws on untrusted input.
  let verification: ContinuousAssuranceVerification;
  try {
    verification = verifyContinuousAssuranceHistory(state as unknown as ContinuousAssuranceState);
  } catch {
    return "The project's continuous-assurance history is malformed and cannot be verified.";
  }
  if (verification.valid) return null;
  const reason = verification.reason ?? "verification failed";
  return `The project's continuous-assurance history is invalid: ${reason.charAt(0).toLowerCase() + reason.slice(1)}`;
}

export type ProjectValidationPurpose = "review" | "working-copy";

/**
 * Deep validation of a project candidate at an untrusted boundary: the raw object
 * `project-file.ts`'s `locate` found, or an in-process `Project` (which the signature
 * accepts structurally, for the store's post-migration revalidation). Returns the first
 * rule the file breaks as an actionable sentence, or null when the project is
 * structurally sound — including when it is legitimately incomplete.
 */
export function validateImportedProject(candidate: unknown, purpose: ProjectValidationPurpose = "review"): string | null {
  if (!isRecord(candidate)) return "The project must be an object.";
  if (typeof candidate.id !== "string" || candidate.id.trim() === "") return "The project is missing a valid id.";
  if (typeof candidate.name !== "string") return "The project is missing a name.";
  // Known project metadata. All four have been written by every producer since the first
  // release (see the pre-phase-3 fixture), so an absent value is a truncated file, and a
  // non-string survives the parser only to crash the first `.trim()`/render. Empty text
  // stays legitimate incomplete work.
  for (const key of ["description", "vehicleType", "version", "standard"] as const) {
    if (candidate[key] === undefined) return `The project is missing a ${key}.`;
    if (typeof candidate[key] !== "string") return `The project's ${key} must be text.`;
  }
  if (candidate.trainingExample !== undefined) {
    const marker = candidate.trainingExample;
    if (!isRecord(marker) || typeof marker.id !== "string" || !marker.id.trim() || !Number.isInteger(marker.version) || (marker.version as number) < 1) {
      return "The project's training example must have an id and a positive integer version.";
    }
  }
  // A supplied methodology must hold up on its own: silently resolving an unknown method
  // (or an invalid custom matrix) to a default would change every risk in the analysis.
  if (candidate.feasibilityMethod !== undefined && !isFeasibilityMethod(candidate.feasibilityMethod)) {
    return `The project's feasibility method ${displayValue(candidate.feasibilityMethod)} is not supported; use "max", "average", or "attackPotential".`;
  }
  if (candidate.riskModel !== undefined) {
    const model = validateRiskModel(candidate.riskModel);
    if (model) return `The project's custom risk model is invalid: ${model.charAt(0).toLowerCase() + model.slice(1)}`;
  }
  if (candidate.readinessPolicy !== undefined) {
    if (!isRecord(candidate.readinessPolicy)) return "The project's readiness policy must be an object.";
    const treatment = candidate.readinessPolicy.treatment;
    if (treatment !== "active" && treatment !== "verified") {
      return `The project's readiness policy treatment must be "active" or "verified", not ${displayValue(treatment)}.`;
    }
  }
  const controls = candidate.controls;
  if (controls !== undefined && !Array.isArray(controls)) return "The project's controls must be a list.";

  // Guaranteed an array by both callers: locate()'s hasItems, and the Project type for
  // the store's post-migration revalidation; the named cast keeps that boundary explicit.
  const items = candidate.items as unknown[];
  // One set for the six record-ref kinds (see duplicateProblem): a cross-kind duplicate
  // id would collide in record-refs.ts's shared byId map.
  const refIds = new Set<string>();
  const goalIds = new Set<string>();
  // Ids carried by legacy per-threat mitigation records; checked against tree ids below.
  const legacyIds: string[] = [];

  for (const [index, item] of items.entries()) {
    if (!isRecord(item) || typeof item.id !== "string") return `Item ${index + 1} is not a record.`;
    if (item.id.trim() === "") return `Item ${index + 1} has an empty id.`;
    const duplicateItem = duplicateProblem("Item", item.id, refIds);
    if (duplicateItem) return duplicateItem;
    const assets = item.assets;
    if (!Array.isArray(assets)) return `Item ${item.id} has no assets list.`;
    if (typeof item.name !== "string") return `Item ${item.id} is missing a name.`;
    if (typeof item.description !== "string") return `Item ${item.id} is missing a description.`;
    if (!isStringList(item.components)) return `Item ${item.id} has no components list.`;
    const safetyGoals = item.safetyGoals;
    if (safetyGoals !== undefined && !Array.isArray(safetyGoals)) return `Item ${item.id} has no safety goals list.`;

    for (const goal of safetyGoals ?? []) {
      const problem = validateSafetyGoal(goal, item.id, goalIds);
      if (problem) return problem;
    }

    for (const [assetIndex, asset] of assets.entries()) {
      if (!isRecord(asset) || typeof asset.id !== "string") return `Asset ${assetIndex + 1} of item ${item.id} is not a record.`;
      if (asset.id.trim() === "") return `Asset ${assetIndex + 1} of item ${item.id} has an empty id.`;
      const duplicateAsset = duplicateProblem("Asset", asset.id, refIds);
      if (duplicateAsset) return duplicateAsset;
      const damageScenarios = asset.damageScenarios;
      if (!Array.isArray(damageScenarios)) return `Asset ${asset.id} has no damage scenarios list.`;
      const threatScenarios = asset.threatScenarios;
      if (!Array.isArray(threatScenarios)) return `Asset ${asset.id} has no threat scenarios list.`;
      if (typeof asset.name !== "string") return `Asset ${asset.id} is missing a name.`;
      if (typeof asset.description !== "string") return `Asset ${asset.id} is missing a description.`;
      const securityProperties = asset.securityProperties;
      if (!isStringList(securityProperties)) return `Asset ${asset.id} has no security properties list.`;
      for (const property of securityProperties) {
        if (!(SEC_PROPS as readonly string[]).includes(property)) {
          return `Asset ${asset.id} lists an unknown security property ${displayValue(property)}.`;
        }
      }

      for (const [damageIndex, damage] of damageScenarios.entries()) {
        const problem = validateDamageScenario(damage, damageIndex, asset.id, refIds);
        if (problem) return problem;
      }
      for (const [threatIndex, threat] of threatScenarios.entries()) {
        const problem = validateThreat(threat, threatIndex, asset.id, refIds, legacyIds);
        if (problem) return problem;
      }
    }
  }

  // Folded legacy mitigation records keep their ids, and the migration re-mints only
  // collisions with EXISTING registry controls — a legacy id colliding with a tree
  // record id would land in the registry under that id and corrupt the shared reference
  // map. Checked here, while refIds still holds only tree ids: registry and
  // legacy-vs-legacy collisions are the migration's to re-mint or merge, not ours.
  for (const id of legacyIds) {
    if (refIds.has(id)) return `Legacy mitigation ${id} reuses the id of another record in the project.`;
  }

  if (controls !== undefined) {
    for (const [index, control] of controls.entries()) {
      const problem = validateControl(control, index, refIds);
      if (problem) return problem;
    }
  }

  if (candidate.functionalSafety !== undefined) {
    const safety = candidate.functionalSafety;
    if (!isRecord(safety)) return "The project's functional-safety state must be an object.";
    const scalars = functionalSafetyScalarsProblem(safety);
    if (scalars) return scalars;
    const hazardousEvents = safety.hazardousEvents;
    if (hazardousEvents !== undefined && !Array.isArray(hazardousEvents)) return "Hazardous events must be a list.";
    const eventIds = new Set<string>();
    for (const [index, event] of (hazardousEvents ?? []).entries()) {
      const problem = validateHazardousEvent(event, index, eventIds);
      if (problem) return problem;
    }
    const project = candidate as unknown as Project;
    for (const event of project.functionalSafety?.hazardousEvents ?? []) {
      if (eventReferencesComplete(project, event)) continue;
      // Preserve the event as received. Only an absent damage ID is recoverable in
      // a working copy. References to live records must still match their type and scope.
      const existingLinks = event.linkedDamageScenarioIds.filter(id => refIds.has(id) || goalIds.has(id) || eventIds.has(id));
      if (existingLinks.length < event.linkedDamageScenarioIds.length
        && eventReferencesComplete(project, { ...event, linkedDamageScenarioIds: existingLinks })) {
        if (purpose === "working-copy") continue;
        return `Hazardous event ${event.id} has missing damage evidence. Import the project as a working copy and repair the links in Functional safety before review.`;
      }
      return `Hazardous event ${event.id} links to records that are missing from its item.`;
    }
  }

  if (candidate.reportStudio !== undefined) {
    const problem = reportStudioProblem(candidate.reportStudio);
    if (problem) return problem;
  }
  if (candidate.architecture !== undefined) {
    const problem = architectureProblem(candidate.architecture);
    if (problem) return problem;
  }
  if (candidate.assurance !== undefined) {
    const problem = assuranceProblem(candidate.assurance);
    if (problem) return problem;
  }
  if (candidate.aiEvidence !== undefined) {
    const problem = aiEvidenceProblem(candidate.aiEvidence);
    if (problem) return problem;
  }
  if (candidate.teamApprovals !== undefined) {
    if (!Array.isArray(candidate.teamApprovals) || candidate.teamApprovals.length > MAX_TEAM_APPROVALS) return "Invalid approval receipt collection";
    for (const receipt of candidate.teamApprovals) {
      const problem = approvalEnvelopeProblem(receipt);
      if (problem) return problem;
    }
  }
  if (candidate.continuousAssurance !== undefined) {
    const problem = continuousAssuranceProblem(candidate.continuousAssurance);
    if (problem) return problem;
  }

  return null;
}
