import { describe, expect, it } from "vitest";
import { formatRecordRef, parseRecordRefQuery, recordRef, recordRefMatches, withRecordRefs } from "./record-refs";
import { makeAsset, makeAttackPath, makeControl, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import { ensureProjectControls } from "./controls";
import type { Project, ThreatScenario } from "./types";

/** A threat carrying a legacy per-threat `mitigations` array -- the pre-registry storage
 *  shape, forced past `ThreatScenario`'s own type (which no longer has the field) to
 *  exercise `ensureProjectControls`'s migration path directly. */
function legacyThreat(over: Partial<ThreatScenario>, mitigations: unknown[]): ThreatScenario {
  return { ...makeThreat(over), mitigations } as unknown as ThreatScenario;
}

function twoAssetProject(): Project {
  const pathA = makeAttackPath({ id: "atk-a" });
  const pathB = makeAttackPath({ id: "atk-b" });
  const threat = makeThreat({ id: "thr-1", attackPaths: [pathA, pathB] });
  const damage = makeDamage({ id: "dmg-1" });
  const first = makeAsset({ id: "ast-1", damageScenarios: [damage], threatScenarios: [threat] });
  const second = makeAsset({ id: "ast-2", damageScenarios: [makeDamage({ id: "dmg-2" })] });
  return makeProject({ items: [makeItem({ id: "itm-1", assets: [first, second] })] });
}

describe("withRecordRefs", () => {
  it("assigns references in document order with three-digit padding", () => {
    const project = withRecordRefs(twoAssetProject());
    expect(project.recordRefs?.byId).toEqual({
      "itm-1": "IT-001", "ast-1": "AS-001", "dmg-1": "DS-001", "thr-1": "TS-001", "atk-a": "AP-001", "atk-b": "AP-002",
      "ast-2": "AS-002", "dmg-2": "DS-002",
    });
    expect(project.recordRefs?.next).toEqual({ IT: 2, AS: 3, DS: 3, TS: 2, AP: 3, MT: 1 });
  });

  it("is idempotent and returns the same object when nothing changed", () => {
    const once = withRecordRefs(twoAssetProject());
    expect(withRecordRefs(once)).toBe(once);
  });

  it("does not mutate its input", () => {
    const input = twoAssetProject();
    const before = JSON.stringify(input);
    withRecordRefs(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("never reuses a number after deletion and never changes an assigned reference", () => {
    const project = withRecordRefs(twoAssetProject());
    const threat = project.items[0].assets[0].threatScenarios[0];
    threat.attackPaths = [threat.attackPaths[1]]; // delete atk-a (AP-001)
    const pruned = withRecordRefs(project);
    expect(pruned.recordRefs?.byId["atk-a"]).toBeUndefined();
    expect(pruned.recordRefs?.byId["atk-b"]).toBe("AP-002");
    threat.attackPaths.push(makeAttackPath({ id: "atk-c" }));
    expect(withRecordRefs(pruned).recordRefs?.byId["atk-c"]).toBe("AP-003");
  });

  it("assigns only the missing references when a partial map exists", () => {
    const project = withRecordRefs(twoAssetProject());
    project.items[0].assets[1].threatScenarios.push(makeThreat({ id: "thr-2" }));
    const next = withRecordRefs(project);
    expect(next.recordRefs?.byId["thr-2"]).toBe("TS-002");
    expect(next.recordRefs?.byId["thr-1"]).toBe("TS-001");
  });

  it("tolerates a legacy map missing a prefix counter", () => {
    const project = withRecordRefs(twoAssetProject());
    const legacy = { ...project, recordRefs: { schemaVersion: 1 as const, next: { IT: 2, AS: 3, DS: 3, TS: 2 } as never, byId: { ...project.recordRefs!.byId } } };
    delete (legacy.recordRefs.byId as Record<string, string>)["atk-a"];
    const repaired = withRecordRefs(legacy);
    expect(repaired.recordRefs?.byId["atk-a"]).toBe("AP-001");
    expect(repaired.recordRefs?.next.AP).toBe(2);
  });

  it("reassigns an entry that wrongly holds another prefix's reference", () => {
    const project = withRecordRefs(twoAssetProject());
    const mismatched = {
      ...project,
      recordRefs: { ...project.recordRefs!, byId: { ...project.recordRefs!.byId, "thr-1": "AP-001" } },
    };
    const repaired = withRecordRefs(mismatched);
    expect(repaired.recordRefs?.byId["thr-1"]).toBe("TS-002");
    expect(repaired.recordRefs?.next.AP).toBe(3); // untouched: the wrong entry never consumed an AP number
  });

  it("covers every record of the pre-phase-3 fixture deterministically", () => {
    // Migrated first, exactly as store.tsx's ensureProtectedProjectState does: the
    // fixture's mitigations are still legacy strings, and a string has no id to number --
    // ensureProjectControls alone folds them into the registry. Both halves start from the
    // SAME migrated project so the comparison is about reference assignment being
    // deterministic, not about the migration's generated ids.
    const fixture = ensureProjectControls(JSON.parse(JSON.stringify(prePhase3Fixture)) as Project);
    const a = withRecordRefs(structuredClone(fixture));
    const b = withRecordRefs(structuredClone(fixture));
    expect(a.recordRefs).toEqual(b.recordRefs);
    for (const item of a.items) {
      expect(recordRef(a, item.id)).toMatch(/^IT-\d{3}$/);
      for (const asset of item.assets) {
        expect(recordRef(a, asset.id)).toMatch(/^AS-\d{3}$/);
        for (const damage of asset.damageScenarios) expect(recordRef(a, damage.id)).toMatch(/^DS-\d{3}$/);
        for (const threat of asset.threatScenarios) {
          expect(recordRef(a, threat.id)).toMatch(/^TS-\d{3}$/);
          for (const path of threat.attackPaths) expect(recordRef(a, path.id)).toMatch(/^AP-\d{3}$/);
        }
      }
    }
    // Controls are project-wide now, not per-threat -- checked once here rather than
    // inside the item-tree walk above.
    for (const control of a.controls) expect(recordRef(a, control.id)).toMatch(/^MT-\d{3}$/);
    expect(new Set(Object.values(a.recordRefs!.byId)).size).toBe(Object.keys(a.recordRefs!.byId).length);
  });
});

describe("recordRef and formatting", () => {
  it("returns undefined for an unknown id or a project without the map", () => {
    expect(recordRef(twoAssetProject(), "itm-1")).toBeUndefined();
    expect(recordRef(null, "itm-1")).toBeUndefined();
    expect(recordRef(withRecordRefs(twoAssetProject()), "nope")).toBeUndefined();
  });

  it("pads to three digits and grows beyond 999", () => {
    expect(formatRecordRef("AP", 7)).toBe("AP-007");
    expect(formatRecordRef("DS", 1234)).toBe("DS-1234");
  });
});

describe("parseRecordRefQuery", () => {
  it("recognises a prefix followed by a hyphen or digits, case-insensitively", () => {
    expect(parseRecordRefQuery("AP-7")).toBe("AP-7");
    expect(parseRecordRefQuery("ap7")).toBe("AP-7");
    expect(parseRecordRefQuery("ds-")).toBe("DS-");
    expect(parseRecordRefQuery(" ts-012 ")).toBe("TS-012");
  });

  it("rejects bare words, unknown prefixes and ordinary text", () => {
    expect(parseRecordRefQuery("ap")).toBeNull();
    expect(parseRecordRefQuery("xx-1")).toBeNull();
    expect(parseRecordRefQuery("gateway")).toBeNull();
    expect(parseRecordRefQuery("")).toBeNull();
  });
});

describe("recordRefMatches", () => {
  it("matches on prefix and leading digits ignoring zero padding", () => {
    expect(recordRefMatches("AP-007", "AP-7")).toBe(true);
    expect(recordRefMatches("AP-070", "AP-7")).toBe(true);
    expect(recordRefMatches("AP-007", "AP-007")).toBe(true);
    expect(recordRefMatches("AP-017", "AP-7")).toBe(false);
    expect(recordRefMatches("AP-007", "AP-")).toBe(true);
    expect(recordRefMatches("DS-007", "AP-7")).toBe(false);
  });
});

describe("registry control references", () => {
  it("numbers registry controls MT after the item tree, in document order", () => {
    const project = withRecordRefs(makeProject({ controls: [makeControl({ id: "c1" }), makeControl({ id: "c2" })] }));
    expect(project.recordRefs!.byId.c1).toBe("MT-001");
    expect(project.recordRefs!.byId.c2).toBe("MT-002");
  });

  it("repairs a legacy map that predates the MT counter", () => {
    const project = withRecordRefs(makeProject({ controls: [makeControl({ id: "ctl-1" })], items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1" })] })] }));
    const legacy = { ...project, recordRefs: { schemaVersion: 1 as const, next: { IT: 2, AS: 2, DS: 1, TS: 1, AP: 1 } as never, byId: { "itm-1": "IT-001", "ast-1": "AS-001" } } };
    expect(withRecordRefs(legacy).recordRefs?.byId["ctl-1"]).toBe("MT-001");
  });

  // A baseline sealed before the registry existed still holds legacy per-threat mitigation
  // records (`legacyThreat` forges that shape) with their own recordRefs entries -- the
  // migration must keep the survivor's reference and retire the merged-away one's.
  it("keeps a migrated control's number and retires the merged-away one", () => {
    const project = makeProject({
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [
        legacyThreat({ id: "t1" }, [{ id: "m1", title: "Same", status: "proposed" }]),
        legacyThreat({ id: "t2" }, [{ id: "m2", title: "same", status: "proposed" }]),
      ] })] })],
    });
    project.recordRefs = { schemaVersion: 1, next: { IT: 1, AS: 1, DS: 1, TS: 3, AP: 1, MT: 3 }, byId: { "m1": "MT-001", "m2": "MT-002" } };
    const migrated = withRecordRefs(ensureProjectControls(project));
    expect(migrated.recordRefs!.byId.m1).toBe("MT-001");
    expect(migrated.recordRefs!.byId.m2).toBeUndefined();
    expect(migrated.recordRefs!.next.MT).toBe(3);
  });
});
