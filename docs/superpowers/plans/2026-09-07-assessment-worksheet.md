# Assessment Worksheet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give daily TARA engineers stable record references, rating rationale, one-click inline feasibility editing, and stop the threat/attack-path modals from silently dropping fields.

**Architecture:** References live in a project-level map (`project.recordRefs`) assigned at the two existing choke points (storage-boundary migration and `updateProject`), never on the records, so report fingerprints and baseline comparisons are untouched. Rationale is two optional strings on `DamageScenario` and `AttackPath`, threaded through the existing editor modals, register projection, CSV, both report generators and the field diff. Inline editing reuses the existing editable `FeasGrid`.

**Tech Stack:** React 19 + TypeScript, Vitest (node environment, `renderToStaticMarkup` for component tests), Tauri v2 backend untouched.

**Spec:** `docs/superpowers/specs/2026-09-07-assessment-worksheet-design.md`

## Global Constraints

- No raw colour, `font-size` or `border-radius` literals in CSS outside `src/styles/tokens.css` (`npm run lint:styles` hard-fails). Use `var(--…)` tokens only.
- `src/lib/**` must not import from `src/components/**` or `src/views/**`.
- Tests never assert on generated ids or timestamps; build records with `src/lib/__fixtures__/project.ts` builders or the `new*` factories.
- Reference format is `PREFIX-NNN`, zero-padded to three digits, prefixes exactly `IT`, `AS`, `DS`, `TS`, `AP`.
- References are never reused after deletion and never change once assigned.
- Missing rationale is surfaced, never enforced: readiness, `assessmentGap` and report publication gates are unchanged.
- The risk register remains a read-only projection.
- Commit after every task with the trailer lines:
  `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>` and
  `Claude-Session: https://claude.ai/code/session_017Wd4McB5jtr1ERgeT8sNYS`.
- Run `npx vitest run <file>` for the task's test file, and `npm run test:run` before each commit.

---

### Task 1: Stop the editor modals dropping fields

**Files:**
- Modify: `src/components/builder/AssetEditor.tsx` (`DamageModal.save` ~line 79, `ThreatModal.save` ~line 131, `PathModal.save` ~line 176)
- Test: `src/components/builder/AssetEditor.test.tsx`

**Interfaces:**
- Produces: three exported pure builders in `AssetEditor.tsx`:
  - `buildDamageRecord(initial: DamageScenario | undefined, draft: { title: string; description: string; impact: ImpactRating; hara?: HaraRating; safetyGoalId: string }): DamageScenario`
  - `buildThreatRecord(initial: ThreatScenario | undefined, draft: { title: string; description: string; stride: StrideCat }): ThreatScenario`
  - `buildPathRecord(initial: AttackPath | undefined, draft: { title: string; description: string; vector: string; damageScenarioId: string; feasibility: FeasibilityMetrics }): AttackPath`
  Task 5 extends the draft types with rationale.

- [ ] **Step 1: Write the failing tests**

Append to `src/components/builder/AssetEditor.test.tsx` (after the existing imports; add `buildDamageRecord, buildThreatRecord, buildPathRecord` to the import list from `./AssetEditor`):

```tsx
describe("modal record builders preserve every field of the record being edited", () => {
  it("buildThreatRecord keeps status, justification, attack method and architecture provenance", () => {
    const initial: ThreatScenario = {
      id: "thr-1", title: "Old", description: "old", stride: "spoofing", attackPaths: [], mitigations: ["Firewall"],
      status: "needsInvestigation", justification: "Seen in pentest", attackMethod: "Replay",
      architectureSource: { generatedThreatId: "g1", ruleId: "R1", rulePackId: "auto", rulePackVersion: "1", elementIds: ["e1"] },
    };
    const saved = buildThreatRecord(initial, { title: "  New title ", description: "new", stride: "tampering" });
    expect(saved).toEqual({ ...initial, title: "New title", description: "new", stride: "tampering" });
  });

  it("buildThreatRecord creates a fresh record with empty lists when there is no initial", () => {
    const saved = buildThreatRecord(undefined, { title: "T", description: "", stride: "spoofing" });
    expect(saved.id).toMatch(/^thr_/);
    expect(saved).toMatchObject({ title: "T", stride: "spoofing", attackPaths: [], mitigations: [] });
  });

  it("buildPathRecord keeps a recorded treatment decision", () => {
    const initial: AttackPath = {
      id: "atk-1", title: "Old", description: "", vector: "remote", feasibility: FEAS(3),
      treatment: { option: "reduce", rationale: "Isolate", decidedBy: "H." },
    };
    const saved = buildPathRecord(initial, { title: "New", description: "d", vector: "physical", damageScenarioId: "", feasibility: FEAS(2) });
    expect(saved).toEqual({ ...initial, title: "New", description: "d", vector: "physical", damageScenarioId: undefined, feasibility: FEAS(2) });
  });

  it("buildDamageRecord keeps unknown-to-the-modal fields and drops an all-zero HARA", () => {
    const initial: DamageScenario = { id: "dmg-1", title: "Old", description: "", impact: IMPACT(2), hara: { severity: 1, exposure: 1, controllability: 1 }, safetyGoalId: "sg-1" };
    const saved = buildDamageRecord(initial, { title: "New", description: "", impact: IMPACT(3), hara: undefined, safetyGoalId: "" });
    expect(saved).toEqual({ ...initial, title: "New", impact: IMPACT(3), hara: undefined, safetyGoalId: undefined });
  });
});
```

Add `FEAS, IMPACT` to the fixture import: `import { FEAS, IMPACT } from "../../lib/__fixtures__/project";` (add the line if the file does not already import the fixtures).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx`
Expected: FAIL — `buildThreatRecord is not a function` (and the other two).

- [ ] **Step 3: Implement the builders and use them in the modals**

In `src/components/builder/AssetEditor.tsx`, above `DamageModal`:

```tsx
// Pure record builders for the three editor modals. Each spreads the record being
// edited FIRST, so a field the modal does not own (threat status, its justification,
// attack method, architecture rule-pack provenance, a recorded treatment decision)
// survives a title edit. Before this, each modal rebuilt the record from the six or
// so fields it displayed and silently deleted the rest — an OEM-signed treatment
// decision vanished when its attack path was renamed.
export function buildDamageRecord(
  initial: DamageScenario | undefined,
  draft: { title: string; description: string; impact: ImpactRating; hara?: HaraRating; safetyGoalId: string },
): DamageScenario {
  return {
    ...initial,
    id: initial?.id ?? uid("dmg"),
    title: draft.title.trim(),
    description: draft.description,
    impact: draft.impact,
    hara: draft.hara,
    safetyGoalId: draft.safetyGoalId || undefined,
  };
}

export function buildThreatRecord(
  initial: ThreatScenario | undefined,
  draft: { title: string; description: string; stride: StrideCat },
): ThreatScenario {
  return {
    ...initial,
    id: initial?.id ?? uid("thr"),
    title: draft.title.trim(),
    description: draft.description,
    stride: draft.stride,
    attackPaths: initial?.attackPaths ?? [],
    mitigations: initial?.mitigations ?? [],
  };
}

export function buildPathRecord(
  initial: AttackPath | undefined,
  draft: { title: string; description: string; vector: string; damageScenarioId: string; feasibility: FeasibilityMetrics },
): AttackPath {
  return {
    ...initial,
    id: initial?.id ?? uid("atk"),
    title: draft.title.trim(),
    description: draft.description,
    vector: draft.vector,
    damageScenarioId: draft.damageScenarioId || undefined,
    feasibility: draft.feasibility,
  };
}
```

Replace the three `save` bodies:

```tsx
// DamageModal
const save = () => {
  if (!title.trim()) return;
  const hara: HaraRating | undefined = (sev > 0 || exp > 0 || ctr > 0) ? { severity: sev, exposure: exp, controllability: ctr } : undefined;
  onSave(buildDamageRecord(initial, { title, description, impact, hara, safetyGoalId }));
  onClose();
};
// ThreatModal
const save = () => {
  if (!title.trim()) return;
  onSave(buildThreatRecord(initial, { title, description, stride }));
  onClose();
};
// PathModal
const save = () => {
  if (!title.trim()) return;
  onSave(buildPathRecord(initial, { title, description, vector, damageScenarioId, feasibility: feas }));
  onClose();
};
```

Note `PathModal` receives `initial={editingPath && editingPath.path.id ? editingPath.path : undefined}` from the main component, so a brand-new path (sentinel id `""`) still reaches `buildPathRecord` as `undefined` and gets a fresh uid.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx`
Expected: PASS. Then `npm run test:run` — all green.

- [ ] **Step 5: Commit**

```bash
git add src/components/builder/AssetEditor.tsx src/components/builder/AssetEditor.test.tsx
git commit -m "fix(tara): keep threat and attack-path fields when editing in the modal"
```

---

### Task 2: Record references module

**Files:**
- Modify: `src/lib/types.ts` (add types; add `recordRefs?` to `Project`)
- Create: `src/lib/record-refs.ts`
- Test: `src/lib/record-refs.test.ts`

**Interfaces:**
- Produces:
  - `type RecordRefPrefix = "IT" | "AS" | "DS" | "TS" | "AP"` and `interface RecordRefState { schemaVersion: 1; next: Record<RecordRefPrefix, number>; byId: Record<string, string> }` in `types.ts`; `Project.recordRefs?: RecordRefState`.
  - `withRecordRefs(project: Project): Project` — pure; same object back when nothing changes.
  - `recordRef(project: Pick<Project, "recordRefs"> | null | undefined, id: string): string | undefined`
  - `formatRecordRef(prefix: RecordRefPrefix, n: number): string`
  - `parseRecordRefQuery(query: string): string | null` — returns `"AP-"`, `"AP-7"` etc. only when the query has a hyphen or digits after a known prefix.
  - `recordRefMatches(ref: string, normalizedQuery: string): boolean`

- [ ] **Step 1: Add the types**

In `src/lib/types.ts`, before `export interface Project`:

```ts
export type RecordRefPrefix = "IT" | "AS" | "DS" | "TS" | "AP";

/**
 * Project-scoped, human-readable references ("AP-007") for the five TARA record
 * kinds. Kept in a sibling map rather than on the records: `reportFingerprint`
 * hashes `project.items` wholesale and the baseline comparison walks the records,
 * so a field on every record would demote every approved report and list a
 * "Reference" change for every record against every existing baseline. See
 * record-refs.ts for assignment; store.tsx applies it at load and on every edit.
 */
export interface RecordRefState {
  schemaVersion: 1;
  /** Next sequence number per prefix. Only ever grows, so a deleted number is never reused. */
  next: Record<RecordRefPrefix, number>;
  /** Record id -> reference. Pruned to records that still exist. */
  byId: Record<string, string>;
}
```

Add to `Project` after `canvasWorkspace?`:

```ts
  /** Display references for items, assets, damage/threat scenarios and attack paths. */
  recordRefs?: RecordRefState;
```

- [ ] **Step 2: Write the failing tests**

Create `src/lib/record-refs.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { formatRecordRef, parseRecordRefQuery, recordRef, recordRefMatches, withRecordRefs } from "./record-refs";
import { makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import type { Project } from "./types";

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
    expect(project.recordRefs?.next).toEqual({ IT: 2, AS: 3, DS: 3, TS: 2, AP: 3 });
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

  it("covers every record of the pre-phase-3 fixture deterministically", () => {
    const fixture = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    const a = withRecordRefs(fixture);
    const b = withRecordRefs(JSON.parse(JSON.stringify(prePhase3Fixture)) as Project);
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
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run src/lib/record-refs.test.ts`
Expected: FAIL — cannot resolve `./record-refs`.

- [ ] **Step 4: Implement `src/lib/record-refs.ts`**

```ts
// oxTARA — human-readable record references (IT-001, AS-001, DS-001, TS-001, AP-001).
//
// References live in `project.recordRefs`, a sibling map, not on the records (see the
// RecordRefState doc in types.ts for why). `withRecordRefs` is the only writer and is
// applied at the two existing choke points in store.tsx: the storage-boundary migration
// (`ensureProtectedProjectState`) and `updateProject`. Everything else only reads.
import type { Project, RecordRefPrefix, RecordRefState } from "./types";

export const RECORD_REF_PREFIXES: readonly RecordRefPrefix[] = ["IT", "AS", "DS", "TS", "AP"];

export function formatRecordRef(prefix: RecordRefPrefix, n: number): string {
  return `${prefix}-${String(n).padStart(3, "0")}`;
}

function emptyCounters(): Record<RecordRefPrefix, number> {
  return { IT: 1, AS: 1, DS: 1, TS: 1, AP: 1 };
}

/** Every record id with its prefix, in document order — the order a fresh project is numbered in. */
function* recordIds(project: Project): Generator<[string, RecordRefPrefix]> {
  for (const item of project.items) {
    yield [item.id, "IT"];
    for (const asset of item.assets) {
      yield [asset.id, "AS"];
      for (const damage of asset.damageScenarios) yield [damage.id, "DS"];
      for (const threat of asset.threatScenarios) {
        yield [threat.id, "TS"];
        for (const path of threat.attackPaths) yield [path.id, "AP"];
      }
    }
  }
}

/**
 * Returns `project` with a complete reference map: every current record has a reference,
 * no reference points at a deleted record, and counters only ever grow. Returns the SAME
 * object when nothing needed to change, so callers can compare by identity.
 */
export function withRecordRefs(project: Project): Project {
  const existing = project.recordRefs;
  const next: Record<RecordRefPrefix, number> = { ...emptyCounters(), ...(existing?.next ?? {}) };
  const byId: Record<string, string> = { ...(existing?.byId ?? {}) };
  const live = new Set<string>();
  let changed = !existing;
  for (const [id, prefix] of recordIds(project)) {
    live.add(id);
    if (byId[id]) continue;
    byId[id] = formatRecordRef(prefix, next[prefix]);
    next[prefix] += 1;
    changed = true;
  }
  for (const id of Object.keys(byId)) {
    if (!live.has(id)) { delete byId[id]; changed = true; }
  }
  if (existing && RECORD_REF_PREFIXES.some((prefix) => existing.next?.[prefix] === undefined)) changed = true;
  return changed ? { ...project, recordRefs: { schemaVersion: 1, next, byId } } : project;
}

export function recordRef(project: Pick<Project, "recordRefs"> | null | undefined, id: string): string | undefined {
  return project?.recordRefs?.byId[id];
}

/**
 * Normalises a query that looks like a reference ("ap7", "AP-7", " ds- ") to "AP-7" / "DS-".
 * A bare two-letter word ("ap") is NOT a reference query — it would otherwise hijack every
 * search that happens to start with those letters. Returns null for anything else.
 */
export function parseRecordRefQuery(query: string): string | null {
  const match = /^\s*([a-z]{2})(?:-(\d*)|(\d+))\s*$/i.exec(query);
  if (!match) return null;
  const prefix = match[1].toUpperCase() as RecordRefPrefix;
  if (!RECORD_REF_PREFIXES.includes(prefix)) return null;
  return `${prefix}-${match[2] ?? match[3] ?? ""}`;
}

/** True when `ref` ("AP-007") starts with the normalised query ("AP-7", "AP-", "AP-007"), ignoring zero padding. */
export function recordRefMatches(ref: string, normalizedQuery: string): boolean {
  const [prefix, digits = ""] = normalizedQuery.split("-");
  if (!ref.startsWith(`${prefix}-`)) return false;
  const wanted = digits.replace(/^0+/, "");
  if (!wanted) return true;
  return ref.slice(prefix.length + 1).replace(/^0+/, "").startsWith(wanted);
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/lib/record-refs.test.ts` — PASS. Then `npx tsc --noEmit`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/types.ts src/lib/record-refs.ts src/lib/record-refs.test.ts
git commit -m "feat(tara): add project-scoped record references"
```

---

### Task 3: Assign references at the store choke points

**Files:**
- Modify: `src/lib/store.tsx` (`ensureProtectedProjectState` ~line 76; `createProjectMutators.updateProject` ~line 349)
- Test: `src/lib/store.test.ts`

**Interfaces:**
- Consumes: `withRecordRefs` from Task 2.
- Produces: every project handed to the UI, and every `updateProject` result, has a complete `recordRefs` map.

- [ ] **Step 1: Write the failing tests**

Find the existing `describe("createProjectMutators", …)` block in `src/lib/store.test.ts` (~line 402) and study how it builds `ports` (a `currentRef`, `historyRef`, `redoBufferRef`, `applyCurrent`, `scheduleSave`, `syncHistoryFlags`). Add, inside that describe, using the same port-building helper it already uses:

```ts
  it("assigns a reference to every record a mutation creates and releases it on undo", () => {
    const project = withRecordRefs(makeProject());
    const { mutators, current } = harness(project); // use this file's existing helper name; it returns the mutators plus a way to read the latest applied project
    mutators.updateProject((prev) => {
      const clone = structuredClone(prev);
      clone.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-new" }));
      return clone;
    }, "Add threat scenario");
    expect(current().recordRefs?.byId["thr-new"]).toBe("TS-001");
    mutators.undo();
    expect(current().recordRefs?.byId["thr-new"]).toBeUndefined();
  });
```

If the file has no such helper, build the ports inline exactly as the neighbouring tests in that describe do (copy their port object literally) and read the applied project from the `applyCurrent` spy.

Add a second test near the `ensureProtectedProjectState` import (top-level describe):

```ts
describe("ensureProtectedProjectState", () => {
  it("adds a complete reference map to a legacy project without rewriting its records", () => {
    const legacy = makeProject();
    const before = JSON.stringify(legacy.items);
    const ensured = ensureProtectedProjectState(legacy);
    expect(JSON.stringify(ensured.items)).toBe(before);
    expect(ensured.recordRefs?.byId[legacy.items[0].id]).toBe("IT-001");
    expect(ensured.recordRefs?.byId[legacy.items[0].assets[0].id]).toBe("AS-001");
  });
});
```

Add the imports `withRecordRefs` from `./record-refs` and `makeProject, makeThreat` from `./__fixtures__/project` if missing.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/lib/store.test.ts`
Expected: the two new tests FAIL (`recordRefs` undefined).

- [ ] **Step 3: Wire the store**

In `src/lib/store.tsx`:

```ts
import { withRecordRefs } from "./record-refs";

/** Additive storage-boundary migration for every protected subsystem, plus display references. */
export function ensureProtectedProjectState(project: Project): Project {
  return withRecordRefs(ensureProjectContinuousAssurance(ensureProjectGovernance(project)));
}
```

In `createProjectMutators.updateProject`, change `const next = fn(prev);` to:

```ts
    // Every analytical edit lands here, so this is where a record created anywhere —
    // editor modal, catalog template, AI insertion, canvas command — gets its reference.
    // Same object back when nothing new exists, so the cost is one walk of the tree.
    const next = withRecordRefs(fn(prev));
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/lib/store.test.ts` — PASS. Then `npm run test:run` — if any other test compares a whole project with `toEqual` after `updateProject`/`ensureProtectedProjectState` and now fails on the added `recordRefs`, update that assertion to `toMatchObject` or strip `recordRefs`; do not weaken what it checks.

- [ ] **Step 5: Commit**

```bash
git add src/lib/store.tsx src/lib/store.test.ts
git commit -m "feat(tara): assign record references on load and on every edit"
```

---

### Task 4: Show references in the editors

**Files:**
- Modify: `src/components/ui/pill.tsx` (add `RecordRef`), `src/components/ui/index.ts`
- Modify: `src/styles/primitives.css` (`.record-ref`)
- Modify: `src/components/builder/AssetEditor.tsx` (asset header, damage rows, threat heads, path rows)
- Modify: `src/components/builder/ItemEditor.tsx` (item card title, asset cards)
- Test: `src/components/builder/AssetEditor.test.tsx`

**Interfaces:**
- Consumes: `recordRef(app.current, id)` from Task 2.
- Produces: `RecordRef({ value }: { value?: string })` renders `<code class="record-ref">value</code>` or `null` when `value` is undefined.

- [ ] **Step 1: Write the failing test**

In `src/components/builder/AssetEditor.test.tsx`, the existing `vi.mock("../../lib/store", …)` returns `{ feasibilityMethod: "max", mutateProject: () => {} }`. Extend it to also expose a `current` project carrying references, and add a render test. Because `vi.mock` is hoisted, define the project inside the factory:

```tsx
vi.mock("../../lib/store", () => ({
  useApp: () => ({
    feasibilityMethod: "max",
    mutateProject: () => {},
    current: {
      items: [],
      recordRefs: { schemaVersion: 1, next: { IT: 1, AS: 2, DS: 2, TS: 2, AP: 2 }, byId: { "ast-ref": "AS-001", "dmg-ref": "DS-001", "thr-ref": "TS-001", "atk-ref": "AP-001" } },
    },
  }),
}));
```

(Keep every other existing test in the file passing — they read only `feasibilityMethod`.)

```tsx
describe("record references in the asset editor", () => {
  it("renders the reference chip before each record title", () => {
    const asset: Asset = {
      id: "ast-ref", name: "Gateway", description: "", securityProperties: [],
      damageScenarios: [{ id: "dmg-ref", title: "Loss of routing", description: "", impact: IMPACT(2) }],
      threatScenarios: [{ id: "thr-ref", title: "Firewall bypass", description: "", stride: "tampering", mitigations: [],
        attackPaths: [{ id: "atk-ref", title: "Debug port", description: "", vector: "physical", feasibility: FEAS(3) }] }],
    };
    const html = renderToStaticMarkup(
      <AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "attackPath", id: "atk-ref", threatId: "thr-ref" }} />,
    );
    for (const ref of ["AS-001", "DS-001", "TS-001", "AP-001"]) {
      expect(html).toContain(`<code class="record-ref">${ref}</code>`);
    }
  });
});
```

(The selection prop expands the threat so the attack-path row renders.)

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx` — FAIL, no `record-ref` in markup.

- [ ] **Step 3: Implement**

`src/components/ui/pill.tsx` — append:

```tsx
/** The short display reference of a TARA record ("AP-007"). Renders nothing when absent. */
export function RecordRef({ value }: { value?: string }) {
  if (!value) return null;
  return <code className="record-ref">{value}</code>;
}
```

`src/components/ui/index.ts`: `export { Pill, StridePill, RiskPill, RecordRef } from "./pill";`

`src/styles/primitives.css` — after `.risk-pill` rules:

```css
.record-ref { display: inline-block; padding: 0 var(--space-1); border-radius: var(--radius-sm); background: var(--surface-sunken); border: 1px solid var(--border-subtle); color: var(--text-secondary); font: var(--text-2xs-size) / var(--text-2xs-line) var(--font-mono); letter-spacing: var(--text-2xs-track); white-space: nowrap; }
```

(Check `--space-1` exists in tokens.css; if the spacing scale uses another name, use the 4px token that does.)

`src/components/builder/AssetEditor.tsx`:
- import `RecordRef` from `../ui` and `recordRef` from `../../lib/record-refs`.
- In `AssetEditor`, after `const app = useApp();` add `const refOf = (id: string) => recordRef(app.current, id);`.
- Asset header: `<div className="card-title asset-title"><RecordRef value={refOf(asset.id)} /> {asset.name}</div>`
- Damage row title: `<RecordRef value={refOf(d.id)} /><b className="fs-sm">{d.title}</b>` (inside the existing `row row-wrap gap-8`).
- Threat head: `<RecordRef value={refOf(t.id)} /><b className="fs-sm">{t.title}</b>`.
- Path row: `<RecordRef value={refOf(ap.id)} /><b className="fs-sm">{ap.title}</b>`.

`src/components/builder/ItemEditor.tsx`:
- import `RecordRef` from `../ui`, `recordRef` from `../../lib/record-refs`; `const refOf = (id: string) => recordRef(app.current, id);`
- Item card: `title={<><RecordRef value={refOf(item.id)} /> {item.name}</>}` — check `Card`'s `title` prop type in `src/components/ui/card.tsx`; if it is `string`, widen it to `React.ReactNode`.
- Asset card name: `<RecordRef value={refOf(a.id)} /><b className="fs-sm">{a.name}</b>`.

- [ ] **Step 4: Run tests, typecheck and style lint**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx && npx tsc --noEmit && npm run lint:styles` — all PASS. Then `npm run test:run`.

- [ ] **Step 5: Commit**

```bash
git add src/components/ui/pill.tsx src/components/ui/index.ts src/styles/primitives.css src/components/builder/AssetEditor.tsx src/components/builder/ItemEditor.tsx src/components/builder/AssetEditor.test.tsx src/components/ui/card.tsx
git commit -m "feat(tara): show record references in the TARA editors"
```

---

### Task 5: Rating rationale on damage scenarios and attack paths

**Files:**
- Modify: `src/lib/types.ts` (`DamageScenario.impactRationale?`, `AttackPath.feasibilityRationale?`)
- Modify: `src/lib/assessment-diff.ts` (`FIELD_LABELS`)
- Modify: `src/components/builder/AssetEditor.tsx` (builders, modals, rows)
- Modify: `src/styles/views.css` (`.rationale-line`)
- Test: `src/components/builder/AssetEditor.test.tsx`, `src/lib/assessment-changes.test.ts`

**Interfaces:**
- Produces: `buildDamageRecord` draft gains `impactRationale: string`; `buildPathRecord` draft gains `feasibilityRationale: string`. Both stored trimmed, empty → `undefined`.
- Produces: `hasRationale(text: string | undefined): boolean`, exported from `src/lib/engine.ts` next to `validImpact`; Tasks 7, 10 and 11 consume it.

- [ ] **Step 1: Write the failing tests**

`src/components/builder/AssetEditor.test.tsx` — extend the builder describe:

```tsx
  it("stores a trimmed rationale and drops a blank one", () => {
    const damage = buildDamageRecord(undefined, { title: "D", description: "", impact: IMPACT(1), hara: undefined, safetyGoalId: "", impactRationale: "  Loss of braking on the highway  " });
    expect(damage.impactRationale).toBe("Loss of braking on the highway");
    const path = buildPathRecord(undefined, { title: "P", description: "", vector: "remote", damageScenarioId: "", feasibility: FEAS(3), feasibilityRationale: "   " });
    expect(path.feasibilityRationale).toBeUndefined();
  });
```

Update the two earlier builder tests in Task 1 to pass `impactRationale: ""` / `feasibilityRationale: ""` in their drafts (TypeScript will require it).

Add a render test:

```tsx
  it("shows the rationale when present and a warning pill when absent", () => {
    const asset: Asset = {
      id: "ast-ref", name: "Gateway", description: "", securityProperties: [],
      damageScenarios: [{ id: "dmg-ref", title: "Loss of routing", description: "", impact: IMPACT(2), impactRationale: "Blocks all safety traffic" }],
      threatScenarios: [{ id: "thr-ref", title: "Firewall bypass", description: "", stride: "tampering", mitigations: [],
        attackPaths: [{ id: "atk-ref", title: "Debug port", description: "", vector: "physical", feasibility: FEAS(3) }] }],
    };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "attackPath", id: "atk-ref", threatId: "thr-ref" }} />);
    expect(html).toContain("Blocks all safety traffic");
    expect(html).toContain("No rationale");
  });
```

`src/lib/assessment-changes.test.ts` — add:

```ts
  it("reports a rationale edit as a labelled field change", () => {
    const { project, baseline, path } = fixture();
    path.feasibilityRationale = "Requires bench access";
    const [change] = compareAssessmentBaseline(project, baseline).changes;
    expect(change.details).toContainEqual({ group: "Attack path", field: "Feasibility rationale", before: "Not recorded", after: "Requires bench access" });
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx src/lib/assessment-changes.test.ts` — FAIL (type errors / missing text).

- [ ] **Step 3: Implement**

`src/lib/types.ts`:

```ts
export interface DamageScenario {
  // …existing fields…
  /** Why the S/F/O/P ratings are what they are — what a reviewer reads. Optional; surfaced, never enforced. */
  impactRationale?: string;
}
export interface AttackPath {
  // …existing fields…
  /** Why the five feasibility metrics are what they are. Optional; surfaced, never enforced. */
  feasibilityRationale?: string;
}
```

`src/lib/engine.ts` — next to `validImpact`:

```ts
/** A rationale counts only when it has visible text; whitespace is the same as absent. */
export function hasRationale(text: string | undefined): boolean {
  return !!text && text.trim().length > 0;
}
```

`src/lib/assessment-diff.ts` — extend `FIELD_LABELS`: `impactRationale: "Impact rationale", feasibilityRationale: "Feasibility rationale",`.

`src/components/builder/AssetEditor.tsx`:
- builders: add `impactRationale: draft.impactRationale.trim() || undefined` to `buildDamageRecord` and `feasibilityRationale: draft.feasibilityRationale.trim() || undefined` to `buildPathRecord`; widen the draft types accordingly.
- `DamageModal`: `const [impactRationale, setImpactRationale] = useState(initial?.impactRationale ?? "");` reset in the `open` effect; after the impact-value line add
  ```tsx
  <Field label="Impact rationale" hint="Why these ratings? Reviewers read this."><TextArea value={impactRationale} onChange={(e) => setImpactRationale(e.target.value)} /></Field>
  ```
  and pass `impactRationale` to `buildDamageRecord`.
- `PathModal`: same pattern with `feasibilityRationale`, placed after the `FeasGrid` field, label "Feasibility rationale", hint "Why these five ratings? Reviewers read this."
- Damage row (inside the `col flex-1 gap-4`): after the S/F/O/P line:
  ```tsx
  {hasRationale(d.impactRationale)
    ? <div className="rationale-line small"><span className="muted-2">Rationale</span> {d.impactRationale}</div>
    : <Pill tone="warn" className="rationale-missing">No rationale</Pill>}
  ```
- Path row: same with `ap.feasibilityRationale`, placed after the `feas-grid-wrap`.
- import `hasRationale` from `../../lib/engine`.

`src/styles/views.css` — near `.feas-grid-wrap`:

```css
.rationale-line { color: var(--text-secondary); white-space: pre-wrap; }
.rationale-missing { align-self: flex-start; }
```

Check `Field` in `src/components/ui/inputs.tsx` accepts `hint`; `TARAView.tsx` already uses `<Field label=… hint=…>`, so it does.

- [ ] **Step 4: Run the tests, typecheck, style lint**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx src/lib/assessment-changes.test.ts && npx tsc --noEmit && npm run lint:styles` — PASS. Then `npm run test:run`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/types.ts src/lib/engine.ts src/lib/assessment-diff.ts src/components/builder/AssetEditor.tsx src/components/builder/AssetEditor.test.tsx src/lib/assessment-changes.test.ts src/styles/views.css
git commit -m "feat(tara): record impact and feasibility rationale"
```

---

### Task 6: Inline feasibility editing on attack-path rows

**Files:**
- Modify: `src/components/builder/AssetEditor.tsx` (`FeasGrid`, path row)
- Test: `src/components/builder/AssetEditor.test.tsx`

**Interfaces:**
- Produces: `FeasGrid` gains optional `ariaLabelPrefix?: string`; each select gets `aria-label={ariaLabelPrefix ? `${f.label} — ${ariaLabelPrefix}` : f.label}`.

- [ ] **Step 1: Write the failing test**

```tsx
describe("inline feasibility editing", () => {
  it("renders an editable metric select per feasibility metric on every attack-path row", () => {
    const asset: Asset = {
      id: "ast-ref", name: "Gateway", description: "", securityProperties: [], damageScenarios: [{ id: "dmg-ref", title: "D", description: "", impact: IMPACT(2) }],
      threatScenarios: [{ id: "thr-ref", title: "T", description: "", stride: "tampering", mitigations: [],
        attackPaths: [{ id: "atk-ref", title: "Debug port", description: "", vector: "physical", feasibility: FEAS(3) }] }],
    };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "attackPath", id: "atk-ref", threatId: "thr-ref" }} />);
    expect(html).toContain('aria-label="Elapsed time — Debug port"');
    expect(html).toContain('aria-label="Equipment — Debug port"');
    expect((html.match(/feas-cell-select/g) ?? []).length).toBe(5);
  });
});
```

(Confirm the metric labels against `FEAS_METRIC_LABELS` in `src/lib/engine.ts` lines 44–52 and adjust the two strings to the exact `label` values there.)

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx` — FAIL (no selects on the row).

- [ ] **Step 3: Implement**

`FeasGrid`:

```tsx
export function FeasGrid({ m, editable, onChange, ariaLabelPrefix }: {
  m: FeasibilityMetrics; editable?: boolean; onChange?: (m: FeasibilityMetrics) => void; ariaLabelPrefix?: string;
}) {
  return (
    <div className="feas-grid">
      {FEAS_METRIC_LABELS.map((f) => (
        <div className="feas-cell" key={f.key} title={f.hint}>
          <b>{m[f.key]}</b>
          <span>{f.label.slice(0, 3).toUpperCase()}</span>
          {editable && onChange && (
            <select
              className="input select feas-cell-select"
              aria-label={ariaLabelPrefix ? `${f.label} — ${ariaLabelPrefix}` : f.label}
              value={m[f.key]}
              onChange={(e) => onChange({ ...m, [f.key]: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          )}
        </div>
      ))}
    </div>
  );
}
```

Path row — replace `<FeasGrid m={ap.feasibility} />` with:

```tsx
<FeasGrid
  m={ap.feasibility}
  editable
  ariaLabelPrefix={ap.title}
  onChange={(next) => mutate((a) => {
    const th = a.threatScenarios.find((x) => x.id === t.id);
    const target = th?.attackPaths.find((x) => x.id === ap.id);
    if (target) target.feasibility = next;
  }, "Rate attack feasibility")}
/>
```

Add a one-line note above the grid wrap: `<div className="muted-2 small">1 = very low feasibility · 5 = very high</div>` so the direction is stated on the row exactly as the modal states it (the `FeasibilityMetrics` doc in `types.ts` requires every editor to say it).

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/components/builder/AssetEditor.test.tsx && npx tsc --noEmit` — PASS. Then `npm run test:run`.

- [ ] **Step 5: Commit**

```bash
git add src/components/builder/AssetEditor.tsx src/components/builder/AssetEditor.test.tsx
git commit -m "feat(tara): rate attack feasibility inline on the path row"
```

---

### Task 7: Risk register — references, rationale gaps, filter and CSV

**Files:**
- Modify: `src/lib/risk-register.ts`
- Modify: `src/components/builder/RiskRegister.tsx`
- Modify: `src/styles/views.css` (`.register-check`)
- Test: `src/lib/risk-register.test.ts`

**Interfaces:**
- Consumes: `recordRef`, `withRecordRefs` (Task 2), `hasRationale` (Task 5).
- Produces on `RiskRegisterRow`: `ref: string` (path reference, or the threat's for a path-less row), `threatRef: string`, `rationaleGaps: RationaleGap[]`, `impactRationale: string`, `feasibilityRationale: string`; `export type RationaleGap = "impact" | "feasibility"`.
- Produces: `filterRiskRegister(rows, query, filter, riskFilter = "all", needsRationale = false)`.
- CSV headers gain, after "Attack path": `"Record ref", "Threat ref"`; after "Impact basis": `"Feasibility rationale", "Impact rationale"`.

- [ ] **Step 1: Write the failing tests**

Append to `src/lib/risk-register.test.ts` (import `withRecordRefs` from `./record-refs`):

```ts
describe("references and rationale in the register", () => {
  it("carries the path and threat references and searches on them", () => {
    const project = withRecordRefs(projectOf(assetOf()));
    const [row] = buildRiskRegister(project, "max");
    expect(row).toMatchObject({ ref: "AP-001", threatRef: "TS-001" });
    expect(filterRiskRegister([row], "ap-1", "all")).toHaveLength(1);
    expect(filterRiskRegister([row], "TS-001", "all")).toHaveLength(1);
    expect(filterRiskRegister([row], "AP-009", "all")).toHaveLength(0);
  });

  it("uses the threat reference for a path-less row", () => {
    const project = withRecordRefs(projectOf(newAsset({ threatScenarios: [newThreat()] })));
    expect(buildRiskRegister(project, "max")[0]).toMatchObject({ ref: "TS-001", threatRef: "TS-001", rationaleGaps: [] });
  });

  it("flags a missing feasibility rationale, and a missing impact rationale only for a linked damage scenario", () => {
    const asset = assetOf();
    const path = asset.threatScenarios[0].attackPaths[0];
    expect(buildRiskRegister(projectOf(asset), "max")[0].rationaleGaps).toEqual(["feasibility"]);
    path.feasibilityRationale = "Bench access and a CAN tool";
    expect(buildRiskRegister(projectOf(asset), "max")[0].rationaleGaps).toEqual([]);
    path.damageScenarioId = asset.damageScenarios[0].id;
    expect(buildRiskRegister(projectOf(asset), "max")[0].rationaleGaps).toEqual(["impact"]);
    asset.damageScenarios[0].impactRationale = "Loss of braking";
    const [row] = buildRiskRegister(projectOf(asset), "max");
    expect(row).toMatchObject({ rationaleGaps: [], impactRationale: "Loss of braking", feasibilityRationale: "Bench access and a CAN tool" });
  });

  it("filters to rows that need rationale", () => {
    const rows = buildRiskRegister(projectOf(assetOf()), "max");
    expect(filterRiskRegister(rows, "", "all", "all", true)).toHaveLength(1);
    rows[0].rationaleGaps = [];
    expect(filterRiskRegister(rows, "", "all", "all", true)).toHaveLength(0);
    expect(filterRiskRegister(rows, "", "all", "all", false)).toHaveLength(1);
  });

  it("exports references and rationale columns", () => {
    const asset = assetOf();
    asset.threatScenarios[0].attackPaths[0].feasibilityRationale = "=SUM(A1)";
    const csv = riskRegisterCsv(buildRiskRegister(withRecordRefs(projectOf(asset)), "max"));
    const [header, first] = csv.split("\r\n");
    expect(header).toContain('"Record ref","Threat ref"');
    expect(header).toContain('"Feasibility rationale","Impact rationale"');
    expect(first).toContain('"AP-001","TS-001"');
    expect(first).toContain(`"'=SUM(A1)"`);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/lib/risk-register.test.ts` — FAIL.

- [ ] **Step 3: Implement `src/lib/risk-register.ts`**

Imports: add `hasRationale` from `./engine` and `recordRef` from `./record-refs`.

```ts
export type RationaleGap = "impact" | "feasibility";
export interface RiskRegisterRow {
  // …existing…
  ref: string;
  threatRef: string;
  rationaleGaps: RationaleGap[];
  impactRationale: string;
  feasibilityRationale: string;
}
```

Inside the loop, after `linked` is computed:

```ts
      const rationaleGaps: RationaleGap[] = [];
      if (path && !hasRationale(path.feasibilityRationale)) rationaleGaps.push("feasibility");
      if (path && linked && !hasRationale(linked.impactRationale)) rationaleGaps.push("impact");
      const threatRef = recordRef(project, threat.id) ?? "";
```

and in the pushed row:

```ts
        ref: (path ? recordRef(project, path.id) : undefined) ?? threatRef, threatRef,
        rationaleGaps,
        impactRationale: linked?.impactRationale?.trim() ?? "",
        feasibilityRationale: path?.feasibilityRationale?.trim() ?? "",
```

Filter (import `parseRecordRefQuery, recordRefMatches` from `./record-refs` as well):

```ts
export function filterRiskRegister(rows: RiskRegisterRow[], query: string, filter: RegisterFilter, riskFilter: RegisterRiskFilter = "all", needsRationale = false): RiskRegisterRow[] {
  const normalized = query.trim().toLocaleLowerCase();
  // "ap-1" is a reference query and must find AP-001 even though it is not a substring of it.
  const refQuery = parseRecordRefQuery(query);
  return rows.filter((row) => (filter === "all" || row.status === filter)
    && (riskFilter === "all" || (riskFilter === "unassessed" ? row.risk === null : row.risk === Number(riskFilter)))
    && (!needsRationale || row.rationaleGaps.length > 0)
    && ((refQuery !== null && [row.ref, row.threatRef].some((ref) => ref !== "" && recordRefMatches(ref, refQuery)))
      || [row.item, row.asset, row.threat, row.path, row.stride, row.target.id, row.ref, row.threatRef].some((value) => value.toLocaleLowerCase().includes(normalized))));
}
```

CSV headers: `["Item", "Asset", "Threat", "Attack path", "Record ref", "Threat ref", "STRIDE", "Initial risk", "Residual risk", "Review status", "Treatment", "Impact basis", "Feasibility rationale", "Impact rationale", "Feasibility method", "Item ID", "Asset ID", "Threat ID", "Record ID"]` and the values row inserts `row.ref, row.threatRef` after `row.path` and `row.feasibilityRationale, row.impactRationale` after `row.impactBasis`.

- [ ] **Step 4: Update `src/components/builder/RiskRegister.tsx`**

- State: `const [needsRationale, setNeedsRationale] = useState(false);` and `filterRiskRegister(rows, query, filter, riskFilter, needsRationale)` in the `useMemo` (add to deps).
- Toolbar, after the second `Select`:
  ```tsx
  <label className="register-check"><input type="checkbox" checked={needsRationale} onChange={(event) => setNeedsRationale(event.target.checked)} />Needs rationale ({rows.filter((row) => row.rationaleGaps.length > 0).length})</label>
  ```
- First cell: `<b><RecordRef value={row.ref} /> {row.threat}</b><span>{row.path}</span>` — for a path row show `ref` before the path title instead: `<b>{row.threat}</b><span><RecordRef value={row.target.kind === "attackPath" ? row.ref : undefined} /> {row.path}</span>` and put the threat ref before the threat title: `<b><RecordRef value={row.threatRef} /> {row.threat}</b>`. Import `RecordRef` from `../ui`.
- Initial cell: after the pill, `{row.rationaleGaps.length > 0 && <small className="register-gap">No {row.rationaleGaps.join(" or ")} rationale</small>}`.
- "Clear filters" button also calls `setNeedsRationale(false)`.
- `src/styles/views.css` near `.register-toolbar`: `.register-check { display: inline-flex; align-items: center; gap: var(--space-2); font-size: var(--text-sm-size); color: var(--text-secondary); }` and `.register-gap { display: block; margin-top: var(--space-1); color: var(--status-warning-fg); font-size: var(--text-2xs-size); }` (confirm `--status-warning-fg` and `--space-2` exist in tokens.css; the pill rules already use the former).

- [ ] **Step 5: Run tests, typecheck, style lint**

Run: `npx vitest run src/lib/risk-register.test.ts && npx tsc --noEmit && npm run lint:styles && npm run test:run` — PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/risk-register.ts src/lib/risk-register.test.ts src/components/builder/RiskRegister.tsx src/styles/views.css
git commit -m "feat(tara): reference and rationale columns in the risk register"
```

---

### Task 8: Global search by reference

**Files:**
- Modify: `src/lib/search.ts` (`SearchHit.ref?`, `collectSearchHits`, `rankSearchHits`)
- Modify: `src/components/overlay/GlobalSearch.tsx` (chip)
- Test: `src/lib/search.test.ts`

**Interfaces:**
- Consumes: `recordRef`, `parseRecordRefQuery`, `recordRefMatches` (Task 2).
- Produces: `SearchHit.ref?: string`; `rankSearchHits` puts reference matches first when the query parses as a reference.

- [ ] **Step 1: Write the failing tests**

Append to `src/lib/search.test.ts` (import `withRecordRefs` from `./record-refs`):

```ts
describe("search by record reference", () => {
  it("carries the reference on item-tree hits and ranks reference matches first", () => {
    const { project } = fullProject();
    const withRefs = withRecordRefs(project);
    const hits = collectSearchHits(withRefs);
    const path = hits.find((hit) => hit.kind === "attackPath");
    expect(path?.ref).toBe("AP-001");
    expect(hits.find((hit) => hit.kind === "element")?.ref).toBeUndefined();
    const ranked = rankSearchHits(hits, "ap-1");
    expect(ranked[0]).toBe(path);
    const byPrefix = rankSearchHits(hits, "ds-");
    expect(byPrefix[0].kind).toBe("damage");
  });

  it("does not treat a bare two-letter query as a reference", () => {
    const hits = collectSearchHits(withRecordRefs(fullProject().project));
    const withoutRefs = hits.map((hit) => ({ ...hit, ref: undefined }));
    const labels = (ranked: SearchHit[]) => ranked.map((hit) => `${hit.kind}:${hit.id}`);
    expect(labels(rankSearchHits(hits, "as"))).toEqual(labels(rankSearchHits(withoutRefs, "as")));
  });

  it("renders the reference chip in the global search option", () => {
    const html = renderToStaticMarkup(createElement(GlobalSearch, { project: withRecordRefs(fullProject().project), onSelect: () => {}, onClose: () => {} }));
    expect(html).toContain('<code class="record-ref">AS-001</code>');
  });
});
```

(`GlobalSearch` renders every hit for an empty query — verify by reading `OverlayListbox`; if it renders nothing until a query exists, drop the third test and instead assert the chip via a direct `renderOption`-style check of the markup for a hit with `ref` set, following how this file already renders `GlobalSearch`.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/lib/search.test.ts` — FAIL.

- [ ] **Step 3: Implement**

`src/lib/search.ts`:
- `import { parseRecordRefQuery, recordRef, recordRefMatches } from "./record-refs";`
- `SearchHit` gains `/** Display reference ("AP-007") for item-tree records; absent for every other kind. */ ref?: string;`
- In `collectSearchHits`, add `ref: recordRef(project, item.id)` to the item hit, `recordRef(project, asset.id)` to the asset hit, and likewise for damage, threat and attackPath hits (not mitigation).
- `rankSearchHits`:

```ts
export function rankSearchHits(hits: SearchHit[], query: string): SearchHit[] {
  const refQuery = parseRecordRefQuery(query);
  const byRef = refQuery
    ? hits.filter((hit) => hit.ref !== undefined && recordRefMatches(hit.ref, refQuery))
        .sort((a, b) => a.ref!.localeCompare(b.ref!, undefined, { numeric: true }))
    : [];
  const seen = new Set(byRef);
  const rest = hits.filter((hit) => !seen.has(hit));
  const byLabel = fuzzyRank(query, rest, (hit) => hit.label);
  for (const hit of byLabel) seen.add(hit);
  const byContext = fuzzyRank(query, rest, (hit) => `${hit.label} ${hit.context}`).filter((hit) => !seen.has(hit));
  return [...byRef, ...byLabel, ...byContext];
}
```

`src/components/overlay/GlobalSearch.tsx` — in `renderOption`:

```tsx
<span className="gsearch-option-label">{hit.ref && <code className="record-ref">{hit.ref}</code>}{hit.ref ? " " : ""}{hit.label}</span>
```

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/lib/search.test.ts && npx tsc --noEmit && npm run test:run` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/search.ts src/lib/search.test.ts src/components/overlay/GlobalSearch.tsx
git commit -m "feat(tara): search TARA records by reference"
```

---

### Task 9: References in the baseline comparison

**Files:**
- Modify: `src/lib/assessment-changes.ts`
- Modify: `src/components/builder/AssessmentChanges.tsx`
- Test: `src/lib/assessment-changes.test.ts`

**Interfaces:**
- Produces: `AssessmentChange.ref?: string` — from the live project for added/changed, from `baseline.snapshot` for removed.

- [ ] **Step 1: Write the failing test**

```ts
  it("labels changes with the record reference, using the baseline's own map for removed records", () => {
    const { project, baseline, asset } = fixture();
    const sealedProject = withRecordRefs(project);
    const sealed: ProjectBaseline = { ...baseline, snapshot: structuredClone(sealedProject), digest: sha256(canonicalJson(structuredClone(sealedProject))) };
    // remove the original path, add a new one
    asset.threatScenarios[0].attackPaths = [makeAttackPath({ id: "path-new", title: "New route" })];
    const changes = compareAssessmentBaseline(withRecordRefs({ ...sealedProject, items: project.items }), sealed).changes;
    expect(changes.find((change) => change.state === "removed")?.ref).toBe("AP-001");
    expect(changes.find((change) => change.state === "added")?.ref).toBe("AP-002");
  });
```

(`fixture()` builds `project` and `asset` sharing references, so mutating `asset` mutates `project.items`; the `{ ...sealedProject, items: project.items }` spread carries the sealed counters so the new path gets `AP-002`.) Import `withRecordRefs` from `./record-refs`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/assessment-changes.test.ts` — FAIL (`ref` undefined).

- [ ] **Step 3: Implement**

`src/lib/assessment-changes.ts`:
- `import { recordRef } from "./record-refs";`
- `AssessmentChange` gains `ref?: string;`
- In the `for (const [id, record] of after)` loop push `ref: recordRef(project, record.target.id)`; in the removed loop push `ref: recordRef(baseline.snapshot, record.target.id)`.

`src/components/builder/AssessmentChanges.tsx`: import `RecordRef` from `../ui` and render `<b><RecordRef value={change.ref} /> {change.label}</b>`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/lib/assessment-changes.test.ts && npx tsc --noEmit && npm run test:run` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/assessment-changes.ts src/lib/assessment-changes.test.ts src/components/builder/AssessmentChanges.tsx
git commit -m "feat(tara): show record references in the baseline comparison"
```

---

### Task 10: Markdown report — references and rationale

**Files:**
- Modify: `src/lib/engine.ts` (`generateReport`, lines ~562–605)
- Test: `src/lib/engine.test.ts`

**Interfaces:**
- Consumes: `recordRef` (Task 2), `hasRationale` (Task 5). `engine.ts` may import `./record-refs` (both in `src/lib`, no cycle: `record-refs.ts` imports only `./types`).

- [ ] **Step 1: Write the failing test**

Append to `src/lib/engine.test.ts` (import `generateReport` from `./engine`, `withRecordRefs` from `./record-refs`, fixtures):

```ts
describe("generateReport references and rationale", () => {
  it("numbers records by reference and prints rationale columns", () => {
    const path = makeAttackPath({ title: "Debug port", feasibility: FEAS(4), feasibilityRationale: "Bench access" });
    const damage = makeDamage({ title: "Loss of routing", impact: IMPACT(3), impactRationale: "Blocks safety traffic" });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Bypass", attackPaths: [path] })] })] })] }));
    const md = generateReport(project, "max");
    expect(md).toContain("| Ref | Scenario | S | F | O | P | Impact value | ASIL | Rationale |");
    expect(md).toContain("| DS-001 | Loss of routing | 3 | 0 | 0 | 0 | 4 | — | Blocks safety traffic |");
    expect(md).toContain("**TS-001: Bypass**");
    expect(md).toContain("| Ref | Attack path | Vector | ET | SE | KI | WO | EQ | AF | Impact | Risk | Rationale |");
    expect(md).toContain("| AP-001 | Debug port |");
    expect(md).toContain("| Bench access |");
  });

  it("prints a dash for a missing rationale and never fails without a reference map", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ title: "D" })], threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ title: "P" })] })] })] })] });
    const md = generateReport(project, "max");
    expect(md).toContain("| — | D |");
    expect(md).toContain("| — | P |");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/engine.test.ts` — FAIL.

- [ ] **Step 3: Implement**

In `generateReport`, add at the top `const refOf = (id: string) => recordRef(p, id) ?? "—";` and `const rationale = (text?: string) => hasRationale(text) ? esc(text!.trim()) : "—";` (use the file's existing `esc` helper; if `esc` collapses newlines it is already what the tables need).

Damage table:

```ts
push("| Ref | Scenario | S | F | O | P | Impact value | ASIL | Rationale |");
push("|---|---|---|---|---|---|---|---|---|");
asset.damageScenarios.forEach((d) => {
  push(`| ${refOf(d.id)} | ${esc(d.title)} | ${d.impact.safety} | ${d.impact.financial} | ${d.impact.operational} | ${d.impact.privacy} | ${impactValue(d.impact)} | ${damageAsil(d) ?? "—"} | ${rationale(d.impactRationale)} |`);
});
```

Threat heading: `push(\`**${refOf(threat.id)}: ${threat.title}** (STRIDE: …\`)` replacing `T${k + 1}`.

Attack-path table:

```ts
push("| Ref | Attack path | Vector | ET | SE | KI | WO | EQ | AF | Impact | Risk | Rationale |");
push("|---|---|---|---|---|---|---|---|---|---|---|---|");
threat.attackPaths.forEach((ap) => {
  // …af, imp, rv unchanged…
  push(`| ${refOf(ap.id)} | ${esc(ap.title)} | ${esc(ap.vector)} | ${ap.feasibility.elapsedTime} | ${ap.feasibility.specialistExpertise} | ${ap.feasibility.knowledge} | ${ap.feasibility.windowOfOpportunity} | ${ap.feasibility.equipment} | ${rv === null ? "—" : af} | ${rv === null ? "—" : imp} | **${rv ?? "Needs assessment"}** | ${rationale(ap.feasibilityRationale)} |`);
});
```

Remove the now-unused `k`/`m` index parameters. Check `esc` escapes `|` in user text; if it does not, extend it to replace `|` with `\|` so a rationale cannot break the table.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/lib/engine.test.ts && npm run test:run` — PASS (fix any report snapshot/expectation tests elsewhere that pinned the old headers; `reporting.test.ts` and `commands.test.ts` may check the Markdown export).

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine.ts src/lib/engine.test.ts
git commit -m "feat(tara): reference and rationale columns in the Markdown report"
```

---

### Task 11: Report Studio engineering detail tables

**Files:**
- Modify: `src/components/ReportDocument.tsx` (engineering section ~lines 240–262; treatment table ~line 379)
- Modify: `src/styles/report.css` (`.report-detail-table`)
- Test: `src/components/ReportDocument.test.tsx`

**Interfaces:**
- Consumes: `recordRef`, `hasRationale`, `impactValue`, `attackFeasibility`, `attackPathRisk`, `assetMaxImpact`, `assessmentGap` from the existing modules.

- [ ] **Step 1: Write the failing test**

In `src/components/ReportDocument.test.tsx`, `renderReport` uses the `audit` edition. Add a variant that renders `engineering` (copy `renderReport`, set `audience: "engineering" as const`, name it `renderEngineering`). Then:

```tsx
describe("engineering edition detail tables", () => {
  it("lists damage scenarios and attack paths with references, ratings and rationale", () => {
    const path = makeAttackPath({ title: "Debug port", feasibility: FEAS(4), feasibilityRationale: "Bench access" });
    const damage = makeDamage({ title: "Loss of routing", impact: IMPACT(3), impactRationale: "Blocks safety traffic" });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ name: "Gateway", damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Bypass", attackPaths: [path] })] })] })] }));
    const html = renderEngineering(project);
    expect(html).toContain('<code class="record-ref">DS-001</code>');
    expect(html).toContain("Blocks safety traffic");
    expect(html).toContain('<code class="record-ref">AP-001</code>');
    expect(html).toContain("Bench access");
    expect(html).toContain("report-damage-table");
    expect(html).toContain("report-path-table");
  });

  it("marks a missing rationale and keeps the tables out of the executive edition", () => {
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage()], threatScenarios: [makeThreat({ attackPaths: [makeAttackPath()] })] })] })] }));
    expect(renderEngineering(project)).toContain("No rationale");
    const executive = renderToStaticMarkup(<ReportDocument project={project} method="max" studio={{ ...reportStudioState(project), audience: "executive" }} readiness={reportReadiness(project, "max")} claims={reportClaims(project, "max")} risks={priorityRisks(project, "max")} narrative="n" selectedClaimId="" onSelectClaim={() => {}} />);
    expect(executive).not.toContain("report-damage-table");
  });
});
```

Import `withRecordRefs` from `../lib/record-refs`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/components/ReportDocument.test.tsx` — FAIL.

- [ ] **Step 3: Implement**

`src/components/ReportDocument.tsx` — imports: `recordRef` from `../lib/record-refs`; `hasRationale, impactValue, attackFeasibility, attackPathRisk, assetMaxImpact` from `../lib/engine` (add to the existing import). Inside the component: `const refOf = (id: string) => recordRef(project, id);` and a small helper above the component:

```tsx
function Rationale({ text }: { text?: string }) {
  return hasRationale(text) ? <span className="report-rationale">{text!.trim()}</span> : <span className="report-treatment-state gap">No rationale</span>;
}
```

Inside the engineering `report-asset-block`, after the asset `<p>`:

```tsx
{asset.damageScenarios.length > 0 && (
  <table className="report-detail-table report-damage-table">
    <thead><tr><th>Ref</th><th>Damage scenario</th><th>S</th><th>F</th><th>O</th><th>P</th><th>Impact</th><th>Rationale</th></tr></thead>
    <tbody>
      {asset.damageScenarios.map((damage) => (
        <tr key={damage.id}>
          <td><code className="record-ref">{refOf(damage.id) ?? "—"}</code></td>
          <td><b>{damage.title}</b>{damage.description && <small>{damage.description}</small>}</td>
          <td>{damage.impact.safety}</td><td>{damage.impact.financial}</td><td>{damage.impact.operational}</td><td>{damage.impact.privacy}</td>
          <td>{impactValue(damage.impact)}</td>
          <td><Rationale text={damage.impactRationale} /></td>
        </tr>
      ))}
    </tbody>
  </table>
)}
```

Replace the threat `map` body so each threat renders its line then, when it has paths, a table:

```tsx
{asset.threatScenarios.map((threat) => (
  <div key={threat.id}>
    <div className="report-threat-line">
      <RiskBand risk={threatRisk(asset, threat, method)} />
      <div><b><code className="record-ref">{refOf(threat.id) ?? "—"}</code> {threat.title}</b><span>{threat.attackPaths.length} attack path{threat.attackPaths.length === 1 ? "" : "s"} · {threat.mitigations.length} mitigation{threat.mitigations.length === 1 ? "" : "s"}</span></div>
      <code>{threat.architectureSource?.ruleId ?? threat.stride}</code>
    </div>
    {threat.attackPaths.length > 0 && (
      <table className="report-detail-table report-path-table">
        <thead><tr><th>Ref</th><th>Attack path</th><th>Vector</th><th>ET</th><th>SE</th><th>KI</th><th>WO</th><th>EQ</th><th>AF</th><th>Impact</th><th>Risk</th><th>Rationale</th></tr></thead>
        <tbody>
          {threat.attackPaths.map((path) => {
            const risk = attackPathRisk(asset, path, method);
            const linked = path.damageScenarioId ? asset.damageScenarios.find((d) => d.id === path.damageScenarioId) : undefined;
            const impact = risk === null ? "—" : linked ? impactValue(linked.impact) : assetMaxImpact(asset);
            const f = path.feasibility;
            return (
              <tr key={path.id}>
                <td><code className="record-ref">{refOf(path.id) ?? "—"}</code></td>
                <td><b>{path.title}</b>{path.description && <small>{path.description}</small>}</td>
                <td>{path.vector}</td>
                <td>{f.elapsedTime}</td><td>{f.specialistExpertise}</td><td>{f.knowledge}</td><td>{f.windowOfOpportunity}</td><td>{f.equipment}</td>
                <td>{risk === null ? "—" : attackFeasibility(f, method)}</td>
                <td>{impact}</td>
                <td>{risk === null ? <span className="report-treatment-state gap">Needs assessment</span> : <RiskBand risk={risk} />}</td>
                <td><Rationale text={path.feasibilityRationale} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    )}
  </div>
))}
```

Treatment table first cell: `<td><b><code className="record-ref">{refOf(row.pathId) ?? "—"}</code> {row.threatTitle}</b><small>{row.pathTitle}</small></td>` — `row.pathId` exists on `TreatmentDecisionRow` (`reporting.ts` ~line 220); show the *path* reference there since one row is one path.

`src/styles/report.css` — after the `.report-threat-line` rule:

```css
.report-detail-table { width: 100%; margin: 6px 0 10px; border-collapse: collapse; table-layout: fixed; }
.report-detail-table th { padding: 5px 6px; color: var(--report-caption); text-align: left; text-transform: uppercase; letter-spacing: .45px; background: var(--report-table-head-bg); border-bottom: 1px solid var(--report-table-head-line); font-size: var(--text-print-2xs-size); }
.report-detail-table td { padding: 6px; color: var(--report-table-body-ink); border-bottom: 1px solid var(--report-table-body-line); vertical-align: top; font-size: var(--text-print-xs-size); }
.report-detail-table td > b { display: block; color: var(--report-label-strong); font-size: var(--text-print-xs-size); }
.report-detail-table td > small { display: block; margin-top: 2px; color: var(--report-faint); font-size: var(--text-print-2xs-size); }
.report-detail-table .record-ref { background: transparent; border: 0; padding: 0; color: var(--report-brand-strong); font-size: var(--text-print-2xs-size); }
.report-damage-table th:first-child, .report-path-table th:first-child { width: 48px; }
.report-damage-table th:nth-child(n+3):nth-child(-n+7) { width: 34px; }
.report-path-table th:nth-child(n+4):nth-child(-n+11) { width: 30px; }
.report-rationale { white-space: pre-wrap; }
```

Add `.report-detail-table tr` to the print `break-inside: avoid` list at the bottom of the file.

- [ ] **Step 4: Run tests, typecheck, style lint**

Run: `npx vitest run src/components/ReportDocument.test.tsx && npx tsc --noEmit && npm run lint:styles && npm run test:run` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/ReportDocument.tsx src/components/ReportDocument.test.tsx src/styles/report.css
git commit -m "feat(tara): engineering report tables with references and rationale"
```

---

### Task 12: Verification, browser check and documentation

**Files:**
- Create: `artifacts/assessment-worksheet-2026-09-07/README.md` (+ screenshots)
- Modify: `docs/product/2026-09-07-engineering-workflow.md` (new "Assessment worksheet delivered" section)
- Modify: `README.md` (feature list: references, rationale, inline rating; fix list)

- [ ] **Step 1: Run every gate**

```bash
npx tsc --noEmit && npm run lint:styles && npm run test:run && npm run build
```

All must pass; record the test count.

- [ ] **Step 2: Browser check**

Start `npm run dev` detached (`(nohup npm run dev > /tmp/oxtara-vite.log 2>&1 &)`), open `http://localhost:1420` in Chrome (browser persistence is localStorage only), click "Explore a reference TARA", then verify and screenshot into the artifacts folder:
1. Analysis → Central Gateway: reference chips on the asset, damage rows, threat heads and path rows; "No rationale" pills.
2. Change one metric inline on a path row; the AF/risk text and pill update without a modal.
3. Edit the path, enter a feasibility rationale, save; the row shows it and the pill is gone.
4. Edit the threat title; confirm its status and attack method survive.
5. Risk register: reference chips, the "Needs rationale" checkbox filters, search "AP-1" finds the path, "Export visible CSV" downloads with the new columns.
6. ⌘F, type "ap-1": the path is first with its chip.
7. Reports → Engineering edition shows the two new tables.

Stop the server afterwards (`pkill -f vite`) and close the tab.

- [ ] **Step 3: Write the artifacts README**

`artifacts/assessment-worksheet-2026-09-07/README.md`: what was checked, screenshot filenames, the test count, and explicit limits: rationale is not enforced; references are system-assigned and not editable; native packaging not rebuilt; CAL table still unverified.

- [ ] **Step 4: Update the product doc and README**

Append to `docs/product/2026-09-07-engineering-workflow.md`:

```markdown
## Assessment worksheet delivered

Every item, asset, damage scenario, threat scenario and attack path now carries a stable reference (IT/AS/DS/TS/AP-nnn) shown in the editors, register, CSV, both report formats, baseline comparison and global search. References are assigned once, never reused, and live beside the records so existing report fingerprints and baselines are unaffected.

Damage scenarios and attack paths accept an optional rationale for their ratings. The register flags and filters rows that lack one, the CSV and reports print it, and the baseline comparison shows edits to it. Missing rationale is never a gate.

Feasibility metrics are editable directly on the attack-path row. The threat and attack-path modals no longer discard fields they do not display (status, justification, attack method, rule-pack provenance, a recorded treatment decision).

Validation: <N> frontend tests, typecheck, style lint and production build passed. Browser evidence is under `artifacts/assessment-worksheet-2026-09-07/`.
```

In `README.md` Features, extend the "TARA workflow" bullet with references, inline rating and rationale in one sentence each.

- [ ] **Step 5: Commit**

```bash
git add artifacts/assessment-worksheet-2026-09-07 docs/product/2026-09-07-engineering-workflow.md README.md
git commit -m "docs(tara): record assessment worksheet delivery evidence"
```
