# Shared Controls Registry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a cybersecurity control a project-wide record (`project.controls`) that several threats link to, with one status and owner per control, a migration that merges exact-title duplicates, a pick-to-link editor, registry actions and a threats column in the Controls view.

**Architecture:** The registry is a new array on the project; a threat holds `controlLinks` (`{ controlId, attackPathIds? }`). A pure module `src/lib/controls.ts` owns the factory, the resolver (`controlsOf`), the producers' helper (`linkControlsByTitle`), the registry actions and the storage-boundary migration `ensureProjectControls`. The work is staged so every commit compiles and tests pass: the model and migration land first (Task 1), the lib consumers switch and the boundary is wired (Task 2), the components follow (Task 3), registry actions and the report appendix are added (Task 4), then the legacy field, module and names are removed (Task 5), then verification and docs (Task 6). Between Tasks 2 and 3 the running app compiles but the threat card shows no controls; that window is closed by Task 3 on the same branch.

**Tech Stack:** Tauri v2 (Rust stores opaque JSON; unchanged), React 19, TypeScript, Vitest (node environment; component tests via `renderToStaticMarkup`), style-token lint (`npm run lint:styles`).

**Spec:** `docs/superpowers/specs/2026-09-08-shared-controls-registry-design.md`

## Global Constraints

- `src/lib/**` never imports from `src/components` or `src/views`; `src/lib/controls.ts` imports only `./uid` and `./types` (plus `./record-refs` for `matchControls`, which must not create a cycle — `record-refs.ts` imports only `./types`).
- Commit messages are the conventional subjects given per task, nothing else — no trailer lines of any kind.
- Tests never assert on generated ids or timestamps; fixtures come from `src/lib/__fixtures__/project.ts`.
- CSS uses tokens only (`npm run lint:styles` must print `Styles OK.`); no raw colours, font sizes or radii.
- Status order and labels, verbatim: `["proposed", "planned", "implemented", "verified", "rejected"]` → "Proposed", "Planned", "Implemented", "Verified", "Rejected".
- Mutation labels, verbatim: "Add control", "Link control", "Unlink control", "Edit control", "Update control status", "Update control owner", "New control", "Merge control", "Delete control".
- Migrated controls keep their mitigation id; new controls use `uid("ctl")`. The reference prefix stays `MT`; retired ids never get their number reused.
- Merge rule (`mergedStatus`): least advanced non-rejected status (proposed < planned < implemented < verified); "rejected" only when every input is rejected; description and owner = first non-empty.
- The AI-evidence entity kind literal stays `"mitigation"` (stored records carry it); only the identifiers in code change.
- Gates before every commit: `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`.

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/types.ts` | `Control`, `ControlStatus`, `ControlLink`; `Project.controls`; `ThreatScenario.controlLinks` and transient `pendingControlTitles` |
| `src/lib/controls.ts` (new) | statuses/labels, `newControl`, `normalizeControlTitle`, `controlsOf`, `activeControls`, `isImplemented`, `controlEvidenceEntity`, `linkedAttackPathIds`, `pruneControlLinks`, `mergeControlLinks`, `controlUsage`, `mergedStatus`, `linkControlsByTitle`, `resolvePendingControls`, `matchControls`, `unlinkControl`, `mergeControls`, `deleteControl`, `ensureProjectControls`; from Task 5 also the legacy string repair |
| `src/lib/mitigations.ts` | legacy; shrinks in Task 2, deleted in Task 5 |
| `src/lib/record-refs.ts` | MT walk over the registry |
| `src/lib/store.tsx` | boundary order; `resolvePendingControls` at both `withRecordRefs` choke points |
| `src/lib/engine.ts`, `reporting.ts`, `evidence.ts`, `generation.ts`, `catalog.ts`, `architecture-threats.ts`, `continuous-operations.ts`, `ai.ts`, `search.ts`, `assessment-changes.ts`, `assessment-diff.ts` | read through `controlsOf`, produce through `pendingControlTitles` / `linkControlsByTitle` |
| `src/lib/controls-register.ts` | one row per control with its threats |
| `src/components/builder/AssetEditor.tsx` | add-control input with suggestions, link rows, control modal |
| `src/components/builder/ControlsRegister.tsx` | threats column, New / Merge into… / Delete |
| `src/components/builder/RiskRegister.tsx`, `src/views/TARAView.tsx` | focus a control row from a search hit |
| `src/components/ReportDocument.tsx` | per-threat control lines; engineering "Controls" appendix |
| `src/styles/views.css` | `.control-add`, `.control-suggestions` |
| `src/lib/__fixtures__/project.ts` | `makeControl`, `makeControlLink` |

---

### Task 1: Control model, registry module and migration

**Files:**
- Modify: `src/lib/types.ts` (after `Mitigation`, ~line 305; `ThreatScenario` ~307; `Project` ~378)
- Create: `src/lib/controls.ts`, `src/lib/controls.test.ts`
- Modify: `src/lib/__fixtures__/project.ts`, `src/lib/record-refs.ts:20-32`, `src/lib/engine.ts` (`newProject`)
- Test: `src/lib/controls.test.ts`, `src/lib/record-refs.test.ts`

**Interfaces:**
- Produces (types): `ControlStatus`, `Control`, `ControlLink`, `Project.controls?: Control[]`, `ThreatScenario.controlLinks?: ControlLink[]`, `ThreatScenario.pendingControlTitles?: string[]`, `MitigationStatus = ControlStatus` (alias until Task 5).
- Produces (`controls.ts`): `CONTROL_STATUSES`, `CONTROL_STATUS_LABELS`, `isControlStatus(v): v is ControlStatus`, `newControl(partial?): Control`, `normalizeControlTitle(title): string`, `isImplemented(c): boolean`, `controlEvidenceEntity(c): { title; description? }`, `findControl(project, id)`, `findControlByTitle(project, title)`, `ResolvedControl = { control: Control; link: ControlLink }`, `controlsOf(project, threat): ResolvedControl[]`, `activeControls(project, threat): ResolvedControl[]`, `linkedAttackPathIds(threat, link): string[]`, `controlUsage(project): Map<string, { threatIds: string[] }>`, `mergedStatus(statuses): ControlStatus`, `linkControlsByTitle(project, threat, titles): Control[]` (mutates in place, returns the controls newly linked), `resolvePendingControls(project): Project` (pure; same object when nothing staged), `ensureProjectControls(project): Project` (pure; same object when clean).
- Produces (fixtures): `makeControl(over?)`, `makeControlLink(over?)`.
- The transitional rule until Task 5: migrated threats keep `mitigations: []` so every unswitched consumer still compiles and sees an empty list.

- [ ] **Step 1: Types.** In `src/lib/types.ts`, directly after the `Mitigation` interface add:

```ts
export type ControlStatus = "proposed" | "planned" | "implemented" | "verified" | "rejected";
/** A project-wide cybersecurity control. One record, one status, however many threats link to it. */
export interface Control {
  id: string;                 // migrated records keep their mitigation id; new ones uid("ctl")
  title: string;
  description?: string;
  status: ControlStatus;
  owner?: string;
}
/** A threat's use of a registry control. Empty/absent attackPathIds means "the whole threat". */
export interface ControlLink {
  controlId: string;
  attackPathIds?: string[];
}
```

Change `export type MitigationStatus = ...` to `export type MitigationStatus = ControlStatus;` (keep the name for now; Task 5 removes it). In `ThreatScenario` add after `mitigations: Mitigation[];`:

```ts
  /** Registry controls this threat relies on. Absent only on records written before the registry. */
  controlLinks?: ControlLink[];
  /**
   * Transient: control titles a producer (catalog, AI, architecture rules, attack knowledge)
   * staged for this threat. `resolvePendingControls` turns them into registry links at the
   * store's write choke points and removes the field; it is never persisted or hashed.
   */
  pendingControlTitles?: string[];
```

In `Project` add after `riskModel?: RiskModel;`:

```ts
  /** The controls registry. Absent only on projects stored before it existed; the boundary adds it. */
  controls?: Control[];
```

- [ ] **Step 2: Failing tests** — create `src/lib/controls.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  activeControls, controlsOf, controlUsage, ensureProjectControls, findControlByTitle, isImplemented,
  linkControlsByTitle, linkedAttackPathIds, mergedStatus, newControl, resolvePendingControls,
} from "./controls";
import { makeAsset, makeAttackPath, makeControl, makeControlLink, makeItem, makeMitigation, makeProject, makeThreat } from "./__fixtures__/project";
import type { AiEvidenceRecord, Project } from "./types";

function twoThreatProject(): Project {
  // T1 has A (planned, owner Ada, linked to p1) and B; T2 has A again (implemented, no owner) and C (rejected).
  const p1 = makeAttackPath({ id: "p1" });
  const t1 = makeThreat({ id: "t1", attackPaths: [p1], mitigations: [
    makeMitigation({ id: "m-a1", title: "Signed firmware", status: "planned", owner: "Ada", attackPathIds: ["p1", "gone"] }),
    makeMitigation({ id: "m-b", title: "Secure boot", status: "proposed" }),
  ] });
  const t2 = makeThreat({ id: "t2", mitigations: [
    makeMitigation({ id: "m-a2", title: "signed firmware ", status: "implemented", description: "HSM-backed" }),
    makeMitigation({ id: "m-c", title: "Debug lock", status: "rejected" }),
  ] });
  const evidence: AiEvidenceRecord = {
    id: "ev-1", createdAt: "2026-01-01T00:00:00.000Z", generationKind: "mitigations", actionLabel: "x", source: "built-in",
    provider: { id: "built-in", label: "Built-in", model: "n/a" } as AiEvidenceRecord["provider"],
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
    expect(a).toMatchObject({ title: "Signed firmware", status: "planned", owner: "Ada", description: "HSM-backed" });
    const [t1, t2] = migrated.items[0].assets[0].threatScenarios;
    expect(t1.controlLinks).toEqual([{ controlId: "m-a1", attackPathIds: ["p1"] }, { controlId: "m-b" }]);
    expect(t2.controlLinks).toEqual([{ controlId: "m-a1" }, { controlId: "m-c" }]);
    expect(t1.mitigations).toEqual([]);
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
  it("adds an empty registry to a project without one and repairs dangling or duplicate links", () => {
    const threat = makeThreat({ attackPaths: [makeAttackPath({ id: "p1" })], controlLinks: [{ controlId: "missing" }, { controlId: "c1", attackPathIds: ["p1", "gone"] }, { controlId: "c1" }] });
    const project = makeProject({ controls: [makeControl({ id: "c1" }), { id: "c2", title: "Odd", status: "nope" } as never], items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const migrated = ensureProjectControls(project);
    expect(migrated.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: "c1", attackPathIds: ["p1"] }]);
    expect(migrated.controls!.find((c) => c.id === "c2")!.status).toBe("proposed");
    const bare = makeProject(); delete (bare as { controls?: unknown }).controls;
    expect(ensureProjectControls(bare).controls).toEqual([]);
  });
  it("does not mutate its input", () => {
    const input = twoThreatProject();
    const snapshot = JSON.stringify(input);
    ensureProjectControls(input);
    expect(JSON.stringify(input)).toBe(snapshot);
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
```

- [ ] **Step 3: Fixtures.** In `src/lib/__fixtures__/project.ts` add `import { newControl } from "../controls";`, import the `Control` and `ControlLink` types, and after `makeMitigation`:

```ts
export function makeControl(over: Partial<Control> = {}): Control {
  return { ...newControl({ title: "Fixture control" }), ...over };
}

export function makeControlLink(over: Partial<ControlLink> & Pick<ControlLink, "controlId">): ControlLink {
  return { ...over };
}
```

- [ ] **Step 4: Run the test to see it fail.** `npx vitest run src/lib/controls.test.ts` — expected: module not found.

- [ ] **Step 5: Implement `src/lib/controls.ts`:**

```ts
// oxTARA — the controls registry.
//
// A control is a project-wide record (`project.controls`); a threat only links to it
// (`threat.controlLinks`) and says which of its attack paths the control addresses. This
// module owns the factory, the resolver every consumer reads through, the title-based
// helper every producer writes through, and the storage-boundary migration that folds the
// former per-threat mitigation records into the registry.
import { uid } from "./uid";
import type { AiEvidenceRecord, Control, ControlLink, ControlStatus, Project, ThreatScenario } from "./types";

export const CONTROL_STATUSES: readonly ControlStatus[] = ["proposed", "planned", "implemented", "verified", "rejected"];

export const CONTROL_STATUS_LABELS: Record<ControlStatus, string> = {
  proposed: "Proposed", planned: "Planned", implemented: "Implemented", verified: "Verified", rejected: "Rejected",
};

export function isControlStatus(value: unknown): value is ControlStatus {
  return typeof value === "string" && (CONTROL_STATUSES as readonly string[]).includes(value);
}

export function newControl(partial: Partial<Control> = {}): Control {
  return {
    id: partial.id ?? uid("ctl"),
    title: partial.title ?? "Control",
    description: partial.description,
    status: partial.status ?? "proposed",
    owner: partial.owner,
  };
}

export function normalizeControlTitle(title: string): string {
  return title.trim().toLocaleLowerCase();
}

export function isImplemented(control: Pick<Control, "status">): boolean {
  return control.status === "implemented" || control.status === "verified";
}

/** The part of a control whose change means AI-generated content was edited; status/owner are bookkeeping. */
export function controlEvidenceEntity(control: Control): { title: string; description?: string } {
  return { title: control.title, description: control.description };
}

export function findControl(project: Pick<Project, "controls">, id: string): Control | undefined {
  return project.controls?.find((control) => control.id === id);
}

export function findControlByTitle(project: Pick<Project, "controls">, title: string): Control | undefined {
  const key = normalizeControlTitle(title);
  return project.controls?.find((control) => normalizeControlTitle(control.title) === key);
}

export interface ResolvedControl { control: Control; link: ControlLink }

/** A threat's controls in link order; a link whose control is gone is skipped, never thrown on. */
export function controlsOf(project: Pick<Project, "controls">, threat: Pick<ThreatScenario, "controlLinks">): ResolvedControl[] {
  const out: ResolvedControl[] = [];
  for (const link of threat.controlLinks ?? []) {
    const control = findControl(project, link.controlId);
    if (control) out.push({ control, link });
  }
  return out;
}

export function activeControls(project: Pick<Project, "controls">, threat: Pick<ThreatScenario, "controlLinks">): ResolvedControl[] {
  return controlsOf(project, threat).filter(({ control }) => control.status !== "rejected");
}

/** The link's ids that still name an attack path of `threat` — never read `link.attackPathIds` directly. */
export function linkedAttackPathIds(threat: Pick<ThreatScenario, "attackPaths">, link: Pick<ControlLink, "attackPathIds">): string[] {
  if (!link.attackPathIds?.length) return [];
  const live = new Set(threat.attackPaths.map((path) => path.id));
  return link.attackPathIds.filter((id) => live.has(id));
}

export interface ControlUsage { threatIds: string[] }

/** Which threats link each registry control, in document order; unlinked controls map to an empty list. */
export function controlUsage(project: Project): Map<string, ControlUsage> {
  const usage = new Map<string, ControlUsage>();
  for (const control of project.controls ?? []) usage.set(control.id, { threatIds: [] });
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    for (const link of threat.controlLinks ?? []) usage.get(link.controlId)?.threatIds.push(threat.id);
  }
  return usage;
}

const STATUS_RANK: Record<ControlStatus, number> = { proposed: 0, planned: 1, implemented: 2, verified: 3, rejected: 4 };

/** Least advanced non-rejected status, so a merge never promotes; rejected only when every input is. */
export function mergedStatus(statuses: readonly ControlStatus[]): ControlStatus {
  const active = statuses.filter((status) => status !== "rejected");
  if (!active.length) return statuses.length ? "rejected" : "proposed";
  return active.reduce((min, status) => (STATUS_RANK[status] < STATUS_RANK[min] ? status : min));
}

/**
 * Links `threat` to one control per title: a registry control with the same normalised
 * title anywhere in the project is reused, otherwise a proposed one is created. Mutates
 * `project.controls` and `threat.controlLinks` in place (callers hold a draft from
 * `mutateProject` or freshly built objects). Returns the controls newly linked to this threat.
 */
export function linkControlsByTitle(project: Project, threat: ThreatScenario, titles: readonly string[]): Control[] {
  project.controls ??= [];
  threat.controlLinks ??= [];
  const linked = new Set(threat.controlLinks.map((link) => link.controlId));
  const added: Control[] = [];
  for (const raw of titles) {
    const title = raw.trim();
    if (!title) continue;
    let control = findControlByTitle(project, title);
    if (!control) {
      control = newControl({ title });
      project.controls.push(control);
    }
    if (linked.has(control.id)) continue;
    linked.add(control.id);
    threat.controlLinks.push({ controlId: control.id });
    added.push(control);
  }
  return added;
}

/** Turns every staged `pendingControlTitles` into registry links. Same object back when nothing is staged. */
export function resolvePendingControls(project: Project): Project {
  const staged = project.items.some((item) => item.assets.some((asset) => asset.threatScenarios.some((threat) => threat.pendingControlTitles !== undefined)));
  if (!staged) return project;
  const registry: Project = { ...project, controls: [...(project.controls ?? [])] };
  registry.items = project.items.map((item) => ({
    ...item,
    assets: item.assets.map((asset) => ({
      ...asset,
      threatScenarios: asset.threatScenarios.map((threat) => {
        if (threat.pendingControlTitles === undefined) return threat;
        const { pendingControlTitles, ...rest } = threat;
        const resolved: ThreatScenario = { ...rest, controlLinks: [...(threat.controlLinks ?? [])] };
        linkControlsByTitle(registry, resolved, pendingControlTitles);
        return resolved;
      }),
    })),
  }));
  return registry;
}

// ------------------------------------------------------------------ migration

/** An optional free-text field: anything that is not a string, and any blank, becomes absent. */
function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalIdList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((id): id is string => typeof id === "string");
  return ids.length ? ids : undefined;
}

interface LegacyRecord { id: string; title: string; status: ControlStatus; owner?: string; description?: string; attackPathIds?: string[] }

/** Builds field by field — the input is stored JSON, never spread. Blank titles are dropped. */
function legacyRecord(entry: unknown): LegacyRecord | null {
  if (typeof entry !== "object" || entry === null) return null;
  const rec = entry as Record<string, unknown>;
  const title = typeof rec.title === "string" ? rec.title.trim() : "";
  if (!title) return null;
  return {
    id: typeof rec.id === "string" && rec.id ? rec.id : uid("ctl"),
    title,
    status: isControlStatus(rec.status) ? rec.status : "proposed",
    owner: optionalText(rec.owner),
    description: optionalText(rec.description),
    attackPathIds: optionalIdList(rec.attackPathIds),
  };
}

function repairControl(entry: unknown): Control | null {
  const rec = legacyRecord(entry);
  return rec ? { id: rec.id, title: rec.title, description: rec.description, status: rec.status, owner: rec.owner } : null;
}

function legacyMitigations(threat: ThreatScenario): unknown[] {
  const raw = (threat as { mitigations?: unknown }).mitigations;
  return Array.isArray(raw) ? raw : [];
}

function cleanLink(threat: ThreatScenario, link: ControlLink, byId: Map<string, Control>, seen: Set<string>): ControlLink | null {
  if (!byId.has(link.controlId) || seen.has(link.controlId)) return null;
  seen.add(link.controlId);
  const ids = linkedAttackPathIds(threat, link);
  return ids.length ? { controlId: link.controlId, attackPathIds: ids } : { controlId: link.controlId };
}

function sameLinks(a: readonly ControlLink[] | undefined, b: readonly ControlLink[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((link, i) => link.controlId === b[i].controlId && JSON.stringify(link.attackPathIds ?? null) === JSON.stringify(b[i].attackPathIds ?? null));
}

/**
 * Storage-boundary migration and repair. Folds every per-threat mitigation record into the
 * registry (first record per normalised title becomes the control and keeps its id; later
 * ones merge into it and their ids are retired), gives every threat its links, remaps
 * AI-evidence references to retired ids, deletes their reference-map entries, drops links
 * to missing controls and duplicate links, prunes linked attack-path ids, and defaults the
 * registry to []. Returns the SAME object when nothing needed to change. Until the legacy
 * field is removed from the type, a migrated threat keeps `mitigations: []`.
 */
export function ensureProjectControls(project: Project): Project {
  let changed = project.controls === undefined;
  const controls: Control[] = [];
  for (const entry of project.controls ?? []) {
    const control = repairControl(entry);
    if (!control) { changed = true; continue; }
    if (JSON.stringify(control) !== JSON.stringify(entry)) changed = true;
    controls.push(control);
  }
  const byId = new Map(controls.map((control) => [control.id, control]));
  const byTitle = new Map(controls.map((control) => [normalizeControlTitle(control.title), control]));
  const retired = new Map<string, string>();

  const items = project.items.map((item) => ({
    ...item,
    assets: item.assets.map((asset) => ({
      ...asset,
      threatScenarios: asset.threatScenarios.map((threat) => {
        const seen = new Set<string>();
        const links: ControlLink[] = [];
        for (const link of threat.controlLinks ?? []) {
          const clean = cleanLink(threat, link, byId, seen);
          if (clean) links.push(clean);
        }
        const legacy = legacyMitigations(threat);
        for (const entry of legacy) {
          const rec = legacyRecord(entry);
          if (!rec) continue;
          const key = normalizeControlTitle(rec.title);
          let control = byTitle.get(key);
          if (!control) {
            control = { id: rec.id, title: rec.title, description: rec.description, status: rec.status, owner: rec.owner };
            controls.push(control); byId.set(control.id, control); byTitle.set(key, control);
          } else {
            if (control.id !== rec.id) retired.set(rec.id, control.id);
            control.status = mergedStatus([control.status, rec.status]);
            control.description ??= rec.description;
            control.owner ??= rec.owner;
          }
          const clean = cleanLink(threat, { controlId: control.id, attackPathIds: rec.attackPathIds }, byId, seen);
          if (clean) links.push(clean);
        }
        if (!legacy.length && sameLinks(threat.controlLinks, links)) return threat;
        changed = true;
        return { ...threat, mitigations: [], controlLinks: links };
      }),
    })),
  }));
  if (!changed) return project;

  const aiEvidence = project.aiEvidence?.map((record): AiEvidenceRecord => ({
    ...record,
    linkedEntities: record.linkedEntities.map((ref) => (ref.kind === "mitigation" && ref.id && retired.has(ref.id) ? { ...ref, id: retired.get(ref.id)! } : ref)),
  }));
  const recordRefs = project.recordRefs
    ? { ...project.recordRefs, byId: Object.fromEntries(Object.entries(project.recordRefs.byId).filter(([id]) => !retired.has(id))) }
    : undefined;
  return {
    ...project,
    items,
    controls,
    ...(aiEvidence ? { aiEvidence } : {}),
    ...(recordRefs ? { recordRefs } : {}),
  };
}
```

Note for the implementer: the "same object" test passes because a clean threat is returned by identity and `changed` stays false; a threat with `mitigations: []` and matching links is clean. The `controls` array is rebuilt but only returned when `changed` is true.

- [ ] **Step 6: `newProject` and the reference walk.** In `src/lib/engine.ts` `newProject`, add `controls: [],` next to `items`. In `src/lib/record-refs.ts` `recordIds`, after the `for (const item of project.items)` loop add:

```ts
  for (const control of project.controls ?? []) yield [control.id, "MT"];
```

Keep the legacy `for (const mitigation of threat.mitigations)` yield until Task 5 (migrated threats hold an empty list, so it yields nothing for them). Add to `src/lib/record-refs.test.ts`:

```ts
  it("numbers registry controls MT after the item tree and keeps a migrated control's number", () => {
    const project = withRecordRefs(makeProject({ controls: [makeControl({ id: "c1" }), makeControl({ id: "c2" })] }));
    expect(project.recordRefs!.byId.c1).toBe("MT-001");
    expect(project.recordRefs!.byId.c2).toBe("MT-002");
    const migrated = withRecordRefs(ensureProjectControls(withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [
      makeThreat({ mitigations: [makeMitigation({ id: "m1", title: "Same" })] }), makeThreat({ mitigations: [makeMitigation({ id: "m2", title: "same" })] }),
    ] })] })] }))));
    expect(migrated.recordRefs!.byId.m1).toBe("MT-001");
    expect(migrated.recordRefs!.byId.m2).toBeUndefined();
    expect(migrated.recordRefs!.next.MT).toBe(3);
  });
```

- [ ] **Step 7: Run** `npx vitest run src/lib/controls.test.ts src/lib/record-refs.test.ts` — expected PASS. Then `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run` (all existing tests still pass: nothing reads the new fields yet).

- [ ] **Step 8: Commit** — `feat(tara): add the controls registry model and its storage migration`.

---
### Task 2: Read and write every control through the registry (lib layer, boundary wired)

**Files:**
- Modify: `src/lib/controls.ts` (add `pruneControlLinks`, `mergeControlLinks`), `src/lib/engine.ts:8,244-272,299,408-420,607-613,629`, `src/lib/reporting.ts:12,212-214,353` and the `reportFingerprint` hashed object (~line 150), `src/lib/evidence.ts:2,174-184`, `src/lib/generation.ts:4,64-80,156-162`, `src/lib/catalog.ts:7,790,817`, `src/lib/architecture-threats.ts:2,38,107,115,131`, `src/lib/continuous-operations.ts:40,615-640`, `src/lib/ai.ts:463`, `src/lib/search.ts:18-34,185-191`, `src/lib/assessment-changes.ts:1-5,49,86-88`, `src/lib/assessment-diff.ts:10-19`, `src/lib/store.tsx:78-82,402`
- Test: `src/lib/controls.test.ts`, `engine.test.ts`, `reporting.test.ts`, `evidence.test.ts`, `generation.test.ts`, `catalog.test.ts`, `architecture-threats.test.ts`, `continuous-operations.test.ts`, `search.test.ts`, `assessment-changes.test.ts`, `store.test.ts`

**Interfaces:**
- Consumes: everything Task 1 exports.
- Produces: `pruneControlLinks(threat): ControlLink[]`, `mergeControlLinks(lists: readonly (readonly ControlLink[])[], attackPaths): ControlLink[]`; search kind `"control"`; `SearchHit` of kind `"control"` has `view: "tara"`, `ref`, and `context` = linked threat references joined by " · " or "Unlinked"; the store runs `ensureProjectMitigations → ensureProjectControls → resolvePendingControls → withRecordRefs` at load and `resolvePendingControls → withRecordRefs` on every edit.
- Field names on `ProjectSummary` and `PriorityRiskRow` are unchanged in this task (`mitigationCount`, `implementedMitigationCount`) but now count registry controls; Task 5 renames them.
- Producers stage titles in `pendingControlTitles`; only `applyGeneratedItems`' "mitigations" kind and `updateThreatFromKnowledge` link directly because they already hold the project.

- [ ] **Step 1: Failing tests.** Add to `src/lib/controls.test.ts`:

```ts
describe("link maintenance", () => {
  it("prunes links to deleted paths and merges duplicate lists keeping the first link per control", () => {
    const attackPaths = [makeAttackPath({ id: "p1" })];
    const threat = makeThreat({ attackPaths, controlLinks: [{ controlId: "c1", attackPathIds: ["p1", "gone"] }, { controlId: "c2" }] });
    const pruned = pruneControlLinks(threat);
    expect(pruned).toEqual([{ controlId: "c1", attackPathIds: ["p1"] }, { controlId: "c2" }]);
    expect(pruned[1]).toBe(threat.controlLinks![1]);
    expect(mergeControlLinks([[{ controlId: "c1", attackPathIds: ["gone"] }], [{ controlId: "c1", attackPathIds: ["p1"] }, { controlId: "c3" }]], attackPaths))
      .toEqual([{ controlId: "c1" }, { controlId: "c3" }]);
  });
});
```

Rewrite the existing mitigation cases so each one builds the registry shape (a `controls` array on the project and `controlLinks` on the threat) and asserts the same behaviour:
- `engine.test.ts:274` "counts … mitigations": project with `controls: [makeControl({ id: "c1", status: "implemented" }), makeControl({ id: "c2" })]`, two threats both linking `c1` → `mitigationCount` 2 (distinct controls, not 3 links) and `implementedMitigationCount` 1.
- `engine.test.ts:352, 373, 583`: treated ⇔ `activeControls` non-empty — a threat linking only a rejected control is untreated; linking an implemented one is treated.
- `engine.test.ts:593, 601`: summary counts and the Markdown lines — the section header is now `_Controls:_` and each line is `- [MT-001] Title — Status · owner`.
- `reporting.test.ts` priority rows (`mitigationCount`/`implementedMitigationCount`/`treatmentState` "covered") through links; add a fingerprint case: two projects identical except one control's status differ in `reportFingerprint`; a project whose `controls` is `[]` hashes the same as before (the legacy golden `fp1-aa5da715210e13f2` must still pass unchanged).
- `evidence.test.ts`: a ref `{ kind: "mitigation", id: "c1", parentId: "t1" }` resolves to the registry control's `{ title, description }`; a status change is still "accepted"; a title edit is "edited"; a legacy ref without `id` resolves by title through the threat's links.
- `generation.test.ts:35, 55`: the "mitigations" kind links by title — a title already in the registry is reused (no new control), the evidence refs carry the control ids; `toThreat` stages `pendingControlTitles` from bare titles or `{ title }` records and drops the rest.
- `catalog.test.ts:184`: `draftThreats` / `draftAsset` stage `pendingControlTitles` equal to the template's strings and carry no links.
- `architecture-threats.test.ts:94`: consolidation merges `controlLinks` (first link per control), prunes to the surviving paths, and stages the recommendation title.
- `continuous-operations.test.ts:211`: applying knowledge links the threat to controls by title and reuses an existing registry control with the same title.
- `search.test.ts:517`: one hit per registry control, `kind: "control"`, `id` = control id, `ref` "MT-001", `context` "TS-001 · TS-002" for a control linked from two threats and "Unlinked" for none; no `"mitigation"` hits are produced.
- `assessment-changes.test.ts:167`: a link change (a threat gains a control) shows under "Threat and controls" with a "Controls" field; sealing a baseline whose snapshot still holds legacy `mitigations` records and comparing against the migrated live project reports no change when nothing was edited.
- `store.test.ts:59`: legacy strings become registry controls with references; a staged `pendingControlTitles` on a project passed through `ensureProtectedProjectState` becomes links and the field is gone.

- [ ] **Step 2: Run** the touched test files — expected: the new cases fail (`pruneControlLinks` missing, `_Controls:_` absent, control hits absent, etc.).

- [ ] **Step 3: `controls.ts` additions:**

```ts
/** Every link of `threat` with dangling path ids dropped; clean links come back by identity. */
export function pruneControlLinks(threat: Pick<ThreatScenario, "attackPaths" | "controlLinks">): ControlLink[] {
  return (threat.controlLinks ?? []).map((link) => {
    const ids = linkedAttackPathIds(threat, link);
    if (ids.length === (link.attackPathIds?.length ?? 0)) return link;
    return ids.length ? { controlId: link.controlId, attackPathIds: ids } : { controlId: link.controlId };
  });
}

/** Union of several link lists (first link per control wins), pruned against `attackPaths`. */
export function mergeControlLinks(lists: readonly (readonly ControlLink[])[], attackPaths: ThreatScenario["attackPaths"]): ControlLink[] {
  const seen = new Set<string>();
  const merged: ControlLink[] = [];
  for (const list of lists) for (const link of list) {
    if (seen.has(link.controlId)) continue;
    seen.add(link.controlId);
    merged.push(link);
  }
  return pruneControlLinks({ attackPaths, controlLinks: merged });
}
```

- [ ] **Step 4: Engine.** Replace the import on line 8 with `import { activeControls, controlsOf, CONTROL_STATUS_LABELS, isImplemented } from "./controls";`. In `summarizeProject` delete the two `threat.mitigations` lines inside the loop and, after the loops, set `mitigationCount = (p.controls ?? []).length; implementedMitigationCount = (p.controls ?? []).filter(isImplemented).length;`. In `projectReadiness` change `activeMitigations(threat).length > 0` to `activeControls(p, threat).length > 0` (use the function's project parameter name). In `newThreat` add `controlLinks: partial.controlLinks,` and `pendingControlTitles: partial.pendingControlTitles,` (both may stay undefined — `canonicalJson` drops undefined keys, so fingerprints of fixtures do not move). In `generateReport` replace the mitigation block with:

```ts
        const resolved = controlsOf(p, threat);
        if (resolved.length) {
          push();
          push("_Controls:_");
          resolved.forEach(({ control }) => {
            const owner = control.owner?.trim() ? ` · ${esc(control.owner.trim())}` : "";
            push(`- [${recordRef(p, control.id) ?? "—"}] ${esc(control.title)} — ${CONTROL_STATUS_LABELS[control.status]}${owner}`);
          });
        }
```

and in the treatment section compute `const linked = controlsOf(p, threat);` and print `controls defined (${linked.length}, ${linked.filter(({ control }) => isImplemented(control)).length} implemented)` / `⚠ no controls` in place of the mitigation wording (keep the rest of the line intact).

- [ ] **Step 5: Reporting.** Import `activeControls, controlsOf, isImplemented` from `./controls` instead of `./mitigations`. In `priorityRisks`: `const linked = controlsOf(project, threat);` then `mitigationCount: linked.length, implementedMitigationCount: linked.filter(({ control }) => isImplemented(control)).length, treatmentState: … activeControls(project, threat).length ? "covered" : "gap"`. In `reportReadiness` replace `activeMitigations(threat).length === 0` with `activeControls(project, threat).length === 0`. In `reportFingerprint`, inside the hashed object after the `riskModel` conditional spread add:

```ts
      // Control status/owner used to live inside `items` and were hashed there; the registry
      // moves them out, so it is hashed here. Conditional on non-empty so a project without
      // controls keeps its pre-registry fingerprint.
      ...(project.controls?.length ? { controls: project.controls } : {}),
```

- [ ] **Step 6: Evidence.** Import `controlEvidenceEntity, controlsOf, findControl` from `./controls`. Replace the `ref.kind === "mitigation"` block body with:

```ts
  if (ref.kind === "mitigation") {
    if (ref.id) {
      const control = findControl(project, ref.id);
      return control ? controlEvidenceEntity(control) : undefined;
    }
    // Legacy string-equality semantics: an older ref carries only the title, not an id.
    const threat = findThreat(project, ref.parentId);
    return threat && controlsOf(project, threat).some(({ control }) => control.title === ref.label) ? ref.label : undefined;
  }
```

- [ ] **Step 7: Producers.**
  - `generation.ts`: import `controlEvidenceEntity, linkControlsByTitle` from `./controls`. In `toThreat` replace the `mitigations:` property with `pendingControlTitles:` holding the same filtered title list (bare strings or `{ title }` records; everything else dropped). Replace the "mitigations" kind block with:

```ts
  } else if (kind === "mitigations") {
    const target = findThreat(project, context.threatId);
    if (!target) return { linkedEntities, count: 0 };
    const inserted = linkControlsByTitle(project, target, items.map(String));
    linkedEntities.push(...inserted.map((control) => createEvidenceEntityRef("mitigation", controlEvidenceEntity(control), control.title, control.id, target.id)));
```

    and keep `count` as the number of inserted controls the way the block computed it before.
  - `catalog.ts`: drop the `mitigationsFromTitles` import; in `draftAsset` (line ~790) and `draftThreats` (line ~817) replace `mitigations: mitigationsFromTitles(th.mitigations)` with `pendingControlTitles: [...th.mitigations]`.
  - `architecture-threats.ts`: import `mergeControlLinks` from `./controls` (drop the four mitigation imports). `materializeArchitectureThreat`: `pendingControlTitles: [generated.recommendation]` instead of `mitigations:`. In `refreshArchitectureThreat` replace the `mitigations` computation and property with `controlLinks: mergeControlLinks(all.map((threat) => threat.controlLinks ?? []), attackPaths), pendingControlTitles: uniqueStrings([...all.flatMap((threat) => threat.pendingControlTitles ?? []), generated.recommendation])`. In `preservationScore`: `const extraControls = Math.max(0, (threat.controlLinks?.length ?? 0) - 1) * 2;`.
  - `continuous-operations.ts`: import `linkControlsByTitle` from `./controls`; rewrite `updateThreatFromKnowledge`:

```ts
function updateThreatFromKnowledge(project: Project, threatId: string, attackSteps: string[], mitigations: string[]): { project: Project; found: boolean } {
  let found = false;
  const registry: Project = { ...project, controls: [...(project.controls ?? [])] };
  registry.items = project.items.map((item) => ({
    ...item,
    assets: item.assets.map((asset) => ({
      ...asset,
      threatScenarios: asset.threatScenarios.map((threat) => {
        if (threat.id !== threatId) return threat;
        found = true;
        const existingAttackSteps = threat.attackMethod?.split("\n").map((step) => step.trim()).filter(Boolean) ?? [];
        const attackMethod = uniqueAssuranceValues([...existingAttackSteps, ...attackSteps]).join("\n");
        const next: ThreatScenario = { ...threat, attackMethod: attackMethod || undefined, controlLinks: [...(threat.controlLinks ?? [])] };
        linkControlsByTitle(registry, next, mitigations);
        return next;
      }),
    })),
  }));
  return { project: registry, found };
}
```

  - `ai.ts:463`: `mitigations: t.pendingControlTitles ?? []` (the offline draft builds threats with `draftAsset`, whose controls are staged titles).

- [ ] **Step 8: Search.** Add `| "control"` to `SearchKind` (keep `"mitigation"` until Task 5). Import `controlUsage` from `./controls`. Delete the per-threat mitigation loop and, after the item tree loop (before `const elements = …`), add:

```ts
  const usage = controlUsage(project);
  for (const control of project.controls ?? []) {
    const threatRefs = (usage.get(control.id)?.threatIds ?? []).map((id) => recordRef(project, id)).filter((ref): ref is string => !!ref);
    hits.push({
      kind: "control", id: control.id, label: control.title,
      context: threatRefs.length ? threatRefs.join(" · ") : "Unlinked", view: "tara", ref: recordRef(project, control.id),
    });
  }
```

- [ ] **Step 9: Baseline comparison.** In `assessment-changes.ts` import `ensureProjectControls` from `./controls` and `ensureProjectMitigations` from `./mitigations`. Change the destructuring to `const { attackPaths: _paths, pendingControlTitles: _pending, ...threatContent } = threat;`. In `compareAssessmentBaseline`, after the verification line, normalise the snapshot: `const before = assessmentRecords(ensureProjectControls(ensureProjectMitigations(baseline.snapshot)));` (a baseline sealed before the registry otherwise has no links to diff, and would read as every control removed). In `assessment-diff.ts` `FIELD_LABELS` add `controlLinks: "Controls", controlId: "Control",`.

- [ ] **Step 10: Store boundary.** In `store.tsx` change `ensureProtectedProjectState` to

```ts
  return withRecordRefs(resolvePendingControls(ensureProjectControls(ensureProjectMitigations(ensureProjectContinuousAssurance(ensureProjectGovernance(project))))));
```

with the comment updated to say why the order matters (strings → records → registry → staged titles → references). At the second choke point (line ~402, `const next = withRecordRefs(fn(prev));`) change to `const next = withRecordRefs(resolvePendingControls(fn(prev)));` so a producer that pushed a threat with staged titles is resolved on the very edit that inserted it.

- [ ] **Step 11: Gates and commit.** `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run` — all green. Commit `feat(tara): read and write every control through the project registry`.

---
### Task 3: Threat card, Controls view, report lines and search navigation

**Files:**
- Modify: `src/lib/controls.ts` (add `matchControls`), `src/lib/controls-register.ts` (rewrite rows), `src/components/builder/AssetEditor.tsx:10-15,84-91,116-130,283-330,440-475,488-504,594-642,805-850,865-868`, `src/components/builder/ControlsRegister.tsx`, `src/components/builder/RiskRegister.tsx:14-16,54-57`, `src/views/TARAView.tsx:27,51-52,136-146,297-303`, `src/components/ReportDocument.tsx:27,248,255,355-363`, `src/styles/views.css` (after `.mitigation-item` rules, ~line 217)
- Test: `src/lib/controls.test.ts`, `src/lib/controls-register.test.ts`, `src/components/builder/ControlsRegister.test.tsx`, `src/components/builder/AssetEditor.test.tsx`, `src/components/ReportDocument.test.tsx`

**Interfaces:**
- Produces: `matchControls(project, query, excludeIds: readonly string[], refOf: (id: string) => string | undefined): Control[]` — case-insensitive substring on title or reference, excluding `excludeIds`, at most 8, ordered by title.
- Produces (`controls-register.ts`): `ControlsRow = { id; ref; title; status; owner; description; threats: { id; ref; title; assetName; itemName; itemId; assetId; risk: RiskValue | null }[]; maxRisk: RiskValue | null; linkedPaths: number; target: SearchHit }`, ordered by status, then `maxRisk` descending (null last), then title; `filterControlsRegister(rows, query, status)` matches title, owner, ref, description and any threat title/ref; `controlsRegisterCsv(rows)` headers `["Ref", "Control", "Status", "Owner", "Threats", "Highest threat risk", "Linked attack paths", "Description", "Control ID"]` with threats as references joined by "; ".
- Produces (`AssetEditor.tsx` exports): `buildControlDraft(initial: Control | undefined, draft: { title; description; owner; attackPathIds: string[] }, offeredPathIds?: readonly string[]): { control: Control; attackPathIds: string[] | undefined }`.
- Produces (`RiskRegister` prop): `focus?: { mode: "register" | "changes" | "controls"; id?: string }` — applied in an effect; `ControlsRegister` accepts `highlightId?: string` and renders that row with class `is-selected` and `aria-current="true"`.
- Selection kinds: the "mitigation" record selection is no longer produced or rendered; `mitigationRemovalSelection` and the mitigation branch of `reconcileRecordSelection` are deleted, `threatIdToExpandFor` handles `attackPath` only.

- [ ] **Step 1: Failing tests.**
  - `controls.test.ts`: `matchControls` — matches "boot" and "mt-2" (reference), excludes linked ids, caps at 8, orders by title.
  - `controls-register.test.ts`: rewrite the five cases for the new row shape: one row per control with `threats` listing both linking threats and their refs, `maxRisk` the higher of the two, unlinked control has `threats: []` and sorts by status then title; `linkedPaths` counts only live paths across all links; filter by a threat's ref; CSV header and a row with `"TS-001; TS-002"`; risk from the project's model.
  - `ControlsRegister.test.tsx:21`: static render shows the summary counts, a row with `MT-001`, its threats cell with two `TS-` references as buttons, "Unlinked" for an unlinked control, the status select and owner input; a `highlightId` row carries `is-selected`.
  - `AssetEditor.test.tsx`: replace the four mitigation-selection cases (108, 318, 341, 512) with: `threatIdToExpandFor` on an attackPath selection; `buildControlDraft` trims and drops blanks and filters offered path ids; `reconcileRecordSelection` on damage/threat/attackPath only. Replace 525 with: the threat card renders each linked control's reference, title, status select and owner field, and "shared · 2 threats" for a control linked from two threats (mock `current` with `controls` and two threats linking the same id); the add-control input open state renders the suggestion list from `matchControls` (export a pure `controlSuggestions(project, threat, query, refOf)` if needed to keep the render static).
  - `ReportDocument.test.tsx:189, 230, 240, 247`: the per-threat list reads through links (`controls` on the project, `controlLinks` on the threat); the column header is "Controls".

- [ ] **Step 2: Run** those files — expected failures on the missing exports and the new markup.

- [ ] **Step 3: `matchControls`** in `controls.ts`:

```ts
/** Registry controls matching `query` by title or reference, excluding `excludeIds`, at most 8, by title. */
export function matchControls(project: Pick<Project, "controls">, query: string, excludeIds: readonly string[], refOf: (id: string) => string | undefined): Control[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const excluded = new Set(excludeIds);
  return (project.controls ?? [])
    .filter((control) => !excluded.has(control.id)
      && (control.title.toLocaleLowerCase().includes(needle) || (refOf(control.id) ?? "").toLocaleLowerCase().includes(needle)))
    .sort((a, b) => a.title.localeCompare(b.title))
    .slice(0, 8);
}
```

- [ ] **Step 4: `controls-register.ts`** — rewrite `buildControlsRegister`:

```ts
export function buildControlsRegister(project: Project, method: FeasibilityMethod): ControlsRow[] {
  const model = riskModelOf(project);
  const usage = new Map<string, ControlsRow["threats"]>();
  const linkedPaths = new Map<string, number>();
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const risk = threatRisk(asset, threat, method, model);
    for (const link of threat.controlLinks ?? []) {
      const list = usage.get(link.controlId) ?? [];
      list.push({ id: threat.id, ref: recordRef(project, threat.id) ?? "", title: threat.title, assetName: asset.name, itemName: item.name, itemId: item.id, assetId: asset.id, risk });
      usage.set(link.controlId, list);
      linkedPaths.set(link.controlId, (linkedPaths.get(link.controlId) ?? 0) + linkedAttackPathIds(threat, link).length);
    }
  }
  const rows = (project.controls ?? []).map((control): ControlsRow => {
    const threats = usage.get(control.id) ?? [];
    const risks = threats.map((t) => t.risk).filter((r): r is RiskValue => r !== null);
    return {
      id: control.id, ref: recordRef(project, control.id) ?? "", title: control.title, status: control.status,
      owner: control.owner ?? "", description: control.description ?? "", threats,
      maxRisk: risks.length ? (Math.max(...risks) as RiskValue) : null,
      linkedPaths: linkedPaths.get(control.id) ?? 0,
      target: { kind: "control", id: control.id, label: control.title, context: threats.length ? threats.map((t) => t.ref).filter(Boolean).join(" · ") : "Unlinked", view: "tara", ref: recordRef(project, control.id) },
    };
  });
  return rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (b.maxRisk ?? 0) - (a.maxRisk ?? 0) || a.title.localeCompare(b.title));
}
```

`filterControlsRegister`: reference match over `[row.ref, ...row.threats.map((t) => t.ref)]`; text match over `[row.title, row.owner, row.description, row.ref, ...row.threats.flatMap((t) => [t.title, t.ref, t.assetName, t.itemName])]`. `controlsRegisterCsv`: the headers above; values `[row.ref, row.title, CONTROL_STATUS_LABELS[row.status], row.owner, row.threats.map((t) => t.ref || t.title).join("; "), row.maxRisk === null ? "Unassessed" : `${row.maxRisk} — ${RISK_NAMES[row.maxRisk]}`, row.linkedPaths, row.description, row.id]`. Imports switch to `./controls`.

- [ ] **Step 5: `ControlsRegister.tsx`.** Props gain `highlightId?: string`. Status/owner edits go to the registry:

```ts
  const editControl = (id: string, mutate: (control: Control) => void, label: string) =>
    app.mutateProject((p) => { const control = p.controls?.find((c) => c.id === id); if (control) mutate(control); }, label);
```

Table columns: "Control", "Threats", "Highest risk", "Status", "Owner". The threats cell renders one button per threat — `<button className="table-row-action" onClick={() => onOpen({ kind: "threat", id: t.id, label: t.title, context: `${t.itemName} › ${t.assetName}`, view: "tara", itemId: t.itemId, assetId: t.assetId, threatId: t.id, ref: t.ref })} aria-label={`Open ${t.ref} ${t.title}`}><RecordRef value={t.ref} /></button>` — or the text "Unlinked" (`<Pill tone="warn">Unlinked</Pill>`) when empty. The control cell is plain text (reference + title + `N linked attack paths`), no navigation. Row `className={row.id === highlightId ? "is-selected" : undefined}` and `aria-current={row.id === highlightId ? "true" : undefined}`. Labels: "Update control status" / "Update control owner"; footnote "One row per control. Status and owner track implementation and are editable here; threat risk is read-only and comes from the assessed attack paths."; empty state "No controls recorded yet" / "Add controls to a threat scenario to build your controls register."

- [ ] **Step 6: `RiskRegister.tsx`** — accept `focus`, apply it:

```ts
export function RiskRegister({ project, method, onOpen, focus }: { project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit) => void; focus?: { mode: "register" | "changes" | "controls"; id?: string } }) {
  const [mode, setMode] = useState<"register" | "changes" | "controls">(focus?.mode ?? "register");
  useEffect(() => { if (focus) setMode(focus.mode); }, [focus]);
```

and pass `highlightId={focus?.mode === "controls" ? focus.id : undefined}` to `ControlsRegister`.

- [ ] **Step 7: `TARAView.tsx`** — a control hit opens the register on the Controls mode. Add state `const [registerFocus, setRegisterFocus] = useState<{ mode: "controls"; id: string } | null>(() => app.pendingSelection?.kind === "control" ? { mode: "controls", id: app.pendingSelection.id } : null);` and initialise `showRegister` to `app.pendingSelection?.kind === "control"`. In the pending-selection effect, before `resolveTaraSelectionOnEffect` is applied:

```ts
    if (pending?.kind === "control") {
      setShowRegister(true);
      setRegisterFocus({ mode: "controls", id: pending.id });
      return;
    }
```

Pass `focus={registerFocus ?? undefined}` to `<RiskRegister>`; in its `onOpen` handler add `setRegisterFocus(null)` before `setShowRegister(false)`.

- [ ] **Step 8: `AssetEditor.tsx`.**
  - Imports: types `Control`, `ControlLink`, `ControlStatus`; from `../../lib/controls`: `CONTROL_STATUSES, CONTROL_STATUS_LABELS, controlUsage, controlsOf, linkControlsByTitle, matchControls, newControl, pruneControlLinks` and `type ResolvedControl`. Drop the `mitigations` imports and the `Mitigation`/`MitigationStatus` types.
  - `buildThreatRecord` (~line 90): keep `mitigations: initial?.mitigations ?? []` (transitional) and add `controlLinks: initial?.controlLinks ?? []`.
  - Replace `buildMitigationRecord` with:

```ts
export function buildControlDraft(
  initial: Control | undefined,
  draft: { title: string; description: string; owner: string; attackPathIds: string[] },
  offeredPathIds?: readonly string[],
): { control: Control; attackPathIds: string[] | undefined } {
  const offered = offeredPathIds && new Set(offeredPathIds);
  const attackPathIds = offered ? draft.attackPathIds.filter((id) => offered.has(id)) : draft.attackPathIds;
  return {
    control: { ...(initial ?? newControl()), title: draft.title.trim(), description: draft.description.trim() || undefined, owner: draft.owner.trim() || undefined },
    attackPathIds: attackPathIds.length ? attackPathIds : undefined,
  };
}
```

  - Rename `MitigationModal` → `ControlModal` with props `initial?: ResolvedControl` and `onSave: (control: Control, attackPathIds: string[] | undefined) => void`; seed state from `initial?.control` and `initial?.link.attackPathIds`; title "Edit control" / "Add control"; `save` calls `const { control, attackPathIds } = buildControlDraft(initial?.control, …)`.
  - Delete `mitigationRemovalSelection` and the last line of `reconcileRecordSelection` (return `null` for any other kind); `threatIdToExpandFor`: only `selection.kind === "attackPath"`.
  - State: `editingControl: { resolved: ResolvedControl; threatId: string } | null`, `controlDraft`, `controlThreatId`. `const usage = useMemo(() => (app.current ? controlUsage(app.current) : new Map()), [app.current]);`
  - Handlers (project-level, because controls live on the project):

```ts
  const threatIn = (p: Project, threatId: string) => p.items.find((i) => i.id === itemId)?.assets.find((x) => x.id === asset.id)?.threatScenarios.find((x) => x.id === threatId);
  const saveControl = (threatId: string, control: Control, attackPathIds: string[] | undefined) => app.mutateProject((p) => {
    p.controls ??= [];
    const idx = p.controls.findIndex((c) => c.id === control.id);
    if (idx >= 0) p.controls[idx] = control; else p.controls.push(control);
    const t = threatIn(p, threatId);
    if (!t) return;
    t.controlLinks ??= [];
    const link = t.controlLinks.find((l) => l.controlId === control.id);
    if (link) link.attackPathIds = attackPathIds; else t.controlLinks.push({ controlId: control.id, attackPathIds });
  }, "Edit control");
  const unlinkFromThreat = (threatId: string, controlId: string) => mutate((a) => {
    const t = a.threatScenarios.find((x) => x.id === threatId);
    if (t) t.controlLinks = (t.controlLinks ?? []).filter((l) => l.controlId !== controlId);
  }, "Unlink control");
  const linkExisting = (threatId: string, controlId: string) => mutate((a) => {
    const t = a.threatScenarios.find((x) => x.id === threatId);
    if (t && !(t.controlLinks ?? []).some((l) => l.controlId === controlId)) t.controlLinks = [...(t.controlLinks ?? []), { controlId }];
  }, "Link control");
  const addControl = (threatId: string) => {
    const title = controlDraft.trim();
    if (!title) return;
    app.mutateProject((p) => { const t = threatIn(p, threatId); if (t) linkControlsByTitle(p, t, [title]); }, "Add control");
    setControlDraft(""); setControlThreatId(null);
  };
  const setControlStatus = (id: string, status: ControlStatus) => app.mutateProject((p) => { const c = p.controls?.find((x) => x.id === id); if (c) c.status = status; }, "Update control status");
  const setControlOwner = (id: string, owner: string) => app.mutateProject((p) => { const c = p.controls?.find((x) => x.id === id); if (c) c.owner = owner; }, "Update control owner");
```

    `removePath`: replace `t.mitigations = pruneLinkedPaths(t);` with `t.controlLinks = pruneControlLinks(t);`. Delete `saveMitigation`, `removeMitigation`, `addMitigation`.
  - Rows (section title "Controls"):

```tsx
                <div className="section-title section-title-sub">Controls</div>
                {controlsOf(app.current ?? { controls: [] }, t).length === 0 && <div className="muted small mb-6">None yet.</div>}
                <ul className="mitigation-list">
                  {controlsOf(app.current ?? { controls: [] }, t).map(({ control, link }) => {
                    const shared = usage.get(control.id)?.threatIds.length ?? 1;
                    return (
                      <li key={control.id} className="mitigation-item fs-sm">
                        <RecordRef value={refOf(control.id)} />
                        <span>{control.title}{shared > 1 && <small className="muted"> · shared · {shared} threats</small>}</span>
                        <Select className="mitigation-status" aria-label={`Status of ${control.title}`} value={control.status}
                          onChange={(e) => setControlStatus(control.id, e.target.value as ControlStatus)}
                          options={CONTROL_STATUSES.map((s) => ({ value: s, label: CONTROL_STATUS_LABELS[s] }))} />
                        <TextInput className="mitigation-owner" aria-label={`Owner of ${control.title}`} placeholder="Owner" value={control.owner ?? ""}
                          onChange={(e) => setControlOwner(control.id, e.target.value)} />
                        <IconBtn icon={<IconEdit size={13} />} title="Edit" onClick={() => { setEditingControl({ resolved: { control, link }, threatId: t.id }); setOpen("control"); }} />
                        <button className="icon-btn mitigation-remove-btn" title="Unlink" aria-label={`Unlink control: ${control.title}`} onClick={() => unlinkFromThreat(t.id, control.id)}><IconTrash size={12} /></button>
                      </li>
                    );
                  })}
                </ul>
                {controlThreatId === t.id ? (
                  <div className="control-add">
                    <div className="row">
                      <input className="input" autoFocus aria-label="Control title" value={controlDraft} onChange={(e) => setControlDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") addControl(t.id); if (e.key === "Escape") { setControlThreatId(null); setControlDraft(""); } }} placeholder="Add a control…" />
                      <Button size="sm" onClick={() => addControl(t.id)}>Add</Button>
                    </div>
                    {suggestions.length > 0 && (
                      <ul className="control-suggestions" aria-label="Existing controls">
                        {suggestions.map((c) => (
                          <li key={c.id}><button type="button" onClick={() => { linkExisting(t.id, c.id); setControlDraft(""); setControlThreatId(null); }}>
                            <RecordRef value={refOf(c.id)} /> {c.title} <small>{CONTROL_STATUS_LABELS[c.status]}</small></button></li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <Button variant="ghost" size="sm" icon={<IconPlus size={13} />} onClick={() => { setControlThreatId(t.id); setControlDraft(""); }}>Add control</Button>
                )}
```

    with `const suggestions = controlThreatId === t.id && app.current ? matchControls(app.current, controlDraft, (t.controlLinks ?? []).map((l) => l.controlId), refOf) : [];` computed inside the threat map. The modal: `<ControlModal open={open === "control"} onClose={() => setOpen(null)} initial={editingControl?.resolved} attackPaths={…same lookup by editingControl?.threatId…} refOf={refOf} onSave={(control, ids) => { if (editingControl) saveControl(editingControl.threatId, control, ids); }} />`.
  - `recordDomId("mitigation", …)` / `isRecordSelected(…, "mitigation", …)` uses go away with the row rewrite.

- [ ] **Step 9: `ReportDocument.tsx`.** Import `CONTROL_STATUS_LABELS, controlsOf, isImplemented` from `../lib/controls`. Column header "Mitigations" → "Controls". Replace the per-threat list with `controlsOf(project, threat)` mapping `({ control })` to the same `<li>` (reference, title, status label, owner).

- [ ] **Step 10: CSS** in `src/styles/views.css` after the `.mitigation-item.is-selected` rule:

```css
.control-add { position: relative; }
.control-suggestions { list-style: none; margin: 4px 0 0; padding: 4px; border: 1px solid var(--border-default); border-radius: var(--radius-md); background: var(--surface-overlay); box-shadow: var(--shadow-float); }
.control-suggestions li button { width: 100%; display: flex; gap: var(--space-2); align-items: center; padding: var(--space-2) var(--space-3); border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; border-radius: var(--radius-sm); }
.control-suggestions li button:hover, .control-suggestions li button:focus-visible { background: var(--surface-raised); }
.control-suggestions small { margin-left: auto; color: var(--text-tertiary); }
.controls-table tr.is-selected { background: var(--surface-raised); }
```

(`--space-2`, `--space-3`, `--radius-sm`, `--radius-md`, `--text-tertiary`, `--surface-*`, `--border-default`, `--shadow-float` all exist in `tokens.css`; run `npm run lint:styles`.)

- [ ] **Step 11: Gates and commit.** All three gates green. Commit `feat(tara): link registry controls from the threat card and list their threats in the Controls view`.

---
### Task 4: Registry actions, report appendix and baseline records for controls

**Files:**
- Modify: `src/lib/controls.ts` (add `unlinkControl`, `mergeControls`, `deleteControl`), `src/components/builder/ControlsRegister.tsx`, `src/components/ReportDocument.tsx` (section 04, after the per-asset blocks), `src/styles/report.css` (next to `.report-risk-table`), `src/lib/assessment-changes.ts:26-40,84-88`
- Test: `src/lib/controls.test.ts`, `src/components/builder/ControlsRegister.test.tsx`, `src/components/ReportDocument.test.tsx`, `src/lib/assessment-changes.test.ts`

**Interfaces:**
- Produces: `unlinkControl(threat, controlId): void`; `mergeControls(project, sourceId, targetId): boolean` (mutates in place; false when either id is missing or equal); `deleteControl(project, id): boolean` (removes the control and every link; false when missing). Both remap `aiEvidence` refs from the removed id to the survivor (merge) or leave them dangling (delete — `linkedEntity` then returns undefined, which the evidence view already renders as "removed").
- Produces (`ControlsRegister`): "New control" (inline title input, label "New control"), per row "Merge into…" select (label "Merge control") and "Delete" button (label "Delete control"; `window.confirm` naming the linked threats when any).
- Produces (report): engineering edition appendix `<table className="report-risk-table report-controls-table">` with columns Ref, Control, Status, Owner, Threats.
- Produces (baseline): one `AssessmentRecord` per registry control, key `control/<id>`, target kind `"control"`, group `"Control"` = `{ title, description, status, owner }`.

- [ ] **Step 1: Failing tests.**
  - `controls.test.ts`:

```ts
describe("registry actions", () => {
  function registry() {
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
    expect(project.controls.map((c) => c.id)).toEqual(["a"]);
    expect(project.controls[0]).toMatchObject({ status: "planned", owner: "Ada", description: "desc-b" });
    const [t1, t2] = project.items[0].assets[0].threatScenarios;
    expect(t1.controlLinks).toEqual([{ controlId: "a", attackPathIds: ["p1"] }]);
    expect(t2.controlLinks).toEqual([{ controlId: "a" }]);
    expect(mergeControls(project, "a", "a")).toBe(false);
    expect(mergeControls(project, "zz", "a")).toBe(false);
  });
  it("deletes a control and every link to it", () => {
    const project = registry();
    expect(deleteControl(project, "b")).toBe(true);
    expect(project.controls.map((c) => c.id)).toEqual(["a"]);
    expect(project.items[0].assets[0].threatScenarios.map((t) => t.controlLinks)).toEqual([[{ controlId: "a", attackPathIds: ["p1"] }], []]);
    expect(deleteControl(project, "b")).toBe(false);
  });
  it("unlinks one threat without touching the registry", () => {
    const project = registry();
    unlinkControl(project.items[0].assets[0].threatScenarios[0], "b");
    expect(project.items[0].assets[0].threatScenarios[0].controlLinks).toEqual([{ controlId: "a", attackPathIds: ["p1"] }]);
    expect(project.controls.length).toBe(2);
  });
});
```

  - `ControlsRegister.test.tsx`: the static render includes a "New control" button, a "Merge into…" select per row whose options list the other controls by reference and title, and a "Delete" button with `aria-label="Delete control MT-002 B"`.
  - `ReportDocument.test.tsx`: the engineering edition renders `report-controls-table` with one row per control showing reference, title, status label, owner and the linked threat references; the supplier edition does not render it.
  - `assessment-changes.test.ts`: change one control's status between baseline and project → exactly one change, `label` = the control title, `fields` = `["Control"]`, `target.kind` = `"control"`, and no threat-level change; a control added to the registry (unlinked) appears as "added".

- [ ] **Step 2: Run** those files — expected failures.

- [ ] **Step 3: `controls.ts` actions:**

```ts
export function unlinkControl(threat: ThreatScenario, controlId: string): void {
  threat.controlLinks = (threat.controlLinks ?? []).filter((link) => link.controlId !== controlId);
}

function remapEvidence(project: Project, from: string, to: string): void {
  for (const record of project.aiEvidence ?? []) {
    for (const ref of record.linkedEntities) if (ref.kind === "mitigation" && ref.id === from) ref.id = to;
  }
}

/** Folds `sourceId` into `targetId`: links move (a threat that had both keeps the target's), status follows the merge rule, empty fields fill in, the source is removed. */
export function mergeControls(project: Project, sourceId: string, targetId: string): boolean {
  if (sourceId === targetId) return false;
  const source = findControl(project, sourceId);
  const target = findControl(project, targetId);
  if (!source || !target) return false;
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const links = threat.controlLinks ?? [];
    if (!links.some((link) => link.controlId === sourceId)) continue;
    threat.controlLinks = links.some((link) => link.controlId === targetId)
      ? links.filter((link) => link.controlId !== sourceId)
      : links.map((link) => (link.controlId === sourceId ? { ...link, controlId: targetId } : link));
  }
  target.status = mergedStatus([target.status, source.status]);
  target.description ??= source.description;
  target.owner ??= source.owner;
  project.controls = (project.controls ?? []).filter((control) => control.id !== sourceId);
  remapEvidence(project, sourceId, targetId);
  return true;
}

export function deleteControl(project: Project, id: string): boolean {
  if (!findControl(project, id)) return false;
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) unlinkControl(threat, id);
  project.controls = (project.controls ?? []).filter((control) => control.id !== id);
  return true;
}
```

- [ ] **Step 4: Controls view actions.** In `ControlsRegister.tsx` add state `newTitle: string | null` (null = closed). Actions bar: `{newTitle === null ? <Button variant="subtle" size="sm" icon={<IconPlus size={15} />} onClick={() => setNewTitle("")}>New control</Button> : <div className="row"><input className="input" autoFocus aria-label="New control title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") createControl(); if (e.key === "Escape") setNewTitle(null); }} placeholder="Control title…" /><Button size="sm" onClick={createControl}>Add</Button></div>}` with

```ts
  const createControl = () => {
    const title = (newTitle ?? "").trim();
    if (!title) return;
    app.mutateProject((p) => { p.controls ??= []; if (!findControlByTitle(p, title)) p.controls.push(newControl({ title })); }, "New control");
    setNewTitle(null);
  };
  const mergeInto = (row: ControlsRow, targetId: string) => {
    if (!targetId) return;
    app.mutateProject((p) => { mergeControls(p, row.id, targetId); }, "Merge control");
    app.toast(`Merged ${row.ref || row.title} into ${rows.find((r) => r.id === targetId)?.ref ?? "the selected control"}`, "success");
  };
  const remove = (row: ControlsRow) => {
    if (row.threats.length && !window.confirm(`Delete ${row.ref} ${row.title}? It will be unlinked from ${row.threats.length} threat scenario${row.threats.length === 1 ? "" : "s"}: ${row.threats.map((t) => t.ref || t.title).join(", ")}.`)) return;
    app.mutateProject((p) => { deleteControl(p, row.id); }, "Delete control");
  };
```

Add a sixth column "Actions": `<Select aria-label={`Merge ${row.ref} ${row.title} into`} value="" onChange={(e) => mergeInto(row, e.target.value)} options={[{ value: "", label: "Merge into…" }, ...rows.filter((r) => r.id !== row.id).map((r) => ({ value: r.id, label: `${r.ref} ${r.title}` }))]} />` and `<Button variant="ghost" size="sm" ariaLabel={`Delete control ${row.ref} ${row.title}`} onClick={() => remove(row)}>Delete</Button>` (check `Button`'s prop name for the aria label in `src/components/ui/button.tsx` and use it).

- [ ] **Step 5: Report appendix.** In `ReportDocument.tsx`, inside the engineering-only section 04 after the per-asset blocks, add:

```tsx
              {project.controls?.length ? (
                <div className="report-controls">
                  <h3>Controls</h3>
                  <table className="report-risk-table report-controls-table">
                    <thead><tr><th>Ref</th><th>Control</th><th>Status</th><th>Owner</th><th>Threats</th></tr></thead>
                    <tbody>
                      {project.controls.map((control) => {
                        const threats = usage.get(control.id)?.threatIds.map((id) => refOf(id)).filter(Boolean) ?? [];
                        return (
                          <tr key={control.id}>
                            <td><code className="record-ref">{refOf(control.id) ?? "—"}</code></td>
                            <td>{control.title}</td>
                            <td>{CONTROL_STATUS_LABELS[control.status]}</td>
                            <td>{control.owner?.trim() || "—"}</td>
                            <td>{threats.length ? threats.join(", ") : "Unlinked"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
```

with `const usage = useMemo(() => controlUsage(project), [project]);` near the top (import `controlUsage`; `ReportDocument` is a function component, so hooks are allowed — if the file avoids hooks, compute it as a plain const). CSS in `report.css`: `.report-controls { margin-top: var(--space-4); break-inside: avoid; } .report-controls h3 { font-size: var(--text-print-sm-size); text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-tertiary); margin: 0 0 6px; }` (confirm `--space-4` and `--text-print-sm-size` exist; both are used elsewhere in `report.css`).

- [ ] **Step 6: Baseline control records.** In `assessment-changes.ts` `assessmentRecords`, after the item/asset loop and before the threat loop:

```ts
  for (const control of project.controls ?? []) records.set(`control/${control.id}`, {
    target: { kind: "control", id: control.id, label: control.title, context: "Controls registry", view: "tara", ref: recordRef(project, control.id) },
    groups: { "Control": { title: control.title, description: control.description, status: control.status, owner: control.owner } }, decision: undefined, hasDecision: false,
  });
```

and in `recordSnapshotDetails` add `record.target.kind === "control" ? ["Control"] :` before the `"Scope"` fallback.

- [ ] **Step 7: Gates and commit.** Commit `feat(tara): merge, delete and create registry controls, print them in the report and diff them against baselines`.

---
### Task 5: Remove the legacy field, module and names

**Files:**
- Modify: `src/lib/types.ts` (delete `Mitigation`, `MitigationStatus`; `ThreatScenario.mitigations` removed; `controlLinks: ControlLink[]` and `Project.controls: Control[]` required; `ProjectSummary.controlCount` / `implementedControlCount`; the project-list metadata `mitigationCount?` (~line 950) → `controlCount?`), `src/lib/controls.ts` (strings handled by the migration; the `mitigations` key stripped), `src/lib/record-refs.ts` (drop the legacy yield), `src/lib/store.tsx` (boundary drops `ensureProjectMitigations`; `AssetRecordKind` drops `"mitigation"`; `resolveAssetRecordSelection` case removed), `src/lib/search.ts` (`SearchKind` drops `"mitigation"`), `src/lib/engine.ts` (`newThreat`, summary names), `src/lib/reporting.ts` (`PriorityRiskRow.controlCount` / `implementedControlCount`), every consumer of the renamed fields (`grep -rn "mitigationCount\|implementedMitigationCount" src`), `src/lib/__fixtures__/project.ts` (delete `makeMitigation`), `src/components/builder/AssetEditor.tsx` (`buildThreatRecord` drops `mitigations`)
- Delete: `src/lib/mitigations.ts`, `src/lib/mitigations.test.ts` (cases move to `controls.test.ts`)
- Test: `src/lib/controls.test.ts`, `src/lib/store.test.ts`, `src/lib/reporting.test.ts` (golden), every test that built `mitigations` fixtures

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: the final type shape from the spec §2.1; `ensureProjectControls` accepts legacy strings and records on the untyped `mitigations` key and strips the key; the store boundary is `withRecordRefs(resolvePendingControls(ensureProjectControls(ensureProjectContinuousAssurance(ensureProjectGovernance(project)))))`.
- After this task, `grep -rn "Mitigation\b\|\.mitigations\b\|MITIGATION_\|mitigationCount" src --include=*.ts --include=*.tsx | grep -v "\.test\."` may only hit: the AI-evidence entity kind literal `"mitigation"` and `GenKind` literal `"mitigations"` (stored data), `ThreatDraft`/`AssetTemplate`/`AiThreatDraft` template fields `mitigations: string[]` in `catalog.ts`, `ai.ts` and `Library.tsx` (template data, not records), `AttackKnowledgeRevision.mitigations: string[]` in `continuous-operations.ts` / `ContinuousOperations.tsx` (stored knowledge), prompt/copy strings, and CSS class names (kept as-is; renaming classes is cosmetic and out of scope).

- [ ] **Step 1: Failing tests.** Move the still-relevant `mitigations.test.ts` cases into `controls.test.ts` under `ensureProjectControls`, rewritten against the registry: legacy *strings* become proposed controls with unique ids and links (`"Signed updates"` → one control, one link); a threat with no `mitigations` key gets `controlLinks: []`; wrong-typed optional fields are dropped (`owner: 7` → owner absent); a record missing its status becomes "proposed"; the input is not mutated; the migrated threat has no `mitigations` key (`expect("mitigations" in threat).toBe(false)`). Build legacy inputs as `{ ...makeThreat(), mitigations: ["Signed updates", { id: "m1", title: "Secure boot", owner: 7 }] } as unknown as ThreatScenario`. In `store.test.ts:59` assert the same through `ensureProtectedProjectState`. In `reporting.test.ts` the legacy golden: `newThreat` now emits `controlLinks: []`, so recompute `reportFingerprint(legacy, "max")`, pin the new literal and change the comment to say it moved once, here, because the registry migration rewrites every threat scenario (spec §5).

- [ ] **Step 2: Types and code.**
  - `types.ts`: delete `Mitigation` and `MitigationStatus`; in `ThreatScenario` delete `mitigations` and make `controlLinks: ControlLink[]` required (keep `pendingControlTitles?` transient); `Project.controls: Control[]`; rename the two `ProjectSummary` counts and the metadata count.
  - `controls.ts`: extend `legacyRecord` — `if (typeof entry === "string") return entry.trim() ? { id: uid("ctl"), title: entry.trim(), status: "proposed" } : null;`. In `ensureProjectControls`, a threat is unclean whenever `"mitigations" in threat`; the returned threat is `const { mitigations: _legacy, ...rest } = threat as ThreatScenario & { mitigations?: unknown }; return { ...rest, controlLinks: links };`. `controlsOf`/`activeControls`/`controlUsage`/`linkControlsByTitle` drop their `?? []` on `controlLinks` and `controls` where the types are now required (keep the `Pick<…>` parameter types).
  - `record-refs.ts`: delete the `threat.mitigations` yield.
  - `store.tsx`: boundary as above; `AssetRecordKind = "damage" | "threat" | "attackPath"`; drop the `"mitigation"` case; update the comments that list "attack path or mitigation".
  - `search.ts`: drop `"mitigation"` from `SearchKind`; `engine.ts` `newThreat`: `controlLinks: partial.controlLinks ?? []`, no `mitigations`; summary fields renamed with every reader (`grep -rn "mitigationCount\|implementedMitigationCount" src`), including `ReportDocument.tsx` (`risk.controlCount`) and any dashboard/list tile.
  - `AssetEditor.tsx` `buildThreatRecord`: `controlLinks: initial?.controlLinks ?? []`, no `mitigations`.
  - Fixtures: delete `makeMitigation`; `src/lib/__fixtures__/pre-phase-3-project.json` stays as the string-mitigation migration input.
  - Delete `src/lib/mitigations.ts` and its test.

- [ ] **Step 3: Sweep** with the grep above; fix every disallowed hit; run `npx tsc --noEmit` — the compiler is the proof that no consumer still reads `threat.mitigations`.

- [ ] **Step 4: Gates and commit.** Commit `refactor(tara): retire per-threat mitigation records in favour of the controls registry`.

---
### Task 6: Verification, browser walkthrough and documentation

**Files:**
- Create: `artifacts/shared-controls-registry-2026-09-08/README.md` plus screenshots
- Modify: `docs/product/2026-09-07-engineering-workflow.md` (append a section), `README.md` (Features bullet for the risk register/controls; Methodology unchanged)

- [ ] **Step 1: Gates.** `npx tsc --noEmit && npm run lint:styles && npm run test:run && npm run build`. Record the test totals (baseline on main before this branch: 95 files / 1,867 tests).

- [ ] **Step 2: Browser walkthrough** (`npm run dev`, Chrome, browser persistence). Open a project that held per-threat mitigations before this branch — the storage-boundary migration runs on open. Capture, in this order:
  1. `01-threat-card-migrated-controls.jpg` — a threat card: each control row with its MT reference, status select, owner field; a control shared with another threat shows "shared · N threats".
  2. `02-add-control-suggestions.jpg` — "Add control" open with two typed characters and the suggestion list (reference · title · status) excluding controls already linked.
  3. `03-linked-existing-control.jpg` — after picking a suggestion: the row appears with the shared badge and the other threat's card shows the same reference.
  4. `04-controls-view-threats-column.jpg` — Analysis → Risk register → Controls: one row per control, Threats column with jump references, "Unlinked" for a fresh "New control".
  5. `05-status-change-propagates.jpg` — change a shared control's status in the Controls view; both threat cards show the new status (two screenshots or one with both visible).
  6. `06-merge-into.jpg` — "Merge into…" on a duplicate: the source row disappears, the target's Threats column grows, status stays the least advanced.
  7. `07-delete-confirm.jpg` — Delete on a linked control: the confirm text names the threats (stub `window.confirm` to return true and capture the text in the console if the dialog blocks automation).
  8. `08-report-controls-appendix.jpg` — Report Studio engineering edition: per-threat control lines and the Controls appendix table.
  9. `09-search-control-hit.jpg` — global search for a control title: the hit shows its threat references; choosing it opens the Controls view with the row highlighted.
  10. `10-baseline-controls-change.jpg` — Changes since baseline after a status change: one "Control" record change, and a threat with a new link shows "Controls" under Threat and controls.
  Verify the fingerprint moved once on first open (approved report → needs review) and record the before/after values in the README.

- [ ] **Step 3: Docs.** Artifacts README following `artifacts/configurable-risk-model-2026-09-07/README.md` (summary, verification numbers, walkthrough list, intended one-time effects: fingerprint of every project with threat scenarios changes once; first baseline comparison shows "Controls" on every threat that had mitigations; merged duplicates lose their MT numbers, the survivor keeps its number and evidence links). Product doc section "## Shared controls registry delivered": the record, the migration and merge rule, the threat card, the Controls view actions, consumers (readiness semantics unchanged, distinct-control counts, search, reports, baseline), one-time effects, non-goals (cross-project library, evidence per control, categories, verified-only gate), validation line with the numbers. README Features: the risk-register bullet mentions the Controls view lists every project-wide control with the threats it covers.

- [ ] **Step 4: Commit** — `docs(tara): record shared controls registry delivery evidence`.
