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
import { controlsOf, CONTROL_STATUS_LABELS, isImplemented } from "./controls";
import { controlEvidenceSummary, evidenceLabel } from "./control-evidence";
import { evidenceReviewStatus, GEN_KIND_LABELS } from "./evidence";
import {
  ASSESSMENT_MODEL_VERSION,
  assessmentGap as findAssessmentGap,
  assetMaxImpact,
  ATTACK_VECTOR_LABELS,
  attackFeasibility,
  attackPathRisk,
  CLAIM_STATUS_LABELS,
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
import { REPORT_EDITIONS, reportPublicationState } from "./reporting";
import { isDefaultRiskModel, riskModelOf } from "./risk-model";
import { readinessPolicyOf, readinessPolicySummary, treatingControls } from "./readiness-policy";
import { CAL_QUALIFIER, CAL_TABLE, recordedResidualRisk, TREATMENT_LABELS, treatmentComplete } from "./treatment";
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
  const blocks: DocxBlock[] = [];

  blocks.push({ kind: "title", text: `TARA Report — ${project.name}` });
  const coverMeta: (string | number | null)[][] = [
    ["Standard", project.standard],
    ["Version", project.version],
    ["Vehicle type", project.vehicleType || "n/a"],
    ["Generated", new Date().toISOString()],
    ["Attack feasibility method", method === "max" ? "max of the five metrics" : "average of the five metrics"],
  ];
  if (reportStudio) {
    coverMeta.splice(3, 0,
      ["Report edition", REPORT_EDITIONS[reportStudio.audience].label],
      ["Revision", `R${reportStudio.revision}`],
      ["Status", reportPublicationState(project, method).status],
      ["Template", `${reportStudio.templateId} v${reportStudio.templateVersion}`],
      ...(reportStudio.baselineFingerprint ? [["Baseline", reportStudio.baselineFingerprint] as (string | number | null)[]] : []),
    );
  }
  blocks.push({ kind: "table", headers: ["Field", "Value"], rows: coverMeta });

  blocks.push({ kind: "heading", level: 1, text: "1. Executive summary" });
  const acceptedNarrative = reportStudio?.narrative?.decision.status === "accepted" ? reportStudio.narrative.content.trim() : "";
  if (acceptedNarrative) {
    acceptedNarrative.split(/\n{2,}/).forEach((paragraph) => blocks.push({ kind: "paragraph", runs: runs(flat(paragraph)) }));
    blocks.push({
      kind: "note",
      text: `Narrative source: ${reportStudio!.narrative!.provider.providerName} · ${reportStudio!.narrative!.provider.model}; accepted by an engineer on ${reportStudio!.narrative!.decision.decidedAt ?? "an unrecorded date"}.`,
    });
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
  let aboveThresholdCount = 0;
  for (const r of [5, 4, 3, 2, 1] as RiskValue[]) {
    if (r > model.acceptableMax) aboveThresholdCount += sum.riskCounts[r] ?? 0;
  }
  blocks.push({
    kind: "callout",
    text: aboveThresholdCount > 0
      ? `⚠ ${aboveThresholdCount} threat scenario(s) are above the acceptable risk threshold (risk value > ${model.acceptableMax}) and require risk treatment before release.`
      : sum.unassessedThreatCount
        ? `${sum.unassessedThreatCount} threat scenario(s) need assessment; risk posture is incomplete.`
        : `No threat scenario currently above the acceptable risk threshold (risk value > ${model.acceptableMax}).`,
  });

  blocks.push({ kind: "heading", level: 1, text: "2. Risk overview" });
  blocks.push({
    kind: "table",
    headers: ["Item", "Asset", "Threat scenario", "Impact", "Attack feasibility", "Risk value"],
    rows: project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.map((threat) => {
      const r = threatRisk(asset, threat, method, model);
      const ap = threat.attackPaths[0];
      const af = ap && !findAssessmentGap(asset, ap) ? String(attackFeasibility(ap.feasibility, method)) : "—";
      return [item.name, asset.name, threat.title, r === null ? "—" : String(assetMaxImpact(asset)), af, r ?? "Needs assessment"];
    }))),
  });

  blocks.push({ kind: "heading", level: 1, text: "3. Item analysis" });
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
          refOf(d.id), flat(d.title), d.impact.safety, d.impact.financial, d.impact.operational, d.impact.privacy,
          impactValue(d.impact), damageAsil(d) ?? "—", rationale(d.impactRationale),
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
  if (open.length) blocks.push({ kind: "bullets", items: open });
  else blocks.push({
    kind: "paragraph",
    runs: runs(sum.unassessedThreatCount ? "Complete the unassessed scenarios before concluding on risk acceptance." : `All assessed risks are within acceptable range (risk value ≤ ${model.acceptableMax}).`),
  });

  blocks.push({ kind: "heading", level: 1, text: "5. Cybersecurity assurance case (ISO/SAE 21434 clauses 9.4–9.5)" });
  const goals = project.assurance?.goals ?? [];
  const claims = project.assurance?.claims ?? [];
  blocks.push({ kind: "paragraph", runs: runs(`${goals.length} cybersecurity goal(s) and ${claims.length} cybersecurity claim(s) are recorded.`) });
  blocks.push({ kind: "heading", level: 2, text: "Cybersecurity goals" });
  blocks.push({
    kind: "table",
    headers: ["Goal", "CAL", "Linked threats", "Owner"],
    rows: goals.map((goal) => [flat(goal.statement) || "Untitled goal", goal.cal ? `${goal.cal} (Annex E)` : "—", goal.threatScenarioIds.length, goal.owner || "—"]),
  });
  blocks.push({ kind: "heading", level: 2, text: "Cybersecurity claims" });
  blocks.push({
    kind: "table",
    headers: ["Claim", "Status", "Supports goal", "Rationale"],
    rows: claims.map((claim) => {
      const goal = claim.goalId ? goals.find((g) => g.id === claim.goalId) : undefined;
      const supports = goal ? flat(goal.statement) || "Untitled goal" : claim.goalId ? "⚠ Missing goal (deleted)" : "—";
      return [flat(claim.statement) || "Untitled claim", CLAIM_STATUS_LABELS[claim.status], supports, flat(claim.rationale) || "—"];
    }),
  });
  blocks.push({ kind: "heading", level: 2, text: "Risk treatment decisions" });
  const treatmentRows: (string | number | null)[][] = [];
  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          const initial = attackPathRisk(asset, path, method, model);
          if (initial === null || isRiskAcceptable(initial, model)) continue;
          treatmentRows.push([
            `${flat(threat.title)} / ${flat(path.title)}`,
            initial,
            path.treatment ? TREATMENT_LABELS[path.treatment.option] : "Undecided",
            treatmentComplete(path) ? "Yes" : "No",
            recordedResidualRisk(asset, path, method, model) ?? "Not rated",
          ]);
        }
      }
    }
  }
  if (treatmentRows.length === 0) {
    blocks.push({ kind: "paragraph", runs: runs(`No attack paths currently exceed the acceptable risk threshold (risk value ≤ ${model.acceptableMax}).`) });
  } else {
    blocks.push({ kind: "table", headers: ["Threat / attack path", "Initial risk", "Treatment", "Decision recorded", "Residual risk"], rows: treatmentRows });
  }
  blocks.push({ kind: "note", text: "Cybersecurity Assurance Levels above follow ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination — verified against the standard text on 2026-09-08; see the CAL determination table in Methodology below." });

  blocks.push({ kind: "heading", level: 1, text: "6. Functional safety HARA and cybersecurity interface (ISO 26262)" });
  if (haraEvents.length) {
    blocks.push({
      kind: "paragraph",
      runs: [
        { text: "Standard baseline: ", bold: true }, { text: `${functionalSafety?.standardVersion ?? "ISO 26262:2018"}  |  ` },
        { text: "Revision: ", bold: true }, { text: `R${functionalSafety?.revision ?? 1}  |  ` },
        { text: "Status: ", bold: true }, { text: functionalSafety?.status ?? "draft" },
      ],
    });
    blocks.push({
      kind: "table",
      headers: ["Hazardous event", "S", "E", "C", "ASIL", "Decision", "Safety goal", "TARA damage links"],
      rows: haraEvents.map((event) => {
        const asil = event.classification.assignedAsil ?? event.classification.calculatedAsil;
        const goal = project.items.flatMap((item) => item.safetyGoals ?? []).find((candidate) => candidate.id === event.safetyGoalId);
        return [
          flat(event.title), `S${event.classification.severity}`, `E${event.classification.exposure}`, `C${event.classification.controllability}`,
          asil === "QM" ? "QM" : `ASIL ${asil}`, event.classification.decision.status,
          goal ? flat(goal.title) : asil === "QM" ? "Not required" : "Missing", event.linkedDamageScenarioIds.length,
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
  blocks.push({ kind: "paragraph", runs: runs(`Risk value = f(impact value, attack feasibility value) using the 5×5 matrix below (${isDefaultRiskModel(model) ? "ISO/SAE 21434 style" : "custom risk model"}).`) });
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
        const imp = ap.damageScenarioId
          ? (() => {
              const d = asset.damageScenarios.find((x) => x.id === ap.damageScenarioId);
              return d ? impactValue(d.impact) : assetMaxImpact(asset);
            })()
          : assetMaxImpact(asset);
        const rv = attackPathRisk(asset, ap, method, model);
        return [
          refOf(ap.id), flat(ap.title), flat(ap.vector), ap.feasibility.elapsedTime, ap.feasibility.specialistExpertise,
          ap.feasibility.knowledge, ap.feasibility.windowOfOpportunity, ap.feasibility.equipment,
          rv === null ? "—" : af, rv === null ? "—" : imp, rv ?? "Needs assessment", rationale(ap.feasibilityRationale),
        ];
      }),
    });
  }
  const resolved = controlsOf(project, threat);
  if (resolved.length) {
    blocks.push({
      kind: "bullets",
      items: resolved.map(({ control }) => {
        const owner = control.owner?.trim() ? ` · ${control.owner.trim()}` : "";
        const summary = controlEvidenceSummary(project, control.id);
        const evidence = summary.count ? ` · evidence: ${evidenceLabel(summary)}` : "";
        return runs(`[${recordRef(project, control.id) ?? "—"}] ${flat(control.title)} — ${CONTROL_STATUS_LABELS[control.status]}${owner}${evidence}`);
      }),
    });
  }
}
