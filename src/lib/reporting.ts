import { streamChat, type StreamHandlers } from "./ai";
import { evidenceCounts, evidenceFingerprint } from "./evidence";
import {
  ASSESSMENT_MODEL_VERSION,
  attackPathRisk,
  isRiskAcceptable,
  projectReadiness,
  summarizeProject,
  threatRisk,
  uid,
} from "./engine";
import { controlsOf, isImplemented } from "./controls";
import { controlEvidenceAdvisories } from "./control-evidence";
import { activeProvider, OFFLINE_PROVIDER, providerCandidates } from "./providers";
import { riskModelOf } from "./risk-model";
import { isDefaultReadinessPolicy, isTreated, readinessPolicyOf } from "./readiness-policy";
import { annexMapping, type AnnexMappingResult } from "./annex-mapping";
import { standardsCoverage, type CoverageRow } from "./standards-coverage";
import {
  effectiveAsil,
  functionalSafetyState,
  safetyFingerprint,
  safetyReadiness,
  safetySummary,
} from "./safety";
import {
  type AssuranceReadiness,
  type AssuranceReadinessCheck,
  type AssuranceSummary,
  assuranceReadiness,
  assuranceState,
  assuranceSummary,
} from "./assurance";
import { CAL_QUALIFIER, CAL_TABLE, recordedResidualRisk, treatmentComplete, treatmentSummary } from "./treatment";
import type {
  AiEvidenceAssurance,
  AiEvidenceProviderTrace,
  AiSettings,
  Cal,
  CybersecurityClaim,
  CybersecurityGoal,
  FeasibilityMethod,
  Project,
  ReportAudience,
  ReportNarrativeDraft,
  ReportSourceRef,
  ReportStudioState,
  ReportWorkflowStatus,
  RiskTreatmentOption,
  RiskValue,
} from "./types";

export const REPORT_TEMPLATE = {
  id: "tara-professional-assessment",
  name: "oxTARA Professional Assessment",
  version: "1.0.0",
} as const;

export const REPORT_EDITIONS: Record<ReportAudience, { label: string; short: string; purpose: string }> = {
  executive: {
    label: "Executive brief",
    short: "Executive",
    purpose: "Decision-focused risk posture, treatment priorities and release implications.",
  },
  engineering: {
    label: "Engineering TARA",
    short: "Engineering",
    purpose: "Detailed assets, threats, attack paths, feasibility and control coverage.",
  },
  audit: {
    label: "Assurance evidence pack",
    short: "Assurance",
    purpose: "Traceability, review decisions, methodology and work-product completeness.",
  },
  supplier: {
    label: "Supplier handoff",
    short: "Supplier",
    purpose: "Scoped requirements, shared risks and expected cybersecurity treatments.",
  },
};

export interface ReportReadinessCheck {
  id: string;
  label: string;
  detail: string;
  state: "passed" | "warning" | "blocking";
  sourceRefs: ReportSourceRef[];
}

export interface ReportReadiness {
  score: number;
  passed: number;
  warnings: number;
  blockers: number;
  checks: ReportReadinessCheck[];
}

export interface ReportClaim {
  id: string;
  title: string;
  statement: string;
  kind: "scope" | "risk" | "safety" | "architecture" | "evidence" | "treatment" | "assurance";
  confidence: "deterministic" | "reviewed-ai";
  sourceRefs: ReportSourceRef[];
}

export interface PriorityRiskRow {
  itemId: string;
  itemName: string;
  assetId: string;
  assetName: string;
  threatId: string;
  threatTitle: string;
  risk: RiskValue | null;
  pathCount: number;
  controlCount: number;
  implementedControlCount: number;
  treatmentState: "covered" | "gap" | "acceptable" | "assessment";
}

export function reportStudioState(project: Project): ReportStudioState {
  return {
    audience: project.reportStudio?.audience ?? "engineering",
    status: project.reportStudio?.status ?? "draft",
    revision: Math.max(1, project.reportStudio?.revision ?? 1),
    templateId: project.reportStudio?.templateId ?? REPORT_TEMPLATE.id,
    templateVersion: project.reportStudio?.templateVersion ?? REPORT_TEMPLATE.version,
    owner: project.reportStudio?.owner,
    reviewer: project.reportStudio?.reviewer,
    approvalNote: project.reportStudio?.approvalNote,
    updatedAt: project.reportStudio?.updatedAt,
    baselineFingerprint: project.reportStudio?.baselineFingerprint,
    narrative: project.reportStudio?.narrative,
  };
}

export function reportFingerprint(project: Project, method: FeasibilityMethod): string {
  const policy = readinessPolicyOf(project);
  return evidenceFingerprint({
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      vehicleType: project.vehicleType,
      version: project.version,
      standard: project.standard,
      items: project.items,
      architecture: project.architecture,
      functionalSafety: project.functionalSafety,
      // The assurance case gates publication (see the `assurance-case` check), so a change to it
      // must demote an approved report the same way a change to the analysis does. Included only
      // when present, so the key is entirely absent from the hashed payload for a project that
      // predates the assurance case (`canonicalJson`, governance.ts, omits undefined keys rather
      // than rendering them) — adding it unconditionally would change every such project's
      // fingerprint and demote reports approved before the assurance case existed.
      ...(project.assurance ? { assurance: project.assurance } : {}),
      // Same reasoning as `assurance` above: a custom risk model changes every risk-derived
      // value in the report, so it must demote an approved baseline too — but only when set, so
      // a project that predates this feature hashes an identical payload to before and keeps its
      // exact pre-existing fingerprint.
      ...(project.riskModel ? { riskModel: project.riskModel } : {}),
      // The readiness policy changes what the report claims about treatment, so an approved
      // report must notice a switch. The fingerprint carries the policy the report actually
      // applies (an invalid stored value falls back to the default), omitted whenever that
      // policy is the default so untouched projects keep their fingerprint.
      ...(isDefaultReadinessPolicy(policy) ? {} : { readinessPolicy: { treatment: policy.treatment } }),
      // Control status/owner used to live inside `items` and were hashed there; the registry
      // moves them out, so it is hashed here. Conditional on non-empty so a project without
      // controls keeps its pre-registry fingerprint.
      ...(project.controls?.length ? { controls: project.controls } : {}),
      // Evidence changes the control appendix, readiness gates and treatment claims.
      // Hash the full records: their digests alone cannot detect an altered payload.
      ...(project.continuousAssurance?.testEvidence?.length
        ? { testEvidence: project.continuousAssurance.testEvidence }
        : {}),
      aiEvidence: (project.aiEvidence ?? []).map((record) => ({
        id: record.id,
        outputFingerprint: record.outputFingerprint,
        decision: record.decision,
        linkedEntities: record.linkedEntities,
      })),
    },
    method,
    assessmentModelVersion: ASSESSMENT_MODEL_VERSION,
    // `name` is pinned to its pre-rebrand string rather than read from
    // REPORT_TEMPLATE. This object feeds the fingerprint, and the fingerprint is
    // what an approved report stores as its baseline -- so letting a
    // display-only rename through here would silently mark every
    // already-approved report as drifted from the analysis it was approved
    // against. `id` and `version` stay live: those are the template's actual
    // identity, and a real template revision *should* move the fingerprint.
    // Same hazard the `assurance` key above documents, from the other
    // direction.
    reportTemplate: {
      id: REPORT_TEMPLATE.id,
      name: "Tara Professional Assessment",
      version: REPORT_TEMPLATE.version,
    },
  });
}

/** Current publication status; the stored approval remains intact as review history. */
export function reportPublicationState(project: Project, method: FeasibilityMethod): { status: ReportWorkflowStatus; baselineCurrent: boolean } {
  const studio = reportStudioState(project);
  const baselineCurrent = !!studio.baselineFingerprint && studio.baselineFingerprint === reportFingerprint(project, method);
  return { status: studio.status === "approved" && !baselineCurrent ? "draft" : studio.status, baselineCurrent };
}

function projectRef(project: Project): ReportSourceRef {
  return { kind: "project", id: project.id, label: project.name };
}

function itemRefs(project: Project): ReportSourceRef[] {
  return project.items.map((item) => ({ kind: "item", id: item.id, label: item.name }));
}

function assetRefs(project: Project): ReportSourceRef[] {
  return project.items.flatMap((item) => item.assets.map((asset) => ({
    kind: "asset" as const,
    id: asset.id,
    label: `${item.name} / ${asset.name}`,
  })));
}

export function priorityRisks(project: Project, method: FeasibilityMethod): PriorityRiskRow[] {
  const model = riskModelOf(project);
  const policy = readinessPolicyOf(project);
  const rows: PriorityRiskRow[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const risk = threatRisk(asset, threat, method, model);
    const linked = controlsOf(project, threat);
    rows.push({
      itemId: item.id,
      itemName: item.name,
      assetId: asset.id,
      assetName: asset.name,
      threatId: threat.id,
      threatTitle: threat.title,
      risk,
      pathCount: threat.attackPaths.length,
      controlCount: linked.length,
      implementedControlCount: linked.filter(({ control }) => isImplemented(control)).length,
      treatmentState: risk === null ? "assessment" : isRiskAcceptable(risk, model) ? "acceptable" : isTreated(project, threat, policy) ? "covered" : "gap",
    });
  }
  return rows.sort((a, b) => (b.risk ?? 6) - (a.risk ?? 6) || b.pathCount - a.pathCount || a.threatTitle.localeCompare(b.threatTitle));
}

export interface TreatmentDecisionRow {
  itemId: string;
  itemName: string;
  assetId: string;
  assetName: string;
  threatId: string;
  threatTitle: string;
  pathId: string;
  pathTitle: string;
  initialRisk: RiskValue;
  /** True once the path carries a recorded `RiskTreatmentDecision` at all — distinct from
   * `decisionComplete`, which additionally requires a non-blank rationale (`treatmentComplete`). */
  hasDecision: boolean;
  decisionComplete: boolean;
  option?: RiskTreatmentOption;
  rationale?: string;
  /** Null until explicit valid residual ratings accompany a complete decision. */
  residualRisk: RiskValue | null;
}

/**
 * One row per attack path whose initial risk exceeds the acceptable threshold
 * (`isRiskAcceptable`), across the whole project — the same population `treatmentSummary`
 * (treatment.ts) counts, but with the per-path detail a report table needs: which asset and
 * threat it belongs to, the recorded option and rationale (if any), and initial vs. residual
 * risk (`attackPathRisk` / `residualRisk`, both asset-first). Reused by `reportClaims`,
 * `ReportDocument` and `reportExport` so the same population is never assembled twice.
 */
export function treatmentDecisionRows(project: Project, method: FeasibilityMethod): TreatmentDecisionRow[] {
  const model = riskModelOf(project);
  const rows: TreatmentDecisionRow[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          const initialRisk = attackPathRisk(asset, path, method, model);
          if (initialRisk === null || isRiskAcceptable(initialRisk, model)) continue;
          rows.push({
            itemId: item.id,
            itemName: item.name,
            assetId: asset.id,
            assetName: asset.name,
            threatId: threat.id,
            threatTitle: threat.title,
            pathId: path.id,
            pathTitle: path.title,
            initialRisk,
            hasDecision: !!path.treatment,
            decisionComplete: treatmentComplete(path),
            option: path.treatment?.option,
            rationale: path.treatment?.rationale,
            residualRisk: recordedResidualRisk(asset, path, method, model),
          });
        }
      }
    }
  }
  return rows.sort((a, b) => b.initialRisk - a.initialRisk || a.threatTitle.localeCompare(b.threatTitle));
}

/**
 * De-duplicates by `kind:id`, keeping each entity's first occurrence. Two goal-scoped
 * assurance checks can both fire for the same goal at once (e.g. "goal-claim-coverage"
 * and "goal-cal" — a goal can lack both a claim and a CAL simultaneously), and
 * `assuranceCheckRefs` resolves each failing check independently, so the same goal
 * would otherwise appear twice in one traceability list. Pre-existing before "goal-cal"
 * existed too ("goal-definition" + "goal-claim-coverage" can already double up a goal),
 * just rarer until almost every goal started tripping goal-cal.
 */
function dedupeRefs(refs: ReportSourceRef[]): ReportSourceRef[] {
  const seen = new Set<string>();
  const out: ReportSourceRef[] = [];
  for (const ref of refs) {
    const key = `${ref.kind}:${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

/**
 * Resolves one assurance check's `refIds` into report source refs.
 *
 * `AssuranceReadinessCheck.refIds` is deliberately a mixed reference space (see its
 * comment in assurance.ts) — which entity kind it holds depends on the check — so the
 * mapping onto `ReportSourceRef.kind` lives here, beside the report check that surfaces
 * them, rather than being guessed by a consumer.
 */
function assuranceCheckRefs(project: Project, check: AssuranceReadinessCheck): ReportSourceRef[] {
  const state = assuranceState(project);
  if (check.id === "case-started") return [];
  if (check.id === "goal-coverage") {
    const threats = project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios));
    return check.refIds.map((id) => ({
      kind: "threat" as const,
      id,
      label: threats.find((threat) => threat.id === id)?.title.trim() || "Untitled threat scenario",
    }));
  }
  if (check.id === "treatment-decisions") {
    const paths = project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.flatMap((threat) => (
      threat.attackPaths.map((path) => ({ path, threat }))
    ))));
    return check.refIds.map((id) => {
      const match = paths.find(({ path }) => path.id === id);
      return {
        kind: "attackPath" as const,
        id,
        label: match ? `${match.threat.title} — ${match.path.title}` : "Untitled attack path",
      };
    });
  }
  if (check.id === "goal-definition" || check.id === "goal-claim-coverage" || check.id === "goal-cal") {
    return check.refIds.map((id) => ({
      kind: "cybersecurityGoal" as const,
      id,
      label: state.goals.find((goal) => goal.id === id)?.statement.trim() || "Untitled cybersecurity goal",
    }));
  }
  // "claim-definition", "claim-acceptance" and "claim-goal-link" — the remaining
  // checks, all claim-scoped.
  return check.refIds.map((id) => ({
    kind: "cybersecurityClaim" as const,
    id,
    label: state.claims.find((claim) => claim.id === id)?.statement.trim() || "Untitled cybersecurity claim",
  }));
}

export function reportReadiness(project: Project, method: FeasibilityMethod): ReportReadiness {
  const model = riskModelOf(project);
  const policy = readinessPolicyOf(project);
  const assets = project.items.flatMap((item) => item.assets);
  const threats = assets.flatMap((asset) => asset.threatScenarios.map((threat) => ({ asset, threat })));
  const highWithoutTreatment = threats.filter(({ asset, threat }) => threat.attackPaths.some((path) => { const risk = attackPathRisk(asset, path, method, model); return risk !== null && !isRiskAcceptable(risk, model); }) && !isTreated(project, threat, policy));
  const unassessed = threats.filter(({ asset, threat }) => threatRisk(asset, threat, method, model) === null);
  const withoutPaths = threats.filter(({ threat }) => threat.attackPaths.length === 0);
  const evidence = evidenceCounts(project);
  const architecture = project.architecture;
  const studio = reportStudioState(project);
  const safetyState = functionalSafetyState(project);
  const safetyGate = safetyReadiness(project);
  const safetyEvents = safetyState.hazardousEvents;
  const safetyBaselineCurrent = safetyState.status === "approved" && safetyState.baselineFingerprint === safetyFingerprint(project);

  // The two Phase 3 gates. Both read the same domain functions the Assurance workbench
  // reads, so that workspace and this report cannot disagree about whether the project is
  // publishable — before this, section 06 could report every gate passed while section 07
  // printed "Undecided" rows directly below it, and a report could be approved with zero
  // treatment decisions recorded and blocking assurance failures open.
  const treatmentDecisions = treatmentSummary(project, method);
  const treatmentRows = treatmentDecisionRows(project, method);
  const undecidedRows = treatmentRows.filter((row) => !row.decisionComplete);
  const undecidedCount = treatmentDecisions.required - treatmentDecisions.decided;
  const assurance = assuranceState(project);
  const assuranceGate = assuranceReadiness(project, method);
  const assuranceStarted = assurance.goals.length > 0 || assurance.claims.length > 0;
  // Risk treatment already has its own first-class report gate immediately above. Keep
  // it in the Assurance workbench's readiness calculation, but do not count the same
  // missing decision twice in the report's publication-gate list.
  const assuranceCaseChecks = assuranceGate.checks.filter((check) => check.id !== "treatment-decisions");
  const assuranceFailing = assuranceCaseChecks.filter((check) => check.state !== "passed");
  const assuranceBlockers = assuranceCaseChecks.filter((check) => check.state === "blocking").length;
  const evidenceAdvisories = controlEvidenceAdvisories(project);
  const unverifiedControls = evidenceAdvisories.filter((advisory) => advisory.kind === "unverified");
  const failingControls = evidenceAdvisories.filter((advisory) => advisory.kind === "failing");
  const invalidControls = evidenceAdvisories.filter((advisory) => advisory.kind === "invalid");
  const anyControlEvidence = (project.continuousAssurance?.testEvidence ?? []).some((record) => (record.controlIds ?? []).length > 0);

  const checks: ReportReadinessCheck[] = [
    {
      id: "assessment-quality", label: "Assessment quality",
      detail: unassessed.length ? `${unassessed.length} threat scenario(s) have missing paths, missing damage evidence, broken damage links, or invalid ratings.` : "Every threat has valid impact and feasibility evidence.",
      state: unassessed.length ? "blocking" : threats.length ? "passed" : "warning",
      sourceRefs: unassessed.map(({ threat }) => ({ kind: "threat", id: threat.id, label: threat.title })),
    },
    {
      id: "scope",
      label: "Scope and item definition",
      detail: project.items.length && project.description.trim()
        ? `${project.items.length} item definition${project.items.length === 1 ? "" : "s"} in scope.`
        : "Add a project description and at least one item definition.",
      state: project.items.length && project.description.trim() ? "passed" : "blocking",
      sourceRefs: [projectRef(project), ...itemRefs(project)],
    },
    {
      id: "assets",
      label: "Asset coverage",
      detail: assets.length ? `${assets.length} asset${assets.length === 1 ? "" : "s"} identified.` : "No assets are available for assessment.",
      state: assets.length ? "passed" : "blocking",
      sourceRefs: assetRefs(project),
    },
    {
      id: "paths",
      label: "Attack-path completeness",
      detail: withoutPaths.length ? `${withoutPaths.length} threat${withoutPaths.length === 1 ? " has" : "s have"} no attack path.` : "Every threat has at least one attack path.",
      state: withoutPaths.length ? "blocking" : "passed",
      sourceRefs: withoutPaths.map(({ threat }) => ({ kind: "threat", id: threat.id, label: threat.title })),
    },
    {
      id: "treatment",
      label: "Priority-risk treatment",
      detail: highWithoutTreatment.length
        ? (policy.treatment === "verified"
          ? `${highWithoutTreatment.length} risk${highWithoutTreatment.length === 1 ? " has" : "s have"} no verified, tested control.`
          : `${highWithoutTreatment.length} risk${highWithoutTreatment.length === 1 ? " has" : "s have"} no mitigation.`)
        : (policy.treatment === "verified"
          ? "Every assessed risk above the acceptance threshold has a verified control with passing evidence."
          : "Every assessed risk above the acceptance threshold has a proposed treatment."),
      state: highWithoutTreatment.length ? "blocking" : "passed",
      sourceRefs: highWithoutTreatment.map(({ threat }) => ({ kind: "threat", id: threat.id, label: threat.title })),
    },
    {
      // Distinct from "treatment" above: that check asks whether a control was proposed,
      // this one asks whether the ISO/SAE 21434 avoid / reduce / share / retain decision
      // was recorded with the rationale an auditor reads. A threat can carry mitigations
      // and still have no decision on any of its attack paths.
      id: "treatment-decisions",
      label: "Treatment-decision completeness",
      detail: !treatmentDecisions.required
        ? "No attack path exceeds the acceptable risk threshold; no formal risk-treatment decision is required."
        : undecidedCount
          ? `${undecidedCount} of ${treatmentDecisions.required} attack path${treatmentDecisions.required === 1 ? "" : "s"} above the acceptable risk threshold ${undecidedCount === 1 ? "has" : "have"} no recorded avoid / reduce / share / retain decision with a rationale.`
          : `Every attack path above the acceptable risk threshold (${treatmentDecisions.required}) carries a recorded decision with a rationale.`,
      state: undecidedCount ? "blocking" : "passed",
      // The undecided paths when there are any — the rows an engineer has to act on — and
      // otherwise the decided ones, which are the evidence for the pass. Empty only when
      // no path requires a decision at all, where there is nothing to trace.
      sourceRefs: (undecidedRows.length ? undecidedRows : treatmentRows).map((row) => ({
        kind: "attackPath" as const,
        id: row.pathId,
        label: `${row.threatTitle} — ${row.pathTitle}`,
      })),
    },
    {
      // Test outcomes advise the engineer; records with broken integrity block publication.
      id: "control-evidence",
      label: "Control evidence",
      detail: invalidControls.length
        ? `${invalidControls.length} control(s) have evidence with invalid integrity or timestamps. Review the sealed records before publication.`
        : evidenceAdvisories.length
        ? `${unverifiedControls.length} control${unverifiedControls.length === 1 ? "" : "s"} marked implemented or verified without passing evidence; ${failingControls.length} with failing latest evidence.`
        : anyControlEvidence ? "Every implemented control has passing evidence." : "No controls carry evidence yet.",
      state: invalidControls.length ? "blocking" : evidenceAdvisories.length ? "warning" : "passed",
      sourceRefs: evidenceAdvisories.map((advisory) => ({ kind: "control" as const, id: advisory.controlId, label: advisory.title })),
    },
    {
      id: "architecture",
      label: "Architecture evidence",
      detail: architecture?.elements.length && architecture.flows.length
        ? `${architecture.elements.length} elements and ${architecture.flows.length} interactions modeled.`
        : "Architecture or data-flow evidence is incomplete.",
      state: architecture?.elements.length && architecture.flows.length ? "passed" : "warning",
      sourceRefs: architecture ? [{ kind: "architecture", id: "architecture", label: architecture.diagramName ?? "Architecture model" }] : [],
    },
    {
      id: "ai-review",
      label: "AI evidence decisions",
      detail: evidence.pending + evidence.edited
        ? `${evidence.pending} pending and ${evidence.edited} changed AI evidence record${evidence.pending + evidence.edited === 1 ? "" : "s"}.`
        : `${evidence.accepted} accepted AI evidence record${evidence.accepted === 1 ? "" : "s"}; no pending review.`,
      state: evidence.pending + evidence.edited ? "warning" : "passed",
      sourceRefs: (project.aiEvidence ?? []).filter((record) => record.decision.status !== "rejected").map((record) => ({
        kind: "aiEvidence" as const,
        id: record.id,
        label: record.actionLabel,
      })),
    },
    {
      id: "functional-safety",
      label: "Functional-safety interface",
      detail: !safetyEvents.length
        ? "No formal HARA hazardous events are recorded; the report will identify the safety interface as not assessed."
        : safetyGate.blockers
          ? `${safetyEvents.length} HARA event${safetyEvents.length === 1 ? " is" : "s are"} recorded with ${safetyGate.blockers} blocking functional-safety gate${safetyGate.blockers === 1 ? "" : "s"}.`
          : safetyBaselineCurrent
            ? `Functional-safety revision R${safetyState.revision} is approved and current.`
            : `HARA content is complete but functional-safety revision R${safetyState.revision} is not an approved current baseline.`,
      state: !safetyEvents.length ? "warning" : safetyGate.blockers ? "blocking" : safetyBaselineCurrent ? "passed" : "warning",
      sourceRefs: safetyEvents.map((event) => ({ kind: "hazardousEvent" as const, id: event.id, label: `${event.title} (${effectiveAsil(event)})` })),
    },
    {
      // Surfaces `assuranceReadiness` — the same gate the Assurance workbench's inspector
      // shows — rather than re-deriving the clause 9.4–9.5 rules here. An unstarted case
      // is advisory in the same way an unrecorded HARA is above; a case that exists but
      // fails its own gates is blocking.
      id: "assurance-case",
      label: "Cybersecurity assurance case",
      detail: assuranceBlockers
        ? `${assuranceBlockers} assurance gate${assuranceBlockers === 1 ? " is" : "s are"} blocking the case (clauses 9.4–9.5): ${assuranceFailing.filter((check) => check.state === "blocking").map((check) => check.label).join("; ")}.`
        : !assuranceStarted
          ? "No cybersecurity goals or claims are recorded; the assurance case (ISO/SAE 21434 clauses 9.4–9.5) has not been started."
          : assuranceFailing.length
            ? `${assuranceFailing.length} assurance gate${assuranceFailing.length === 1 ? "" : "s"} still need${assuranceFailing.length === 1 ? "s" : ""} attention: ${assuranceFailing.map((check) => check.label).join("; ")}.`
            : `${assurance.goals.length} cybersecurity goal${assurance.goals.length === 1 ? "" : "s"} and ${assurance.claims.length} claim${assurance.claims.length === 1 ? "" : "s"} are recorded, and every assurance gate passes.`,
      state: assuranceBlockers ? "blocking" : !assuranceStarted || assuranceFailing.length ? "warning" : "passed",
      // The failing checks' own refIds, resolved to their real entities; when nothing is
      // failing, the goals and claims that make up the case, so the passing gate is still
      // traceable to the records it passed on.
      sourceRefs: assuranceFailing.length
        ? dedupeRefs(assuranceFailing.flatMap((check) => assuranceCheckRefs(project, check)))
        : [
          ...assurance.goals.map((goal) => ({ kind: "cybersecurityGoal" as const, id: goal.id, label: goal.statement.trim() || "Untitled cybersecurity goal" })),
          ...assurance.claims.map((claim) => ({ kind: "cybersecurityClaim" as const, id: claim.id, label: claim.statement.trim() || "Untitled cybersecurity claim" })),
        ],
    },
    {
      id: "narrative",
      label: "Narrative review",
      detail: studio.narrative?.decision.status === "pending"
        ? "The AI-authored narrative is awaiting an engineer decision."
        : studio.narrative?.decision.status === "accepted"
          ? "The report narrative has an explicit engineer acceptance."
          : "The deterministic executive briefing will be used.",
      state: studio.narrative?.decision.status === "pending" ? "warning" : "passed",
      sourceRefs: studio.narrative?.evidenceRefs ?? [],
    },
    {
      id: "review-assignment",
      label: "Review assignment",
      detail: studio.reviewer?.trim()
        ? `Review responsibility is assigned to ${studio.reviewer.trim()}.`
        : "Assign an accountable reviewer before approving the report baseline.",
      state: studio.reviewer?.trim() ? "passed" : "blocking",
      sourceRefs: [projectRef(project)],
    },
  ];
  const blockers = checks.filter((check) => check.state === "blocking").length;
  const warnings = checks.filter((check) => check.state === "warning").length;
  const passed = checks.filter((check) => check.state === "passed").length;
  const score = Math.max(0, Math.round(((passed + warnings * 0.5) / checks.length) * 100));
  return { score, passed, warnings, blockers, checks };
}

export function reportClaims(project: Project, method: FeasibilityMethod): ReportClaim[] {
  const summary = summarizeProject(project, method);
  const readiness = projectReadiness(project, method);
  const risks = priorityRisks(project, method);
  const model = riskModelOf(project);
  // C-002 states an obligation ("N threat scenarios ... require an explicit treatment
  // decision"), so its population is the project's own acceptable threshold
  // (`!isRiskAcceptable`), never a fixed `risk >= 4` -- the standard's High/Critical bands
  // do not move with `model.acceptableMax`.
  const aboveThreshold = risks.filter((risk) => risk.risk !== null && !isRiskAcceptable(risk.risk, model));
  const functionalSafety = safetySummary(project);
  const safetyEvents = functionalSafetyState(project).hazardousEvents;
  const safetyRefs: ReportSourceRef[] = safetyEvents.map((event) => ({ kind: "hazardousEvent", id: event.id, label: `${event.title} (${effectiveAsil(event)})` }));
  const architecture = project.architecture;
  const evidence = evidenceCounts(project);
  const treatmentRows = treatmentDecisionRows(project, method);
  const decidedCount = treatmentRows.filter((row) => row.decisionComplete).length;
  const undecidedCount = treatmentRows.length - decidedCount;
  const assurance = assuranceState(project);
  const assuranceGate = assuranceReadiness(project, method);
  const assuranceCounts = assuranceSummary(project);
  const uncoveredThreatCount = assuranceGate.checks.find((check) => check.id === "goal-coverage")?.refIds.length ?? 0;
  return [
    {
      id: "C-001",
      title: "Assessment scope",
      statement: `${project.items.length} item${project.items.length === 1 ? "" : "s"} and ${summary.assetCount} asset${summary.assetCount === 1 ? "" : "s"} are included in this assessment.`,
      kind: "scope",
      confidence: "deterministic",
      sourceRefs: [projectRef(project), ...itemRefs(project), ...assetRefs(project)],
    },
    {
      id: "C-002",
      title: "Risk posture",
      statement: `${aboveThreshold.length} threat scenario${aboveThreshold.length === 1 ? " is" : "s are"} above the acceptable risk threshold (risk value > ${model.acceptableMax})${aboveThreshold.length ? `; ${aboveThreshold.length === 1 ? "it requires" : "they require"} an explicit treatment decision` : ""}.${summary.unassessedThreatCount ? ` ${summary.unassessedThreatCount} threat scenario${summary.unassessedThreatCount === 1 ? " needs" : "s need"} assessment before risk posture is complete.` : ""}`,
      kind: "risk",
      confidence: "deterministic",
      sourceRefs: risks.filter((risk) => risk.risk === null || !isRiskAcceptable(risk.risk, model)).map((risk) => ({ kind: "threat", id: risk.threatId, label: risk.threatTitle })),
    },
    {
      id: "C-003",
      title: "Analysis coverage",
      statement: `${summary.threatCount} threat scenario${summary.threatCount === 1 ? "" : "s"} and ${summary.attackPathCount} attack path${summary.attackPathCount === 1 ? "" : "s"} are represented; analysis readiness is ${readiness.score}%.`,
      kind: "risk",
      confidence: "deterministic",
      sourceRefs: risks.flatMap((risk) => [
        { kind: "threat" as const, id: risk.threatId, label: risk.threatTitle },
      ]),
    },
    {
      id: "C-004",
      title: "Security–safety interface",
      statement: functionalSafety.eventCount
        ? `${functionalSafety.eventCount} HARA hazardous event${functionalSafety.eventCount === 1 ? " is" : "s are"} recorded, ${functionalSafety.acceptedCount} classification${functionalSafety.acceptedCount === 1 ? " is" : "s are"} accepted, and ${functionalSafety.linkedCyberDamageCount} cybersecurity damage scenario${functionalSafety.linkedCyberDamageCount === 1 ? " is" : "s are"} cross-linked.`
        : "No formal HARA hazardous events are recorded; the functional-safety interface is not yet assessed.",
      kind: "safety",
      confidence: "deterministic",
      sourceRefs: safetyRefs,
    },
    {
      id: "C-005",
      title: "Architecture basis",
      statement: architecture
        ? `${architecture.elements.length} architecture elements and ${architecture.flows.length} data flows form the interaction basis for diagram-derived threats.`
        : "No architecture model is attached to this assessment.",
      kind: "architecture",
      confidence: "deterministic",
      sourceRefs: architecture ? [{ kind: "architecture", id: "architecture", label: architecture.diagramName ?? "Architecture model" }] : [],
    },
    {
      id: "C-006",
      title: "AI evidence review",
      statement: `${evidence.accepted} AI evidence record${evidence.accepted === 1 ? " has" : "s have"} been accepted; ${evidence.pending + evidence.edited} require review or re-validation.`,
      kind: "evidence",
      confidence: "deterministic",
      sourceRefs: (project.aiEvidence ?? []).map((record) => ({ kind: "aiEvidence", id: record.id, label: record.actionLabel })),
    },
    {
      id: "C-007",
      title: "Treatment coverage",
      statement: `${readiness.openTreatmentCount} priority risk${readiness.openTreatmentCount === 1 ? " remains" : "s remain"} open for treatment.`,
      kind: "treatment",
      confidence: "deterministic",
      sourceRefs: risks.filter((risk) => risk.treatmentState === "gap").map((risk) => ({ kind: "threat", id: risk.threatId, label: risk.threatTitle })),
    },
    {
      id: "C-008",
      title: "Treatment-decision completeness",
      statement: treatmentRows.length
        ? `${treatmentRows.length} attack path${treatmentRows.length === 1 ? "" : "s"} exceed${treatmentRows.length === 1 ? "s" : ""} the acceptable risk threshold; ${decidedCount} of ${treatmentRows.length} carr${decidedCount === 1 ? "ies" : "y"} a recorded ISO/SAE 21434 risk-treatment decision${undecidedCount ? `, leaving ${undecidedCount} undecided` : ""}.`
        : "No attack paths currently exceed the acceptable risk threshold; a formal risk-treatment decision is not required.",
      kind: "treatment",
      confidence: "deterministic",
      sourceRefs: treatmentRows.map((row) => ({ kind: "attackPath", id: row.pathId, label: `${row.threatTitle} — ${row.pathTitle}` })),
    },
    {
      id: "C-009",
      title: "Assurance coverage",
      statement: assuranceCounts.goalCount || assuranceCounts.claimCount
        ? `${assuranceCounts.goalCount} cybersecurity goal${assuranceCounts.goalCount === 1 ? "" : "s"} and ${assuranceCounts.claimCount} cybersecurity claim${assuranceCounts.claimCount === 1 ? "" : "s"} are recorded (clauses 9.4–9.5). ${uncoveredThreatCount ? `${uncoveredThreatCount} threat scenario${uncoveredThreatCount === 1 ? "" : "s"} above the acceptable risk threshold still lack${uncoveredThreatCount === 1 ? "s" : ""} a covering goal` : "Every threat scenario above the acceptable risk threshold is covered by a goal"}, and ${assuranceCounts.goalsWithoutClaimCount ? `${assuranceCounts.goalsWithoutClaimCount} goal${assuranceCounts.goalsWithoutClaimCount === 1 ? "" : "s"} still lack${assuranceCounts.goalsWithoutClaimCount === 1 ? "s" : ""} a supporting claim` : "every goal carries a supporting claim"}. ${assuranceCounts.acceptedClaimCount} of ${assuranceCounts.claimCount} claim${assuranceCounts.claimCount === 1 ? "" : "s"} ${assuranceCounts.claimCount === 1 ? "is" : "are"} accepted.`
        : "No cybersecurity goals or claims are recorded; the assurance case (ISO/SAE 21434 clauses 9.4–9.5) has not yet been started.",
      kind: "assurance",
      confidence: "deterministic",
      sourceRefs: [
        ...assurance.goals.map((goal) => ({ kind: "cybersecurityGoal" as const, id: goal.id, label: goal.statement.trim() || "Untitled cybersecurity goal" })),
        ...assurance.claims.map((claim) => ({ kind: "cybersecurityClaim" as const, id: claim.id, label: claim.statement.trim() || "Untitled cybersecurity claim" })),
      ],
    },
  ];
}

export function deterministicNarrative(project: Project, audience: ReportAudience, method: FeasibilityMethod): string {
  const summary = summarizeProject(project, method);
  const risks = priorityRisks(project, method);
  // Fixed on purpose: `priority` (and the `top`/`focus` severity framing it feeds) describes
  // the standard's own High/Critical bands, independent of any project's acceptable
  // threshold -- that describes-the-scale sentence is fine mixed-band or not.
  const priority = risks.filter((risk) => risk.risk !== null && risk.risk >= 4);
  const model = riskModelOf(project);
  // `action` below states an obligation ("N scenarios ... should remain open for treatment" /
  // "Mitigations are recorded for every scenario ..."), so -- unlike `priority` above -- it
  // must be keyed to the project's own acceptable threshold, never the fixed high/critical
  // band: a project can set `acceptableMax` below 4, and a risk-2 scenario missing a
  // mitigation is exactly as much an open gap as a risk-5 one.
  const aboveThreshold = risks.filter((risk) => risk.risk !== null && !isRiskAcceptable(risk.risk, model));
  const gaps = aboveThreshold.filter((risk) => risk.treatmentState === "gap");
  const policy = readinessPolicyOf(project);
  const assetLabel = `${summary.assetCount} asset${summary.assetCount === 1 ? "" : "s"}`;
  const threatLabel = `${summary.threatCount} threat scenario${summary.threatCount === 1 ? "" : "s"}`;
  const pathLabel = `${summary.attackPathCount} attack path${summary.attackPathCount === 1 ? "" : "s"}`;
  const top = priority.slice(0, 2).map((risk) => risk.threatTitle);
  const safety = safetySummary(project);
  const safetyContext = safety.eventCount
    ? ` The functional-safety interface contains ${safety.eventCount} hazardous event${safety.eventCount === 1 ? "" : "s"}, with ${safety.acceptedCount} accepted ASIL classification${safety.acceptedCount === 1 ? "" : "s"} and ${safety.linkedCyberDamageCount} linked cybersecurity damage scenario${safety.linkedCyberDamageCount === 1 ? "" : "s"}.`
    : " No formal HARA hazardous event has been recorded, so functional-safety implications remain unassessed.";
  const focus = (top.length ? ` The most material assessed scenarios are ${top.join(" and ")}.` : " No high or critical threat scenarios are currently recorded.")
    + (summary.unassessedThreatCount ? ` ${summary.unassessedThreatCount} threat scenario(s) need assessment; risk posture remains incomplete.` : "");
  const action = gaps.length
    ? ` ${gaps.length} threat scenario${gaps.length === 1 ? "" : "s"} above the acceptable risk threshold (risk value > ${model.acceptableMax}) ${gaps.length === 1 ? "lacks" : "lack"} ${policy.treatment === "verified" ? "a verified, tested control" : "a proposed mitigation"} and should remain open for treatment.`
    : aboveThreshold.length
      ? (policy.treatment === "verified"
        ? " Verified controls with passing evidence cover every threat scenario above the acceptable risk threshold; residual-risk decisions still require engineering review."
        : " Mitigations are recorded for every threat scenario above the acceptable risk threshold; effectiveness evidence and residual-risk decisions still require engineering review.")
      : " Continue validating assumptions and monitoring architecture changes before release.";
  if (audience === "audit") {
    const readiness = reportReadiness(project, method);
    return `The assessment contains ${assetLabel}, ${threatLabel} and ${pathLabel}. Report readiness is ${readiness.score}%, with ${readiness.blockers} blocking and ${readiness.warnings} advisory check${readiness.warnings === 1 ? "" : "s"}.${safetyContext}${focus}${action}`;
  }
  if (audience === "supplier") {
    return `This handoff records the cybersecurity risk context for ${project.name}, covering ${assetLabel} and ${threatLabel}.${focus}${action} Supplier responses should reference the associated scenario and provide implementation or verification evidence for each agreed treatment.`;
  }
  if (audience === "executive") {
    return `The ${project.name} assessment covers ${assetLabel} and ${threatLabel} across ${project.items.length} item definition${project.items.length === 1 ? "" : "s"}. ${priority.length} scenario${priority.length === 1 ? " is" : "s are"} currently rated high or critical.${focus}${action}`;
  }
  return `The engineering assessment for ${project.name} contains ${assetLabel}, ${threatLabel} and ${pathLabel}.${safetyContext}${focus}${action} Risk values are derived from the recorded impact and attack-feasibility inputs; unresolved assumptions and evidence gaps remain subject to engineer review.`;
}

function narrativeRefs(project: Project, method: FeasibilityMethod): ReportSourceRef[] {
  const claims = reportClaims(project, method);
  const refs = claims.flatMap((claim) => claim.sourceRefs);
  const unique = new Map(refs.map((ref) => [`${ref.kind}:${ref.id}`, ref]));
  return [...unique.values()].slice(0, 24);
}

function builtInTrace(settings: AiSettings, attemptedProviders: string[] = [], fallbackUsed = false): AiEvidenceProviderTrace {
  return {
    providerId: OFFLINE_PROVIDER.id,
    providerName: OFFLINE_PROVIDER.name,
    model: OFFLINE_PROVIDER.model,
    protocol: OFFLINE_PROVIDER.protocol,
    routingMode: settings.routingMode,
    attemptedProviders: attemptedProviders.length ? attemptedProviders : [OFFLINE_PROVIDER.name],
    fallbackUsed,
  };
}

function modelTrace(settings: AiSettings, providerId: string | undefined, providerName: string | undefined, attemptedProviders: string[]): AiEvidenceProviderTrace {
  const provider = settings.providers.find((entry) => entry.id === providerId) ?? activeProvider(settings);
  return {
    providerId: provider.id,
    providerName: providerName ?? provider.name,
    model: provider.model,
    protocol: provider.protocol,
    routingMode: settings.routingMode,
    attemptedProviders: attemptedProviders.length ? attemptedProviders : [provider.name],
    fallbackUsed: attemptedProviders.length > 1 || provider.id !== settings.activeProviderId,
  };
}

function narrativeAssurance(project: Project, source: "model" | "built-in", method: FeasibilityMethod): AiEvidenceAssurance {
  return {
    confidence: source === "model" ? "medium" : "high",
    assumptions: ["The saved TARA model is the authoritative scope for this report draft."],
    notChecked: [
      "Independent verification of implementation evidence",
      "Legal or certification interpretation of the report",
      "Risk changes after the current project revision",
    ],
    evidence: reportClaims(project, method).map((claim) => `${claim.id}: ${claim.title}`),
  };
}

export async function generateReportNarrative(
  settings: AiSettings,
  project: Project,
  method: FeasibilityMethod,
  audience: ReportAudience,
  signalId: string,
  handlers: StreamHandlers = {},
): Promise<ReportNarrativeDraft> {
  const refs = narrativeRefs(project, method);
  if (providerCandidates(settings).length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      id: uid("rpt-ai"),
      audience,
      content: deterministicNarrative(project, audience, method),
      createdAt: new Date().toISOString(),
      source: "built-in",
      provider: builtInTrace(settings),
      assurance: narrativeAssurance(project, "built-in", method),
      evidenceRefs: refs,
      decision: { status: "pending" },
    };
  }

  const claims = reportClaims(project, method);
  const readiness = reportReadiness(project, method);
  const evidencePack = {
    project: { name: project.name, vehicleType: project.vehicleType, version: project.version, standard: project.standard },
    audience: REPORT_EDITIONS[audience],
    feasibilityMethod: method,
    readiness: { score: readiness.score, blockers: readiness.blockers, warnings: readiness.warnings },
    claims: claims.map((claim) => ({ id: claim.id, statement: claim.statement })),
    priorityRisks: priorityRisks(project, method).slice(0, 8),
  };
  const result = await streamChat(settings, [
    {
      role: "system",
      content: "You are the report-writing assistant inside an automotive cybersecurity engineering tool. Write concise, neutral, audit-safe prose. Use only supplied evidence. Never claim compliance, certification, testing, implementation, or standards-clause coverage unless explicitly present. Do not invent numbers or evidence.",
    },
    {
      role: "user",
      content: `Draft a 120-180 word opening narrative for the ${REPORT_EDITIONS[audience].label} edition. Use plain professional prose, no heading and no markdown table. Cite supporting claim identifiers in square brackets such as [C-002]. Clearly separate recorded facts from recommended next actions.\n\nEvidence pack:\n${JSON.stringify(evidencePack, null, 2)}`,
    },
  ], signalId, handlers);

  const attempted = result.attemptedProviders ?? [];
  const content = result.ok && result.text.trim()
    ? result.text.trim().slice(0, 4_000)
    : deterministicNarrative(project, audience, method);
  const source = result.ok && result.text.trim() ? "model" as const : "built-in" as const;
  return {
    id: uid("rpt-ai"),
    audience,
    content,
    createdAt: new Date().toISOString(),
    source,
    provider: source === "model"
      ? modelTrace(settings, result.providerId, result.providerName, attempted)
      : builtInTrace(settings, attempted, true),
    assurance: narrativeAssurance(project, source, method),
    evidenceRefs: refs,
    decision: { status: "pending", note: result.ok ? undefined : `Built-in narrative used because the configured model was unavailable: ${result.error ?? "unknown error"}` },
  };
}

// ---------- structured JSON export ----------

export interface ReportExport {
  meta: {
    generatedAt: string;
    template: typeof REPORT_TEMPLATE;
    feasibilityMethod: FeasibilityMethod;
    assessmentModelVersion: number;
    fingerprint: string;
    /** Effective status of this exported analysis; project.reportStudio retains the recorded decision. */
    publication: ReturnType<typeof reportPublicationState>;
  };
  project: Project;
  readiness: ReportReadiness;
  claims: ReportClaim[];
  priorityRisks: PriorityRiskRow[];
  assurance: {
    goals: CybersecurityGoal[];
    claims: CybersecurityClaim[];
    summary: AssuranceSummary;
    readiness: AssuranceReadiness;
  };
  /** Residual results are omitted when no validated, explicitly recorded result exists. */
  treatmentDecisions: (Omit<TreatmentDecisionRow, "residualRisk"> & { residualRisk?: RiskValue })[];
  calTable: {
    /** Rendered from the single exported `CAL_TABLE` constant (treatment.ts) — never a
     * hand-copied duplicate. See `CAL_QUALIFIER`: the ISO/SAE 21434:2021 Annex E (informative)
     * Table E.1 example CAL determination, verified against the standard text on 2026-09-08. */
    table: Record<string, Record<string, Cal>>;
    qualifier: string;
  };
  /** The derived standards coverage matrix (`standards-coverage.ts`): work product →
   *  workspace → state, advisory only. */
  coverage: CoverageRow[];
  /** The derived UN R155 Annex 5 mapping (`annex-mapping.ts`): threats/controls matched to
   *  the annex's areas, advisory only, keyword-derived. */
  annexMapping: AnnexMappingResult;
}

/**
 * The full structured package behind the JSON export button in Report Studio: the raw
 * project (unchanged, for fidelity) plus every computed report artifact — readiness,
 * claims, priority risks, the assurance case (goals, claims, coverage) and the risk-
 * treatment decisions with initial and residual risk. Carries `assurance` and the
 * treatment decisions as first-class fields rather than leaving a consumer to reconstruct
 * them from the raw model tree.
 */
export function reportExport(project: Project, method: FeasibilityMethod): ReportExport {
  const state = assuranceState(project);
  return {
    meta: {
      generatedAt: new Date().toISOString(),
      template: REPORT_TEMPLATE,
      feasibilityMethod: method,
      assessmentModelVersion: ASSESSMENT_MODEL_VERSION,
      fingerprint: reportFingerprint(project, method),
      publication: reportPublicationState(project, method),
    },
    project,
    readiness: reportReadiness(project, method),
    claims: reportClaims(project, method),
    priorityRisks: priorityRisks(project, method),
    assurance: {
      goals: state.goals,
      claims: state.claims,
      summary: assuranceSummary(project),
      readiness: assuranceReadiness(project, method),
    },
    treatmentDecisions: treatmentDecisionRows(project, method).map(({ residualRisk, ...row }) =>
      residualRisk !== null ? { ...row, residualRisk } : row,
    ),
    calTable: {
      table: CAL_TABLE,
      qualifier: CAL_QUALIFIER,
    },
    coverage: standardsCoverage(project, method),
    annexMapping: annexMapping(project),
  };
}
