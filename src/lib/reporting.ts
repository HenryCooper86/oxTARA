import { streamChat, type StreamHandlers } from "./ai";
import { evidenceCounts, evidenceFingerprint } from "./evidence";
import {
  ASSESSMENT_MODEL_VERSION,
  attackPathRisk,
  incompleteAssessmentRefs, additionalImpactRefs,
  isRiskAcceptable,
  projectReadiness,
  summarizeProject,
  assessThreatPaths,
  generateReport,
  uid,
} from "./engine";
import { markdownReportText } from "./markdown-report-text";
import { feasibilityMethodOf } from "./feasibility-method";
import { controlsOf, isImplemented } from "./controls";
import { controlEvidenceAdvisories } from "./control-evidence";
import { activeProvider, OFFLINE_PROVIDER, providerCandidates } from "./providers";
import { recordRef } from "./record-refs";
import { RISK_NAMES } from "./risk-labels";
import { riskModelOf } from "./risk-model";
import { isDefaultReadinessPolicy, isTreated, readinessPolicyOf } from "./readiness-policy";
import { annexMapping, type AnnexMappingResult } from "./annex-mapping";
import { standardsCoverage, type CoverageRow } from "./standards-coverage";
import {
  classificationRatingsComplete,
  effectiveAsil,
  eventSafetyGoal,
  functionalSafetyState,
  safetyDamageTrace,
  safetyFingerprint,
  safetyReadiness,
  safetySummary,
  reviewerIsOwner,
} from "./safety";
import {
  type AssuranceReadiness,
  type AssuranceReadinessCheck,
  type AssuranceSummary,
  assuranceReadiness,
  goalsWithThreatTrace,
  uncoveredGoalThreatIds,
  assuranceState,
  assuranceSummary,
} from "./assurance";
import { CAL_QUALIFIER, CAL_TABLE, INITIAL_RISKS_WITHIN_THRESHOLD, pendingTreatmentNote, recordedResidualAssessment, residualResultCounts, treatmentComplete, treatmentSummary } from "./treatment";
import type {
  AiEvidenceAssurance,
  AiEvidenceProviderTrace,
  AiSettings,
  Cal,
  ClaimDecision,
  CybersecurityClaim,
  CybersecurityGoal,
  FeasibilityMethod,
  Project,
  ProjectSummary,
  RiskModel,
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

const EXECUTIVE_RISK_LIMIT = 5;
const narrativeRiskLimit = (audience: ReportAudience) => audience === "executive" ? EXECUTIVE_RISK_LIMIT : 8;
const scenarioCount = (project: Project) => project.items.reduce((total, item) =>
  total + item.assets.reduce((count, asset) => count + asset.threatScenarios.length, 0), 0);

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
  /** Highest rated path while the overall scenario rating is still pending. */
  knownPath?: { id: string; label: string; risk: RiskValue };
  pathCount: number;
  controlCount: number;
  implementedControlCount: number;
  treatmentState: "covered" | "gap" | "acceptable" | "assessment";
}

/** A previous decision identifies the goal by the ID saved with the decision.
 * Its current wording may have changed since the reviewer signed. */
export function reportAssuranceCase(project: Project, audience: ReportAudience) {
  const { goals, claims } = assuranceState(project);
  const goalsById = new Map(goals.map(goal => [goal.id, goal]));
  function row(claimId: string, claim: ClaimDecision | CybersecurityClaim, historical: boolean) {
    const goal = claim.goalId ? goalsById.get(claim.goalId) : undefined;
    const missingGoal = !!claim.goalId && !goal && !historical;
    let linkedGoal = claim.goalId;
    if (goal && !historical) linkedGoal = `${goal.statement.trim() || "Untitled goal"} · ${goal.id}`;
    if (missingGoal) linkedGoal = `Missing goal (deleted) · ${claim.goalId}`;
    const decision = claim.status === "draft"
      ? "Decision pending"
      : `${claim.decidedBy?.trim() || "Reviewer unrecorded"} · ${claim.decidedAt?.trim() || "Date unrecorded"}`;
    return {
      claimId, statement: claim.statement.trim() || "Untitled claim", status: claim.status,
      rationale: claim.rationale.trim() || "Not recorded", linkedGoal, missingGoal, decision,
    };
  }
  const sections = [{ title: "Cybersecurity claims", rows: claims.map(claim => row(claim.id, claim, false)) }];
  if (audience === "audit") {
    const previous = claims.flatMap(claim => (claim.decisionHistory ?? []).slice().reverse().map(decision => row(claim.id, decision, true)));
    if (previous.length) sections.push({ title: "Previous claim decisions", rows: previous });
  }
  return { goals: goalsWithThreatTrace(project, goals), claimCount: claims.length, sections };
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

/**
 * The analysis content every report artifact derives from: scope, architecture, the
 * TARA records, functional safety, the assurance case, controls, evidence, the
 * effective feasibility method and the assessment engine version. Shared verbatim by
 * the publication fingerprint and the narrative source fingerprint so the two can
 * never disagree about what the *analysis* was — only about the report-only fields
 * layered on top of it. `method` must already be resolved
 * (`feasibilityMethodOf`): the stored project method wins over any device default,
 * so identical project data hashes identically everywhere.
 */
function analysisFingerprintPayload(project: Project, method: FeasibilityMethod) {
  const policy = readinessPolicyOf(project);
  const residual = residualResultCounts(project, method, riskModelOf(project));
  const assurance = project.continuousAssurance;
  const governance = project.governance;
  const brokenGoalLinks = goalsWithThreatTrace(project, assuranceState(project).goals).some(goal => goal.trace.missingIds.length);
  return {
    project: {
      id: project.id,
      name: project.name,
      ...(project.trainingExample ? { trainingExample: project.trainingExample } : {}),
      description: project.description,
      vehicleType: project.vehicleType,
      version: project.version,
      standard: project.standard,
      items: project.items,
      // Older reports could declare treatment unnecessary before risk was assessed.
      // Recheck only baselines and narratives whose conclusion could have changed.
      ...(incompleteAssessmentRefs(project).length ? { incompleteRiskReportingVersion: 2 }
        : !project.items.some(item => item.assets.some(asset => asset.threatScenarios.length))
          ? { incompleteRiskReportingVersion: 1 } : {}),
      ...(additionalImpactRefs(project).length ? { standaloneImpactReportingVersion: 1 } : {}),
      // Older handoffs could report all risks within threshold despite a higher residual result.
      ...(residual.residualAboveThresholdCount ? { residualRiskReportingVersion: 1 } : {}),
      ...(residual.unresolvedResidualCount ? { missingResidualReportingVersion: 1 } : {}),
      // Earlier assurance claims omitted the source scenarios behind coverage gaps.
      ...(uncoveredGoalThreatIds(project, method).length ? { goalCoverageSourcesVersion: 1 } : {}),
      // Safety reports now identify the damage sources behind each HARA event.
      ...(project.functionalSafety?.hazardousEvents?.some(event => event.linkedDamageScenarioIds.length)
        ? { safetyDamageEvidence: Array.from(safetyDamageTrace(project).byEvent) } : {}),
      ...(project.functionalSafety?.hazardousEvents?.some(event => event.safetyGoalId) ? { safetyGoalTraceVersion: 1 } : {}),
      ...(brokenGoalLinks ? { goalLinkIntegrityVersion: 1 } : {}),
      architecture: project.architecture,
      functionalSafety: project.functionalSafety,
      // The versioned safety fingerprint, not just the raw records: HARA semantics can
      // change what the report renders for unchanged data (e.g. unrated events printing
      // "Not rated" instead of a QM placeholder), and a semantics bump must demote report
      // baselines approved under the old rules rather than silently grandfather them.
      // Conditional on the subsystem being present so a project without HARA content
      // keeps its exact fingerprint.
      ...(project.functionalSafety ? { safetyFingerprint: safetyFingerprint(project) } : {}),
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
      // The BOM inventory, vulnerability records and VEX statements drive the coverage
      // matrix's monitoring row and, through the control-evidence gate, what the report
      // claims about verified treatment. Full records, conditional on non-empty for the
      // same migration reason as every key above — a project whose continuous-assurance
      // state is empty (or was never initialized) keeps its exact pre-feature fingerprint.
      ...(assurance?.components?.length ? { bomComponents: assurance.components } : {}),
      ...(assurance?.vulnerabilities?.length ? { vulnerabilities: assurance.vulnerabilities } : {}),
      ...(assurance?.vexStatements?.length ? { vexStatements: assurance.vexStatements } : {}),
      // Evidence changes the control appendix, readiness gates and treatment claims.
      // Hash the full records: their digests alone cannot detect an altered payload.
      ...(assurance?.testEvidence?.length ? { testEvidence: assurance.testEvidence } : {}),
      // The governance coverage row of the standards matrix renders the sealed-baseline
      // count and the audit-trail length, and every governance action appends an audit
      // entry — so binding baseline identity/digest plus the audit-entry count captures
      // each rendered governance fact without hashing the frozen snapshots (which are
      // historical copies of the analysis already hashed above, not current content).
      ...(governance && ((governance.baselines?.length ?? 0) || (governance.auditLog?.length ?? 0)) ? {
        governanceCoverage: {
          baselines: (governance.baselines ?? []).map(({ id, name, createdBy, createdAt, digest }) => ({ id, name, createdBy, createdAt, digest })),
          auditEntries: governance.auditLog?.length ?? 0,
        },
      } : {}),
      aiEvidence: (project.aiEvidence ?? []).map((record) => ({
        id: record.id,
        outputFingerprint: record.outputFingerprint,
        decision: record.decision,
        linkedEntities: record.linkedEntities,
      })),
    },
    method,
    assessmentModelVersion: ASSESSMENT_MODEL_VERSION,
  };
}

export function reportFingerprint(project: Project, method: FeasibilityMethod): string {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const studio = reportStudioState(project);
  // Report-only content: the template identity, revision, edition, document-control
  // names, approval note and the accepted narrative all render on the sheet (cover,
  // document control, the Word/Markdown metadata block), so a change to any of them
  // must demote an approved baseline exactly like an analysis change does. Content
  // keys are conditional-on-value so a project that never set them keeps its exact
  // pre-existing fingerprint (the same rule `assurance`/`riskModel` follow inside
  // the analysis payload); the whole `report` object appears only once the project
  // has Report Studio state, since a project without it renders none of this.
  //
  // The workflow-only fields stay out on purpose: `status`, `baselineFingerprint`
  // itself and `updatedAt` are records of the approval act, not of the sheet.
  // Self-drift is avoided on the write side, not by omission: the approval flow
  // finalizes the approval note BEFORE capturing the baseline fingerprint, so the
  // state an approval stores is already the state it hashed (see `setWorkflowStatus`
  // in Reports.tsx).
  const report: Record<string, unknown> = {};
  if (studio.audience === "executive") {
    if (scenarioCount(project) > EXECUTIVE_RISK_LIMIT) report.executiveRiskTableFormat = 1;
  }
  // Earlier assurance tables omitted record IDs and reviewer attribution.
  if (project.assurance?.goals?.length || project.assurance?.claims?.length) report.assuranceTableFormat = 1;
  if (project.functionalSafety?.hazardousEvents?.length) report.safetyDamageTableFormat = 1;
  if (project.reportStudio) {
    // The stored template identity is what prints; REPORT_TEMPLATE's live values
    // are hashed separately below as the generation semantics.
    report.template = { id: studio.templateId, version: studio.templateVersion };
    report.revision = studio.revision;
    if (studio.audience !== "engineering") report.audience = studio.audience;
    if (studio.owner?.trim()) report.owner = studio.owner.trim();
    if (studio.reviewer?.trim()) report.reviewer = studio.reviewer.trim();
    if (studio.approvalNote?.trim()) report.approvalNote = studio.approvalNote.trim();
  }
  // The narrative binds at full state, not just its accepted text: the review gate
  // renders in the readiness list (pending, stale and rejected drafts each print a
  // different row), and the provenance line (provider, decided-at) prints under an
  // acceptance. Drafting, replacing, accepting or rejecting a narrative therefore
  // moves the fingerprint — a report approved before any of those acts no longer
  // describes the sheet. The narrative's own source fingerprint is included so a
  // re-drafted replacement moves the baseline even while still pending. The workflow
  // around it never binds: status, baseline, updatedAt.
  const narrative = project.reportStudio?.narrative;
  if (narrative) {
    const rendersCurrent = narrative.decision.status === "accepted"
      && narrative.audience === studio.audience
      && narrative.sourceFingerprint === narrativeSourceFingerprint(project, effectiveMethod, studio.audience, narrative.source);
    report.narrative = {
      audience: narrative.audience,
      decision: narrative.decision.status,
      ...(narrative.sourceFingerprint ? { sourceFingerprint: narrative.sourceFingerprint } : {}),
      // Text and provenance print only for a verified-current acceptance; a stale or
      // unreviewed draft contributes nothing but its gate state, exactly like the sheet.
      ...(rendersCurrent ? {
        content: narrative.content,
        decidedAt: narrative.decision.decidedAt,
        provider: { name: narrative.provider.providerName, model: narrative.provider.model },
      } : {}),
    };
  }
  return evidenceFingerprint({
    ...analysisFingerprintPayload(project, effectiveMethod),
    ...(Object.keys(report).length ? { report } : {}),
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

/** Version of the narrative-generation inputs. Bump when generation semantics change
 * so every narrative drafted under the old semantics reads as needing re-review. */
const NARRATIVE_SOURCE_VERSION = "report-narrative-v1";

/**
 * Fingerprint of everything a report narrative is generated from: the shared analysis
 * payload, the audience it is written for, and the reviewer-assignment fact the
 * generation evidence pack's readiness consumes. Deliberately excludes the narrative
 * itself and every report-workflow decision (status, baseline, acceptance) — those are
 * outputs, not inputs — so accepting or rejecting a narrative can never move the
 * fingerprint its own freshness is judged against. The narrative's own review gate is
 * normalized to passed by `narrativeReadiness` during generation only, so a saved
 * draft cannot contaminate its replacement. Live fallback prose uses actual readiness.
 */
export function narrativeSourceFingerprint(project: Project, method: FeasibilityMethod, audience: ReportAudience, source: ReportNarrativeDraft["source"] = "built-in"): string {
  return evidenceFingerprint({
    ...analysisFingerprintPayload(project, feasibilityMethodOf(project, method)),
    reviewerAssigned: !!reportStudioState(project).reviewer?.trim(),
    // The review gate blocks while the reviewer prepared the report, which changes the
    // readiness counts a draft quotes. Present only then, and never on a stored approval,
    // so narratives saved before this rule (and every approved report) keep their hash.
    ...(selfReviewBlocks(reportStudioState(project)) ? { reviewerIsOwner: true } : {}),
    audience,
    narrativeSource: NARRATIVE_SOURCE_VERSION,
    ...(source === "model" && scenarioCount(project) > narrativeRiskLimit(audience) ? { riskExcerptVersion: 1 } : {}),
  });
}

/** Why a saved narrative can no longer be accepted — or trusted — against the current analysis. */
export type NarrativeFreshness = "ok" | "audience-mismatch" | "missing-fingerprint" | "stale-fingerprint";

/** Engineer-facing explanation of each non-ok freshness result, reused by the readiness
 * check and the Report Studio inspector so both say the same thing. */
export const NARRATIVE_FRESHNESS_DETAIL: Record<Exclude<NarrativeFreshness, "ok">, string> = {
  "audience-mismatch": "The saved narrative was drafted for a different report edition; draft a new narrative for this audience.",
  "missing-fingerprint": "The saved narrative predates evidence fingerprinting and cannot be verified against the current analysis; regenerate it for engineer review.",
  "stale-fingerprint": "The evidence used to draft this narrative is out of date. Generate a replacement and review it.",
};

function narrativeStaleness(
  saved: ReportNarrativeDraft,
  project: Project,
  method: FeasibilityMethod,
  audience: ReportAudience,
): NarrativeFreshness {
  if (saved.audience !== audience) return "audience-mismatch";
  // A narrative drafted before fingerprints existed can never be proven current —
  // treat it as unverifiable rather than trusting it silently.
  if (!saved.sourceFingerprint) return "missing-fingerprint";
  if (saved.sourceFingerprint !== narrativeSourceFingerprint(project, method, audience, saved.source)) return "stale-fingerprint";
  return "ok";
}

/** Freshness of the project's saved narrative against the current analysis and edition.
 * "ok" also when no narrative is saved at all — there is nothing to re-review. */
export function narrativeFreshness(project: Project, method: FeasibilityMethod): NarrativeFreshness {
  const saved = project.reportStudio?.narrative;
  return saved
    ? narrativeStaleness(saved, project, feasibilityMethodOf(project, method), reportStudioState(project).audience)
    : "ok";
}

export interface ReportNarrativeView {
  /** The text the report prints: the accepted model narrative when current, else the deterministic briefing. */
  content: string;
  /** "accepted" only for an engineer-accepted narrative verified current; "fallback" is the deterministic briefing. */
  status: "accepted" | "fallback";
  /** True when a saved narrative exists but can no longer be trusted against the current analysis. */
  stale: boolean;
  reason?: Exclude<NarrativeFreshness, "ok">;
}

/**
 * The single resolution of which narrative a report renders. A saved narrative prints
 * only when an engineer accepted it AND its `sourceFingerprint` still matches the
 * analysis it was drafted from; every other case — never drafted, pending, rejected,
 * drafted for another edition, drafted before fingerprints existed, or drafted from
 * evidence that has since changed — falls back to the deterministic narrative, which
 * derives live from the same data and cannot be stale. Nothing re-accepts
 * automatically: the saved decision is retained untouched as review history.
 */
export function reportNarrativeView(project: Project, method: FeasibilityMethod, audience: ReportAudience): ReportNarrativeView {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const saved = project.reportStudio?.narrative;
  if (!saved || saved.decision.status !== "accepted") {
    return { content: deterministicNarrative(project, audience, effectiveMethod), status: "fallback", stale: false };
  }
  const freshness = narrativeStaleness(saved, project, effectiveMethod, audience);
  return freshness === "ok"
    ? { content: saved.content, status: "accepted", stale: false }
    : { content: deterministicNarrative(project, audience, effectiveMethod), status: "fallback", stale: true, reason: freshness };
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
  const effectiveMethod = feasibilityMethodOf(project, method);
  const model = riskModelOf(project);
  const policy = readinessPolicyOf(project);
  const rows: PriorityRiskRow[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const { risk, highest } = assessThreatPaths(asset, threat, effectiveMethod, model);
    const needsTreatment = highest && !isRiskAcceptable(highest.risk, model);
    const linked = controlsOf(project, threat);
    rows.push({
      itemId: item.id,
      itemName: item.name,
      assetId: asset.id,
      assetName: asset.name,
      threatId: threat.id,
      threatTitle: threat.title,
      risk,
      ...(risk === null && highest ? { knownPath: {
        id: highest.path.id, label: [recordRef(project, highest.path.id), highest.path.title].filter(Boolean).join(" · "), risk: highest.risk,
      } } : {}),
      pathCount: threat.attackPaths.length,
      controlCount: linked.length,
      implementedControlCount: linked.filter(({ control }) => isImplemented(control)).length,
      treatmentState: needsTreatment ? (isTreated(project, threat, policy) ? "covered" : "gap")
        : risk === null ? "assessment" : "acceptable",
    });
  }
  return rows.sort((a, b) => (b.risk ?? 6) - (a.risk ?? 6) || b.pathCount - a.pathCount || a.threatTitle.localeCompare(b.threatTitle));
}

/** Prioritize the evidence in a bounded report excerpt without reordering the full review queue. */
export function reportRiskHighlights(risks: PriorityRiskRow[], limit = EXECUTIVE_RISK_LIMIT): PriorityRiskRow[] {
  if (risks.length <= limit) return risks;
  const rated = risks.filter(row => row.risk !== null && row.risk >= 4);
  const partial = risks.filter(row => row.knownPath && row.knownPath.risk >= 4)
    .sort((a, b) => b.knownPath!.risk - a.knownPath!.risk);
  const preferred = new Set([...rated, ...partial]);
  return [...preferred, ...risks.filter(row => !preferred.has(row))].slice(0, limit);
}

/** A path can require action before the rest of its scenario has been rated. */
export function partialTreatmentFinding(risks: PriorityRiskRow[], acceptableMax: number): string {
  let count = 0;
  let peak: PriorityRiskRow["knownPath"];
  for (const { knownPath } of risks) {
    if (!knownPath || knownPath.risk <= acceptableMax) continue;
    count++;
    if (!peak || knownPath.risk > peak.risk) peak = knownPath;
  }
  if (!peak) return "";
  return `${count} incomplete scenario${count === 1 ? " has" : "s have"} an assessed path above the treatment threshold of ${acceptableMax}. The highest rated path among them is ${RISK_NAMES[peak.risk]} (${peak.risk}) on ${peak.label}.`;
}

export function residualThresholdFinding(summary: ProjectSummary, model: RiskModel): string {
  const count = summary.residualAboveThresholdCount;
  return count ? `${count} attack path${count === 1 ? " has" : "s have"} recorded residual risk above the project threshold of ${model.acceptableMax}.` : "";
}

export function residualReviewFinding(summary: ProjectSummary, model: RiskModel): string {
  const missing = summary.unresolvedResidualCount;
  return [residualThresholdFinding(summary, model),
    missing ? `${missing} recorded treatment decision${missing === 1 ? " has" : "s have"} no residual risk result.` : "",
  ].filter(Boolean).join(" ");
}

export function reportTreatmentSummary(summary: ProjectSummary, model: RiskModel, partialRisks: PriorityRiskRow[]): string {
  const completeCount = Object.entries(summary.riskCounts).reduce((total, [risk, count]) =>
    Number(risk) > model.acceptableMax ? total + count : total, 0);
  const findings: string[] = [];
  if (completeCount) {
    findings.push(`⚠ ${completeCount} threat scenario(s) are above the acceptable risk threshold (risk value > ${model.acceptableMax}) and require risk treatment before release.`);
  }
  const partial = partialTreatmentFinding(partialRisks, model.acceptableMax);
  if (partial) findings.push(partial);
  if (summary.unassessedThreatCount) {
    findings.push(`${summary.unassessedThreatCount} threat scenario${summary.unassessedThreatCount === 1 ? " needs" : "s need"} assessment before risk posture is complete.`);
  }
  const residual = residualReviewFinding(summary, model);
  if (residual) findings.push(residual);
  return findings.join(" ") || `No threat scenario currently above the acceptable risk threshold (risk value > ${model.acceptableMax}).`;
}

interface TreatmentDecisionEvidence {
  itemId: string;
  itemName: string;
  assetId: string;
  assetName: string;
  threatId: string;
  threatTitle: string;
  pathId: string;
  pathTitle: string;
  /** True once the path carries a recorded `RiskTreatmentDecision` at all — distinct from
   * `decisionComplete`, which additionally requires a non-blank rationale (`treatmentComplete`). */
  hasDecision: boolean;
  decisionComplete: boolean;
  option?: RiskTreatmentOption;
  rationale?: string;
  /** Who recorded the decision and when, when the decision records it. */
  decidedBy?: string;
  decidedAt?: string;
  /** Null until explicit valid residual ratings accompany a complete decision. */
  residualRisk: RiskValue | null;
  residualNote: string;
}

type TreatmentRiskBasis =
  | { thresholdStatus: "above-threshold"; initialRisk: RiskValue }
  | { thresholdStatus: "within-threshold"; initialRisk: RiskValue }
  | { thresholdStatus: "unassessed"; initialRisk: null };

type ReportTreatmentRow = TreatmentDecisionEvidence & TreatmentRiskBasis;
export type TreatmentDecisionRow = Extract<ReportTreatmentRow, { thresholdStatus: "above-threshold" }>;

export function treatmentInitialRiskLabel(row: ReportTreatmentRow, includeName = false): string | number {
  if (row.initialRisk === null) return "Needs assessment";
  const rating = includeName ? `${row.initialRisk} · ${RISK_NAMES[row.initialRisk]}` : row.initialRisk;
  return row.thresholdStatus === "within-threshold" ? `${rating} · Within threshold` : rating;
}

export function treatmentPathLabel(project: Project, row: ReportTreatmentRow): string {
  const ref = recordRef(project, row.pathId);
  const title = `${row.threatTitle.trim()} / ${row.pathTitle.trim()}`;
  return ref ? `[${ref}] ${title}` : title;
}

export function missingResidualRows(rows: ReportTreatmentRow[]) {
  return rows.filter(row => row.decisionComplete && row.residualRisk === null);
}

export function missingResidualRef(project: Project, row: ReportTreatmentRow): ReportSourceRef {
  const reason = row.initialRisk === null && row.residualNote !== "Initial assessment incomplete"
    ? `Initial assessment incomplete · ${row.residualNote}` : row.residualNote;
  return { kind: "attackPath", id: row.pathId, label: `${treatmentPathLabel(project, row)} · ${reason}` };
}

/** Include each required path and every other path carrying saved treatment evidence. */
export function reportTreatmentRows(project: Project, method: FeasibilityMethod): ReportTreatmentRow[] {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const model = riskModelOf(project);
  const rows: ReportTreatmentRow[] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          const initialRisk = attackPathRisk(asset, path, effectiveMethod, model);
          const basis: TreatmentRiskBasis = initialRisk === null ? { thresholdStatus: "unassessed", initialRisk }
            : { thresholdStatus: isRiskAcceptable(initialRisk, model) ? "within-threshold" : "above-threshold", initialRisk };
          if (basis.thresholdStatus !== "above-threshold" && !path.treatment) continue;
          const residual = recordedResidualAssessment(asset, path, effectiveMethod, model);
          rows.push({
            itemId: item.id,
            itemName: item.name,
            assetId: asset.id,
            assetName: asset.name,
            threatId: threat.id,
            threatTitle: threat.title,
            pathId: path.id,
            pathTitle: path.title,
            ...basis,
            hasDecision: !!path.treatment,
            decisionComplete: treatmentComplete(path),
            option: path.treatment?.option,
            rationale: path.treatment?.rationale,
            decidedBy: path.treatment?.decidedBy,
            decidedAt: path.treatment?.decidedAt,
            residualRisk: residual.risk,
            residualNote: residual.note,
          });
        }
      }
    }
  }
  return rows.sort((a, b) => (b.initialRisk ?? 0) - (a.initialRisk ?? 0) || a.threatTitle.localeCompare(b.threatTitle));
}

/** Population used by readiness and claim C-008. */
export function treatmentDecisionRows(project: Project, method: FeasibilityMethod): TreatmentDecisionRow[] {
  return reportTreatmentRows(project, method).filter(row => row.thresholdStatus === "above-threshold");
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
    const threats = new Map(project.items.flatMap(item => item.assets.flatMap(asset =>
      asset.threatScenarios.map(threat => [threat.id, threat] as const))));
    return check.refIds.map((id) => ({
      kind: "threat" as const,
      id,
      label: threats.get(id)?.title.trim() || "Untitled threat scenario",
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

/**
 * Report approval needs a reviewer other than the person who prepared it. A report
 * approved before this rule keeps its approval (its names are locked, so blocking it
 * would force a new revision); it warns instead, and the next revision is gated.
 */
export function selfReviewBlocks(studio: Pick<ReportStudioState, "owner" | "reviewer" | "status">): boolean {
  return reviewerIsOwner(studio) && studio.status !== "approved";
}

/** The "What's left before approval" checklist: blocking first, then advisory, passed collapsed. */
export interface ReportChecklist {
  blocking: ReportReadinessCheck[];
  advisory: ReportReadinessCheck[];
  done: ReportReadinessCheck[];
  /** Text form of the progress, e.g. "4 of 9 checks pass · 2 blocking · 3 advisory". */
  progress: string;
  /** Why Approve baseline is disabled; null when no blocker remains. */
  approveBlockedReason: string | null;
}

/** Pure presentation grouping of `reportReadiness`; it never changes what counts as blocking. */
export function reportChecklist(readiness: Pick<ReportReadiness, "checks">): ReportChecklist {
  const blocking = readiness.checks.filter((check) => check.state === "blocking");
  const advisory = readiness.checks.filter((check) => check.state === "warning");
  const done = readiness.checks.filter((check) => check.state === "passed");
  const parts = [`${done.length} of ${readiness.checks.length} checks pass`];
  if (blocking.length) parts.push(`${blocking.length} blocking`);
  if (advisory.length) parts.push(`${advisory.length} advisory`);
  return {
    blocking, advisory, done,
    progress: parts.join(" · "),
    approveBlockedReason: blocking.length ? `${blocking.length} blocking check${blocking.length === 1 ? "" : "s"} left — see What's left before approval.` : null,
  };
}

export function reportReadiness(project: Project, method: FeasibilityMethod): ReportReadiness {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const model = riskModelOf(project);
  const policy = readinessPolicyOf(project);
  const assets = project.items.flatMap((item) => item.assets);
  const threats = assets.flatMap((asset) => asset.threatScenarios.map((threat) => ({ asset, threat })));
  const highWithoutTreatment = threats.filter(({ asset, threat }) => threat.attackPaths.some((path) => { const risk = attackPathRisk(asset, path, effectiveMethod, model); return risk !== null && !isRiskAcceptable(risk, model); }) && !isTreated(project, threat, policy));
  const riskGaps = incompleteAssessmentRefs(project);
  const outstanding = [...riskGaps, ...additionalImpactRefs(project)];
  const pendingTreatment = pendingTreatmentNote(threats.length > 0, riskGaps.length > 0);
  const withoutPaths = threats.filter(({ threat }) => threat.attackPaths.length === 0);
  const studio = reportStudioState(project);
  // Freshness of the saved narrative against the current analysis — the narrative
  // check below explains drift; the sheet itself falls back via `reportNarrativeView`.
  const narrativeState = narrativeFreshness(project, effectiveMethod);
  const architecture = project.architecture;
  const safetyState = functionalSafetyState(project);
  const safetyGate = safetyReadiness(project);
  const safetyEvents = safetyState.hazardousEvents;
  const safetyBaselineCurrent = safetyState.status === "approved" && safetyState.baselineFingerprint === safetyFingerprint(project);

  // The two Phase 3 gates. Both read the same domain functions the Assurance workbench
  // reads, so that workspace and this report cannot disagree about whether the project is
  // publishable — before this, section 06 could report every gate passed while section 07
  // printed "Undecided" rows directly below it, and a report could be approved with zero
  // treatment decisions recorded and blocking assurance failures open.
  const treatmentDecisions = treatmentSummary(project, effectiveMethod);
  const treatmentRows = treatmentDecisionRows(project, effectiveMethod);
  const undecidedRows = treatmentRows.filter((row) => !row.decisionComplete);
  const undecidedCount = treatmentDecisions.required - treatmentDecisions.decided;
  const assurance = assuranceState(project);
  const assuranceGate = assuranceReadiness(project, effectiveMethod);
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
  const evidence = evidenceCounts(project);

  const checks: ReportReadinessCheck[] = [
    {
      id: "assessment-quality", label: "Assessment quality",
      detail: outstanding.length ? `${outstanding.length} assessment record${outstanding.length === 1 ? " needs" : "s need"} attention. ${outstanding[0].label}` : threats.length ? "Every threat has valid impact and feasibility evidence." : "Record a threat scenario to assess its risk.",
      state: riskGaps.length ? "blocking" : outstanding.length || !threats.length ? "warning" : "passed",
      sourceRefs: outstanding,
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
        ? (pendingTreatment || INITIAL_RISKS_WITHIN_THRESHOLD)
        : (undecidedCount
          ? `${undecidedCount} of ${treatmentDecisions.required} attack path${treatmentDecisions.required === 1 ? "" : "s"} above the acceptable risk threshold ${undecidedCount === 1 ? "has" : "have"} no recorded avoid / reduce / share / retain decision with a rationale.`
          : `Every attack path above the acceptable risk threshold (${treatmentDecisions.required}) carries a recorded decision with a rationale.`) + (pendingTreatment ? ` ${pendingTreatment}` : ""),
      state: undecidedCount ? "blocking" : pendingTreatment ? "warning" : "passed",
      // The undecided paths when there are any — the rows an engineer has to act on — and
      // otherwise the decided ones, which are the evidence for the pass. Empty only when
      // no path requires a decision at all, where there is nothing to trace.
      sourceRefs: !undecidedRows.length && riskGaps.length ? riskGaps : (undecidedRows.length ? undecidedRows : treatmentRows).map((row) => ({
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
      // An unrated event carries only the QM placeholder from `calculatedAsil` —
      // label it "Not rated" rather than letting that placeholder read as a
      // classification an engineer made (same rule ReportDocument prints).
      sourceRefs: safetyEvents.map((event) => ({ kind: "hazardousEvent" as const, id: event.id, label: `${event.title} (${classificationRatingsComplete(event.classification) ? effectiveAsil(event) : "Not rated"})` })),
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
      detail: !studio.narrative
        ? "The deterministic executive briefing will be used."
        : narrativeState === "ok"
          ? studio.narrative.decision.status === "accepted"
            ? "The report narrative has an explicit engineer acceptance."
            : studio.narrative.decision.status === "pending"
              ? "The AI-authored narrative is awaiting an engineer decision."
              : "The deterministic executive briefing will be used; the rejected draft is retained for traceability."
          // Not "ok": whatever the saved decision says, the narrative no longer
          // describes the current analysis — the sheet falls back to the
          // deterministic briefing until it is regenerated and re-reviewed.
          : `${NARRATIVE_FRESHNESS_DETAIL[narrativeState]} The report prints the deterministic briefing until then.`,
      state: studio.narrative && (studio.narrative.decision.status === "pending" || narrativeState !== "ok") ? "warning" : "passed",
      sourceRefs: studio.narrative?.evidenceRefs ?? [],
    },
    {
      id: "review-assignment",
      label: "Review assignment",
      detail: !studio.reviewer?.trim()
        ? "Assign an accountable reviewer before approving the report baseline."
        : selfReviewBlocks(studio)
          ? `The reviewer (${studio.reviewer.trim()}) also prepared the report. Assign a different person as reviewer before approval.`
          : reviewerIsOwner(studio)
            ? `Approved with ${studio.reviewer.trim()} as both preparer and reviewer, before independent review was required. The next revision needs a different reviewer.`
            : `Review responsibility is assigned to ${studio.reviewer.trim()}.`,
      state: !studio.reviewer?.trim() || selfReviewBlocks(studio) ? "blocking" : reviewerIsOwner(studio) ? "warning" : "passed",
      sourceRefs: [projectRef(project)],
    },
  ];
  const blockers = checks.filter((check) => check.state === "blocking").length;
  const warnings = checks.filter((check) => check.state === "warning").length;
  const passed = checks.filter((check) => check.state === "passed").length;
  const score = Math.max(0, Math.round(((passed + warnings * 0.5) / checks.length) * 100));
  return { score, passed, warnings, blockers, checks };
}

/**
 * Draft against the readiness expected after this narrative is reviewed.
 * Normalize its self-dependent gate to passed, retaining the report's denominator.
 * A pending or stale predecessor must not contaminate its replacement's inputs.
 */
function narrativeReadiness(project: Project, method: FeasibilityMethod): ReportReadiness {
  const readiness = reportReadiness(project, method);
  const checks = readiness.checks.map((check) => check.id === "narrative" ? { ...check, state: "passed" as const } : check);
  const passed = checks.filter((check) => check.state === "passed").length;
  const warnings = checks.filter((check) => check.state === "warning").length;
  const blockers = checks.filter((check) => check.state === "blocking").length;
  const score = Math.max(0, Math.round(((passed + warnings * 0.5) / checks.length) * 100));
  return { score, passed, warnings, blockers, checks };
}

/** One row of the exported claim trace: the studio's claim, its basis and its sources. */
export interface ClaimTraceRow {
  id: string;
  statement: string;
  basis: string;
  sources: string[];
}

export const CLAIM_TRACE_HEADING = "10. Claim trace";
export const CLAIM_TRACE_NOTE = "Each claim ID matches the claim marker on the report sheet in Report Studio. Sources are the records the claim is computed from, by their record references.";

/**
 * The studio's claim trace for the exported report, so a reader of the .md or .docx can
 * follow each claim ID to its sources without the app. Derived entirely from the analysis
 * the report fingerprint already hashes; source labels follow the studio's trace panel.
 */
export function claimTraceRows(project: Project, method: FeasibilityMethod): ClaimTraceRow[] {
  return reportClaims(project, method).map((claim) => ({
    id: claim.id,
    statement: claim.statement,
    basis: claim.confidence === "deterministic" ? "Deterministic" : "Reviewed AI",
    sources: claim.sourceRefs.map((source) => {
      const ref = recordRef(project, source.id);
      if (!ref) return source.label;
      const prefix = [`${ref} · `, `[${ref}] `].find((value) => source.label.startsWith(value));
      return `${ref} · ${prefix ? source.label.slice(prefix.length) : source.label}`;
    }),
  }));
}

/** The Markdown report export: the analysis report plus the claim trace appendix. */
export function reportMarkdown(project: Project, method: FeasibilityMethod): string {
  const rows = claimTraceRows(project, method);
  const appendix = [
    `## ${CLAIM_TRACE_HEADING}`,
    "",
    `_${CLAIM_TRACE_NOTE}_`,
    "",
    "| Claim | Statement | Basis | Sources |",
    "|---|---|---|---|",
    ...rows.map((row) => `| ${row.id} | ${markdownReportText(row.statement)} | ${row.basis} | ${row.sources.length ? row.sources.map(markdownReportText).join("; ") : "—"} |`),
  ].join("\n");
  return generateReport(project, method, appendix);
}

export function reportClaims(project: Project, method: FeasibilityMethod, recordedRows = reportTreatmentRows(project, method)): ReportClaim[] {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const summary = summarizeProject(project, effectiveMethod);
  const readiness = projectReadiness(project, effectiveMethod);
  const risks = priorityRisks(project, effectiveMethod);
  const model = riskModelOf(project);
  // C-002 states an obligation ("N threat scenarios ... require an explicit treatment
  // decision"), so its population is the project's own acceptable threshold
  // (`!isRiskAcceptable`), never a fixed `risk >= 4` -- the standard's High/Critical bands
  // do not move with `model.acceptableMax`.
  const aboveThreshold = risks.filter((risk) => risk.risk !== null && !isRiskAcceptable(risk.risk, model));
  const partialFinding = partialTreatmentFinding(risks, model.acceptableMax);
  const safetyTrace = safetyDamageTrace(project);
  const functionalSafety = safetySummary(project, safetyTrace);
  const safetyEvents = functionalSafetyState(project).hazardousEvents;
  const citedSafetyGoals = new Map<string, ReportSourceRef>();
  const safetyRefs: ReportSourceRef[] = safetyEvents.map(event => {
    const invalid = safetyTrace.byEvent.get(event.id)?.some(link => link.status !== "linked");
    const rating = classificationRatingsComplete(event.classification) ? effectiveAsil(event) : "Not rated";
    const { goal } = eventSafetyGoal(project, event);
    if (goal) citedSafetyGoals.set(goal.id, { kind: "safetyGoal", id: goal.id, label: goal.title.trim() || "Untitled safety goal" });
    const note = event.safetyGoalId && !goal ? " · Check safety goal link" : "";
    return { kind: "hazardousEvent", id: event.id, label: `${event.title} (${rating})${invalid ? " · Check damage links" : ""}${note}` };
  });
  safetyRefs.push(...citedSafetyGoals.values());
  for (const [id, label] of safetyTrace.linkedSources) safetyRefs.push({ kind: "damage", id, label });
  const architecture = project.architecture;
  const evidence = evidenceCounts(project);
  const treatmentRows = recordedRows.filter(row => row.thresholdStatus === "above-threshold");
  const residualRefs = recordedRows.filter(row => row.residualRisk !== null && !isRiskAcceptable(row.residualRisk, model))
    .map(row => ({ kind: "attackPath" as const, id: row.pathId, label: treatmentPathLabel(project, row) }));
  const missingResidualRefs = missingResidualRows(recordedRows).map(row => missingResidualRef(project, row));
  const outstanding = incompleteAssessmentRefs(project);
  const pendingTreatment = pendingTreatmentNote(summary.threatCount > 0, outstanding.length > 0);
  const decidedCount = treatmentRows.filter((row) => row.decisionComplete).length;
  const undecidedCount = treatmentRows.length - decidedCount;
  const assurance = assuranceState(project);
  const assuranceGate = assuranceReadiness(project, effectiveMethod);
  const assuranceCounts = assuranceSummary(project);
  const coverageCheck = assuranceGate.checks.find(check => check.id === "goal-coverage");
  const uncoveredThreats = coverageCheck?.refIds.length ? assuranceCheckRefs(project, coverageCheck) : [];
  const uncoveredThreatCount = uncoveredThreats.length;
  const goalsWithoutClaim = new Set(assuranceGate.checks.find(check => check.id === "goal-claim-coverage")?.refIds);
  const tracedGoals = goalsWithThreatTrace(project, assurance.goals);
  const brokenGoalCount = tracedGoals.filter(goal => goal.trace.missingIds.length).length;
  const goalRefs = tracedGoals.map(goal => ({
    kind: "cybersecurityGoal" as const,
    id: goal.id,
    label: (goal.statement.trim() || "Untitled cybersecurity goal") + (goal.trace.missingIds.length ? " · Missing scenario link" : "") + (goalsWithoutClaim.has(goal.id) ? " · No supporting claim" : ""),
  }));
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
      statement: [
        aboveThreshold.length || !partialFinding ? `${aboveThreshold.length} threat scenario${aboveThreshold.length === 1 ? " is" : "s are"} above the acceptable risk threshold (risk value > ${model.acceptableMax})${aboveThreshold.length ? `; ${aboveThreshold.length === 1 ? "it requires" : "they require"} an explicit treatment decision` : ""}.` : "",
        partialFinding,
        residualReviewFinding(summary, model),
        summary.unassessedThreatCount ? `${summary.unassessedThreatCount} threat scenario${summary.unassessedThreatCount === 1 ? " needs" : "s need"} assessment before risk posture is complete.` : "",
      ].filter(Boolean).join(" "),
      kind: "risk",
      confidence: "deterministic",
      sourceRefs: dedupeRefs([...residualRefs, ...missingResidualRefs, ...risks.filter((risk) => risk.risk === null || !isRiskAcceptable(risk.risk, model)).flatMap((risk): ReportSourceRef[] => [
        { kind: "threat", id: risk.threatId, label: risk.threatTitle },
        ...(risk.knownPath && !isRiskAcceptable(risk.knownPath.risk, model) ? [{ kind: "attackPath" as const, id: risk.knownPath.id, label: risk.knownPath.label }] : []),
      ])]),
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
        ? `${functionalSafety.eventCount} HARA hazardous event${functionalSafety.eventCount === 1 ? " is" : "s are"} recorded, ${functionalSafety.acceptedCount} classification${functionalSafety.acceptedCount === 1 ? " is" : "s are"} accepted, and ${functionalSafety.linkedCyberDamageCount} cybersecurity damage scenario${functionalSafety.linkedCyberDamageCount === 1 ? " is" : "s are"} cross-linked.${safetyTrace.invalidLinkCount ? ` ${safetyTrace.invalidLinkCount} damage link${safetyTrace.invalidLinkCount === 1 ? " needs" : "s need"} review.` : ""}`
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
        ? `${treatmentRows.length} attack path${treatmentRows.length === 1 ? "" : "s"} exceed${treatmentRows.length === 1 ? "s" : ""} the acceptable risk threshold; ${decidedCount} of ${treatmentRows.length} carr${decidedCount === 1 ? "ies" : "y"} a recorded ISO/SAE 21434 risk-treatment decision${undecidedCount ? `, leaving ${undecidedCount} undecided` : ""}.${pendingTreatment ? ` ${pendingTreatment}` : ""}`
        : pendingTreatment || INITIAL_RISKS_WITHIN_THRESHOLD,
      kind: "treatment",
      confidence: "deterministic",
      sourceRefs: [...treatmentRows.map((row) => ({ kind: "attackPath" as const, id: row.pathId, label: `${row.threatTitle} — ${row.pathTitle}` })), ...outstanding],
    },
    {
      id: "C-009",
      title: "Assurance coverage",
      statement: assuranceCounts.goalCount || assuranceCounts.claimCount
        ? `${assuranceCounts.goalCount} cybersecurity goal${assuranceCounts.goalCount === 1 ? "" : "s"} and ${assuranceCounts.claimCount} cybersecurity claim${assuranceCounts.claimCount === 1 ? "" : "s"} are recorded (clauses 9.4–9.5). ${uncoveredThreatCount ? `${uncoveredThreatCount} threat scenario${uncoveredThreatCount === 1 ? "" : "s"} above the acceptable risk threshold still lack${uncoveredThreatCount === 1 ? "s" : ""} a covering goal` : "Every threat scenario above the acceptable risk threshold is covered by a goal"}, and ${assuranceCounts.goalsWithoutClaimCount ? `${assuranceCounts.goalsWithoutClaimCount} goal${assuranceCounts.goalsWithoutClaimCount === 1 ? "" : "s"} still lack${assuranceCounts.goalsWithoutClaimCount === 1 ? "s" : ""} a supporting claim` : "every goal carries a supporting claim"}.${brokenGoalCount ? ` ${brokenGoalCount} goal${brokenGoalCount === 1 ? " has" : "s have"} missing scenario links.` : ""} ${assuranceCounts.acceptedClaimCount} of ${assuranceCounts.claimCount} claim${assuranceCounts.claimCount === 1 ? "" : "s"} ${assuranceCounts.claimCount === 1 ? "is" : "are"} accepted.`
        : `No cybersecurity goals or claims are recorded; the assurance case (ISO/SAE 21434 clauses 9.4–9.5) has not yet been started.${coverageCheck?.refIds.length ? ` ${coverageCheck.detail}` : ""}`,
      kind: "assurance",
      confidence: "deterministic",
      sourceRefs: [
        ...uncoveredThreats,
        ...goalRefs,
        ...assurance.claims.map((claim) => ({ kind: "cybersecurityClaim" as const, id: claim.id, label: claim.statement.trim() || "Untitled cybersecurity claim" })),
      ],
    },
  ];
}

export function deterministicNarrative(project: Project, audience: ReportAudience, method: FeasibilityMethod): string {
  return narrativeText(project, audience, method, false);
}

function narrativeText(project: Project, audience: ReportAudience, method: FeasibilityMethod, afterNarrativeReview: boolean): string {
  const effectiveMethod = feasibilityMethodOf(project, method);
  const summary = summarizeProject(project, effectiveMethod);
  const risks = priorityRisks(project, effectiveMethod);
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
  const aboveThreshold = risks.filter(row => row.treatmentState === "covered" || row.treatmentState === "gap");
  const partialFinding = partialTreatmentFinding(risks, model.acceptableMax);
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
  const residual = residualReviewFinding(summary, model);
  const focus = (top.length ? ` The most material assessed scenarios are ${top.join(" and ")}.` : summary.unassessedThreatCount || residual ? "" : " No high or critical threat scenarios are currently recorded.")
    + (residual ? ` ${residual}` : "")
    + (partialFinding ? ` ${partialFinding}` : "")
    + (summary.unassessedThreatCount ? ` ${summary.unassessedThreatCount} threat scenario(s) need assessment; risk posture remains incomplete.` : "");
  const action = gaps.length
    ? ` ${gaps.length} threat scenario${gaps.length === 1 ? "" : "s"} above the acceptable risk threshold (risk value > ${model.acceptableMax}) ${gaps.length === 1 ? "lacks" : "lack"} ${policy.treatment === "verified" ? "a verified, tested control" : "a proposed mitigation"} and should remain open for treatment.`
    : aboveThreshold.length
      ? (policy.treatment === "verified"
        ? " Verified controls with passing evidence cover every threat scenario above the acceptable risk threshold; residual-risk decisions still require engineering review."
        : " Mitigations are recorded for every threat scenario above the acceptable risk threshold; effectiveness evidence and residual-risk decisions still require engineering review.")
      : summary.residualAboveThresholdCount ? " Review the recorded residual ratings and treatment rationales before release."
      : summary.unresolvedResidualCount ? " Review the supporting ratings before relying on residual risk."
      : " Continue validating assumptions and monitoring architecture changes before release.";
  if (audience === "audit") {
    const readiness = afterNarrativeReview ? narrativeReadiness(project, effectiveMethod) : reportReadiness(project, effectiveMethod);
    return `The assessment contains ${assetLabel}, ${threatLabel} and ${pathLabel}. Report readiness is ${readiness.score}%, with ${readiness.blockers} blocking and ${readiness.warnings} advisory check${readiness.warnings === 1 ? "" : "s"}.${safetyContext}${focus}${action}`;
  }
  if (audience === "supplier") {
    return `This handoff records the cybersecurity risk context for ${project.name}, covering ${assetLabel} and ${threatLabel}.${focus}${action} Supplier responses should reference the associated scenario and provide implementation or verification evidence for each agreed treatment.`;
  }
  if (audience === "executive") {
    return `The ${project.name} assessment covers ${assetLabel} and ${threatLabel} across ${project.items.length} item definition${project.items.length === 1 ? "" : "s"}. ${priority.length}${summary.unassessedThreatCount ? " fully assessed" : ""} scenario${priority.length === 1 ? " is" : "s are"} currently rated high or critical.${focus}${action}`;
  }
  return `The engineering assessment for ${project.name} contains ${assetLabel}, ${threatLabel} and ${pathLabel}.${safetyContext}${focus}${action} Risk values are derived from the recorded impact and attack-feasibility inputs; unresolved assumptions and evidence gaps remain subject to engineer review.`;
}

function narrativeRefs(claims: ReportClaim[], highlights: PriorityRiskRow[], missingResiduals: ReportSourceRef[]): ReportSourceRef[] {
  const refs: ReportSourceRef[] = [];
  for (const row of highlights) {
    refs.push({ kind: "threat", id: row.threatId, label: row.threatTitle });
    if (row.knownPath) refs.push({ kind: "attackPath", id: row.knownPath.id, label: row.knownPath.label });
  }
  const unique = new Map([...refs, ...claims.flatMap(claim => claim.sourceRefs)].map(ref => [`${ref.kind}:${ref.id}`, ref]));
  return dedupeRefs([...missingResiduals, ...unique.values()]).slice(0, 24);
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

function narrativeAssurance(claims: ReportClaim[], source: "model" | "built-in", ...scopeNotes: string[]): AiEvidenceAssurance {
  return {
    confidence: source === "model" ? "medium" : "high",
    assumptions: ["The saved TARA model is the authoritative scope for this report draft."],
    notChecked: [
      "Independent verification of implementation evidence",
      "Legal or certification interpretation of the report",
      "Risk changes after the current project revision",
    ],
    evidence: [...scopeNotes.filter(Boolean), ...claims.map(claim => `${claim.id}: ${claim.title}`)],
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
  const effectiveMethod = feasibilityMethodOf(project, method);
  // Captured from the same snapshot the narrative is built from. If the analysis
  // moves while generation is in flight, the stored fingerprint no longer matches
  // and the draft reads as stale — it cannot be accepted until it is regenerated.
  const sourceFingerprint = narrativeSourceFingerprint(project, effectiveMethod, audience);
  const treatmentRows = reportTreatmentRows(project, effectiveMethod);
  const claims = reportClaims(project, effectiveMethod, treatmentRows);
  const risks = priorityRisks(project, effectiveMethod);
  const limit = narrativeRiskLimit(audience);
  const highlights = reportRiskHighlights(risks, limit);
  const missing = missingResidualRows(treatmentRows);
  const citedPaths = missing.slice(0, limit).map(row => missingResidualRef(project, row));
  const residualScope = citedPaths.length < missing.length
    ? `The residual review sample covers ${citedPaths.length} of ${missing.length} decisions without a result.` : "";
  const refs = narrativeRefs(claims, highlights, citedPaths);
  if (providerCandidates(settings).length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      id: uid("rpt-ai"),
      audience,
      content: narrativeText(project, audience, effectiveMethod, true),
      createdAt: new Date().toISOString(),
      source: "built-in",
      provider: builtInTrace(settings),
      assurance: narrativeAssurance(claims, "built-in", residualScope),
      evidenceRefs: refs,
      sourceFingerprint,
      decision: { status: "pending" },
    };
  }

  const readiness = narrativeReadiness(project, effectiveMethod);
  const truncated = highlights.length < risks.length;
  const modelFingerprint = truncated ? narrativeSourceFingerprint(project, effectiveMethod, audience, "model") : sourceFingerprint;
  const riskScope = truncated ? {
    included: highlights.length, total: risks.length,
    highOrCritical: risks.filter(row => row.risk !== null && row.risk >= 4).length,
    incomplete: risks.filter(row => row.risk === null).length,
  } : undefined;
  const evidencePack = {
    project: { name: project.name, vehicleType: project.vehicleType, version: project.version, standard: project.standard },
    audience: REPORT_EDITIONS[audience],
    feasibilityMethod: effectiveMethod,
    readiness: { score: readiness.score, blockers: readiness.blockers, warnings: readiness.warnings },
    claims: claims.map((claim) => ({ id: claim.id, statement: claim.statement })),
    ...(riskScope && { riskScope }),
    ...(missing.length > 0 && { residualReview: { total: missing.length, paths: citedPaths } }),
    priorityRisks: highlights,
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
    : narrativeText(project, audience, effectiveMethod, true);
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
    assurance: narrativeAssurance(claims, source, source === "model" && riskScope
      ? `Scenario details supplied for ${riskScope.included} of ${riskScope.total}. Across the assessment, ${riskScope.highOrCritical} rated high or critical and ${riskScope.incomplete} incomplete.`
      : "", residualScope),
    evidenceRefs: refs,
    sourceFingerprint: source === "model" ? modelFingerprint : sourceFingerprint,
    decision: { status: "pending", note: result.ok ? undefined : `Built-in narrative used because the configured model was unavailable: ${result.error ?? "unknown error"}` },
  };
}

// ---------- structured JSON export ----------

type ExportedTreatmentRow<Basis extends TreatmentRiskBasis> = Omit<TreatmentDecisionEvidence, "residualRisk" | "residualNote"> & Basis & {
  residualRisk?: RiskValue;
  residualNote?: string;
};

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
  treatmentDecisions: ExportedTreatmentRow<Extract<TreatmentRiskBasis, { thresholdStatus: "above-threshold" }>>[];
  /** Saved decisions on paths outside the current required-decision count. */
  additionalTreatmentDecisions: ExportedTreatmentRow<Exclude<TreatmentRiskBasis, { thresholdStatus: "above-threshold" }>>[];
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
  const effectiveMethod = feasibilityMethodOf(project, method);
  const state = assuranceState(project);
  const decisions = reportTreatmentRows(project, effectiveMethod).map(({ residualRisk, residualNote, ...row }) => (
    residualRisk === null ? { ...row, residualNote } : { ...row, residualRisk }
  ));
  return {
    meta: {
      generatedAt: new Date().toISOString(),
      template: REPORT_TEMPLATE,
      feasibilityMethod: effectiveMethod,
      assessmentModelVersion: ASSESSMENT_MODEL_VERSION,
      fingerprint: reportFingerprint(project, effectiveMethod),
      publication: reportPublicationState(project, effectiveMethod),
    },
    project,
    readiness: reportReadiness(project, effectiveMethod),
    claims: reportClaims(project, effectiveMethod),
    priorityRisks: priorityRisks(project, effectiveMethod),
    assurance: {
      goals: state.goals,
      claims: state.claims,
      summary: assuranceSummary(project),
      readiness: assuranceReadiness(project, effectiveMethod),
    },
    treatmentDecisions: decisions.filter(row => row.thresholdStatus === "above-threshold"),
    additionalTreatmentDecisions: decisions.filter(row => row.thresholdStatus !== "above-threshold"),
    calTable: {
      table: CAL_TABLE,
      qualifier: CAL_QUALIFIER,
    },
    coverage: standardsCoverage(project, effectiveMethod),
    annexMapping: annexMapping(project),
  };
}
