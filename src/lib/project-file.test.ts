import { describe, expect, it } from "vitest";
import { parseProjectFile, projectPackage, projectPackageFilename } from "./project-file";
import { reportExport, reportStudioState } from "./reporting";
import { makeAsset, makeItem, makeProject } from "./__fixtures__/project";
import type { Asset } from "./types";

const project = () => makeProject({ id: "prj-file-1", name: "Gateway TARA", items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1" })] })] });

describe("parseProjectFile", () => {
  it("reads the Report Studio package shape and reports it", () => {
    const text = JSON.stringify(reportExport(project(), "max"));
    const parsed = parseProjectFile(text);
    expect(parsed).toMatchObject({ ok: true, shape: "package", project: { id: "prj-file-1", name: "Gateway TARA" } });
  });

  it("reads the on-disk storage document shape", () => {
    const text = JSON.stringify({ schemaVersion: 1, meta: { id: "prj-file-1" }, data: project() });
    expect(parseProjectFile(text)).toMatchObject({ ok: true, shape: "storage", project: { id: "prj-file-1" } });
  });

  it("reads a bare project and keeps unknown fields", () => {
    const text = JSON.stringify({ ...project(), futureField: { kept: true } });
    const parsed = parseProjectFile(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.shape).toBe("project");
      expect((parsed.project as unknown as { futureField: unknown }).futureField).toEqual({ kept: true });
    }
  });

  it("rejects text that is not JSON", () => {
    expect(parseProjectFile("{ not json")).toEqual({ ok: false, error: "The file is not valid JSON." });
  });

  it("rejects JSON that is not an oxTARA project", () => {
    expect(parseProjectFile("[1,2,3]")).toEqual({ ok: false, error: "The file does not contain an oxTARA project." });
    expect(parseProjectFile(JSON.stringify({ hello: "world" }))).toEqual({ ok: false, error: "The file does not contain an oxTARA project." });
    expect(parseProjectFile(JSON.stringify({ project: { name: "no items" } }))).toEqual({ ok: false, error: "The file does not contain an oxTARA project." });
  });

  it("rejects a project without a valid id or name", () => {
    expect(parseProjectFile(JSON.stringify({ ...project(), id: "" }))).toEqual({ ok: false, error: "The project is missing a valid id." });
    expect(parseProjectFile(JSON.stringify({ ...project(), name: 7 }))).toEqual({ ok: false, error: "The project is missing a name." });
  });

  it("rejects malformed items and assets with a sentence naming the record", () => {
    expect(parseProjectFile(JSON.stringify({ ...project(), items: [{ id: "itm-1" }] }))).toEqual({ ok: false, error: "Item itm-1 has no assets list." });
    const badAsset = { ...project(), items: [makeItem({ id: "itm-1", assets: [{ id: "ast-1", name: "x", description: "", securityProperties: [], damageScenarios: [] } as unknown as Asset] })] };
    expect(parseProjectFile(JSON.stringify(badAsset))).toEqual({ ok: false, error: "Asset ast-1 has no threat scenarios list." });
    expect(parseProjectFile(JSON.stringify({ ...project(), items: ["oops"] }))).toEqual({ ok: false, error: "Item 1 is not a record." });
  });
});

describe("package builder", () => {
  it("writes the same package Report Studio writes and names it by revision", () => {
    const p = project();
    const text = projectPackage(p, "max");
    const parsed = JSON.parse(text) as { project: { id: string }; meta: { feasibilityMethod: string } };
    expect(parsed.project.id).toBe("prj-file-1");
    expect(parsed.meta.feasibilityMethod).toBe("max");
    expect(text).toContain("\n  ");
    expect(projectPackageFilename(p)).toBe(`Gateway-TARA-TARA-R${reportStudioState(p).revision}.json`);
  });
});
