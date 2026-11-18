// oxTARA — the standards coverage matrix: one row per engineering work product, naming the
// workspace where its evidence lives and the state of that evidence right now. Derived, not
// authored: every state comes from the same primitives the readiness panels use
// (`treatmentSummary`, `assuranceReadiness`, `safetyReadiness`, the continuous-assurance
// summary and plain model counts), so the matrix can never disagree with the gates beside it.
//
// Two honesty rules shape every row. First, states are not claims — `present` / `attention` /
// `missing` / `out-of-scope`, never "compliant". Second, standard references stay at document
// level except "clauses 9.4–9.5" for cybersecurity goals and claims, the one sub-clause
// mapping the app already prints everywhere (Report Studio, the Markdown report, the JSON
// package); this module invents no new clause numbers, and UN R155 is deliberately listed as
// out of scope because a CSMS is an organizational assessment, not a workbench artefact.
//
// Import note: this module imports the primitive modules (treatment, assurance, safety,
// continuous-assurance, risk-model) and is in turn imported by engine.ts and reporting.ts —
// the same function-level module-cycle shape the existing engine↔treatment pair uses; every
// cross-call happens at render time, long after module initialization.
import { assuranceReadiness, assuranceSummary } from "./assurance";
import { continuousAssuranceSummary } from "./continuous-assurance";
import { riskModelOf } from "./risk-model";
import { safetyReadiness, safetySummary } from "./safety";
import { incompleteAssessmentRefs, validFeasibility, validImpact } from "./engine";
import { INITIAL_RISKS_WITHIN_THRESHOLD, pendingTreatmentNote, treatmentSummary } from "./treatment";
import { feasibilityMethodOf } from "./feasibility-method";
import type { FeasibilityMethod, Project } from "./types";

export type CoverageState = "present" | "attention" | "missing" | "out-of-scope";

export interface CoverageRow {
  id: string;
  /** The engineering activity whose evidence this row locates. */
  activity: string;
  /** Standards this activity belongs to, at document level (see the module comment). */
  standards: string[];
  /** The oxTARA workspace where the evidence lives. */
  workspace: string;
  state: CoverageState;
  detail: string;
}

/** Printed verbatim under the matrix everywhere it appears. */
export const COVERAGE_QUALIFIER =
  "This matrix is oxTARA's own informative mapping of engineering work products to the standards' activities. It records where evidence lives and its current completeness — it is not a compliance determination, and UN R155 type approval is an organizational CSMS assessment, not a workbench artefact.";

export const COVERAGE_STATE_LABELS: Record<CoverageState, string> = {
  present: "Present",
  attention: "Needs attention",
  missing: "Missing",
  "out-of-scope": "Out of scope",
};

/** Builds the coverage matrix. Every state is derived; nothing is stored or user-set. */
export function standardsCoverage(project: Project, method: FeasibilityMethod): CoverageRow[] {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const items = project.items;
  const assets = items.flatMap((item) => item.assets);
  const threats = assets.flatMap((asset) => asset.threatScenarios);
  const paths = threats.flatMap((threat) => threat.attackPaths);
  const damageScenarios = assets.flatMap((asset) => asset.damageScenarios);
  const ratedDamage = damageScenarios.filter((damage) => validImpact(damage.impact)).length;
  const gaps = incompleteAssessmentRefs(project);
  const ratedPaths = paths.filter(path => validFeasibility(path.feasibility)).length;
  const calculatedPaths = paths.length - gaps.filter(ref => ref.kind === "attackPath").length;
  const pathless = threats.filter(threat => threat.attackPaths.length === 0).length;
  const pendingTreatment = pendingTreatmentNote(threats.length > 0, gaps.length > 0);
  const treatment = treatmentSummary(project, method);
  const assurance = assuranceReadiness(project, method);
  const assuranceCounts = assuranceSummary(project);
  const safety = safetyReadiness(project);
  const safetyCounts = safetySummary(project);
  const architecture = project.architecture;
  const assuranceState = project.continuousAssurance;
  const assuranceSummaryCounts = assuranceState ? continuousAssuranceSummary(assuranceState) : null;
  const governance = project.governance;
  const model = riskModelOf(project);
  // A decision with a blank rationale is recorded but incomplete — attention, not missing —
  // which `treatmentSummary` (required/decided with complete rationale) cannot express alone.
  const anyDecision = paths.some((path) => path.treatment);

  const state = (pass: boolean, warn: boolean): CoverageState => (pass ? "present" : warn ? "attention" : "missing");

  return [
    {
      id: "item-definition",
      activity: "Item definition and project scope",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "TARA Builder — Boundary",
      state: state(items.length > 0 && project.description.trim() !== "", items.length > 0),
      detail: items.length
        ? `${items.length} item definition${items.length === 1 ? "" : "s"} in scope${project.description.trim() ? "" : "; the project description is empty"}.`
        : "No item definition recorded.",
    },
    {
      id: "assets",
      activity: "Asset identification and security properties",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "TARA Builder — assets",
      state: state(assets.length > 0, false),
      detail: assets.length ? `${assets.length} asset${assets.length === 1 ? "" : "s"} identified with security properties.` : "No assets identified.",
    },
    {
      id: "damage",
      activity: "Damage scenarios and impact rating (S/F/O/P)",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "TARA Builder — damage scenarios",
      state: state(ratedDamage > 0 && ratedDamage === damageScenarios.length, damageScenarios.length > 0),
      detail: damageScenarios.length
        ? `${ratedDamage} of ${damageScenarios.length} damage scenario${damageScenarios.length === 1 ? "" : "s"} rated across safety, financial, operational and privacy.`
        : "No damage scenario recorded — impact evidence is missing for every threat.",
    },
    {
      id: "threats",
      activity: "Threat scenario identification (STRIDE)",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "TARA Builder — threat scenarios",
      state: state(threats.length > 0, false),
      detail: threats.length ? `${threats.length} threat scenario${threats.length === 1 ? "" : "s"} classified by STRIDE category.` : "No threat scenario identified.",
    },
    {
      id: "attack-paths",
      activity: "Attack path analysis and feasibility rating",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "TARA Builder / Risk register",
      state: state(paths.length > 0 && ratedPaths === paths.length && !pathless, paths.length > 0),
      detail: paths.length && ratedPaths === paths.length && !pathless
        ? `${paths.length} attack path${paths.length === 1 ? "" : "s"} rated on the five feasibility metrics.`
        : `${ratedPaths} of ${paths.length} paths have all five feasibility ratings.${pathless ? ` ${pathless} threat scenario${pathless === 1 ? " has" : "s have"} no path.` : ""}`,
    },
    {
      id: "risk-values",
      activity: "Risk value determination (impact × feasibility)",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "Risk engine / Reports — Risk matrix",
      state: state(calculatedPaths > 0 && !gaps.length, calculatedPaths > 0),
      detail: !pendingTreatment
        ? `Risk values derive from the project's risk matrix (risk value > ${model.acceptableMax} requires a treatment decision).`
        : `${calculatedPaths} of ${paths.length} paths have enough evidence to calculate initial risk using the project matrix. Values above ${model.acceptableMax} require a treatment decision.`,
    },
    {
      id: "treatment",
      activity: "Risk treatment decisions (avoid / reduce / share / retain)",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "Treatment workbench / Risk register",
      state: treatment.required > treatment.decided ? (anyDecision ? "attention" : "missing") : pendingTreatment ? (threats.length ? "attention" : "missing") : "present",
      detail: !treatment.required
        ? pendingTreatment || INITIAL_RISKS_WITHIN_THRESHOLD
        : `${treatment.decided} of ${treatment.required} attack path${treatment.required === 1 ? "" : "s"} above the threshold carr${treatment.required === 1 ? "ies" : "y"} a recorded decision with a rationale.${pendingTreatment ? ` ${pendingTreatment}` : ""}`,
    },
    {
      id: "assurance-case",
      activity: "Cybersecurity goals and claims (clauses 9.4–9.5)",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "Assurance workbench",
      state: assuranceCounts.goalCount || assuranceCounts.claimCount ? (assurance.blockers ? "attention" : "present") : "missing",
      detail: assuranceCounts.goalCount || assuranceCounts.claimCount
        ? `${assuranceCounts.goalCount} goal${assuranceCounts.goalCount === 1 ? "" : "s"} and ${assuranceCounts.claimCount} claim${assuranceCounts.claimCount === 1 ? "" : "s"} recorded${assurance.blockers ? `; ${assurance.blockers} gate${assurance.blockers === 1 ? " is" : "s are"} open` : "; every assurance gate passes"}.`
        : "No cybersecurity goal or claim recorded.",
    },
    {
      id: "functional-safety",
      activity: "Functional-safety interface (HARA / ASIL)",
      standards: ["ISO 26262:2018"],
      workspace: "Functional safety workbench",
      state: safetyCounts.eventCount ? (safety.blockers ? "attention" : "present") : "missing",
      detail: safetyCounts.eventCount
        ? `${safetyCounts.eventCount} hazardous event${safetyCounts.eventCount === 1 ? "" : "s"} recorded, ${safetyCounts.acceptedCount} accepted${safety.blockers ? `; ${safety.blockers} blocking gate${safety.blockers === 1 ? "" : "s"}` : ""}.`
        : "No HARA hazardous event recorded; the safety interface is not assessed.",
    },
    {
      id: "architecture",
      activity: "Architecture and data-flow basis for derived threats",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "Architecture workbench (DFD)",
      state: architecture?.elements.length && architecture.flows.length ? "present" : "missing",
      detail: architecture?.elements.length && architecture.flows.length
        ? `${architecture.elements.length} elements and ${architecture.flows.length} interactions modelled with trust zones and a versioned rule pack.`
        : "No architecture model attached; diagram-derived threats are not available.",
    },
    {
      id: "monitoring",
      activity: "Vulnerability and BOM monitoring (VEX, evidence)",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "Continuous assurance / operations",
      state: !assuranceSummaryCounts ? "missing" : assuranceSummaryCounts.components > 0 ? (assuranceSummaryCounts.openVulnerabilities > 0 ? "attention" : "present") : "attention",
      detail: !assuranceSummaryCounts
        ? "No continuous-assurance state recorded for this project."
        : `${assuranceSummaryCounts.components} BOM component${assuranceSummaryCounts.components === 1 ? "" : "s"}, ${assuranceSummaryCounts.vulnerabilities} vulnerabilit${assuranceSummaryCounts.vulnerabilities === 1 ? "y" : "ies"} (${assuranceSummaryCounts.openVulnerabilities} open), ${assuranceSummaryCounts.evidence} sealed evidence record${assuranceSummaryCounts.evidence === 1 ? "" : "s"}.`,
    },
    {
      id: "governance",
      activity: "Evidence governance: baselines, reviews, audit trail",
      standards: ["ISO/SAE 21434:2021"],
      workspace: "Governance workbench",
      state: governance?.baselines?.length ? "present" : governance ? "attention" : "missing",
      detail: governance?.baselines?.length
        ? `${governance.baselines.length} sealed baseline${governance.baselines.length === 1 ? "" : "s"} and a hash-chained audit trail with ${governance.auditLog?.length ?? 0} entr${(governance.auditLog?.length ?? 0) === 1 ? "y" : "ies"}.`
        : "No governance baseline sealed for this project.",
    },
    {
      id: "gb-44495",
      activity: "GB 44495-2024 vehicle cybersecurity technical requirements (China)",
      standards: ["GB 44495-2024"],
      workspace: "TARA Builder / Reports",
      state: state(assets.length > 0 && threats.length > 0 && damageScenarios.length > 0, threats.length > 0),
      detail: `Mandatory for new type approvals in China since 2026-01-01; its risk-assessment approach aligns with ISO/SAE 21434. ${assets.length} asset${assets.length === 1 ? "" : "s"} and ${threats.length} threat scenario${threats.length === 1 ? "" : "s"} recorded. Informative document-level mapping; clause-level mapping requires the licensed standard text.`,
    },
    {
      id: "gb-44496",
      activity: "GB 44496-2024 vehicle software update requirements (China)",
      standards: ["GB 44496-2024"],
      workspace: "—",
      state: "out-of-scope",
      detail: "Software-update management (SUMS) artefacts live outside oxTARA; the TARA's update-procedure threat coverage (see the Annex 5 mapping) feeds that system. Informative note, not an assessment.",
    },
    {
      id: "un-r155",
      activity: "UN R155 cybersecurity management system (CSMS)",
      standards: ["UN R155"],
      workspace: "—",
      state: "out-of-scope",
      detail: "A CSMS is assessed at the organization level; oxTARA records the project's engineering evidence, not an organizational management system.",
    },
  ];
}

export function coverageSummary(rows: CoverageRow[]): Record<CoverageState, number> {
  const counts: Record<CoverageState, number> = { present: 0, attention: 0, missing: 0, "out-of-scope": 0 };
  for (const row of rows) counts[row.state]++;
  return counts;
}

/** The Markdown-report rendering of the matrix (section 9 of `generateReport`). */
export function coverageMarkdown(rows: CoverageRow[]): string {
  const lines = [
    "| Activity | Standards | Workspace | State | Detail |",
    "|---|---|---|---|---|",
    ...rows.map((row) => `| ${row.activity} | ${row.standards.join(", ")} | ${row.workspace} | **${COVERAGE_STATE_LABELS[row.state]}** | ${row.detail.replace(/\|/g, "\\|")} |`),
  ];
  // Joins with \n to match generateReport's own line ending (L.join("\n")).
  return lines.join("\n");
}
