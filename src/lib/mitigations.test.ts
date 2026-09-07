import { describe, expect, it } from "vitest";
import {
  activeMitigations, dedupeMitigations, ensureProjectMitigations, isImplemented, linkedAttackPathIds,
  mergeMitigationTitles, mitigationEvidenceEntity, mitigationsFromTitles, newMitigation, MITIGATION_STATUSES,
} from "./mitigations";
import { buildControlsRegister, filterControlsRegister } from "./controls-register";
import { generateReport } from "./engine";
import { makeAsset, makeAttackPath, makeItem, makeMitigation, makeProject, makeThreat } from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import { ensureProtectedProjectState } from "./store";
import type { Mitigation, Project } from "./types";

describe("mitigation records", () => {
  it("creates proposed records with a generated id", () => {
    const m = newMitigation({ title: "Deny-by-default firewall" });
    expect(m.id).toMatch(/^mit_/);
    expect(m).toMatchObject({ title: "Deny-by-default firewall", status: "proposed" });
  });

  it("builds records from titles, trimming blanks and deduping case-insensitively", () => {
    const records = mitigationsFromTitles([" Secure boot ", "secure boot", "", "Rate limiting"]);
    expect(records.map((m) => m.title)).toEqual(["Secure boot", "Rate limiting"]);
    expect(new Set(records.map((m) => m.id)).size).toBe(2);
  });

  it("merges new titles without touching existing records", () => {
    const existing = [makeMitigation({ id: "mit-1", title: "Secure boot", status: "implemented", owner: "H." })];
    const merged = mergeMitigationTitles(existing, ["SECURE BOOT", "Audit logging"]);
    expect(merged[0]).toBe(existing[0]);
    expect(merged.map((m) => m.title)).toEqual(["Secure boot", "Audit logging"]);
    expect(merged[1].status).toBe("proposed");
  });

  it("dedupes records keeping the first per title", () => {
    const a = makeMitigation({ id: "a", title: "Secure boot", status: "verified" });
    const b = makeMitigation({ id: "b", title: "secure boot" });
    expect(dedupeMitigations([a, b])).toEqual([a]);
  });

  it("treats rejected mitigations as inactive and implemented/verified as implemented", () => {
    const threat = makeThreat({ mitigations: [makeMitigation({ status: "rejected" }), makeMitigation({ status: "verified" })] });
    expect(activeMitigations(threat)).toHaveLength(1);
    expect(isImplemented(makeMitigation({ status: "implemented" }))).toBe(true);
    expect(isImplemented(makeMitigation({ status: "planned" }))).toBe(false);
    expect(MITIGATION_STATUSES).toEqual(["proposed", "planned", "implemented", "verified", "rejected"]);
  });

  it("exposes only title and description as the AI-evidence entity", () => {
    expect(mitigationEvidenceEntity(makeMitigation({ title: "T", description: "D", status: "verified", owner: "X" }))).toEqual({ title: "T", description: "D" });
  });
});

// A link is a pointer into a list the engineer edits underneath it: deleting an attack path,
// or consolidating duplicate architecture imports, leaves ids naming paths that are gone.
// Every consumer reads the links through this function, so a dangling id is never counted,
// printed or offered as a live link.
describe("linkedAttackPathIds", () => {
  const threat = { attackPaths: [makeAttackPath({ id: "atk-1" }), makeAttackPath({ id: "atk-2" })] };

  it("keeps only ids that still name an attack path of the threat", () => {
    expect(linkedAttackPathIds(threat, makeMitigation({ attackPathIds: ["atk-2", "atk-gone", "atk-1"] }))).toEqual(["atk-2", "atk-1"]);
  });

  it("is empty for an unlinked record and for one whose links are all dangling", () => {
    expect(linkedAttackPathIds(threat, makeMitigation())).toEqual([]);
    expect(linkedAttackPathIds(threat, makeMitigation({ attackPathIds: ["atk-gone"] }))).toEqual([]);
  });
});

describe("ensureProjectMitigations", () => {
  it("wraps legacy strings into proposed records with unique ids and leaves records alone", () => {
    const fixture = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    const migrated = ensureProjectMitigations(fixture);
    const all = migrated.items.flatMap((i) => i.assets.flatMap((a) => a.threatScenarios.flatMap((t) => t.mitigations)));
    expect(all.length).toBeGreaterThan(0);
    for (const m of all) {
      expect(typeof m).toBe("object");
      expect(m.status).toBe("proposed");
      expect(m.title.length).toBeGreaterThan(0);
    }
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    const legacyTitles = (prePhase3Fixture as unknown as { items: { assets: { threatScenarios: { mitigations: string[] }[] }[] }[] })
      .items.flatMap((i) => i.assets.flatMap((a) => a.threatScenarios.flatMap((t) => t.mitigations)));
    expect(all.map((m) => m.title)).toEqual(legacyTitles);
  });

  it("returns the same object when nothing needs migrating and repairs a record missing its status", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat({ mitigations: [makeMitigation({ title: "A" })] })] })] })] });
    expect(ensureProjectMitigations(project)).toBe(project);
    const partial = structuredClone(project);
    delete (partial.items[0].assets[0].threatScenarios[0].mitigations[0] as { status?: string }).status;
    const repaired = ensureProjectMitigations(partial);
    expect(repaired).not.toBe(partial);
    expect(repaired.items[0].assets[0].threatScenarios[0].mitigations[0].status).toBe("proposed");
  });

  // A threat written before `mitigations` was a required field (or an import file with the
  // key omitted) has no array at all. Returning it untouched leaves `record-refs.ts`'s
  // `for (const mitigation of threat.mitigations)` throwing, which makes the project
  // unopenable and the import file rejected -- so the migration has to normalise it.
  it("gives a threat with no mitigations key an empty list the reference pass can walk", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat()] })] })] });
    delete (project.items[0].assets[0].threatScenarios[0] as { mitigations?: unknown }).mitigations;

    const migrated = ensureProjectMitigations(project);
    expect(migrated.items[0].assets[0].threatScenarios[0].mitigations).toEqual([]);

    const ensured = ensureProtectedProjectState(project);
    expect(ensured.items[0].assets[0].threatScenarios[0].mitigations).toEqual([]);
    expect(ensured.recordRefs?.byId[project.items[0].id]).toBe("IT-001");
  });

  // An import file is arbitrary JSON. Before this, `migrateEntry` repaired the status and
  // then spread the rest of the entry through untouched, so `owner: 7` reached
  // `filterControlsRegister` ("value.toLocaleLowerCase is not a function") and
  // `generateReport` ("m.owner?.trim is not a function") -- an imported project that
  // crashed the Controls view and the report the moment either was opened.
  it("drops wrong-typed optional fields instead of passing them through to the consumers", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat()] })] })] });
    project.items[0].assets[0].threatScenarios[0].mitigations = [
      { title: " Firewall ", owner: 7, description: 5, attackPathIds: "x", status: "bogus" },
      { title: "Rate limiting", attackPathIds: ["atk-1", 3] },
    ] as unknown as Mitigation[];

    const migrated = ensureProjectMitigations(project);
    const [firewall, rateLimiting] = migrated.items[0].assets[0].threatScenarios[0].mitigations;
    expect(firewall).toEqual({
      id: expect.stringMatching(/^mit_/), title: "Firewall", status: "proposed",
      owner: undefined, description: undefined, attackPathIds: undefined,
    });
    expect(rateLimiting.attackPathIds).toEqual(["atk-1"]);

    expect(() => filterControlsRegister(buildControlsRegister(migrated, "max"), "fire", "all")).not.toThrow();
    expect(() => generateReport(migrated, "max")).not.toThrow();
  });

  it("repairs a record whose status is valid but whose owner is not a string", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat()] })] })] });
    project.items[0].assets[0].threatScenarios[0].mitigations = [
      { id: "mit-1", title: "Secure boot", status: "planned", owner: 7 },
    ] as unknown as Mitigation[];

    const migrated = ensureProjectMitigations(project);
    expect(migrated).not.toBe(project);
    expect(migrated.items[0].assets[0].threatScenarios[0].mitigations[0])
      .toEqual({ id: "mit-1", title: "Secure boot", status: "planned", owner: undefined, description: undefined, attackPathIds: undefined });
  });

  it("does not mutate its input", () => {
    const fixture = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    const before = JSON.stringify(fixture);
    ensureProjectMitigations(fixture);
    expect(JSON.stringify(fixture)).toBe(before);
  });
});
