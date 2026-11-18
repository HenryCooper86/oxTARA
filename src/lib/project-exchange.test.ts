import { describe, expect, it } from "vitest";
import { exportProjectByIdFlow, exportProjectFlow, importProjectFlow } from "./project-exchange";
import { functionalSafetyState, newHazardousEvent } from "./safety";
import { projectMeta } from "./engine";
import { makeProject, makeThreat } from "./__fixtures__/project";
import type { AppContext } from "./commands";
import type { DownloadKind } from "./download";
import type { Project } from "./types";

function fakeApp(over: Partial<AppContext> = {}) {
  const toasts: string[] = [];
  const imported: Project[] = [];
  const app = {
    projects: [],
    storedProjectExists: async () => false,
    feasibilityMethod: "max",
    toast: (message: string) => { toasts.push(message); },
    importProject: async (project: Project) => { imported.push(project); return project; },
    loadProject: async () => null,
    ...over,
  } as unknown as AppContext;
  return { app, toasts, imported };
}

const file = (project: Project) => async () => ({ name: "export.json", text: JSON.stringify(project) });

describe("importProjectFlow", () => {
  it("returns cancelled and toasts nothing when the picker is dismissed", async () => {
    const { app, toasts, imported } = fakeApp();
    await expect(importProjectFlow(app, { pick: async () => null })).resolves.toBe("cancelled");
    expect(toasts).toEqual([]);
    expect(imported).toEqual([]);
  });

  it("toasts the parser's sentence for a file that is not a project", async () => {
    const { app, toasts, imported } = fakeApp();
    await expect(importProjectFlow(app, { pick: async () => ({ name: "notes.json", text: "{}" }) })).resolves.toBe("invalid");
    expect(toasts).toEqual(["The file does not contain an oxTARA project."]);
    expect(imported).toEqual([]);
  });

  it("requires the replacement decision for an unreadable project absent from the portfolio", async () => {
    const project = makeProject({ id: "hidden-id", name: "Incoming working copy" });
    const { app, imported } = fakeApp({ storedProjectExists: async id => id === project.id });
    const result = await importProjectFlow(app, { pick: file(project), confirm: message => {
      expect(message).toContain('stored project with ID "hidden-id"');
      return false;
    } });
    expect(result).toBe("cancelled");
    expect(imported).toEqual([]);
    expect(await importProjectFlow(app, { pick: file(project), confirm: () => true })).toBe("replaced");
  });

  it("leaves the destination alone when its existence cannot be checked", async () => {
    const { app, imported, toasts } = fakeApp({ storedProjectExists: async () => { throw Error("Storage offline"); } });
    expect(await importProjectFlow(app, { pick: file(makeProject()) })).toBe("failed");
    expect(imported).toEqual([]);
    expect(toasts[0]).toContain("Storage offline");
  });

  it("imports a project whose id is new without asking", async () => {
    const project = makeProject({ id: "prj-new", name: "Gateway" });
    let asked = false;
    const { app, toasts, imported } = fakeApp();
    await expect(importProjectFlow(app, { pick: file(project), confirm: () => { asked = true; return false; } })).resolves.toBe("imported");
    expect(asked).toBe(false);
    expect(imported.map((entry) => entry.id)).toEqual(["prj-new"]);
    expect(toasts).toEqual(["Project imported", "The file stated no feasibility method; this device's default was recorded on the project"]);
  });

  it("imports without the capture note when the file states its feasibility method", async () => {
    const project = { ...makeProject({ id: "prj-pkg" }), feasibilityMethod: "max" as const };
    const { app, toasts, imported } = fakeApp();
    const packageFile = async () => ({ name: "Gateway-TARA.json", text: JSON.stringify({ project, meta: { feasibilityMethod: "max" } }) });
    await expect(importProjectFlow(app, { pick: packageFile })).resolves.toBe("imported");
    expect(imported.map((entry) => entry.id)).toEqual(["prj-pkg"]);
    expect(toasts).toEqual(["Project imported"]);
  });

  it("rejects a malformed file before asking to replace or writing anything", async () => {
    const project = makeProject({ id: "prj-1", name: "Gateway" });
    project.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-bad", stride: "phishing" as never }));
    let asked = false;
    const { app, toasts, imported } = fakeApp({ projects: [projectMeta(makeProject({ id: "prj-1", name: "Gateway" }), "max")] });
    await expect(importProjectFlow(app, { pick: file(project), confirm: () => { asked = true; return true; } })).resolves.toBe("invalid");
    expect(asked).toBe(false);
    expect(imported).toEqual([]);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toContain("thr-bad");
  });

  it("asks before replacing a project with the same id, and replaces on yes", async () => {
    const project = makeProject({ id: "prj-1", name: "Gateway" });
    const messages: string[] = [];
    const { app, toasts, imported } = fakeApp({ projects: [projectMeta(project, "max")] });
    await expect(importProjectFlow(app, { pick: file(project), confirm: (message) => { messages.push(message); return true; } })).resolves.toBe("replaced");
    expect(messages).toEqual(['Replace the existing project "Gateway"? Its current contents will be overwritten.']);
    expect(imported).toHaveLength(1);
    expect(toasts).toEqual(["Project replaced", "The file stated no feasibility method; this device's default was recorded on the project"]);
  });

  it("identifies missing damage links before replacement and after a successful import", async () => {
    const project = makeProject({ feasibilityMethod: "max" });
    const event = newHazardousEvent({ itemId: project.items[0].id, linkedDamageScenarioIds: ["retired"] });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    const { app, toasts, imported } = fakeApp({ projects: [projectMeta(project, "max")] });
    const notice = "Functional safety has 1 missing damage link. Open Event reference integrity to review.";
    const messages: string[] = [];
    await expect(importProjectFlow(app, { pick: file(project), confirm: message => { messages.push(message); return false; } })).resolves.toBe("cancelled");
    expect(imported).toHaveLength(0);
    expect(messages[0]).toContain(notice);
    await expect(importProjectFlow(app, { pick: file(project), confirm: () => true })).resolves.toBe("replaced");
    expect(imported[0].functionalSafety?.hazardousEvents[0].linkedDamageScenarioIds).toEqual(["retired"]);
    expect(toasts).toContain(notice);
  });

  it("writes nothing and says so when the replacement is declined", async () => {
    const project = makeProject({ id: "prj-1", name: "Gateway" });
    const { app, toasts, imported } = fakeApp({ projects: [projectMeta(project, "max")] });
    await expect(importProjectFlow(app, { pick: file(project), confirm: () => false })).resolves.toBe("cancelled");
    expect(imported).toEqual([]);
    expect(toasts).toEqual(["Import cancelled"]);
  });

  it("returns failed without a second toast when the store could not persist", async () => {
    const project = makeProject({ id: "prj-new" });
    const { app, toasts } = fakeApp({ importProject: async () => null });
    await expect(importProjectFlow(app, { pick: file(project) })).resolves.toBe("failed");
    expect(toasts).toEqual([]);
  });

  it("toasts and returns failed when app.importProject throws, instead of rejecting", async () => {
    const project = makeProject({ id: "prj-new" });
    const { app, toasts, imported } = fakeApp({
      importProject: async () => { throw new Error("unsupported schema"); },
    });
    await expect(importProjectFlow(app, { pick: file(project) })).resolves.toBe("failed");
    expect(toasts).toEqual(["Project import failed: unsupported schema"]);
    expect(imported).toEqual([]);
  });
});

describe("export flows", () => {
  it("writes the package under the revision filename and toasts once", async () => {
    const project = makeProject({ id: "prj-1", name: "Gateway TARA" });
    const written: { filename: string; kind: string; filter: string; content: string }[] = [];
    const { app, toasts } = fakeApp();
    const save = async (filename: string, content: string, kind: DownloadKind, filter: string) => { written.push({ filename, content, kind, filter }); return true; };
    await expect(exportProjectFlow(app, project, { save })).resolves.toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ filename: expect.stringMatching(/^Gateway-TARA-TARA-R\d+\.json$/), kind: "json", filter: "JSON" });
    expect(JSON.parse(written[0].content).project.id).toBe("prj-1");
    expect(toasts).toEqual(["Project package exported"]);
  });

  it("stays quiet when the save dialog is cancelled and reports a write error", async () => {
    const project = makeProject();
    const { app, toasts } = fakeApp();
    await expect(exportProjectFlow(app, project, { save: async () => false })).resolves.toBe(false);
    expect(toasts).toEqual([]);
    await expect(exportProjectFlow(app, project, { save: async () => { throw new Error("disk full"); } })).resolves.toBe(false);
    expect(toasts).toEqual(["Project export failed: disk full"]);
  });

  it("exports by id through loadProject and toasts when the project cannot be read", async () => {
    const project = makeProject({ id: "prj-1" });
    const loads: string[] = [];
    const { app, toasts } = fakeApp({ loadProject: async (id: string) => { loads.push(id); return id === "prj-1" ? project : null; } });
    await expect(exportProjectByIdFlow(app, "prj-1", { save: async () => true })).resolves.toBe(true);
    await expect(exportProjectByIdFlow(app, "missing", { save: async () => true })).resolves.toBe(false);
    expect(loads).toEqual(["prj-1", "missing"]);
    expect(toasts).toEqual(["Project package exported", "Project could not be read for export"]);
  });
});
