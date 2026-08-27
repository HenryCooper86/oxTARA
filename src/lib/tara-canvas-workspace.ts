import { clampScale } from "./canvas-viewport";
import { membershipFor } from "./canvas-boundaries";
import { defaultPosition, NODE_HEIGHT, NODE_WIDTH } from "./canvas-geometry";
import type {
  Architecture,
  CanvasLayerVisibility,
  CanvasLayoutRect,
  CanvasObjectKind,
  CanvasObjectRef,
  CanvasSavedView,
  CanvasVisualGroup,
  CanvasWorkspaceState,
  Project,
  StrideCat,
  TaraCanvasLens,
} from "./types";

const LENSES = new Set<TaraCanvasLens>(["system", "assetsHarm", "threats", "attackPaths", "riskTreatment"]);
const OBJECT_KINDS = new Set<CanvasObjectKind>([
  "architectureElement", "dataFlow", "trustBoundary", "item", "asset", "securityProperty", "damageScenario",
  "hazardousEvent", "safetyGoal", "threatScenario", "attackPath", "attackStep", "riskDecision", "treatmentControl", "testEvidence",
]);
const STRIDE_CATEGORIES = new Set<StrideCat>([
  "spoofing", "tampering", "repudiation", "informationDisclosure", "denialOfService", "elevationOfPrivilege",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isLens(value: unknown): value is TaraCanvasLens {
  return typeof value === "string" && LENSES.has(value as TaraCanvasLens);
}

function isObjectKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const separator = value.indexOf(":");
  return separator > 0 && separator < value.length - 1 && OBJECT_KINDS.has(value.slice(0, separator) as CanvasObjectKind);
}

function uniqueStrings(values: unknown, predicate: (value: unknown) => value is string = (value): value is string => typeof value === "string" && value.length > 0): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter(predicate))];
}

function sanitizeRect(value: unknown): CanvasLayoutRect | undefined {
  if (!isRecord(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return undefined;
  if ((value.width !== undefined && !isFiniteNumber(value.width)) || (value.height !== undefined && !isFiniteNumber(value.height))) return undefined;
  return {
    x: value.x,
    y: value.y,
    ...(value.width !== undefined ? { width: value.width } : {}),
    ...(value.height !== undefined ? { height: value.height } : {}),
  };
}

function sanitizeLayouts(value: unknown): CanvasWorkspaceState["layouts"] {
  if (!isRecord(value)) return {};
  const layouts: CanvasWorkspaceState["layouts"] = {};
  for (const [lens, entries] of Object.entries(value)) {
    if (!isLens(lens) || !isRecord(entries)) continue;
    const sanitized = Object.fromEntries(Object.entries(entries)
      .filter(([key]) => isObjectKey(key))
      .flatMap(([key, rect]) => {
        const sanitizedRect = sanitizeRect(rect);
        return sanitizedRect ? [[key, sanitizedRect]] : [];
      }));
    if (Object.keys(sanitized).length > 0) layouts[lens] = sanitized;
  }
  return layouts;
}

function sanitizeGroups(value: unknown): CanvasVisualGroup[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id || ids.has(entry.id)
      || !isLens(entry.lens) || typeof entry.name !== "string") return [];
    ids.add(entry.id);
    return [{
      id: entry.id,
      lens: entry.lens,
      name: entry.name,
      memberKeys: uniqueStrings(entry.memberKeys, (key): key is string => isObjectKey(key) && key.startsWith("architectureElement:")),
    }];
  });
}

function sanitizeLayers(value: unknown): CanvasLayerVisibility | undefined {
  if (!isRecord(value)) return undefined;
  const { elements, flows, trustBoundaries, analystGroups, labels, warnings } = value;
  if (typeof elements !== "boolean" || typeof flows !== "boolean" || typeof trustBoundaries !== "boolean"
    || typeof analystGroups !== "boolean" || typeof labels !== "boolean" || typeof warnings !== "boolean") return undefined;
  return { elements, flows, trustBoundaries, analystGroups, labels, warnings };
}

function sanitizeRef(value: unknown): CanvasObjectRef | undefined {
  const id = isRecord(value) ? nonBlankString(value.id) : undefined;
  if (!isRecord(value) || !OBJECT_KINDS.has(value.kind as CanvasObjectKind) || !id) return undefined;
  const parentIds = uniqueStrings(value.parentIds);
  return { kind: value.kind as CanvasObjectKind, id, ...(parentIds.length > 0 ? { parentIds } : {}) };
}

function nonBlankString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized || undefined;
}

function systemSavedViewRefExists(project: Project, ref: CanvasObjectRef): boolean {
  const architecture = project.architecture;
  if (!architecture) return false;
  if (ref.kind === "architectureElement") return architecture.elements.some(({ id }) => id === ref.id);
  if (ref.kind === "dataFlow") return architecture.flows.some(({ id }) => id === ref.id);
  if (ref.kind === "trustBoundary") return architecture.boundaries?.some(({ id }) => id === ref.id) ?? false;
  return false;
}

/**
 * Normalizes the presentation-only saved-view slice without rewriting the
 * workspace's analytical layout, grouping, collapse, or lock state.
 */
export function sanitizeCanvasSavedViews(project: Project, value: unknown): CanvasSavedView[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const groupIdsByLens = new Map<TaraCanvasLens, Set<string>>();
  for (const group of sanitizeGroups(project.canvasWorkspace?.groups)) {
    const groupIds = groupIdsByLens.get(group.lens) ?? new Set<string>();
    groupIds.add(group.id);
    groupIdsByLens.set(group.lens, groupIds);
  }
  return value.flatMap((entry) => {
    const id = isRecord(entry) ? nonBlankString(entry.id) : undefined;
    const name = isRecord(entry) ? nonBlankString(entry.name) : undefined;
    if (!isRecord(entry) || !id || ids.has(id) || !name || !isLens(entry.lens) || !isRecord(entry.viewport)
      || !isFiniteNumber(entry.viewport.x) || !isFiniteNumber(entry.viewport.y) || !isFiniteNumber(entry.viewport.k)
      || !["none", "risk", "coverage"].includes(entry.overlay as string) || !isRecord(entry.overlayLens)
      || !(entry.overlayLens.stride === "all" || STRIDE_CATEGORIES.has(entry.overlayLens.stride as StrideCat))
      || !["all", "unacceptable", "unmitigated"].includes(entry.overlayLens.focus as string)) return [];
    const layers = sanitizeLayers(entry.layers);
    if (!layers) return [];
    ids.add(id);
    const refExists = (ref: CanvasObjectRef) => entry.lens !== "system" || systemSavedViewRefExists(project, ref);
    const selected = entry.selected === undefined ? undefined : sanitizeRef(entry.selected);
    const rawSelection = Array.isArray(entry.selection) ? entry.selection.map(sanitizeRef) : [];
    const orderedSelection = [...new Map(rawSelection
      .filter((ref): ref is CanvasObjectRef => Boolean(ref && refExists(ref)))
      .map((ref) => [objectKey(ref), ref])).values()];
    const completeSystemMulti = entry.lens === "system"
      && rawSelection.length > 1
      && rawSelection.every((ref) => Boolean(
        ref && ref.kind === "architectureElement" && systemSavedViewRefExists(project, ref),
      ));
    const persistedSelection = entry.lens === "system"
      ? completeSystemMulti ? orderedSelection : []
      : orderedSelection;
    const persistedSelected = completeSystemMulti || entry.lens !== "system"
      ? persistedSelection[0] ?? (selected && refExists(selected) ? selected : undefined)
      : (selected && refExists(selected) ? selected : orderedSelection[0]);
    const validGroupIds = groupIdsByLens.get(entry.lens) ?? new Set<string>();
    return [{
      id,
      name,
      lens: entry.lens,
      viewport: { x: entry.viewport.x, y: entry.viewport.y, k: clampScale(entry.viewport.k) },
      layers,
      overlay: entry.overlay as CanvasSavedView["overlay"],
      overlayLens: {
        stride: entry.overlayLens.stride as CanvasSavedView["overlayLens"]["stride"],
        focus: entry.overlayLens.focus as CanvasSavedView["overlayLens"]["focus"],
      },
      collapsedGroupIds: uniqueStrings(entry.collapsedGroupIds).filter((groupId) => validGroupIds.has(groupId)),
      ...(persistedSelected ? { selected: persistedSelected } : {}),
      ...(persistedSelection.length > 1 ? { selection: persistedSelection } : {}),
    }];
  });
}

export function emptyCanvasWorkspace(): CanvasWorkspaceState {
  return { schemaVersion: 1, layouts: {}, groups: [], collapsedGroupIds: [], lockedObjectKeys: [], savedViews: [] };
}

export function readCanvasWorkspace(project: Project): CanvasWorkspaceState {
  const value: unknown = project.canvasWorkspace;
  if (!isRecord(value) || value.schemaVersion !== 1) return emptyCanvasWorkspace();
  return {
    schemaVersion: 1,
    layouts: sanitizeLayouts(value.layouts),
    groups: sanitizeGroups(value.groups),
    collapsedGroupIds: uniqueStrings(value.collapsedGroupIds),
    lockedObjectKeys: uniqueStrings(value.lockedObjectKeys, isObjectKey),
    savedViews: sanitizeCanvasSavedViews(project, value.savedViews),
  };
}

export function ensureCanvasWorkspace(project: Project): CanvasWorkspaceState {
  const workspace = readCanvasWorkspace(project);
  project.canvasWorkspace = workspace;
  return workspace;
}

function objectKey(ref: CanvasObjectRef): string {
  return `${ref.kind}:${ref.id}`;
}

/** Remove presentation-only references to domain objects removed by one command. */
export function pruneCanvasWorkspace(project: Project, removedRefs: CanvasObjectRef[]): void {
  if (!project.canvasWorkspace) return;
  const workspace = ensureCanvasWorkspace(project);
  const removedKeys = new Set(removedRefs.map(objectKey));

  for (const layout of Object.values(workspace.layouts)) {
    if (!layout) continue;
    for (const key of removedKeys) delete layout[key];
  }

  const removedGroupIds = new Set<string>();
  workspace.groups = workspace.groups.flatMap((group) => {
    const memberKeys = group.memberKeys.filter((key) => !removedKeys.has(key));
    if (memberKeys.length === 0 && memberKeys.length !== group.memberKeys.length) {
      removedGroupIds.add(group.id);
      return [];
    }
    return [{ ...group, memberKeys }];
  });
  workspace.lockedObjectKeys = workspace.lockedObjectKeys.filter((key) => !removedKeys.has(key));
  workspace.collapsedGroupIds = workspace.collapsedGroupIds.filter((id) => !removedGroupIds.has(id));
  workspace.savedViews = workspace.savedViews.map((view) => {
    const remainingSelection = (view.selection ?? [])
      .filter((ref) => !removedKeys.has(objectKey(ref)));
    const persistedSelected = remainingSelection[0]
      ?? (view.selected && !removedKeys.has(objectKey(view.selected)) ? view.selected : undefined);
    const { selected: _selected, selection: _selection, ...withoutSelection } = view;
    return {
      ...withoutSelection,
      collapsedGroupIds: view.collapsedGroupIds.filter((id) => !removedGroupIds.has(id)),
      ...(persistedSelected ? { selected: persistedSelected } : {}),
      ...(remainingSelection.length > 1 ? { selection: remainingSelection } : {}),
    };
  });
}

export function systemCanvasArchitecture(project: Project): Architecture {
  const architecture = structuredClone(project.architecture ?? { elements: [], flows: [] });
  const entries = readCanvasWorkspace(project).layouts.system ?? {};
  for (const [key, rect] of Object.entries(entries)) {
    if (key.startsWith("architectureElement:")) {
      const element = architecture.elements.find((entry) => entry.id === key.slice("architectureElement:".length));
      if (element) element.position = { x: rect.x, y: rect.y };
    }
    if (key.startsWith("trustBoundary:") && rect.width !== undefined && rect.height !== undefined) {
      const boundary = architecture.boundaries?.find((entry) => entry.id === key.slice("trustBoundary:".length));
      if (boundary) Object.assign(boundary, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    }
  }
  return architecture;
}

/** Object keys whose geometry can be positioned or locked on the System canvas. */
export function systemGeometryKeys(project: Project): Set<string> {
  return new Set([
    ...(project.architecture?.elements ?? []).map(({ id }) => `architectureElement:${id}`),
    ...(project.architecture?.boundaries ?? []).map(({ id }) => `trustBoundary:${id}`),
  ]);
}

function legacySystemLayout(project: Project): Record<string, CanvasLayoutRect> {
  const layout: Record<string, CanvasLayoutRect> = {};
  for (const element of project.architecture?.elements ?? []) {
    const rect = sanitizeRect(element.position);
    if (rect) layout[`architectureElement:${element.id}`] = rect;
  }
  for (const boundary of project.architecture?.boundaries ?? []) {
    const rect = sanitizeRect(boundary);
    if (rect && rect.width !== undefined && rect.height !== undefined) {
      layout[`trustBoundary:${boundary.id}`] = rect;
    }
  }
  return layout;
}

export function writeSystemLayout(project: Project, entries: Record<string, CanvasLayoutRect>): void {
  const workspace = ensureCanvasWorkspace(project);
  workspace.layouts.system ??= legacySystemLayout(project);
  for (const [key, value] of Object.entries(entries)) {
    if (!isObjectKey(key)) continue;
    const rect = sanitizeRect(value);
    if (!rect) continue;
    workspace.layouts.system[key] = { ...rect };
    if (key.startsWith("architectureElement:")) {
      const id = key.slice("architectureElement:".length);
      const element = project.architecture?.elements.find((entry) => entry.id === id);
      if (element) element.position = { x: rect.x, y: rect.y };
    }
    if (key.startsWith("trustBoundary:")) {
      const id = key.slice("trustBoundary:".length);
      const boundary = project.architecture?.boundaries?.find((entry) => entry.id === id);
      if (boundary && rect.width !== undefined && rect.height !== undefined) {
        Object.assign(boundary, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      }
    }
  }
}

/** Keep the canonical boundary-name tags aligned with preferred System geometry. */
export function synchronizeSystemTrustMembership(project: Project): void {
  const architecture = project.architecture;
  if (!architecture || architecture.boundaries === undefined) return;
  if (architecture.boundaries.length === 0) {
    architecture.elements.forEach((element) => { element.boundaries = []; });
    return;
  }

  const layout = readCanvasWorkspace(project).layouts.system ?? {};
  const regions = architecture.boundaries.map((boundary) => {
    const rect = layout[`trustBoundary:${boundary.id}`];
    return rect?.width !== undefined && rect.height !== undefined
      ? { ...boundary, x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      : boundary;
  });

  architecture.elements.forEach((element, index) => {
    if (element.kind === "trustBoundary") return;
    const rect = layout[`architectureElement:${element.id}`];
    const position = rect ?? element.position ?? defaultPosition(index, architecture.elements.length);
    element.boundaries = membershipFor(regions, {
      x: position.x,
      y: position.y,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    });
  });
}
