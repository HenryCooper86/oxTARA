import { describe, expect, it } from "vitest";
import { attackPathRisk, projectMeta, summarizeProject, newAsset, newAttackPath, newDamage, newItem, newProject, newThreat } from "./engine";
import { buildRiskRegister, filterRiskRegister, REGISTER_STATUS_LABELS, riskRegisterCsv, riskRegisterXlsx } from "./risk-register";
import { reportClaims, reportTreatmentSummary } from "./reporting";
import { filterPortfolio, projectStatus } from "./portfolio";
import { DEFAULT_RISK_MODEL } from "./risk-model";
import { parseCsv } from "./csv";
import { withRecordRefs } from "./record-refs";
import { assuranceTabForPendingSelection } from "./store-helpers";
import { readZipParts, sheetCell, sheetHeaders } from "./ooxml-test-utils";
import { LENIENT_RISK_MODEL, STRICT_RISK_MODEL } from "./__fixtures__/project";
import type { Asset } from "./types";

const high = { elapsedTime: 5, specialistExpertise: 5, knowledge: 5, windowOfOpportunity: 5, equipment: 5 };
const low = { elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
const projectOf = (asset: Asset) => newProject({ items: [newItem({ name: "Vehicle", assets: [asset] })] });
const assetOf = () => newAsset({ name: "Gateway", damageScenarios: [newDamage({ impact: { safety: 4, financial: 0, operational: 0, privacy: 0 } })], threatScenarios: [newThreat({ title: "Remote compromise", attackPaths: [newAttackPath({ feasibility: { ...high } })] })] });

describe("project risk register", () => {
  it("carries an unfinished impact assessment through both spreadsheet formats", () => {
    const asset = assetOf();
    asset.damageScenarios[0].impact.privacy = null;
    const rows = buildRiskRegister(projectOf(asset), "max");
    expect(rows[0]).toMatchObject({ risk: null, status: "assessment", assessmentGap: "Impact ratings incomplete" });
    const [headers, record] = parseCsv(riskRegisterCsv(rows));
    expect(record[headers.indexOf("Initial risk")]).toBe("Needs assessment");
    expect(record[headers.indexOf("Impact basis")]).toBe("Impact ratings incomplete");
    const sheet = readZipParts(riskRegisterXlsx(rows)).get("xl/worksheets/sheet1.xml")!;
    expect(sheetCell(sheet, "H2").text).toBe("Needs assessment");
    expect(sheetCell(sheet, "L2").text).toBe("Impact ratings incomplete");
  });

  it("keeps threats without paths visible as unassessed, never risk none", () => {
    const rows = buildRiskRegister(projectOf(newAsset({ threatScenarios: [newThreat()] })), "max");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ risk: null, status: "assessment", assessmentGap: "No attack path", target: { kind: "threat" } });
  });

  it("does not calculate a reassuring risk when impact evidence is absent or its link is broken", () => {
    const asset = assetOf();
    asset.damageScenarios = [];
    expect(buildRiskRegister(projectOf(asset), "max")[0].risk).toBeNull();
    asset.damageScenarios = [newDamage()];
    asset.threatScenarios[0].attackPaths[0].damageScenarioId = "deleted-damage";
    expect(buildRiskRegister(projectOf(asset), "max")[0]).toMatchObject({ risk: null, assessmentGap: "Linked damage scenario is missing" });
  });

  it("uses the linked damage scenario and the selected feasibility method", () => {
    const asset = assetOf();
    const damage = newDamage({ impact: { safety: 0, financial: 0, operational: 0, privacy: 0 } });
    asset.damageScenarios.push(damage);
    const path = asset.threatScenarios[0].attackPaths[0];
    path.damageScenarioId = damage.id;
    path.feasibility = { ...high, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    expect(buildRiskRegister(projectOf(asset), "max")[0].risk).toBe(2);
    expect(buildRiskRegister(projectOf(asset), "average")[0].risk).toBe(1);
  });

  it("requires a rationale for treatment completion and never invents residual ratings", () => {
    const asset = assetOf();
    const path = asset.threatScenarios[0].attackPaths[0];
    path.treatment = { option: "reduce", rationale: "  " };
    expect(buildRiskRegister(projectOf(asset), "max")[0]).toMatchObject({ status: "treatment", risk: 5, residual: null });
    path.treatment.rationale = "Isolate the gateway";
    expect(buildRiskRegister(projectOf(asset), "max")[0]).toMatchObject({ status: "recorded", residual: null });
    path.treatment.residualFeasibility = { elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    expect(buildRiskRegister(projectOf(asset), "max")[0].residual).toBe(2);
  });

  it("carries above-threshold residual results from Home into the register and report evidence", () => {
    const asset = assetOf();
    const decision = { option: "retain" as const, rationale: "Review the display configuration." };
    const mid = { ...low, equipment: 3 };
    asset.threatScenarios[0].attackPaths = [
      { ...newAttackPath({ title: "Workshop", feasibility: low }), treatment: { ...decision, residualFeasibility: mid } },
      { ...newAttackPath({ title: "Release", feasibility: low }), treatment: { ...decision, residualFeasibility: high } },
      { ...newAttackPath({ feasibility: low }), treatment: decision },
      { ...newAttackPath({ feasibility: low }), treatment: { ...decision, rationale: "", residualFeasibility: high } },
    ];
    const project = projectOf(asset);
    project.feasibilityMethod = "max";
    const meta = projectMeta(project, "average");
    expect(meta).toMatchObject({ aboveThresholdPathCount: 0, pendingDecisionCount: 0, residualAboveThresholdCount: 2 });
    expect(projectStatus(meta).label).toBe("2 residual risks above threshold");
    expect(filterPortfolio([meta], "", "attention")).toEqual([meta]);
    const rows = filterRiskRegister(buildRiskRegister(project, "average"), "", "residual-above");
    expect(rows.map(row => row.path)).toEqual(["Release", "Workshop"]);
    const claim = reportClaims(project, "average").find(claim => claim.id === "C-002")!;
    const missing = asset.threatScenarios[0].attackPaths[2];
    expect(claim.sourceRefs.map(ref => ref.id).sort()).toEqual([...rows.map(row => row.target.id), missing.id].sort());
    expect(claim.sourceRefs.find(ref => ref.id === missing.id)?.label).toContain("Not rated");
    expect(claim.statement).toContain("2 attack paths have recorded residual risk above the project threshold of 2");
    expect(claim.statement).toContain("1 recorded treatment decision has no residual risk result.");
    expect(reportTreatmentSummary(summarizeProject(project, "average"), DEFAULT_RISK_MODEL, [])).toContain("2 attack paths");
    project.riskModel = LENIENT_RISK_MODEL;
    expect(projectMeta(project, "average").residualAboveThresholdCount).toBe(1);
    expect(filterRiskRegister(buildRiskRegister(project, "average"), "", "residual-above").map(row => row.path)).toEqual(["Release"]);
  });

  it("matches Home's above-threshold path count even for an unfinished threat or a recorded decision", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths = [
      newAttackPath({ title: "Pending", feasibility: { ...low, equipment: 3 } }),
      { ...newAttackPath({ title: "Recorded", feasibility: high }), treatment: { option: "reduce", rationale: "Reviewed", residualFeasibility: low } },
      newAttackPath({ title: "Within threshold", feasibility: low }),
      newAttackPath({ title: "Incomplete" }),
    ];
    const project = projectOf(asset);
    project.feasibilityMethod = "max";
    const above = () => filterRiskRegister(buildRiskRegister(project, "average"), "", "initial-above");
    expect(projectMeta(project, "average")).toMatchObject({ aboveThresholdPathCount: 2, pendingDecisionCount: 1, highRiskCount: 0, criticalRiskCount: 0 });
    expect(above().map(row => row.path)).toEqual(["Recorded", "Pending"]);
    project.riskModel = LENIENT_RISK_MODEL;
    expect(above().map(row => row.path)).toEqual(["Recorded"]);
    expect(projectMeta(project, "average").aboveThresholdPathCount).toBe(above().length);
  });

  it("traces Home's scenario count to all paths tied for each completed scenario's highest risk", () => {
    const asset = assetOf();
    const path = (title: string, equipment: number) => newAttackPath({ title, feasibility: { ...low, equipment } });
    asset.threatScenarios = [
      newThreat({ title: "High", attackPaths: [path("High evidence", 4)] }),
      newThreat({ title: "Critical", attackPaths: [path("Tied A", 5), path("Tied B", 5), path("Lower sibling", 4)] }),
      newThreat({ title: "Partial", attackPaths: [path("Known critical path", 5), newAttackPath()] }),
      newThreat({ title: "Medium", attackPaths: [path("Medium evidence", 3)] }),
    ];
    const project = withRecordRefs(projectOf(asset));
    project.feasibilityMethod = "max";
    project.riskModel = { ...DEFAULT_RISK_MODEL, acceptableMax: 4 };
    const rows = buildRiskRegister(project, "average");
    const queue = filterRiskRegister(rows, "", "priority-scenarios");
    expect(projectMeta(project, "average")).toMatchObject({ highRiskCount: 1, criticalRiskCount: 1 });
    expect(queue.map(row => row.path)).toEqual(["Tied A", "Tied B", "High evidence"]);
    expect(queue[2].acceptable).toBe(true);
    expect(filterRiskRegister(rows, queue[1].ref, "priority-scenarios")).toEqual([queue[1]]);
    expect(filterRiskRegister(rows, "Known critical path", "priority-scenarios")).toEqual([]);
    expect(filterRiskRegister(rows, "Lower sibling", "priority-scenarios", "4")).toEqual([]);
    expect(filterRiskRegister(rows, "Known critical path", "initial-above")).toHaveLength(1);
    expect(filterRiskRegister(rows, "", "priority-scenarios", "4")).toEqual([queue[2]]);
  });

  it("finds recorded decisions without a residual result across initial risk levels", () => {
    const asset = assetOf();
    const decision = { option: "reduce" as const, rationale: "Verify the release display." };
    const threat = asset.threatScenarios[0];
    threat.attackPaths.push(
      { ...newAttackPath({ title: "Release display", feasibility: high }), treatment: decision },
      { ...newAttackPath({ title: "Workshop label", feasibility: low }), treatment: decision },
      { ...newAttackPath({ feasibility: high }), treatment: { ...decision, residualFeasibility: low } },
      { ...newAttackPath({ title: "Initial ratings missing" }), treatment: { ...decision, residualFeasibility: low } },
      { ...newAttackPath({ title: "Draft decision", feasibility: low }), treatment: { ...decision, rationale: " " } },
    );
    asset.threatScenarios.push(newThreat());
    const project = projectOf(asset);
    const rows = buildRiskRegister(project, "max");
    const queue = filterRiskRegister(rows, "", "residual-review");
    expect(queue.map(row => row.path)).toEqual(["Release display", "Workshop label", "Initial ratings missing"]);
    expect(projectMeta(project, "max").unresolvedResidualCount).toBe(queue.length);
    expect(filterRiskRegister(rows, "", "recorded")).toHaveLength(4);
    expect(filterRiskRegister(rows, "", "recorded", "unassessed")).toEqual([queue[2]]);
    expect(filterRiskRegister(rows, "label", "residual-review", "2")).toHaveLength(1);
    expect(filterRiskRegister(rows, "", "residual-review", "unassessed")).toEqual([queue[2]]);
  });

  it("offers to complete an existing within-threshold decision once the initial assessment is available", () => {
    const asset = assetOf();
    const path = asset.threatScenarios[0].attackPaths[0];
    path.feasibility = { ...low };
    const row = () => buildRiskRegister(projectOf(asset), "max")[0];
    expect(row()).toMatchObject({ status: "acceptable", decisionAction: null });
    path.treatment = { option: "reduce", rationale: "", residualFeasibility: low };
    expect(row()).toMatchObject({ status: "acceptable", decisionAction: "Complete decision", residualNote: "Decision incomplete" });
    path.feasibility.equipment = null;
    path.treatment.rationale = "Reviewed the release sample.";
    expect(row()).toMatchObject({ status: "assessment", decisionAction: null, residualNote: "Initial assessment incomplete" });
  });

  it("exports recorded decision evidence separately from assessment rationales", () => {
    const asset = assetOf();
    const decision = { option: "reduce" as const, rationale: 'Repeat "release" check, then sign.\nUse bench result.', decidedBy: "@reviewer", decidedAt: "2026-11-15T10:00:00Z" };
    asset.threatScenarios[0].attackPaths[0].treatment = decision;
    const rows = buildRiskRegister(projectOf(asset), "max");
    const [headers, record] = parseCsv(riskRegisterCsv(rows));
    expect(headers.slice(-3)).toEqual(["Decision rationale", "Decided by", "Decided at"]);
    expect(record.slice(-3)).toEqual([decision.rationale, "'@reviewer", decision.decidedAt]);
    const sheet = readZipParts(riskRegisterXlsx(rows)).get("xl/worksheets/sheet1.xml")!;
    expect(["T2", "U2", "V2"].map((ref) => sheetCell(sheet, ref).text)).toEqual([decision.rationale, decision.decidedBy, decision.decidedAt]);
  });

  it("returns every path with the complete editor navigation target, without mutating the project", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths.push(newAttackPath({ title: "Second path", feasibility: high }));
    const project = projectOf(asset);
    const before = JSON.stringify(project);
    const rows = buildRiskRegister(project, "max");
    expect(rows).toHaveLength(2);
    expect(rows[1].target).toMatchObject({ kind: "attackPath", itemId: project.items[0].id, assetId: asset.id, threatId: asset.threatScenarios[0].id, id: asset.threatScenarios[0].attackPaths[1].id, view: "tara" });
    expect(JSON.stringify(project)).toBe(before);
  });

  it("prioritizes assessment gaps and supports combined status/search filters", () => {
    const asset = assetOf();
    asset.threatScenarios.push(newThreat({ title: "Unknown entry point" }));
    const rows = buildRiskRegister(projectOf(asset), "max");
    expect(rows[0].status).toBe("assessment");
    expect(filterRiskRegister(rows, "  GATEWAY  ", "treatment")).toHaveLength(1);
    expect(filterRiskRegister(rows, "unknown", "treatment")).toHaveLength(0);
    expect(filterRiskRegister(rows, "", "assessment")).toHaveLength(1);
  });

  it("combines initial-risk filtering with review status without treating unknown risk as none", () => {
    const asset = assetOf();
    asset.threatScenarios.push(newThreat());
    const rows = buildRiskRegister(projectOf(asset), "max");
    expect(filterRiskRegister(rows, "", "all", "5")).toHaveLength(1);
    expect(filterRiskRegister(rows, "", "all", "1")).toHaveLength(0);
    expect(filterRiskRegister(rows, "", "all", "unassessed")).toHaveLength(1);
    expect(filterRiskRegister(rows, "", "recorded", "5")).toHaveLength(0);
  });

  it("rejects invalid ratings as incomplete evidence", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths[0].feasibility.equipment = Number.NaN;
    expect(buildRiskRegister(projectOf(asset), "max")[0].risk).toBeNull();
  });

  it("routes a treatment action to Assurance without rerouting ordinary editor links", () => {
    const row = buildRiskRegister(projectOf(assetOf()), "max")[0];
    expect(assuranceTabForPendingSelection({ ...row.target, view: "assurance" })).toBe("treatment");
    expect(assuranceTabForPendingSelection(row.target)).toBeNull();
  });

  it("labels invalid residual inputs for review instead of claiming they were never rated", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths[0].treatment = { option: "reduce", rationale: "Gateway isolation", residualFeasibility: { ...high, equipment: 9 } };
    const row = buildRiskRegister(projectOf(asset), "max")[0];
    expect(row.residual).toBeNull();
    expect(row.residualNote).toBe("Ratings need review");
    expect(riskRegisterCsv([row])).toContain("Ratings need review");
  });

  it("exports quoted, formula-neutralized cells, stable IDs, and explicit unknown values", () => {
    const asset = assetOf();
    asset.name = '=HYPERLINK("bad")';
    asset.threatScenarios[0].title = 'One, "two"\nthree';
    const project = projectOf(asset);
    const rows = buildRiskRegister(project, "max");
    const csv = riskRegisterCsv(rows);
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"');
    expect(csv).toContain('"One, ""two""\nthree"');
    expect(csv).toContain(asset.threatScenarios[0].attackPaths[0].id);
    expect(csv).toContain('"Not rated"');
    expect(riskRegisterCsv([])).toContain('"Initial risk"');
  });

  it("uses the project's risk model, not the default", () => {
    const asset = newAsset({ name: "Gateway", damageScenarios: [newDamage({ impact: { safety: 4, financial: 0, operational: 0, privacy: 0 } })], threatScenarios: [newThreat({ title: "Remote compromise", attackPaths: [newAttackPath({ feasibility: low })] })] });
    const project = projectOf(asset);
    const defaultRow = buildRiskRegister(project, "max")[0];
    expect(defaultRow).toMatchObject({ risk: 2, acceptable: true, status: "acceptable" });
    const strictRow = buildRiskRegister({ ...project, riskModel: STRICT_RISK_MODEL }, "max")[0];
    expect(strictRow).toMatchObject({ risk: 5, acceptable: false, status: "treatment" });
  });

  // Pins `isRiskAcceptable(risk, model)` at the register's own call site (risk-register.ts):
  // dropping the `model` argument there would silently accept the default's threshold of 2
  // regardless of the project's own model, and every straddling case above uses risk 1 or
  // risk 5 -- never exactly a lenient project's acceptableMax -- so none of them would catch it.
  it("treats risk 4 as acceptable once the project raises its threshold to 4, unacceptable by default", () => {
    const asset = newAsset({
      name: "Gateway",
      damageScenarios: [newDamage({ impact: { safety: 4, financial: 0, operational: 0, privacy: 0 } })],
      threatScenarios: [newThreat({ title: "Firmware rollback", attackPaths: [newAttackPath({ feasibility: { elapsedTime: 4, specialistExpertise: 4, knowledge: 4, windowOfOpportunity: 4, equipment: 4 } })] })],
    });
    const project = projectOf(asset);
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 4, impact 5 -> RISK_MATRIX[3][4] = 4 (row 3 = AF 4: [2, 2, 3, 3, 4]).
    expect(attackPathRisk(asset, path, "max")).toBe(4);
    const defaultRow = buildRiskRegister(project, "max")[0];
    expect(defaultRow).toMatchObject({ risk: 4, acceptable: false, status: "treatment" });
    const lenientRow = buildRiskRegister({ ...project, riskModel: LENIENT_RISK_MODEL }, "max")[0];
    expect(lenientRow).toMatchObject({ risk: 4, acceptable: true, status: "acceptable" });
  });
});

describe("references and rationale in the register", () => {
  it("carries the path and threat references and searches on them", () => {
    const project = withRecordRefs(projectOf(assetOf()));
    const [row] = buildRiskRegister(project, "max");
    expect(row).toMatchObject({ ref: "AP-001", threatRef: "TS-001" });
    expect(filterRiskRegister([row], "ap-1", "all")).toHaveLength(1);
    expect(filterRiskRegister([row], "TS-001", "all")).toHaveLength(1);
    expect(filterRiskRegister([row], "AP-009", "all")).toHaveLength(0);
  });

  it("uses the threat reference for a path-less row", () => {
    const project = withRecordRefs(projectOf(newAsset({ threatScenarios: [newThreat()] })));
    expect(buildRiskRegister(project, "max")[0]).toMatchObject({ ref: "TS-001", threatRef: "TS-001", rationaleGaps: [] });
  });

  it("checks the controlling impact source with or without an explicit link", () => {
    const asset = assetOf();
    const path = asset.threatScenarios[0].attackPaths[0];
    expect(buildRiskRegister(projectOf(asset), "max")[0].rationaleGaps).toEqual(["feasibility", "impact"]);
    path.feasibilityRationale = "Bench access and a CAN tool";
    expect(buildRiskRegister(projectOf(asset), "max")[0].rationaleGaps).toEqual(["impact"]);
    path.damageScenarioId = asset.damageScenarios[0].id;
    expect(buildRiskRegister(projectOf(asset), "max")[0].rationaleGaps).toEqual(["impact"]);
    asset.damageScenarios[0].impactRationale = "Loss of braking";
    const [row] = buildRiskRegister(projectOf(asset), "max");
    expect(row).toMatchObject({ rationaleGaps: [], impactRationale: "Loss of braking", feasibilityRationale: "Bench access and a CAN tool" });
  });

  it("names every tied impact source, identifies missing explanations and exports the supporting evidence", () => {
    const asset = assetOf();
    const first = asset.damageScenarios[0];
    first.title = "Display availability";
    first.impactRationale = "Required throughout the shift";
    const tied = newDamage({ title: "Service interruption", impact: { ...first.impact }, impactRationale: " " });
    const lower = newDamage({ title: "Delayed update", impact: { safety: 0, financial: 0, operational: 1, privacy: 0 } });
    asset.damageScenarios.push(tied, lower);
    const path = asset.threatScenarios[0].attackPaths[0];
    path.feasibilityRationale = "Reviewed in workshop";
    const project = withRecordRefs(projectOf(asset));
    const register = () => buildRiskRegister(project, "max");
    const [row] = register();
    expect(row.missingImpactSources.map((source) => source.id)).toEqual([tied.id]);
    expect(row.impactBasis).toContain(first.title);
    expect(row.impactBasis).toContain(tied.title);
    expect(row.impactBasis).not.toContain(lower.title);
    expect(row.impactRationale).toContain(first.impactRationale);
    expect(row.impactRationale).toContain("Missing rationale");
    expect(riskRegisterCsv([row])).toContain(row.impactRationale);
    const sheet = readZipParts(riskRegisterXlsx([row])).get("xl/worksheets/sheet1.xml")!;
    expect(sheetCell(sheet, "N2").text).toBe(row.impactRationale);
    expect(filterRiskRegister(register(), "", "all", "all", true)).toHaveLength(1);
    tied.impactRationale = "Reviewed service duration";
    expect(filterRiskRegister(register(), "", "all", "all", true)).toHaveLength(0);
    path.damageScenarioId = lower.id;
    expect(register()[0].missingImpactSources.map((source) => source.id)).toEqual([lower.id]);
    path.damageScenarioId = "absent";
    expect(register()[0]).toMatchObject({ missingImpactSources: [], risk: null });
  });

  it("filters to rows that need rationale", () => {
    const rows = buildRiskRegister(projectOf(assetOf()), "max");
    expect(filterRiskRegister(rows, "", "all", "all", true)).toHaveLength(1);
    rows[0].rationaleGaps = [];
    expect(filterRiskRegister(rows, "", "all", "all", true)).toHaveLength(0);
    expect(filterRiskRegister(rows, "", "all", "all", false)).toHaveLength(1);
  });

  it("exports references and rationale columns", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths[0].feasibilityRationale = "=SUM(A1)";
    const csv = riskRegisterCsv(buildRiskRegister(withRecordRefs(projectOf(asset)), "max"));
    const [header, first] = csv.split("\r\n");
    expect(header).toContain('"Record ref","Threat ref"');
    expect(header).toContain('"Feasibility rationale","Impact rationale"');
    expect(first).toContain('"AP-001","TS-001"');
    expect(first).toContain(`"'=SUM(A1)"`);
  });
});

describe("riskRegisterXlsx", () => {
  const asset = assetOf();
  const path = asset.threatScenarios[0].attackPaths[0];
  path.feasibilityRationale = "Public tooling exists & is documented";
  const unassessedAsset = newAsset({ name: "Bare", threatScenarios: [newThreat({ title: "No paths yet" })] });
  const project = withRecordRefs(projectOf(asset));
  project.items[0].assets.push(unassessedAsset);
  const rows = buildRiskRegister(project, "max");
  const sheet = readZipParts(riskRegisterXlsx(rows)).get("xl/worksheets/sheet1.xml")!;

  it("keeps the CSV's headers and row count", () => {
    const csvHeaders = riskRegisterCsv(rows).split("\r\n")[0].split(",").map((cell) => cell.replace(/^"|"$/g, ""));
    expect(sheetHeaders(sheet)).toEqual(csvHeaders);
    expect(sheet.match(/<row r="/g)?.length).toBe(rows.length + 1);
  });

  it("writes assessed risk as a sortable number and unassessed as text", () => {
    // The register sorts assessment rows first, so look the rows up rather than assuming order.
    const assessed = rows.findIndex((row) => row.risk !== null) + 2;
    const unassessed = rows.findIndex((row) => row.risk === null) + 2;
    expect(sheetCell(sheet, `H${assessed}`)).toMatchObject({ number: 5 });
    expect(sheetCell(sheet, `I${assessed}`)).toMatchObject({ text: "Not rated" });
    expect(sheetCell(sheet, `H${unassessed}`)).toMatchObject({ text: "Needs assessment" });
    expect(sheetCell(sheet, `J${unassessed}`)).toMatchObject({ text: "Needs assessment" });
  });

  it("carries the same status, rationale and reference text as the CSV", () => {
    const assessed = rows.findIndex((row) => row.risk !== null) + 2;
    expect(sheetCell(sheet, `J${assessed}`).text).toBe(REGISTER_STATUS_LABELS[rows[rows.findIndex((row) => row.risk !== null)].status]);
    expect(sheetCell(sheet, `M${assessed}`).text).toBe("Public tooling exists & is documented");
    expect(sheetCell(sheet, `E${assessed}`).text).toBe("AP-001");
  });
});
