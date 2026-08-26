import type { CanvasObjectRef, Project } from "./types";
import { pruneCanvasWorkspace, readCanvasWorkspace } from "./tara-canvas-workspace";

export type CanvasImpactCategory =
  | "architecture"
  | "assets"
  | "threats"
  | "attackPaths"
  | "treatment"
  | "evidence"
  | "savedViews"
  | "protectedHistory";

export type CanvasImpactConsequence =
  | "remove"
  | "unlink"
  | "prune-presentation"
  | "retain-unresolved"
  | "retain-protected";

export interface CanvasImpactItem {
  category: CanvasImpactCategory;
  ref: CanvasObjectRef | { kind: "savedView" | "baseline"; id: string };
  label: string;
  consequence: CanvasImpactConsequence;
  detail: string;
}

export interface CanvasRemovalImpact {
  roots: CanvasObjectRef[];
  items: CanvasImpactItem[];
}

const CATEGORY_ORDER: CanvasImpactCategory[] = [
  "architecture", "assets", "threats", "attackPaths", "treatment", "evidence", "savedViews", "protectedHistory",
];
const CONSEQUENCE_ORDER: CanvasImpactConsequence[] = [
  "remove", "unlink", "prune-presentation", "retain-unresolved", "retain-protected",
];

function refKey(ref: CanvasImpactItem["ref"]): string {
  return `${ref.kind}:${ref.id}`;
}

function sortedRoots(refs: CanvasObjectRef[]): CanvasObjectRef[] {
  const unique = new Map<string, CanvasObjectRef>();
  for (const ref of refs) unique.set(refKey(ref), { kind: ref.kind, id: ref.id });
  return [...unique.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

function architectureLabel(project: Project, ref: CanvasObjectRef): string {
  if (ref.kind === "architectureElement") {
    return project.architecture?.elements.find(({ id }) => id === ref.id)?.name ?? ref.id;
  }
  if (ref.kind === "dataFlow") return project.architecture?.flows.find(({ id }) => id === ref.id)?.name ?? ref.id;
  if (ref.kind === "trustBoundary") {
    return project.architecture?.boundaries?.find(({ id }) => id === ref.id)?.name ?? ref.id;
  }
  return ref.id;
}

function itemComparator(a: CanvasImpactItem, b: CanvasImpactItem): number {
  return CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
    || CONSEQUENCE_ORDER.indexOf(a.consequence) - CONSEQUENCE_ORDER.indexOf(b.consequence)
    || a.ref.kind.localeCompare(b.ref.kind)
    || a.ref.id.localeCompare(b.ref.id)
    || a.detail.localeCompare(b.detail);
}

function removedArchitectureRefs(project: Project, roots: CanvasObjectRef[]): CanvasObjectRef[] {
  const elementIds = new Set(roots.filter(({ kind }) => kind === "architectureElement").map(({ id }) => id));
  const explicitFlowIds = new Set(roots.filter(({ kind }) => kind === "dataFlow").map(({ id }) => id));
  const boundaryIds = new Set(roots.filter(({ kind }) => kind === "trustBoundary").map(({ id }) => id));
  const incidentFlows = (project.architecture?.flows ?? []).filter((flow) => (
    explicitFlowIds.has(flow.id) || elementIds.has(flow.sourceId) || elementIds.has(flow.targetId)
  ));
  return sortedRoots([
    ...(project.architecture?.elements ?? []).filter(({ id }) => elementIds.has(id)).map(({ id }) => ({ kind: "architectureElement" as const, id })),
    ...incidentFlows.map(({ id }) => ({ kind: "dataFlow" as const, id })),
    ...(project.architecture?.boundaries ?? []).filter(({ id }) => boundaryIds.has(id)).map(({ id }) => ({ kind: "trustBoundary" as const, id })),
  ]);
}

function baselineMatches(snapshot: Project, refs: CanvasObjectRef[]): CanvasObjectRef[] {
  return refs.filter((ref) => {
    if (ref.kind === "architectureElement") return snapshot.architecture?.elements.some(({ id }) => id === ref.id) ?? false;
    if (ref.kind === "dataFlow") return snapshot.architecture?.flows.some(({ id }) => id === ref.id) ?? false;
    if (ref.kind === "trustBoundary") return snapshot.architecture?.boundaries?.some(({ id }) => id === ref.id) ?? false;
    return false;
  });
}

export function removalImpact(project: Project, refs: CanvasObjectRef[]): CanvasRemovalImpact {
  const roots = sortedRoots(refs);
  const removedRefs = removedArchitectureRefs(project, roots);
  const removedElementIds = new Set(removedRefs.filter(({ kind }) => kind === "architectureElement").map(({ id }) => id));
  const removedFlowIds = new Set(removedRefs.filter(({ kind }) => kind === "dataFlow").map(({ id }) => id));
  const removedKeys = new Set(removedRefs.map(refKey));
  const items = new Map<string, CanvasImpactItem>();
  const add = (item: CanvasImpactItem) => {
    items.set(`${item.category}:${item.consequence}:${refKey(item.ref)}:${item.detail}`, item);
  };

  for (const ref of removedRefs) {
    add({ category: "architecture", ref, label: architectureLabel(project, ref), consequence: "remove", detail: `Remove ${refKey(ref)}.` });
  }

  for (const element of project.architecture?.elements ?? []) {
    if (!removedElementIds.has(element.id) || !element.assetId) continue;
    const asset = project.items.flatMap((item) => item.assets).find(({ id }) => id === element.assetId);
    if (asset) add({
      category: "assets",
      ref: { kind: "asset", id: asset.id },
      label: asset.name,
      consequence: "unlink",
      detail: `Remove architecture link from architectureElement:${element.id}.`,
    });
  }

  const removedBoundaryNames = new Set((project.architecture?.boundaries ?? [])
    .filter((boundary) => roots.some((ref) => ref.kind === "trustBoundary" && ref.id === boundary.id))
    .map(({ name }) => name));
  for (const element of project.architecture?.elements ?? []) {
    const memberships = element.boundaries.filter((name) => removedBoundaryNames.has(name));
    if (memberships.length > 0 && !removedElementIds.has(element.id)) add({
      category: "architecture",
      ref: { kind: "architectureElement", id: element.id },
      label: element.name,
      consequence: "unlink",
      detail: `Strip ${memberships.length} removed trust-boundary membership${memberships.length === 1 ? "" : "s"}.`,
    });
  }

  const affectedThreatIds = new Set<string>();
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const source = threat.architectureSource;
    if (!source) continue;
    const sourceKeys = [
      ...source.elementIds.filter((id) => removedElementIds.has(id)).map((id) => `architectureElement:${id}`),
      ...(source.flowId && removedFlowIds.has(source.flowId) ? [`dataFlow:${source.flowId}`] : []),
    ].sort();
    if (sourceKeys.length === 0) continue;
    affectedThreatIds.add(threat.id);
    add({
      category: "threats",
      ref: { kind: "threatScenario", id: threat.id },
      label: threat.title,
      consequence: "retain-unresolved",
      detail: `Retain architecture source referencing ${sourceKeys.join(", ")}.`,
    });
    for (const path of threat.attackPaths) {
      add({
        category: "attackPaths",
        ref: { kind: "attackPath", id: path.id },
        label: path.title,
        consequence: "retain-unresolved",
        detail: `Retain under threatScenario:${threat.id} with an unresolved architecture source.`,
      });
      if (path.treatment) add({
        category: "treatment",
        ref: { kind: "riskDecision", id: path.id },
        label: `${path.title} treatment`,
        consequence: "retain-unresolved",
        detail: `Retain treatment for attackPath:${path.id}.`,
      });
    }
  }

  const workspace = readCanvasWorkspace(project);
  for (const ref of removedRefs) {
    const key = refKey(ref);
    const locations: string[] = [];
    if (workspace.groups.some((group) => group.memberKeys.includes(key))) locations.push("group membership");
    if (workspace.lockedObjectKeys.includes(key)) locations.push("position lock");
    if (locations.length > 0) add({
      category: "savedViews",
      ref,
      label: architectureLabel(project, ref),
      consequence: "prune-presentation",
      detail: `Prune ${locations.sort().join(" and ")} for ${key}.`,
    });
  }
  for (const view of workspace.savedViews) {
    if (view.selected && removedKeys.has(refKey(view.selected))) add({
      category: "savedViews",
      ref: { kind: "savedView", id: view.id },
      label: view.name,
      consequence: "prune-presentation",
      detail: `Clear removed selection ${refKey(view.selected)}.`,
    });
  }

  for (const baseline of project.governance?.baselines ?? []) {
    const matchingRefs = baselineMatches(baseline.snapshot, removedRefs);
    if (matchingRefs.length > 0) add({
      category: "protectedHistory",
      ref: { kind: "baseline", id: baseline.id },
      label: baseline.name,
      consequence: "retain-protected",
      detail: `Retain sealed baseline containing ${matchingRefs.map(refKey).join(", ")}.`,
    });
  }

  for (const record of project.continuousAssurance?.testEvidence ?? []) {
    const linkedThreatIds = record.threatIds.filter((id) => affectedThreatIds.has(id)).sort();
    if (linkedThreatIds.length > 0) add({
      category: "evidence",
      ref: { kind: "testEvidence", id: record.id },
      label: record.title,
      consequence: "retain-protected",
      detail: `Retain sealed evidence linked to ${linkedThreatIds.map((id) => `threatScenario:${id}`).join(", ")}.`,
    });
  }

  for (const threatId of [...affectedThreatIds].sort()) {
    const protectedIds = [
      ...(project.continuousAssurance?.testEvidence ?? []).filter((record) => record.threatIds.includes(threatId)).map(({ id }) => `testEvidence:${id}`),
      ...(project.continuousAssurance?.changeImpacts ?? []).filter((record) => record.threatIds.includes(threatId)).map(({ id }) => `changeImpact:${id}`),
      ...(project.continuousAssurance?.knowledgeApplications ?? []).filter((record) => record.threatId === threatId).map(({ id }) => `knowledgeApplication:${id}`),
    ].sort();
    if (protectedIds.length > 0) add({
      category: "protectedHistory",
      ref: { kind: "threatScenario", id: threatId },
      label: threatId,
      consequence: "retain-protected",
      detail: `Retain protected continuous-assurance references ${protectedIds.join(", ")}.`,
    });
  }

  return { roots, items: [...items.values()].sort(itemComparator) };
}

export function impactKey(impact: CanvasRemovalImpact): string {
  const roots = sortedRoots(impact.roots);
  const items = [...impact.items].sort(itemComparator);
  return JSON.stringify({
    roots: roots.map(({ kind, id }) => [kind, id]),
    items: items.map((item) => [item.category, item.consequence, item.ref.kind, item.ref.id, item.detail]),
  });
}

export function applySafeRemoval(project: Project, refs: CanvasObjectRef[]): void {
  const elementIds = new Set(refs.filter((ref) => ref.kind === "architectureElement").map((ref) => ref.id));
  const flowIds = new Set(refs.filter((ref) => ref.kind === "dataFlow").map((ref) => ref.id));
  const boundaryIds = new Set(refs.filter((ref) => ref.kind === "trustBoundary").map((ref) => ref.id));
  const removedBoundaryNames = new Set(project.architecture?.boundaries?.filter((entry) => boundaryIds.has(entry.id)).map((entry) => entry.name) ?? []);
  const removedRefs = removedArchitectureRefs(project, sortedRoots(refs));
  if (project.architecture) {
    project.architecture.elements = project.architecture.elements.filter((entry) => !elementIds.has(entry.id));
    project.architecture.flows = project.architecture.flows.filter((entry) => !flowIds.has(entry.id) && !elementIds.has(entry.sourceId) && !elementIds.has(entry.targetId));
    project.architecture.boundaries = project.architecture.boundaries?.filter((entry) => !boundaryIds.has(entry.id));
    project.architecture.elements.forEach((entry) => {
      entry.boundaries = entry.boundaries.filter((name) => !removedBoundaryNames.has(name));
    });
  }
  pruneCanvasWorkspace(project, removedRefs);
}
