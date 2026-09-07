import { describe, expect, it } from "vitest";
import { buildControlsRegister, controlsRegisterCsv, filterControlsRegister } from "./controls-register";
import { withRecordRefs } from "./record-refs";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeMitigation, makeProject, makeThreat } from "./__fixtures__/project";
import type { RiskModel } from "./types";

/** From the risk model brief: FEAS(1)/impact-5 is risk 2 (acceptable) by default, risk 5 under this. */
const STRICT_MODEL: RiskModel = {
  matrix: [[1, 2, 3, 4, 5], [2, 2, 3, 4, 5], [3, 3, 3, 4, 5], [4, 4, 4, 4, 5], [5, 5, 5, 5, 5]],
  acceptableMax: 1,
};

function project() {
  const high = makeThreat({ id: "thr-high", title: "Bypass", attackPaths: [makeAttackPath({ id: "atk-1", feasibility: FEAS(5) })],
    mitigations: [makeMitigation({ id: "mit-a", title: "Firewall", status: "implemented", owner: "Platform", attackPathIds: ["atk-1"] }), makeMitigation({ id: "mit-b", title: "Audit logging" })] });
  const low = makeThreat({ id: "thr-low", title: "Leak", mitigations: [makeMitigation({ id: "mit-c", title: "Encrypt at rest", status: "rejected" })] });
  return withRecordRefs(makeProject({ items: [makeItem({ id: "itm-1", name: "Vehicle", assets: [makeAsset({ id: "ast-1", name: "Gateway", damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [high, low] })] })] }));
}

describe("controls register", () => {
  it("lists every mitigation with its references, ordered by status then risk", () => {
    const rows = buildControlsRegister(project(), "max");
    expect(rows.map((r) => r.id)).toEqual(["mit-b", "mit-a", "mit-c"]);
    // `itemId`/`assetId` pinned too: the register's row is what the search-result
    // navigation opens, and it can only reach the right editor if the target carries
    // the whole path down to the mitigation, not just its own id.
    expect(rows[1]).toMatchObject({ ref: "MT-001", threatRef: "TS-001", status: "implemented", owner: "Platform", linkedPaths: 1, assetName: "Gateway", risk: 5, target: { kind: "mitigation", id: "mit-a", threatId: "thr-high", itemId: "itm-1", assetId: "ast-1" } });
  });
  it("counts only links to attack paths the threat still has", () => {
    const threat = makeThreat({ id: "thr-1", attackPaths: [makeAttackPath({ id: "atk-1" })], mitigations: [
      makeMitigation({ id: "mit-live", title: "Firewall", attackPathIds: ["atk-1", "atk-deleted"] }),
      makeMitigation({ id: "mit-dangling", title: "Audit logging", attackPathIds: ["atk-deleted"] }),
    ] });
    const rows = buildControlsRegister(makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] }), "max");
    expect(Object.fromEntries(rows.map((r) => [r.id, r.linkedPaths]))).toEqual({ "mit-live": 1, "mit-dangling": 0 });
  });
  it("filters by status and by text or reference", () => {
    const rows = buildControlsRegister(project(), "max");
    expect(filterControlsRegister(rows, "", "rejected").map((r) => r.id)).toEqual(["mit-c"]);
    expect(filterControlsRegister(rows, "platform", "all").map((r) => r.id)).toEqual(["mit-a"]);
    expect(filterControlsRegister(rows, "mt-2", "all").map((r) => r.id)).toEqual(["mit-b"]);
  });
  it("exports the visible rows with neutralised formulas", () => {
    const rows = buildControlsRegister(project(), "max");
    rows[0].owner = "=cmd()";
    const [header, first] = controlsRegisterCsv([rows[0]]).split("\r\n");
    expect(header).toBe('"Ref","Mitigation","Status","Owner","Threat ref","Threat","Asset","Item","Threat risk","Linked attack paths","Description","Mitigation ID","Threat ID"');
    expect(first).toContain(`"'=cmd()"`);
  });

  it("uses the project's risk model, not the default", () => {
    const threat = makeThreat({ id: "thr-1", attackPaths: [makeAttackPath({ feasibility: FEAS(1) })], mitigations: [makeMitigation({ title: "Control" })] });
    const proj = makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [threat] })] })] });
    expect(buildControlsRegister(proj, "max")[0].risk).toBe(2);
    expect(buildControlsRegister({ ...proj, riskModel: STRICT_MODEL }, "max")[0].risk).toBe(5);
  });
});
