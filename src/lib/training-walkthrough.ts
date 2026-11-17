import type { Project } from "./types";
import type { SearchHit } from "./search";

export interface PracticeStep {
  title: string;
  instruction: string;
  action: string;
  view: "tara" | "reports";
  target: SearchHit | null;
}

export interface PracticeTargets { item: string | null; asset: string | null; damage: string | null; threat: string | null; path: string | null }

/** Keep last-known values across remounts, but still observe successful device reads. */
function practiceCache<T extends object>() {
  const entries = new Map<string, { value?: T; pending: boolean; readFailed: boolean }>();
  return {
    read(storageKey: string, fallback: () => T, valid: (value: unknown) => value is T): T {
      const previous = entries.get(storageKey);
      if (previous?.pending && previous.value) return { ...previous.value };
      let raw: string | null;
      try { raw = localStorage.getItem(storageKey); }
      catch {
        entries.set(storageKey, { ...previous, pending: false, readFailed: true });
        return previous?.value ? { ...previous.value } : fallback();
      }
      let parsed: unknown;
      try { parsed = JSON.parse(raw ?? "null"); } catch { parsed = null; }
      const value = valid(parsed) ? parsed : fallback();
      entries.set(storageKey, { value: { ...value }, pending: false, readFailed: false });
      return { ...value };
    },
    save(storageKey: string, value: T, retryOnly: boolean): boolean {
      const previous = entries.get(storageKey);
      // A cold failed read tells us nothing about the existing value. Mounting
      // must not overwrite it with a default, even if writes happen to work.
      if (retryOnly && previous?.readFailed && !previous.value) return false;
      const entry = { value: { ...value }, pending: true, readFailed: false };
      entries.set(storageKey, entry);
      try { localStorage.setItem(storageKey, JSON.stringify(value)); entry.pending = false; return true; }
      catch { return false; }
    },
    needsStorage(storageKey: string): boolean {
      const entry = entries.get(storageKey);
      return !!entry && (entry.pending || entry.readFailed);
    },
  };
}
const targetsCache = practiceCache<PracticeTargets>();
const progressCache = practiceCache<PracticeProgress>();

/** Bootstrap older examples conservatively; ambiguous or renamed records are unavailable. */
export function discoverPracticeTargets(project: Project): PracticeTargets {
  const unique = <T,>(records: T[], matches: (record: T) => boolean): T | undefined => {
    const found = records.filter(matches);
    return found.length === 1 ? found[0] : undefined;
  };
  const item = unique(project.items, i => i.name === "Gateway diagnostic boundary");
  const asset = unique(item?.assets ?? [], a => a.name === "Central gateway routing policy");
  const damage = unique(asset?.damageScenarios ?? [], d => d.title === "Unauthorized diagnostic command interrupts braking availability");
  const threat = unique(asset?.threatScenarios ?? [], t => t.title === "Gateway forwards unauthorized diagnostic traffic");
  const path = unique(threat?.attackPaths ?? [], p => p.title === "Compromised telematics unit forwards a diagnostic command");
  return { item: item?.id ?? null, asset: asset?.id ?? null, damage: damage?.id ?? null, threat: threat?.id ?? null, path: path?.id ?? null };
}

const targetsKey = (project: Project) => `${key(project.id, project.trainingExample?.version ?? 1)}:targets`;
export function readPracticeTargets(project: Project): PracticeTargets {
  return targetsCache.read(targetsKey(project), () => discoverPracticeTargets(project), (value): value is PracticeTargets => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    return ["item", "asset", "damage", "threat", "path"].every(k => record[k] === null || typeof record[k] === "string");
  });
}
export function savePracticeTargets(project: Project, targets: PracticeTargets, retryOnly = false): boolean {
  return targetsCache.save(targetsKey(project), targets, retryOnly);
}

/** Navigation only: stable IDs are validated within their original ancestry. */
export function trainingSteps(project: Project, targets = discoverPracticeTargets(project)): PracticeStep[] {
  const item = project.items.find(i => i.id === targets.item);
  const asset = item?.assets.find(a => a.id === targets.asset);
  const damage = asset?.damageScenarios.find(d => d.id === targets.damage);
  const threat = asset?.threatScenarios.find(t => t.id === targets.threat);
  const path = threat?.attackPaths.find(p => p.id === targets.path);
  const hit = (kind: SearchHit["kind"], id: string | undefined, label = ""): SearchHit | null => id ? {
    kind, id, label, context: item?.name ?? "", view: "tara", itemId: item?.id,
    ...(kind !== "item" ? { assetId: asset?.id } : {}),
    ...(kind === "attackPath" ? { threatId: threat?.id } : {}),
  } : null;
  const pathHit = hit("attackPath", path?.id, path?.title);
  return [
    { title: "Understand the boundary", instruction: "Read what the gateway does. Identify one interface inside the boundary and one assumption outside it.", action: "Open boundary", view: "tara", target: hit("item", item?.id, item?.name) },
    { title: "Find what needs protection", instruction: "Read the asset description and security properties. Explain why diagnostic routing needs protection.", action: "Open asset", view: "tara", target: hit("asset", asset?.id, asset?.name) },
    { title: "Connect the harm", instruction: "Read the damage scenario and impact rationale. Notice which ratings are teaching assumptions rather than measured evidence.", action: "Open damage scenario", view: "tara", target: hit("damage", damage?.id, damage?.title) },
    { title: "Follow the attack", instruction: "Trace the attack path to its linked damage. Read the feasibility rationale and identify what makes the attack possible.", action: "Open attack path", view: "tara", target: pathHit },
    { title: "Understand the decision", instruction: "Read the treatment decision and rationale. Recording a control or decision does not establish that the residual risk is accepted.", action: "Open treatment decision", view: "tara", target: pathHit ? { ...pathHit, intent: "treatment" } : null },
    { title: "Review the result", instruction: "Find the outstanding report checks, including the unrated safety event and reviewer assignment. Explain why this example is not ready for approval.", action: "Open report checks", view: "reports", target: null },
  ];
}

export interface PracticeProgress { step: number; paused: boolean }
const fresh = (): PracticeProgress => ({ step: 0, paused: false });
const key = (projectId: string, version: number) => `oxtara.practice.v1:${encodeURIComponent(projectId)}:${version}`;

export function hasUnsavedPractice(projectId: string, version: number): boolean {
  const storageKey = key(projectId, version);
  return progressCache.needsStorage(storageKey) || targetsCache.needsStorage(`${storageKey}:targets`);
}

export function readPracticeProgress(projectId: string, version: number): PracticeProgress {
  return progressCache.read(key(projectId, version), fresh, (value): value is PracticeProgress => {
    if (!value || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    return typeof record.step === "number" && Number.isInteger(record.step) && record.step >= 0 && record.step <= 6 && typeof record.paused === "boolean";
  });
}

export function savePracticeProgress(projectId: string, version: number, progress: PracticeProgress, retryOnly = false): boolean {
  return progressCache.save(key(projectId, version), progress, retryOnly);
}

export function advancePractice(progress: PracticeProgress): PracticeProgress {
  return { step: Math.min(progress.step + 1, 6), paused: false };
}
