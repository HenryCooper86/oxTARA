import { recordRef } from "./record-refs";
import { evidenceFingerprint } from "./evidence";
import { asilOf, asilRank, damageAsil, nowIso, uid } from "./engine";
import type {
  Asil,
  FunctionalSafetyState,
  HazardousEvent,
  HaraClassification,
  HaraRating,
  Project,
  SafetyGoal,
} from "./types";

export const FUNCTIONAL_SAFETY_STANDARD = "ISO 26262:2018";

export const ASIL_META: Record<Asil, { label: string; meaning: string }> = {
  QM: { label: "QM", meaning: "Quality management" },
  A: { label: "ASIL A", meaning: "Lowest automotive safety integrity level" },
  B: { label: "ASIL B", meaning: "Moderate automotive safety integrity level" },
  C: { label: "ASIL C", meaning: "High automotive safety integrity level" },
  D: { label: "ASIL D", meaning: "Highest automotive safety integrity level" },
};

export const HARA_SCALE = {
  severity: [
    { value: 0, code: "S0", label: "No injuries" },
    { value: 1, code: "S1", label: "Light to moderate injuries" },
    { value: 2, code: "S2", label: "Severe or life-threatening injuries, survival probable" },
    { value: 3, code: "S3", label: "Life-threatening or fatal injuries" },
  ],
  exposure: [
    { value: 0, code: "E0", label: "Incredible" },
    { value: 1, code: "E1", label: "Very low probability" },
    { value: 2, code: "E2", label: "Low probability" },
    { value: 3, code: "E3", label: "Medium probability" },
    { value: 4, code: "E4", label: "High probability" },
  ],
  controllability: [
    { value: 0, code: "C0", label: "Controllable in general" },
    { value: 1, code: "C1", label: "Simply controllable" },
    { value: 2, code: "C2", label: "Normally controllable" },
    { value: 3, code: "C3", label: "Difficult or uncontrollable" },
  ],
} as const;

export interface SafetyReadinessCheck {
  id: string;
  label: string;
  detail: string;
  state: "passed" | "warning" | "blocking";
  eventIds: string[];
}

export interface SafetyReadiness {
  /** False until the analysis contains at least one hazardous event. */
  started: boolean;
  score: number;
  passed: number;
  warnings: number;
  blockers: number;
  checks: SafetyReadinessCheck[];
}

export interface SafetySummary {
  eventCount: number;
  acceptedCount: number;
  pendingCount: number;
  goalCount: number;
  linkedCyberDamageCount: number;
  asilCounts: Record<Asil, number>;
}

export function functionalSafetyState(project: Project): FunctionalSafetyState {
  return {
    standardVersion: project.functionalSafety?.standardVersion ?? FUNCTIONAL_SAFETY_STANDARD,
    status: project.functionalSafety?.status ?? "draft",
    revision: Math.max(1, project.functionalSafety?.revision ?? 1),
    owner: project.functionalSafety?.owner,
    reviewer: project.functionalSafety?.reviewer,
    approvalNote: project.functionalSafety?.approvalNote,
    approvedAt: project.functionalSafety?.approvedAt,
    updatedAt: project.functionalSafety?.updatedAt,
    baselineFingerprint: project.functionalSafety?.baselineFingerprint,
    hazardousEvents: project.functionalSafety?.hazardousEvents ?? [],
  };
}

export function effectiveAsil(event: HazardousEvent): Asil {
  return event.classification.assignedAsil ?? event.classification.calculatedAsil;
}

/** Selected, bounded ratings with a consistent derived ASIL; zero is valid, null is unset. */
export function classificationRatingsComplete(classification: HaraClassification): classification is HaraClassification & HaraRating {
  const { severity, exposure, controllability } = classification;
  return typeof severity === "number" && Number.isInteger(severity) && severity >= 0 && severity <= 3
    && typeof exposure === "number" && Number.isInteger(exposure) && exposure >= 0 && exposure <= 4
    && typeof controllability === "number" && Number.isInteger(controllability) && controllability >= 0 && controllability <= 3
    && classification.calculatedAsil === asilOf(severity, exposure, controllability);
}

export function safetyGoalAlignment(goal: SafetyGoal, event: HazardousEvent): "pending" | "aligned" | "conflict" {
  if (!classificationRatingsComplete(event.classification)) return "pending";
  return asilRank(goal.asil) >= asilRank(effectiveAsil(event)) ? "aligned" : "conflict";
}

export function classificationComplete(classification: HaraClassification): boolean {
  return classificationRatingsComplete(classification)
    && (!classification.assignedAsil || Object.prototype.hasOwnProperty.call(ASIL_META, classification.assignedAsil))
    && classification.severityRationale.trim().length > 0
    && classification.exposureRationale.trim().length > 0
    && classification.controllabilityRationale.trim().length > 0
    && (!classification.assignedAsil
      || classification.assignedAsil === classification.calculatedAsil
      || !!classification.overrideReason?.trim());
}

export function eventDefinitionComplete(event: HazardousEvent): boolean {
  return !!event.malfunctioningBehavior.trim()
    && !!event.operationalSituation.trim()
    && !!event.hazard.trim()
    && !!event.harm.trim()
    && !!event.affectedPersons.trim();
}

export function allSafetyGoals(project: Project): Array<SafetyGoal & { itemId: string; itemName: string }> {
  return project.items.flatMap((item) => (item.safetyGoals ?? []).map((goal) => ({
    ...goal,
    itemId: item.id,
    itemName: item.name,
  })));
}

/** The reviewer must be a different person from the owner (trimmed, case-insensitive). */
/** True when the named reviewer is the owner (trimmed, case-insensitive); used by the safety and report approval gates. */
export function reviewerIsOwner(state: { owner?: string; reviewer?: string }): boolean {
  const reviewer = state.reviewer?.trim().toLowerCase();
  return !!reviewer && reviewer === state.owner?.trim().toLowerCase();
}

/** Natural-language goal title from a hazard phrase, e.g. "Vehicle cannot decelerate as requested."
 *  becomes "Avoid: Vehicle cannot decelerate as requested". */
export function suggestedGoalTitle(event: Pick<HazardousEvent, "hazard" | "title">): string {
  const text = (event.hazard?.trim() || event.title.trim()).replace(/[.!\s]+$/, "");
  return text ? `Avoid: ${text}` : "";
}

/** On-screen label: the title is the human reference, so no internal id. */
export function safetyGoalDisplayLabel(goal: SafetyGoal): string {
  return `${goal.title.trim() || "Untitled safety goal"} · ${ASIL_META[goal.asil].label}`;
}

/** Report label: keeps the id so exported documents stay traceable. */
export function safetyGoalLabel(goal: SafetyGoal): string {
  return `${safetyGoalDisplayLabel(goal)} · ${goal.id}`;
}

/** An event can cite a goal before its own ratings are complete. The goal belongs to the event's item. */
export function eventSafetyGoal(project: Project, event: HazardousEvent) {
  if (event.safetyGoalId) {
    const item = project.items.find(item => item.id === event.itemId);
    const goal = item?.safetyGoals?.find(candidate => candidate.id === event.safetyGoalId);
    if (!goal) return { label: `Goal missing from this item · ${event.safetyGoalId}` };
    const alignment = safetyGoalAlignment(goal, event);
    const note = alignment === "pending" ? " · Alignment pending" : alignment === "conflict" ? " · ASIL conflict" : "";
    return { goal, alignment, label: safetyGoalLabel(goal) + note };
  }
  if (!classificationRatingsComplete(event.classification)) return { label: "Assessment required" };
  return { label: effectiveAsil(event) === "QM" ? "Not required" : "Missing" };
}

/** References must resolve within the event's item and, when selected, its asset. */
export function eventReferencesComplete(project: Project, event: HazardousEvent): boolean {
  const item = project.items.find((candidate) => candidate.id === event.itemId);
  if (!item) return false;
  const asset = event.assetId ? item.assets.find((candidate) => candidate.id === event.assetId) : undefined;
  if (event.assetId && !asset) return false;
  const assets = asset ? [asset] : item.assets;
  return event.linkedDamageScenarioIds.every((id) => assets.some((candidate) => candidate.damageScenarios.some((damage) => damage.id === id)))
    && (!event.safetyGoalId || !!item.safetyGoals?.some((goal) => goal.id === event.safetyGoalId));
}

export function newHazardousEvent(partial: Partial<HazardousEvent> & Pick<HazardousEvent, "itemId">): HazardousEvent {
  const timestamp = nowIso();
  const severity = partial.classification?.severity ?? null;
  const exposure = partial.classification?.exposure ?? null;
  const controllability = partial.classification?.controllability ?? null;
  return {
    id: partial.id ?? uid("hev"),
    itemId: partial.itemId,
    assetId: partial.assetId,
    title: partial.title ?? "Hazardous event",
    malfunctioningBehavior: partial.malfunctioningBehavior ?? "",
    operationalSituation: partial.operationalSituation ?? "",
    hazard: partial.hazard ?? "",
    harm: partial.harm ?? "",
    affectedPersons: partial.affectedPersons ?? "Vehicle occupants and other road users",
    linkedDamageScenarioIds: partial.linkedDamageScenarioIds ?? [],
    safetyGoalId: partial.safetyGoalId,
    classification: {
      severity,
      exposure,
      controllability,
      severityRationale: partial.classification?.severityRationale ?? "",
      exposureRationale: partial.classification?.exposureRationale ?? "",
      controllabilityRationale: partial.classification?.controllabilityRationale ?? "",
      calculatedAsil: asilOf(severity ?? 0, exposure ?? 0, controllability ?? 0),
      assignedAsil: partial.classification?.assignedAsil,
      overrideReason: partial.classification?.overrideReason,
      source: partial.classification?.source ?? "engineer",
      decision: partial.classification?.decision ?? { status: "pending" },
    },
    createdAt: partial.createdAt ?? timestamp,
    updatedAt: partial.updatedAt ?? timestamp,
  };
}

export function damageWithinEventScope(event: HazardousEvent, source: { itemId?: string; assetId?: string }): boolean {
  return source.itemId === event.itemId && (!event.assetId || source.assetId === event.assetId);
}

export interface EventDamageLink {
  id: string;
  label: string;
  status: "linked" | "missing" | "outside";
}

/** Resolve each event's saved links in its own scope. Multiple events can cite the same evidence. */
export function safetyDamageTrace(project: Project) {
  const byEvent = new Map<string, EventDamageLink[]>();
  const linkedSources = new Map<string, string>();
  let invalidLinkCount = 0;
  const events = project.functionalSafety?.hazardousEvents ?? [];
  if (events.some(event => event.linkedDamageScenarioIds.length)) {
    const sources = new Map<string, { itemId: string; assetId: string; label: string }>();
    for (const item of project.items) for (const asset of item.assets) for (const damage of asset.damageScenarios) {
      sources.set(damage.id, { itemId: item.id, assetId: asset.id, label: `${recordRef(project, damage.id) ?? damage.id} · ${damage.title}` });
    }
    for (const event of events) {
      const links: EventDamageLink[] = [];
      for (const id of new Set(event.linkedDamageScenarioIds)) {
        const source = sources.get(id);
        if (source && damageWithinEventScope(event, source)) {
          linkedSources.set(id, source.label);
          links.push({ id, label: source.label, status: "linked" });
        } else {
          invalidLinkCount++;
          links.push(source
            ? { id, label: `Outside event scope · ${source.label}`, status: "outside" }
            : { id, label: `Missing damage scenario · ${id}`, status: "missing" });
        }
      }
      byEvent.set(event.id, links);
    }
  }
  return { byEvent, linkedSources, invalidLinkCount };
}

export function legacyHaraCandidates(project: Project): HazardousEvent[] {
  const { linkedSources } = safetyDamageTrace(project);
  const candidates: HazardousEvent[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const damage of asset.damageScenarios) {
    if (linkedSources.has(damage.id)) continue;
    const hara = damage.hara;
    const safetyImpact = damage.impact.safety;
    candidates.push(newHazardousEvent({
      itemId: item.id,
      assetId: asset.id,
      title: damage.title,
      malfunctioningBehavior: `Loss, corruption or unintended behaviour of ${asset.name}`,
      operationalSituation: "Vehicle operating within the defined item context",
      hazard: damage.description || damage.title,
      harm: safetyImpact === null ? "Safety impact awaits assessment" : safetyImpact >= 3
        ? "Potential severe or fatal injury resulting from the hazardous vehicle behaviour"
        : safetyImpact > 0
          ? "Potential injury resulting from the hazardous vehicle behaviour"
          : "No safety harm has been substantiated; engineer review required",
      affectedPersons: "Vehicle occupants and other road users",
      linkedDamageScenarioIds: [damage.id],
      safetyGoalId: damage.safetyGoalId,
      classification: {
        severity: hara?.severity ?? null,
        exposure: hara?.exposure ?? null,
        controllability: hara?.controllability ?? null,
        severityRationale: "",
        exposureRationale: "",
        controllabilityRationale: "",
        calculatedAsil: damageAsil(damage) ?? "QM",
        source: "tara-derived",
        decision: { status: "pending" },
      },
    }));
  }
  return candidates;
}

export function safetySummary(project: Project, trace = safetyDamageTrace(project)): SafetySummary {
  const events = functionalSafetyState(project).hazardousEvents;
  const asilCounts: Record<Asil, number> = { QM: 0, A: 0, B: 0, C: 0, D: 0 };
  for (const event of events) {
    if (classificationRatingsComplete(event.classification)) asilCounts[effectiveAsil(event)]++;
  }
  return {
    eventCount: events.length,
    acceptedCount: events.filter((event) => event.classification.decision.status === "accepted").length,
    pendingCount: events.filter((event) => event.classification.decision.status === "pending").length,
    goalCount: allSafetyGoals(project).length,
    linkedCyberDamageCount: trace.linkedSources.size,
    asilCounts,
  };
}

export function safetyReadiness(project: Project): SafetyReadiness {
  const state = functionalSafetyState(project);
  const events = state.hazardousEvents;
  const started = events.length > 0;
  const incompleteDefinition = events.filter((event) => !eventDefinitionComplete(event));
  const incompleteClassification = events.filter((event) => !classificationComplete(event.classification));
  const pending = events.filter((event) => event.classification.decision.status !== "accepted");
  const goalsById = new Map(allSafetyGoals(project).map((goal) => [goal.id, goal]));
  const missingGoal: HazardousEvent[] = [];
  const pendingGoal: HazardousEvent[] = [];
  const weakGoal: HazardousEvent[] = [];
  const pendingAlignment: HazardousEvent[] = [];
  for (const event of events) {
    const goal = event.safetyGoalId ? goalsById.get(event.safetyGoalId) : undefined;
    if (goal && goal.itemId === event.itemId) {
      const alignment = safetyGoalAlignment(goal, event);
      if (alignment === "conflict") weakGoal.push(event);
      if (alignment === "pending") pendingAlignment.push(event);
    } else if (!classificationRatingsComplete(event.classification)) pendingGoal.push(event);
    else if (effectiveAsil(event) !== "QM") missingGoal.push(event);
  }
  // FTTI is not applicable to every goal, so a missing one is informational only.
  const noFtti = allSafetyGoals(project).filter((goal) => goal.asil !== "QM" && !goal.faultTolerantTimeInterval?.trim()).length;
  const ftti = noFtti ? ` FTTI not specified for ${noFtti} goal${noFtti === 1 ? "" : "s"} (informational).` : "";
  const incompleteGoals = allSafetyGoals(project).filter((goal) => goal.asil !== "QM" && (!goal.safeState?.trim() || !goal.verificationCriteria?.trim()));
  const unlinked = events.filter((event) => event.linkedDamageScenarioIds.length === 0);
  const invalidReferences = events.filter((event) => !eventReferencesComplete(project, event));

  const checks: SafetyReadinessCheck[] = [
    {
      id: "item-definition",
      label: "Item definition",
      detail: project.items.length && project.items.every((item) => item.description.trim())
        ? `${project.items.length} item definition${project.items.length === 1 ? " is" : "s are"} available.`
        : "Every HARA item needs a defined system boundary and operating context.",
      state: project.items.length && project.items.every((item) => item.description.trim()) ? "passed" : "blocking",
      eventIds: [],
    },
    {
      id: "hazardous-events",
      label: "Hazardous-event coverage",
      detail: events.length ? `${events.length} hazardous event${events.length === 1 ? "" : "s"} recorded.` : "Record or derive at least one hazardous event.",
      state: events.length ? "passed" : "blocking",
      eventIds: [],
    },
    {
      id: "event-definition",
      label: "Event definition completeness",
      detail: incompleteDefinition.length ? `${incompleteDefinition.length} event${incompleteDefinition.length === 1 ? " is" : "s are"} missing situation, hazard, harm or affected-person context.` : "Every hazardous event has the required context.",
      state: incompleteDefinition.length ? "blocking" : "passed",
      eventIds: incompleteDefinition.map((event) => event.id),
    },
    {
      id: "event-references",
      label: "Event reference integrity",
      detail: invalidReferences.length
        ? `${invalidReferences.length} event${invalidReferences.length === 1 ? " has" : "s have"} a missing or out-of-scope item, asset, damage scenario or safety-goal reference.`
        : "Every event reference resolves within its item and selected asset.",
      state: invalidReferences.length ? "blocking" : "passed",
      eventIds: invalidReferences.map((event) => event.id),
    },
    {
      id: "classification",
      label: "S/E/C rationale",
      detail: incompleteClassification.length ? `${incompleteClassification.length} classification${incompleteClassification.length === 1 ? " needs" : "s need"} complete S/E/C selections and rationales.` : "Every S/E/C classification is fully justified.",
      state: incompleteClassification.length ? "blocking" : "passed",
      eventIds: incompleteClassification.map((event) => event.id),
    },
    {
      id: "classification-review",
      label: "Engineer acceptance",
      detail: pending.length ? `${pending.length} classification${pending.length === 1 ? " is" : "s are"} awaiting engineer acceptance.` : "Every classification has an explicit engineer acceptance.",
      state: pending.length ? "blocking" : "passed",
      eventIds: pending.map((event) => event.id),
    },
    {
      id: "safety-goal-trace",
      label: "Safety-goal traceability",
      detail: missingGoal.length ? `${missingGoal.length} ASIL event${missingGoal.length === 1 ? " has" : "s have"} no safety goal.`
        : pendingGoal.length ? "Complete the outstanding event ratings to determine which safety goals are required." : "Every rated ASIL event is linked to a safety goal.",
      state: missingGoal.length ? "blocking" : pendingGoal.length ? "warning" : "passed",
      eventIds: [...missingGoal, ...pendingGoal].map((event) => event.id),
    },
    {
      id: "goal-integrity",
      label: "Goal integrity",
      detail: weakGoal.length
        ? `${weakGoal.length} safety goal${weakGoal.length === 1 ? " is" : "s are"} assigned below the linked event ASIL.`
        : incompleteGoals.length
          ? `${incompleteGoals.length} safety goal${incompleteGoals.length === 1 ? " needs" : "s need"} a safe state and verification criteria.${ftti}`
          : pendingAlignment.length ? `Complete the linked event ratings to check goal alignment.${ftti}` : `No outstanding goal integrity checks.${ftti}`,
      state: weakGoal.length ? "blocking" : incompleteGoals.length || pendingAlignment.length ? "warning" : "passed",
      eventIds: [...weakGoal, ...pendingAlignment].map((event) => event.id),
    },
    {
      id: "cyber-interface",
      label: "TARA interface",
      detail: invalidReferences.length ? "Resolve missing or out-of-scope event references before relying on TARA traceability." : unlinked.length ? `${unlinked.length} HARA event${unlinked.length === 1 ? " has" : "s have"} no cybersecurity damage-scenario link.` : "Every HARA event is linked to the TARA evidence graph.",
      state: invalidReferences.length ? "blocking" : unlinked.length ? "warning" : "passed",
      eventIds: [...new Set([...unlinked, ...invalidReferences].map((event) => event.id))],
    },
    {
      id: "reviewer",
      label: "Independent review assignment",
      // A baseline approved before independence was enforced stays approved: its
      // owner/reviewer fields are locked, so blocking it would leave only "Create next
      // revision", discarding a valid approval. It warns instead; the next revision is gated.
      detail: !state.reviewer?.trim() ? "Assign a functional-safety reviewer before approval."
        : reviewerIsOwner(state) && state.status === "approved" ? `Approved with ${state.reviewer.trim()} as both owner and reviewer, before independent review was required. The next revision needs a different reviewer.`
        : reviewerIsOwner(state) ? `The reviewer (${state.reviewer.trim()}) is also the analysis owner. Assign a different person as independent reviewer before approval.`
        : `Review responsibility is assigned to ${state.reviewer.trim()}.`,
      state: !state.reviewer?.trim() ? "blocking" : !reviewerIsOwner(state) ? "passed" : state.status === "approved" ? "warning" : "blocking",
      eventIds: [],
    },
  ];
  const blockers = checks.filter((check) => check.state === "blocking").length;
  const warnings = checks.filter((check) => check.state === "warning").length;
  const passed = checks.filter((check) => check.state === "passed").length;
  const score = started ? Math.round(((passed + warnings * 0.5) / checks.length) * 100) : 0;
  return { started, score, passed, warnings, blockers, checks };
}

export function safetyFingerprint(project: Project): string {
  const state = functionalSafetyState(project);
  const assetIds = new Set(state.hazardousEvents.map((event) => event.assetId));
  const damageIds = new Set(state.hazardousEvents.flatMap((event) => event.linkedDamageScenarioIds));
  return evidenceFingerprint({
    // Version 3 requires review under explicit unset ratings and reference/range validation.
    // Version 2 introduced the operating context and linked evidence below.
    fingerprintVersion: 3,
    standardVersion: state.standardVersion,
    scope: { description: project.description, vehicleType: project.vehicleType },
    items: project.items.map((item) => ({
      id: item.id, name: item.name, description: item.description, components: item.components,
      assets: item.assets
        .filter((asset) => assetIds.has(asset.id) || asset.damageScenarios.some((damage) => damageIds.has(damage.id)))
        .map((asset) => ({
          id: asset.id, name: asset.name, description: asset.description,
          damageScenarios: asset.damageScenarios.filter((damage) => damageIds.has(damage.id)),
        })),
    })),
    hazardousEvents: state.hazardousEvents,
    safetyGoals: project.items.map((item) => ({ itemId: item.id, goals: item.safetyGoals ?? [] })),
  });
}
