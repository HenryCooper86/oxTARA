// oxTARA — human-readable record references (IT-001, AS-001, DS-001, TS-001, AP-001, MT-001).
//
// References live in `project.recordRefs`, a sibling map, not on the records (see the
// RecordRefState doc in types.ts for why). `withRecordRefs` is the only writer and is
// applied at the two existing choke points in store.tsx: the storage-boundary migration
// (`ensureProtectedProjectState`) and `updateProject`. Everything else only reads.
import type { Project, RecordRefPrefix } from "./types";

export const RECORD_REF_PREFIXES: readonly RecordRefPrefix[] = ["IT", "AS", "DS", "TS", "AP", "MT"];

export function formatRecordRef(prefix: RecordRefPrefix, n: number): string {
  return `${prefix}-${String(n).padStart(3, "0")}`;
}

function emptyCounters(): Record<RecordRefPrefix, number> {
  return { IT: 1, AS: 1, DS: 1, TS: 1, AP: 1, MT: 1 };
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
        for (const mitigation of threat.mitigations) yield [mitigation.id, "MT"];
      }
    }
  }
  for (const control of project.controls ?? []) yield [control.id, "MT"];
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
    // A stale entry that holds another prefix's reference (a wrong-prefix
    // collision, e.g. from a corrupted or hand-edited map) is reassigned
    // rather than trusted -- only a same-prefix match is left alone.
    if (byId[id]?.startsWith(prefix)) continue;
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
