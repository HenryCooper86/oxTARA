// oxTARA — the whole-project review draft: one ordered list of everything that needs an
// engineer's judgement today, plus an optional AI summary paragraph. Every finding comes
// from a population the app already computes once (treatmentDecisionRows, the register's
// unassessed/rationale rules, controlEvidenceAdvisories, compareAssessmentBaseline), so this
// module never invents a second definition of a gap — it collects and orders them.
//
// The AI summary is advisory like the assistant chat: it inserts nothing, seals nothing, and
// always shows its provenance (model, or built-in deterministic). The findings list is the
// substantive content and is recomputed on every render of the panel, so it cannot go stale.
import { streamChat, type StreamHandlers } from "./ai";
import { assessmentGap, attackPathRisk, firstInvalidImpactCategory, hasRationale, isRiskAcceptable } from "./engine";
import { controlEvidenceAdvisories } from "./control-evidence";
import { OFFLINE_PROVIDER, providerCandidates } from "./providers";
import { riskModelOf } from "./risk-model";
import { compareAssessmentBaseline } from "./assessment-changes";
import { recordRef } from "./record-refs";
import { recordedResidualRisk, treatmentComplete } from "./treatment";
import { feasibilityMethodOf } from "./feasibility-method";
import type { AiEvidenceProviderTrace, AiSettings, FeasibilityMethod, Project, RiskValue } from "./types";
import { damageSearchHit, type SearchHit as RegisterSearchHit } from "./search";


export type ReviewSeverity = "high" | "medium" | "low";

export const REVIEW_KIND_LABELS = {
  undecidedTreatment: "Undecided treatment",
  staleDecision: "Potentially stale decision",
  unassessedThreat: "Needs assessment",
  incompleteImpact: "Incomplete impact assessment",
  residualAboveThreshold: "Residual risk above threshold",
  controlEvidence: "Control evidence advisory",
  missingRationale: "Missing rating rationale",
} as const;

export interface ReviewFinding {
  kind: keyof typeof REVIEW_KIND_LABELS;
  severity: ReviewSeverity;
  title: string;
  detail: string;
  risk: RiskValue | null;
  residualRisk?: RiskValue;
  target: RegisterSearchHit;
}

export interface ProjectReview {
  findings: ReviewFinding[];
  counts: Record<ReviewSeverity, number>;
  staleBaselineName: string | null;
}

/** Collects and orders the review agenda. Deterministic; recomputed on every call. */
export function buildProjectReview(project: Project, method: FeasibilityMethod): ProjectReview {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const model = riskModelOf(project);
  const findings: ReviewFinding[] = [];
  const unassessedPaths = new Set<string>();

  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const damage of asset.damageScenarios) {
        const category = firstInvalidImpactCategory(damage.impact);
        if (!category && hasRationale(damage.impactRationale)) continue;
        const target = damageSearchHit(project, item, asset, damage);
        if (category) {
          findings.push({
            kind: "incompleteImpact", severity: "high", title: `${target.ref ?? "Damage scenario"} ${damage.title}`,
            detail: `${category.label} impact ${damage.impact[category.key] === null ? "is unrated" : "needs a rating from 0 to 4"}.`,
            risk: null, target,
          });
          continue;
        }
        findings.push({
          kind: "missingRationale", severity: "low",
          title: `${target.ref ?? "Damage scenario"} ${damage.title}`,
          detail: "No impact rationale recorded.", risk: null, target,
        });
      }
      for (const threat of asset.threatScenarios) {
        const unfinished = threat.attackPaths.find(path => assessmentGap(asset, path));
        const target = (path?: typeof threat.attackPaths[number]): RegisterSearchHit => ({
          kind: path ? "attackPath" : "threat",
          id: path?.id ?? threat.id,
          label: path?.title ?? threat.title,
          context: `${item.name} › ${asset.name}`,
          view: "tara",
          itemId: item.id,
          assetId: asset.id,
          threatId: threat.id,
          ref: recordRef(project, path?.id ?? threat.id),
        });
        if (unfinished || !threat.attackPaths.length) {
          findings.push({
            kind: "unassessedThreat",
            severity: "high",
            title: `${recordRef(project, threat.id) ?? "Threat"} ${threat.title}`,
            detail: unfinished ? `${unfinished.title} · ${assessmentGap(asset, unfinished)}` : "No attack path recorded.",
            risk: null,
            target: { ...target(unfinished), intent: "assessment" },
          });
        }
        for (const path of threat.attackPaths) {
          const initial = attackPathRisk(asset, path, method, model);
          if (initial === null) unassessedPaths.add(path.id);
          if (initial !== null && !isRiskAcceptable(initial, model) && !treatmentComplete(path)) {
            findings.push({
              kind: "undecidedTreatment",
              severity: "high",
              title: `${recordRef(project, path.id) ?? "Attack path"} ${path.title}`,
              detail: `Initial risk ${initial} is above the acceptable threshold (risk value > ${model.acceptableMax}) with no recorded avoid / reduce / share / retain decision and rationale.`,
              risk: initial,
              target: { ...target(path), intent: "treatment" },
            });
          }
          const residual = recordedResidualRisk(asset, path, method, model);
          if (residual !== null && !isRiskAcceptable(residual, model)) {
            findings.push({
              kind: "residualAboveThreshold", severity: "high",
              title: `${recordRef(project, path.id) ?? "Attack path"} ${path.title}`,
              detail: `Recorded residual risk ${residual} exceeds the project threshold of ${model.acceptableMax}. Review the residual ratings and decision rationale.`,
              risk: initial, residualRisk: residual, target: { ...target(path), intent: "treatment" },
            });
          }
          if (!hasRationale(path.feasibilityRationale)) {
            findings.push({
              kind: "missingRationale",
              severity: "low",
              title: `${recordRef(project, path.id) ?? "Attack path"} ${path.title}`,
              detail: "No feasibility rationale recorded.",
              risk: initial,
              target: target(path),
            });
          }
        }
      }
    }
  }

  for (const advisory of controlEvidenceAdvisories(project)) {
    findings.push({
      kind: "controlEvidence",
      severity: "medium",
      title: `${recordRef(project, advisory.controlId) ?? "Control"} ${advisory.title}`,
      detail: advisory.kind === "invalid"
        ? "Evidence integrity or timestamp validation failed; review the sealed records before relying on this control."
        : advisory.kind === "unverified"
          ? "Marked implemented or verified without a passing evidence record for its latest test."
          : "The latest sealed evidence record for this control failed.",
      risk: null,
      target: { kind: "control", id: advisory.controlId, label: advisory.title, context: "Controls registry", view: "tara", ref: recordRef(project, advisory.controlId) },
    });
  }

  let staleBaselineName: string | null = null;
  const baselines = project.governance?.baselines ?? [];
  if (baselines.length) {
    const baseline = baselines[baselines.length - 1];
    staleBaselineName = baseline.name;
    const comparison = compareAssessmentBaseline(project, baseline);
    if (comparison.valid) {
      for (const change of comparison.changes) {
        if (!change.decisionNeedsReview || !change.target) continue;
        findings.push({
          kind: "staleDecision",
          severity: "high",
          title: `${change.ref ? `${change.ref} ` : ""}${change.label}`,
          detail: `The recorded decision is unchanged while its supporting assessment changed since baseline “${baseline.name}”.`,
          risk: null,
          target: { ...change.target, intent: unassessedPaths.has(change.target.id) ? "assessment" : "treatment" },
        });
      }
    }
  }

  const severityOrder: Record<ReviewSeverity, number> = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || (b.residualRisk ?? b.risk ?? 0) - (a.residualRisk ?? a.risk ?? 0) || a.title.localeCompare(b.title));
  const counts: Record<ReviewSeverity, number> = { high: 0, medium: 0, low: 0 };
  for (const finding of findings) counts[finding.severity]++;
  return { findings, counts, staleBaselineName };
}

/** The no-provider summary: deterministic, same shape as the model draft it substitutes for. */
export function deterministicReviewNarrative(review: ProjectReview, projectName: string): string {
  const high = review.findings.filter((finding) => finding.severity === "high");
  const undecided = high.filter((finding) => finding.kind === "undecidedTreatment").length;
  const stale = high.filter((finding) => finding.kind === "staleDecision").length;
  const unassessed = high.filter((finding) => finding.kind === "unassessedThreat").length;
  const impacts = high.filter((finding) => finding.kind === "incompleteImpact").length;
  const residuals = high.filter(finding => finding.kind === "residualAboveThreshold").length;
  const priorities = [...new Set(high.map(finding => finding.title))].slice(0, 3);
  const agenda = priorities.length ? ` Start with ${priorities.join(", ")}.` : "";
  const counts = [
    `${undecided} undecided treatment${undecided === 1 ? "" : "s"}`,
    `${stale} potentially stale decision${stale === 1 ? "" : "s"}${review.staleBaselineName ? ` since “${review.staleBaselineName}”` : ""}`,
    `${unassessed} unassessed threat${unassessed === 1 ? "" : "s"}`,
    `${residuals} residual risk${residuals === 1 ? "" : "s"} above threshold`,
    `${impacts} incomplete impact assessment${impacts === 1 ? "" : "s"}`,
    `${review.counts.medium} control ${review.counts.medium === 1 ? "advisory" : "advisories"}`,
    `${review.counts.low} missing rationale${review.counts.low === 1 ? "" : "s"}`,
  ];
  const open = counts.filter(count => !count.startsWith("0 "));
  return open.length
    ? `Deterministic findings for ${projectName} include ${open.join(", ")}.${agenda}`
    : `Deterministic findings for ${projectName} show no open review items.`;
}

export interface ReviewNarrativeDraft {
  content: string;
  source: "model" | "built-in";
  provider: AiEvidenceProviderTrace;
}

/** Drafts the prioritized summary paragraph; built-in deterministic when no provider answers. */
export async function draftProjectReviewNarrative(
  settings: AiSettings,
  project: Project,
  method: FeasibilityMethod,
  signalId: string,
  handlers: StreamHandlers = {},
): Promise<ReviewNarrativeDraft> {
  const review = buildProjectReview(project, method);
  const fallback: ReviewNarrativeDraft = {
    content: deterministicReviewNarrative(review, project.name),
    source: "built-in",
    provider: {
      providerId: OFFLINE_PROVIDER.id,
      providerName: OFFLINE_PROVIDER.name,
      model: OFFLINE_PROVIDER.model,
      protocol: OFFLINE_PROVIDER.protocol,
      routingMode: settings.routingMode,
      attemptedProviders: [OFFLINE_PROVIDER.name],
      fallbackUsed: false,
    },
  };
  if (providerCandidates(settings).length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return fallback;
  }
  const evidencePack = {
    project: { name: project.name },
    counts: review.counts,
    staleBaseline: review.staleBaselineName,
    findings: review.findings.slice(0, 12).map((finding) => ({ kind: REVIEW_KIND_LABELS[finding.kind], severity: finding.severity, title: finding.title, detail: finding.detail })),
  };
  const result = await streamChat(settings, [
    {
      role: "system",
      content: "You are the review assistant inside an automotive cybersecurity engineering tool. Write concise, neutral, audit-safe prose. Use only the supplied findings. Never claim compliance, certification, testing or implementation. Do not invent numbers, record identifiers or evidence.",
    },
    {
      role: "user",
      content: `Draft a 120-180 word prioritized review agenda for the engineer's morning. Name what to fix first and why, grouped by severity; end with one concrete next action. No headings, no markdown lists.\n\nFindings pack:\n${JSON.stringify(evidencePack, null, 2)}`,
    },
  ], signalId, handlers);
  if (!result.ok || !result.text.trim()) return { ...fallback, provider: { ...fallback.provider, fallbackUsed: true, attemptedProviders: result.attemptedProviders ?? [OFFLINE_PROVIDER.name] } };
  const provider = settings.providers.find((entry) => entry.id === result.providerId) ?? settings.providers[0];
  return {
    content: result.text.trim().slice(0, 2_000),
    source: "model",
    provider: {
      providerId: provider.id,
      providerName: result.providerName ?? provider.name,
      model: provider.model,
      protocol: provider.protocol,
      routingMode: settings.routingMode,
      attemptedProviders: result.attemptedProviders ?? [provider.name],
      fallbackUsed: (result.attemptedProviders?.length ?? 1) > 1,
    },
  };
}
