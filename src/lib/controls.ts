// oxTARA — the controls registry.
//
// A control is a project-wide record (`project.controls`); a threat only links to it
// (`threat.controlLinks`) and says which of its attack paths the control addresses. This
// module owns the factory, the resolver every consumer reads through, the title-based
// helper every producer writes through, and the storage-boundary migration that folds the
// former per-threat mitigation records into the registry.
import { sha256 } from "./governance";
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

/** Resolve a control id recorded on sealed evidence to the current registry entry. */
export function currentControlIds(project: Pick<Project, "controls">): Map<string, string> {
  const ids = new Map<string, string>();
  for (const control of project.controls ?? []) {
    ids.set(control.id, control.id);
    for (const previous of control.mergedIds ?? []) if (!ids.has(previous)) ids.set(previous, control.id);
  }
  return ids;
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
export function linkedAttackPathIds(threat: Pick<ThreatScenario, "attackPaths">, link: ControlLink): string[] {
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

/** If the last explicitly selected path disappears, the link ends with it.
 * An absent/empty scope is reserved for a recorded threat-level link. */
function pruneControlLink(threat: Pick<ThreatScenario, "attackPaths">, link: ControlLink): ControlLink | null {
  if (!link.attackPathIds?.length) return link;
  const ids = linkedAttackPathIds(threat, link);
  if (ids.length === link.attackPathIds.length) return link;
  return ids.length ? { ...link, attackPathIds: ids } : null;
}

export function pruneControlLinks(threat: Pick<ThreatScenario, "attackPaths" | "controlLinks">): ControlLink[] {
  return (threat.controlLinks ?? []).flatMap(link => pruneControlLink(threat, link) ?? []);
}

function combinedLink(target: ControlLink, source: ControlLink): ControlLink {
  if (!target.attackPathIds?.length || !source.attackPathIds?.length) return { controlId: target.controlId };
  return { controlId: target.controlId, attackPathIds: [...new Set([...target.attackPathIds, ...source.attackPathIds])] };
}

/** Combine scopes when records are consolidated. An equivalent retired path can be mapped to its survivor. */
export function mergeControlLinks(lists: readonly (readonly ControlLink[])[], attackPaths: ThreatScenario["attackPaths"],
  replacements?: ReadonlyMap<string, string>): ControlLink[] {
  const links = new Map<string, ControlLink>();
  for (const list of lists) for (const original of list) {
    const link = replacements?.size && original.attackPathIds?.length
      ? { ...original, attackPathIds: [...new Set(original.attackPathIds.map(id => replacements.get(id) ?? id))] }
      : original;
    const valid = pruneControlLink({ attackPaths }, link);
    if (!valid) continue;
    const previous = links.get(valid.controlId);
    links.set(valid.controlId, previous ? combinedLink(previous, valid) : valid);
  }
  return [...links.values()];
}

// ------------------------------------------------------------------ registry actions

/** Creates and registers a control for a typed title: `null` for a blank title or one that
 *  already matches a registry control by normalised title (`findControlByTitle`) -- a caller
 *  that treats `null` as "nothing to add" gets create-or-reuse-by-title for free. Otherwise
 *  mutates `project.controls` in place (initialising it if absent) and returns the new control. */
export function createControlByTitle(project: Project, title: string): Control | null {
  const trimmed = title.trim();
  if (!trimmed) return null;
  if (findControlByTitle(project, trimmed)) return null;
  project.controls ??= [];
  const control = newControl({ title: trimmed });
  project.controls.push(control);
  return control;
}

/** Add a new link without replacing an existing scope or broadening a stale path selection. */
export function linkControlToThreat(threat: ThreatScenario, controlId: string, pathIds: string[] = []): boolean {
  if (threat.controlLinks?.some(link => link.controlId === controlId)) return false;
  const link: ControlLink = { controlId };
  if (pathIds.length) {
    const live = new Set(threat.attackPaths.map(path => path.id));
    if (!pathIds.every(id => live.has(id))) return false;
    link.attackPathIds = [...new Set(pathIds)];
  }
  (threat.controlLinks ??= []).push(link);
  return true;
}

export function unlinkControl(threat: ThreatScenario, controlId: string): void {
  threat.controlLinks = (threat.controlLinks ?? []).filter((link) => link.controlId !== controlId);
}

function remapEvidence(project: Project, from: string, to: string): void {
  for (const record of project.aiEvidence ?? []) {
    for (const ref of record.linkedEntities) if (ref.kind === "mitigation" && ref.id === from) ref.id = to;
  }
}

/** Folds `sourceId` into `targetId`: links move with their combined path scope, status follows the merge rule, empty fields fill in, the source is removed. */
export function mergeControls(project: Project, sourceId: string, targetId: string): boolean {
  if (sourceId === targetId) return false;
  const source = findControl(project, sourceId);
  const target = findControl(project, targetId);
  if (!source || !target) return false;
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const links = threat.controlLinks ?? [];
    const sourceLink = links.find(link => link.controlId === sourceId);
    if (!sourceLink) continue;
    const targetLink = links.find(link => link.controlId === targetId);
    if (!targetLink) {
      threat.controlLinks = links.map(link => link === sourceLink ? { ...link, controlId: targetId } : link);
      continue;
    }
    const combined = combinedLink(targetLink, sourceLink);
    threat.controlLinks = links.filter(link => link !== sourceLink).map(link => link === targetLink ? combined : link);
  }
  target.status = mergedStatus([target.status, source.status]);
  if (!target.description?.trim()) target.description = source.description;
  if (!target.owner?.trim()) target.owner = source.owner;
  target.mergedIds = [...new Set([...(target.mergedIds ?? []), sourceId, ...(source.mergedIds ?? [])])];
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

interface LegacyRecord { id: string; title: string; status: ControlStatus; owner?: string; description?: string; attackPathIds?: string[]; mergedIds?: string[] }

/** A bare string's id, deterministic in `threatId` and the title: two independent
 *  migrations of the same on-disk project (one to seal a baseline, one for the live
 *  project it is compared against) must mint the SAME id for the same string, or the
 *  comparison reads as that control being removed on one side and added on the other
 *  even though nothing was ever edited. `uid("ctl")` (random, per-call) cannot do that. */
function legacyStringId(threatId: string, title: string): string {
  return `ctl_${sha256(`${threatId}|${normalizeControlTitle(title)}`).slice(0, 16)}`;
}

/** Builds field by field — the input is stored JSON, never spread. Blank titles are dropped.
 *  A bare string (the pre-structured-mitigations shape) becomes a fresh proposed record,
 *  with a deterministic id when `threatId` is known (every per-threat mitigation) and a
 *  fresh random one otherwise (a bare string found directly in `project.controls`, which
 *  has no threat to scope it to and is not a shape any producer writes). */
function legacyRecord(entry: unknown, threatId?: string): LegacyRecord | null {
  if (typeof entry === "string") {
    const title = entry.trim();
    if (!title) return null;
    return { id: threatId !== undefined ? legacyStringId(threatId, title) : uid("ctl"), title, status: "proposed" };
  }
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
    mergedIds: optionalIdList(rec.mergedIds),
  };
}

/** The raw id of a dropped (e.g. blank-title) legacy entry, so its reference can still be retired. */
function rawLegacyId(entry: unknown): string | undefined {
  if (typeof entry !== "object" || entry === null) return undefined;
  const id = (entry as Record<string, unknown>).id;
  return typeof id === "string" && id ? id : undefined;
}

function repairControl(entry: unknown): Control | null {
  const rec = legacyRecord(entry);
  return rec ? { id: rec.id, title: rec.title, description: rec.description, status: rec.status, owner: rec.owner, mergedIds: rec.mergedIds } : null;
}

function legacyMitigations(threat: ThreatScenario): unknown[] {
  const raw = (threat as { mitigations?: unknown }).mitigations;
  return Array.isArray(raw) ? raw : [];
}

function cleanLink(threat: ThreatScenario, link: ControlLink, byId: Map<string, Control>, seen: Set<string>): ControlLink | null {
  if (!byId.has(link.controlId) || seen.has(link.controlId)) return null;
  const valid = pruneControlLink(threat, link);
  if (!valid) return null;
  seen.add(link.controlId);
  return valid.attackPathIds?.length ? valid : { controlId: link.controlId };
}

function sameLinks(a: readonly ControlLink[] | undefined, b: readonly ControlLink[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((link, i) => link.controlId === b[i].controlId && JSON.stringify(link.attackPathIds ?? null) === JSON.stringify(b[i].attackPathIds ?? null));
}

/**
 * Storage-boundary migration and repair. Folds every per-threat mitigation record into the
 * registry (first record per normalised title becomes the control and keeps its id; later
 * ones merge into it, unioning their linked attack paths, and their ids are retired), gives
 * every threat its links, remaps AI-evidence references to retired ids, deletes their
 * reference-map entries, drops links to missing controls and duplicate links, prunes linked
 * attack-path ids, and defaults the registry to []. A legacy record whose own id collides
 * with an unrelated existing control's id gets a freshly minted id instead of overwriting
 * it (evidence remapped, but that other control's reference is left alone — it still
 * exists). A blank-title record is dropped and its reference retired too. A legacy record
 * may also be a bare string (the pre-structured-mitigations shape): `legacyRecord` wraps it
 * into a fresh proposed control with no owner/description/attackPathIds. Every migrated
 * threat comes back with its legacy `mitigations` key stripped entirely — a threat is
 * unclean whenever it still carries that key, even an empty one. Returns the SAME object
 * when nothing needed to change.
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
  // First-wins, matching `findControlByTitle`: a corrupted registry with two controls
  // sharing a normalised title must merge a legacy record into the same one `findControlByTitle` would.
  const byTitle = new Map<string, Control>();
  for (const control of controls) {
    const key = normalizeControlTitle(control.title);
    if (!byTitle.has(key)) byTitle.set(key, control);
  }
  // Ids that no longer exist anywhere: evidence pointing at them is remapped AND their
  // reference-map entry is deleted (a merged-away legacy record, or a dropped blank-title one).
  const retired = new Map<string, string>();
  const dropped = new Set<string>();
  // Ids that still belong to a DIFFERENT, still-existing control (a legacy record's own id
  // collided with it): evidence is remapped, but the id keeps its reference-map entry.
  const collisionRemap = new Map<string, string>();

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
        // Same-title legacy records within this one threat resolve to the same control but
        // must not each open their own link — their attack-path ids are unioned first and a
        // single link is emitted per control, in first-appearance order.
        const legacyLinks = new Map<string, ControlLink>();
        for (const entry of legacy) {
          const rec = legacyRecord(entry, threat.id);
          if (!rec) {
            const id = rawLegacyId(entry);
            if (id) dropped.add(id);
            continue;
          }
          const key = normalizeControlTitle(rec.title);
          let control = byTitle.get(key);
          if (!control) {
            const id = byId.has(rec.id) ? uid("ctl") : rec.id;
            if (id !== rec.id) collisionRemap.set(rec.id, id);
            control = { id, title: rec.title, description: rec.description, status: rec.status, owner: rec.owner };
            controls.push(control); byId.set(control.id, control); byTitle.set(key, control);
          } else {
            if (control.id !== rec.id) retired.set(rec.id, control.id);
            control.status = mergedStatus([control.status, rec.status]);
            control.description ??= rec.description;
            control.owner ??= rec.owner;
          }
          const next = { controlId: control.id, attackPathIds: rec.attackPathIds };
          const previous = legacyLinks.get(control.id);
          legacyLinks.set(control.id, previous ? combinedLink(previous, next) : next);
        }
        for (const link of legacyLinks.values()) {
          const clean = cleanLink(threat, link, byId, seen);
          if (clean) links.push(clean);
        }
        if (!("mitigations" in threat) && sameLinks(threat.controlLinks, links)) return threat;
        changed = true;
        const { mitigations: _legacy, ...rest } = threat as ThreatScenario & { mitigations?: unknown };
        return { ...rest, controlLinks: links };
      }),
    })),
  }));
  if (!changed) return project;

  const remapEvidenceId = (id: string): string | undefined => retired.get(id) ?? collisionRemap.get(id);
  const aiEvidence = project.aiEvidence?.map((record): AiEvidenceRecord => ({
    ...record,
    linkedEntities: record.linkedEntities.map((ref) => {
      const newId = ref.kind === "mitigation" && ref.id ? remapEvidenceId(ref.id) : undefined;
      return newId ? { ...ref, id: newId } : ref;
    }),
  }));
  const recordRefs = project.recordRefs
    ? { ...project.recordRefs, byId: Object.fromEntries(Object.entries(project.recordRefs.byId).filter(([id]) => !retired.has(id) && !dropped.has(id))) }
    : undefined;
  return {
    ...project,
    items,
    controls,
    ...(aiEvidence ? { aiEvidence } : {}),
    ...(recordRefs ? { recordRefs } : {}),
  };
}
