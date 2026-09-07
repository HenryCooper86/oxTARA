import { describe, expect, it } from "vitest";
import { buildControlsRegister, controlsRegisterCsv, filterControlsRegister } from "./controls-register";
import { withRecordRefs } from "./record-refs";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeMitigation, makeProject, makeThreat } from "./__fixtures__/project";

function project() {
  const high = makeThreat({ id: "thr-high", title: "Bypass", attackPaths: [makeAttackPath({ id: "atk-1", feasibility: FEAS(5) })],
    mitigations: [makeMitigation({ id: "mit-a", title: "Firewall", status: "implemented", owner: "Platform", attackPathIds: ["atk-1"] }), makeMitigation({ id: "mit-b", title: "Audit logging" })] });
  const low = makeThreat({ id: "thr-low", title: "Leak", mitigations: [makeMitigation({ id: "mit-c", title: "Encrypt at rest", status: "rejected" })] });
  return withRecordRefs(makeProject({ items: [makeItem({ name: "Vehicle", assets: [makeAsset({ name: "Gateway", damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [high, low] })] })] }));
}

describe("controls register", () => {
  it("lists every mitigation with its references, ordered by status then risk", () => {
    const rows = buildControlsRegister(project(), "max");
    expect(rows.map((r) => r.id)).toEqual(["mit-b", "mit-a", "mit-c"]);
    expect(rows[1]).toMatchObject({ ref: "MT-001", threatRef: "TS-001", status: "implemented", owner: "Platform", linkedPaths: 1, assetName: "Gateway", risk: 5, target: { kind: "mitigation", id: "mit-a", threatId: "thr-high" } });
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
});
