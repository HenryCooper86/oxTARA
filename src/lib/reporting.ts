import { streamChat, type StreamHandlers } from "./ai";
import { evidenceCounts, evidenceFingerprint } from "./evidence";
import {
  isRiskAcceptable,
  projectReadiness,
  summarizeProject,
  threatRisk,
  uid,
} from "./engine";
import { activeProvider, OFFLINE_PROVIDER, providerCandidates } from "./providers";
import {
  effectiveAsil,
  functionalSafetyState,
  safetyFingerprint,
  safetyReadiness,
  safetySummary,
} from "./safety";
import type {
  AiEvidenceAssurance,
  AiEvidenceProviderTrace,
  AiSettings,
  FeasibilityMethod,
  Project,
  ReportAudience,
  ReportNarrativeDraft,
  ReportSourceRef,
  ReportStudioState,
  RiskValue,
} from "./types";

export const REPORT_TEMPLATE = {
  id: "tara-professional-assessment",
  name: "Tara Professional Assessment",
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
  kind: "scope" | "risk" | "safety" | "architecture" | "evidence" | "treatment";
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
  risk: RiskValue;
  pathCount: number;
  mitigationCount: number;
  treatmentState: "covered" | "gap" | "acceptable";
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
      aiEvidence: (project.aiEvidence ?? []).map((record) => ({
        id: record.id,
        outputFingerprint: record.outputFingerprint,
        decision: record.decision,
        linkedEntities: record.linkedEntities,
      })),
    },
    method,
    reportTemplate: REPORT_TEMPLATE,
  });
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

export function priorityRisks(project: Project): PriorityRiskRow[] {
  const rows: PriorityRiskRow[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const risk = threatRisk(asset, threat);
    rows.push({
      itemId: item.id,
      itemName: item.name,
      assetId: asset.id,
      assetName: asset.name,
      threatId: threat.id,
      threatTitle: threat.title,
      risk,
      pathCount: threat.attackPaths.length,
      mitigationCount: threat.mitigations.length,
      treatmentState: isRiskAcceptable(risk) ? "acceptable" : threat.mitigations.length ? "covered" : "gap",
    });
  }
  return rows.sort((a, b) => b.risk - a.risk || b.pathCount - a.pathCount || a.threatTitle.localeCompare(b.threatTitle));
}

export function reportReadiness(project: Project): ReportReadiness {
  const assets = project.items.flatMap((item) => item.assets);
  const threats = assets.flatMap((asset) => asset.threatScenarios.map((threat) => ({ asset, threat })));
  const highWithoutTreatment = threats.filter(({ asset, threat }) => !isRiskAcceptable(threatRisk(asset, threat)) && threat.mitigations.length === 0);
  const withoutPaths = threats.filter(({ threat }) => threat.attackPaths.length === 0);
  const evidence = evidenceCounts(project);
  const architecture = project.architecture;
  const studio = reportStudioState(project);
  const safetyState = functionalSafetyState(project);
  const safetyGate = safetyReadiness(project);
  const safetyEvents = safetyState.hazardousEvents;
  const safetyBaselineCurrent = safetyState.status === "approved" && safetyState.baselineFingerprint === safetyFingerprint(project);
  const checks: ReportReadinessCheck[] = [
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
      detail: highWithoutTreatment.length ? `${highWithoutTreatment.length} high or critical risk${highWithoutTreatment.length === 1 ? " has" : "s have"} no mitigation.` : "Every high and critical risk has a proposed treatment.",
      state: highWithoutTreatment.length ? "blocking" : "passed",
      sourceRefs: highWithoutTreatment.map(({ threat }) => ({ kind: "threat", id: threat.id, label: threat.title })),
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

export function reportClaims(project: Project): ReportClaim[] {
  const summary = summarizeProject(project);
  const readiness = projectReadiness(project);
  const risks = priorityRisks(project);
  const priority = risks.filter((risk) => risk.risk >= 4);
  const functionalSafety = safetySummary(project);
  const safetyEvents = functionalSafetyState(project).hazardousEvents;
  const safetyRefs: ReportSourceRef[] = safetyEvents.map((event) => ({ kind: "hazardousEvent", id: event.id, label: `${event.title} (${effectiveAsil(event)})` }));
  const architecture = project.architecture;
  const evidence = evidenceCounts(project);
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
      statement: `${priority.length} threat scenario${priority.length === 1 ? " is" : "s are"} rated high or critical; ${priority.length === 1 ? "it requires" : "they require"} an explicit treatment decision.`,
      kind: "risk",
      confidence: "deterministic",
      sourceRefs: priority.map((risk) => ({ kind: "threat", id: risk.threatId, label: risk.threatTitle })),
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
  ];
}

export function deterministicNarrative(project: Project, audience: ReportAudience): string {
  const summary = summarizeProject(project);
  const risks = priorityRisks(project);
  const priority = risks.filter((risk) => risk.risk >= 4);
  const gaps = priority.filter((risk) => risk.treatmentState === "gap");
  const assetLabel = `${summary.assetCount} asset${summary.assetCount === 1 ? "" : "s"}`;
  const threatLabel = `${summary.threatCount} threat scenario${summary.threatCount === 1 ? "" : "s"}`;
  const pathLabel = `${summary.attackPathCount} attack path${summary.attackPathCount === 1 ? "" : "s"}`;
  const top = priority.slice(0, 2).map((risk) => risk.threatTitle);
  const safety = safetySummary(project);
  const safetyContext = safety.eventCount
    ? ` The functional-safety interface contains ${safety.eventCount} hazardous event${safety.eventCount === 1 ? "" : "s"}, with ${safety.acceptedCount} accepted ASIL classification${safety.acceptedCount === 1 ? "" : "s"} and ${safety.linkedCyberDamageCount} linked cybersecurity damage scenario${safety.linkedCyberDamageCount === 1 ? "" : "s"}.`
    : " No formal HARA hazardous event has been recorded, so functional-safety implications remain unassessed.";
  const focus = top.length ? ` The most material scenarios are ${top.join(" and ")}.` : " No high or critical threat scenarios are currently recorded.";
  const action = gaps.length
    ? ` ${gaps.length} priority risk${gaps.length === 1 ? " lacks" : "s lack"} a proposed mitigation and should remain open for treatment.`
    : priority.length
      ? " Proposed mitigations exist for every high and critical scenario; effectiveness evidence and residual-risk decisions still require engineering review."
      : " Continue validating assumptions and monitoring architecture changes before release.";
  if (audience === "audit") {
    const readiness = reportReadiness(project);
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

function narrativeRefs(project: Project): ReportSourceRef[] {
  const claims = reportClaims(project);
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

function narrativeAssurance(project: Project, source: "model" | "built-in"): AiEvidenceAssurance {
  return {
    confidence: source === "model" ? "medium" : "high",
    assumptions: ["The saved TARA model is the authoritative scope for this report draft."],
    notChecked: [
      "Independent verification of implementation evidence",
      "Legal or certification interpretation of the report",
      "Risk changes after the current project revision",
    ],
    evidence: reportClaims(project).map((claim) => `${claim.id}: ${claim.title}`),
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
  const refs = narrativeRefs(project);
  if (providerCandidates(settings).length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      id: uid("rpt-ai"),
      audience,
      content: deterministicNarrative(project, audience),
      createdAt: new Date().toISOString(),
      source: "built-in",
      provider: builtInTrace(settings),
      assurance: narrativeAssurance(project, "built-in"),
      evidenceRefs: refs,
      decision: { status: "pending" },
    };
  }

  const claims = reportClaims(project);
  const readiness = reportReadiness(project);
  const evidencePack = {
    project: { name: project.name, vehicleType: project.vehicleType, version: project.version, standard: project.standard },
    audience: REPORT_EDITIONS[audience],
    feasibilityMethod: method,
    readiness: { score: readiness.score, blockers: readiness.blockers, warnings: readiness.warnings },
    claims: claims.map((claim) => ({ id: claim.id, statement: claim.statement })),
    priorityRisks: priorityRisks(project).slice(0, 8),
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
    : deterministicNarrative(project, audience);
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
    assurance: narrativeAssurance(project, source),
    evidenceRefs: refs,
    decision: { status: "pending", note: result.ok ? undefined : `Built-in narrative used because the configured model was unavailable: ${result.error ?? "unknown error"}` },
  };
}
