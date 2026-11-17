import { describe, expect, it } from "vitest";
import { createBrowserTrash } from "./project-trash";

const ACTIVE = "tara-agent.projects.v1";
const TRASH = "tara-agent.trash.v1";
const project = { id: "project_1", name: "Legacy project", items: [{ id: "asset", custom: { value: [1, 2] } }], arbitraryLegacyField: { keep: true } };
function setup() {
  const data = new Map<string, string>([[ACTIVE, JSON.stringify([project])]]);
  let failingKey: string | undefined;
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key === failingKey) throw new Error("Quota exceeded");
      data.set(key, value);
    },
  };
  return { data, trash: createBrowserTrash(storage), fail: (key?: string) => { failingKey = key; } };
}

describe("browser project Trash", () => {
  it("roundtrips full unchanged project content", () => {
    const { trash, data } = setup();
    trash.archive(project.id, "entry_1", 123);
    expect(JSON.parse(data.get(ACTIVE)!)).toEqual([]);
    expect(trash.list()).toEqual({ entries: [{ entryId: "entry_1", projectId: project.id, name: project.name, deletedAt: 123 }], warnings: [] });
    trash.restore("entry_1");
    expect(JSON.parse(data.get(ACTIVE)!)).toEqual([project]);
    expect(trash.list().entries).toEqual([]);
  });

  it("keeps active content when the archive write fails", () => {
    const { trash, data, fail } = setup();
    fail(TRASH);
    expect(() => trash.archive(project.id, "entry_1", 0)).toThrow("Quota");
    expect(JSON.parse(data.get(ACTIVE)!)).toEqual([project]);
    expect(data.has(TRASH)).toBe(false);
  });

  it("keeps both copies when active removal fails", () => {
    const { trash, data, fail } = setup();
    fail(ACTIVE);
    expect(() => trash.archive(project.id, "entry_1", 0)).toThrow("Quota");
    expect(JSON.parse(data.get(ACTIVE)!)).toEqual([project]);
    expect(trash.list().entries).toHaveLength(1);
  });

  it("keeps the archive when the restore write fails", () => {
    const { trash, data, fail } = setup();
    trash.archive(project.id, "entry_1", 0);
    fail(ACTIVE);
    expect(() => trash.restore("entry_1")).toThrow("Quota");
    expect(JSON.parse(data.get(ACTIVE)!)).toEqual([]);
    expect(trash.list().entries).toHaveLength(1);
  });

  it("keeps the restored content and recovery copy if archive removal fails", () => {
    const { trash, data, fail } = setup();
    trash.archive(project.id, "entry_1", 0);
    fail(TRASH);
    expect(() => trash.restore("entry_1")).toThrow("Quota");
    expect(JSON.parse(data.get(ACTIVE)!)).toEqual([project]);
    expect(trash.list().entries).toHaveLength(1);
    expect(() => trash.restore("entry_1")).toThrow(/already exists/i);
  });

  it("refuses archive entry collisions and active project collisions", () => {
    const { trash, data } = setup();
    trash.archive(project.id, "entry_1", 0);
    data.set(ACTIVE, JSON.stringify([project]));
    const before = new Map(data);
    expect(() => trash.archive(project.id, "entry_1", 1)).toThrow(/already exists/i);
    expect(() => trash.restore("entry_1")).toThrow(/already exists/i);
    expect(data).toEqual(before);
  });

  it("allows several archives of one project and purges only the selected entry", () => {
    const { trash, data } = setup();
    trash.archive(project.id, "entry_1", 0);
    data.set(ACTIVE, JSON.stringify([project]));
    trash.archive(project.id, "entry_2", 1);
    trash.purge("entry_1");
    expect(trash.list().entries.map(entry => entry.entryId)).toEqual(["entry_2"]);
    trash.restore("entry_2");
    expect(JSON.parse(data.get(ACTIVE)!)).toEqual([project]);
  });

  it.each(["{broken", "{}", "null", '"text"']) ("reports corrupt Trash container %s and never overwrites it", raw => {
    const { trash, data } = setup();
    data.set(TRASH, raw);
    const before = new Map(data);
    expect(trash.list().warnings.length).toBeGreaterThan(0);
    expect(() => trash.archive(project.id, "entry_1", 0)).toThrow();
    expect(() => trash.restore("entry_1")).toThrow();
    expect(() => trash.purge("entry_1")).toThrow();
    expect(data).toEqual(before);
  });

  it.each(["{broken", "{}", "null"]) ("never erases corrupt active container %s", raw => {
    const { trash, data } = setup();
    trash.archive(project.id, "entry_1", 0);
    data.set(ACTIVE, raw);
    const before = new Map(data);
    expect(() => trash.archive(project.id, "entry_2", 1)).toThrow();
    expect(() => trash.restore("entry_1")).toThrow();
    expect(data).toEqual(before);
  });

  it("preserves corrupt entries while mutating valid entries", () => {
    const { trash, data } = setup();
    const corrupt = [null, { entryId: "bad", project: { id: "broken" } }, "legacy garbage"];
    data.set(TRASH, JSON.stringify(corrupt));
    trash.archive(project.id, "entry_1", 0);
    expect(trash.list().entries).toHaveLength(1);
    expect(trash.list().warnings).toHaveLength(3);
    trash.restore("entry_1");
    expect(JSON.parse(data.get(TRASH)!)).toEqual(corrupt);
    trash.archive(project.id, "entry_2", 1);
    trash.purge("entry_2");
    expect(JSON.parse(data.get(TRASH)!)).toEqual(corrupt);
  });

  it("refuses collisions even with malformed entries", () => {
    const { trash, data } = setup();
    data.set(TRASH, JSON.stringify([{ entryId: "entry_1" }]));
    expect(() => trash.archive(project.id, "entry_1", 0)).toThrow(/already exists/i);
    data.set(TRASH, "[]");
    trash.archive(project.id, "entry_1", 0);
    data.set(ACTIVE, JSON.stringify([{ id: project.id }]));
    expect(() => trash.restore("entry_1")).toThrow(/already exists/i);
  });

  it.each(["../evil", "", "space name", "a".repeat(129)]) ("refuses unsafe identifier %j", id => {
    const { trash, data } = setup();
    const before = new Map(data);
    expect(() => trash.archive(id, "entry_1", 0)).toThrow();
    expect(() => trash.archive(project.id, id, 0)).toThrow();
    expect(() => trash.restore(id)).toThrow();
    expect(() => trash.purge(id)).toThrow();
    expect(data).toEqual(before);
  });

  it.each([-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) ("refuses unsafe timestamp %s", timestamp => {
    const { trash, data } = setup();
    const before = new Map(data);
    expect(() => trash.archive(project.id, "entry_1", timestamp)).toThrow();
    expect(data).toEqual(before);
  });

  it("surfaces purge write failures and retains the entry", () => {
    const { trash, fail } = setup();
    trash.archive(project.id, "entry_1", 0);
    fail(TRASH);
    expect(() => trash.purge("entry_1")).toThrow("Quota");
    expect(trash.list().entries).toHaveLength(1);
  });
});
