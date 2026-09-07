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
        // `Array.isArray` first, deliberately: `[].every(isRecord)` is true, so a threat
        // whose `mitigations` key is missing (or holds something that is not an array)
        // would otherwise be returned untouched and then make record-refs.ts's
        // `for (const mitigation of threat.mitigations)` throw -- an unopenable project
        // and a rejected import file. Falling through normalises it to [].
        if (Array.isArray(threat.mitigations) && threat.mitigations.every(isRecord)) return threat;
        assetChanged = true;
        const raw = (Array.isArray(threat.mitigations) ? threat.mitigations : []) as unknown[];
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
