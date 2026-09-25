// oxTARA — the device-local control library: recurring controls saved from one analysis and
// re-usable in any other on this device. Creation convenience only, mirroring the feasibility
// method and default-risk-model precedents: it is NOT shared governance — it plays no role in
// readiness, baselines or the coverage matrix, and clearing it changes no analysis.
//
// Honesty rule: a control's status and owner are per-project, evidence-backed state, so the
// library captures TITLE and DESCRIPTION only. Adding from the library always creates a
// proposed control; the project earns its own status. Upserts and reuse key on the same
// normalized title the registry uses (`normalizeControlTitle`), so "Signed firmware updates"
// and "signed firmware updates" are one control.
import { normalizeControlTitle } from "./controls";
import type { Control } from "./types";

export const LS_CONTROL_LIBRARY = "tara-agent.control-library.v1";

export interface LibraryControl {
  title: string;
  description?: string;
  savedAt: string;
  savedFrom?: string;
}

/** Builds a library entry from a registry control — title and description only, by design. */
export function libraryControlFromControl(control: Pick<Control, "title" | "description">, savedFrom: string, savedAt = new Date().toISOString()): LibraryControl {
  return {
    title: control.title.trim(),
    description: control.description?.trim() || undefined,
    savedAt,
    savedFrom: savedFrom.trim() || undefined,
  };
}

/** Stored JSON is never spread: a blank title or foreign shape is dropped, not repaired. */
export function sanitizeLibraryControl(value: unknown): LibraryControl | null {
  if (typeof value !== "object" || value === null) return null;
  const rec = value as Record<string, unknown>;
  const title = typeof rec.title === "string" ? rec.title.trim() : "";
  if (!title) return null;
  const description = typeof rec.description === "string" && rec.description.trim() ? rec.description.trim() : undefined;
  const savedAt = typeof rec.savedAt === "string" && rec.savedAt ? rec.savedAt : new Date().toISOString();
  const savedFrom = typeof rec.savedFrom === "string" && rec.savedFrom.trim() ? rec.savedFrom.trim() : undefined;
  return { title, description, savedAt, savedFrom };
}

/** First-wins dedupe on normalized title, order preserved. */
export function dedupeLibraryControls(entries: readonly LibraryControl[]): LibraryControl[] {
  const seen = new Set<string>();
  const out: LibraryControl[] = [];
  for (const entry of entries) {
    const key = normalizeControlTitle(entry.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

/** Upserts by normalized title: a known title refreshes description and provenance (and is
 *  reported as `updated`); a new title is appended. */
export function upsertLibraryControl(
  list: readonly LibraryControl[],
  entry: LibraryControl,
): { list: LibraryControl[]; updated: boolean } {
  const key = normalizeControlTitle(entry.title);
  if (list.some((existing) => normalizeControlTitle(existing.title) === key)) {
    return {
      list: list.map((existing) => normalizeControlTitle(existing.title) === key ? entry : existing),
      updated: true,
    };
  }
  return { list: [...list, entry], updated: false };
}

export function removeLibraryControl(list: readonly LibraryControl[], title: string): LibraryControl[] {
  const key = normalizeControlTitle(title);
  return list.filter((existing) => normalizeControlTitle(existing.title) !== key);
}
