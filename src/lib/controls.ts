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
