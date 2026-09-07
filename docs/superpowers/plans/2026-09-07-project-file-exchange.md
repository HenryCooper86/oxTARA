# Project File Exchange Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an engineer import a TARA from an exported file (keeping its id, confirming before replacing a local copy) and export any project straight from the dashboard, with one shared export path.

**Architecture:** A pure parser/package builder (`src/lib/project-file.ts`), one platform-glue module for native/browser file dialogs (`src/lib/file-exchange.ts`), an orchestration module over `AppContext` with injectable dialogs so it is unit-testable (`src/lib/project-exchange.ts`), and two store additions (`loadProject`, `importProject`). The dashboard and the command palette call the flows; Report Studio, the risk register and the evidence ledger switch to the shared save glue.

**Tech Stack:** React 19 + TypeScript, Vitest (node environment, `renderToStaticMarkup` for component tests), Tauri v2 dialog plugin + existing Rust `read_text_file`/`write_text_file` commands. No Rust changes.

**Spec:** `docs/superpowers/specs/2026-09-07-project-file-exchange-design.md`

## Global Constraints

- Import keeps the file's project id. A local project with the same id is replaced only after the user confirms; otherwise nothing is written.
- Accepted shapes: package (`project` key), storage document (`data` key), bare project (`items` at top level). Unknown fields are preserved.
- Validation minimum: `id` non-empty string, `name` string, `items` array of objects each with `id` string and `assets` array whose entries have `damageScenarios` and `threatScenarios` arrays.
- No Rust changes. `src/lib/**` must not import from `src/components/**` or `src/views/**` (importing the `AppContext` type from `./store` is fine, as `commands.ts` already does).
- No raw colour, `font-size` or `border-radius` literals in CSS (`npm run lint:styles`).
- Tests never assert on generated ids or timestamps.
- Commit after every task. Commit messages carry NO trailer lines (no Co-Authored-By, no session links) — the repository owner wants sole authorship.
- Run `npx vitest run <file>` for the task's test file and `npm run test:run` before each commit.

---

### Task 1: Project file parser and package builder

**Files:**
- Create: `src/lib/project-file.ts`
- Test: `src/lib/project-file.test.ts`

**Interfaces:**
- Produces:
  - `type ProjectFileShape = "package" | "storage" | "project"`
  - `type ParsedProjectFile = { ok: true; project: Project; shape: ProjectFileShape } | { ok: false; error: string }`
  - `parseProjectFile(text: string): ParsedProjectFile`
  - `projectPackage(project: Project, method: FeasibilityMethod): string` — `JSON.stringify(reportExport(project, method), null, 2)`
  - `projectPackageFilename(project: Project): string` — `${slugify(project.name)}-TARA-R${reportStudioState(project).revision}.json`

- [ ] **Step 1: Write the failing tests**

Create `src/lib/project-file.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseProjectFile, projectPackage, projectPackageFilename } from "./project-file";
import { reportExport, reportStudioState } from "./reporting";
import { makeAsset, makeItem, makeProject } from "./__fixtures__/project";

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
    const badAsset = { ...project(), items: [makeItem({ id: "itm-1", assets: [{ id: "ast-1", name: "x", description: "", securityProperties: [], damageScenarios: [] }] })] };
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/lib/project-file.test.ts` — FAIL: cannot resolve `./project-file`.

- [ ] **Step 3: Implement `src/lib/project-file.ts`**

```ts
// oxTARA — project file exchange, pure half: what an exported file looks like and how
// to read one back. No DOM, no Tauri; the dialogs live in file-exchange.ts.
import { reportExport, reportStudioState } from "./reporting";
import { slugify } from "./download";
import type { FeasibilityMethod, Project } from "./types";

export type ProjectFileShape = "package" | "storage" | "project";
export type ParsedProjectFile =
  | { ok: true; project: Project; shape: ProjectFileShape }
  | { ok: false; error: string };

const NOT_A_PROJECT = "The file does not contain an oxTARA project.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasItems(value: unknown): value is Record<string, unknown> & { items: unknown[] } {
  return isRecord(value) && Array.isArray(value.items);
}

/** Finds the project inside any of the three shapes oxTARA writes. */
function locate(root: unknown): { candidate: Record<string, unknown>; shape: ProjectFileShape } | null {
  if (!isRecord(root)) return null;
  if (hasItems(root.project)) return { candidate: root.project, shape: "package" };
  if (hasItems(root.data)) return { candidate: root.data, shape: "storage" };
  if (hasItems(root)) return { candidate: root, shape: "project" };
  return null;
}

/** The same minimum the Rust storage layer enforces, plus what the editors need not to crash. */
function validate(candidate: Record<string, unknown>): string | null {
  if (typeof candidate.id !== "string" || candidate.id.trim() === "") return "The project is missing a valid id.";
  if (typeof candidate.name !== "string") return "The project is missing a name.";
  const items = candidate.items as unknown[];
  for (const [index, item] of items.entries()) {
    if (!isRecord(item) || typeof item.id !== "string") return `Item ${index + 1} is not a record.`;
    if (!Array.isArray(item.assets)) return `Item ${item.id} has no assets list.`;
    for (const [assetIndex, asset] of item.assets.entries()) {
      if (!isRecord(asset) || typeof asset.id !== "string") return `Asset ${assetIndex + 1} of item ${item.id} is not a record.`;
      if (!Array.isArray(asset.damageScenarios)) return `Asset ${asset.id} has no damage scenarios list.`;
      if (!Array.isArray(asset.threatScenarios)) return `Asset ${asset.id} has no threat scenarios list.`;
    }
  }
  return null;
}

export function parseProjectFile(text: string): ParsedProjectFile {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  const located = locate(root);
  if (!located) return { ok: false, error: NOT_A_PROJECT };
  const error = validate(located.candidate);
  if (error) return { ok: false, error };
  return { ok: true, project: located.candidate as unknown as Project, shape: located.shape };
}

/** The full Report Studio package, pretty-printed — the one JSON every export writes. */
export function projectPackage(project: Project, method: FeasibilityMethod): string {
  return JSON.stringify(reportExport(project, method), null, 2);
}

export function projectPackageFilename(project: Project): string {
  return `${slugify(project.name)}-TARA-R${reportStudioState(project).revision}.json`;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/lib/project-file.test.ts` — PASS. Then `npx tsc --noEmit` and `npm run test:run`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/project-file.ts src/lib/project-file.test.ts
git commit -m "feat(tara): parse and build project exchange files"
```

---

### Task 2: Shared file dialogs and one export path

**Files:**
- Create: `src/lib/file-exchange.ts`
- Modify: `src/lib/commands.ts` (`exportProject`, ~lines 255–285)
- Modify: `src/views/Reports.tsx` (`exportText`, ~lines 149–175)
- Modify: `src/components/builder/RiskRegister.tsx` (`exportCsv`, ~lines 25–48)
- Modify: `src/components/EvidenceLedger.tsx` (`exportLedger`, ~lines 38–58)

**Interfaces:**
- Produces in `file-exchange.ts`:
  - `saveTextFile(filename: string, content: string, kind: DownloadKind, filterName: string): Promise<boolean>` — resolves `false` only when the native dialog is cancelled; throws on write failure.
  - `pickTextFile(filterName: string, extensions: string[]): Promise<{ name: string; text: string } | null>`
- Consumes from Task 1: `projectPackage`, `projectPackageFilename`.

- [ ] **Step 1: Implement `src/lib/file-exchange.ts`**

```ts
// oxTARA — file dialogs. The one module that knows whether a text file is written
// through Tauri's native save dialog or a browser download, and read through the native
// open dialog or a hidden <input type="file">. Everything else passes filename + content.
import { downloadInBrowser, type DownloadKind } from "./download";
import { isTauri } from "./store";

/** Writes `content`; false only when the user cancelled the native dialog. */
export async function saveTextFile(filename: string, content: string, kind: DownloadKind, filterName: string): Promise<boolean> {
  if (isTauri()) {
    const [{ save }, { invoke }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/api/core")]);
    const extension = filename.split(".").pop() ?? kind;
    const path = await save({ defaultPath: filename, filters: [{ name: filterName, extensions: [extension] }] });
    if (!path) return false;
    await invoke("write_text_file", { path, content });
    return true;
  }
  downloadInBrowser(filename, content, kind);
  return true;
}

/** Lets the user pick one text file; null when cancelled. */
export async function pickTextFile(filterName: string, extensions: string[]): Promise<{ name: string; text: string } | null> {
  if (isTauri()) {
    const [{ open }, { invoke }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/api/core")]);
    const selected = await open({ multiple: false, directory: false, filters: [{ name: filterName, extensions }] });
    const path = Array.isArray(selected) ? selected[0] : selected;
    if (!path) return null;
    const text = await invoke<string>("read_text_file", { path });
    return { name: path.split(/[\\/]/).pop() ?? path, text };
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = extensions.map((extension) => `.${extension}`).join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, text: await file.text() } : null);
    };
    // No cancel event reaches us reliably in every browser; a cancelled picker simply never resolves,
    // which is harmless because nothing awaits it except the flow that started it.
    input.click();
  });
}
```

Check `isTauri` is exported from `./store` (it is imported that way in `RiskRegister.tsx`). If importing `./store` from `file-exchange.ts` creates a cycle warning with `commands.ts`, import `isTauri` from wherever `store.tsx` defines it and note it in the report.

- [ ] **Step 2: Switch the four callers**

`src/lib/commands.ts` — replace `exportProject`'s body:

```ts
async function exportProject(app: AppContext, project: Project, kind: "markdown" | "json"): Promise<void> {
  const method = app.feasibilityMethod;
  const base = slugify(project.name);
  const filename = kind === "markdown" ? `${base}-TARA-R${reportStudioState(project).revision}.md` : projectPackageFilename(project);
  const content = kind === "markdown" ? generateReport(project, method) : projectPackage(project, method);
  try {
    const written = await saveTextFile(filename, content, kind, kind === "markdown" ? "Markdown" : "JSON");
    if (written) app.toast(`${kind === "markdown" ? "Report" : "Project package"} exported`, "success");
  } catch (error) {
    app.toast(`Export failed: ${String(error)}`, "error");
  }
}
```

Drop the now-unused imports (`downloadInBrowser`, `isTauri`, `reportExport`) and add `saveTextFile` from `./file-exchange` and `projectPackage, projectPackageFilename` from `./project-file`.

`src/views/Reports.tsx` — `exportText` body between `setExporting(true)` and the `finally`:

```ts
    const filename = kind === "markdown" ? `${slugify(project.name)}-TARA-R${studio.revision}.md` : projectPackageFilename(project);
    const content = kind === "markdown" ? report : projectPackage(project, app.feasibilityMethod);
    try {
      const written = await saveTextFile(filename, content, kind, kind === "markdown" ? "Markdown" : "JSON");
      if (written) app.toast(`${kind === "markdown" ? "Report" : "Project package"} exported`, "success");
    } catch (error) {
      app.toast(`Export failed: ${String(error)}`, "error");
    } finally {
      setExporting(false);
    }
```

`src/components/builder/RiskRegister.tsx` — inside `exportCsv`'s `try`, replace the `isTauri()` branch and the browser branch with:

```ts
      const written = await saveTextFile(filename, content, "csv", "CSV");
      if (written) app.toast("Risk register exported", "success");
```

(remove the `isTauri` import if nothing else uses it in that file.)

`src/components/EvidenceLedger.tsx` — `exportLedger`'s try/catch becomes:

```ts
    try {
      const written = await saveTextFile(filename, content, "json", "JSON");
      if (written) app.toast("AI evidence ledger exported", "success");
    } catch (error) {
      app.toast(`Export failed: ${String(error)}`, "error");
    }
```

(Previously a native failure silently fell back to a browser download; now it reports the error, which is the honest behaviour on the desktop.)

- [ ] **Step 3: Typecheck and run the full suite**

Run: `npx tsc --noEmit && npm run test:run` — PASS (no new tests; the four callers are exercised by their existing suites where present). If `commands.test.ts` or `Shell.test.tsx` import paths break because `file-exchange.ts` pulls `./store`, resolve by importing `isTauri` from its defining module and note it.

- [ ] **Step 4: Commit**

```bash
git add src/lib/file-exchange.ts src/lib/commands.ts src/views/Reports.tsx src/components/builder/RiskRegister.tsx src/components/EvidenceLedger.tsx
git commit -m "refactor(tara): share one save-dialog path across every export"
```

---

### Task 3: Store — `loadProject` and `importProject`

**Files:**
- Modify: `src/lib/store.tsx` (`AppCtx` interface ~line 104–160; `openProject` ~line 1360; provider `value` ~line 1487)
- Modify: `src/lib/commands.test.ts` (`stubApp`, ~line 40) and `src/components/Shell.test.tsx` (its `AppContext` stub) — add the two members so the stubs keep satisfying the type.

**Interfaces:**
- Produces on `AppContext`:
  - `loadProject: (id: string) => Promise<Project | null>` — reads from storage (Tauri `load_project` or the web store), normalised through `ensureProtectedProjectState`, surfaces storage warnings as `openProject` does today, never applies.
  - `importProject: (project: Project) => Promise<Project | null>` — cancels a pending autosave timer, normalises, persists, refreshes, clears history, applies, `setView("tara")`; `null` if persistence failed.

- [ ] **Step 1: Implement**

In the `AppCtx` interface after `deleteProject:`:

```ts
  /** Reads a stored project without opening it (dashboard export, import conflict checks). */
  loadProject: (id: string) => Promise<Project | null>;
  /** Persists a project read from a file under its own id and opens it. Replaces a same-id project. */
  importProject: (project: Project) => Promise<Project | null>;
```

In the provider, extract the load half of `openProject`:

```ts
  const loadProject = useCallback(async (id: string): Promise<Project | null> => {
    if (isTauri()) {
      try {
        const stored = await invoke<StoredLoadResult<Project>>("load_project", { id });
        notifyStorageWarning(stored.warning, stored.recovered);
        return ensureProtectedProjectState(stored.data);
      } catch (error) {
        notifyStorageWarning(persistenceErrorMessage("Project could not be opened", error));
        return null;
      }
    }
    const stored = webStore().load(id);
    return stored ? ensureProtectedProjectState(stored) : null;
  }, [notifyStorageWarning]);

  const openProject = useCallback(async (id: string) => {
    const p = await loadProject(id);
    if (!p) return;
    clearHistory();
    applyCurrent(p);
    // Persist additive protected schemas immediately when an older project
    // is opened, instead of waiting for an unrelated analytical edit.
    void persistProject(p);
    setView("tara");
  }, [loadProject, clearHistory, applyCurrent, persistProject]);

  const importProject = useCallback(async (incoming: Project): Promise<Project | null> => {
    // A pending autosave for the project being replaced must not write the old copy
    // back after the import — the same hazard deleteProject guards against.
    if (saveTimer.current && currentRef.current?.id === incoming.id) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    const p = ensureProtectedProjectState(incoming);
    if (!await persistProject(p)) return null;
    await refreshProjects();
    clearHistory();
    applyCurrent(p);
    setView("tara");
    return p;
  }, [persistProject, refreshProjects, clearHistory, applyCurrent]);
```

Keep `openProject`'s existing `notifyStorageWarning` ordering semantics (warning before apply). Add `loadProject, importProject` to the provider `value` object and to its dependency list.

Test stubs: in `src/lib/commands.test.ts` `stubApp` add `loadProject: async () => null,` and `importProject: async () => null,`; do the same in `src/components/Shell.test.tsx`'s stub.

- [ ] **Step 2: Typecheck and run the suite**

Run: `npx tsc --noEmit && npx vitest run src/lib/store.test.ts src/lib/commands.test.ts src/components/Shell.test.tsx && npm run test:run` — PASS.

- [ ] **Step 3: Commit**

```bash
git add src/lib/store.tsx src/lib/commands.test.ts src/components/Shell.test.tsx
git commit -m "feat(tara): load and import projects through the store"
```

---

### Task 4: Import and export flows

**Files:**
- Create: `src/lib/project-exchange.ts`
- Test: `src/lib/project-exchange.test.ts`

**Interfaces:**
- Consumes: `parseProjectFile`, `projectPackage`, `projectPackageFilename` (Task 1); `saveTextFile`, `pickTextFile` (Task 2); `AppContext` with `projects`, `loadProject`, `importProject`, `toast`, `feasibilityMethod` (Task 3).
- Produces:
  - `type ImportOutcome = "imported" | "replaced" | "cancelled" | "invalid" | "failed"`
  - `importProjectFlow(app: AppContext, deps?: { pick?: typeof pickTextFile; confirm?: (message: string) => boolean }): Promise<ImportOutcome>`
  - `exportProjectFlow(app: AppContext, project: Project, deps?: { save?: typeof saveTextFile }): Promise<boolean>`
  - `exportProjectByIdFlow(app: AppContext, id: string, deps?: { save?: typeof saveTextFile }): Promise<boolean>`

- [ ] **Step 1: Write the failing tests**

Create `src/lib/project-exchange.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { exportProjectByIdFlow, exportProjectFlow, importProjectFlow } from "./project-exchange";
import { projectMeta } from "./engine";
import { makeProject } from "./__fixtures__/project";
import type { AppContext } from "./store";
import type { Project } from "./types";

function fakeApp(over: Partial<AppContext> = {}) {
  const toasts: string[] = [];
  const imported: Project[] = [];
  const app = {
    projects: [],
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

  it("imports a project whose id is new without asking", async () => {
    const project = makeProject({ id: "prj-new", name: "Gateway" });
    let asked = false;
    const { app, toasts, imported } = fakeApp();
    await expect(importProjectFlow(app, { pick: file(project), confirm: () => { asked = true; return false; } })).resolves.toBe("imported");
    expect(asked).toBe(false);
    expect(imported.map((entry) => entry.id)).toEqual(["prj-new"]);
    expect(toasts).toEqual(["Project imported"]);
  });

  it("asks before replacing a project with the same id, and replaces on yes", async () => {
    const project = makeProject({ id: "prj-1", name: "Gateway" });
    const messages: string[] = [];
    const { app, toasts, imported } = fakeApp({ projects: [projectMeta(project, "max")] });
    await expect(importProjectFlow(app, { pick: file(project), confirm: (message) => { messages.push(message); return true; } })).resolves.toBe("replaced");
    expect(messages).toEqual(['Replace the existing project "Gateway"? Its current contents will be overwritten.']);
    expect(imported).toHaveLength(1);
    expect(toasts).toEqual(["Project replaced"]);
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
});

describe("export flows", () => {
  it("writes the package under the revision filename and toasts once", async () => {
    const project = makeProject({ id: "prj-1", name: "Gateway TARA" });
    const written: { filename: string; kind: string; filter: string; content: string }[] = [];
    const { app, toasts } = fakeApp();
    const save = async (filename: string, content: string, kind: "markdown" | "json" | "csv", filter: string) => { written.push({ filename, content, kind, filter }); return true; };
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
    expect(toasts).toEqual(["Export failed: Error: disk full"]);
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/lib/project-exchange.test.ts` — FAIL: cannot resolve `./project-exchange`.

- [ ] **Step 3: Implement `src/lib/project-exchange.ts`**

```ts
// oxTARA — project import/export flows over AppContext. Dialogs are injectable so the
// decisions (shape check, id conflict, confirm, toast wording) are unit-tested without a DOM.
import { parseProjectFile, projectPackage, projectPackageFilename } from "./project-file";
import { pickTextFile, saveTextFile } from "./file-exchange";
import type { AppContext } from "./store";
import type { Project } from "./types";

export type ImportOutcome = "imported" | "replaced" | "cancelled" | "invalid" | "failed";

interface ImportDeps {
  pick?: typeof pickTextFile;
  confirm?: (message: string) => boolean;
}

interface ExportDeps {
  save?: typeof saveTextFile;
}

const defaultConfirm = (message: string) => (typeof window === "undefined" ? false : window.confirm(message));

export async function importProjectFlow(app: AppContext, deps: ImportDeps = {}): Promise<ImportOutcome> {
  const pick = deps.pick ?? pickTextFile;
  const confirm = deps.confirm ?? defaultConfirm;
  const picked = await pick("oxTARA project", ["json"]);
  if (!picked) return "cancelled";
  const parsed = parseProjectFile(picked.text);
  if (!parsed.ok) {
    app.toast(parsed.error, "error");
    return "invalid";
  }
  const existing = app.projects.find((meta) => meta.id === parsed.project.id);
  if (existing && !confirm(`Replace the existing project "${existing.name}"? Its current contents will be overwritten.`)) {
    app.toast("Import cancelled", "info");
    return "cancelled";
  }
  const stored = await app.importProject(parsed.project);
  if (!stored) return "failed"; // persistProject already toasted the storage error
  app.toast(existing ? "Project replaced" : "Project imported", "success");
  return existing ? "replaced" : "imported";
}

export async function exportProjectFlow(app: AppContext, project: Project, deps: ExportDeps = {}): Promise<boolean> {
  const save = deps.save ?? saveTextFile;
  try {
    const written = await save(projectPackageFilename(project), projectPackage(project, app.feasibilityMethod), "json", "JSON");
    if (written) app.toast("Project package exported", "success");
    return written;
  } catch (error) {
    app.toast(`Export failed: ${String(error)}`, "error");
    return false;
  }
}

export async function exportProjectByIdFlow(app: AppContext, id: string, deps: ExportDeps = {}): Promise<boolean> {
  const project = await app.loadProject(id);
  if (!project) {
    app.toast("Project could not be read for export", "error");
    return false;
  }
  return exportProjectFlow(app, project, deps);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/lib/project-exchange.test.ts && npx tsc --noEmit && npm run test:run` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/project-exchange.ts src/lib/project-exchange.test.ts
git commit -m "feat(tara): import and export flows for project files"
```

---

### Task 5: Command palette — import command, export through the flow

**Files:**
- Modify: `src/lib/commands.ts` (`exportProject`; command registrations ~line 450)
- Test: `src/lib/commands.test.ts`

**Interfaces:**
- Consumes: `importProjectFlow`, `exportProjectFlow` (Task 4).
- Produces: command `project:import`, label "Import project…", group "Project", always enabled.

- [ ] **Step 1: Write the failing test**

In `src/lib/commands.test.ts`, inside the `describe("baseCommands")` block:

```ts
  it("offers Import project… regardless of whether a project is open", () => {
    const closed = findCommand(baseCommands(stubApp({ current: null })), "project:import");
    expect(closed.label).toBe("Import project…");
    expect(closed.enabled?.() ?? true).toBe(true);
    const open = findCommand(baseCommands(stubApp({ current: makeProject() })), "project:import");
    expect(open.enabled?.() ?? true).toBe(true);
  });
```

(`makeProject` is already imported in that file; `findCommand` exists there.) `PROJECT_SCOPED_IDS` must NOT gain `project:import` — the command is not project-scoped.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/commands.test.ts` — FAIL: `no command with id "project:import"`.

- [ ] **Step 3: Implement**

In `src/lib/commands.ts`:
- Replace the JSON branch of `exportProject` so `kind === "json"` delegates: at the top of `exportProject`, `if (kind === "json") { await exportProjectFlow(app, project); return; }` and keep the Markdown branch as written in Task 2. Import `exportProjectFlow, importProjectFlow` from `./project-exchange`; drop `projectPackage`/`projectPackageFilename` imports if now unused.
- Register, next to `project:close` (find the existing "Project" group commands):

```ts
  commands.push({
    id: "project:import",
    label: "Import project…",
    group: "Project",
    run: () => { void importProjectFlow(app); },
  });
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/lib/commands.test.ts && npx tsc --noEmit && npm run test:run` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/commands.ts src/lib/commands.test.ts
git commit -m "feat(tara): import project from the command palette"
```

---

### Task 6: Dashboard — Import button and per-project Export

**Files:**
- Modify: `src/views/Dashboard.tsx` (imports ~line 13–17; header ~line 145; card top ~line 193)
- Create: `src/views/Dashboard.test.tsx`

**Interfaces:**
- Consumes: `importProjectFlow`, `exportProjectByIdFlow` (Task 4); `IconDownload`, `IconFile` from `../components/icons`.

- [ ] **Step 1: Write the failing test**

Create `src/views/Dashboard.test.tsx`:

```tsx
// Static render of the dashboard with a mocked store — enough to pin the two file-exchange
// affordances (header Import, per-card Export) and their accessible names.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Dashboard } from "./Dashboard";

vi.mock("../lib/store", () => ({
  useApp: () => ({
    projects: [{ id: "prj-1", name: "Gateway TARA", updatedAt: "2026-09-07T00:00:00Z", itemCount: 1, description: "", vehicleType: "Passenger car" }],
    current: null,
    feasibilityMethod: "max",
    createProject: async () => null,
    openProject: async () => {},
    deleteProject: async () => true,
    setView: () => {},
    toast: () => {},
    loadProject: async () => null,
    importProject: async () => null,
  }),
}));

describe("Dashboard file exchange controls", () => {
  it("renders the Import button and a labelled Export action on each project card", () => {
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("Import project…");
    expect(html).toContain('aria-label="Export Gateway TARA"');
    expect(html).toContain('aria-label="Delete Gateway TARA"');
  });
});
```

Confirm `Dashboard` is a named export; if it is the default export, adjust the import. If the render path reads any other `app` member (run the test and read the error), add it to the mock with an inert value.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/views/Dashboard.test.tsx` — FAIL: "Import project…" / export label not found.

- [ ] **Step 3: Implement**

`src/views/Dashboard.tsx`:
- Imports: add `IconDownload, IconFile` to the icons import; add `import { exportProjectByIdFlow, importProjectFlow } from "../lib/project-exchange";`.
- Header: wrap the existing primary button so the two sit together:

```tsx
        <div className="row gap-8">
          <Button variant="subtle" icon={<IconFile size={15} />} onClick={() => void importProjectFlow(app)}>Import project…</Button>
          <Button variant="primary" icon={<IconPlus size={16} />} onClick={() => setShowNew(true)}>
            Start an analysis
          </Button>
        </div>
```

- Card top, before the Delete button:

```tsx
                  <button className="icon-btn" title="Export project" aria-label={`Export ${project.name}`} onClick={(event) => { event.stopPropagation(); void exportProjectByIdFlow(app, project.id); }}>
                    <IconDownload size={15} />
                  </button>
```

Keep the two icon buttons adjacent inside the existing `project-card-top` row (wrap them in `<div className="row gap-4">` if the layout needs it; check `.project-card-top` in `src/styles/views.css` — it is a flex row with `justify-content: space-between`, so a wrapper keeps the status pill left and the actions right).

- [ ] **Step 4: Run tests, typecheck, style lint**

Run: `npx vitest run src/views/Dashboard.test.tsx && npx tsc --noEmit && npm run lint:styles && npm run test:run` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/views/Dashboard.tsx src/views/Dashboard.test.tsx
git commit -m "feat(tara): import and export projects from the dashboard"
```

---

### Task 7: Verification, browser check and documentation

**Files:**
- Create: `artifacts/project-file-exchange-2026-09-07/README.md` (+ screenshots)
- Modify: `docs/product/2026-09-07-engineering-workflow.md`, `README.md`

- [ ] **Step 1: Run every gate**

```bash
npx tsc --noEmit && npm run lint:styles && npm run test:run && npm run build
```

- [ ] **Step 2: Browser check**

Start `npm run dev` detached, open `http://localhost:1420` in Chrome (localStorage persistence), and verify with screenshots:
1. Dashboard shows "Import project…" and each card has Export next to Delete.
2. Export from a card downloads `<name>-TARA-R<n>.json` (browser download; if the sandbox blocks it, note the toast instead).
3. Import that same file: the replace prompt names the project; Cancel leaves the project untouched and toasts "Import cancelled"; repeat and Replace → "Project replaced", project opens with references intact.
4. Edit the file's `id` and `name` in a copy, import it → "Project imported", a second card appears.
5. Import a non-project JSON → error toast with the parser sentence.
6. ⌘K → "Import project…" is listed with no project open.
Stop the server afterwards and close the tab.

- [ ] **Step 3: Write the artifacts README** (what was checked, screenshot names, test count, limits: no Excel/CSV import, keep-id semantics, native dialogs not re-run if that is the case).

- [ ] **Step 4: Update docs**

Append to `docs/product/2026-09-07-engineering-workflow.md`:

```markdown
## Project file exchange delivered

Engineers can import a TARA from any file oxTARA writes (the Report Studio package, the on-disk document, or a bare project) from the dashboard or the command palette. The project keeps its id; a same-id project is replaced only after an explicit confirmation, so a re-import never silently overwrites work. Every project card exports the full package without opening the project, and Report Studio, the risk register and the evidence ledger now share one save-dialog path.

Validation: <N> frontend tests, typecheck, style lint and production build passed. Browser evidence is under `artifacts/project-file-exchange-2026-09-07/`.
```

README.md Features: add one sentence to the Persistence bullet about import/export from the dashboard.

- [ ] **Step 5: Commit**

```bash
git add artifacts/project-file-exchange-2026-09-07 docs/product/2026-09-07-engineering-workflow.md README.md
git commit -m "docs(tara): record project file exchange delivery evidence"
```
