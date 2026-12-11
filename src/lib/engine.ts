// oxTARA — ISO/SAE 21434 flavoured assessment engine
import type {
  AttackPath, AttackVector, Asset, Asil, CybersecurityClaimStatus, DamageScenario, FeasibilityMethod, FeasibilityMetrics,
  ImpactRating, InitialImpactRating, InitialFeasibilityMetrics, Item, Project, ProjectMeta, ProjectReadiness, ProjectSummary, ReadinessStep, RiskModel, RiskValue,
  ReportSourceRef, SecProp, StrideCat, ThreatScenario,
} from "./types";
import { evidenceReviewStatus, GEN_KIND_LABELS } from "./evidence";
import { controlsOf, CONTROL_STATUS_LABELS, isImplemented } from "./controls";
import { controlEvidenceSummary, reportEvidenceLabel } from "./control-evidence";
import { recordRef } from "./record-refs";
import { RISK_LABELS, RISK_NAMES } from "./risk-labels";
import { DEFAULT_RISK_MODEL, isDefaultRiskModel, riskModelOf } from "./risk-model";
import { markdownReportText } from "./markdown-report-text";
import { uid } from "./uid";
import { isRecord } from "./json";
import { CAL_TABLE, TREATMENT_LABELS, pendingTreatmentNote, residualResultCounts, treatmentSummary } from "./treatment";
import { isTreated, readinessPolicyOf, readinessPolicySummary, treatingControls, treatmentPolicyHint } from "./readiness-policy";
import { ANNEX_MAPPING_QUALIFIER, annexMapping, annexMappingMarkdown } from "./annex-mapping";
import { COVERAGE_QUALIFIER, coverageMarkdown, standardsCoverage } from "./standards-coverage";
import { NARRATIVE_FRESHNESS_DETAIL, reportAssuranceCase, reportNarrativeView, reportPublicationState, reportTreatmentSummary, priorityRisks, reportTreatmentRows, treatmentInitialRiskLabel, treatmentPathLabel } from "./reporting";
import { classificationRatingsComplete, eventSafetyGoal, safetyDamageTrace, safetyFingerprint } from "./safety";
import { attackPotentialFeasibility, describeAttackPotentialAdaptation, FEASIBILITY_METHOD_LABELS, feasibilityMethodOf } from "./feasibility-method";

// ---------- labels ----------
export const SEC_PROP_LABELS: Record<SecProp, string> = {
  confidentiality: "Confidentiality",
  integrity: "Integrity",
  availability: "Availability",
  authenticity: "Authenticity",
  authorization: "Authorization",
  nonRepudiation: "Non-repudiation",
};

export const STRIDE_LABELS: Record<StrideCat, string> = {
  spoofing: "Spoofing",
  tampering: "Tampering",
  repudiation: "Repudiation",
  informationDisclosure: "Information disclosure",
  denialOfService: "Denial of service",
  elevationOfPrivilege: "Elevation of privilege",
};

export const IMPACT_CATEGORY_LABELS: { key: keyof ImpactRating; label: string; hint: string }[] = [
  { key: "safety", label: "Safety", hint: "Harm to persons" },
  { key: "financial", label: "Financial", hint: "Monetary loss" },
  { key: "operational", label: "Operational", hint: "Vehicle / fleet operation" },
  { key: "privacy", label: "Privacy", hint: "Personal data" },
];

export const FEAS_METRIC_LABELS: { key: keyof FeasibilityMetrics; label: string; short: string; hint: string }[] = [
  { key: "elapsedTime", label: "Elapsed time", short: "Time", hint: "Time the attacker needs" },
  { key: "specialistExpertise", label: "Specialist expertise", short: "Expertise", hint: "Skill level required" },
  { key: "knowledge", label: "Knowledge of item", short: "Knowledge", hint: "Insider knowledge required" },
  { key: "windowOfOpportunity", label: "Window of opportunity", short: "Window", hint: "Access opportunity" },
  { key: "equipment", label: "Equipment", short: "Equipment", hint: "Tools / hardware required" },
];

/**
 * Per-level anchors for the 1..5 feasibility selects. The direction is the app's: 5 = very high
 * FEASIBILITY (easy for the attacker), 1 = very low. Index 0 is level 1. The wording condenses
 * the rating guidance in catalog.ts (`ASSET_TEMPLATES` header comment).
 */
export const FEAS_LEVEL_ANCHORS: Record<keyof FeasibilityMetrics, readonly [string, string, string, string, string]> = {
  elapsedTime: ["months", "weeks", "days", "hours", "minutes"],
  specialistExpertise: ["several fields at once", "rare specialism", "expert", "proficient", "layman"],
  knowledge: ["keys or credentials", "proprietary internals", "sensitive", "restricted", "public"],
  windowOfOpportunity: ["narrow moment or teardown", "difficult", "moderate", "easy", "always reachable"],
  equipment: ["lab-grade", "bespoke", "specialised commercial", "cheap commodity", "standard"],
};

/** Select option text for a feasibility level, making the direction unmistakable at both ends. */
export function feasibilityOptionLabel(key: keyof FeasibilityMetrics, level: number): string {
  const anchor = FEAS_LEVEL_ANCHORS[key][level - 1];
  const tail = level === 5 ? " (easiest for attacker)" : level === 1 ? " (hardest for attacker)" : "";
  return `${level} — ${anchor}${tail}`;
}

/**
 * Names for the 0..4 impact selects, matching the ISO/SAE 21434 bands the CAL table
 * already uses (treatment.ts `impactBand`: category 4 -> severe, 3 -> major, 2 -> moderate,
 * 0-1 -> negligible). 0 reads "None" so "no impact" and "negligible impact" stay distinct.
 */
export const IMPACT_LEVEL_NAMES = ["None", "Negligible", "Moderate", "Major", "Severe"] as const;
export function impactOptionLabel(level: number): string {
  return `${level} — ${IMPACT_LEVEL_NAMES[level] ?? ""}`.trim();
}

// `RISK_LABELS` and `RISK_NAMES` moved to risk-labels.ts so risk-model.ts can
// use them without a risk-model↔engine import cycle; imported above and re-exported here so
// every existing importer keeps working. The 5x5 matrix itself is now per project:
// `DEFAULT_RISK_MODEL` in risk-model.ts holds the ISO/SAE 21434 style default.
export { RISK_LABELS, RISK_NAMES };

// Microsoft-TMT-style priority label (Critical/High/Medium/Low/Informational)
export const TMT_PRIORITY_LABELS: Record<RiskValue, string> = {
  1: "Informational",
  2: "Low",
  3: "Medium",
  4: "High",
  5: "Critical",
};

export const THREAT_STATUS_LABELS: Record<string, string> = {
  notStarted: "Not started",
  needsInvestigation: "Needs investigation",
  notApplicable: "Not applicable",
  mitigated: "Mitigated",
};

/** The single source for this enum's display text — was drifting between "Adjacent
 * network" (GoalsPanel) and "Adjacent" (ReportDocument, this file's own CAL table
 * header) for the same `AttackVector` value. "Adjacent network" is the fuller,
 * CVSS/Annex-D-style term, so it wins; every surface showing an attack vector imports
 * this rather than spelling its own copy. */
export const ATTACK_VECTOR_LABELS: Record<AttackVector, string> = {
  network: "Network",
  adjacent: "Adjacent network",
  local: "Local",
  physical: "Physical",
};

export const CLAIM_STATUS_LABELS: Record<CybersecurityClaimStatus, string> = {
  draft: "Draft",
  accepted: "Accepted",
  rejected: "Rejected",
};

// ---------- ISO 26262 (HARA / ASIL) ----------
export const ASIL_ORDER: Asil[] = ["QM", "A", "B", "C", "D"];

export function asilRank(a: Asil): number {
  return ASIL_ORDER.indexOf(a);
}

// ISO 26262 ASIL determination table:
// [severity S1..S3][controllability C1..C3][exposure E1..E4]
const ASIL_TABLE: Asil[][][] = [
  [["QM", "QM", "QM", "QM"], ["QM", "QM", "QM", "A"], ["QM", "QM", "A", "B"]],
  [["QM", "QM", "QM", "A"], ["QM", "QM", "A", "B"], ["QM", "A", "B", "C"]],
  [["QM", "QM", "A", "B"], ["QM", "A", "B", "C"], ["A", "B", "C", "D"]],
];

export function asilOf(severity: number, exposure: number, controllability: number): Asil {
  if (severity <= 0 || exposure <= 0 || controllability <= 0) return "QM";
  return ASIL_TABLE[clamp(severity, 1, 3) - 1][clamp(controllability, 1, 3) - 1][clamp(exposure, 1, 4) - 1];
}

export function damageAsil(d: DamageScenario): Asil | undefined {
  if (!d.hara) return undefined;
  return asilOf(d.hara.severity, d.hara.exposure, d.hara.controllability);
}

/** Highest ASIL among the damage scenarios a threat can lead to (via its attack paths). */
export function threatAsil(asset: Asset, threat: ThreatScenario): Asil | undefined {
  const ids = new Set(threat.attackPaths.map((ap) => ap.damageScenarioId).filter((x): x is string => !!x));
  let best: Asil | undefined;
  const consider = (d: DamageScenario) => {
    const a = damageAsil(d);
    if (a && (!best || asilRank(a) > asilRank(best))) best = a;
  };
  const candidates = ids.size ? asset.damageScenarios.filter((d) => ids.has(d.id)) : asset.damageScenarios;
  candidates.forEach(consider);
  return best;
}

/** Security ↔ safety interface: an ASIL C/D safety goal is at stake. */
export function isSafetyRelevant(asil?: Asil): boolean {
  return asil === "C" || asil === "D";
}

export const HARA_LEVEL_LABELS = {
  severity: ["S0", "S1", "S2", "S3"],
  exposure: ["E0", "E1", "E2", "E3", "E4"],
  controllability: ["C0", "C1", "C2", "C3"],
};

// ---------- helpers ----------
// `uid` moved to uid.ts so controls.ts can use it without an engine↔controls
// import cycle; re-exported here (and imported above) so every existing importer
// and every factory below keeps working.
export { uid };

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Shared date+time display, previously copy-pasted byte-identical into EvidenceLedger,
 * TreatmentPanel and ClaimsPanel. Blank or unparsable input renders as "", never as a
 * raw ISO string or a thrown error — every call site is a UI label, not a diagnostic. */
export function formatDate(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

/** Attack feasibility value 1..5 from the five ISO 21434 metrics. */
export function attackFeasibility(m: FeasibilityMetrics, method: FeasibilityMethod): number;
export function attackFeasibility(m: InitialFeasibilityMetrics, method: FeasibilityMethod): number | null;
export function attackFeasibility(m: InitialFeasibilityMetrics, method: FeasibilityMethod): number | null {
  const vals = [m.elapsedTime, m.specialistExpertise, m.knowledge, m.windowOfOpportunity, m.equipment];
  if (!vals.every((value): value is number => value !== null)) return null;
  if (method === "attackPotential") {
    return attackPotentialFeasibility({
      elapsedTime: vals[0],
      specialistExpertise: vals[1],
      knowledge: vals[2],
      windowOfOpportunity: vals[3],
      equipment: vals[4],
    });
  }
  if (method === "average") {
    return clamp(vals.reduce((a, b) => a + b, 0) / vals.length, 1, 5);
  }
  return clamp(Math.max(...vals), 1, 5);
}

/** Impact value 1..5 from the four damage-scenario categories. */
export function impactValue(impact: ImpactRating): number;
export function impactValue(impact: InitialImpactRating): number | null;
export function impactValue(impact: InitialImpactRating): number | null {
  const values = IMPACT_CATEGORY_LABELS.map(({ key }) => impact[key]);
  return values.every((value): value is number => value !== null) ? clamp(Math.max(...values) + 1, 1, 5) : null;
}

/** Risk value 1..5 = matrix(attack feasibility, impact value), from the project's risk model. */
export function riskValue(af: number, impact: number, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue {
  return model.matrix[clamp(af, 1, 5) - 1][clamp(impact, 1, 5) - 1];
}

export function isRiskAcceptable(r: RiskValue | null, model: RiskModel = DEFAULT_RISK_MODEL): boolean {
  return r !== null && r <= model.acceptableMax;
}

export function assetMaxImpact(asset: Asset): number | null {
  if (asset.damageScenarios.length === 0) return 1;
  const values = asset.damageScenarios.map((d) => validImpact(d.impact) ? impactValue(d.impact) : null);
  return values.every((value): value is number => value !== null) ? Math.max(...values) : null;
}

/** Damage records behind the initial impact, including all ties at the asset maximum. */
export function pathImpactSources(asset: Asset, path: AttackPath): DamageScenario[] {
  if (path.damageScenarioId) return asset.damageScenarios.filter((damage) => damage.id === path.damageScenarioId);
  if (asset.damageScenarios.some((damage) => !validImpact(damage.impact))) return [];
  const maximum = assetMaxImpact(asset);
  return asset.damageScenarios.filter((damage) => impactValue(damage.impact) === maximum);
}

/** Identify the source of the impact shown in a report's attack-path row. */
export function reportPathImpact(project: Project, asset: Asset, path: AttackPath, risk: RiskValue | null): string {
  if (path.damageScenarioId) {
    const damage = asset.damageScenarios.find(candidate => candidate.id === path.damageScenarioId);
    if (!damage) return "— (linked damage scenario missing)";
    const source = recordRef(project, damage.id) ?? damage.title;
    return `${risk === null ? "—" : impactValue(damage.impact)} (${source})`;
  }
  return risk === null ? "—" : `${assetMaxImpact(asset)} (asset maximum)`;
}

/** Calculation semantics are versioned independently from stored engineering records. */
export const ASSESSMENT_MODEL_VERSION = 2;

export function firstInvalidImpactCategory(impact: InitialImpactRating) {
  return IMPACT_CATEGORY_LABELS.find(({ key }) => impact[key] === null || !Number.isInteger(impact[key]) || impact[key] < 0 || impact[key] > 4);
}

export function validImpact(impact: InitialImpactRating): impact is ImpactRating {
  return !firstInvalidImpactCategory(impact);
}

/** A rationale counts only when it has visible text; whitespace is the same as absent. */
export function hasRationale(text: string | undefined): boolean {
  return !!text && text.trim().length > 0;
}

export function validFeasibility(metrics: InitialFeasibilityMetrics): metrics is FeasibilityMetrics {
  return FEAS_METRIC_LABELS.every(({ key }) => metrics[key] !== null && Number.isInteger(metrics[key]) && metrics[key] >= 1 && metrics[key] <= 5);
}

export function pathDamageIssue(asset: Asset, path: AttackPath) {
  const linked = path.damageScenarioId ? asset.damageScenarios.find(d => d.id === path.damageScenarioId) : undefined;
  if (path.damageScenarioId && !linked) return { kind: "missing-link", label: "Linked damage scenario is missing" } as const;
  const candidates = linked ? [linked] : asset.damageScenarios;
  if (!candidates.length) return { kind: "no-damage", label: "No damage scenario" } as const;
  const damage = candidates.find(d => !validImpact(d.impact));
  if (damage) {
    const incomplete = IMPACT_CATEGORY_LABELS.some(({ key }) => damage.impact[key] === null);
    return { kind: "invalid-impact", label: incomplete ? "Impact ratings incomplete" : "Impact ratings need review", damage } as const;
  }
  return null;
}

export function assessmentGap(asset: Asset, path: AttackPath | null): string | null {
  if (!path) return "No attack path";
  const issue = pathDamageIssue(asset, path);
  if (issue) return issue.label;
  if (!validFeasibility(path.feasibility)) {
    return FEAS_METRIC_LABELS.some(({ key }) => path.feasibility[key] === null)
      ? "Feasibility ratings incomplete" : "Feasibility ratings need review";
  }
  return null;
}

/** Actionable sources for incomplete risk assessments, including threats without a path. */
export function incompleteAssessmentRefs(project: Project): ReportSourceRef[] {
  const refs: ReportSourceRef[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    for (const path of threat.attackPaths.length ? threat.attackPaths : [null]) {
      const gap = assessmentGap(asset, path);
      if (!gap) continue;
      const record = path ?? threat;
      refs.push({ kind: path ? "attackPath" : "threat", id: record.id,
        label: `${recordRef(project, record.id) ?? record.id} · ${record.title} — ${gap}` });
    }
  }
  return refs;
}

export function* incompleteDamageScenarios(project: Project) {
  for (const item of project.items) for (const asset of item.assets) for (const damage of asset.damageScenarios) {
    if (!validImpact(damage.impact)) yield { item, asset, damage };
  }
}

/** Unfinished damage records that a reviewer cannot reach through a path's current repair action. */
export function additionalImpactRefs(project: Project): ReportSourceRef[] {
  const refs: ReportSourceRef[] = [];
  for (const item of project.items) for (const asset of item.assets) {
    const unfinished = asset.damageScenarios.filter(damage => !validImpact(damage.impact));
    if (!unfinished.length) continue;
    const reachable = new Set<string>();
    for (const threat of asset.threatScenarios) for (const path of threat.attackPaths) {
      // The asset-maximum repair action opens the first unfinished damage on this asset.
      reachable.add(path.damageScenarioId || unfinished[0].id);
    }
    for (const damage of unfinished) {
      if (reachable.has(damage.id)) continue;
      const category = firstInvalidImpactCategory(damage.impact)!;
      const problem = damage.impact[category.key] === null ? "is unrated" : "needs a rating from 0 to 4";
      refs.push({ kind: "damage", id: damage.id,
        label: `${recordRef(project, damage.id) ?? damage.id} · ${damage.title} — ${category.label} impact ${problem}` });
    }
  }
  return refs;
}

export function pathImpactValue(asset: Asset, path: AttackPath): number | null {
  if (!path.damageScenarioId) return asset.damageScenarios.length ? assetMaxImpact(asset) : null;
  const damage = asset.damageScenarios.find((d) => d.id === path.damageScenarioId);
  return damage && validImpact(damage.impact) ? impactValue(damage.impact) : null;
}

export function attackPathRisk(asset: Asset, path: AttackPath, method: FeasibilityMethod, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue | null {
  if (assessmentGap(asset, path)) return null;
  const impact = pathImpactValue(asset, path);
  const af = attackFeasibility(path.feasibility, method);
  return af === null || impact === null ? null : riskValue(af, impact, model);
}

/** Keep the strongest observed path separate from the final scenario rating. */
export function assessPathRisks<T>(paths: readonly T[], riskOf: (path: T) => RiskValue | null) {
  let highest: { path: T; risk: RiskValue } | null = null;
  let complete = paths.length > 0;
  for (const path of paths) {
    const risk = riskOf(path);
    if (risk === null) complete = false;
    else if (!highest || risk > highest.risk) highest = { path, risk };
  }
  return { risk: complete && highest ? highest.risk : null, highest };
}

export function assessThreatPaths(asset: Asset, threat: ThreatScenario, method: FeasibilityMethod, model: RiskModel) {
  return assessPathRisks(threat.attackPaths, path => attackPathRisk(asset, path, method, model));
}

export function threatRisk(asset: Asset, threat: ThreatScenario, method: FeasibilityMethod, model: RiskModel = DEFAULT_RISK_MODEL): RiskValue | null {
  return assessThreatPaths(asset, threat, method, model).risk;
}

/**
 * The risk value plus the impact value and attack feasibility that produce it, taken from
 * the attack path with the maximum path risk — so a risk-overview row always shows a pair
 * that combines into the shown risk value. The asset-level maximum impact and the first
 * path can each belong to a different scenario than the controlling one, so printing
 * either next to the threat's risk would show values that never combine into it. Null
 * exactly when `threatRisk` is null (no path, or any path unassessed), in which case the
 * overview prints unresolved dashes. Ties keep the first path, like `Math.max`.
 */
export function controllingRiskFactors(
  asset: Asset,
  threat: ThreatScenario,
  method: FeasibilityMethod,
  model: RiskModel = DEFAULT_RISK_MODEL,
): { risk: RiskValue; impact: number; feasibility: number } | null {
  const risk = threatRisk(asset, threat, method, model);
  if (risk === null) return null;
  let best: AttackPath | null = null;
  let bestRisk = 0;
  for (const path of threat.attackPaths) {
    const pathRisk = attackPathRisk(asset, path, method, model) ?? 0;
    if (!best || pathRisk > bestRisk) { best = path; bestRisk = pathRisk; }
  }
  if (!best) return null;
  // Same impact resolution `attackPathRisk` scores the path with: the linked damage
  // scenario when it resolves, otherwise the asset-level maximum.
  const impact = pathImpactValue(asset, best);
  const feasibility = attackFeasibility(best.feasibility, method);
  return feasibility === null || impact === null ? null : { risk, impact, feasibility };
}

export function summarizeProject(p: Project, method: FeasibilityMethod): ProjectSummary {
  // A stored project method always wins over the caller's fallback — see
  // feasibilityMethodOf. Every risk-derived number below is a function of it.
  const m = feasibilityMethodOf(p, method);
  const model = riskModelOf(p);
  const riskCounts: { [k: number]: number } = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const worst: { threatTitle: string; assetName: string; risk: RiskValue }[] = [];
  let assetCount = 0, threatCount = 0, attackPathCount = 0, unassessedThreatCount = 0;
  let safetyGoalCount = 0, safetyRelevantThreatCount = 0;
  for (const item of p.items) {
    safetyGoalCount += item.safetyGoals?.length ?? 0;
    for (const asset of item.assets) {
      assetCount++;
      for (const threat of asset.threatScenarios) {
        threatCount++;
        attackPathCount += threat.attackPaths.length;
        const r = threatRisk(asset, threat, m, model);
        if (r === null) unassessedThreatCount++;
        else {
          riskCounts[r] = (riskCounts[r] ?? 0) + 1;
          worst.push({ threatTitle: threat.title, assetName: asset.name, risk: r });
        }
        if (isSafetyRelevant(threatAsil(asset, threat))) safetyRelevantThreatCount++;
      }
    }
  }
  worst.sort((a, b) => b.risk - a.risk);
  // A required TypeScript field is not a runtime guarantee for JSON loaded from disk or an
  // older in-memory object, so every registry read stays defensive with `?? []`.
  const controlCount = (p.controls ?? []).length;
  const implementedControlCount = (p.controls ?? []).filter(isImplemented).length;
  return {
    itemCount: p.items.length,
    assetCount,
    threatCount,
    attackPathCount,
    controlCount,
    implementedControlCount,
    riskCounts,
    unassessedThreatCount,
    ...residualResultCounts(p, m, model),
    worst: worst.slice(0, 8),
    safetyGoalCount,
    safetyRelevantThreatCount,
  };
}

/** A product-facing view of how far an analysis has progressed towards a reviewable TARA. */
export function projectReadiness(p: Project, method: FeasibilityMethod): ProjectReadiness {
  // Stored project method wins over the caller's fallback — see summarizeProject.
  const m = feasibilityMethodOf(p, method);
  const model = riskModelOf(p);
  const policy = readinessPolicyOf(p);
  const items = p.items;
  const assets = items.flatMap((item) => item.assets);
  const threats = assets.flatMap((asset) => asset.threatScenarios.map((threat) => ({ asset, threat })));
  // `!isRiskAcceptable(...)`, never a re-derived `> 2`: this is the population
  // behind the "Risk treatment" readiness step and `openTreatmentCount` below,
  // and every other surface in the same gate family already asks the function
  // -- `treatmentSummary` (treatment.ts, whose own doc says so), the report's
  // `treatmentDecisionRows` and `reportReadiness.highWithoutTreatment`
  // (reporting.ts) and TreatmentPanel. With a literal here the agreement was
  // coincidence: moving the acceptability threshold in one place would have
  // left this step quietly selecting the old population with the whole suite
  // still green (proven by mutation -- flipping isRiskAcceptable to `r <= 3`
  // failed 11 tests, not one of them a readiness treatment-gate test). Same
  // divergence class already closed at treatment.ts:65.
  const treatmentRequired = threats.filter(({ asset, threat }) => threat.attackPaths.some((path) => { const risk = attackPathRisk(asset, path, m, model); return risk !== null && !isRiskAcceptable(risk, model); }));
  const treated = treatmentRequired.filter(({ threat }) => isTreated(p, threat, policy));

  const ratio = (done: number, total: number, empty = 0) => total > 0 ? done / total : empty;
  const itemQuality = ratio(items.filter((item) => item.description.trim().length > 0).length, items.length);
  const scopeProgress = items.length > 0 ? 0.65 + itemQuality * 0.35 : 0;
  const assetProgress = ratio(items.filter((item) => item.assets.length > 0).length, items.length);
  const damageProgress = ratio(assets.filter((asset) => asset.damageScenarios.length > 0 && asset.damageScenarios.every((d) => validImpact(d.impact))).length, assets.length);
  const threatProgress = ratio(assets.filter((asset) => asset.threatScenarios.length > 0).length, assets.length);
  const pathProgress = ratio(threats.filter(({ asset, threat }) => threatRisk(asset, threat, m, model) !== null).length, threats.length);
  const treatmentProgress = treatmentRequired.length > 0
    ? ratio(treated.length, treatmentRequired.length)
    : (threats.length > 0 ? 1 : 0);

  // Decision coverage (ISO/SAE 21434): a distinct gate from control coverage above.
  // A threat can have controls (treatmentProgress complete) and still have no recorded
  // avoid/reduce/share/retain decision — this step tracks that separately, per attack path.
  // `treatmentSummary` derives the project's own risk model internally, the same one this
  // function already rated `treatmentRequired` against above.
  const decisions = treatmentSummary(p, m);
  const treatmentDecisionProgress = decisions.required > 0
    ? ratio(decisions.decided, decisions.required)
    : (threats.length > 0 ? 1 : 0);

  const values = [
    scopeProgress, assetProgress, damageProgress, threatProgress, pathProgress, treatmentProgress,
    treatmentDecisionProgress,
  ];
  const definitions: ReadonlyArray<readonly [ReadinessStep["id"], string, string]> = [
    ["scope", "Item definition", "Define the system boundary and operating context."],
    ["assets", "Asset coverage", "Identify valuable assets and security properties."],
    ["damage", "Damage analysis", "Describe damage scenarios and rate their impact."],
    ["threats", "Threat coverage", "Map credible STRIDE threat scenarios to every asset."],
    ["paths", "Attack paths", "Assess attack paths and feasibility for each threat."],
    ["treatment", "Risk treatment", treatmentPolicyHint(policy)],
    ["treatmentDecision", "Treatment decisions", `${decisions.required - decisions.decided} treatment decision${decisions.required - decisions.decided === 1 ? "" : "s"} remaining. Record a decision and rationale for each attack path above the acceptance threshold.`],
  ];
  const steps = definitions.map(([id, label, detail], index) => ({
    id,
    label,
    detail,
    progress: values[index],
    complete: values[index] >= 0.999,
  }));
  const next = steps.find((step) => !step.complete);
  const score = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 100);

  return {
    score,
    steps,
    nextAction: next?.detail ?? "Review the report, supporting evidence, and approval checks.",
    openTreatmentCount: Math.max(0, treatmentRequired.length - treated.length),
  };
}

// ---------- factories ----------
export function newProject(partial: Partial<Project> = {}): Project {
  const t = nowIso();
  return {
    id: uid("prj"),
    name: partial.name ?? "New TARA project",
    description: partial.description ?? "",
    vehicleType: partial.vehicleType ?? "",
    version: partial.version ?? "1.0.0",
    standard: "ISO/SAE 21434",
    createdAt: partial.createdAt ?? t,
    updatedAt: t,
    items: partial.items ?? [],
    controls: partial.controls ?? [],
    architecture: partial.architecture ?? { elements: [], flows: [] },
    aiEvidence: partial.aiEvidence ?? [],
    // Captured at creation (the store passes the device default) so the
    // analysis owns its aggregation method from its first save on; see
    // Project.feasibilityMethod. Optional: templates that omit it resolve
    // through feasibilityMethodOf like any legacy project.
    feasibilityMethod: partial.feasibilityMethod,
  };
}

export function newItem(partial: Partial<Item> = {}): Item {
  return {
    id: uid("itm"),
    name: partial.name ?? "New item",
    description: partial.description ?? "",
    components: partial.components ?? [],
    assets: partial.assets ?? [],
    safetyGoals: partial.safetyGoals ?? [],
  };
}

export function newAsset(partial: Partial<Asset> = {}): Asset {
  return {
    id: uid("ast"),
    name: partial.name ?? "New asset",
    description: partial.description ?? "",
    securityProperties: partial.securityProperties ?? ["integrity", "availability"],
    damageScenarios: partial.damageScenarios ?? [],
    threatScenarios: partial.threatScenarios ?? [],
  };
}

export function unratedImpact(): InitialImpactRating {
  return { safety: null, financial: null, operational: null, privacy: null };
}

/** A suggested damage record can omit ratings even when its title is usable. */
export function draftImpact(value: unknown): InitialImpactRating {
  const impact = unratedImpact();
  if (!isRecord(value)) return impact;
  for (const { key } of IMPACT_CATEGORY_LABELS) {
    const raw = value[key];
    const numeric = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
    if (typeof numeric === "number" && Number.isFinite(numeric)) impact[key] = clamp(numeric, 0, 4);
  }
  return impact;
}

export function newDamage(partial: Partial<DamageScenario> = {}): DamageScenario {
  return {
    id: uid("dmg"),
    title: partial.title ?? "Damage scenario",
    description: partial.description ?? "",
    impact: partial.impact ?? unratedImpact(),
    hara: partial.hara,
    safetyGoalId: partial.safetyGoalId,
  };
}

export function newThreat(partial: Partial<ThreatScenario> = {}): ThreatScenario {
  return {
    id: uid("thr"),
    title: partial.title ?? "Threat scenario",
    description: partial.description ?? "",
    stride: partial.stride ?? "tampering",
    attackPaths: partial.attackPaths ?? [],
    controlLinks: partial.controlLinks ?? [],
    pendingControlTitles: partial.pendingControlTitles,
    status: partial.status,
    justification: partial.justification,
    attackMethod: partial.attackMethod,
    architectureSource: partial.architectureSource,
  };
}

export function unratedFeasibility(): InitialFeasibilityMetrics {
  return { elapsedTime: null, specialistExpertise: null, knowledge: null, windowOfOpportunity: null, equipment: null };
}

export function newAttackPath(partial: Partial<AttackPath> = {}): AttackPath {
  return {
    id: uid("atk"),
    title: partial.title ?? "Attack path",
    description: partial.description ?? "",
    vector: partial.vector ?? "adjacent network",
    feasibility: partial.feasibility ?? unratedFeasibility(),
  };
}

export function projectMeta(p: Project, method: FeasibilityMethod): ProjectMeta {
  const summary = summarizeProject(p, method);
  const readiness = projectReadiness(p, method);
  const decisions = treatmentSummary(p, method);
  return {
    id: p.id,
    name: p.name,
    updatedAt: p.updatedAt,
    itemCount: p.items.length,
    description: p.description,
    vehicleType: p.vehicleType,
    ...(p.trainingExample ? { trainingExample: { ...p.trainingExample } } : {}),
    assetCount: summary.assetCount,
    threatCount: summary.threatCount,
    attackPathCount: summary.attackPathCount,
    controlCount: summary.controlCount,
    unassessedThreatCount: summary.unassessedThreatCount,
    incompleteDamageCount: Array.from(incompleteDamageScenarios(p)).length,
    highRiskCount: summary.riskCounts[4] ?? 0,
    criticalRiskCount: summary.riskCounts[5] ?? 0,
    openTreatmentCount: readiness.openTreatmentCount,
    aboveThresholdPathCount: decisions.required,
    residualAboveThresholdCount: summary.residualAboveThresholdCount,
    unresolvedResidualCount: summary.unresolvedResidualCount,
    pendingDecisionCount: decisions.required - decisions.decided,
    readinessScore: readiness.score,
    nextAction: readiness.nextAction,
  };
}

// ---------- markdown report ----------
function esc(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/** `appendix` is Markdown placed after the last section, before the generator footer. */
export function generateReport(p: Project, method: FeasibilityMethod, appendix?: string): string {
  // The project's stored feasibility method, when set, is the analysis's own choice and
  // outranks the device default the caller passed; resolving once here keeps every number
  // below on one method, whatever default the exporting device carries.
  method = feasibilityMethodOf(p, method);
  const model = riskModelOf(p);
  const policy = readinessPolicyOf(p);
  const sum = summarizeProject(p, method);
  const reportStudio = p.reportStudio;
  const functionalSafety = p.functionalSafety;
  const haraEvents = functionalSafety?.hazardousEvents ?? [];
  const acceptedHaraEvents = haraEvents.filter((event) => event.classification.decision.status === "accepted").length;
  const audienceLabels = {
    executive: "Executive brief",
    engineering: "Engineering TARA",
    audit: "Assurance evidence pack",
    supplier: "Supplier handoff",
  } as const;
  const L: string[] = [];
  const push = (s = "") => L.push(s);
  const totalRisk = sum.threatCount || 1;
  const refOf = (id: string) => recordRef(p, id) ?? "—";
  const rationale = (text?: string) => (hasRationale(text) ? esc(text!.trim()) : "—");
  // HARA inputs render as their level label (S2, E4, C1…) — or an em dash while the
  // rating is still unset (`null`), never "Snull". A zero rating is a real selection.
  const haraRating = (prefix: string, value: number | null) => (value === null ? "—" : `${prefix}${value}`);

  push(`# TARA Report — ${p.name}`);
  if (p.trainingExample) push(`**TRAINING EXAMPLE v${p.trainingExample.version} — synthetic ratings, decisions and evidence. Not a vehicle assessment.**`);
  push();
  push(`**Standard:** ${p.standard}  |  **Version:** ${p.version}  |  **Vehicle type:** ${p.vehicleType || "n/a"}`);
  if (reportStudio) {
    push(`**Report edition:** ${audienceLabels[reportStudio.audience]}  |  **Revision:** ${reportStudio.revision}`);
    push(`**Template:** ${reportStudio.templateId} v${reportStudio.templateVersion}${reportStudio.baselineFingerprint ? `  |  **Baseline:** ${reportStudio.baselineFingerprint}` : ""}`);
  }
  // Always the effective status, never only the persisted one: a project that never opened
  // Report Studio is still a draft, and an approval whose baseline drifted demotes here
  // while the recorded decision stays intact as review history (`reportPublicationState`).
  push(`**Status:** ${reportPublicationState(p, method).status}`);
  push(`**Generated:** ${new Date().toISOString()}  |  **Attack feasibility method:** ${FEASIBILITY_METHOD_LABELS[method]}`);
  push();
  push("## 1. Executive summary");
  push();
  // The saved narrative speaks for this export only while it is accepted AND current for
  // this edition (`reportNarrativeView`: audience match plus source fingerprint). Any
  // other state renders the deterministic briefing — the same text Report Studio shows —
  // so accepted prose can never appear current against an analysis that moved on.
  const narrativeView = reportStudio ? reportNarrativeView(p, method, reportStudio.audience) : null;
  if (narrativeView) {
    push(narrativeView.content.trim());
    push();
    if (narrativeView.status === "accepted") {
      push(`_Narrative source: ${reportStudio!.narrative!.provider.providerName} · ${reportStudio!.narrative!.provider.model}; accepted by an engineer on ${reportStudio!.narrative!.decision.decidedAt ?? "an unrecorded date"}._`);
    } else if (reportStudio!.narrative && narrativeView.reason) {
      push(`_Saved narrative not used: ${NARRATIVE_FRESHNESS_DETAIL[narrativeView.reason]}_`);
    }
  } else {
    push(`${p.items.length} item(s), ${sum.assetCount} asset(s), ${sum.threatCount} threat scenario(s), ${sum.attackPathCount} attack path(s) analysed.`);
    push(`${sum.safetyGoalCount} safety goal(s) defined; ${haraEvents.length} HARA hazardous event(s) recorded and ${acceptedHaraEvents} ASIL classification(s) accepted.`);
  }
  push();
  push(`**Assessment model:** v${ASSESSMENT_MODEL_VERSION} · Missing or invalid evidence is unassessed.`);
  push();
  push("| Risk value | Count | Share |");
  push("|---|---|---|");
  for (const r of [5, 4, 3, 2, 1]) {
    const c = sum.riskCounts[r] ?? 0;
    push(`| **${RISK_NAMES[r as RiskValue]} (${r})** | ${c} | ${((c / totalRisk) * 100).toFixed(1)}% |`);
  }
  push(`| **Needs assessment** | ${sum.unassessedThreatCount} | ${((sum.unassessedThreatCount / totalRisk) * 100).toFixed(1)}% |`);
  push();
  const partialRisks = sum.unassessedThreatCount ? priorityRisks(p, method).filter(row => row.knownPath) : [];
  push(`> ${esc(reportTreatmentSummary(sum, model, partialRisks))}`);
  push();
  push("## 2. Risk overview");
  push();
  push("| Item | Asset | Threat scenario | Impact | Attack feasibility | Risk value |");
  push("|---|---|---|---|---|---|");
  for (const item of p.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        // Impact and feasibility come from the path that PRODUCES the max risk
        // (`controllingRiskFactors`); an unassessed threat keeps them unresolved.
        const factors = controllingRiskFactors(asset, threat, method, model);
        push(`| ${esc(item.name)} | ${esc(asset.name)} | ${esc(threat.title)} | ${factors ? factors.impact : "—"} | ${factors ? factors.feasibility : "—"} | **${factors?.risk ?? "Needs assessment"}** |`);
      }
    }
  }
  push();
  const riskGaps = incompleteAssessmentRefs(p);
  const gaps = [...riskGaps, ...additionalImpactRefs(p)];
  if (gaps.length) {
    push("### Outstanding assessments");
    for (const gap of gaps) push(`- ${markdownReportText(gap.label)}`);
    push();
  }
  push("## 3. Item analysis");
  p.items.forEach((item, i) => {
    push();
    push(`### 3.${i + 1} Item: ${item.name}`);
    push();
    push(`**Description:** ${item.description || "—"}`);
    if (item.components.length) push(`**Components:** ${item.components.join(", ")}`);
    const goals = item.safetyGoals ?? [];
    if (goals.length) push(`**Safety goals:** ${goals.map((g) => `${g.title} (ASIL ${g.asil})`).join(", ")}`);
    push();
    item.assets.forEach((asset, j) => {
      push(`#### 3.${i + 1}.${j + 1} Asset: ${asset.name}`);
      push();
      push(`**Description:** ${asset.description || "—"}`);
      if (asset.securityProperties.length) {
        push(`**Security properties:** ${asset.securityProperties.map((s) => SEC_PROP_LABELS[s]).join(", ")}`);
      }
      push();
      push("##### Damage scenarios");
      push();
      if (asset.damageScenarios.length === 0) {
        push("_None defined._");
      } else {
        push("| Ref | Scenario | S | F | O | P | Impact value | ASIL | Rationale |");
        push("|---|---|---|---|---|---|---|---|---|");
        asset.damageScenarios.forEach((d) => {
          push(`| ${refOf(d.id)} | ${esc(d.title)} | ${d.impact.safety ?? "Unrated"} | ${d.impact.financial ?? "Unrated"} | ${d.impact.operational ?? "Unrated"} | ${d.impact.privacy ?? "Unrated"} | ${impactValue(d.impact) ?? "Needs assessment"} | ${damageAsil(d) ?? "—"} | ${rationale(d.impactRationale)} |`);
        });
      }
      push();
      push("##### Threat scenarios and attack paths");
      push();
      if (asset.threatScenarios.length === 0) {
        push("_None defined._");
      }
      asset.threatScenarios.forEach((threat) => {
        const r = threatRisk(asset, threat, method, model);
        push();
        push(`**${refOf(threat.id)}: ${threat.title}** (STRIDE: ${STRIDE_LABELS[threat.stride]}) — risk value **${r ?? "Needs assessment"}**${r === null ? "" : ` (${RISK_NAMES[r]}, priority ${TMT_PRIORITY_LABELS[r]})`}`);
        push();
        push(`_Description:_ ${threat.description || "—"}`);
        if (threat.attackMethod) push(`_Attack method:_ ${threat.attackMethod}`);
        if (threat.status) push(`_Status:_ ${THREAT_STATUS_LABELS[threat.status] || threat.status}${threat.justification ? " — " + threat.justification : ""}`);
        push();
        if (threat.attackPaths.length) {
          push("| Ref | Attack path | Vector | ET | SE | KI | WO | EQ | AF | Impact | Risk | Rationale |");
          push("|---|---|---|---|---|---|---|---|---|---|---|---|");
          threat.attackPaths.forEach((ap) => {
            const af = attackFeasibility(ap.feasibility, method);
            const rv = attackPathRisk(asset, ap, method, model);
            push(
              `| ${refOf(ap.id)} | ${esc(ap.title)} | ${esc(ap.vector)} | ${ap.feasibility.elapsedTime ?? "—"} | ${ap.feasibility.specialistExpertise ?? "—"} | ${ap.feasibility.knowledge ?? "—"} | ${ap.feasibility.windowOfOpportunity ?? "—"} | ${ap.feasibility.equipment ?? "—"} | ${rv === null ? "—" : af} | ${esc(reportPathImpact(p, asset, ap, rv))} | **${rv ?? "Needs assessment"}** | ${rationale(ap.feasibilityRationale)} |`,
            );
          });
          const withSteps = threat.attackPaths.filter((ap) => ap.steps && ap.steps.length > 0);
          for (const ap of withSteps) {
            push();
            push(`_Authored attack steps (${refOf(ap.id)} — ${esc(ap.title)}):_`);
            ap.steps!.forEach((step, idx) => {
              const gate = step.gate ? ` [${step.gate}]` : "";
              const desc = step.description?.trim() ? ` — ${esc(step.description.trim())}` : "";
              push(`${idx + 1}. **${esc(step.title)}**${gate}${desc}`);
            });
          }
        }
        const resolved = controlsOf(p, threat);
        if (resolved.length) {
          push();
          push("_Controls:_");
          resolved.forEach(({ control }) => {
            const owner = control.owner?.trim() ? ` · ${esc(control.owner.trim())}` : "";
            const summary = controlEvidenceSummary(p, control.id);
            const evidence = summary.count ? ` · evidence: ${markdownReportText(reportEvidenceLabel(summary, p.reportStudio?.audience))}` : "";
            push(`- [${recordRef(p, control.id) ?? "—"}] ${esc(control.title)} — ${CONTROL_STATUS_LABELS[control.status]}${owner}${evidence}`);
          });
        }
        push();
      });
    });
  });
  push();
  push("## 4. Risk treatment");
  push();
  const open: string[] = [];
  for (const item of p.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        const r = threatRisk(asset, threat, method, model);
        if (r !== null && !isRiskAcceptable(r, model)) {
          const linked = controlsOf(p, threat);
          const verifiedTally = policy.treatment === "verified" ? `, ${treatingControls(p, threat, policy).length} verified with evidence` : "";
          open.push(
            `- **${RISK_NAMES[r]}** ${esc(item.name)} / ${esc(asset.name)} / ${esc(threat.title)} — ${linked.length ? `controls defined (${linked.length}, ${linked.filter(({ control }) => isImplemented(control)).length} implemented${verifiedTally})` : "⚠ no controls"}`,
          );
        }
      }
    }
  }
  for (const { threatTitle, knownPath } of partialRisks) {
    if (knownPath && !isRiskAcceptable(knownPath.risk, model)) {
      open.push(`- **${RISK_NAMES[knownPath.risk]}** ${esc(knownPath.label)} — ${esc(threatTitle)} (scenario assessment incomplete)`);
    }
  }
  // `push` (the local helper) takes exactly one string argument, so `push(...open)`
  // would silently drop every element past the first — JS discards extra arguments to
  // a fixed-arity function rather than erroring. Push straight onto `L` for a spread.
  if (open.length) L.push(...open);
  else push(sum.threatCount === 0 ? "No threat scenarios have been assessed." : sum.unassessedThreatCount ? "Complete the unassessed scenarios before concluding on risk acceptance." : `All assessed initial risks are within acceptable range (risk value ≤ ${model.acceptableMax}).`);
  push();
  push("## 5. Cybersecurity assurance case (ISO/SAE 21434 clauses 9.4–9.5)");
  push();
  const { goals, claimCount, sections } = reportAssuranceCase(p, reportStudio?.audience ?? "engineering");
  push(`${goals.length} cybersecurity goal(s) and ${claimCount} cybersecurity claim(s) are recorded.`);
  push();
  push("### Cybersecurity goals");
  push();
  if (goals.length === 0) {
    push("_No cybersecurity goals are recorded._");
  } else {
    push("| Goal | CAL | Linked threats | Owner |");
    push("|---|---|---|---|");
    for (const goal of goals) {
      push(`| ${markdownReportText(`${goal.statement.trim() || "Untitled goal"} · ${goal.id}`)} | ${goal.cal ? `${goal.cal} (Annex E)` : "—"} | ${markdownReportText(goal.trace.links.map(link => link.label).join(", ") || "No scenarios linked")} | ${esc(goal.owner || "—")} |`);
    }
  }
  push();
  for (const section of sections) {
    push(`### ${section.title}`);
    push();
    if (!section.rows.length) {
      push("_No cybersecurity claims are recorded._");
    } else {
      push("| Claim | Status | Linked goal | Rationale | Decision record |");
      push("|---|---|---|---|---|");
      for (const row of section.rows) {
        const cells = [row.statement, CLAIM_STATUS_LABELS[row.status], row.linkedGoal ?? "—", row.rationale, `${row.claimId} · ${row.decision}`];
        push(`| ${cells.map(markdownReportText).join(" | ")} |`);
      }
    }
    push();
  }
  push("### Risk treatment decisions");
  push();
  const treatmentRows = reportTreatmentRows(p, method).map((row) =>
    `| ${esc(treatmentPathLabel(p, row))} | ${treatmentInitialRiskLabel(row)} | ${row.option ? TREATMENT_LABELS[row.option] : "Undecided"} | ${row.decisionComplete ? "Yes" : "No"} | ${rationale(row.rationale)} | ${row.decidedBy?.trim() ? esc(row.decidedBy.trim()) : "—"} | ${row.decidedAt ? esc(row.decidedAt) : "—"} | ${row.residualRisk ?? row.residualNote} |`,
  );
  if (treatmentRows.length === 0) {
    push(`_${pendingTreatmentNote(sum.threatCount > 0, riskGaps.length > 0) || `No attack paths currently exceed the acceptable risk threshold (risk value ≤ ${model.acceptableMax}).`}_`);
  } else {
    push("| Threat / attack path | Initial risk | Treatment | Decision recorded | Decision rationale | Decided by | Decided at | Residual risk |");
    push("|---|---|---|---|---|---|---|---|");
    L.push(...treatmentRows);
  }
  push();
  push("_Cybersecurity Assurance Levels above follow ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination — verified against the standard text on 2026-09-08; see the CAL determination table in Methodology below._");
  push();
  push("## 6. Functional safety HARA and cybersecurity interface (ISO 26262)");
  push();
  if (haraEvents.length) {
    const damageTrace = safetyDamageTrace(p);
    // An approval is only current while the stored baseline still matches the safety
    // payload (`safetyFingerprint`); a drifted approval prints as draft, the same rule
    // as the report-level status above, rather than blessing stale safety content.
    const safetyBaselineCurrent = !!functionalSafety?.baselineFingerprint && functionalSafety.baselineFingerprint === safetyFingerprint(p);
    const safetyStatus = functionalSafety?.status === "approved" && !safetyBaselineCurrent
      ? "draft (safety baseline changed)"
      : functionalSafety?.status ?? "draft";
    push(`**Standard baseline:** ${functionalSafety?.standardVersion ?? "ISO 26262:2018"}  |  **Revision:** R${functionalSafety?.revision ?? 1}  |  **Status:** ${safetyStatus}`);
    push();
    push("| Hazardous event | S | E | C | ASIL | Decision | Safety goal | TARA damage links |");
    push("|---|---|---|---|---|---|---|---|");
    for (const event of haraEvents) {
      const ratingsComplete = classificationRatingsComplete(event.classification);
      const asil = event.classification.assignedAsil ?? event.classification.calculatedAsil;
      const goal = eventSafetyGoal(p, event);
      // Incomplete ratings (any of S/E/C unset) must not print the QM placeholder as if
      // it were a verdict: an unclassified event is not rated and its goal requirement
      // is not yet decidable. Complete zero ratings are a real QM decision.
      const asilCell = !ratingsComplete ? "Not rated" : asil === "QM" ? "QM" : `ASIL ${asil}`;
      push(`| ${esc(event.title)} | ${haraRating("S", event.classification.severity)} | ${haraRating("E", event.classification.exposure)} | ${haraRating("C", event.classification.controllability)} | **${asilCell}** | ${event.classification.decision.status} | ${markdownReportText(goal.label)} | ${damageTrace.byEvent.get(event.id)?.map(link => markdownReportText(link.label)).join(", ") || "None linked"} |`);
    }
    push();
    push("Cybersecurity damage-scenario links preserve cross-domain traceability but do not determine ASIL. This report is an engineering work product, not certification evidence by itself.");
  } else {
    push("No formal HARA hazardous events are recorded. The functional-safety interface has not yet been assessed in the ISO 26262 workspace.");
  }
  push();
  push("## 7. AI evidence ledger");
  push();
  const aiEvidence = p.aiEvidence ?? [];
  if (aiEvidence.length === 0) {
    push("No structured AI-assisted generation has been recorded for this project.");
  } else {
    push(`${aiEvidence.length} structured generation record(s) retained with provider provenance, context and output fingerprints, declared assurance gaps, and engineer decisions.`);
    push();
    push("| Created | Generation | Source | Model | Confidence | Review state | Declared gaps |");
    push("|---|---|---|---|---|---|---|");
    for (const record of aiEvidence) {
      const status = evidenceReviewStatus(p, record);
      push(`| ${esc(record.createdAt)} | ${esc(GEN_KIND_LABELS[record.generationKind])} | ${record.source === "model" ? "Model" : "Built-in"} | ${esc(record.provider.model)} | ${record.assurance.confidence} | ${status} | ${record.assurance.notChecked.length} |`);
    }
    push();
    push("_Evidence fingerprints detect changes inside this project; they are traceability aids, not cryptographic signatures or independent validation._");
  }
  push();
  push("## 8. Methodology");
  push();
  push(`Risk value = f(impact value, attack feasibility value) using the 5×5 matrix below (${isDefaultRiskModel(model) ? "oxTARA built-in matrix" : "custom risk model"}).`);
  push();
  push(`Readiness policy: ${readinessPolicySummary(policy)}.`);
  push();
  push("| AF \\ Impact | 1 | 2 | 3 | 4 | 5 |");
  push("|---|---|---|---|---|---|");
  model.matrix.forEach((row, i) => {
    push(`| ${i + 1} | ${row.join(" | ")} |`);
  });
  push();
  push(`**Attack feasibility metrics (1 = very low feasibility — the attack is hard to execute … 5 = very high feasibility — the attack is easy to execute):** elapsed time, specialist expertise, knowledge of the item, window of opportunity, equipment. Impact categories (0–4): safety, financial, operational, privacy. Risk value: 1 none, 2 low, 3 medium, 4 high, 5 critical. Values ≤ ${model.acceptableMax} are considered acceptable.`);
  push();
  if (method === "attackPotential") {
    const adaptation = describeAttackPotentialAdaptation();
    push("### Attack-potential method (Annex G adaptation)");
    push();
    push(`_${adaptation.note}_`);
    push();
    push("| Factor | Level 1 | Level 2 | Level 3 | Level 4 | Level 5 |");
    push("|---|---|---|---|---|---|");
    for (const factor of adaptation.factors) push(`| ${factor.label} (points) | ${factor.points.join(" | ")} |`);
    push();
    push("| Total points | Feasibility rating | Annex G band |");
    push("|---|---|---|");
    for (const band of adaptation.bands) push(`| ${band.range} | ${band.rating} | ${band.annexG} |`);
    push();
  }
  push("### CAL (Cybersecurity Assurance Level) determination table");
  push();
  push("_ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination — verified against the standard text on 2026-09-08. Rendered directly from the single exported `CAL_TABLE` constant so a correction is a one-place edit._");
  push();
  push(`| Impact band \\ Attack vector | ${ATTACK_VECTOR_LABELS.network} | ${ATTACK_VECTOR_LABELS.adjacent} | ${ATTACK_VECTOR_LABELS.local} | ${ATTACK_VECTOR_LABELS.physical} |`);
  push("|---|---|---|---|---|");
  for (const [band, row] of Object.entries(CAL_TABLE)) {
    push(`| ${band[0].toUpperCase()}${band.slice(1)} | ${row.network} | ${row.adjacent} | ${row.local} | ${row.physical} |`);
  }
  push();
  push("## 9. Standards coverage");
  push();
  push(`_${COVERAGE_QUALIFIER}_`);
  push();
  L.push(...coverageMarkdown(standardsCoverage(p, method)).split("\n"));
  push();
  push("### UN R155 Annex 5 mapping");
  push();
  push(`_${ANNEX_MAPPING_QUALIFIER}_`);
  push();
  L.push(...annexMappingMarkdown(annexMapping(p)).split("\n"));
  push();
  if (appendix) {
    L.push(...appendix.split("\n"));
    push();
  }
  push("---");
  push(`_Generated by oxTARA${reportStudio ? ` using ${reportStudio.templateId} v${reportStudio.templateVersion}, revision ${reportStudio.revision}` : ""}._`);
  return L.join("\n");
}

export function countByStride(p: Project): Record<StrideCat, number> {
  const out: Record<StrideCat, number> = {
    spoofing: 0, tampering: 0, repudiation: 0,
    informationDisclosure: 0, denialOfService: 0, elevationOfPrivilege: 0,
  };
  for (const item of p.items) for (const asset of item.assets) for (const t of asset.threatScenarios) out[t.stride]++;
  return out;
}
