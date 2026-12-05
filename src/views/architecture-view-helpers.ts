// Pure navigation, presentation, saved-view, shortcut, and request-dispatch helpers for Architecture view
import type {
  ArchitectureSelection,
  CanvasUiRequest,
} from "../components/architecture-canvas-helpers";
import { NODE_HEIGHT, NODE_WIDTH, positionsFor } from "../lib/canvas-geometry";
import { canvasFitBounds, clampScale, type Rect, type Viewport } from "../lib/canvas-viewport";
import type { OverlayLens, OverlayMode } from "../lib/canvas-overlays";
import { materializeRegions, MIN_BOUNDARY_SIZE, resolveRegions } from "../lib/canvas-boundaries";
import { uid } from "../lib/engine";
import type {
  ArchElement,
  Architecture as ArchitectureModel,
  CanvasLayerVisibility,
  CanvasObjectRef,
  CanvasPosition,
  CanvasSavedView,
  DataFlow,
  ElementKind,
  Project,
  StrideCat,
  TaraCanvasLens,
} from "../lib/types";
import {
  lockedSystemKeys,
  projectFlowThroughGroups,
  resolveCanvasGroups,
  type ProjectedGroupFlow,
  type ResolvedCanvasGroups,
} from "../lib/tara-canvas-groups";
import { sanitizeCanvasSavedViews, systemCanvasArchitecture } from "../lib/tara-canvas-workspace";
import type { CanvasCommandExecution, CanvasCommandSelection, SystemCanvasCommand } from "../lib/tara-canvas-commands";
import { canvasConnectionError } from "../lib/tara-canvas-route";
import type { CanvasNavigationHistory, CanvasPresentationState } from "../lib/tara-canvas-navigation";
import { frameCanvasRect, revealForCanvasHit, type CanvasSearchHit } from "../lib/tara-canvas-search";
import { isShortcutEditingTarget, type Platform } from "../lib/shortcuts";

export type ArchitectureMode = "design" | "analyze";

export type ArchitectureEditingState = {
  mode: "element" | "flow";
  initial?: ArchElement | DataFlow;
  position?: CanvasPosition;
};

export type ArchitecturePlacement = { name: string; kind: ElementKind };

export const STRIDE_OPTIONS: Array<{ value: "all" | StrideCat; label: string }> = [
  { value: "all", label: "All STRIDE" },
  { value: "spoofing", label: "Spoofing" },
  { value: "tampering", label: "Tampering" },
  { value: "repudiation", label: "Repudiation" },
  { value: "informationDisclosure", label: "Information disclosure" },
  { value: "denialOfService", label: "Denial of service" },
  { value: "elevationOfPrivilege", label: "Elevation of privilege" },
];

export function keyboardBoundaryResizeCommand(
  architecture: ArchitectureModel,
  boundaryId: string,
  axis: "width" | "height",
  delta: number,
): Extract<SystemCanvasCommand, { kind: "boundary.replace-all" }> | undefined {
  const boundaries = materializeRegions(
    resolveRegions(architecture.boundaries, architecture.elements, positionsFor(architecture), NODE_WIDTH, NODE_HEIGHT),
  );
  const target = boundaries.find((boundary) => boundary.id === boundaryId);
  if (!target || !Number.isFinite(delta)) return undefined;
  const value = Math.max(MIN_BOUNDARY_SIZE, Math.round(target[axis] + delta));
  if (value === target[axis]) return undefined;
  return {
    kind: "boundary.replace-all",
    boundaries: boundaries.map((boundary) => boundary.id === boundaryId
      ? { ...boundary, [axis]: value }
      : boundary),
  };
}

export function architectureSelectionCount(
  selection: ArchitectureSelection,
  multi: string[],
  exists: (selection: Exclude<ArchitectureSelection, null>) => boolean = () => true,
): number {
  const selected = new Set(
    multi
      .map((id) => ({ kind: "element" as const, id }))
      .filter(exists)
      .map(({ id }) => `element:${id}`),
  );
  if (selection && exists(selection)) selected.add(`${selection.kind}:${selection.id}`);
  return selected.size;
}

export function canvasValidationLabel(errorCount: number, warningCount: number): string {
  if (!errorCount && !warningCount) return "Model valid";
  const labels: string[] = [];
  if (errorCount) labels.push(`${errorCount} error${errorCount === 1 ? "" : "s"}`);
  if (warningCount) labels.push(`${warningCount} warning${warningCount === 1 ? "" : "s"}`);
  return labels.join(" · ");
}

export function retainCanvasFrameSize(
  current: { width: number; height: number },
  next: { width: number; height: number },
): { width: number; height: number } {
  return current.width === next.width && current.height === next.height ? current : next;
}

type CanvasSearchShortcutInput = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

export function canvasSearchShortcut(event: CanvasSearchShortcutInput, platform: Platform): boolean {
  const platformModifier = platform === "mac"
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
  return event.key.toLowerCase() === "f" && platformModifier && !event.altKey && !event.shiftKey;
}

interface CanvasSearchListenerTarget {
  addEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, listener: EventListener, options?: boolean | EventListenerOptions): void;
}

function canvasSearchTargetMatches(target: EventTarget | null, selector: string): boolean {
  if (!target || typeof target !== "object") return false;
  const closest = (target as { closest?: (selector: string) => unknown }).closest;
  return typeof closest === "function" && Boolean(closest.call(target, selector));
}

function canvasSearchTargetOwnsOverlay(target: EventTarget | null): boolean {
  return canvasSearchTargetMatches(target, '[role="dialog"]');
}

export function installCanvasSearchShortcutListener(
  target: CanvasSearchListenerTarget,
  ports: { platform: Platform; isBlocked: () => boolean; onOpen: () => void },
): () => void {
  const listener: EventListener = (rawEvent) => {
    const event = rawEvent as KeyboardEvent;
    if (!canvasSearchShortcut(event, ports.platform) || isShortcutEditingTarget(event.target)) return;
    if (ports.isBlocked() || canvasSearchTargetOwnsOverlay(event.target)) {
      event.stopImmediatePropagation();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    ports.onOpen();
  };
  target.addEventListener("keydown", listener, true);
  return () => target.removeEventListener("keydown", listener, true);
}

export interface CanvasPresentationCapture {
  lens: TaraCanvasLens;
  viewport: Viewport;
  layers: CanvasLayerVisibility;
  overlay: OverlayMode;
  overlayLens: OverlayLens;
  collapsedGroupIds: readonly string[];
  selection: CanvasCommandSelection;
}

export function captureCanvasPresentation(input: CanvasPresentationCapture): CanvasPresentationState {
  return {
    lens: input.lens,
    viewport: { ...input.viewport },
    layers: { ...input.layers },
    overlay: input.overlay,
    overlayLens: { ...input.overlayLens },
    collapsedGroupIds: [...new Set(input.collapsedGroupIds)],
    selection: structuredClone(input.selection),
  };
}

function savedViewRefsForSelection(selection: CanvasCommandSelection): CanvasObjectRef[] {
  if (!selection) return [];
  if (selection.kind === "elements") {
    return [...new Set(selection.ids)].map((id) => ({ kind: "architectureElement" as const, id }));
  }
  if (selection.kind === "element") return [{ kind: "architectureElement", id: selection.id }];
  if (selection.kind === "flow") return [{ kind: "dataFlow", id: selection.id }];
  if (selection.kind === "boundary") return [{ kind: "trustBoundary", id: selection.id }];
  return [];
}

function commandSelectionForSavedView(view: Pick<CanvasSavedView, "selected" | "selection">): CanvasCommandSelection {
  const refs = view.selection?.length ? view.selection : view.selected ? [view.selected] : [];
  if (refs.length > 1 && refs.every(({ kind }) => kind === "architectureElement")) {
    return { kind: "elements", ids: refs.map(({ id }) => id) };
  }
  const ref = refs[0];
  if (!ref) return null;
  if (ref.kind === "architectureElement") return { kind: "element", id: ref.id };
  if (ref.kind === "dataFlow") return { kind: "flow", id: ref.id };
  if (ref.kind === "trustBoundary") return { kind: "boundary", id: ref.id };
  return null;
}

export function captureCanvasSavedView(
  project: Project,
  id: string,
  name: string,
  presentation: CanvasPresentationState,
): CanvasSavedView | undefined {
  const selection = savedViewRefsForSelection(presentation.selection);
  const selected = selection[0];
  return sanitizeCanvasSavedViews(project, [{
    id,
    name: name.trim(),
    lens: presentation.lens,
    viewport: { ...presentation.viewport },
    layers: { ...presentation.layers },
    overlay: presentation.overlay,
    overlayLens: { ...presentation.overlayLens },
    collapsedGroupIds: [...presentation.collapsedGroupIds],
    ...(selected ? { selected } : {}),
    ...(selection.length > 1 ? { selection } : {}),
  }])[0];
}

function safeCanvasLayers(value: CanvasSavedView["layers"], fallback: CanvasLayerVisibility): CanvasLayerVisibility {
  const source = value as Partial<CanvasLayerVisibility> | undefined;
  return {
    elements: typeof source?.elements === "boolean" ? source.elements : fallback.elements,
    flows: typeof source?.flows === "boolean" ? source.flows : fallback.flows,
    trustBoundaries: typeof source?.trustBoundaries === "boolean" ? source.trustBoundaries : fallback.trustBoundaries,
    analystGroups: typeof source?.analystGroups === "boolean" ? source.analystGroups : fallback.analystGroups,
    labels: typeof source?.labels === "boolean" ? source.labels : fallback.labels,
    warnings: typeof source?.warnings === "boolean" ? source.warnings : fallback.warnings,
  };
}

export function presentationFromCanvasSavedView(
  view: CanvasSavedView,
  current: CanvasPresentationState,
): CanvasPresentationState {
  const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback;
  const overlay = view.overlay === "none" || view.overlay === "risk" || view.overlay === "coverage" ? view.overlay : current.overlay;
  const stride = view.overlayLens?.stride === "all" || STRIDE_OPTIONS.some(({ value }) => value === view.overlayLens?.stride)
    ? view.overlayLens.stride
    : current.overlayLens.stride;
  const focus = view.overlayLens?.focus === "all" || view.overlayLens?.focus === "unacceptable" || view.overlayLens?.focus === "unmitigated"
    ? view.overlayLens.focus
    : current.overlayLens.focus;
  return captureCanvasPresentation({
    lens: view.lens ?? current.lens,
    viewport: {
      x: finite(view.viewport?.x, current.viewport.x),
      y: finite(view.viewport?.y, current.viewport.y),
      k: clampScale(finite(view.viewport?.k, current.viewport.k)),
    },
    layers: safeCanvasLayers(view.layers, current.layers),
    overlay,
    overlayLens: { stride, focus },
    collapsedGroupIds: Array.isArray(view.collapsedGroupIds) ? view.collapsedGroupIds : current.collapsedGroupIds,
    selection: commandSelectionForSavedView(view),
  });
}

export function canvasSavedViewMatchesPresentation(
  project: Project,
  view: CanvasSavedView,
  presentation: CanvasPresentationState,
): boolean {
  const captured = captureCanvasSavedView(project, view.id, view.name, presentation);
  if (!captured) return false;
  const comparable = (candidate: CanvasSavedView) => ({
    ...candidate,
    id: "",
    name: "",
    collapsedGroupIds: [...candidate.collapsedGroupIds].sort(),
  });
  return JSON.stringify(comparable(captured)) === JSON.stringify(comparable(view));
}

function commandSelectionForSearchHit(hit: CanvasSearchHit): CanvasCommandSelection {
  if (hit.ref.kind === "architectureElement") return { kind: "element", id: hit.ref.id };
  if (hit.ref.kind === "dataFlow") return { kind: "flow", id: hit.ref.id };
  return { kind: "boundary", id: hit.ref.id };
}

export function canvasSearchNavigation(
  current: CanvasPresentationState,
  hit: CanvasSearchHit,
  resolvedGroups: ResolvedCanvasGroups | undefined,
  frame: { width: number; height: number },
  architecture: Pick<ArchitectureModel, "flows">,
): { mode: "design"; inspectorOpen: true; presentation: CanvasPresentationState } | undefined {
  if (!(Number.isFinite(frame.width) && Number.isFinite(frame.height) && frame.width > 0 && frame.height > 0)) return undefined;
  const flow = hit.kind === "dataFlow"
    ? architecture?.flows.find(({ id }) => id === hit.ref.id)
    : undefined;
  const sourceGroup = flow ? resolvedGroups?.groupByElementId.get(flow.sourceId) : undefined;
  const targetGroup = flow ? resolvedGroups?.groupByElementId.get(flow.targetId) : undefined;
  const containingFlowGroupId = hit.kind === "dataFlow" && resolvedGroups?.hiddenFlowIds.has(hit.ref.id)
    && sourceGroup !== undefined
    && targetGroup !== undefined
    && sourceGroup.id === targetGroup.id
    && sourceGroup.collapsed
    ? sourceGroup.id
    : undefined;
  const reveal = revealForCanvasHit(hit, {
    layers: current.layers,
    resolvedGroups,
    containingGroupId: containingFlowGroupId,
  });
  return {
    mode: "design",
    inspectorOpen: true,
    presentation: captureCanvasPresentation({
      ...current,
      lens: "system",
      viewport: frameCanvasRect(hit.rect, frame),
      layers: { ...current.layers, [reveal.layer]: true },
      collapsedGroupIds: current.collapsedGroupIds.filter((id) => !reveal.expandGroupIds.includes(id)),
      selection: commandSelectionForSearchHit(hit),
    }),
  };
}

export function canvasModelFitBounds(
  architecture: ArchitectureModel,
  resolvedGroups: ResolvedCanvasGroups | undefined,
  layers: CanvasLayerVisibility,
): Rect | null {
  const positions = positionsFor(architecture);
  const rectForEndpoint = (
    elementId: string,
    groupId: string | undefined,
    projectedPosition: CanvasPosition | undefined,
  ): Rect | undefined => {
    if (groupId) {
      const rect = resolvedGroups?.groupById.get(groupId)?.rect;
      if (rect) return { x: rect.x, y: rect.y, width: rect.width ?? NODE_WIDTH, height: rect.height ?? NODE_HEIGHT };
    }
    if (projectedPosition) return {
      x: projectedPosition.x - NODE_WIDTH / 2,
      y: projectedPosition.y - NODE_HEIGHT / 2,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
    const position = positions.get(elementId);
    return position ? { x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT } : undefined;
  };
  const visibleFlows = layers.flows
    ? architecture.flows.filter(({ id }) => !(resolvedGroups?.hiddenFlowIds.has(id) ?? false))
    : [];
  const flowEndpoints = visibleFlows.flatMap((flow) => {
    const projected: ProjectedGroupFlow = resolvedGroups ? projectFlowThroughGroups(flow, resolvedGroups) : flow;
    return [
      rectForEndpoint(flow.sourceId, projected.sourceGroupId, projected.sourcePosition),
      rectForEndpoint(flow.targetId, projected.targetGroupId, projected.targetPosition),
    ].filter((rect): rect is Rect => Boolean(rect));
  });
  return canvasFitBounds({
    nodes: layers.elements ? architecture.elements
      .filter(({ id }) => !(resolvedGroups?.hiddenElementIds.has(id) ?? false))
      .flatMap(({ id }) => {
        const position = positions.get(id);
        return position ? [{ x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT }] : [];
      }) : [],
    flowEndpoints,
    boundaries: layers.trustBoundaries
      ? resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT)
      : [],
    groups: layers.analystGroups ? (resolvedGroups?.groups ?? [])
      .filter(({ collapsed }) => collapsed)
      .map(({ rect }) => ({
        x: rect.x,
        y: rect.y,
        width: rect.width ?? NODE_WIDTH,
        height: rect.height ?? NODE_HEIGHT,
      })) : [],
  });
}

export interface CanvasNavigationProjectEpoch {
  projectId: string | null;
  epoch: number;
}

export function syncCanvasNavigationProject(
  history: Pick<CanvasNavigationHistory, "clear">,
  state: CanvasNavigationProjectEpoch,
  projectId: string | null,
): CanvasNavigationProjectEpoch {
  if (state.projectId === projectId) return state;
  history.clear();
  return { projectId, epoch: state.epoch + 1 };
}

export function newFlowDraft(sourceId: string, targetId: string): DataFlow {
  return {
    id: uid("flw"),
    name: "",
    sourceId,
    targetId,
    protocol: "CAN",
    crossesBoundary: false,
    authenticated: false,
    description: "",
  };
}

export function canvasConnectionCandidates(
  architecture: Pick<ArchitectureModel, "elements">,
  sourceId?: string,
): ArchElement[] {
  return architecture.elements.filter((element) => (
    element.kind !== "trustBoundary" && element.id !== sourceId
  ));
}

export interface ArchitectureCanvasRequestPorts {
  architecture: ArchitectureModel;
  placement: ArchitecturePlacement | null;
  addStencilAt: (name: string, kind: ElementKind, position: CanvasPosition) => CanvasCommandExecution;
  setPlacement: (placement: ArchitecturePlacement | null) => void;
  setEditing: (editing: ArchitectureEditingState | null) => void;
  editSelection: (selection: Exclude<ArchitectureSelection, null>) => void;
  setConnectDraft: (draft: { sourceId: string } | null) => void;
  setContextMenu: (request: Extract<CanvasUiRequest, { kind: "context" }> | null) => void;
  pasteCanvasObjects: (position: CanvasPosition) => void | Promise<void>;
  toast: (message: string, kind: "error") => void;
}

export function dispatchArchitectureCanvasRequest(
  request: CanvasUiRequest,
  ports: ArchitectureCanvasRequestPorts,
): void {
  switch (request.kind) {
    case "add-at":
      if (ports.placement) {
        const result = ports.addStencilAt(ports.placement.name, ports.placement.kind, request.position);
        if (result.status === "applied") ports.setPlacement(null);
      } else ports.setEditing({ mode: "element", position: request.position });
      return;
    case "edit":
      ports.editSelection(request.selection);
      return;
    case "connect-from": {
      const reason = canvasConnectionError(ports.architecture, request.sourceId);
      if (reason) ports.toast(reason, "error");
      else ports.setConnectDraft({ sourceId: request.sourceId });
      return;
    }
    case "connect-pair": {
      const reason = canvasConnectionError(ports.architecture, request.sourceId, request.targetId);
      if (reason) ports.toast(reason, "error");
      else ports.setEditing({ mode: "flow", initial: newFlowDraft(request.sourceId, request.targetId) });
      return;
    }
    case "context":
      ports.setContextMenu(request);
      return;
    case "paste-at":
      void ports.pasteCanvasObjects(request.position);
      return;
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

export function renameCommitValue(draft: string, canonical: string): string | undefined {
  const value = draft.trim();
  return value && value !== canonical ? value : undefined;
}

export function renameKeyEffect(key: string, isComposing: boolean): "commit" | "revert" | "none" {
  if (isComposing) return "none";
  if (key === "Enter") return "commit";
  if (key === "Escape") return "revert";
  return "none";
}

export function canvasDeferredModelRevision(project: Project | null): string {
  if (!project) return "no-project";
  const architecture = systemCanvasArchitecture(project);
  const positions = positionsFor(architecture);
  const groups = resolveCanvasGroups(project).groups.map((group) => ({
    id: group.id,
    lens: group.lens,
    name: group.name,
    memberKeys: group.memberKeys,
    memberIds: group.memberIds,
    collapsed: group.collapsed,
  }));
  return JSON.stringify({
    architecture: {
      elements: architecture.elements.map((element) => ({
        ...element,
        position: positions.get(element.id),
      })),
      flows: architecture.flows,
      boundaries: architecture.boundaries ?? [],
    },
    groups,
    lockedObjectKeys: [...lockedSystemKeys(project)],
  });
}

export function canSaveCanvasFlow(elements: ArchElement[], sourceId: string, targetId: string): boolean {
  return !canvasConnectionError({ elements }, sourceId, targetId);
}
