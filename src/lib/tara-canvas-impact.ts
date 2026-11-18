import type { AiEvidenceRecord, CanvasObjectRef, Project, TestEvidenceRecord } from "./types";
import { currentControlIds } from "./controls";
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

function parentPath(ref: CanvasImpactItem["ref"]): string[] {
  return "parentIds" in ref ? ref.parentIds ?? [] : [];
}

function refIdentity(ref: CanvasImpactItem["ref"]): string {
  return JSON.stringify([ref.kind, ref.id, parentPath(ref)]);
}

function refKey(ref: CanvasImpactItem["ref"]): string {
  const parents = parentPath(ref);
  return `${ref.kind}:${parents.length > 0 ? `${parents.join("/")}/` : ""}${ref.id}`;
}

function refComparator(a: CanvasImpactItem["ref"], b: CanvasImpactItem["ref"]): number {
  return a.kind.localeCompare(b.kind)
    || a.id.localeCompare(b.id)
    || JSON.stringify(parentPath(a)).localeCompare(JSON.stringify(parentPath(b)));
}

function sortedRoots(refs: CanvasObjectRef[]): CanvasObjectRef[] {
  const unique = new Map<string, CanvasObjectRef>();
  for (const ref of refs) unique.set(refIdentity(ref), {
    kind: ref.kind,
    id: ref.id,
    ...(ref.parentIds && ref.parentIds.length > 0 ? { parentIds: [...ref.parentIds] } : {}),
  });
  return [...unique.values()].sort(refComparator);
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
    || refComparator(a.ref, b.ref)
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
    items.set(JSON.stringify([item.category, item.consequence, refIdentity(item.ref), item.detail]), item);
  };

  for (const ref of removedRefs) {
    add({ category: "architecture", ref, label: architectureLabel(project, ref), consequence: "remove", detail: `Remove ${refKey(ref)}.` });
  }

  for (const element of project.architecture?.elements ?? []) {
    if (!removedElementIds.has(element.id) || !element.assetId) continue;
    for (const item of project.items) {
      const asset = item.assets.find(({ id }) => id === element.assetId);
      if (asset) add({
        category: "assets",
        ref: { kind: "asset", id: asset.id, parentIds: [item.id] },
        label: asset.name,
        consequence: "unlink",
        detail: `Remove architecture link from architectureElement:${element.id}.`,
      });
    }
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

  const affectedThreatRefs: CanvasObjectRef[] = [];
  const affectedPathRefs: CanvasObjectRef[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const source = threat.architectureSource;
    if (!source) continue;
    const sourceKeys = [
      ...source.elementIds.filter((id) => removedElementIds.has(id)).map((id) => `architectureElement:${id}`),
      ...(source.flowId && removedFlowIds.has(source.flowId) ? [`dataFlow:${source.flowId}`] : []),
    ].sort();
    if (sourceKeys.length === 0) continue;
    const threatRef: CanvasObjectRef = {
      kind: "threatScenario",
      id: threat.id,
      parentIds: [item.id, asset.id],
    };
    affectedThreatRefs.push(threatRef);
    add({
      category: "threats",
      ref: threatRef,
      label: threat.title,
      consequence: "retain-unresolved",
      detail: `Retain architecture source referencing ${sourceKeys.join(", ")}.`,
    });
    for (const path of threat.attackPaths) {
      const pathRef: CanvasObjectRef = {
        kind: "attackPath",
        id: path.id,
        parentIds: [item.id, asset.id, threat.id],
      };
      affectedPathRefs.push(pathRef);
      add({
        category: "attackPaths",
        ref: pathRef,
        label: path.title,
        consequence: "retain-unresolved",
        detail: `Retain under ${refKey(threatRef)} with an unresolved architecture source.`,
      });
      if (path.treatment) add({
        category: "treatment",
        ref: {
          kind: "riskDecision",
          id: path.id,
          parentIds: [item.id, asset.id, threat.id, path.id],
        },
        label: `${path.title} treatment`,
        consequence: "retain-unresolved",
        detail: `Retain treatment for ${refKey(pathRef)}.`,
      });
    }
  }

  const workspace = readCanvasWorkspace(project);
  for (const ref of removedRefs) {
    const key = refKey(ref);
    const groups = workspace.groups.filter((group) => group.memberKeys.includes(key)).sort((a, b) => a.id.localeCompare(b.id));
    const emptiedGroupIds = groups
      .filter((group) => group.memberKeys.every((memberKey) => removedKeys.has(memberKey)))
      .map(({ id }) => id);
    const collapsedConsequences = emptiedGroupIds.flatMap((groupId) => {
      const locations = [
        ...(workspace.collapsedGroupIds.includes(groupId) ? ["workspace"] : []),
        ...workspace.savedViews.filter((view) => view.collapsedGroupIds.includes(groupId)).map((view) => `savedView:${view.id}`),
      ].sort();
      return locations.length > 0 ? [`group:${groupId} from ${locations.join(", ")}`] : [];
    });
    const detail = [
      ...(groups.length > 0 ? [`Prune group memberships ${groups.map(({ id }) => `group:${id}`).join(", ")}`] : []),
      ...(emptiedGroupIds.length > 0 ? [`remove ${emptiedGroupIds.map((id) => `emptied group:${id}`).join(", ")}`] : []),
      ...(collapsedConsequences.length > 0 ? [`prune collapsed ${collapsedConsequences.join(", ")}`] : []),
      ...(workspace.lockedObjectKeys.includes(key) ? [`prune position lock ${key}`] : []),
    ];
    if (detail.length > 0) add({
      category: "savedViews",
      ref,
      label: architectureLabel(project, ref),
      consequence: "prune-presentation",
      detail: `${detail.join("; ")}.`,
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

  const registryIds = currentControlIds(project);
  const controlIdsByThreat = new Map<string, Set<string>>();
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    controlIdsByThreat.set(threat.id, new Set((threat.controlLinks ?? []).map((link) => link.controlId)));
  }
  const evidenceCovers = (record: TestEvidenceRecord, threatId: string): boolean =>
    record.threatIds.includes(threatId) || (record.controlIds ?? []).some((id) => controlIdsByThreat.get(threatId)?.has(registryIds.get(id) ?? id));

  for (const record of project.continuousAssurance?.testEvidence ?? []) {
    const linkedThreatRefs = affectedThreatRefs.filter((ref) => evidenceCovers(record, ref.id)).sort(refComparator);
    if (linkedThreatRefs.length > 0) add({
      category: "evidence",
      ref: { kind: "testEvidence", id: record.id },
      label: record.title,
      consequence: "retain-protected",
      detail: `Retain sealed evidence linked to ${linkedThreatRefs.map(refKey).join(", ")}.`,
    });
  }

  for (const threatRef of affectedThreatRefs.sort(refComparator)) {
    const protectedIds = [
      ...(project.continuousAssurance?.testEvidence ?? []).filter((record) => evidenceCovers(record, threatRef.id)).map(({ id }) => `testEvidence:${id}`),
      ...(project.continuousAssurance?.changeImpacts ?? []).filter((record) => record.threatIds.includes(threatRef.id)).map(({ id }) => `changeImpact:${id}`),
      ...(project.continuousAssurance?.knowledgeApplications ?? []).filter((record) => record.threatId === threatRef.id).map(({ id }) => `knowledgeApplication:${id}`),
    ].sort();
    if (protectedIds.length > 0) add({
      category: "protectedHistory",
      ref: threatRef,
      label: threatRef.id,
      consequence: "retain-protected",
      detail: `Retain protected continuous-assurance references ${protectedIds.join(", ")}.`,
    });
  }

  const contextMatches = (ref: CanvasObjectRef, record: AiEvidenceRecord): boolean => {
    const parents = ref.parentIds ?? [];
    return (!record.context.itemId || parents[0] === record.context.itemId)
      && (!record.context.assetId || parents[1] === record.context.assetId)
      && (ref.kind !== "attackPath" || !record.context.threatId || parents[2] === record.context.threatId);
  };
  for (const record of project.aiEvidence ?? []) {
    for (const linked of record.linkedEntities) {
      const candidates = linked.kind === "threat"
        ? affectedThreatRefs.filter((ref) => ref.id === linked.id)
        : linked.kind === "attackPath"
          ? affectedPathRefs.filter((ref) => ref.id === linked.id
            && (!linked.parentId || ref.parentIds?.[2] === linked.parentId))
          : [];
      for (const ref of candidates.filter((candidate) => contextMatches(candidate, record)).sort(refComparator)) add({
        category: "evidence",
        ref,
        label: record.actionLabel,
        consequence: "retain-protected",
        detail: `Retain aiEvidence:${record.id} linked to ${refKey(ref)}.`,
      });
    }
  }

  return { roots, items: [...items.values()].sort(itemComparator) };
}

export function impactKey(impact: CanvasRemovalImpact): string {
  const roots = sortedRoots(impact.roots);
  const items = [...impact.items].sort(itemComparator);
  return JSON.stringify({
    roots: roots.map((ref) => [ref.kind, ref.id, parentPath(ref)]),
    items: items.map((item) => [item.category, item.consequence, item.ref.kind, item.ref.id, parentPath(item.ref), item.detail]),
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
