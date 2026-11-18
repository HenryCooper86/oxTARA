import { describe, expect, it } from "vitest";
import { buildControlsRegister, controlsRegisterCsv, controlsRegisterXlsx, deleteControlConfirmText, filterControlsRegister, matchingControlTests, type ControlsRow } from "./controls-register";
import { readZipParts, sheetCell, sheetHeaders } from "./ooxml-test-utils";
import { withRecordRefs } from "./record-refs";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat, sealTestEvidence, STRICT_RISK_MODEL } from "./__fixtures__/project";
import type { Project, TestEvidenceRecord } from "./types";

/**
 * "Bypass" (thr-high, FEAS(5)) and "Leak" (thr-low, FEAS(1)) share one damage scenario
 * (IMPACT(4)), so under the default matrix thr-high is risk 5 and thr-low is risk 2 -- two
 * distinct, non-null risks, so a control linked to both has a genuine "higher of the two" to
 * pick for `maxRisk`. `ctl-b` links only thr-high (unassessed no-op path, no attackPathIds);
 * `ctl-shared` links both, with a live attack-path id on each link; `ctl-c` is unlinked.
 */
function project() {
  const high = makeThreat({ id: "thr-high", title: "Bypass", attackPaths: [makeAttackPath({ id: "atk-1", feasibility: FEAS(5) })],
    controlLinks: [makeControlLink({ controlId: "ctl-b" }), makeControlLink({ controlId: "ctl-shared", attackPathIds: ["atk-1"] })] });
  const low = makeThreat({ id: "thr-low", title: "Leak", attackPaths: [makeAttackPath({ id: "atk-2", feasibility: FEAS(1) })],
    controlLinks: [makeControlLink({ controlId: "ctl-shared", attackPathIds: ["atk-2"] })] });
  const controls = [
    makeControl({ id: "ctl-b", title: "Audit logging" }),
    makeControl({ id: "ctl-shared", title: "Firewall", status: "implemented", owner: "Platform" }),
    makeControl({ id: "ctl-c", title: "Encrypt at rest", status: "rejected" }),
  ];
  return withRecordRefs(makeProject({ controls, items: [makeItem({ id: "itm-1", name: "Vehicle", assets: [makeAsset({ id: "ast-1", name: "Gateway", damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [high, low] })] })] }));
}

describe("controls register", () => {
  it("lists one row per control, each carrying its linked threats, ordered by status then risk", () => {
    const rows = buildControlsRegister(project(), "max");
    expect(rows.map((r) => r.id)).toEqual(["ctl-b", "ctl-shared", "ctl-c"]);

    expect(rows[0]).toMatchObject({ ref: "MT-001", status: "proposed", maxRisk: 5, linkedPaths: 0 });
    expect(rows[0].threats).toEqual([{ id: "thr-high", ref: "TS-001", title: "Bypass", assetName: "Gateway", itemName: "Vehicle", itemId: "itm-1", assetId: "ast-1", risk: 5 }]);

    // Linked from both threats: threats listed in document order, and maxRisk is the
    // higher of the two (5 from thr-high, 2 from thr-low) -- not the last one seen.
    expect(rows[1]).toMatchObject({ ref: "MT-002", status: "implemented", owner: "Platform", linkedPaths: 2, maxRisk: 5 });
    expect(rows[1].threats.map((t) => t.ref)).toEqual(["TS-001", "TS-002"]);
    expect(rows[1].threats.map((t) => t.risk)).toEqual([5, 2]);

    // Unlinked: no threats, no risk, still ordered (rejected sorts last regardless).
    expect(rows[2]).toMatchObject({ ref: "MT-003", status: "rejected", threats: [], maxRisk: null, linkedPaths: 0 });
  });

  it("counts linked attack paths only for paths the threat still has, summed across every link to the control", () => {
    const threatA = makeThreat({ id: "thr-a", attackPaths: [makeAttackPath({ id: "atk-1" })], controlLinks: [makeControlLink({ controlId: "ctl-live", attackPathIds: ["atk-1", "atk-deleted"] })] });
    const threatB = makeThreat({ id: "thr-b", attackPaths: [makeAttackPath({ id: "atk-2" })], controlLinks: [
      makeControlLink({ controlId: "ctl-live", attackPathIds: ["atk-2"] }),
      makeControlLink({ controlId: "ctl-dangling", attackPathIds: ["atk-deleted"] }),
    ] });
    const controls = [makeControl({ id: "ctl-live", title: "Firewall" }), makeControl({ id: "ctl-dangling", title: "Audit logging" })];
    const rows = buildControlsRegister(makeProject({ controls, items: [makeItem({ assets: [makeAsset({ threatScenarios: [threatA, threatB] })] })] }), "max");
    // ctl-live is linked twice (once per threat), each contributing one live path -- 2 total.
    expect(Object.fromEntries(rows.map((r) => [r.id, r.linkedPaths]))).toEqual({ "ctl-live": 2, "ctl-dangling": 0 });
  });

  it("filters by status, text, a control's own reference, or a linked threat's reference", () => {
    const rows = buildControlsRegister(project(), "max");
    expect(filterControlsRegister(rows, "", "rejected").map((r) => r.id)).toEqual(["ctl-c"]);
    expect(filterControlsRegister(rows, "platform", "all").map((r) => r.id)).toEqual(["ctl-shared"]);
    expect(filterControlsRegister(rows, "mt-1", "all").map((r) => r.id)).toEqual(["ctl-b"]);
    // ctl-b links only thr-high (TS-001); only ctl-shared also links thr-low (TS-002).
    expect(filterControlsRegister(rows, "ap2", "all").map(r => r.id)).toEqual(["ctl-shared"]);
    expect(filterControlsRegister(rows, "ts-2", "all").map((r) => r.id)).toEqual(["ctl-shared"]);
  });

  it("exports the visible rows with neutralised formulas and every linked threat reference", () => {
    const rows = buildControlsRegister(project(), "max");
    const shared = rows.find((r) => r.id === "ctl-shared")!;
    shared.owner = "=cmd()";
    const [header, first] = controlsRegisterCsv([shared]).split("\r\n");
    expect(header).toBe('"Ref","Control","Status","Owner","Threats","Highest threat risk","Linked attack paths","Evidence","Evidence records","Description","Control ID","Latest evidence ID","Tested build","Link scope"');
    expect(first).toContain(`"'=cmd()"`);
    expect(first).toContain('"TS-001; TS-002"');
    expect(first).toContain('"TS-001 · AP-001; TS-002 · AP-002"');
    expect(controlsRegisterCsv([rows[0]])).toContain('"TS-001 · Threat level"');
  });

  it("uses the project's risk model, not the default", () => {
    const threat = makeThreat({ id: "thr-1", attackPaths: [makeAttackPath({ feasibility: FEAS(1) })], controlLinks: [makeControlLink({ controlId: "ctl-1" })] });
    const controls = [makeControl({ id: "ctl-1", title: "Control" })];
    const proj = makeProject({ controls, items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [threat] })] })] });
    expect(buildControlsRegister(proj, "max")[0].maxRisk).toBe(2);
    expect(buildControlsRegister({ ...proj, riskModel: STRICT_RISK_MODEL }, "max")[0].maxRisk).toBe(5);
  });
});

describe("controls register — evidence", () => {
  function evidence(over: Partial<TestEvidenceRecord> & Pick<TestEvidenceRecord, "id" | "executedAt">): TestEvidenceRecord {
    return sealTestEvidence({
      title: `Evidence ${over.id}`, type: "integration", outcome: "passed", recordedAt: over.executedAt, recordedBy: "owner",
      componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["ctl-1"], ...over,
    });
  }

  function projectWithEvidence(records: TestEvidenceRecord[]): Project {
    const proj = makeProject({ controls: [makeControl({ id: "ctl-1", title: "Signed firmware" }), makeControl({ id: "ctl-2", title: "No evidence" })] });
    proj.continuousAssurance = { ...(proj.continuousAssurance ?? ({} as never)), testEvidence: records } as Project["continuousAssurance"];
    return proj;
  }

  it("carries each control's evidence summary, newest passing record first", () => {
    const project = projectWithEvidence([
      evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z", outcome: "failed" }),
      evidence({ id: "e2", executedAt: "2026-09-02T00:00:00.000Z", outcome: "passed", title: "Pen test" }),
    ]);
    const rows = buildControlsRegister(project, "max");
    expect(rows.find((r) => r.id === "ctl-1")?.evidence).toEqual({
      count: 2, passed: 1, failed: 1,
      latest: { id: "e2", title: "Pen test", outcome: "passed", executedAt: "2026-09-02T00:00:00.000Z" },
    });
    expect(rows.find((r) => r.id === "ctl-2")?.evidence).toEqual({ count: 0, passed: 0, failed: 0 });
  });

  it("finds a control from an earlier handoff after a newer test supersedes the result", () => {
    const project = projectWithEvidence([
      evidence({ id: "bench-17", executedAt: "2026-09-01T00:00:00Z", testedBuild: "P1 bench" }),
      evidence({ id: "release-18", executedAt: "2026-09-02T00:00:00Z", testedBuild: "R2 candidate", outcome: "failed" }),
    ]);
    const rows = buildControlsRegister(project, "max");
    for (const query of ["bench-17", " p1 BENCH "]) {
      const hits = filterControlsRegister(rows, query, "all");
      expect(hits.map(row => row.id)).toEqual(["ctl-1"]);
      expect(matchingControlTests(hits[0], query).map(test => test.id)).toEqual(["bench-17"]);
      expect(hits[0].evidence.latest?.id).toBe("release-18");
    }
    expect(filterControlsRegister(rows, "bench-17", "rejected")).toEqual([]);
  });

  it("exports the latest evidence ID and tested build with the outcome and record count", () => {
    const project = projectWithEvidence([
      evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z", outcome: "failed" }),
      evidence({ id: "e2", executedAt: "2026-09-02T00:00:00.000Z", outcome: "passed", testedBuild: "R2 candidate 7" }),
    ]);
    const row = buildControlsRegister(project, "max").find((r) => r.id === "ctl-1")!;
    const [, first] = controlsRegisterCsv([row]).split("\r\n");
    expect(first).toContain('"2 · Passed","2"');
    expect(first).toContain('"ctl-1","e2","R2 candidate 7"');
    const sheet = readZipParts(controlsRegisterXlsx([row])).get("xl/worksheets/sheet1.xml")!;
    expect(sheetCell(sheet, "L2").text).toBe("e2");
    expect(sheetCell(sheet, "M2").text).toBe("R2 candidate 7");
  });
});

describe("deleteControlConfirmText", () => {
  function row(over: Partial<ControlsRow> = {}): ControlsRow {
    return {
      id: "ctl-1", ref: "MT-001", title: "Firewall", status: "implemented", owner: "", description: "",
      threats: [], maxRisk: null, linkedPaths: 0, tests: [], evidence: { count: 0, passed: 0, failed: 0 },
      target: { kind: "control", id: "ctl-1", label: "Firewall", context: "Unlinked", view: "tara", ref: "MT-001" },
      ...over,
    };
  }
  const threat = { id: "t1", ref: "TS-001", title: "Bypass", assetName: "Gateway", itemName: "Vehicle", itemId: "itm-1", assetId: "ast-1", risk: null };

  it("returns null for an unlinked control with no sealed evidence -- nothing to confirm", () => {
    expect(deleteControlConfirmText(row(), 0)).toBeNull();
  });

  it("names only the linked threats when there is no sealed evidence", () => {
    expect(deleteControlConfirmText(row({ threats: [threat] }), 0))
      .toBe("Delete MT-001 Firewall? It will be unlinked from 1 threat scenario: TS-001.");
  });

  it("names only the sealed evidence when the control is unlinked", () => {
    expect(deleteControlConfirmText(row(), 3))
      .toBe("Delete MT-001 Firewall? 3 sealed evidence records will no longer be attributed to it.");
  });

  it("names both the threats and the sealed evidence when a delete would orphan both", () => {
    expect(deleteControlConfirmText(row({ threats: [threat] }), 1))
      .toBe("Delete MT-001 Firewall? It will be unlinked from 1 threat scenario: TS-001 and 1 sealed evidence record will no longer be attributed to it.");
  });
});

describe("controlsRegisterXlsx", () => {
  const rows = buildControlsRegister(project(), "max");
  const sheet = readZipParts(controlsRegisterXlsx(rows)).get("xl/worksheets/sheet1.xml")!;

  it("keeps the CSV's headers and row count", () => {
    const csvHeaders = controlsRegisterCsv(rows).split("\r\n")[0].split(",").map((cell) => cell.replace(/^"|"$/g, ""));
    expect(sheetHeaders(sheet)).toEqual(csvHeaders);
    expect(sheet.match(/<row r="/g)?.length).toBe(rows.length + 1);
  });

  it("writes risk, linked-path and evidence-record counts as numbers", () => {
    // Register order: ctl-b (proposed, risk 5), ctl-shared (implemented, risk 5), ctl-c (rejected, unassessed).
    const shared = rows.findIndex((row) => row.id === "ctl-shared") + 2;
    expect(sheetCell(sheet, `F${shared}`)).toMatchObject({ number: 5 });
    expect(sheetCell(sheet, `G${shared}`)).toMatchObject({ number: 2 });
    expect(sheetCell(sheet, `I${shared}`)).toMatchObject({ number: 0 });
    const unlinked = rows.findIndex((row) => row.id === "ctl-c") + 2;
    expect(sheetCell(sheet, `F${unlinked}`)).toMatchObject({ text: "Unassessed" });
  });

  it("carries the same status, owner and threats text as the CSV", () => {
    const shared = rows.findIndex((row) => row.id === "ctl-shared") + 2;
    expect(sheetCell(sheet, `C${shared}`).text).toBe("Implemented");
    expect(sheetCell(sheet, `D${shared}`).text).toBe("Platform");
    expect(sheetCell(sheet, `E${shared}`).text).toBe("TS-001; TS-002");
    expect(sheetCell(sheet, `N${shared}`).text).toBe("TS-001 · AP-001; TS-002 · AP-002");
  });
});
