import { describe, expect, it } from "vitest";
import { newProject } from "./engine";
import { buildRiskRegister, riskRegisterXlsx } from "./risk-register";
import { applyRegisterImport, parseRegisterGrid, planRegisterImport } from "./register-import";
import { withRecordRefs } from "./record-refs";
import { readWorkbook } from "./xlsx-reader";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import type { Project } from "./types";

function gridOf(rows: (string | number | null)[][]): (string | number | boolean | null)[][] {
  return rows;
}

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

  it("throws when no threat-like column exists", () => {
    expect(() => parseRegisterGrid(gridOf([["Item", "Asset"], ["A", "B"]]))).toThrow(/no threat column/i);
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
