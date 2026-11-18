import { describe, expect, it } from "vitest";
import {
  activeControls, controlsOf, controlUsage, createControlByTitle, deleteControl, ensureProjectControls, findControlByTitle, isImplemented,
  linkControlsByTitle, linkControlToThreat, linkedAttackPathIds, matchControls, mergeControlLinks, mergeControls, mergedStatus, newControl, pruneControlLinks,
  resolvePendingControls, unlinkControl,
} from "./controls";
import { makeAsset, makeAttackPath, makeControl, makeControlLink, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import type { AiEvidenceRecord, Project, ThreatScenario } from "./types";

/** A threat carrying a legacy per-threat `mitigations` array -- the pre-registry storage
 *  shape (bare strings or partial record objects), forced past `ThreatScenario`'s own type
 *  (which no longer has the field) to exercise `ensureProjectControls`'s migration path
 *  directly. `mitigations` is deliberately `unknown[]`: an import file is arbitrary JSON. */
function legacyThreat(over: Partial<ThreatScenario>, mitigations: unknown[]): ThreatScenario {
  return { ...makeThreat(over), mitigations } as unknown as ThreatScenario;
}

function twoThreatProject(): Project {
  // T1 has A (planned, owner Ada, description first-desc, linked to p1) and B;
  // T2 has A again (implemented, owner Grace, description HSM-backed) and C (rejected).
  // Both A records set BOTH owner and description so the merge test can pin "first
  // non-empty wins" for each field independently of which field happens to be set.
  const p1 = makeAttackPath({ id: "p1" });
  const t1 = legacyThreat({ id: "t1", attackPaths: [p1] }, [
    { id: "m-a1", title: "Signed firmware", status: "planned", owner: "Ada", description: "first-desc", attackPathIds: ["p1", "gone"] },
    { id: "m-b", title: "Secure boot", status: "proposed" },
  ]);
  const t2 = legacyThreat({ id: "t2" }, [
    { id: "m-a2", title: "signed firmware ", status: "implemented", owner: "Grace", description: "HSM-backed" },
    { id: "m-c", title: "Debug lock", status: "rejected" },
  ]);
  const evidence: AiEvidenceRecord = {
    id: "ev-1", createdAt: "2026-01-01T00:00:00.000Z", generationKind: "mitigations", actionLabel: "x", source: "built-in",
    provider: { id: "built-in", label: "Built-in", model: "n/a" } as unknown as AiEvidenceRecord["provider"],
    context: { itemId: "i", assetId: "a", threatId: "t2" } as AiEvidenceRecord["context"], promptVersion: "1", output: [], outputFingerprint: "f",
    assurance: {} as AiEvidenceRecord["assurance"], durationMs: 0, decision: { status: "pending" } as AiEvidenceRecord["decision"],
    linkedEntities: [{ kind: "mitigation", id: "m-a2", parentId: "t2", label: "signed firmware ", snapshotFingerprint: "s" }],
  };
  const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [t1, t2] })] })], aiEvidence: [evidence] });
  delete (project as { controls?: unknown }).controls;
  project.recordRefs = { schemaVersion: 1, next: { IT: 2, AS: 2, DS: 1, TS: 3, AP: 2, MT: 5 }, byId: { "m-a1": "MT-001", "m-b": "MT-002", "m-a2": "MT-003", "m-c": "MT-004" } };
  return project;
}

describe("mergedStatus", () => {
  it("keeps the least advanced non-rejected status and rejects only when all are rejected", () => {
    expect(mergedStatus(["implemented", "planned"])).toBe("planned");
    expect(mergedStatus(["verified", "rejected"])).toBe("verified");
    expect(mergedStatus(["rejected", "rejected"])).toBe("rejected");
    expect(mergedStatus([])).toBe("proposed");
  });
});

describe("ensureProjectControls", () => {
  it("turns every mitigation into a registry control and a link, merging exact-title duplicates", () => {
    const migrated = ensureProjectControls(twoThreatProject());
    expect(migrated.controls!.map((c) => c.id)).toEqual(["m-a1", "m-b", "m-c"]);
    const a = migrated.controls!.find((c) => c.id === "m-a1")!;
    // Both m-a1 and m-a2 set owner AND description; the survivor must keep m-a1's (the
    // FIRST record's) values, not m-a2's later ones — a mutation to "last non-empty wins"
    // would flip these to "Grace" / "HSM-backed" and this assertion would catch it.
    expect(a).toMatchObject({ title: "Signed firmware", status: "planned", owner: "Ada", description: "first-desc" });
    const [t1, t2] = migrated.items[0].assets[0].threatScenarios;
    expect(t1.controlLinks).toEqual([{ controlId: "m-a1", attackPathIds: ["p1"] }, { controlId: "m-b" }]);
    expect(t2.controlLinks).toEqual([{ controlId: "m-a1" }, { controlId: "m-c" }]);
    expect("mitigations" in t1).toBe(false);
  });
  it("fills a gap from a later duplicate but never lets a later value override an earlier one", () => {
    const t1 = legacyThreat({ id: "g1" }, [{ id: "g-1", title: "Gapped", owner: "Keep-me" }]);
    const t2 = legacyThreat({ id: "g2" }, [{ id: "g-2", title: "gapped", owner: "Ignore-me", description: "Fill-me-in" }]);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [t1, t2] })] })] });
    delete (project as { controls?: unknown }).controls;
    const merged = ensureProjectControls(project).controls!.find((c) => c.id === "g-1")!;
    expect(merged.owner).toBe("Keep-me"); // both set it: first wins
    expect(merged.description).toBe("Fill-me-in"); // only the later one set it: gap filled
  });
  it("remaps evidence references and retires the merged id's reference number", () => {
    const migrated = ensureProjectControls(twoThreatProject());
    expect(migrated.aiEvidence![0].linkedEntities[0].id).toBe("m-a1");
    expect(migrated.recordRefs!.byId).toEqual({ "m-a1": "MT-001", "m-b": "MT-002", "m-c": "MT-004" });
    expect(migrated.recordRefs!.next.MT).toBe(5);
  });
  it("returns the same object when the project is already clean", () => {
    const clean = makeProject({ controls: [makeControl({ id: "c1" })], items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat({ controlLinks: [makeControlLink({ controlId: "c1" })] })] })] })] });
    expect(ensureProjectControls(clean)).toBe(clean);
  });
  it("repairs exhausted scopes on load without promoting or deleting the registered control", () => {
    const threat = makeThreat({ attackPaths: [makeAttackPath({ id: "live" })], controlLinks: [
      { controlId: "orphaned", attackPathIds: ["retired"] },
      { controlId: "partial", attackPathIds: ["live", "retired"] },
      { controlId: "whole", attackPathIds: [] },
    ] });
    const project = makeProject({ controls: ["orphaned", "partial", "whole"].map(id => makeControl({ id })),
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const repaired = ensureProjectControls(project);
    expect(repaired.controls).toEqual(project.controls);
    expect(repaired.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([
      { controlId: "partial", attackPathIds: ["live"] }, { controlId: "whole" },
    ]);
    expect(ensureProjectControls(repaired)).toBe(repaired);
  });

  it("preserves a whole-threat legacy use alongside a path-scoped use of the same control", () => {
    const threat = legacyThreat({ attackPaths: [makeAttackPath({ id: "p1" })] }, [
      { id: "scoped", title: "Sign-off", attackPathIds: ["p1"] }, { id: "whole", title: "Sign-off" },
    ]);
    const repaired = ensureProjectControls(makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] }));
    expect(repaired.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: "scoped" }]);
  });

  it("adds an empty registry to a project without one and repairs dangling or duplicate links", () => {
    const threat = makeThreat({ attackPaths: [makeAttackPath({ id: "p1" })], controlLinks: [{ controlId: "missing" }, { controlId: "c1", attackPathIds: ["p1", "gone"] }, { controlId: "c1" }] });
    const project = makeProject({ controls: [makeControl({ id: "c1" }), { id: "c2", title: "Odd", status: "nope" } as never], items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const migrated = ensureProjectControls(project);
    expect(migrated.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: "c1", attackPathIds: ["p1"] }]);
    expect(migrated.controls!.find((c) => c.id === "c2")!.status).toBe("proposed");
    const bare = makeProject(); delete (bare as { controls?: unknown }).controls;
    expect(ensureProjectControls(bare).controls).toEqual([]);
  });
  it("carries a control's mergedIds through the repair pass -- a merge survives a save/reload round trip", () => {
    const project = makeProject({ controls: [makeControl({ id: "a", title: "A", mergedIds: ["b"] })], items: [] });
    const migrated = ensureProjectControls(project);
    expect(migrated.controls![0].mergedIds).toEqual(["b"]);
  });
  it("does not mutate its input", () => {
    const input = twoThreatProject();
    const snapshot = JSON.stringify(input);
    ensureProjectControls(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
  it("mints a fresh id when a legacy record's id collides with an existing registry control's id", () => {
    const threat = legacyThreat({ id: "t" }, [{ id: "c1", title: "Renamed away" }]);
    const project = makeProject({ controls: [makeControl({ id: "c1", title: "Registry title" })], items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const migrated = ensureProjectControls(project);
    const ids = migrated.controls!.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length); // no duplicate ids in the registry
    expect(ids).toContain("c1");
    const renamed = migrated.controls!.find((c) => c.title === "Renamed away")!;
    expect(renamed.id).not.toBe("c1");
    expect(migrated.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: renamed.id }]);
  });
  it("drops a blank-title legacy record and retires its reference too", () => {
    const threat = legacyThreat({ id: "t" }, [
      { id: "blank-1", title: "   ", status: "proposed" },
      { id: "m-x", title: "Kept", status: "proposed" },
    ]);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    delete (project as { controls?: unknown }).controls;
    project.recordRefs = { schemaVersion: 1, next: { IT: 1, AS: 1, DS: 1, TS: 1, AP: 1, MT: 2 }, byId: { "blank-1": "MT-001", "m-x": "MT-002" } };
    const migrated = ensureProjectControls(project);
    expect(migrated.recordRefs!.byId).toEqual({ "m-x": "MT-002" });
  });
  it("unions attackPathIds across same-title legacy records within one threat before pruning", () => {
    const p1 = makeAttackPath({ id: "p1" });
    const p2 = makeAttackPath({ id: "p2" });
    const threat = legacyThreat({ id: "t", attackPaths: [p1, p2] }, [
      { id: "u-1", title: "Union me", attackPathIds: ["p1", "gone"] },
      { id: "u-2", title: "union me", attackPathIds: ["p2"] },
    ]);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    delete (project as { controls?: unknown }).controls;
    const migrated = ensureProjectControls(project);
    expect(migrated.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: "u-1", attackPathIds: ["p1", "p2"] }]);
  });
  it("merges a legacy title into the FIRST of two same-titled registry controls, matching findControlByTitle", () => {
    const dup1 = makeControl({ id: "dup-1", title: "Shared title" });
    const dup2 = makeControl({ id: "dup-2", title: "Shared title" });
    const threat = legacyThreat({ id: "t" }, [{ id: "legacy-1", title: "shared TITLE" }]);
    const project = makeProject({ controls: [dup1, dup2], items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const migrated = ensureProjectControls(project);
    expect(migrated.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: "dup-1" }]);
    expect(findControlByTitle(migrated, "Shared title")!.id).toBe("dup-1");
  });

  // Moved from mitigations.test.ts (deleted with mitigations.ts): the cases specific to the
  // registry migration's own legacy-input handling, now exercised directly against
  // ensureProjectControls instead of a since-retired ensureProjectMitigations pre-pass.
  it("wraps a legacy string mitigation into a proposed control with a link, alongside a sibling record", () => {
    const threat = legacyThreat({ id: "t1" }, ["Signed updates", { id: "m1", title: "Secure boot", owner: 7 }]);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    delete (project as { controls?: unknown }).controls;
    const migrated = ensureProjectControls(project);
    expect(migrated.controls!.map((c) => ({ title: c.title, status: c.status, owner: c.owner }))).toEqual([
      { title: "Signed updates", status: "proposed", owner: undefined },
      { title: "Secure boot", status: "proposed", owner: undefined }, // owner: 7 is wrong-typed -- dropped
    ]);
    const links = migrated.items[0].assets[0].threatScenarios[0].controlLinks;
    expect(links.map((l) => l.controlId)).toEqual(migrated.controls!.map((c) => c.id));
    expect(new Set(migrated.controls!.map((c) => c.id)).size).toBe(2);
  });

  it("strips even an empty mitigations key -- a threat is unclean whenever the key exists at all", () => {
    const threat = legacyThreat({ id: "t1" }, []);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    delete (project as { controls?: unknown }).controls;
    const migrated = ensureProjectControls(project);
    const migratedThreat = migrated.items[0].assets[0].threatScenarios[0];
    expect(migratedThreat.controlLinks).toEqual([]);
    expect("mitigations" in migratedThreat).toBe(false);
  });

  it("defaults a legacy record's missing status to proposed", () => {
    const threat = legacyThreat({ id: "t1" }, [{ id: "m1", title: "Secure boot" }]);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    delete (project as { controls?: unknown }).controls;
    expect(ensureProjectControls(project).controls![0].status).toBe("proposed");
  });

  it("does not mutate its input when migrating legacy string and record mitigations", () => {
    const threat = legacyThreat({ id: "t1" }, ["Signed updates", { id: "m1", title: "Secure boot" }]);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    delete (project as { controls?: unknown }).controls;
    const snapshot = JSON.stringify(project);
    ensureProjectControls(project);
    expect(JSON.stringify(project)).toBe(snapshot);
  });

  // A bare string carries no id of its own, so it used to mint a fresh uid("ctl") on
  // every migration -- fine for a single in-place migration, but it means migrating the
  // SAME on-disk project twice (once to seal a baseline, once more for the live project
  // that gets persisted) produces two different ids for what is obviously the same
  // control, which reads as "control removed, control added" when nothing changed.
  it("mints the same id for a bare-string legacy mitigation across independent migrations of the same project (deterministic per threat + title)", () => {
    const threat = legacyThreat({ id: "t1" }, ["Signed updates"]);
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    delete (project as { controls?: unknown }).controls;
    const first = ensureProjectControls(structuredClone(project)).controls![0].id;
    const second = ensureProjectControls(structuredClone(project)).controls![0].id;
    expect(first).toBe(second);
    expect(first.startsWith("ctl_")).toBe(true);
  });

  it("mints different deterministic ids for the same title under different threats, and for different titles under the same threat", () => {
    const threatA = legacyThreat({ id: "t-a" }, ["Signed updates"]);
    const threatB = legacyThreat({ id: "t-b" }, ["Signed updates"]);
    const projectA = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threatA] })] })] });
    const projectB = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threatB] })] })] });
    delete (projectA as { controls?: unknown }).controls;
    delete (projectB as { controls?: unknown }).controls;
    const idOnA = ensureProjectControls(projectA).controls![0].id;
    const idOnB = ensureProjectControls(projectB).controls![0].id;
    expect(idOnA).not.toBe(idOnB);
  });
});

describe("resolver and producers", () => {
  it("resolves links in order, skipping controls that no longer exist, and filters rejected ones", () => {
    const project = makeProject({ controls: [makeControl({ id: "c1" }), makeControl({ id: "c2", status: "rejected" })] });
    const threat = makeThreat({ controlLinks: [{ controlId: "c2" }, { controlId: "gone" }, { controlId: "c1" }] });
    expect(controlsOf(project, threat).map((r) => r.control.id)).toEqual(["c2", "c1"]);
    expect(activeControls(project, threat).map((r) => r.control.id)).toEqual(["c1"]);
    expect(isImplemented(makeControl({ status: "verified" }))).toBe(true);
  });
  it("keeps only linked ids that still name an attack path of the threat", () => {
    const threat = makeThreat({ attackPaths: [makeAttackPath({ id: "p1" })] });
    expect(linkedAttackPathIds(threat, { controlId: "c", attackPathIds: ["p1", "gone"] })).toEqual(["p1"]);
    expect(linkedAttackPathIds(threat, { controlId: "c" })).toEqual([]);
  });
  it("links by title, reusing a registry control anywhere in the project and creating the rest once", () => {
    const project = makeProject({ controls: [makeControl({ id: "c1", title: "Secure boot" })] });
    const threat = makeThreat({ id: "t" });
    const added = linkControlsByTitle(project, threat, [" secure BOOT", "Fuzzing", "", "fuzzing"]);
    expect(added.map((c) => c.title)).toEqual(["Secure boot", "Fuzzing"]);
    expect(project.controls!.length).toBe(2);
    expect(threat.controlLinks!.map((l) => l.controlId)).toEqual(["c1", project.controls![1].id]);
    expect(linkControlsByTitle(project, threat, ["Secure boot"])).toEqual([]);
    expect(findControlByTitle(project, "FUZZING")!.id).toBe(project.controls![1].id);
  });
  it("resolves staged titles into links and drops the transient field; same object when nothing is staged", () => {
    const staged = makeThreat({ id: "t", pendingControlTitles: ["Secure boot"] });
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [staged] })] })] });
    const resolved = resolvePendingControls(project);
    const threat = resolved.items[0].assets[0].threatScenarios[0];
    expect(threat.pendingControlTitles).toBeUndefined();
    expect(threat.controlLinks).toEqual([{ controlId: resolved.controls![0].id }]);
    expect(resolved.controls![0].title).toBe("Secure boot");
    expect(resolvePendingControls(resolved)).toBe(resolved);
    expect(project.items[0].assets[0].threatScenarios[0].pendingControlTitles).toEqual(["Secure boot"]);
  });
  it("reports which threats use each control", () => {
    const project = makeProject({ controls: [makeControl({ id: "c1" }), makeControl({ id: "c2" })], items: [makeItem({ assets: [makeAsset({ threatScenarios: [
      makeThreat({ id: "t1", controlLinks: [{ controlId: "c1" }] }), makeThreat({ id: "t2", controlLinks: [{ controlId: "c1" }] }),
    ] })] })] });
    expect(controlUsage(project).get("c1")!.threatIds).toEqual(["t1", "t2"]);
    expect(controlUsage(project).get("c2")!.threatIds).toEqual([]);
  });
  it("creates proposed controls with a generated id", () => {
    const control = newControl({ title: "X" });
    expect(control).toMatchObject({ title: "X", status: "proposed" });
    expect(control.id.startsWith("ctl_")).toBe(true);
  });
});

describe("link maintenance", () => {
  it("preserves an existing scope and rejects a selection containing a removed path", () => {
    const threat = makeThreat({ attackPaths: [makeAttackPath({ id: "p1" })], controlLinks: [] });
    expect(linkControlToThreat(threat, "c", ["p1", "removed"])).toBe(false);
    expect(threat.controlLinks).toEqual([]);
    expect(linkControlToThreat(threat, "c", ["p1", "p1"])).toBe(true);
    expect(linkControlToThreat(threat, "c")).toBe(false);
    expect(linkControlToThreat(threat, "other")).toBe(true);
    expect(threat.controlLinks).toEqual([{ controlId: "c", attackPathIds: ["p1"] }, { controlId: "other" }]);
  });

  it("drops exhausted links and keeps surviving scopes when consolidating records", () => {
    const attackPaths = [makeAttackPath({ id: "p1" })];
    const threat = makeThreat({ attackPaths, controlLinks: [{ controlId: "c1", attackPathIds: ["p1", "gone"] }, { controlId: "c2" }, { controlId: "retired", attackPathIds: ["gone"] }] });
    const pruned = pruneControlLinks(threat);
    expect(pruned).toEqual([{ controlId: "c1", attackPathIds: ["p1"] }, { controlId: "c2" }]);
    expect(pruned[1]).toBe(threat.controlLinks![1]);
    expect(mergeControlLinks([[{ controlId: "c1", attackPathIds: ["gone"] }], [{ controlId: "c1", attackPathIds: ["p1"] }, { controlId: "c3" }]], attackPaths))
      .toEqual([{ controlId: "c1", attackPathIds: ["p1"] }, { controlId: "c3" }]);
  });
});

describe("matchControls", () => {
  const noRefs = () => undefined;

  it("matches by title substring, case-insensitively", () => {
    const project = makeProject({ controls: [makeControl({ id: "c1", title: "Secure boot" }), makeControl({ id: "c2", title: "Firewall" })] });
    expect(matchControls(project, "BOOT", [], noRefs).map((c) => c.id)).toEqual(["c1"]);
  });

  it("matches by reference when the query looks like one", () => {
    // A plain substring test on whatever `refOf` returns -- the zero-padding a real
    // `recordRef` produces is that function's concern, not this one's.
    const project = makeProject({ controls: [makeControl({ id: "c1", title: "Firewall" }), makeControl({ id: "c2", title: "Encryption" })] });
    const refOf: Record<string, string> = { c1: "MT-1", c2: "MT-2" };
    expect(matchControls(project, "mt-2", [], (id) => refOf[id]).map((c) => c.id)).toEqual(["c2"]);
  });

  it("excludes ids already linked", () => {
    const project = makeProject({ controls: [makeControl({ id: "c1", title: "Secure boot A" }), makeControl({ id: "c2", title: "Secure boot B" })] });
    expect(matchControls(project, "secure", ["c1"], noRefs).map((c) => c.id)).toEqual(["c2"]);
  });

  it("caps results at 8, ordered by title", () => {
    const controls = Array.from({ length: 10 }, (_, i) => makeControl({ id: `c${i}`, title: `Secure boot ${9 - i}` }));
    const project = makeProject({ controls });
    const matches = matchControls(project, "secure", [], noRefs);
    expect(matches).toHaveLength(8);
    expect(matches.map((c) => c.title)).toEqual(["Secure boot 0", "Secure boot 1", "Secure boot 2", "Secure boot 3", "Secure boot 4", "Secure boot 5", "Secure boot 6", "Secure boot 7"]);
  });

  it("returns nothing for a blank query", () => {
    const project = makeProject({ controls: [makeControl({ title: "Secure boot" })] });
    expect(matchControls(project, "   ", [], noRefs)).toEqual([]);
  });
});

describe("registry actions", () => {
  function registry(): Project {
    const project = makeProject({
      controls: [makeControl({ id: "a", title: "A", status: "implemented", owner: "Ada" }), makeControl({ id: "b", title: "B", status: "planned", description: "desc-b" })],
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [
        makeThreat({ id: "t1", attackPaths: [makeAttackPath({ id: "p1" })], controlLinks: [{ controlId: "a", attackPathIds: ["p1"] }, { controlId: "b" }] }),
        makeThreat({ id: "t2", controlLinks: [{ controlId: "b" }] }),
      ] })] })],
      aiEvidence: [],
    });
    return project;
  }

  it("merges the source into the target: links move, duplicates collapse, status is conservative, fields fill in", () => {
    const project = registry();
    expect(mergeControls(project, "b", "a")).toBe(true);
    expect(project.controls!.map((c) => c.id)).toEqual(["a"]);
    expect(project.controls![0]).toMatchObject({ status: "planned", owner: "Ada", description: "desc-b" });
    const [t1, t2] = project.items[0].assets[0].threatScenarios;
    expect(t1.controlLinks).toEqual([{ controlId: "a" }]);
    expect(t2.controlLinks).toEqual([{ controlId: "a" }]);
    expect(mergeControls(project, "a", "a")).toBe(false);
    expect(mergeControls(project, "zz", "a")).toBe(false);
  });

  it("preserves the union of explicit path links without extending coverage to a third path", () => {
    const project = registry();
    const t = project.items[0].assets[0].threatScenarios[0];
    t.attackPaths.push(makeAttackPath({ id: "p2" }), makeAttackPath({ id: "p3" }));
    t.controlLinks = [{ controlId: "b", attackPathIds: ["p2", "p1"] }, { controlId: "a", attackPathIds: ["p1"] }];
    mergeControls(project, "b", "a");
    expect(t.controlLinks).toEqual([{ controlId: "a", attackPathIds: ["p1", "p2"] }]);
  });

  it("records the source (and its own mergedIds) on the target's mergedIds, deduped, never the target's own id", () => {
    const project = makeProject({
      controls: [
        makeControl({ id: "a", title: "A", status: "implemented", mergedIds: ["z"] }),
        makeControl({ id: "b", title: "B", status: "planned", mergedIds: ["x", "z"] }),
      ],
      items: [],
    });
    expect(mergeControls(project, "b", "a")).toBe(true);
    // "z" (already on the target) is not duplicated; the survivor's own id ("a") never appears.
    expect(project.controls![0].mergedIds).toEqual(["z", "b", "x"]);
    expect(project.controls![0].mergedIds).not.toContain("a");
  });

  it("deletes a control and every link to it", () => {
    const project = registry();
    expect(deleteControl(project, "b")).toBe(true);
    expect(project.controls!.map((c) => c.id)).toEqual(["a"]);
    expect(project.items[0].assets[0].threatScenarios.map((t) => t.controlLinks)).toEqual([[{ controlId: "a", attackPathIds: ["p1"] }], []]);
    expect(deleteControl(project, "b")).toBe(false);
  });

  it("unlinks one threat without touching the registry", () => {
    const project = registry();
    unlinkControl(project.items[0].assets[0].threatScenarios[0], "b");
    expect(project.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: "a", attackPathIds: ["p1"] }]);
    expect(project.controls!.length).toBe(2);
  });

  it("remaps AI-evidence references from the merged-away control to the survivor", () => {
    const project = registry();
    project.aiEvidence = [{
      id: "ev-1", createdAt: "2026-01-01T00:00:00.000Z", generationKind: "mitigations", actionLabel: "x", source: "built-in",
      provider: { id: "built-in", label: "Built-in", model: "n/a" } as never,
      context: { itemId: "i", assetId: "a", threatId: "t1" } as never, promptVersion: "1", output: [], outputFingerprint: "f",
      assurance: {} as never, durationMs: 0, decision: { status: "pending" } as never,
      linkedEntities: [{ kind: "mitigation", id: "b", parentId: "t1", label: "B", snapshotFingerprint: "s" }],
    }];
    mergeControls(project, "b", "a");
    expect(project.aiEvidence[0].linkedEntities[0].id).toBe("a");
  });

  it("treats a blank owner or description as unset when merging -- not merely undefined", () => {
    // "a" sets both fields to the empty string (not undefined): a merge rule that only
    // checked `??=` would read "" as already-set and never fall back to "b"'s values.
    const project = makeProject({
      controls: [makeControl({ id: "a", title: "A", owner: "", description: "" }), makeControl({ id: "b", title: "B", owner: "Ada", description: "desc-b" })],
      items: [],
    });
    expect(mergeControls(project, "b", "a")).toBe(true);
    expect(project.controls![0]).toMatchObject({ owner: "Ada", description: "desc-b" });
  });
});

describe("createControlByTitle", () => {
  it("creates and registers a control for a new, trimmed title", () => {
    const project = makeProject({ controls: [] });
    const control = createControlByTitle(project, "  Secure boot  ");
    expect(control).toMatchObject({ title: "Secure boot", status: "proposed" });
    expect(project.controls!.map((c) => c.id)).toEqual([control!.id]);
  });

  it("returns null and registers nothing for a blank title", () => {
    const project = makeProject({ controls: [] });
    expect(createControlByTitle(project, "   ")).toBeNull();
    expect(project.controls).toEqual([]);
  });

  it("returns null and does not duplicate a control matching an existing title, case/space-insensitively", () => {
    const project = makeProject({ controls: [makeControl({ id: "c1", title: "Secure boot" })] });
    expect(createControlByTitle(project, " secure BOOT ")).toBeNull();
    expect(project.controls!.length).toBe(1);
  });

  it("initialises an absent registry before pushing", () => {
    const project = makeProject();
    delete (project as { controls?: unknown }).controls;
    const control = createControlByTitle(project, "New control");
    expect(control).not.toBeNull();
    expect(project.controls).toEqual([control]);
  });
});
