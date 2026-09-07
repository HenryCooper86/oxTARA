# Structured Mitigations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `ThreatScenario.mitigations` from `string[]` into control records with a reference, status, owner and linked attack paths, migrate existing projects, and add a project-wide Controls view.

**Architecture:** One pure module (`src/lib/mitigations.ts`) owns the record factory, title-based dedupe/merge, the storage-boundary migration and the status vocabulary. Task 1 flips the type and converts every producer/consumer mechanically so the suite is green again; later tasks add the new behaviour surface by surface (readiness semantics, id-based search/selection/evidence, editor rows and modal, Controls view, reports).

**Tech Stack:** React 19 + TypeScript, Vitest (node environment, `renderToStaticMarkup` for component tests). No Rust changes.

**Spec:** `docs/superpowers/specs/2026-09-07-structured-mitigations-design.md`

## Global Constraints

- `Mitigation = { id, title, status, owner?, description?, attackPathIds? }`; `MitigationStatus = "proposed" | "planned" | "implemented" | "verified" | "rejected"`; migrated strings become records with status `"proposed"`; ids come from `uid("mit")`.
- Reference prefix for mitigations is exactly `MT`, numbered after the threat's attack paths.
- Dedupe/merge of mitigations within a threat is by case-insensitive trimmed title; existing records are never replaced by a merge.
- A threat counts as treated when it has at least one mitigation whose status is not `rejected` (readiness and report gates). Implemented/verified counts are informational only.
- Catalog template data stays `string[]`; conversion happens where records are instantiated.
- Legacy AI-evidence refs (no `id`) keep resolving by title; new refs carry the mitigation id and fingerprint `{ title, description }` only.
- `src/lib/**` must not import from `src/components/**` or `src/views/**`. CSS uses `var(--…)` tokens only (`npm run lint:styles`).
- Tests never assert on generated ids or timestamps.
- Commit after every task. Commit messages carry NO trailer lines (no Co-Authored-By, no session links).
- Run `npx tsc --noEmit`, the task's test files, then `npm run test:run` before each commit.

---

### Task 1: Type flip, mitigations module, migration, references — suite green

**Files:**
- Modify: `src/lib/types.ts`
- Create: `src/lib/mitigations.ts`, `src/lib/mitigations.test.ts`
- Modify: `src/lib/record-refs.ts`, `src/lib/record-refs.test.ts`
- Modify: `src/lib/store.tsx` (`ensureProtectedProjectState`)
- Modify: `src/lib/__fixtures__/project.ts` (add `makeMitigation`)
- Modify (mechanical conversions): `src/lib/engine.ts`, `src/lib/catalog.ts`, `src/lib/generation.ts`, `src/lib/evidence.ts`, `src/lib/search.ts`, `src/lib/architecture-threats.ts`, `src/lib/continuous-operations.ts`, `src/components/builder/AssetEditor.tsx`
- Modify (fixtures/assertions): every test file that builds `mitigations: [...]` of strings — `src/components/builder/AssetEditor.test.tsx`, `src/components/ReportDocument.test.tsx`, `src/lib/architecture-threats.test.ts`, `src/lib/assurance.test.ts`, `src/lib/continuous-operations.test.ts`, `src/lib/engine.test.ts`, `src/lib/reporting.test.ts`, `src/lib/search.test.ts`, `src/lib/store.test.ts`, `src/lib/tara-canvas-commands.test.ts`, `src/lib/tara-canvas-impact.test.ts`, `src/lib/treatment.test.ts`, `src/views/TARAView.test.tsx`

**Interfaces:**
- Produces in `types.ts`: `MitigationStatus`, `Mitigation`, `ThreatScenario.mitigations: Mitigation[]`, `RecordRefPrefix` includes `"MT"`.
- Produces in `mitigations.ts`:
  - `MITIGATION_STATUSES: readonly MitigationStatus[]` = `["proposed", "planned", "implemented", "verified", "rejected"]`
  - `MITIGATION_STATUS_LABELS: Record<MitigationStatus, string>` = Proposed / Planned / Implemented / Verified / Rejected
  - `newMitigation(partial?: Partial<Mitigation>): Mitigation`
  - `normalizeMitigationTitle(title: string): string` — `title.trim().toLocaleLowerCase()`
  - `mitigationsFromTitles(titles: readonly string[]): Mitigation[]`
  - `mergeMitigationTitles(existing: readonly Mitigation[], titles: readonly string[]): Mitigation[]`
  - `dedupeMitigations(records: readonly Mitigation[]): Mitigation[]` — first record per normalised title wins
  - `activeMitigations(threat: Pick<ThreatScenario, "mitigations">): Mitigation[]`
  - `isImplemented(m: Mitigation): boolean`
  - `mitigationEvidenceEntity(m: Mitigation): { title: string; description?: string }`
  - `ensureProjectMitigations(project: Project): Project`
- Produces in fixtures: `makeMitigation(over?: Partial<Mitigation>): Mitigation`.

- [ ] **Step 1: Types**

In `src/lib/types.ts`, before `ThreatScenario`:

```ts
export type MitigationStatus = "proposed" | "planned" | "implemented" | "verified" | "rejected";

/**
 * A control recorded against a threat scenario. Was a bare string before the
 * structured-mitigations increment; `ensureProjectMitigations` (mitigations.ts) wraps
 * legacy strings into records at the storage boundary.
 */
export interface Mitigation {
  id: string;
  title: string;
  description?: string;
  status: MitigationStatus;
  owner?: string;
  /** Attack paths of the same threat this control addresses. Empty/absent means the whole threat. */
  attackPathIds?: string[];
}
```

Change `mitigations: string[];` on `ThreatScenario` to `mitigations: Mitigation[];`. Change `RecordRefPrefix` to `"IT" | "AS" | "DS" | "TS" | "AP" | "MT"`.

- [ ] **Step 2: Write the failing tests for the module and references**

Create `src/lib/mitigations.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  activeMitigations, dedupeMitigations, ensureProjectMitigations, isImplemented, mergeMitigationTitles,
  mitigationEvidenceEntity, mitigationsFromTitles, newMitigation, MITIGATION_STATUSES,
} from "./mitigations";
import { makeAsset, makeItem, makeMitigation, makeProject, makeThreat } from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import type { Project } from "./types";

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

  it("does not mutate its input", () => {
    const fixture = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    const before = JSON.stringify(fixture);
    ensureProjectMitigations(fixture);
    expect(JSON.stringify(fixture)).toBe(before);
  });
});
```

Append to `src/lib/record-refs.test.ts`:

```ts
describe("mitigation references", () => {
  it("numbers mitigations MT after the threat's attack paths, in document order", () => {
    const threat = makeThreat({ id: "thr-1", attackPaths: [makeAttackPath({ id: "atk-1" })], mitigations: [makeMitigation({ id: "mit-1" }), makeMitigation({ id: "mit-2" })] });
    const project = withRecordRefs(makeProject({ items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1", threatScenarios: [threat] })] })] }));
    expect(project.recordRefs?.byId).toMatchObject({ "mit-1": "MT-001", "mit-2": "MT-002", "atk-1": "AP-001" });
    expect(project.recordRefs?.next.MT).toBe(3);
  });

  it("repairs a legacy map that predates the MT counter", () => {
    const threat = makeThreat({ id: "thr-1", mitigations: [makeMitigation({ id: "mit-1" })] });
    const project = withRecordRefs(makeProject({ items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1", threatScenarios: [threat] })] })] }));
    const legacy = { ...project, recordRefs: { schemaVersion: 1 as const, next: { IT: 2, AS: 2, DS: 1, TS: 2, AP: 1 } as never, byId: { "itm-1": "IT-001", "ast-1": "AS-001", "thr-1": "TS-001" } } };
    expect(withRecordRefs(legacy).recordRefs?.byId["mit-1"]).toBe("MT-001");
  });
});
```

(Add `makeMitigation` to that file's fixture import.)

Append to `src/lib/assessment-changes.test.ts` (it has a `fixture()` helper; `asset.threatScenarios[0]` is the threat):

```ts
  it("shows a mitigation status change as a per-record field change", () => {
    const { project, baseline, asset } = fixture();
    const mitigation = makeMitigation({ id: "mit-1", title: "Secure boot" });
    asset.threatScenarios[0].mitigations = [mitigation];
    const sealedProject = structuredClone(project);
    const sealed = { ...baseline, snapshot: structuredClone(sealedProject), digest: sha256(canonicalJson(structuredClone(sealedProject))) };
    mitigation.status = "implemented";
    const [change] = compareAssessmentBaseline(project, sealed).changes;
    expect(change.details).toContainEqual(expect.objectContaining({ group: "Threat and controls", field: expect.stringContaining("Secure boot [mit-1]"), before: expect.stringContaining("proposed"), after: expect.stringContaining("implemented") }));
  });
```

(Confirm the exact `field` wording `assessmentFieldChanges` produces for an identified array entry and adjust the `stringContaining` to it.) And to `src/lib/catalog.test.ts`:

```ts
  it("instantiates template mitigations as proposed records", () => {
    const asset = draftAsset(ASSET_TEMPLATES[0].id, "Gateway");
    const mitigations = asset.threatScenarios.flatMap((t) => t.mitigations);
    expect(mitigations.length).toBeGreaterThan(0);
    expect(mitigations.every((m) => typeof m.id === "string" && m.status === "proposed" && m.title.length > 0)).toBe(true);
  });
```

(Use whatever `draftAsset`'s real parameters are in `catalog.ts`.)

- [ ] **Step 3: Run the new tests to verify they fail**

Run: `npx vitest run src/lib/mitigations.test.ts src/lib/record-refs.test.ts` — FAIL (module missing / MT unknown).

- [ ] **Step 4: Break the id cycle, then implement `src/lib/mitigations.ts`**

`engine.ts` will import `mitigations.ts` (Task 2) and `mitigations.ts` needs `uid`, so `uid` moves first: create `src/lib/uid.ts` containing the existing `uid` function verbatim (move it out of `engine.ts`), and in `engine.ts` replace the definition with `export { uid } from "./uid";` so every existing importer keeps working.

```ts
// oxTARA — mitigations as control records.
//
// A mitigation used to be a bare string on ThreatScenario.mitigations. It is now a record
// with an id (so search, selection, AI evidence and the baseline diff can name it), a
// status and an owner (so implementation can be tracked), and the attack paths it
// addresses. This module owns the factory, the title-based dedupe every producer relies
// on, and the storage-boundary migration that wraps legacy strings.
import { uid } from "./uid";
import type { Mitigation, MitigationStatus, Project, ThreatScenario } from "./types";

export const MITIGATION_STATUSES: readonly MitigationStatus[] = ["proposed", "planned", "implemented", "verified", "rejected"];

export const MITIGATION_STATUS_LABELS: Record<MitigationStatus, string> = {
  proposed: "Proposed", planned: "Planned", implemented: "Implemented", verified: "Verified", rejected: "Rejected",
};

export function newMitigation(partial: Partial<Mitigation> = {}): Mitigation {
  return {
    id: partial.id ?? uid("mit"),
    title: partial.title ?? "Mitigation",
    description: partial.description,
    status: partial.status ?? "proposed",
    owner: partial.owner,
    attackPathIds: partial.attackPathIds,
  };
}

export function normalizeMitigationTitle(title: string): string {
  return title.trim().toLocaleLowerCase();
}

/** Records from free-text titles: trimmed, blanks dropped, duplicates (case-insensitive) collapsed. */
export function mitigationsFromTitles(titles: readonly string[]): Mitigation[] {
  return mergeMitigationTitles([], titles);
}

/** Appends a record for every title not already present; existing records are returned as-is. */
export function mergeMitigationTitles(existing: readonly Mitigation[], titles: readonly string[]): Mitigation[] {
  const seen = new Set(existing.map((m) => normalizeMitigationTitle(m.title)));
  const merged = [...existing];
  for (const raw of titles) {
    const title = raw.trim();
    const key = normalizeMitigationTitle(title);
    if (!title || seen.has(key)) continue;
    seen.add(key);
    merged.push(newMitigation({ title }));
  }
  return merged;
}

/** First record per normalised title wins; used when several threats are consolidated into one. */
export function dedupeMitigations(records: readonly Mitigation[]): Mitigation[] {
  const seen = new Set<string>();
  const out: Mitigation[] = [];
  for (const m of records) {
    const key = normalizeMitigationTitle(m.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

export function activeMitigations(threat: Pick<ThreatScenario, "mitigations">): Mitigation[] {
  return threat.mitigations.filter((m) => m.status !== "rejected");
}

export function isImplemented(m: Mitigation): boolean {
  return m.status === "implemented" || m.status === "verified";
}

/** The part of a record whose change means AI-generated content was edited; status/owner are bookkeeping. */
export function mitigationEvidenceEntity(m: Mitigation): { title: string; description?: string } {
  return { title: m.title, description: m.description };
}

function isMitigationStatus(value: unknown): value is MitigationStatus {
  return typeof value === "string" && (MITIGATION_STATUSES as readonly string[]).includes(value);
}

/** True when the entry is already a well-formed record. */
function isRecord(entry: unknown): entry is Mitigation {
  return typeof entry === "object" && entry !== null && typeof (entry as Mitigation).id === "string"
    && typeof (entry as Mitigation).title === "string" && isMitigationStatus((entry as Mitigation).status);
}

function migrateEntry(entry: unknown): Mitigation | null {
  if (typeof entry === "string") return entry.trim() ? newMitigation({ title: entry.trim() }) : null;
  if (typeof entry === "object" && entry !== null) {
    const rec = entry as Partial<Mitigation>;
    const title = typeof rec.title === "string" ? rec.title : "";
    if (!title.trim()) return null;
    return newMitigation({ ...rec, id: typeof rec.id === "string" && rec.id ? rec.id : undefined, title, status: isMitigationStatus(rec.status) ? rec.status : "proposed" });
  }
  return null;
}

/**
 * Storage-boundary migration: wraps legacy string mitigations into records and repairs
 * partial records. Returns the SAME project object when every mitigation is already a
 * well-formed record, so callers can compare by identity (same contract as withRecordRefs).
 */
export function ensureProjectMitigations(project: Project): Project {
  let changed = false;
  const items = project.items.map((item) => {
    let itemChanged = false;
    const assets = item.assets.map((asset) => {
      let assetChanged = false;
      const threatScenarios = asset.threatScenarios.map((threat) => {
        const raw = (threat.mitigations ?? []) as unknown[];
        if (raw.every(isRecord)) return threat;
        assetChanged = true;
        const mitigations = dedupeMitigations(raw.map(migrateEntry).filter((m): m is Mitigation => m !== null));
        return { ...threat, mitigations };
      });
      if (!assetChanged) return asset;
      itemChanged = true;
      return { ...asset, threatScenarios };
    });
    if (!itemChanged) return item;
    changed = true;
    return { ...item, assets };
  });
  return changed ? { ...project, items } : project;
}
```

`src/lib/__fixtures__/project.ts` — add:

```ts
import { newMitigation } from "../mitigations";
export function makeMitigation(over: Partial<Mitigation> = {}): Mitigation {
  return { ...newMitigation({ title: "Fixture mitigation" }), ...over };
}
```

(and `Mitigation` to its type imports).

- [ ] **Step 5: References**

`src/lib/record-refs.ts`: `RECORD_REF_PREFIXES = ["IT", "AS", "DS", "TS", "AP", "MT"]`; `emptyCounters()` adds `MT: 1`; in `recordIds`, after the attack-path loop inside each threat: `for (const mitigation of threat.mitigations) yield [mitigation.id, "MT"];`.

`src/lib/store.tsx`: `ensureProtectedProjectState` becomes `withRecordRefs(ensureProjectMitigations(ensureProjectContinuousAssurance(ensureProjectGovernance(project))))` — mitigations must be records before references are assigned. Import from `./mitigations`.

- [ ] **Step 6: Mechanical conversions (behaviour-preserving)**

Apply exactly these, then let `npx tsc --noEmit` find anything missed:

- `src/lib/engine.ts`: Markdown report line `threat.mitigations.forEach((m) => push(\`- ${esc(m)}\`))` → `esc(m.title)`. Everything else in engine.ts only reads `.length` and stays.
- `src/lib/catalog.ts`: the two `newThreat({ … mitigations: [...th.mitigations] })` sites (`draftAsset`, `draftThreats`) → `mitigations: mitigationsFromTitles(th.mitigations)`. `ThreatDraft.mitigations` and `suggestAssetDrafts`/`suggestThreats` stay `string[]` (they are AI-shaped drafts converted by generation.ts).
- `src/lib/generation.ts`: `toThreat` → `mitigations: mitigationsFromTitles(Array.isArray(rec.mitigations) ? rec.mitigations.map(String) : [])`; the `"mitigations"` kind branch →
  ```ts
  const before = target.mitigations.length;
  target.mitigations = mergeMitigationTitles(target.mitigations, items.map(String));
  const inserted = target.mitigations.slice(before);
  linkedEntities.push(...inserted.map((m) => createEvidenceEntityRef("mitigation", m.title, m.title, undefined, target.id)));
  ```
  (legacy-shaped evidence ref for now; Task 3 switches it to id + entity.) Keep `count: inserted.length` semantics.
- `src/lib/evidence.ts` `linkedEntity`: `findThreat(project, ref.parentId)?.mitigations.some((m) => m.title === ref.label) ? ref.label : undefined` (legacy semantics preserved; Task 3 adds the id path).
- `src/lib/search.ts`: keep the positional id for now (`${threat.id}::mitigation-${index}`) but `label: mitigation.title` (Task 3 flips to record ids and removes the positional machinery).
- `src/lib/architecture-threats.ts`: `mitigations: [generated.recommendation]` → `mitigations: mitigationsFromTitles([generated.recommendation])`; the consolidation line → `mitigations: mergeMitigationTitles(dedupeMitigations(all.flatMap((threat) => threat.mitigations)), [generated.recommendation])`; drop `uniqueStrings` if now unused.
- `src/lib/continuous-operations.ts` `updateThreatFromKnowledge`: `mitigations: mergeMitigationTitles(threat.mitigations, mitigations)`.
- `src/components/builder/AssetEditor.tsx`: `addMitigation` → `if (t && !t.mitigations.some((m) => normalizeMitigationTitle(m.title) === normalizeMitigationTitle(title))) t.mitigations.push(newMitigation({ title }))`; the row renders `{m.title}` and the aria-label uses `m.title`; everything else (positional ids, `removeMitigation` by index) stays for Task 4.
- Tests: replace every string-array fixture `mitigations: ["A", "B"]` with `mitigations: mitigationsFromTitles(["A", "B"])` (import from `../mitigations` / `./mitigations`), and every assertion on `mitigations` equal to strings with the titles (`.map((m) => m.title)`) or with `expect.arrayContaining([expect.objectContaining({ title: "A" })])`. Keep every assertion's intent; do not delete tests.

- [ ] **Step 7: Typecheck and run the suite**

Run: `npx tsc --noEmit` until clean, then `npm run test:run` until green (expect only fixture-shape fixes). Then `npx vitest run src/lib/mitigations.test.ts src/lib/record-refs.test.ts` — PASS.

- [ ] **Step 8: Commit**

```bash
git add -A src/lib src/components src/views
git commit -m "feat(tara): make mitigations control records with references"
```

---

### Task 2: Readiness, report gates, summary counts and the Markdown report

**Files:**
- Modify: `src/lib/types.ts` (`ProjectSummary.implementedMitigationCount`)
- Modify: `src/lib/engine.ts` (`summarizeProject`, `projectReadiness`, `generateReport`)
- Modify: `src/lib/reporting.ts` (`priorityRisks` row, `reportReadiness`)
- Test: `src/lib/engine.test.ts`, `src/lib/reporting.test.ts`

**Interfaces:**
- `ProjectSummary.implementedMitigationCount: number`; `PriorityRiskRow.implementedMitigationCount: number`.
- Markdown: `_Mitigations:_` bullets become `- [MT-001] Title — Implemented · Owner` (owner omitted when absent; reference `—` when missing); open-risk line reads `mitigations defined (N, k implemented)`.

- [ ] **Step 1: Write the failing tests**

`src/lib/engine.test.ts`:

```ts
describe("mitigation status semantics", () => {
  it("counts a threat as treated only when it has a non-rejected mitigation", () => {
    const high = makeAttackPath({ feasibility: FEAS(5) });
    const rejectedOnly = makeThreat({ attackPaths: [high], mitigations: [makeMitigation({ status: "rejected" })] });
    const asset = makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [rejectedOnly] });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(1);
    rejectedOnly.mitigations.push(makeMitigation({ status: "planned" }));
    expect(projectReadiness(project, "max").openTreatmentCount).toBe(0);
  });

  it("reports implemented and verified mitigations in the summary", () => {
    const threat = makeThreat({ mitigations: [makeMitigation({ status: "implemented" }), makeMitigation({ status: "verified" }), makeMitigation({ status: "proposed" })] });
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const summary = summarizeProject(project, "max");
    expect(summary.mitigationCount).toBe(3);
    expect(summary.implementedMitigationCount).toBe(2);
  });

  it("prints mitigation references, status and owner in the Markdown report", () => {
    const threat = makeThreat({ title: "Bypass", mitigations: [makeMitigation({ id: "mit-1", title: "Deny-by-default firewall", status: "implemented", owner: "Platform team" }), makeMitigation({ id: "mit-2", title: "Audit logging" })] });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] }));
    const md = generateReport(project, "max");
    expect(md).toContain("- [MT-001] Deny-by-default firewall — Implemented · Platform team");
    expect(md).toContain("- [MT-002] Audit logging — Proposed");
  });
});
```

`src/lib/reporting.test.ts`:

```ts
describe("treatment state with mitigation status", () => {
  it("does not count a rejected-only threat as covered", () => {
    const high = makeAttackPath({ feasibility: FEAS(5) });
    const threat = makeThreat({ attackPaths: [high], mitigations: [makeMitigation({ status: "rejected" })] });
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [threat] })] })] });
    expect(priorityRisks(project, "max")[0]).toMatchObject({ treatmentState: "gap", mitigationCount: 1, implementedMitigationCount: 0 });
    threat.mitigations.push(makeMitigation({ status: "verified" }));
    expect(priorityRisks(project, "max")[0]).toMatchObject({ treatmentState: "covered", implementedMitigationCount: 1 });
  });
});
```

(Import `makeMitigation`, `withRecordRefs`, `projectReadiness`, `summarizeProject`, `generateReport`, `priorityRisks` as needed; check the existing imports in each file.)

- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/lib/engine.test.ts src/lib/reporting.test.ts`.

- [ ] **Step 3: Implement**

`types.ts`: add `implementedMitigationCount: number;` to `ProjectSummary`.

`engine.ts`:
- `summarizeProject`: alongside `mitigationCount += threat.mitigations.length;` add `implementedMitigationCount += threat.mitigations.filter(isImplemented).length;` and return it.
- `projectReadiness`: `const treated = treatmentRequired.filter(({ threat }) => activeMitigations(threat).length > 0);`
- `generateReport`: replace the mitigations bullets with
  ```ts
  threat.mitigations.forEach((m) => {
    const owner = m.owner?.trim() ? ` · ${esc(m.owner.trim())}` : "";
    push(`- [${recordRef(p, m.id) ?? "—"}] ${esc(m.title)} — ${MITIGATION_STATUS_LABELS[m.status]}${owner}`);
  });
  ```
  and the open-risk line: `` `mitigations defined (${threat.mitigations.length}, ${threat.mitigations.filter(isImplemented).length} implemented)` `` when any exist.
- Imports: `activeMitigations, isImplemented, MITIGATION_STATUS_LABELS` from `./mitigations`. Note `mitigations.ts` imports `uid` from `./engine` — a runtime cycle. Break it: move `uid` into a tiny `src/lib/uid.ts` re-exported from `engine.ts` (`export { uid } from "./uid"`) and have `mitigations.ts` import from `./uid`. Do this in Task 1 if the cycle already bites there; otherwise here.

`reporting.ts`: `PriorityRiskRow` gains `implementedMitigationCount`; in the row push add `implementedMitigationCount: threat.mitigations.filter(isImplemented).length` and change `treatmentState` to use `activeMitigations(threat).length`; `highWithoutTreatment` → `activeMitigations(threat).length === 0`.

- [ ] **Step 4: Run tests** — the two files, then `npx tsc --noEmit`, `npm run test:run`.

- [ ] **Step 5: Commit** — `git commit -m "feat(tara): treat rejected mitigations as inactive and report implementation"`

---

### Task 3: Record ids in search, selection and AI evidence

**Files:**
- Modify: `src/lib/search.ts`, `src/lib/evidence.ts`, `src/lib/generation.ts`, `src/lib/store.tsx` (comments only), `src/components/builder/AssetEditor.tsx` (selection helpers), `src/components/overlay/GlobalSearch.tsx` (comment only if it mentions positional ids)
- Test: `src/lib/search.test.ts`, `src/lib/evidence.test.ts`, `src/lib/generation.test.ts` (new), `src/components/builder/AssetEditor.test.tsx`

**Interfaces:**
- Search mitigation hits: `id: mitigation.id`, `label: mitigation.title`, `ref: recordRef(project, mitigation.id)`.
- `AssetEditor.tsx`: `mitigationSelectionIndex` and `mitigationRemovalSelection` are deleted; `reconcileRecordSelection` checks `asset.threatScenarios.some((t) => t.mitigations.some((m) => m.id === selection.id))`; `removeMitigation(threatId, mitigationId)` filters by id and clears the selection when it named that id.
- Evidence: `createEvidenceEntityRef("mitigation", mitigationEvidenceEntity(m), m.title, m.id, threat.id)`; `linkedEntity`: with `ref.id` → find the record in the parent threat (or anywhere) and return `mitigationEvidenceEntity(m)`; without → legacy title match returning the title string.

- [ ] **Step 1: Write the failing tests**

`src/lib/search.test.ts` (append):

```ts
describe("mitigation hits use record ids", () => {
  it("names the mitigation by its own id and reference", () => {
    const mitigation = makeMitigation({ id: "mit-search", title: "Secure boot" });
    const threat = makeThreat({ id: "thr-search", mitigations: [mitigation] });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] }));
    const hit = collectSearchHits(project).find((h) => h.kind === "mitigation");
    expect(hit).toMatchObject({ id: "mit-search", label: "Secure boot", threatId: "thr-search", ref: "MT-001" });
  });
});
```

(Update the existing mitigation-hit test that expects `${threat.id}::mitigation-0` to expect the record id instead.)

`src/lib/evidence.test.ts` (append; look at the file's existing helpers for building an accepted record):

```ts
describe("mitigation evidence links", () => {
  it("stays accepted when only status or owner change, and reports edited when the title changes", () => {
    const mitigation = makeMitigation({ id: "mit-1", title: "Secure boot" });
    const threat = makeThreat({ id: "thr-1", mitigations: [mitigation] });
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const ref = createEvidenceEntityRef("mitigation", mitigationEvidenceEntity(mitigation), mitigation.title, mitigation.id, threat.id);
    const record = { ...projectWithAcceptedEvidence().record, linkedEntities: [ref] }; // reuse this file's existing builder
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
    mitigation.status = "implemented"; mitigation.owner = "H.";
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
    mitigation.title = "Secure boot with measured boot";
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });

  it("keeps resolving legacy refs without an id by title", () => {
    const threat = makeThreat({ id: "thr-1", mitigations: [makeMitigation({ title: "Secure boot" })] });
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const legacy = createEvidenceEntityRef("mitigation", "Secure boot", "Secure boot", undefined, "thr-1");
    const record = { ...projectWithAcceptedEvidence().record, linkedEntities: [legacy] };
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
    threat.mitigations = [];
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });
});
```

`src/lib/generation.test.ts` (new):

```ts
import { describe, expect, it } from "vitest";
import { applyGeneratedItems } from "./generation";
import { makeAsset, makeItem, makeMitigation, makeProject, makeThreat } from "./__fixtures__/project";

describe("applyGeneratedItems — mitigations", () => {
  it("inserts records, skips titles already present, and links evidence by id", () => {
    const threat = makeThreat({ id: "thr-1", mitigations: [makeMitigation({ title: "Secure boot" })] });
    const project = makeProject({ items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1", threatScenarios: [threat] })] })] });
    const result = applyGeneratedItems(project, "mitigations", ["secure boot", "Audit logging"], { projectId: project.id, itemId: "itm-1", assetId: "ast-1", threatId: "thr-1" });
    expect(result.count).toBe(1);
    expect(threat.mitigations.map((m) => m.title)).toEqual(["Secure boot", "Audit logging"]);
    expect(result.linkedEntities).toHaveLength(1);
    expect(result.linkedEntities[0]).toMatchObject({ kind: "mitigation", id: threat.mitigations[1].id, parentId: "thr-1", label: "Audit logging" });
  });
});
```

(Check `applyGeneratedItems`'s real signature and context type in `generation.ts` and adapt the call; if it mutates a clone rather than the input, read the result's project instead.)

`src/components/builder/AssetEditor.test.tsx`: replace the `mitigationSelectionIndex` / `mitigationRemovalSelection` describes with:

```tsx
describe("mitigation selection by record id", () => {
  it("reconciles a mitigation selection by id", () => {
    const asset: Asset = { id: "a", name: "A", description: "", securityProperties: [], damageScenarios: [],
      threatScenarios: [{ id: "thr-1", title: "T", description: "", stride: "tampering", attackPaths: [], mitigations: [makeMitigation({ id: "mit-1" })] }] };
    expect(reconcileRecordSelection(asset, { kind: "mitigation", id: "mit-1", threatId: "thr-1" })).toEqual({ kind: "mitigation", id: "mit-1", threatId: "thr-1" });
    expect(reconcileRecordSelection(asset, { kind: "mitigation", id: "mit-gone", threatId: "thr-1" })).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement**

`search.ts`: mitigation hits → `{ kind: "mitigation", id: mitigation.id, label: mitigation.title, ref: recordRef(project, mitigation.id), context, view: "tara", itemId, assetId, threatId }`; rewrite the comment (records have their own id now).

`evidence.ts` `linkedEntity`:
```ts
if (ref.kind === "mitigation") {
  const threat = findThreat(project, ref.parentId);
  if (ref.id) {
    const record = threat?.mitigations.find((m) => m.id === ref.id)
      ?? project.items.flatMap((i) => i.assets).flatMap((a) => a.threatScenarios).flatMap((t) => t.mitigations).find((m) => m.id === ref.id);
    return record ? mitigationEvidenceEntity(record) : undefined;
  }
  return threat?.mitigations.some((m) => m.title === ref.label) ? ref.label : undefined;
}
```

`generation.ts` mitigations branch: evidence refs become `createEvidenceEntityRef("mitigation", mitigationEvidenceEntity(m), m.title, m.id, target.id)`.

`AssetEditor.tsx`: delete `mitigationSelectionIndex` and `mitigationRemovalSelection` (and their doc comments); `reconcileRecordSelection`'s mitigation branch checks ids; row `id={recordDomId("mitigation", m.id)}`, `key={m.id}`, `isRecordSelected(assetRecordSelection, "mitigation", m.id)`; `removeMitigation(threatId, mitigationId)`: filter by id, then `if (assetRecordSelection?.kind === "mitigation" && assetRecordSelection.id === mitigationId) onSelectRecord?.(null)`. Update `store.tsx`'s `AssetRecordSelection` comments that describe positional mitigation ids (comments only).

- [ ] **Step 4: Run tests, typecheck, full suite. Commit** — `git commit -m "feat(tara): address mitigations by record id in search, selection and evidence"`

---

### Task 4: Editor rows and the mitigation modal

**Files:**
- Modify: `src/components/builder/AssetEditor.tsx`
- Modify: `src/styles/views.css` (`.mitigation-item` layout)
- Test: `src/components/builder/AssetEditor.test.tsx`

**Interfaces:**
- `buildMitigationRecord(initial: Mitigation | undefined, draft: { title: string; description: string; owner: string; attackPathIds: string[] }): Mitigation` — spreads `initial` first (status preserved), trims title, blanks → undefined for description/owner, empty list → undefined for attackPathIds.
- Row: `<RecordRef/>` · title · `Select` for status (`aria-label="Status of <title>"`, mutation label "Update mitigation status") · `TextInput` for owner (`aria-label="Owner of <title>"`, placeholder "Owner", label "Update mitigation owner") · edit pencil → `MitigationModal` · remove.
- `MitigationModal`: title (required), description, owner, "Addresses attack paths" checkbox list of the threat's paths (label `AP-ref · title`), Save via `buildMitigationRecord`.

- [ ] **Step 1: Write the failing tests**

```tsx
describe("buildMitigationRecord", () => {
  it("keeps status and id, trims the title and drops blanks", () => {
    const initial = makeMitigation({ id: "mit-1", title: "Old", status: "implemented", owner: "H." });
    const saved = buildMitigationRecord(initial, { title: "  New title ", description: "  ", owner: "", attackPathIds: [] });
    expect(saved).toEqual({ ...initial, title: "New title", description: undefined, owner: undefined, attackPathIds: undefined });
  });
  it("creates a proposed record with linked paths", () => {
    const saved = buildMitigationRecord(undefined, { title: "Firewall", description: "d", owner: "Team", attackPathIds: ["atk-1"] });
    expect(saved.id).toMatch(/^mit_/);
    expect(saved).toMatchObject({ title: "Firewall", description: "d", owner: "Team", status: "proposed", attackPathIds: ["atk-1"] });
  });
});

describe("mitigation rows", () => {
  it("renders the reference, status select and owner field for each mitigation", () => {
    const asset: Asset = { id: "ast-ref", name: "Gateway", description: "", securityProperties: [], damageScenarios: [],
      threatScenarios: [{ id: "thr-ref", title: "T", description: "", stride: "tampering", attackPaths: [],
        mitigations: [{ id: "mit-ref", title: "Secure boot", status: "planned", owner: "Platform" }] }] };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "mitigation", id: "mit-ref", threatId: "thr-ref" }} />);
    expect(html).toContain('<code class="record-ref">MT-001</code>');
    expect(html).toContain('aria-label="Status of Secure boot"');
    expect(html).toContain('aria-label="Owner of Secure boot"');
    expect(html).toContain('value="planned"');
  });
});
```

Extend the test file's `vi.mock` `current.recordRefs.byId` with `"mit-ref": "MT-001"` and `next.MT: 2`.

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement**

Add `buildMitigationRecord` beside the other builders; add `MitigationModal` modelled on `PathModal` (state reset in the `open` effect; checkbox list from the threat's `attackPaths` using `recordRef(app.current, path.id)`); in the threat card replace the `<li>` with a row containing `RecordRef`, title, `Select` (options from `MITIGATION_STATUSES` with `MITIGATION_STATUS_LABELS`), `TextInput` owner (writes through `mutate` on change), an `IconBtn` edit opening the modal with `{ threatId, mitigation }`, and the existing remove button. CSS: `.mitigation-item { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto auto auto; gap: var(--space-2); align-items: center; }` and `.mitigation-status { min-width: 130px; }`, `.mitigation-owner { max-width: 180px; }` (tokens only).

- [ ] **Step 4: Run tests, typecheck, style lint, full suite. Commit** — `git commit -m "feat(tara): edit mitigation status, owner and linked paths on the threat card"`

---

### Task 5: Controls view

**Files:**
- Create: `src/lib/controls-register.ts`, `src/lib/controls-register.test.ts`
- Create: `src/components/builder/ControlsRegister.tsx`, `src/components/builder/ControlsRegister.test.tsx`
- Modify: `src/components/builder/RiskRegister.tsx` (third mode), `src/styles/views.css`

**Interfaces:**
- `ControlsRow = { id, ref, title, status, owner, description, threatId, threatRef, threatTitle, assetName, itemName, risk: RiskValue | null, linkedPaths: number, target: SearchHit }`
- `buildControlsRegister(project, method): ControlsRow[]` ordered by status (workflow order), then risk desc (null last), then title.
- `filterControlsRegister(rows, query, status: MitigationStatus | "all")` — substring on title/owner/threatTitle/assetName/itemName/ref/threatRef plus reference-query matching.
- `controlsRegisterCsv(rows)` headers: `Ref, Mitigation, Status, Owner, Threat ref, Threat, Asset, Item, Threat risk, Linked attack paths, Description, Mitigation ID, Threat ID`.
- `ControlsRegister({ project, method, onOpen })` — summary counts per status, search, status select, table (status `Select` and owner `TextInput` editable via `app.mutateProject`), "Export visible CSV" through `saveTextFile`.

- [ ] **Step 1: Write the failing tests**

`src/lib/controls-register.test.ts`:

```ts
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
```

`src/components/builder/ControlsRegister.test.tsx`: static render with a mocked `useApp` (`{ mutateProject: () => {}, toast: () => {}, current: project }`) asserting the summary count "Proposed", a row containing `MT-001`, an `aria-label="Status of Firewall"` select and `aria-label="Owner of Firewall"` input.

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement**

`controls-register.ts` mirrors `risk-register.ts` (reuse its `cell` quoting by exporting a shared `csvCell` from risk-register.ts or duplicating the four-line function — prefer exporting). `ControlsRegister.tsx` mirrors `RiskRegister.tsx`'s toolbar/table/CSV export but uses `saveTextFile(filename, content, "csv", "CSV")`. Status/owner edits: `app.mutateProject((p) => { … find the mitigation by id … m.status = value }, "Update mitigation status")`. `RiskRegister.tsx`: add a third switch button "Controls" and `mode === "controls" ? <ControlsRegister … /> : …`; hide the risk CSV button in that mode. CSS: reuse `.register-*` classes; add `.controls-table td select, .controls-table td input { min-width: 120px; }`.

- [ ] **Step 4: Run tests, typecheck, style lint, full suite. Commit** — `git commit -m "feat(tara): add the Controls view to the risk register"`

---

### Task 6: Report Studio

**Files:**
- Modify: `src/components/ReportDocument.tsx`, `src/styles/report.css`
- Test: `src/components/ReportDocument.test.tsx`

**Interfaces:** threat line span reads `N attack paths · M mitigations · k implemented`; engineering edition adds `<ul className="report-mitigation-list">` under each threat's path table with `<li><code class="record-ref">MT-001</code> Title — Implemented · Owner</li>`.

- [ ] **Step 1: Failing test** — engineering render of a project with two mitigations (one implemented with owner) contains `2 mitigations · 1 implemented`, `MT-001`, `— Implemented · Platform`, and the executive render does not contain `report-mitigation-list`.
- [ ] **Step 2: Implement** with `MITIGATION_STATUS_LABELS`, `isImplemented`, `recordRef`; CSS `.report-mitigation-list { margin: 4px 0 10px 70px; padding-left: 14px; font-size: var(--text-print-xs-size); color: var(--report-table-body-ink); }`.
- [ ] **Step 3: Tests, typecheck, style lint, suite. Commit** — `git commit -m "feat(tara): print mitigation status and owner in Report Studio"`

---

### Task 7: Verification, browser check and documentation

- [ ] **Step 1:** `npx tsc --noEmit && npm run lint:styles && npm run test:run && npm run build`.
- [ ] **Step 2: Browser check** (vite dev server, Chrome): open the pre-existing browser project → mitigations show MT refs with status/owner controls (migration); change a status inline; open the modal, link a path, save; Risk register → Controls: counts, filter by status, search `mt-1`, edit owner inline, export CSV; ⌘F "secure" finds the mitigation with its chip; Reports engineering edition lists mitigations with status. Screenshots under `artifacts/structured-mitigations-2026-09-07/`.
- [ ] **Step 3: Docs** — artifacts README (with the two one-time effects: report fingerprints change; first baseline comparison shows mitigations changed), product-doc section "Structured mitigations delivered", README feature bullet.
- [ ] **Step 4: Commit** — `git commit -m "docs(tara): record structured mitigations delivery evidence"`
