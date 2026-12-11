import { describe, expect, it } from "vitest";
import { attackPathRisk, generateReport, newProject } from "./engine";
import { buildRiskRegister, riskRegisterCsv, riskRegisterXlsx } from "./risk-register";
import { applyRegisterImport, comparisonWorksheet, hasRegisterHeader, worksheetHeadings, parseRegisterGrid, planRegisterImport, readRegisterFile } from "./register-import";
import { withRecordRefs } from "./record-refs";
import { parseCsv } from "./csv";
import { parseProjectFile, projectPackage } from "./project-file";
import { readZipParts } from "./ooxml-test-utils";
import { generateReportDocx } from "./report-docx";
import { readWorkbook } from "./xlsx-reader";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import type { Project } from "./types";

function gridOf(rows: (string | number | null)[][]): (string | number | boolean | null)[][] {
  return rows;
}

describe("returned baseline comparisons", () => {
  const header = ["Threat", " Current value ", "Baseline value", "DECISION FLAGGED FOR REVIEW", "Checkpoint", "Checkpoint ID"];
  const row = ["Review note", "Current", "Previous", "No", "Release review", "checkpoint-1"];

  it("recognizes reordered columns even when a reviewer adds a threat annotation", () => {
    const grid = [header, row, [], row];
    expect(comparisonWorksheet(grid)).toEqual({ checkpointId: "checkpoint-1" });
    expect(hasRegisterHeader(grid)).toBe(false);
    expect(() => parseRegisterGrid(grid)).toThrow(/baseline changes/);
  });

  it("keeps sheets with mixed, missing or ambiguous checkpoint IDs read-only", () => {
    for (const grid of [
      [header, row, [...row.slice(0, -1), "checkpoint-2"]],
      [header, row, row.slice(0, -1)],
      [header.slice(0, -1), row.slice(0, -1)],
      [[...header, "Checkpoint ID"], [...row, "checkpoint-2"]],
      [header],
    ]) {
      expect(comparisonWorksheet(grid)).toEqual({ checkpointId: null });
      expect(hasRegisterHeader(grid)).toBe(false);
      expect(() => parseRegisterGrid(grid)).toThrow(/baseline changes/);
    }
  });

  it("still accepts a supplier register with its own baseline and current values", () => {
    const grid = [["Threat", "Current value", "Baseline value"], ["Display state", "2", "1"]];
    expect(comparisonWorksheet(grid)).toBeNull();
    expect(hasRegisterHeader(grid)).toBe(true);
    expect(parseRegisterGrid(grid).rows[0].threat).toBe("Display state");
  });
});

describe("delimited supplier files", () => {
  function readText(source: string, name = "supplier.csv", bytes = new TextEncoder().encode(source)) {
    const file = readRegisterFile({ name, bytes });
    if (!("text" in file)) throw new Error("Expected delimited text");
    return file;
  }

  it.each([",", ";", "\t"])("keeps the source row, exact reference and quoted multiline rationale using %j", separator => {
    const fields = ["Item", "Threat", "Path", "Record ref", "Feasibility rationale"];
    const rationale = 'Measured 2,5; 量\nBench "B"\tcomplete';
    const data = ["Supplier", "Continuity", "Observation", "AP-007", rationale]
      .map(cell => '"' + cell.replace(/"/g, '""') + '"');
    const file = readText(["Review notes", "", fields.join(separator), data.join(separator)].join("\r\n"));
    expect(file.separator).toBe(separator);
    const grid = parseCsv(file.text, { separator: file.separator, keepBlankRows: true });
    const { rows, headerIndex } = parseRegisterGrid(grid);
    expect(headerIndex).toBe(2);
    expect(rows).toMatchObject([{ ref: "AP-007", threat: "Continuity", rationale }]);
  });

  it("uses a stated separator and retains its source row", () => {
    const file = readText('"sep=;"\r\nThreat;Path\nContinuity;Observation');
    expect(file.separator).toBe(";");
    const parsed = parseRegisterGrid(parseCsv(file.text, { separator: file.separator, keepBlankRows: true }));
    expect(parsed.headerIndex).toBe(1);
    expect(parsed.rows[0].path).toBe("Observation");
  });

  it("honors a comparison heading even when the cover looks like a comma register", () => {
    const file = readText("Item,Threat\nThreat;Checkpoint ID;Baseline value;Current value;Decision flagged for review\nNote;id-1;Old;New;Yes");
    expect(file.separator).toBe(";");
    expect(comparisonWorksheet(parseCsv(file.text, { separator: file.separator }))).toEqual({ checkpointId: "id-1" });
  });

  it.each([false, true])("decodes BOM-marked UTF-16 (big endian %j) without replacing supplier names", bigEndian => {
    const source = "Threat\tPath\n显示\t実測";
    const marked = "\uFEFF" + source;
    const bytes = new Uint8Array(marked.length * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < marked.length; i++) view.setUint16(i * 2, marked.charCodeAt(i), !bigEndian);
    const file = readText("", "supplier.TSV", bytes);
    expect(file).toMatchObject({ text: source, separator: "\t" });
  });

  it("reports malformed quotes in the chosen format and rejects undecodable bytes", () => {
    const file = readText('Threat;Path\nContinuity;"unterminated');
    expect(file.separator).toBe(";");
    expect(() => parseCsv(file.text, { separator: file.separator })).toThrow(/unterminated/);
    expect(() => readText("", "invalid.csv", Uint8Array.of(0xc3, 0x28))).toThrow(/UTF-8 text or an Excel workbook/);
  });
});

describe("supplier worksheet headings", () => {
  it("maps the original columns and keeps data aligned beneath titles, blanks and revision notes", () => {
    const grid = parseCsv('Supplier review\nRevision,C\n\nAsset,Threat,Path,Rationale\n\nDisplay,Continuity,Observation,Bench run', { keepBlankRows: true });
    expect(worksheetHeadings(grid).selected).toBe(3);
    expect(hasRegisterHeader(grid)).toBe(true);
    const preview = parseRegisterGrid(grid, { useGenericRationale: true });
    expect(preview.rows).toHaveLength(1);
    expect(preview.skipped).toHaveLength(0);
    expect(preview.rows[0]).toMatchObject({ asset: "Display", threat: "Continuity", path: "Observation", rationale: "Bench run" });
    expect(grid[preview.headerIndex + preview.rows[0].index + 1][preview.rationaleColumn!.index]).toBe("Bench run");
  });

  it("asks for the heading when a lone scenario label below a title could be metadata", () => {
    const grid = [["Review"], ["Scenario", "Document classification"], ["Threat"], ["Continuity"]];
    expect(worksheetHeadings(grid)).toEqual({ selected: null, candidates: [1, 2] });
    expect(() => parseRegisterGrid(grid)).toThrow(/No threat scenario column/);
    expect(parseRegisterGrid(grid, { headerIndex: 2 }).rows.map(row => row.threat)).toEqual(["Continuity"]);
    expect(parseRegisterGrid([["Threat"], ["Scenario"], ["Continuity"]]).rows.map(row => row.threat)).toEqual(["Scenario", "Continuity"]);
  });

  it("preserves the read-only checkpoint route under a title and blank row", () => {
    const grid = [["Asset", "Scenario"], [], ["Threat", "Checkpoint ID", "Baseline value", "Current value", "Decision flagged for review"],
      ["Reviewer note", "checkpoint-1", "Previous", "Revised", "Yes"]];
    expect(comparisonWorksheet(grid)).toEqual({ checkpointId: "checkpoint-1" });
    expect(hasRegisterHeader(grid)).toBe(false);
    expect(() => parseRegisterGrid(grid)).toThrow(/baseline changes/);
  });
});

describe("parseRegisterGrid", () => {
  it("locates oxTARA's own export headers and common synonyms", () => {
    const ox = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat", "Attack path", "Record ref", "Threat ref", "STRIDE", "Feasibility rationale"],
      ["Vehicle", "Gateway", "Firmware tamper", "Spoof CAN", "AP-001", "TS-001", "Tampering", "Tooling exists"],
    ]));
    expect(ox.rows).toHaveLength(1);
    expect(ox.rows[0]).toMatchObject({ item: "Vehicle", asset: "Gateway", threat: "Firmware tamper", path: "Spoof CAN", ref: "AP-001", threatRef: "TS-001", stride: "Tampering", rationale: "Tooling exists" });

    const synonyms = parseRegisterGrid(gridOf([
      ["Item definition", "Asset name", "Scenario", "Vector"],
      ["Platform", "TCU", "DoS on bus", "flood"],
    ]));
    expect(synonyms.rows[0]).toMatchObject({ item: "Platform", asset: "TCU", threat: "DoS on bus", path: "flood" });
  });

  it("is case- and whitespace-insensitive on headers and skips rows without a threat", () => {
    const parsed = parseRegisterGrid(gridOf([
      [" item ", "asset", "threat"],
      ["A", "B", "C"],
      ["X", "Y", ""],
    ]));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.skipped).toHaveLength(1);
    expect(parsed.skipped[0].warnings[0]).toContain("no threat");
  });

  it("warns once about risk and treatment columns it refuses to import", () => {
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Threat", "Initial risk", "Residual risk", "Treatment"],
      ["A", "T", "4", "2", "reduce"],
    ]));
    expect(parsed.warnings.some((warning) => warning.includes("computes risk from recorded evidence"))).toBe(true);
    expect(parsed.warnings.some((warning) => warning.includes("record decisions in oxTARA"))).toBe(true);
    expect(parsed.rows[0]).not.toHaveProperty("risk");
  });

  it("requires a choice before a generic rationale becomes feasibility evidence", () => {
    const grid = [["Threat", "Attack path", "Treatment", "Rationale", "Supplier owner"],
      ["Display timing", "Display review", "Retain", "Decision signed at workshop", "Team A"]];
    const preview = parseRegisterGrid(grid);
    expect(preview.rows[0].rationale).toBeUndefined();
    expect(preview.rationaleColumn).toMatchObject({ index: 3, name: "Rationale", generic: true });
    expect(preview.unusedColumns).toEqual(["C · Treatment", "D · Rationale", "E · Supplier owner"]);
    const project = newProject({ items: [] });
    applyRegisterImport(project, preview.rows);
    const path = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
    expect(path.feasibilityRationale).toBeUndefined();
    expect(path.treatment).toBeUndefined();

    const confirmed = parseRegisterGrid(grid, { useGenericRationale: true });
    expect(confirmed.unusedColumns).toEqual(["C · Treatment", "E · Supplier owner"]);
    const fresh = newProject({ items: [] });
    applyRegisterImport(fresh, confirmed.rows);
    expect(fresh.items[0].assets[0].threatScenarios[0].attackPaths[0].feasibilityRationale).toBe("Decision signed at workshop");
    applyRegisterImport(project, confirmed.rows);
    expect(path.feasibilityRationale).toBeUndefined();
  });

  it("uses a specific attack rationale before a generic one and identifies duplicate columns by position", () => {
    const grid = [["Threat", "Path", "Rationale", "Attack rationale", "Attack rationale"],
      ["Display timing", "Display review", "Decision reason", "Measured in review", "Second explanation"]];
    const preview = parseRegisterGrid(grid, { useGenericRationale: true });
    expect(preview.rows[0].rationale).toBe("Measured in review");
    expect(preview.rationaleColumn).toMatchObject({ index: 3, generic: false });
    expect(preview.unusedColumns).toEqual(["C · Rationale", "E · Attack rationale"]);
  });

  it("throws when no threat-like column exists", () => {
    expect(() => parseRegisterGrid(gridOf([["Item", "Asset"], ["A", "B"]]))).toThrow(/no threat scenario column/i);
  });

  it("flags an unrecognized STRIDE label", () => {
    const parsed = parseRegisterGrid(gridOf([["Threat", "STRIDE"], ["T", "wizardry"]]));
    expect(parsed.rows[0].warnings[0]).toContain("wizardry");
  });
});

function populatedProject(): Project {
  const damage = makeDamage({ impact: IMPACT(4) });
  const threat = makeThreat({ title: "Firmware tamper", attackPaths: [makeAttackPath({ title: "Spoof CAN frames", feasibility: FEAS(4), damageScenarioId: damage.id })] });
  return withRecordRefs(makeProject({ items: [makeItem({ name: "Central compute", assets: [makeAsset({ name: "Gateway ECU", damageScenarios: [damage], threatScenarios: [threat] })] })] }));
}

describe("planRegisterImport", () => {
  it("matches oxTARA's own re-exported rows by reference and creates nothing", () => {
    const project = populatedProject();
    const rows = buildRiskRegister(project, "max");
    const grid = readWorkbook(riskRegisterXlsx(rows))["Risk register"];
    const parsed = parseRegisterGrid(grid);
    const plan = planRegisterImport(project, parsed.rows);
    expect(parsed.rows.length).toBe(rows.length);
    expect(plan.rows.every((row) => row.matchedKind !== null)).toBe(true);
    expect(plan.createCounts).toEqual({ item: 0, asset: 0, threat: 0, path: 0 });
  });

  it("keeps an ambiguous row out of the import until the engineer chooses its destination", () => {
    const first = makeAsset({ name: "Display", description: "Driver display", threatScenarios: [] });
    const second = makeAsset({ name: " DISPLAY ", description: "Rear display", threatScenarios: [] });
    const p = withRecordRefs(makeProject({ items: [makeItem({ name: "Cabin", assets: [first, second] })] }));
    const rows = parseRegisterGrid([["Item", "Asset", "Threat", "Path"],
      ["Cabin", "display", "Timing review", "Workshop finding"], ["Cabin", "Audio", "Volume review", ""]]).rows;
    const preview = planRegisterImport(p, rows);
    expect(preview.rows[0].creates).toEqual([]);
    expect(preview.rows[0].choices[0]).toMatchObject({ kind: "asset", selectedId: "", options: [
      { value: first.id, label: expect.stringContaining("Driver display") },
      { value: second.id, label: expect.stringContaining("Rear display") },
    ] });
    const renamed = structuredClone(p);
    renamed.items[0].assets[1].name = "Renamed display";
    const stalePreview = applyRegisterImport(renamed, rows, { 0: { asset: second.id } });
    expect(stalePreview.rows[0].choices[0]).toMatchObject({ kind: "asset", selectedId: "" });
    expect(renamed.items[0].assets[0].threatScenarios).toHaveLength(0);
    const untouched = structuredClone(p);
    applyRegisterImport(untouched, rows);
    expect(untouched.items[0].assets.map(a => a.threatScenarios.length)).toEqual([0, 0, 1]);
    const selection = { 0: { asset: second.id } };
    expect(planRegisterImport(p, rows, selection).rows[0].creates).toEqual(["threat", "path"]);
    applyRegisterImport(p, rows, selection);
    expect(first.threatScenarios).toHaveLength(0);
    expect(second.threatScenarios[0].attackPaths[0].title).toBe("Workshop finding");
    expect(planRegisterImport(p, rows, selection).createCounts.path).toBe(0);
  });

  it("resolves duplicate names from the outside in and honors a stable record ID across duplicate parents", () => {
    const first = makeItem({ name: "Cabin", assets: [] });
    const second = makeItem({ name: "Cabin", assets: [] });
    const threats = [makeThreat({ title: "Timing", attackPaths: [] }), makeThreat({ title: "Timing", attackPaths: [] })];
    second.assets.push(makeAsset({ name: "Display", threatScenarios: threats }));
    const p = withRecordRefs(makeProject({ items: [first, second] }));
    const rows = parseRegisterGrid([["Item", "Asset", "Threat", "Path"], ["Cabin", "Display", "Timing", "Pending review"]]).rows;
    expect(planRegisterImport(p, rows).rows[0].choices.map(c => c.kind)).toEqual(["item"]);
    const stale = { 0: { item: second.id, threat: "missing" } };
    expect(applyRegisterImport(p, rows, stale).rows[0].creates).toEqual([]);
    expect(planRegisterImport(p, rows, stale).rows[0].choices.map(c => c.kind)).toEqual(["item", "threat"]);
    const anchored = [{ ...rows[0], threatId: threats[1].id }];
    expect(applyRegisterImport(p, anchored).rows[0].choices).toEqual([]);
    expect(threats.map(t => t.attackPaths.length)).toEqual([0, 1]);
    expect(first.assets).toHaveLength(0);
  });

  it("plans the full creation chain for a fresh project, deduplicated across rows", () => {
    const project = newProject({ items: [] });
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat", "Attack path"],
      ["Vehicle", "Gateway", "T1", "P1"],
      ["Vehicle", "Gateway", "T1", "P2"],
      ["Vehicle", "Gateway", "T2", null],
    ]));
    const plan = planRegisterImport(project, parsed.rows);
    expect(plan.createCounts).toEqual({ item: 1, asset: 1, threat: 2, path: 2 });
    expect(plan.rows[0].creates).toEqual(["item", "asset", "threat", "path"]);
    expect(plan.rows[1].creates).toEqual(["path"]);
  });

  it("plans only the missing levels against an existing project", () => {
    const project = populatedProject();
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat", "Attack path"],
      ["Central compute", "Gateway ECU", "Firmware tamper", "Brand new path"],
      ["Central compute", "Gateway ECU", "Existing name, new path", "Q"],
      ["Central compute", "New asset", "Existing name, new path", "R"],
    ]));
    const plan = planRegisterImport(project, parsed.rows);
    expect(plan.rows[0].creates).toEqual(["path"]);
    expect(plan.rows[1].creates).toEqual(["threat", "path"]);
    expect(plan.rows[2].creates).toEqual(["asset", "threat", "path"]);
  });
});

describe("applyRegisterImport", () => {
  it("returns only newly applied row destinations in worksheet order", () => {
    const project = populatedProject();
    const { rows } = parseRegisterGrid([
      ["Item", "Asset", "Threat", "Path"],
      ["Central compute", "Gateway ECU", "Firmware tamper", "Spoof CAN frames"],
      ["Pilot", "Display", "Continuity", ""],
      ["Pilot", "Display", "Continuity", "Bench review"],
      ["Pilot", "Display", "Continuity", "Bench review"],
    ]);
    const applied = applyRegisterImport(project, rows);
    const threat = project.items.find(item => item.name === "Pilot")!.assets[0].threatScenarios[0];
    expect(applied.createdRowIds).toEqual([threat.id, threat.attackPaths[0].id]);
    expect(applyRegisterImport(project, rows).createdRowIds).toEqual([]);
  });

  it("creates records in their unassessed defaults and never mutates existing ones", () => {
    const project = populatedProject();
    const before = JSON.stringify(project.items[0]);
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat", "Attack path", "STRIDE", "Feasibility rationale"],
      ["Vehicle", "Gateway", "Denial of service", "Flood bus", "Denial of service", "Cheap radio"],
      ["Central compute", "Gateway ECU", "Firmware tamper", "Spoof CAN frames", "Spoofing", "ignored on match"],
    ]));
    applyRegisterImport(project, parsed.rows);
    // Existing item untouched byte-for-byte except the new path appended to its threat.
    const item = project.items.find((candidate) => candidate.name === "Central compute")!;
    expect(item.assets[0].threatScenarios[0].attackPaths).toHaveLength(1);
    const created = project.items.find((candidate) => candidate.name === "Vehicle")!;
    expect(created.assets[0].name).toBe("Gateway");
    const threat = created.assets[0].threatScenarios[0];
    expect(threat.title).toBe("Denial of service");
    expect(threat.stride).toBe("denialOfService");
    expect(threat.attackPaths[0].title).toBe("Flood bus");
    expect(threat.attackPaths[0].feasibilityRationale).toBe("Cheap radio");
    // New records carry no ratings: no damage scenarios, default feasibility — unassessed.
    expect(created.assets[0].damageScenarios).toHaveLength(0);
    expect(threat.attackPaths[0].damageScenarioId).toBeUndefined();
    void before;
  });

  it("reuses records created earlier in the same import", () => {
    const project = newProject({ items: [] });
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat"],
      ["A", "B", "C"],
      ["A", "B", "D"],
    ]));
    applyRegisterImport(project, parsed.rows);
    expect(project.items).toHaveLength(1);
    expect(project.items[0].assets).toHaveLength(1);
    expect(project.items[0].assets[0].threatScenarios).toHaveLength(2);
  });

  it("applies a ref-matched row to its referenced records even when names have drifted", () => {
    const project = populatedProject();
    const path = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat", "Attack path", "Record ref"],
      ["Renamed item", "Renamed asset", "Renamed threat", "Renamed path", project.recordRefs!.byId[path.id]],
    ]));
    const plan = planRegisterImport(project, parsed.rows);
    expect(plan.rows[0].matchedKind).toBe("path");
    expect(plan.rows[0].projectLocation).toBe("Central compute › Gateway ECU › Firmware tamper › Spoof CAN frames");
    expect(plan.rows[0].creates).toEqual([]);
    applyRegisterImport(project, parsed.rows);
    // The row landed on the referenced records — no duplicate chain under the drifted names.
    expect(project.items).toHaveLength(1);
    expect(project.items[0].assets).toHaveLength(1);
    expect(project.items[0].assets[0].threatScenarios).toHaveLength(1);
    expect(project.items[0].assets[0].threatScenarios[0].attackPaths).toHaveLength(1);
  });

  it("appends a threat-ref-matched row's new path to the referenced threat, not a duplicate", () => {
    const project = withRecordRefs(makeProject({ items: [makeItem({ name: "Central compute", assets: [makeAsset({ name: "Gateway ECU", threatScenarios: [makeThreat({ title: "Firmware tamper" })] })] })] }));
    const threat = project.items[0].assets[0].threatScenarios[0];
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat", "Attack path", "Threat ref"],
      ["Renamed item", "Renamed asset", "Renamed threat", "Brand new path", project.recordRefs!.byId[threat.id]],
    ]));
    const plan = planRegisterImport(project, parsed.rows);
    expect(plan.rows[0].creates).toEqual(["path"]);
    applyRegisterImport(project, parsed.rows);
    expect(project.items).toHaveLength(1);
    expect(project.items[0].assets).toHaveLength(1);
    const applied = project.items[0].assets[0].threatScenarios[0];
    expect(applied.title).toBe("Firmware tamper");
    expect(applied.attackPaths.map((path) => path.title)).toEqual(["Brand new path"]);
  });

  it("a threat-ref row on a threat that already has paths still adds a genuinely new path", () => {
    // chainsOf emits one chain per existing path, so the threatRef lookup used
    // to return an arbitrary path-carrying chain; the row's new path was then
    // treated as already imported and silently dropped by plan and apply alike.
    const project = withRecordRefs(makeProject({ items: [makeItem({ name: "Central compute", assets: [makeAsset({ name: "Gateway ECU", threatScenarios: [makeThreat({ title: "Firmware tamper", attackPaths: [makeAttackPath({ title: "Spoof CAN frames" })] })] })] })] }));
    const threat = project.items[0].assets[0].threatScenarios[0];
    const parsed = parseRegisterGrid(gridOf([
      ["Item", "Asset", "Threat", "Attack path", "Threat ref"],
      ["Central compute", "Gateway ECU", "Firmware tamper", "Brand new path", project.recordRefs!.byId[threat.id]],
    ]));
    const plan = planRegisterImport(project, parsed.rows);
    expect(plan.rows[0].matchedKind).toBeNull();
    expect(plan.rows[0].creates).toEqual(["path"]);
    applyRegisterImport(project, parsed.rows);
    expect(project.items).toHaveLength(1);
    expect(project.items[0].assets[0].threatScenarios).toHaveLength(1);
    expect(threat.attackPaths.map((path) => path.title)).toEqual(["Spoof CAN frames", "Brand new path"]);
  });
});

describe("spreadsheet handoffs", () => {
  it.each(["CSV", "Excel"])("round-trips a threat without a path in %s, including older exports", (format) => {
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat({ attackPaths: [] })] })] })] }));
    const rows = buildRiskRegister(project, "max");
    const grid = format === "CSV" ? parseCsv(riskRegisterCsv(rows)) : readWorkbook(riskRegisterXlsx(rows))["Risk register"];
    expect(grid[1][3] ?? "").toBe("");
    grid[1][3] = "No attack path";
    const imported = parseRegisterGrid(grid).rows;
    expect(imported[0].path).toBeUndefined();
    const before = JSON.stringify(project);
    applyRegisterImport(project, imported);
    expect(JSON.stringify(project)).toBe(before);
    const fresh = newProject({ items: [] });
    applyRegisterImport(fresh, imported);
    expect(buildRiskRegister(fresh, "max")[0]).toMatchObject({ assessmentGap: "No attack path", risk: null });
    expect(parseRegisterGrid([["Threat", "Attack path"], ["Review", "No attack path"]]).rows[0].path).toBe("No attack path");
  });

  it("keeps a spreadsheet path unassessed on an already rated asset until all five ratings are supplied", () => {
    const project = populatedProject();
    const asset = project.items[0].assets[0];
    const threat = asset.threatScenarios[0];
    const rows = parseRegisterGrid([["Threat", "Threat ref", "Attack path"], [threat.title, project.recordRefs!.byId[threat.id], "Workshop observation"]]).rows;
    applyRegisterImport(project, rows);
    const path = threat.attackPaths[1];
    expect(attackPathRisk(asset, path, "max")).toBeNull();
    path.feasibility = { ...FEAS(2), equipment: null };
    const imported = parseProjectFile(projectPackage(project, "max"));
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.project.items[0].assets[0].threatScenarios[0].attackPaths[1].feasibility).toEqual(path.feasibility);
    expect(generateReport(project, "max")).toContain("2 | 2 | 2 | 2 | — | — | — | **Needs assessment**");
    const docx = readZipParts(generateReportDocx(project, "max")).get("word/document.xml")!;
    const wordRow = docx.split("<w:tr>").find((row) => row.includes(">Workshop observation</w:t>"))!.split("</w:tr>")[0];
    expect(Array.from(wordRow.matchAll(/<w:t[^>]*>([^<>]+)<\/w:t>/g), (match) => match[1]).slice(3, 11))
      .toEqual(["2", "2", "2", "2", "—", "—", "—", "Needs assessment"]);
    expect(attackPathRisk(asset, path, "average")).toBeNull();
    path.feasibility.equipment = 4;
    expect(attackPathRisk(asset, path, "average")).not.toBeNull();
  });

  it("previews duplicate rows once and ignores a foreign project's colliding short references", () => {
    const project = populatedProject();
    const other = populatedProject();
    other.items[0].name = "Other boundary";
    const grid = parseCsv(riskRegisterCsv(buildRiskRegister(other, "max")));
    const rows = parseRegisterGrid([...grid, grid[1]]).rows;
    const plan = planRegisterImport(project, rows);
    expect(plan.createCounts).toEqual({ item: 1, asset: 1, threat: 1, path: 1 });
    expect(plan.rows[1].creates).toEqual([]);
    applyRegisterImport(project, rows);
    expect(project.items[1].assets[0].threatScenarios[0].attackPaths).toHaveLength(1);
    expect(planRegisterImport(project, rows).createCounts).toEqual({ item: 0, asset: 0, threat: 0, path: 0 });
  });
});
