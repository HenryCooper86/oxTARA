// oxTARA — the DOCX renderer of the TARA report: the fourth renderer of the same analysis
// (Markdown `generateReport`, Report Studio's React document, the JSON export package, and
// this one). It walks the identical sections in the identical order and computes nothing the
// other renderers do not: every population comes from the shared projections
// (`summarizeProject`, `threatRisk`, `attackPathRisk`, `treatmentDecisionRows`'s own loop,
// `controlsOf`, `CAL_TABLE`), so a number can only diverge if the shared source changed.
//
// Where the Markdown report marks emphasis with syntax (`**bold**`, `_italic_`, `>` quotes),
// this renderer expresses the same intent structurally: bold runs, a Note style, a shaded
// callout block. Cover meta becomes a label/value table instead of pipe-joined lines.
import { buildDocx, type DocxBlock, type DocxRun } from "./docx";
import { buildArchitectureDiagram, renderArchitectureSvg } from "./architecture-diagram";
import { renderDiagramPng } from "./diagram-png";
import { controlsOf, CONTROL_STATUS_LABELS, isImplemented } from "./controls";
import { controlEvidenceSummary, reportEvidenceLabel } from "./control-evidence";
import { evidenceReviewStatus, GEN_KIND_LABELS } from "./evidence";
import {
  ASSESSMENT_MODEL_VERSION,
  reportPathImpact,
  ATTACK_VECTOR_LABELS,
  attackFeasibility,
  attackPathRisk,
  CLAIM_STATUS_LABELS,
  controllingRiskFactors,
  incompleteAssessmentRefs, additionalImpactRefs,
  damageAsil,
  hasRationale,
  impactValue,
  isRiskAcceptable,
  RISK_NAMES,
  SEC_PROP_LABELS,
  STRIDE_LABELS,
  summarizeProject,
  THREAT_STATUS_LABELS,
  threatRisk,
  TMT_PRIORITY_LABELS,
} from "./engine";
import { recordRef } from "./record-refs";
import { ANNEX_MAPPING_QUALIFIER, ANNEX_MAPPING_STATE_LABELS, annexMapping } from "./annex-mapping";
import { COVERAGE_QUALIFIER, COVERAGE_STATE_LABELS, standardsCoverage } from "./standards-coverage";
import { CLAIM_TRACE_HEADING, CLAIM_TRACE_NOTE, claimTraceRows, NARRATIVE_FRESHNESS_DETAIL, REPORT_EDITIONS, reportAssuranceCase, reportNarrativeView, reportPublicationState, reportTreatmentSummary, priorityRisks, reportTreatmentRows, treatmentInitialRiskLabel, treatmentPathLabel } from "./reporting";
import { describeAttackPotentialAdaptation, FEASIBILITY_METHOD_LABELS, feasibilityMethodOf } from "./feasibility-method";
import { classificationRatingsComplete, eventSafetyGoal, safetyDamageTrace, safetyFingerprint } from "./safety";
import { isDefaultRiskModel, riskModelOf } from "./risk-model";
import { readinessPolicyOf, readinessPolicySummary, treatingControls } from "./readiness-policy";
import { CAL_QUALIFIER, CAL_TABLE, pendingTreatmentNote, TREATMENT_LABELS } from "./treatment";
import type { FeasibilityMethod, Project, RiskValue, ThreatScenario } from "./types";

/** Newlines become spaces, matching the Markdown report's `esc()` flattening of cell text. */
const flat = (text: string | undefined): string => (text ?? "").replace(/\s*\n+\s*/g, " ").trim();

const runs = (text: string, extra: Partial<DocxRun> = {}): DocxRun[] => [{ text, ...extra }];
const labelRuns = (label: string, value: string): DocxRun[] => [{ text: `${label}: `, italic: true }, { text: value || "—" }];

/**
 * Builds the Word (.docx) edition of the TARA report. Sections, tables and every computed
 * number mirror `generateReport` (engine.ts); the document title and creation timestamp are
 * the only content the Markdown file does not also carry.
 */
export function generateReportDocx(project: Project, method: FeasibilityMethod): Uint8Array {
  // Same rule as the Markdown renderer: the project's stored feasibility method, when
  // set, outranks the device default the caller passed (`feasibilityMethodOf`), so the
  // Word handoff carries the analysis's own numbers across devices.
  method = feasibilityMethodOf(project, method);
  const model = riskModelOf(project);
  const policy = readinessPolicyOf(project);
  const sum = summarizeProject(project, method);
  const reportStudio = project.reportStudio;
  const functionalSafety = project.functionalSafety;
  const haraEvents = functionalSafety?.hazardousEvents ?? [];
  const acceptedHaraEvents = haraEvents.filter((event) => event.classification.decision.status === "accepted").length;
  const totalRisk = sum.threatCount || 1;
  const refOf = (id: string) => recordRef(project, id) ?? "—";
  const rationale = (text?: string) => (hasRationale(text) ? flat(text) : "—");
  // HARA inputs render as their level label (S2, E4, C1…) — or an em dash while the
  // rating is still unset (`null`), never "Snull". A zero rating is a real selection.
  const haraRating = (prefix: string, value: number | null) => (value === null ? "—" : `${prefix}${value}`);
  const blocks: DocxBlock[] = [];

  blocks.push({ kind: "title", text: `TARA Report — ${project.name}` });
  if (project.trainingExample) blocks.push({ kind: "paragraph", runs: runs(`TRAINING EXAMPLE v${project.trainingExample.version} — synthetic ratings, decisions and evidence. Not a vehicle assessment.`) });
  const coverMeta: (string | number | null)[][] = [
    ["Standard", project.standard],
    ["Version", project.version],
    ["Vehicle type", project.vehicleType || "n/a"],
    ["Generated", new Date().toISOString()],
    // Always the effective status, never only the persisted one: a project that never
    // opened Report Studio is still a draft, and an approval whose baseline drifted
    // demotes here while the recorded decision stays intact (`reportPublicationState`).
    ["Status", reportPublicationState(project, method).status],
    ["Attack feasibility method", FEASIBILITY_METHOD_LABELS[method]],
  ];
  if (reportStudio) {
    coverMeta.splice(3, 0,
      ["Report edition", REPORT_EDITIONS[reportStudio.audience].label],
      ["Revision", `R${reportStudio.revision}`],
      ...(reportStudio.baselineFingerprint ? [["Baseline", reportStudio.baselineFingerprint] as (string | number | null)[]] : []),
    );
  }
  blocks.push({ kind: "table", headers: ["Field", "Value"], rows: coverMeta });

  blocks.push({ kind: "heading", level: 1, text: "1. Executive summary" });
  // Same currency rule as the Markdown renderer (`reportNarrativeView`): only an
  // accepted narrative current for this edition speaks for the export; every other
  // state renders the deterministic briefing Report Studio also shows.
  const narrativeView = reportStudio ? reportNarrativeView(project, method, reportStudio.audience) : null;
  if (narrativeView) {
    narrativeView.content.trim().split(/\n{2,}/).forEach((paragraph) => blocks.push({ kind: "paragraph", runs: runs(flat(paragraph)) }));
    if (narrativeView.status === "accepted") {
      blocks.push({
        kind: "note",
        text: `Narrative source: ${reportStudio!.narrative!.provider.providerName} · ${reportStudio!.narrative!.provider.model}; accepted by an engineer on ${reportStudio!.narrative!.decision.decidedAt ?? "an unrecorded date"}.`,
      });
    } else if (reportStudio!.narrative && narrativeView.reason) {
      blocks.push({ kind: "note", text: `Saved narrative not used: ${NARRATIVE_FRESHNESS_DETAIL[narrativeView.reason]}` });
    }
  } else {
    blocks.push({ kind: "paragraph", runs: runs(`${project.items.length} item(s), ${sum.assetCount} asset(s), ${sum.threatCount} threat scenario(s), ${sum.attackPathCount} attack path(s) analysed.`) });
    blocks.push({ kind: "paragraph", runs: runs(`${sum.safetyGoalCount} safety goal(s) defined; ${haraEvents.length} HARA hazardous event(s) recorded and ${acceptedHaraEvents} ASIL classification(s) accepted.`) });
  }
  blocks.push({ kind: "note", text: `Assessment model: v${ASSESSMENT_MODEL_VERSION} · Missing or invalid evidence is unassessed.` });
  blocks.push({
    kind: "table",
    headers: ["Risk value", "Count", "Share"],
    rows: [5, 4, 3, 2, 1].map((r) => {
      const count = sum.riskCounts[r as RiskValue] ?? 0;
      return [`${RISK_NAMES[r as RiskValue]} (${r})`, count, `${((count / totalRisk) * 100).toFixed(1)}%`];
    }).concat([[`Needs assessment`, sum.unassessedThreatCount, `${((sum.unassessedThreatCount / totalRisk) * 100).toFixed(1)}%`]]),
  });
  const partialRisks = sum.unassessedThreatCount ? priorityRisks(project, method).filter(row => row.knownPath) : [];
  blocks.push({ kind: "callout", text: reportTreatmentSummary(sum, model, partialRisks) });

  blocks.push({ kind: "heading", level: 1, text: "2. Risk overview" });
  blocks.push({
    kind: "table",
    headers: ["Item", "Asset", "Threat scenario", "Impact", "Attack feasibility", "Risk value"],
    rows: project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.map((threat) => {
      // Impact and feasibility come from the path that PRODUCES the max risk — the same
      // controlling path the Markdown overview prints (`controllingRiskFactors`), never
      // the asset-level maximum or the first path, which can belong to different
      // scenarios than the shown risk value.
      const factors = controllingRiskFactors(asset, threat, method, model);
      return [item.name, asset.name, threat.title, factors ? String(factors.impact) : "—", factors ? String(factors.feasibility) : "—", factors?.risk ?? "Needs assessment"];
    }))),
  });

  const riskGaps = incompleteAssessmentRefs(project);
  const gaps = [...riskGaps, ...additionalImpactRefs(project)];
  if (gaps.length) {
    blocks.push({ kind: "heading", level: 2, text: "Outstanding assessments" });
    blocks.push({ kind: "bullets", items: gaps.map(gap => runs(gap.label)) });
  }
  blocks.push({ kind: "heading", level: 1, text: "3. Item analysis" });
  const diagram = buildArchitectureDiagram(project.architecture);
  if (diagram.nodes.length > 0) {
    const svg = renderArchitectureSvg(diagram);
    const { png } = renderDiagramPng(diagram);
    const zoneCount = diagram.zones.length;
    const edgeCount = diagram.edges.length;
    blocks.push({ kind: "heading", level: 2, text: "System architecture diagram" });
    blocks.push({
      kind: "image",
      png,
      svg,
      widthPx: diagram.width,
      heightPx: diagram.height,
      alt: `Vehicle system architecture diagram for ${project.name}`,
      caption: `Architecture DFD — ${diagram.nodes.length} element(s), ${edgeCount} data flow(s), ${zoneCount} trust zone(s).`,
    });
  }
  project.items.forEach((item, i) => {
    blocks.push({ kind: "heading", level: 2, text: `3.${i + 1} Item: ${item.name}` });
    blocks.push({ kind: "paragraph", runs: labelRuns("Description", flat(item.description)) });
    if (item.components.length) blocks.push({ kind: "paragraph", runs: labelRuns("Components", item.components.join(", ")) });
    const goals = item.safetyGoals ?? [];
    if (goals.length) blocks.push({ kind: "paragraph", runs: labelRuns("Safety goals", goals.map((g) => `${g.title} (ASIL ${g.asil})`).join(", ")) });
    item.assets.forEach((asset, j) => {
      blocks.push({ kind: "heading", level: 3, text: `3.${i + 1}.${j + 1} Asset: ${asset.name}` });
      blocks.push({ kind: "paragraph", runs: labelRuns("Description", flat(asset.description)) });
      if (asset.securityProperties.length) {
        blocks.push({ kind: "paragraph", runs: labelRuns("Security properties", asset.securityProperties.map((s) => SEC_PROP_LABELS[s]).join(", ")) });
      }
      blocks.push({ kind: "heading", level: 4, text: "Damage scenarios" });
      blocks.push({
        kind: "table",
        headers: ["Ref", "Scenario", "S", "F", "O", "P", "Impact value", "ASIL", "Rationale"],
        rows: asset.damageScenarios.map((d) => [
          refOf(d.id), flat(d.title), d.impact.safety ?? "Unrated", d.impact.financial ?? "Unrated", d.impact.operational ?? "Unrated", d.impact.privacy ?? "Unrated",
          impactValue(d.impact) ?? "Needs assessment", damageAsil(d) ?? "—", rationale(d.impactRationale),
        ]),
      });
      blocks.push({ kind: "heading", level: 4, text: "Threat scenarios and attack paths" });
      asset.threatScenarios.forEach((threat) => threatBlocks(blocks, project, asset, threat, method, model, refOf));
    });
  });

  blocks.push({ kind: "heading", level: 1, text: "4. Risk treatment" });
  const open: DocxRun[][] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        const r = threatRisk(asset, threat, method, model);
        if (r !== null && !isRiskAcceptable(r, model)) {
          const linked = controlsOf(project, threat);
          const verifiedTally = policy.treatment === "verified" ? `, ${treatingControls(project, threat, policy).length} verified with evidence` : "";
          open.push([
            { text: RISK_NAMES[r], bold: true },
            { text: ` ${item.name} / ${asset.name} / ${threat.title} — ${linked.length ? `controls defined (${linked.length}, ${linked.filter(({ control }) => isImplemented(control)).length} implemented${verifiedTally})` : "⚠ no controls"}` },
          ]);
        }
      }
    }
  }
  for (const { threatTitle, knownPath } of partialRisks) {
    if (knownPath && !isRiskAcceptable(knownPath.risk, model)) {
      open.push([{ text: RISK_NAMES[knownPath.risk], bold: true }, { text: ` ${knownPath.label} — ${threatTitle} (scenario assessment incomplete)` }]);
    }
  }
  if (open.length) blocks.push({ kind: "bullets", items: open });
  else blocks.push({
    kind: "paragraph",
    runs: runs(sum.threatCount === 0 ? "No threat scenarios have been assessed." : sum.unassessedThreatCount ? "Complete the unassessed scenarios before concluding on risk acceptance." : `All assessed initial risks are within acceptable range (risk value ≤ ${model.acceptableMax}).`),
  });

  blocks.push({ kind: "heading", level: 1, text: "5. Cybersecurity assurance case (ISO/SAE 21434 clauses 9.4–9.5)" });
  const { goals, claimCount, sections } = reportAssuranceCase(project, reportStudio?.audience ?? "engineering");
  blocks.push({ kind: "paragraph", runs: runs(`${goals.length} cybersecurity goal(s) and ${claimCount} cybersecurity claim(s) are recorded.`) });
  blocks.push({ kind: "heading", level: 2, text: "Cybersecurity goals" });
  blocks.push({
    kind: "table",
    headers: ["Goal", "CAL", "Linked threats", "Owner"],
    rows: goals.map((goal) => [`${flat(goal.statement) || "Untitled goal"} · ${goal.id}`, goal.cal ? `${goal.cal} (Annex E)` : "—", flat(goal.trace.links.map(link => link.label).join(", ")) || "No scenarios linked", goal.owner || "—"]),
  });
  for (const section of sections) {
    blocks.push({ kind: "heading", level: 2, text: section.title });
    if (!section.rows.length) blocks.push({ kind: "paragraph", runs: runs("No cybersecurity claims are recorded.") });
    else blocks.push({
      kind: "table",
      headers: ["Claim", "Status", "Linked goal", "Rationale", "Decision record"],
      rows: section.rows.map(row => [
        flat(row.statement), CLAIM_STATUS_LABELS[row.status], flat(row.linkedGoal) || "—",
        flat(row.rationale), flat(`${row.claimId} · ${row.decision}`),
      ]),
    });
  }
  blocks.push({ kind: "heading", level: 2, text: "Risk treatment decisions" });
  const treatmentRows: (string | number | null)[][] = reportTreatmentRows(project, method).map((row) => [
    flat(treatmentPathLabel(project, row)),
    treatmentInitialRiskLabel(row),
    row.option ? TREATMENT_LABELS[row.option] : "Undecided",
    row.decisionComplete ? "Yes" : "No",
    rationale(row.rationale),
    flat(row.decidedBy) || "—",
    flat(row.decidedAt) || "—",
    row.residualRisk ?? row.residualNote,
  ]);
  if (treatmentRows.length === 0) {
    blocks.push({ kind: "paragraph", runs: runs(pendingTreatmentNote(sum.threatCount > 0, riskGaps.length > 0) || `No attack paths currently exceed the acceptable risk threshold (risk value ≤ ${model.acceptableMax}).`) });
  } else {
    blocks.push({ kind: "table", headers: ["Threat / attack path", "Initial risk", "Treatment", "Decision recorded", "Decision rationale", "Decided by", "Decided at", "Residual risk"], rows: treatmentRows });
  }
  blocks.push({ kind: "note", text: "Cybersecurity Assurance Levels above follow ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination — verified against the standard text on 2026-09-08; see the CAL determination table in Methodology below." });

  blocks.push({ kind: "heading", level: 1, text: "6. Functional safety HARA and cybersecurity interface (ISO 26262)" });
  if (haraEvents.length) {
    const damageTrace = safetyDamageTrace(project);
    blocks.push({
      kind: "paragraph",
      runs: [
        { text: "Standard baseline: ", bold: true }, { text: `${functionalSafety?.standardVersion ?? "ISO 26262:2018"}  |  ` },
        { text: "Revision: ", bold: true }, { text: `R${functionalSafety?.revision ?? 1}  |  ` },
        // An approval is only current while the stored baseline still matches the safety
        // payload (`safetyFingerprint`); a drifted approval prints as draft, the same
        // rule as the report-level status, rather than blessing stale safety content.
        { text: "Status: ", bold: true },
        {
          text: functionalSafety?.status === "approved"
            && !(!!functionalSafety?.baselineFingerprint && functionalSafety.baselineFingerprint === safetyFingerprint(project))
            ? "draft (safety baseline changed)"
            : functionalSafety?.status ?? "draft",
        },
      ],
    });
    blocks.push({
      kind: "table",
      headers: ["Hazardous event", "S", "E", "C", "ASIL", "Decision", "Safety goal", "TARA damage links"],
      rows: haraEvents.map((event) => {
        const ratingsComplete = classificationRatingsComplete(event.classification);
        const asil = event.classification.assignedAsil ?? event.classification.calculatedAsil;
        const goal = eventSafetyGoal(project, event);
        // Incomplete ratings (any of S/E/C unset) must not print the QM placeholder as
        // if it were a verdict: an unclassified event is not rated and its goal
        // requirement is not yet decidable. Complete zero ratings are a real QM decision.
        return [
          flat(event.title), haraRating("S", event.classification.severity), haraRating("E", event.classification.exposure), haraRating("C", event.classification.controllability),
          !ratingsComplete ? "Not rated" : asil === "QM" ? "QM" : `ASIL ${asil}`, event.classification.decision.status,
          flat(goal.label), damageTrace.byEvent.get(event.id)?.map(link => flat(link.label)).join(", ") || "None linked",
        ];
      }),
    });
    blocks.push({ kind: "paragraph", runs: runs("Cybersecurity damage-scenario links preserve cross-domain traceability but do not determine ASIL. This report is an engineering work product, not certification evidence by itself.") });
  } else {
    blocks.push({ kind: "paragraph", runs: runs("No formal HARA hazardous events are recorded. The functional-safety interface has not yet been assessed in the ISO 26262 workspace.") });
  }

  blocks.push({ kind: "heading", level: 1, text: "7. AI evidence ledger" });
  const aiEvidence = project.aiEvidence ?? [];
  if (aiEvidence.length === 0) {
    blocks.push({ kind: "paragraph", runs: runs("No structured AI-assisted generation has been recorded for this project.") });
  } else {
    blocks.push({ kind: "paragraph", runs: runs(`${aiEvidence.length} structured generation record(s) retained with provider provenance, context and output fingerprints, declared assurance gaps, and engineer decisions.`) });
    blocks.push({
      kind: "table",
      headers: ["Created", "Generation", "Source", "Model", "Confidence", "Review state", "Declared gaps"],
      rows: aiEvidence.map((record) => [
        record.createdAt, GEN_KIND_LABELS[record.generationKind], record.source === "model" ? "Model" : "Built-in",
        record.provider.model, record.assurance.confidence, evidenceReviewStatus(project, record), record.assurance.notChecked.length,
      ]),
    });
    blocks.push({ kind: "note", text: "Evidence fingerprints detect changes inside this project; they are traceability aids, not cryptographic signatures or independent validation." });
  }

  blocks.push({ kind: "heading", level: 1, text: "8. Methodology" });
  blocks.push({ kind: "paragraph", runs: runs(`Risk value = f(impact value, attack feasibility value) using the 5×5 matrix below (${isDefaultRiskModel(model) ? "oxTARA built-in matrix" : "custom risk model"}).`) });
  blocks.push({ kind: "paragraph", runs: runs(`Readiness policy: ${readinessPolicySummary(policy)}.`) });
  blocks.push({
    kind: "table",
    headers: ["AF \\ Impact", "1", "2", "3", "4", "5"],
    rows: model.matrix.map((row, i) => [String(i + 1), ...row] as (string | number)[]),
  });
  blocks.push({
    kind: "paragraph",
    runs: runs(`Attack feasibility metrics (1 = very low feasibility — the attack is hard to execute … 5 = very high feasibility — the attack is easy to execute): elapsed time, specialist expertise, knowledge of the item, window of opportunity, equipment. Impact categories (0–4): safety, financial, operational, privacy. Risk value: 1 none, 2 low, 3 medium, 4 high, 5 critical. Values ≤ ${model.acceptableMax} are considered acceptable.`),
  });
  if (method === "attackPotential") {
    const adaptation = describeAttackPotentialAdaptation();
    blocks.push({ kind: "heading", level: 2, text: "Attack-potential method (Annex G adaptation)" });
    blocks.push({ kind: "note", text: adaptation.note });
    blocks.push({
      kind: "table",
      headers: ["Factor (points)", "Level 1", "Level 2", "Level 3", "Level 4", "Level 5"],
      rows: adaptation.factors.map((factor) => [factor.label, ...factor.points] as (string | number)[]),
    });
    blocks.push({
      kind: "table",
      headers: ["Total points", "Feasibility rating", "Annex G band"],
      rows: adaptation.bands.map((band) => [band.range, band.rating, band.annexG] as (string | number)[]),
    });
  }
  blocks.push({ kind: "heading", level: 2, text: "CAL (Cybersecurity Assurance Level) determination table" });
  blocks.push({
    kind: "table",
    headers: ["Impact band \\ Attack vector", ATTACK_VECTOR_LABELS.network, ATTACK_VECTOR_LABELS.adjacent, ATTACK_VECTOR_LABELS.local, ATTACK_VECTOR_LABELS.physical],
    rows: Object.entries(CAL_TABLE).map(([band, row]) => [`${band[0].toUpperCase()}${band.slice(1)}`, row.network, row.adjacent, row.local, row.physical]),
  });
  blocks.push({ kind: "note", text: `${CAL_QUALIFIER} Rendered directly from the single exported \`CAL_TABLE\` constant so a correction is a one-place edit.` });
  blocks.push({ kind: "heading", level: 1, text: "9. Standards coverage" });
  blocks.push({ kind: "note", text: COVERAGE_QUALIFIER });
  blocks.push({
    kind: "table",
    headers: ["Activity", "Standards", "Workspace", "State", "Detail"],
    rows: standardsCoverage(project, method).map((row) => [row.activity, row.standards.join(", "), row.workspace, COVERAGE_STATE_LABELS[row.state], flat(row.detail)]),
  });
  blocks.push({ kind: "heading", level: 2, text: "UN R155 Annex 5 mapping" });
  blocks.push({ kind: "note", text: ANNEX_MAPPING_QUALIFIER });
  blocks.push({
    kind: "table",
    headers: ["Annex 5 area", "Part", "State", "Detail"],
    rows: annexMapping(project).rows.map((row) => [row.area, row.part === "A" ? "A — threats" : "B — mitigations", ANNEX_MAPPING_STATE_LABELS[row.state], flat(row.detail)]),
  });
  blocks.push({ kind: "heading", level: 1, text: CLAIM_TRACE_HEADING });
  blocks.push({ kind: "note", text: CLAIM_TRACE_NOTE });
  blocks.push({
    kind: "table",
    headers: ["Claim", "Statement", "Basis", "Sources"],
    rows: claimTraceRows(project, method).map((row) => [row.id, flat(row.statement), row.basis, row.sources.length ? row.sources.map(flat).join("; ") : "—"]),
  });
  blocks.push({ kind: "divider" });
  blocks.push({ kind: "note", text: `Generated by oxTARA${reportStudio ? ` using ${reportStudio.templateId} v${reportStudio.templateVersion}, revision ${reportStudio.revision}` : ""}.` });

  return buildDocx(
    { title: `TARA Report — ${project.name}`, createdAt: new Date().toISOString() },
    blocks,
  );
}

function threatBlocks(
  blocks: DocxBlock[],
  project: Project,
  asset: Project["items"][number]["assets"][number],
  threat: ThreatScenario,
  method: FeasibilityMethod,
  model: ReturnType<typeof riskModelOf>,
  refOf: (id: string) => string,
): void {
  const rationale = (text?: string) => (hasRationale(text) ? flat(text) : "—");
  const r = threatRisk(asset, threat, method, model);
  blocks.push({
    kind: "paragraph",
    runs: [
      { text: `${refOf(threat.id)}: ${threat.title}`, bold: true },
      { text: ` (STRIDE: ${STRIDE_LABELS[threat.stride]}) — risk value ` },
      ...(r === null
        ? [{ text: "Needs assessment", bold: true }]
        : [{ text: String(r), bold: true }, { text: ` (${RISK_NAMES[r]}, priority ${TMT_PRIORITY_LABELS[r]})` }]),
    ],
  });
  blocks.push({ kind: "paragraph", runs: labelRuns("Description", flat(threat.description)) });
  if (threat.attackMethod) blocks.push({ kind: "paragraph", runs: labelRuns("Attack method", flat(threat.attackMethod)) });
  if (threat.status) {
    const statusRuns = labelRuns("Status", THREAT_STATUS_LABELS[threat.status] || threat.status);
    blocks.push({ kind: "paragraph", runs: threat.justification ? [...statusRuns, { text: ` — ${flat(threat.justification)}` }] : statusRuns });
  }
  if (threat.attackPaths.length) {
    blocks.push({
      kind: "table",
      headers: ["Ref", "Attack path", "Vector", "ET", "SE", "KI", "WO", "EQ", "AF", "Impact", "Risk", "Rationale"],
      rows: threat.attackPaths.map((ap) => {
        const af = attackFeasibility(ap.feasibility, method);
        const rv = attackPathRisk(asset, ap, method, model);
        return [
          refOf(ap.id), flat(ap.title), flat(ap.vector), ap.feasibility.elapsedTime ?? "—", ap.feasibility.specialistExpertise ?? "—",
          ap.feasibility.knowledge ?? "—", ap.feasibility.windowOfOpportunity ?? "—", ap.feasibility.equipment ?? "—",
          rv === null ? "—" : af ?? "—", flat(reportPathImpact(project, asset, ap, rv)), rv ?? "Needs assessment", rationale(ap.feasibilityRationale),
        ];
      }),
    });
    for (const ap of threat.attackPaths) {
      if (!ap.steps?.length) continue;
      blocks.push({ kind: "paragraph", runs: labelRuns(`Authored attack steps (${refOf(ap.id)})`, flat(ap.title)) });
      blocks.push({
        kind: "bullets",
        items: ap.steps.map((step, idx) => {
          const gate = step.gate ? ` [${step.gate}]` : "";
          const desc = step.description?.trim() ? ` — ${flat(step.description)}` : "";
          return [{ text: `${idx + 1}. ${flat(step.title)}`, bold: true }, { text: `${gate}${desc}` }];
        }),
      });
    }
  }
  const resolved = controlsOf(project, threat);
  if (resolved.length) {
    blocks.push({
      kind: "bullets",
      items: resolved.map(({ control }) => {
        const owner = control.owner?.trim() ? ` · ${control.owner.trim()}` : "";
        const summary = controlEvidenceSummary(project, control.id);
        const evidence = summary.count ? ` · evidence: ${flat(reportEvidenceLabel(summary, project.reportStudio?.audience))}` : "";
        return runs(`[${recordRef(project, control.id) ?? "—"}] ${flat(control.title)} — ${CONTROL_STATUS_LABELS[control.status]}${owner}${evidence}`);
      }),
    });
  }
}
