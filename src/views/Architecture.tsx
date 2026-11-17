import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { tabButtonId, useTabNavigation } from "../lib/tab-navigation";
import {
  ArchitectureCanvas,
  visibleSelectableRefs,
  type ArchitectureObjectRef,
  type ArchitectureSelection,
  type CanvasShortcutAction,
  type CanvasUiRequest,
} from "../components/ArchitectureCanvas";
import {
  CanvasCommandBar,
  CanvasContextMenu,
  CanvasImpactPreview,
  CanvasObjectPicker,
  CanvasPastePreview,
  CanvasRail,
  CanvasSavedViewsPanel,
  CanvasSearchDialog,
  CanvasStatusBar,
  TaraCanvasWorkspace,
  type CanvasContextMenuItem,
  type CanvasObjectTarget,
} from "../components/canvas";
import { NODE_HEIGHT, NODE_WIDTH, positionsFor } from "../lib/canvas-geometry";
import type { Rect, Viewport } from "../lib/canvas-viewport";
import { canvasFitBounds, clampScale, fitViewportIfPossible } from "../lib/canvas-viewport";
import { buildThreatIndex, DEFAULT_LENS, type OverlayLens, type OverlayMode, type ThreatIndex } from "../lib/canvas-overlays";
import { traceSummary, traceToElement, type AttackTrace } from "../lib/attack-trace";
import { materializeRegions, MIN_BOUNDARY_SIZE, resolveRegions } from "../lib/canvas-boundaries";
import { useApp } from "../lib/store";
import { useThreatReading } from "../components/canvas/useThreatReading";
import { isThreatRead, nextUnreadThreat } from "../lib/generated-threat-reading";
import { uid } from "../lib/engine";
import {
  importedArchitectureThreatsByIdentity,
  syncArchitectureThreat,
  type ImportedArchitectureThreatRef,
} from "../lib/architecture-threats";
import {
  ARCH_ELEMENT_SUGGESTIONS,
  AUTOMOTIVE_RULE_PACK,
  BOUNDARY_SUGGESTIONS,
  PROTOCOL_SUGGESTIONS,
  elementKindFor,
  flowSecurityCoverage,
  generatedThreatIdentity,
  generateThreatsFromArchitecture,
  validateArchitecture,
  type GeneratedThreat,
  type ModelMessage,
} from "../lib/dfd";
import type {
  ArchElement,
  Architecture as ArchitectureModel,
  CanvasPosition,
  DataFlow,
  ElementKind,
  ElementSecurityProfile,
  FlowSecurityProfile,
  CanvasObjectRef,
  CanvasSavedView,
  CanvasLayerVisibility,
  Project,
  StrideCat,
} from "../lib/types";
import {
  Button,
  EmptyState,
  Field,
  IconBtn,
  Modal,
  Pill,
  RiskPill,
  Select,
  StridePill,
  TagInput,
  TextArea,
  TextInput,
  Toggle,
} from "../components/ui";
import {
  IconBrain,
  IconCheck,
  IconCopy,
  IconEdit,
  IconFlow,
  IconLock,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShield,
  IconTrash,
  IconWarning,
} from "../components/icons";
import { ArchitectureElementIcon } from "../components/ArchitectureElementIcon";
import {
  DEFAULT_CANVAS_PREFERENCES,
  loadCanvasPreferences,
  saveCanvasPreferences,
  type CanvasRailTab,
  type CanvasWorkspacePreferences,
  type TaraCanvasLens,
} from "../lib/tara-canvas";
import { expandCanvasLockKeys } from "../lib/tara-canvas";
import {
  CANVAS_CLIPBOARD_MIME,
  copySystemSelection,
  createCanvasClipboardSession,
  materializeCanvasPaste,
  type CanvasClipboardAccess,
  type CanvasClipboardRead,
} from "../lib/tara-canvas-clipboard";
import {
  projectFlowThroughGroups,
  resolveCanvasGroups,
  lockedSystemKeys,
  type ProjectedGroupFlow,
  type ResolvedCanvasGroups,
} from "../lib/tara-canvas-groups";
import { readCanvasWorkspace, systemCanvasArchitecture } from "../lib/tara-canvas-workspace";
import { draftAssetsFromArchitecture } from "../lib/architecture-drafts";
import type { DiagramDraft } from "../lib/architecture-drafts";
import { linkAssetIntoArchitecture } from "../lib/platform-catalog";
import { sanitizeCanvasSavedViews } from "../lib/tara-canvas-workspace";
import type { CanvasCommandExecution, CanvasCommandPlan, CanvasCommandSelection, SystemCanvasCommand } from "../lib/tara-canvas-commands";
import { encodeSystemCanvasStencil, SYSTEM_CANVAS_STENCIL_MIME, type SystemCanvasStencil } from "../lib/tara-canvas-stencil";
import {
  activateRouteSelection,
  advanceCanvasProjectEpoch,
  canvasConnectionError,
  canvasGroupCommand,
  canvasGroupDisabledReason,
  canvasSelectionCapabilities,
  canvasRouteShortcutsEnabled,
  createCanvasCommandRunner,
  deriveGroupWarningCounts,
  nextCanvasAsyncOperation,
  routeActionObjects,
  routeObjectsToSystemRefs,
  routeSelectionCommand,
  routeSelectionStateFromRefs,
  selectionStateForCommandResult,
  selectedCanvasObjects,
  settleCanvasAsyncOperation,
  shouldCancelCanvasPlacement,
  type CanvasRouteObjectRef,
  type CanvasRouteSelectionState,
} from "../lib/tara-canvas-route";
import {
  createCanvasNavigationHistory,
  createCanvasPresentationNavigationController,
  type CanvasNavigationHistory,
  type CanvasPresentationNavigationController,
  type CanvasPresentationNavigationSource,
  type CanvasPresentationState,
} from "../lib/tara-canvas-navigation";
import {
  collectSystemCanvasHits,
  frameCanvasRect,
  revealForCanvasHit,
  type CanvasSearchHit,
} from "../lib/tara-canvas-search";
import { detectPlatform } from "../lib/commands";
import { isShortcutEditingTarget, type Platform } from "../lib/shortcuts";
import {
  createCanvasFrameCallbackOwnership,
  createDeferredCanvasFrameNavigation,
  type DeferredCanvasFrameAction,
  type DeferredCanvasFrameToken,
} from "../lib/tara-canvas-deferred-navigation";

export type ArchitectureMode = "design" | "analyze";
type ArchitectureEditingState = {
  mode: "element" | "flow";
  initial?: ArchElement | DataFlow;
  position?: CanvasPosition;
};
type ArchitecturePlacement = { name: string; kind: ElementKind };

const SYSTEM_LENSES: ReadonlySet<TaraCanvasLens> = new Set(["system"]);
const SYSTEM_RAIL_TABS: ReadonlySet<CanvasRailTab> = new Set(["add", "outline", "layers", "savedViews"]);
const KIND_LABELS: Record<ElementKind, string> = {
  process: "Process / ECU",
  dataStore: "Data store",
  externalInteractor: "External interactor",
  trustBoundary: "Trust boundary",
};

const PRIORITY_RV: Record<GeneratedThreat["priority"], 1 | 2 | 3 | 4 | 5> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  informational: 1,
};

const STRIDE_OPTIONS: Array<{ value: "all" | StrideCat; label: string }> = [
  { value: "all", label: "All STRIDE" },
  { value: "spoofing", label: "Spoofing" },
  { value: "tampering", label: "Tampering" },
  { value: "repudiation", label: "Repudiation" },
  { value: "informationDisclosure", label: "Information disclosure" },
  { value: "denialOfService", label: "Denial of service" },
  { value: "elevationOfPrivilege", label: "Elevation of privilege" },
];

function initialPosition(index: number): CanvasPosition {
  const column = index % 4;
  const row = Math.floor(index / 4) % 2;
  return { x: 54 + column * 236, y: 120 + row * 210 };
}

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

function canvasSavedViewMatchesPresentation(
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

function defaultCanvasPreferences(): CanvasWorkspacePreferences {
  return {
    ...DEFAULT_CANVAS_PREFERENCES,
    viewport: { ...DEFAULT_CANVAS_PREFERENCES.viewport },
    layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
  };
}

function systemCanvasPreferences(projectId: string): CanvasWorkspacePreferences {
  if (typeof window === "undefined") return defaultCanvasPreferences();
  const stored = loadCanvasPreferences(window.localStorage, projectId);
  return {
    ...stored,
    lens: "system",
  };
}

function nativeCanvasClipboardAccess(): CanvasClipboardAccess | undefined {
  if (typeof navigator === "undefined" || !navigator.clipboard) return undefined;
  const clipboard = navigator.clipboard as Clipboard & {
    read?: () => Promise<ClipboardItems>;
    write?: (data: ClipboardItems) => Promise<void>;
  };
  return {
    async write(entries) {
      if (clipboard.write && typeof ClipboardItem !== "undefined") {
        const blobs = Object.fromEntries(Object.entries(entries).map(([mime, text]) => [mime, new Blob([text], { type: mime })]));
        await clipboard.write([new ClipboardItem(blobs)]);
        return;
      }
      if (!clipboard.writeText) throw new Error("Clipboard write is unavailable.");
      await clipboard.writeText(entries["text/plain"] ?? Object.values(entries)[0] ?? "");
    },
    async read() {
      if (clipboard.read) {
        const items = await clipboard.read();
        for (const mime of [CANVAS_CLIPBOARD_MIME, "text/plain"]) {
          const item = items.find((candidate) => candidate.types.includes(mime));
          if (item) return { mime, text: await (await item.getType(mime)).text() };
        }
        return null;
      }
      if (!clipboard.readText) throw new Error("Clipboard read is unavailable.");
      return { mime: "text/plain", text: await clipboard.readText() };
    },
  };
}

function newFlowDraft(sourceId: string, targetId: string): DataFlow {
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

function canvasObjectKey(ref: CanvasRouteObjectRef): string {
  return `${ref.kind}:${ref.id}`;
}

function StencilPalette({ architecture, onChoose }: {
  architecture: ArchitectureModel;
  onChoose: (name: string, kind: ElementKind) => void;
}) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const suggestions = ARCH_ELEMENT_SUGGESTIONS.filter((suggestion) =>
    !normalized || suggestion.name.toLowerCase().includes(normalized) || KIND_LABELS[suggestion.kind].toLowerCase().includes(normalized),
  );
  const existingNames = new Set(architecture.elements.map((element) => element.name.toLowerCase()));

  return (
    <aside className="architecture-stencils" aria-label="Automotive stencil palette">
      <div className="architecture-panel-head">
        <div><b>Automotive stencils</b><span>Drag-ready building blocks</span></div>
      </div>
      <label className="architecture-search">
        <IconSearch size={14} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find ECU, store, actor…" />
      </label>
      <div className="architecture-stencil-list">
        {suggestions.map((suggestion) => (
          <button
            type="button"
            key={`${suggestion.kind}-${suggestion.name}`}
            onClick={() => onChoose(suggestion.name, suggestion.kind)}
            draggable={!existingNames.has(suggestion.name.toLowerCase())}
            onDragStart={(event) => {
              if (suggestion.kind === "trustBoundary") return;
              const stencil = { name: suggestion.name, kind: suggestion.kind };
              event.dataTransfer.setData(SYSTEM_CANVAS_STENCIL_MIME, encodeSystemCanvasStencil(stencil));
              event.dataTransfer.effectAllowed = "copy";
            }}
            className="architecture-stencil"
            disabled={existingNames.has(suggestion.name.toLowerCase())}
            title={existingNames.has(suggestion.name.toLowerCase()) ? "Already on this diagram" : `Add ${suggestion.name}`}
          >
            <span><ArchitectureElementIcon name={suggestion.name} kind={suggestion.kind} size={15} /></span>
            <span><b>{suggestion.name}</b><small>{KIND_LABELS[suggestion.kind]}</small></span>
            <IconPlus size={13} />
          </button>
        ))}
      </div>
    </aside>
  );
}

// Overlay picker plus the two lens dimensions. The lens selects appear only
// for the risk overlay: they narrow which threats count toward a colour, and
// coverage counts elements rather than threats, so they would silently do
// nothing there.
function OverlayControls({ overlay, lens, onOverlay, onLens }: {
  overlay: OverlayMode;
  lens: OverlayLens;
  onOverlay: (mode: OverlayMode) => void;
  onLens: (lens: OverlayLens) => void;
}) {
  return (
    <div className="architecture-overlay-controls">
      <div className="seg" role="group" aria-label="Diagram overlay">
        {(["none", "risk", "coverage"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            className={overlay === mode ? "active" : ""}
            aria-pressed={overlay === mode}
            onClick={() => onOverlay(mode)}
          >
            {mode === "none" ? "Plain" : mode === "risk" ? "Risk" : "Coverage"}
          </button>
        ))}
      </div>
      {overlay === "risk" ? (
        <>
          <Select
            aria-label="Filter the overlay by STRIDE category"
            value={lens.stride}
            onChange={(event) => onLens({ ...lens, stride: event.target.value as OverlayLens["stride"] })}
            options={STRIDE_OPTIONS}
          />
          <Select
            aria-label="Filter the overlay by threat state"
            value={lens.focus}
            onChange={(event) => onLens({ ...lens, focus: event.target.value as OverlayLens["focus"] })}
            options={[
              { value: "all", label: "All threats" },
              { value: "unacceptable", label: "Unacceptable risk" },
              { value: "unmitigated", label: "Still open" },
            ]}
          />
        </>
      ) : null}
    </div>
  );
}

function SecurityFact({ label, checked }: { label: string; checked: boolean }) {
  return <span className={checked ? "security-fact is-covered" : "security-fact"}>{checked ? <IconCheck size={12} /> : <IconWarning size={12} />}{label}</span>;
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

export function InspectorRenameField({ objectId, label, hint, value, onCommit }: {
  objectId: string;
  label: string;
  hint?: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const committedRef = useRef(value);

  useEffect(() => {
    setDraft(value);
    draftRef.current = value;
    committedRef.current = value;
  }, [objectId, value]);

  const updateDraft = (next: string) => {
    draftRef.current = next;
    setDraft(next);
  };
  const commit = () => {
    const next = renameCommitValue(draftRef.current, value);
    if (!next || next === committedRef.current) return;
    committedRef.current = next;
    onCommit(next);
  };
  const revert = () => updateDraft(value);

  return (
    <Field label={label} hint={hint} group>
      <div className="row">
        <TextInput
          aria-label={label}
          value={draft}
          onChange={(event) => updateDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            const effect = renameKeyEffect(event.key, event.nativeEvent.isComposing);
            if (effect === "none") return;
            event.preventDefault();
            if (effect === "commit") commit();
            else revert();
          }}
        />
        <Button size="sm" variant="subtle" disabled={!renameCommitValue(draft, value)} onClick={commit}>Save name</Button>
      </div>
    </Field>
  );
}

function SelectionInspector({
  architecture,
  selection,
  onEdit,
  onDelete,
  onRenameBoundary,
  onDeleteBoundary,
  onResizeBoundary,
  trace,
  onTrace,
  resolvedGroups,
  groupWarningCounts,
  lockedObjectKeys,
  onGroupCommand,
}: {
  architecture: ArchitectureModel;
  selection: ArchitectureSelection;
  onEdit: (selection: Exclude<ArchitectureSelection, null>) => void;
  onDelete: (selection: Exclude<ArchitectureSelection, null>) => void;
  onRenameBoundary: (id: string, name: string) => void;
  onDeleteBoundary: (id: string) => void;
  onResizeBoundary: (id: string, axis: "width" | "height", delta: number) => void;
  trace: AttackTrace | null;
  onTrace: (elementId: string | null) => void;
  resolvedGroups?: ResolvedCanvasGroups;
  groupWarningCounts?: ReadonlyMap<string, number>;
  lockedObjectKeys?: ReadonlySet<string>;
  onGroupCommand?: (command: Extract<SystemCanvasCommand, { kind: "group.rename" | "group.collapse" | "group.remove" | "position.lock" }>) => void;
}) {
  const element = selection?.kind === "element" ? architecture.elements.find((entry) => entry.id === selection.id) : undefined;
  const flow = selection?.kind === "flow" ? architecture.flows.find((entry) => entry.id === selection.id) : undefined;

  if (element) {
    const security = element.security ?? {};
    return (
      <aside className="architecture-inspector">
        <div className="architecture-panel-head">
          <div><span>Element properties</span><b>{element.name}</b></div>
          <div className="row"><IconBtn icon={<IconEdit size={14} />} title="Edit element" onClick={() => onEdit(selection!)} /><IconBtn danger icon={<IconTrash size={14} />} title="Delete element" onClick={() => onDelete(selection!)} /></div>
        </div>
        <div className="architecture-inspector-kind"><ArchitectureElementIcon name={element.name} kind={element.kind} size={15} /><span><b>{KIND_LABELS[element.kind]}</b><small>{element.description || "No description"}</small></span></div>
        <div className="architecture-inspector-section"><span>Trust zones</span><div className="row-wrap">{element.boundaries.length ? element.boundaries.map((boundary) => <Pill key={boundary}>{boundary}</Pill>) : <em>No boundary assigned</em>}</div></div>
        <div className="architecture-inspector-section">
          <span>Security profile</span>
          <div className="security-facts">
            <SecurityFact label="Authenticated" checked={Boolean(security.authenticated)} />
            <SecurityFact label="Authorization" checked={Boolean(security.authorization)} />
            <SecurityFact label="Secure boot" checked={Boolean(security.secureBoot)} />
            <SecurityFact label="Audit logging" checked={Boolean(security.auditLogging)} />
            {element.kind === "dataStore" ? <SecurityFact label="Encrypted at rest" checked={Boolean(security.encryptedAtRest)} /> : null}
          </div>
        </div>
        {security.outOfScope ? <div className="architecture-scope-note"><IconWarning size={14} /><span><b>Out of scope</b>{security.outOfScopeReason || "No rationale recorded"}</span></div> : null}
        <div className="architecture-inspector-section">
          <span>Attack route</span>
          {trace && trace.targetId === element.id ? (
            <>
              <div className="architecture-route-steps">
                {trace.steps.map((step, index) => {
                  const via = step.viaFlowId ? architecture.flows.find((flow) => flow.id === step.viaFlowId) : undefined;
                  const node = architecture.elements.find((entry) => entry.id === step.elementId);
                  return (
                    <div className="architecture-route-step" key={step.elementId}>
                      <b>{index + 1}</b>
                      <span>{node?.name ?? step.elementId}</span>
                      {via ? <small>via {via.name || via.protocol}</small> : <small>entry point</small>}
                    </div>
                  );
                })}
              </div>
              <small>{traceSummary(architecture, trace)}</small>
              {/* Said plainly, because it is the difference between evidence
                  and a suggestion: no route in this product is authored. */}
              <p className="architecture-route-note">Derived from the modelled flows, following their direction. Not an authored attack path.</p>
              <Button size="sm" variant="ghost" onClick={() => onTrace(null)}>Clear route</Button>
            </>
          ) : (
            <Button size="sm" variant="subtle" icon={<IconSearch size={14} />} onClick={() => onTrace(element.id)}>Trace attack route here</Button>
          )}
        </div>
      </aside>
    );
  }

  if (flow) {
    const source = architecture.elements.find((element) => element.id === flow.sourceId)?.name ?? "Unknown source";
    const target = architecture.elements.find((element) => element.id === flow.targetId)?.name ?? "Unknown target";
    const coverage = flowSecurityCoverage(flow);
    return (
      <aside className="architecture-inspector">
        <div className="architecture-panel-head">
          <div><span>Flow properties</span><b>{flow.name || flow.protocol}</b></div>
          <div className="row"><IconBtn icon={<IconEdit size={14} />} title="Edit flow" onClick={() => onEdit(selection!)} /><IconBtn danger icon={<IconTrash size={14} />} title="Delete flow" onClick={() => onDelete(selection!)} /></div>
        </div>
        <div className="architecture-flow-route"><b>{source}</b><IconFlow size={15} /><b>{target}</b></div>
        <div className="architecture-inspector-grid"><div><span>Protocol</span><b>{flow.protocol || "Data"}</b></div><div><span>Boundary</span><b>{flow.crossesBoundary ? "Crosses zone" : "Same zone"}</b></div></div>
        <div className="architecture-inspector-section">
          <span>Control coverage · {coverage.protected}/{coverage.total}</span>
          <div className="architecture-coverage"><i style={{ width: `${Math.round((coverage.protected / coverage.total) * 100)}%` }} /></div>
          {coverage.missing.length ? <small>Missing: {coverage.missing.join(", ")}</small> : <small>All modeled controls are present.</small>}
        </div>
      </aside>
    );
  }

  if (selection?.kind === "boundary") {
    const positions = new Map<string, CanvasPosition>();
    architecture.elements.forEach((element, index) => positions.set(element.id, element.position ?? initialPosition(index)));
    const regions = resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT);
    const region = regions.find((entry) => entry.id === selection.id);
    if (region) {
      const members = architecture.elements.filter((element) => (element.boundaries ?? []).includes(region.name));
      return (
        <aside className="architecture-inspector">
          <div className="architecture-panel-head">
            <div><span>Trust boundary</span><b>{region.name}</b></div>
            <div className="row"><IconBtn danger icon={<IconTrash size={14} />} title="Delete trust boundary" onClick={() => onDeleteBoundary(region.id)} /></div>
          </div>
          <InspectorRenameField
            objectId={region.id}
            label="Zone name"
            hint="The name the rule pack matches on, and the one elements carry as their trust-zone tag."
            value={region.name}
            onCommit={(name) => onRenameBoundary(region.id, name)}
          />
          <div className="architecture-inspector-grid">
            <div><span>Position</span><b>{Math.round(region.x)}, {Math.round(region.y)}</b></div>
            <div><span>Size</span><b>{Math.round(region.width)} × {Math.round(region.height)}</b></div>
          </div>
          <div className="architecture-inspector-section">
            <span>Keyboard resize</span>
            <div className="tara-canvas-boundary-size-actions" role="group" aria-label={`Resize ${region.name} trust boundary with keyboard`}>
              <Button size="sm" variant="subtle" disabled={region.width <= MIN_BOUNDARY_SIZE} aria-label={`Decrease ${region.name} width by 20`} onClick={() => onResizeBoundary(region.id, "width", -20)}>Width −</Button>
              <Button size="sm" variant="subtle" aria-label={`Increase ${region.name} width by 20`} onClick={() => onResizeBoundary(region.id, "width", 20)}>Width +</Button>
              <Button size="sm" variant="subtle" disabled={region.height <= MIN_BOUNDARY_SIZE} aria-label={`Decrease ${region.name} height by 20`} onClick={() => onResizeBoundary(region.id, "height", -20)}>Height −</Button>
              <Button size="sm" variant="subtle" aria-label={`Increase ${region.name} height by 20`} onClick={() => onResizeBoundary(region.id, "height", 20)}>Height +</Button>
            </div>
            {lockedObjectKeys?.has(`trustBoundary:${region.id}`)
              ? <small role="status">Position locked. Activate a size control to hear the unlock requirement.</small>
              : <small>Use Tab, then Enter or Space, to resize in 20-unit steps.</small>}
          </div>
          <div className="architecture-inspector-section">
            <span>Contains · {members.length}</span>
            <div className="row-wrap">{members.length ? members.map((element) => <Pill key={element.id}>{element.name}</Pill>) : <em>Drag elements inside to include them</em>}</div>
          </div>
          <div className="architecture-inspector-section">
            <span>Editing</span>
            <small>Drag the label to move the zone, use its pointer handles to resize, or use the labeled keyboard size controls above. Alt+Arrow nudges it.</small>
          </div>
        </aside>
      );
    }
  }

  if (selection?.kind === "group") {
    const group = resolvedGroups?.groupById.get(selection.id);
    if (group) {
      const lockKeys = group.memberKeys;
      const lockedCount = lockKeys.filter((key) => lockedObjectKeys?.has(key)).length;
      return (
        <aside className="architecture-inspector">
          <div className="architecture-panel-head">
            <div><span>Visual group</span><b>{group.name}</b></div>
            <IconBtn danger icon={<IconTrash size={14} />} title="Ungroup elements" onClick={() => onGroupCommand?.({ kind: "group.remove", id: group.id })} />
          </div>
          <InspectorRenameField
            objectId={group.id}
            label="Group name"
            value={group.name}
            onCommit={(name) => onGroupCommand?.({ kind: "group.rename", id: group.id, name })}
          />
          <div className="architecture-inspector-grid">
            <div><span>Members</span><b>{group.memberIds.length}</b></div>
            {groupWarningCounts ? <div><span>Warnings</span><b>{groupWarningCounts.get(group.id) ?? 0}</b></div> : null}
            <div><span>State</span><b>{group.collapsed ? "Collapsed" : "Expanded"}</b></div>
          </div>
          <div className="tara-canvas-group-actions">
            <Button size="sm" variant="subtle" onClick={() => onGroupCommand?.({ kind: "group.collapse", id: group.id, collapsed: !group.collapsed })}>{group.collapsed ? "Expand group" : "Collapse group"}</Button>
            <Button size="sm" variant="subtle" icon={<IconLock size={14} />} onClick={() => onGroupCommand?.({ kind: "position.lock", keys: lockKeys, locked: lockedCount !== lockKeys.length })}>{lockedCount === lockKeys.length ? "Unlock positions" : "Lock positions"}</Button>
          </div>
        </aside>
      );
    }
  }

  return (
    <aside className="architecture-inspector architecture-inspector-empty">
      <div className="architecture-panel-head"><div><b>Diagram inspector</b><span>Select a node, flow or zone</span></div></div>
      <IconShield size={28} />
      <b>{architecture.elements.length} elements · {architecture.flows.length} flows</b>
      <p>Choose an object on the canvas to inspect its trust zones and modeled controls.</p>
      <div className="architecture-rule-pack"><span>Active rule pack</span><b>{AUTOMOTIVE_RULE_PACK.manifest.name}</b><code>v{AUTOMOTIVE_RULE_PACK.manifest.version}</code></div>
    </aside>
  );
}

function ModelMessages({ messages, onSelect }: { messages: ModelMessage[]; onSelect: (selection: ArchitectureSelection) => void }) {
  return (
    <div className="architecture-messages">
      <div className="architecture-messages-head"><span><IconWarning size={14} /> Model messages</span><b>{messages.length || "Clear"}</b></div>
      {messages.length ? (
        <div className="architecture-message-list">
          {messages.slice(0, 5).map((message) => (
            <button key={message.id} type="button" onClick={() => message.entity && onSelect(message.entity)} disabled={!message.entity}>
              <span className={`message-dot message-${message.severity}`} />
              <span><b>{message.title}</b><small>{message.detail}</small></span>
            </button>
          ))}
        </div>
      ) : <div className="architecture-message-clear"><IconCheck size={14} /> No structural problems detected.</div>}
    </div>
  );
}

/** The "Draft assets…" checklist: one row per unlinked element, its draft source named
 *  honestly (platform pack via the starter's own mapping, built-in catalog, or generic);
 *  nothing is inserted until the analyst confirms the selection. */
function DiagramDraftModal({ open, architecture, items, targetItemId, onTargetItem, selected, onSelected, onClose, onApply }: {
  open: boolean;
  architecture: ArchitectureModel;
  items: Array<{ id: string; name: string }>;
  targetItemId: string;
  onTargetItem: (id: string) => void;
  selected: ReadonlySet<string>;
  onSelected: (ids: Set<string>) => void;
  onClose: () => void;
  onApply: (drafts: DiagramDraft[], targetItemId: string) => void;
}) {
  const drafts = useMemo(() => (open ? draftAssetsFromArchitecture(architecture) : []), [open, architecture]);
  const effectiveTarget = items.find((item) => item.id === targetItemId)?.id || items[0]?.id || "";
  useEffect(() => {
    if (open) onSelected(new Set(drafts.map((draft) => draft.elementId)));
  }, [open, drafts, onSelected]);
  const toggle = (elementId: string) => {
    const next = new Set(selected);
    if (next.has(elementId)) next.delete(elementId);
    else next.add(elementId);
    onSelected(next);
  };
  return (
    <Modal open={open} title="Draft assets from this diagram" onClose={onClose}>
      <p className="muted small mb-6">One draft per unlinked element, its source named per row — platform pack templates appear only where this diagram's starter maps them. Drafts carry the same staged damage and threat content as the Threat library; ratings stay yours to assess.</p>
      {items.length === 0 ? (
        <p className="muted">Define a system boundary in the analysis first — drafts need an item to land in.</p>
      ) : (
        <>
          <Field label="Target item">
            <Select aria-label="Target item for diagram drafts" value={effectiveTarget} onChange={(event) => onTargetItem(event.target.value)}
              options={items.map((item) => ({ value: item.id, label: item.name }))} />
          </Field>
          <div className="col gap-7 mt-10 mb-10" role="group" aria-label="Element drafts">
            {drafts.map((draft) => (
              <label key={draft.elementId} className="row row-wrap gap-8">
                <input type="checkbox" checked={selected.has(draft.elementId)} onChange={() => toggle(draft.elementId)} />
                <span><b className="fs-xs">{draft.elementName}</b> <span className="muted small">— {draft.sourceLabel}</span></span>
              </label>
            ))}
            {!drafts.length && <p className="muted small">Every element already links to an asset — nothing to draft.</p>}
          </div>
          <Button
            variant="accent" icon={<IconPlus size={14} />}
            disabled={!drafts.length || selected.size === 0}
            onClick={() => onApply(drafts.filter((draft) => selected.has(draft.elementId)), effectiveTarget)}
          >
            Add {selected.size || ""} draft{selected.size === 1 ? "" : "s"}
          </Button>
        </>
      )}
    </Modal>
  );
}

type ThreatImportState =
  | { kind: "candidate"; count: 0; versions: string[] }
  | { kind: "current" | "stale" | "duplicate"; count: number; versions: string[] };

function importStateFor(threat: GeneratedThreat, imported: Map<string, ImportedArchitectureThreatRef[]>): ThreatImportState {
  const matches = imported.get(generatedThreatIdentity(threat)) ?? [];
  if (!matches.length) return { kind: "candidate", count: 0, versions: [] };
  const versions = [...new Set(matches.map((match) => match.threat.architectureSource?.rulePackVersion).filter((version): version is string => Boolean(version)))];
  if (matches.length > 1) return { kind: "duplicate", count: matches.length, versions };
  return versions[0] === threat.rulePackVersion
    ? { kind: "current", count: 1, versions }
    : { kind: "stale", count: 1, versions };
}

function ThreatInspector({ threat, importState, canInsert, onInsert, isRead, hasUnread, onReadNext, onUnread, assessments, onOpenAssessment }: {
  threat: GeneratedThreat | null;
  importState: ThreatImportState;
  canInsert: boolean;
  onInsert: (threat: GeneratedThreat) => void;
  isRead: boolean;
  hasUnread: boolean;
  onReadNext: () => void;
  onUnread: () => void;
  assessments: ImportedArchitectureThreatRef[];
  onOpenAssessment: (target: ImportedArchitectureThreatRef) => void;
}) {
  if (!threat) return <aside className="threat-inspector"><div className="architecture-inspector-empty"><IconBrain size={28} /><b>No threat selected</b><p>Choose a matching finding, clear the filters, or add a connected interaction in Design.</p></div></aside>;
  return (
    <aside className="threat-inspector">
      <div className="threat-reading-actions">
        <span>{isRead ? "Read" : "Unread"}</span>
        <Button variant="subtle" size="sm" disabled={isRead && !hasUnread} onClick={onReadNext}>{isRead ? "Next unread" : "Mark read and next"}</Button>
        {isRead && <Button variant="ghost" size="sm" onClick={onUnread}>Mark unread</Button>}
      </div>
      <div className="threat-inspector-head">
        <div className="row-wrap"><StridePill stride={threat.stride} /><RiskPill value={PRIORITY_RV[threat.priority]} /></div>
        <code>{threat.ruleId}</code>
      </div>
      <h3 aria-live="polite" aria-atomic="true">{threat.title}</h3>
      <div className="threat-interaction"><IconFlow size={14} /><span>{threat.interaction.label}</span></div>
      <div className="threat-detail-block"><span>Why it was generated</span><p>{threat.description}</p></div>
      <div className="threat-detail-block"><span>Credible attack method</span><p>{threat.attackMethod}</p></div>
      <div className="threat-detail-block recommendation"><span>Recommended treatment</span><p>{threat.recommendation}</p></div>
      <div className="threat-rule-provenance"><span>Deterministic provenance</span><b>{threat.rulePackId} · v{threat.rulePackVersion}</b></div>
      {(importState.kind === "stale" || importState.kind === "duplicate") && (
        <div className="threat-version-warning"><IconWarning size={14} /><span><b>{importState.kind === "duplicate" ? `${importState.count} imported copies` : "Rule-pack update available"}</b><small>{importState.versions.length ? `Imported v${importState.versions.join(", v")} · current v${threat.rulePackVersion}` : `Current rule pack v${threat.rulePackVersion}`}</small></span></div>
      )}
      <Button
        variant={importState.kind === "current" ? "subtle" : "accent"}
        icon={importState.kind === "current" ? <IconCheck size={14} /> : importState.kind === "candidate" ? <IconPlus size={14} /> : <IconRefresh size={14} />}
        disabled={importState.kind === "current" || (importState.kind === "candidate" && !canInsert)}
        onClick={() => onInsert(threat)}
      >
        {importState.kind === "current" ? "Added to TARA" : importState.kind === "duplicate" ? `Update & consolidate ${importState.count}` : importState.kind === "stale" ? `Update to v${threat.rulePackVersion}` : "Add to TARA analysis"}
      </Button>
      {assessments.map((target, index) => (
        <Button key={target.threat.id} variant="subtle" size="sm" className="mt-8"
          onClick={() => onOpenAssessment(target)}>
          {assessments.length === 1 ? "Open assessment" : `Open assessment ${index + 1}`}
        </Button>
      ))}
    </aside>
  );
}

export interface ArchitectureDesignCanvasProps {
  projectId: string;
  architecture: ArchitectureModel;
  selection: ArchitectureSelection;
  multi: string[];
  selectionRefs: readonly ArchitectureObjectRef[];
  onSelect: (selection: ArchitectureSelection) => void;
  onCommand: (command: SystemCanvasCommand) => void;
  onRequest: (request: CanvasUiRequest) => void;
  onShortcutAction: (action: CanvasShortcutAction) => void;
  onSelectAll: (refs: ArchitectureObjectRef[]) => void;
  onStencilDrop: (stencil: SystemCanvasStencil, position: CanvasPosition) => void;
  activePlacement?: boolean;
  onMulti: (ids: string[]) => void;
  resolvedGroups?: ResolvedCanvasGroups;
  lockedObjectKeys: ReadonlySet<string>;
  compatibleTargetIds: ReadonlySet<string>;
  compatibleSourceIds: ReadonlySet<string>;
  groupWarningCounts?: ReadonlyMap<string, number>;
  shortcutsEnabled: boolean;
  overlay: OverlayMode;
  threatIndex: ThreatIndex | null;
  trace: AttackTrace | null;
  messages: ModelMessage[];
  initialViewport: Viewport;
  viewport?: Viewport;
  layers?: CanvasLayerVisibility;
  showMinimap?: boolean;
  onViewportChange: (viewport: Viewport) => void;
  onFrameSizeChange?: (size: { width: number; height: number }) => void;
  onMinimapNavigationStart?: () => void;
  onFitNavigationStart?: () => void;
}

export function ArchitectureDesignCanvas(props: ArchitectureDesignCanvasProps) {
  return (
    <section className="architecture-design-center tara-canvas-system-content">
      <div className="architecture-panel-head architecture-canvas-panel-head">
        <div><b>System model · {props.architecture.diagramName || "Vehicle architecture"}</b><span id="architecture-canvas-hint">Tab in, then Arrow keys move between elements and flows, Enter selects, and Alt+Arrow repositions the focused element (hold Shift for a larger step).</span></div>
      </div>
      <ArchitectureCanvas
        key={`${props.projectId}-system-design`}
        architecture={props.architecture}
        selected={props.selection}
        interactive
        onSelect={props.onSelect}
        onCommand={props.onCommand}
        onRequest={props.onRequest}
        onShortcutAction={props.onShortcutAction}
        onSelectAll={props.onSelectAll}
        onStencilDrop={props.onStencilDrop}
        activePlacement={props.activePlacement}
        selectionRefs={props.selectionRefs}
        resolvedGroups={props.resolvedGroups}
        lockedObjectKeys={props.lockedObjectKeys}
        compatibleTargetIds={props.compatibleTargetIds}
        compatibleSourceIds={props.compatibleSourceIds}
        groupWarningCounts={props.groupWarningCounts}
        shortcutsEnabled={props.shortcutsEnabled}
        overlay={props.overlay}
        threatIndex={props.threatIndex}
        trace={props.trace}
        multi={props.multi}
        onMulti={props.onMulti}
        describedById="architecture-canvas-hint"
        initialViewport={props.initialViewport}
        viewport={props.viewport}
        layers={props.layers}
        showMinimap={props.showMinimap}
        onViewportChange={props.onViewportChange}
        onFrameSizeChange={props.onFrameSizeChange}
        onMinimapNavigationStart={props.onMinimapNavigationStart}
        onFitNavigationStart={props.onFitNavigationStart}
      />
      {props.layers?.warnings === false ? null : <ModelMessages messages={props.messages} onSelect={props.onSelect} />}
    </section>
  );
}

export function ArchitectureAnalyzeCanvas({
  architecture,
  selection,
  selectionRefs,
  selectedThreat,
  onSelect,
  overlay,
  threatIndex,
  trace,
  resolvedGroups,
  groupWarningCounts,
  viewport,
  layers,
  showMinimap,
  onViewportChange,
  onFrameSizeChange,
  onMinimapNavigationStart,
  onFitNavigationStart,
}: {
  architecture: ArchitectureModel;
  selection: ArchitectureSelection;
  selectionRefs?: readonly ArchitectureObjectRef[];
  selectedThreat: GeneratedThreat | null;
  onSelect: (selection: ArchitectureSelection) => void;
  overlay: OverlayMode;
  threatIndex: ThreatIndex | null;
  trace: AttackTrace | null;
  resolvedGroups?: ResolvedCanvasGroups;
  groupWarningCounts?: ReadonlyMap<string, number>;
  viewport?: Viewport;
  layers?: CanvasLayerVisibility;
  showMinimap?: boolean;
  onViewportChange?: (viewport: Viewport) => void;
  onFrameSizeChange?: (size: { width: number; height: number }) => void;
  onMinimapNavigationStart?: () => void;
  onFitNavigationStart?: () => void;
}) {
  return (
    <ArchitectureCanvas
      architecture={architecture}
      selected={selection}
      selectionRefs={selectionRefs}
      highlightedThreat={selectedThreat}
      compact
      onSelect={onSelect}
      overlay={overlay}
      threatIndex={threatIndex}
      trace={trace}
      resolvedGroups={resolvedGroups}
      groupWarningCounts={groupWarningCounts}
      viewport={viewport}
      layers={layers}
      showMinimap={showMinimap}
      onViewportChange={onViewportChange}
      onFrameSizeChange={onFrameSizeChange}
      onMinimapNavigationStart={onMinimapNavigationStart}
      onFitNavigationStart={onFitNavigationStart}
    />
  );
}

export function ArchitectureCommandSurfaces({
  contextMenu,
  contextMenuItems,
  onCloseContext,
  connectOpen,
  compatibleTargets,
  onConnectTarget,
  onCloseConnect,
  pendingImpact,
  onCancelImpact,
  onConfirmImpact,
  externalPaste,
  onCloseExternalPaste,
}: {
  contextMenu: Extract<CanvasUiRequest, { kind: "context" }> | null;
  contextMenuItems: CanvasContextMenuItem[];
  onCloseContext: () => void;
  connectOpen: boolean;
  compatibleTargets: CanvasObjectTarget[];
  onConnectTarget: (ref: CanvasObjectTarget["ref"]) => void;
  onCloseConnect: () => void;
  pendingImpact: Extract<CanvasCommandPlan, { status: "confirmation" }> | null;
  onCancelImpact: () => void;
  onConfirmImpact: (impactKey: string) => void;
  externalPaste: Extract<CanvasClipboardRead, { kind: "external" }> | null;
  onCloseExternalPaste: () => void;
}) {
  return (
    <>
      <CanvasObjectPicker
        open={connectOpen}
        targets={compatibleTargets}
        onSelect={onConnectTarget}
        onClose={onCloseConnect}
      />
      <CanvasContextMenu
        open={Boolean(contextMenu)}
        point={contextMenu?.screen ?? { x: 0, y: 0 }}
        items={contextMenuItems}
        label={contextMenu?.selection ? "Selected canvas object actions" : "Empty canvas actions"}
        onClose={onCloseContext}
      />
      {pendingImpact ? (
        <CanvasImpactPreview
          open
          plan={pendingImpact}
          onCancel={onCancelImpact}
          onConfirm={onConfirmImpact}
        />
      ) : null}
      {externalPaste ? <CanvasPastePreview open read={externalPaste} onClose={onCloseExternalPaste} /> : null}
    </>
  );
}

export interface ArchitectureRouteCompositionAdapter {
  Workspace?: React.ComponentType<React.ComponentProps<typeof TaraCanvasWorkspace>>;
  CommandSurfaces?: React.ComponentType<React.ComponentProps<typeof ArchitectureCommandSurfaces>>;
  SearchDialog?: React.ComponentType<React.ComponentProps<typeof CanvasSearchDialog>>;
  initialSelectionState?: CanvasRouteSelectionState;
  initialMode?: ArchitectureMode;
  initialContextMenu?: Extract<CanvasUiRequest, { kind: "context" }> | null;
  initialCanvasPreferences?: CanvasWorkspacePreferences;
  initialSearchOpen?: boolean;
  initialFrameSize?: { width: number; height: number };
  initialCollapsedGroupIds?: string[] | null;
  navigationHistory?: CanvasNavigationHistory;
  onSearchOpen?: () => void;
  onPresentationApplied?: (presentation: CanvasPresentationState, source: CanvasNavigationSource) => void;
  onSelectionApplied?: (refs: ArchitectureObjectRef[]) => void;
  onCollapsedOverrideCleared?: () => void;
}

export type CanvasNavigationSource = CanvasPresentationNavigationSource;

type CanvasNavigationPorts = {
  current: () => CanvasPresentationState;
  apply: (next: CanvasPresentationState, source: CanvasNavigationSource) => void;
};

function CanvasNavigationPortsCommit({
  portsRef,
  current,
  apply,
}: {
  portsRef: React.MutableRefObject<CanvasNavigationPorts | null>;
  current: CanvasNavigationPorts["current"];
  apply: CanvasNavigationPorts["apply"];
}) {
  useLayoutEffect(() => {
    const committed = { current, apply };
    portsRef.current = committed;
    return () => {
      if (portsRef.current === committed) portsRef.current = null;
    };
  }, [apply, current, portsRef]);
  return null;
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

/** Stable empty fallback: keeps effectiveCollapsedGroupIds referentially stable
 *  when no override and no stored workspace exist, so memos keyed on it hold. */
const EMPTY_COLLAPSED_GROUPS: string[] = [];

export function Architecture() {
  return <ArchitectureRoute app={useApp()} />;
}

export function ArchitectureRoute({ app, composition }: {
  app: ReturnType<typeof useApp>;
  composition?: ArchitectureRouteCompositionAdapter;
}) {
  const project = app.current;
  const RouteWorkspace = composition?.Workspace ?? TaraCanvasWorkspace;
  const RouteCommandSurfaces = composition?.CommandSurfaces ?? ArchitectureCommandSurfaces;
  const RouteSearchDialog = composition?.SearchDialog ?? CanvasSearchDialog;
  const [mode, setMode] = useState<ArchitectureMode>(composition?.initialMode ?? "design");
  const lensPanelId = useId();
  const modePanelId = useId();
  const modeNavigation = useTabNavigation(mode, ["design", "analyze"]);
  const [overlay, setOverlay] = useState<OverlayMode>("none");
  const [lens, setLens] = useState<OverlayLens>(DEFAULT_LENS);
  const [traceTargetId, setTraceTargetId] = useState<string | null>(null);
  const [selectionState, setSelectionState] = useState<CanvasRouteSelectionState>(() => (
    composition?.initialSelectionState ?? { selection: null, multi: [], refs: [] }
  ));
  const [editing, setEditing] = useState<ArchitectureEditingState | null>(null);
  const [placement, setPlacement] = useState<ArchitecturePlacement | null>(null);
  const [connectDraft, setConnectDraft] = useState<{ sourceId: string } | null>(null);
  const [contextMenu, setContextMenu] = useState<Extract<CanvasUiRequest, { kind: "context" }> | null>(() => (
    composition?.initialContextMenu ?? null
  ));
  const [pendingImpact, setPendingImpact] = useState<Extract<CanvasCommandPlan, { status: "confirmation" }> | null>(null);
  const [externalPaste, setExternalPaste] = useState<Extract<CanvasClipboardRead, { kind: "external" }> | null>(null);
  const [selectedThreatId, setSelectedThreatId] = useState<string | null>(null);
  const [targetItemId, setTargetItemId] = useState("");
  const [targetAssetId, setTargetAssetId] = useState("");
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [draftSelection, setDraftSelection] = useState<Set<string>>(new Set());
  const [draftTargetItem, setDraftTargetItem] = useState("");
  const [threatSearch, setThreatSearch] = useState("");
  const readingControlsRef = useRef<HTMLDivElement>(null);
  const [readingFilter, setReadingFilter] = useState<"all" | "unread" | "read">("all");
  const [strideFilter, setStrideFilter] = useState<"all" | StrideCat>("all");
  const [focusMode, setFocusMode] = useState(false);
  const [canvasPreferences, setCanvasPreferences] = useState<CanvasWorkspacePreferences>(() =>
    composition?.initialCanvasPreferences
      ? {
        ...composition.initialCanvasPreferences,
        viewport: { ...composition.initialCanvasPreferences.viewport },
        layers: { ...composition.initialCanvasPreferences.layers },
      }
      : project ? systemCanvasPreferences(project.id) : defaultCanvasPreferences(),
  );
  const [canvasSearchOpen, setCanvasSearchOpen] = useState(composition?.initialSearchOpen ?? false);
  const [canvasFrameSize, setCanvasFrameSize] = useState(composition?.initialFrameSize ?? { width: 0, height: 0 });
  const [deferredCanvasFrameNavigation] = useState(() => createDeferredCanvasFrameNavigation<CanvasSearchHit>());
  const [deferredCanvasFrameToken, setDeferredCanvasFrameToken] = useState<DeferredCanvasFrameToken>();
  const [{ ownership: canvasFrameCallbackOwnership, owner: canvasFrameCallbackOwner }, setCanvasFrameCallbackState] = useState(() => {
    const ownership = createCanvasFrameCallbackOwnership();
    return { ownership, owner: ownership.next(project?.id ?? null) };
  });
  const [collapsedGroupOverride, setCollapsedGroupOverride] = useState<string[] | null>(
    composition?.initialCollapsedGroupIds ?? null,
  );
  const [, setNavigationVersion] = useState(0);
  const [clipboard] = useState(() => createCanvasClipboardSession(nativeCanvasClipboardAccess()));
  const navigationRef = useRef<CanvasNavigationHistory>(composition?.navigationHistory ?? createCanvasNavigationHistory());
  const navigationPortsRef = useRef<CanvasNavigationPorts | null>(null);
  const navigationControllerRef = useRef<CanvasPresentationNavigationController | null>(null);
  if (!navigationControllerRef.current) {
    navigationControllerRef.current = createCanvasPresentationNavigationController(navigationRef.current, {
      current: () => {
        if (!navigationPortsRef.current) throw new Error("Canvas presentation is unavailable before route composition");
        return navigationPortsRef.current.current();
      },
      apply: (next, source) => navigationPortsRef.current?.apply(next, source),
      changed: () => setNavigationVersion((current) => current + 1),
    }, project?.id ?? null);
  }
  const navigationController = navigationControllerRef.current;
  const mountedRef = useRef(true);
  const latestProjectRef = useRef(project);
  const latestAppRef = useRef(app);
  const clipboardGenerationRef = useRef(0);
  const clipboardProjectEpochRef = useRef({ projectId: project?.id ?? null, epoch: 0 });
  clipboardProjectEpochRef.current = advanceCanvasProjectEpoch(
    clipboardProjectEpochRef.current,
    project?.id ?? null,
  );
  latestProjectRef.current = project;
  latestAppRef.current = app;
  const canvasSearchBlockedRef = useRef(false);
  canvasSearchBlockedRef.current = Boolean(
    !project || canvasSearchOpen || editing || connectDraft || contextMenu || pendingImpact || externalPaste || app.overlay,
  );
  const openCanvasSearchRef = useRef<() => void>(() => {});
  openCanvasSearchRef.current = () => {
    setCanvasSearchOpen(true);
    composition?.onSearchOpen?.();
  };
  const canvasPlatform = useMemo(() => detectPlatform(), []);
  // Keyed on the exact project fields canvasDeferredModelRevision reads
  // transitively (architecture + the four canvasWorkspace fields), not on
  // `project`: every edit replaces the project object, and this revision key
  // must not churn with it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const canvasModelRevision = useMemo(() => canvasDeferredModelRevision(project), [
    project?.architecture,
    project?.canvasWorkspace?.collapsedGroupIds,
    project?.canvasWorkspace?.groups,
    project?.canvasWorkspace?.layouts,
    project?.canvasWorkspace?.lockedObjectKeys,
  ]);
  const advanceCanvasFrameCallbackOwner = useCallback(() => {
    const next = canvasFrameCallbackOwnership.next(latestProjectRef.current?.id ?? null);
    setCanvasFrameCallbackState((current) => ({ ...current, owner: next }));
  }, [canvasFrameCallbackOwnership]);
  const cancelDeferredCanvasFrameNavigation = useCallback(() => {
    advanceCanvasFrameCallbackOwner();
    deferredCanvasFrameNavigation.cancel();
    setDeferredCanvasFrameToken(undefined);
  }, [advanceCanvasFrameCallbackOwner, deferredCanvasFrameNavigation]);
  const scheduleDeferredCanvasFrameNavigation = useCallback((
    projectId: string,
    action: DeferredCanvasFrameAction<CanvasSearchHit>,
  ) => {
    advanceCanvasFrameCallbackOwner();
    const token = deferredCanvasFrameNavigation.schedule(projectId, action);
    setDeferredCanvasFrameToken(token);
    return token;
  }, [advanceCanvasFrameCallbackOwner, deferredCanvasFrameNavigation]);
  const selection = selectionState.selection as ArchitectureSelection;
  const multi = selectionState.multi;
  const setSelection = (next: ArchitectureSelection) => {
    cancelDeferredCanvasFrameNavigation();
    setSelectionState((current) => activateRouteSelection(current, next));
  };
  const setMulti = (next: string[]) => {
    cancelDeferredCanvasFrameNavigation();
    setSelectionState((current) => ({ ...current, multi: [...new Set(next)], refs: [] }));
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useLayoutEffect(() => {
    canvasFrameCallbackOwnership.commit(canvasFrameCallbackOwner);
    return () => canvasFrameCallbackOwnership.release(canvasFrameCallbackOwner);
  }, [canvasFrameCallbackOwner, canvasFrameCallbackOwnership]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    return installCanvasSearchShortcutListener(document, {
      platform: canvasPlatform,
      isBlocked: () => canvasSearchBlockedRef.current,
      onOpen: () => openCanvasSearchRef.current(),
    });
  }, [canvasPlatform]);

  useLayoutEffect(() => {
    navigationController.syncProject(project?.id ?? null);
    cancelDeferredCanvasFrameNavigation();
  }, [cancelDeferredCanvasFrameNavigation, canvasModelRevision, navigationController, project?.id]);

  const projectId = project?.id ?? null;
  useEffect(() => {
    if (projectId === null) return;
    setCanvasPreferences(systemCanvasPreferences(projectId));
    setCollapsedGroupOverride(null);
    setCanvasSearchOpen(false);
  }, [projectId]);

  useEffect(() => {
    if (projectId === null || typeof window === "undefined") return;
    const id = projectId;
    const timer = window.setTimeout(() => {
      saveCanvasPreferences(window.localStorage, id, canvasPreferences);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [projectId, canvasPreferences]);

  useEffect(() => {
    if (!placement || typeof document === "undefined") return;
    const cancelPlacement = (event: KeyboardEvent) => {
      if (!shouldCancelCanvasPlacement(event.key, true)) return;
      event.preventDefault();
      setPlacement(null);
    };
    document.addEventListener("keydown", cancelPlacement);
    return () => document.removeEventListener("keydown", cancelPlacement);
  }, [placement]);

  const handleViewportChange = useCallback((viewport: Viewport) => {
    cancelDeferredCanvasFrameNavigation();
    setCanvasPreferences((current) => (
      current.viewport.x === viewport.x
      && current.viewport.y === viewport.y
      && current.viewport.k === viewport.k
        ? current
        : { ...current, viewport }
    ));
  }, [cancelDeferredCanvasFrameNavigation]);

  // A search hit of kind "element" or "flow" maps 1:1 onto
  // ArchitectureSelection's own discriminant, so its `kind`/`id` carry
  // straight across; switching to design mode is what makes the inspector
  // (which only renders there, see the mode==="design" branch below)
  // visible for it. Keyed on `app.pendingSelection` (the field), not `[]`:
  // this view fully unmounts/remounts on `app.view` switch (App.tsx's
  // `app.view === "x" && <View />` chain), so this still fires once on a
  // fresh navigation the same as a mount-only `[]` effect would -- but
  // keying on the field also fires it again when a hit is selected while
  // already sitting on Architecture (searching from inside the workspace
  // you're already on), which `[]` could never catch since nothing
  // remounts in that case. Not `[app]`, which would refire on every store
  // change (`app` is a fresh object every AppProvider render, see
  // store.tsx) -- `consumePendingSelection` reads a ref internally, so a
  // closure over an older `app` still reads the live value regardless. The
  // no-op branch below (`pending` null or a kind this view doesn't handle)
  // needs no extra guard: it simply sets nothing, so the second firing this
  // produces once `consumePendingSelection` clears the value back to null
  // is a stable no-op, not a loop (see store.tsx's own doc on
  // consumePendingSelection's read-and-clear semantics for why).
  useEffect(() => {
    const pending = app.consumePendingSelection();
    if (pending?.kind === "element" || pending?.kind === "flow") {
      setSelection({ kind: pending.kind, id: pending.id });
      setMode("design");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.pendingSelection]);

  const architecture: ArchitectureModel = useMemo(() => project ? systemCanvasArchitecture(project) : { elements: [], flows: [] }, [project]);
  const generated = useMemo(() => generateThreatsFromArchitecture(architecture), [architecture]);
  const messages = useMemo(() => validateArchitecture(architecture), [architecture]);
  const canvasWorkspace = useMemo(() => project ? readCanvasWorkspace(project) : undefined, [project]);
  const effectiveCollapsedGroupIds = collapsedGroupOverride ?? canvasWorkspace?.collapsedGroupIds ?? EMPTY_COLLAPSED_GROUPS;
  const presentationProject = useMemo(() => project && canvasWorkspace ? {
    ...project,
    canvasWorkspace: { ...canvasWorkspace, collapsedGroupIds: [...effectiveCollapsedGroupIds] },
  } : undefined, [canvasWorkspace, effectiveCollapsedGroupIds, project]);
  const resolvedGroups = useMemo(
    () => presentationProject ? resolveCanvasGroups(presentationProject) : undefined,
    [presentationProject],
  );
  const lockedObjectKeys = useMemo(() => project ? lockedSystemKeys(project) : new Set<string>(), [project]);
  const groupWarningCounts = useMemo(
    () => deriveGroupWarningCounts(resolvedGroups?.groups ?? [], architecture.flows, messages),
    [architecture.flows, messages, resolvedGroups],
  );
  // These derived hooks stay above the empty-project return so switching from
  // no project to an active project never changes the route's hook order.
  const threatIndex = useMemo(
    () => (project && overlay !== "none" ? buildThreatIndex(project, app.feasibilityMethod, lens) : null),
    [project, overlay, lens, app.feasibilityMethod],
  );
  const trace = useMemo(
    () => (traceTargetId ? traceToElement(architecture, traceTargetId) : null),
    [architecture, traceTargetId],
  );
  const { reading, mark: markReading, stored: readingStored } = useThreatReading(projectId, generated);
  const readCount = generated.filter(threat => isThreatRead(reading, threat)).length;
  const normalizedSearch = threatSearch.trim().toLowerCase();
  const filteredThreats = generated.filter((threat) =>
    (strideFilter === "all" || threat.stride === strideFilter)
    && (readingFilter === "all" || isThreatRead(reading, threat) === (readingFilter === "read"))
    && (!normalizedSearch || `${threat.title} ${threat.interaction.label} ${threat.ruleId}`.toLowerCase().includes(normalizedSearch)),
  );
  const selectedThreat = filteredThreats.find(threat => threat.id === selectedThreatId) ?? filteredThreats[0] ?? null;
  const importedByIdentity = useMemo<Map<string, ImportedArchitectureThreatRef[]>>(
    () => project ? importedArchitectureThreatsByIdentity(project) : new Map(),
    [project],
  );
  const generatedImportSummary = useMemo(() => {
    const states = new Map<string, ThreatImportState>();
    let newCount = 0;
    let updateCount = 0;
    for (const threat of generated) {
      const identity = generatedThreatIdentity(threat);
      const state = importStateFor(threat, importedByIdentity);
      states.set(identity, state);
      if (state.kind === "candidate") newCount++;
      else if (state.kind === "stale" || state.kind === "duplicate") updateCount++;
    }
    return { states, newCount, updateCount };
  }, [generated, importedByIdentity]);
  const canvasSearchHits = useMemo(
    () => project ? collectSystemCanvasHits(project, messages) : [],
    [messages, project],
  );

  if (!project) {
    return <EmptyState icon={<IconShield size={24} />} title="No project open" hint="Open a project to model its data-flow architecture." action={<Button variant="primary" onClick={() => app.setView("dashboard")}>Go to dashboard</Button>} />;
  }

  const effectiveItemId = targetItemId || project.items[0]?.id || "";
  const targetAssets = project.items.find((item) => item.id === effectiveItemId)?.assets ?? [];
  const effectiveTargetAsset = targetAssetId || targetAssets[0]?.id || "";
  const selectedImportState = selectedThreat ? importStateFor(selectedThreat, importedByIdentity) : { kind: "candidate", count: 0, versions: [] } satisfies ThreatImportState;
  const generatedStates = generatedImportSummary.states;
  const newFindingCount = generatedImportSummary.newCount;
  const updateFindingCount = generatedImportSummary.updateCount;

  const runCanvasCommandCore = createCanvasCommandRunner({
    executeCanvasCommand: (...args) => latestAppRef.current.executeCanvasCommand(...args),
    setPendingImpact,
    setSelectionState,
    toast: (...args) => latestAppRef.current.toast(...args),
  });
  const runCanvasCommand: typeof runCanvasCommandCore = (...args) => {
    cancelDeferredCanvasFrameNavigation();
    return runCanvasCommandCore(...args);
  };

  const beginClipboardOperation = () => {
    const operation = nextCanvasAsyncOperation(
      clipboardGenerationRef.current,
      project.id,
      clipboardProjectEpochRef.current.epoch,
    );
    clipboardGenerationRef.current = operation.generation;
    return operation;
  };

  const settleClipboardOperation = <T,>(pending: Promise<T>, operation: ReturnType<typeof beginClipboardOperation>) => (
    settleCanvasAsyncOperation(pending, operation, () => ({
      mounted: mountedRef.current,
      generation: clipboardGenerationRef.current,
      projectEpoch: clipboardProjectEpochRef.current.epoch,
      project: latestProjectRef.current,
    }))
  );

  const saveElement = (element: ArchElement): boolean => runCanvasCommand({ kind: "element.upsert", element }).status === "applied";

  const saveFlow = (flow: DataFlow): boolean => runCanvasCommand({ kind: "flow.upsert", flow }).status === "applied";

  const addStencilAt = (name: string, kind: ElementKind, position: CanvasPosition) => {
    const id = uid("elm");
    return runCanvasCommand({
      kind: "element.upsert",
      element: {
        id,
        name,
        kind,
        description: "",
        boundaries: [],
        position,
        security: { safetyCritical: /brak|steer|adas|airbag|bms|powertrain/i.test(name) },
      },
    });
  };

  const removeCanvasObjects = (objects: CanvasRouteObjectRef[]): CanvasCommandExecution | undefined => {
    const capabilities = canvasSelectionCapabilities(objects);
    if (!capabilities.remove) {
      app.toast("Every selected object must support removal.", "error");
      return undefined;
    }
    if (objects.length === 1 && objects[0].kind === "group") {
      const result = runCanvasCommand({ kind: "group.remove", id: objects[0].id });
      if (result.status === "applied") setCollapsedGroupOverride(null);
      return result;
    }
    const result = runCanvasCommand({ kind: "selection.remove", refs: routeObjectsToSystemRefs(objects) });
    if (result.status === "applied" && traceTargetId && objects.some((ref) => ref.kind === "element" && ref.id === traceTargetId)) {
      setTraceTargetId(null);
    }
    return result;
  };

  const editSelection = (currentSelection: Exclude<ArchitectureSelection, null>) => {
    if (currentSelection.kind === "element") {
      setEditing({ mode: "element", initial: architecture.elements.find((element) => element.id === currentSelection.id) });
    } else if (currentSelection.kind === "flow") {
      setEditing({ mode: "flow", initial: architecture.flows.find((flow) => flow.id === currentSelection.id) });
    } else {
      setSelection(currentSelection);
      setCanvasPreferences((current) => ({ ...current, inspectorOpen: true }));
    }
  };

  const positionsOf = (current: ArchitectureModel) => positionsFor(current);

  const addBoundary = () => {
    const existing = materializeRegions(
      resolveRegions(architecture.boundaries, architecture.elements, positionsOf(architecture), NODE_WIDTH, NODE_HEIGHT),
    );
    existing.push({
      id: uid("bnd"),
      name: `Trust zone ${existing.length + 1}`,
      x: 60, y: 60, width: 520, height: 340,
    });
    runCanvasCommand({ kind: "boundary.replace-all", boundaries: existing });
  };

  const renameBoundary = (id: string, name: string) => runCanvasCommand({ kind: "boundary.rename", id, name });

  const resizeBoundary = (id: string, axis: "width" | "height", delta: number) => {
    const command = keyboardBoundaryResizeCommand(architecture, id, axis, delta);
    if (!command) {
      app.toast("Trust boundary can no longer be resized in that direction.", "error");
      return;
    }
    runCanvasCommand(command);
  };

  const chooseThreat = (threat: GeneratedThreat) => {
    setSelectedThreatId(threat.id);
    setSelection(threat.interaction.flowId ? { kind: "flow", id: threat.interaction.flowId } : { kind: "element", id: threat.interaction.sourceId });
  };

  const focusReadingFilter = () => {
    readingControlsRef.current?.querySelector<HTMLSelectElement>("select")?.focus();
  };
  const readNext = () => {
    if (!selectedThreat) return;
    const nextReading = markReading(selectedThreat, true);
    const next = nextUnreadThreat(filteredThreats, nextReading, selectedThreat.id);
    if (next) chooseThreat(next);
    else if (readingFilter === "unread") focusReadingFilter();
  };
  const openAssessment = ({ itemId, assetId, threat }: ImportedArchitectureThreatRef) => {
    app.setPendingSelection({ kind: "threat", id: threat.id, label: threat.title, context: "From generated threat review", view: "tara", itemId, assetId, threatId: threat.id });
    app.setView("tara");
  };

  const insertThreat = (threat: GeneratedThreat) => {
    const importState = importStateFor(threat, importedByIdentity);
    if (importState.kind === "candidate" && !effectiveTargetAsset) return;
    if (importState.kind === "current") return;
    app.mutateProject((currentProject) => {
      syncArchitectureThreat(currentProject, threat, { itemId: effectiveItemId, assetId: effectiveTargetAsset });
    }, importState.kind === "candidate" ? "Insert architecture threat" : importState.kind === "duplicate" ? "Update and consolidate architecture threats" : "Update architecture threat");
    app.toast(importState.kind === "candidate" ? "Architecture threat added to the TARA analysis" : importState.kind === "duplicate" ? `${importState.count} imported copies updated and consolidated` : `Architecture threat updated to rule pack v${threat.rulePackVersion}`, "success");
  };

  const insertAll = () => {
    if (!effectiveTargetAsset) return;
    const pending = generated.filter((threat) => importStateFor(threat, importedByIdentity).kind === "candidate");
    if (!pending.length) { app.toast(updateFindingCount ? "No new findings to add; review the available rule-pack updates" : "All generated threats are already in the TARA analysis", "info"); return; }
    app.mutateProject((currentProject) => {
      const item = currentProject.items.find((entry) => entry.id === effectiveItemId);
      const asset = item?.assets.find((entry) => entry.id === effectiveTargetAsset);
      if (!asset) return;
      for (const threat of pending) {
        syncArchitectureThreat(currentProject, threat, { itemId: item!.id, assetId: asset.id });
      }
    }, "Insert all architecture threats");
    app.toast(`${pending.length} architecture threats added to the TARA analysis`, "success");
  };

  const validationErrors = messages.filter((message) => message.severity === "error").length;
  const validationWarnings = messages.filter((message) => message.severity === "warning").length;
  const validationLabel = canvasValidationLabel(validationErrors, validationWarnings);
  const canvasSelectionExists = (candidate: Exclude<ArchitectureSelection, null>) => {
    if (candidate.kind === "element") return architecture.elements.some((element) => element.id === candidate.id);
    if (candidate.kind === "flow") return architecture.flows.some((flow) => flow.id === candidate.id);
    if (candidate.kind === "group") return resolvedGroups?.groupById.has(candidate.id) ?? false;
    return resolveRegions(architecture.boundaries, architecture.elements, positionsOf(architecture), NODE_WIDTH, NODE_HEIGHT)
      .some((boundary) => boundary.id === candidate.id);
  };
  const selectedObjects = selectedCanvasObjects(selectionState).filter(canvasSelectionExists);
  const selectedCount = selectedObjects.length;
  const presentationSelection = (): CanvasCommandSelection => {
    if (selectedObjects.length > 1 && selectedObjects.every(({ kind }) => kind === "element")) {
      return { kind: "elements", ids: selectedObjects.map(({ id }) => id) };
    }
    if (selection && canvasSelectionExists(selection)) return { ...selection };
    const fallback = selectedObjects[0];
    return fallback ? { ...fallback } : null;
  };
  const currentPresentation = (): CanvasPresentationState => captureCanvasPresentation({
    lens: canvasPreferences.lens,
    viewport: canvasPreferences.viewport,
    layers: canvasPreferences.layers,
    overlay,
    overlayLens: lens,
    collapsedGroupIds: effectiveCollapsedGroupIds,
    selection: presentationSelection(),
  });
  const sanitizeNavigationSelection = (next: CanvasCommandSelection): CanvasCommandSelection => {
    if (!next) return null;
    if (next.kind === "elements") {
      const ids = next.ids.filter((id) => canvasSelectionExists({ kind: "element", id }));
      return ids.length ? { kind: "elements", ids } : null;
    }
    return canvasSelectionExists(next) ? next : null;
  };
  const applyPresentation = (next: CanvasPresentationState, source: CanvasNavigationSource) => {
    const validGroupIds = new Set(resolvedGroups?.groups.map(({ id }) => id) ?? []);
    const sanitized = captureCanvasPresentation({
      ...next,
      lens: next.lens === "system" ? next.lens : "system",
      collapsedGroupIds: next.collapsedGroupIds.filter((id) => validGroupIds.has(id)),
      selection: sanitizeNavigationSelection(next.selection),
    });
    setCanvasPreferences((current) => ({
      ...current,
      lens: sanitized.lens,
      viewport: sanitized.viewport,
      layers: sanitized.layers,
      inspectorOpen: sanitized.selection ? true : current.inspectorOpen,
    }));
    setOverlay(sanitized.overlay);
    setLens(sanitized.overlayLens);
    setCollapsedGroupOverride(sanitized.collapsedGroupIds);
    setSelectionState(selectionStateForCommandResult(sanitized.selection));
    if (sanitized.selection) setMode("design");
    composition?.onPresentationApplied?.(sanitized, source);
  };
  const recordNavigationStart = (snapshot = currentPresentation()) => {
    cancelDeferredCanvasFrameNavigation();
    navigationController.recordStart(snapshot);
  };
  const navigateTo = (
    next: CanvasPresentationState,
    source: Exclude<CanvasNavigationSource, "back" | "forward">,
    previous = currentPresentation(),
  ) => {
    cancelDeferredCanvasFrameNavigation();
    navigationController.navigate(next, source, previous);
  };
  const goBack = () => {
    cancelDeferredCanvasFrameNavigation();
    navigationController.back();
  };
  const goForward = () => {
    cancelDeferredCanvasFrameNavigation();
    navigationController.forward();
  };
  const savedViews = canvasWorkspace?.savedViews ?? [];
  const activeSavedView = savedViews.find((view) => canvasSavedViewMatchesPresentation(project, view, currentPresentation()));
  const removeSelection = (currentSelection: Exclude<ArchitectureSelection, null>) => {
    removeCanvasObjects(routeActionObjects(selectedObjects, currentSelection));
  };
  const saveLabel = app.saveState === "saving"
    ? "Saving…"
    : app.saveState === "error"
      ? "Save failed"
      : app.saveState === "saved"
        ? "All changes saved"
        : "Ready";

  const selectCanvasObjects = (refs: ArchitectureObjectRef[]) => {
    cancelDeferredCanvasFrameNavigation();
    setSelectionState(routeSelectionStateFromRefs(
      refs.map((ref) => ({ kind: ref.kind, id: ref.id } satisfies CanvasRouteObjectRef)),
    ));
    composition?.onSelectionApplied?.(refs);
  };

  const clipboardObjects = (objects: readonly CanvasRouteObjectRef[]): CanvasRouteObjectRef[] => {
    const expanded = objects.flatMap((object) => {
      if (object.kind !== "group") return [object];
      return (resolvedGroups?.groupById.get(object.id)?.memberIds ?? [])
        .map((id) => ({ kind: "element" as const, id }));
    });
    return [...new Map(expanded.map((ref) => [canvasObjectKey(ref), ref])).values()];
  };

  const copyCanvasObjects = async (objects: CanvasRouteObjectRef[]) => {
    if (!canvasSelectionCapabilities(objects).copy) {
      app.toast("Every selected object must support copy.", "error");
      return;
    }
    const refs = routeObjectsToSystemRefs(clipboardObjects(objects));
    const payload = copySystemSelection(project, refs);
    const operation = beginClipboardOperation();
    const completion = await settleClipboardOperation(clipboard.copy(payload), operation);
    if (!completion) return;
    latestAppRef.current.toast(
      completion.value.native ? "Canvas selection copied" : "Canvas selection copied in TARA Canvas; system clipboard unavailable",
      "success",
    );
  };

  const duplicateCanvasObjects = (objects: CanvasRouteObjectRef[], anchor?: CanvasPosition) => {
    if (!canvasSelectionCapabilities(objects).copy) {
      app.toast("Every selected object must support duplicate.", "error");
      return undefined;
    }
    const payload = copySystemSelection(project, routeObjectsToSystemRefs(clipboardObjects(objects)));
    const command = materializeCanvasPaste(project, payload, anchor ?? payload.origin, uid);
    return runCanvasCommand(command);
  };

  const pasteCanvasObjects = async (position: CanvasPosition) => {
    const operation = beginClipboardOperation();
    const completion = await settleClipboardOperation(clipboard.read(), operation);
    if (!completion) return;
    const read = completion.value;
    if (read.kind === "external") {
      setExternalPaste(read);
      return;
    }
    if (read.kind === "invalid") {
      latestAppRef.current.toast(read.reason, "error");
      return;
    }
    setExternalPaste(null);
    const command = materializeCanvasPaste(completion.project, read.payload, position, uid);
    runCanvasCommand(command);
  };

  const routeLockKeys = (objects: readonly CanvasRouteObjectRef[]) => expandCanvasLockKeys(
    objects.flatMap((object) => {
      if (object.kind === "element") return [`architectureElement:${object.id}`];
      if (object.kind === "boundary") return [`trustBoundary:${object.id}`];
      if (object.kind === "group") return [`group:${object.id}`];
      return [];
    }),
    readCanvasWorkspace(project).groups,
  );

  const clearCommandCollapsedOverride = () => {
    setCollapsedGroupOverride(null);
    composition?.onCollapsedOverrideCleared?.();
  };

  const handleCanvasCommand = (command: SystemCanvasCommand) => {
    if (selectedObjects.length > 0 && (command.kind === "selection.remove" || command.kind === "group.remove" || command.kind === "position.lock")) {
      const routed = routeSelectionCommand(command, selectedObjects, routeLockKeys(selectedObjects), lockedObjectKeys);
      if (routed.status === "rejected") {
        app.toast(routed.reason, "error");
        return;
      }
      const result = runCanvasCommand(routed.command);
      if (result.status === "applied" && command.kind === "group.remove") {
        clearCommandCollapsedOverride();
      }
      if (result.status === "applied" && command.kind === "selection.remove" && traceTargetId
        && selectedObjects.some((ref) => ref.kind === "element" && ref.id === traceTargetId)) {
        setTraceTargetId(null);
      }
      return;
    }
    const result = runCanvasCommand(command);
    if (result.status === "applied" && (command.kind === "group.remove" || command.kind === "group.collapse")) {
      clearCommandCollapsedOverride();
    }
  };

  const handleCanvasShortcut = (action: CanvasShortcutAction) => {
    if (action.kind === "ungroup") {
      handleCanvasCommand({ kind: "group.remove", id: action.groupId });
      return;
    }
    const actionSelection = action.kind === "copy" || action.kind === "duplicate" ? action.selection : null;
    const objects = selectedObjects.length > 0 ? selectedObjects : [
      ...(actionSelection ? [{ kind: actionSelection.kind, id: actionSelection.id } satisfies CanvasRouteObjectRef] : []),
      ...action.elementIds.map((id) => ({ kind: "element" as const, id })),
    ];
    if (action.kind === "copy") { void copyCanvasObjects(objects); return; }
    if (action.kind === "duplicate") { duplicateCanvasObjects(objects); return; }
    if (action.kind === "group") {
      groupCanvasObjects(objects);
      return;
    }
  };

  function groupCanvasObjects(objects: readonly CanvasRouteObjectRef[]): CanvasCommandExecution | undefined {
    const routed = canvasGroupCommand(objects, resolvedGroups?.groups.length ?? 0, uid("grp"));
    if (routed.status === "rejected") {
      app.toast(routed.reason, "error");
      return undefined;
    }
    return runCanvasCommand(routed.command);
  }

  const handleCanvasRequest = (request: CanvasUiRequest) => dispatchArchitectureCanvasRequest(request, {
    architecture,
    placement,
    addStencilAt,
    setPlacement,
    setEditing,
    editSelection,
    setConnectDraft,
    setContextMenu,
    pasteCanvasObjects,
    toast: (message, kind) => latestAppRef.current.toast(message, kind),
  });

  const compatibleConnectionTargets: CanvasObjectTarget[] = canvasConnectionCandidates(architecture, connectDraft?.sourceId)
    .map((element) => ({
      ref: { kind: "architectureElement", id: element.id },
      label: element.name,
      kindLabel: KIND_LABELS[element.kind],
      description: element.description || undefined,
    }));
  const compatibleTargetIds = new Set(architecture.elements
    .filter((element) => element.kind !== "trustBoundary")
    .map(({ id }) => id));
  const compatibleSourceIds = new Set(architecture.elements
    .filter((element) => element.kind !== "trustBoundary")
    .map(({ id }) => id));

  const selectCanvasSearchHit = (hit: CanvasSearchHit) => {
    cancelDeferredCanvasFrameNavigation();
    const previous = currentPresentation();
    const target = canvasSearchNavigation(previous, hit, resolvedGroups, canvasFrameSize, architecture);
    if (!target) {
      scheduleDeferredCanvasFrameNavigation(project.id, { kind: "search", hit });
      setCanvasSearchOpen(false);
      return;
    }
    setMode(target.mode);
    navigateTo(target.presentation, "search", previous);
    setCanvasSearchOpen(false);
  };
  const applySavedView = (id: string) => {
    const view = savedViews.find((candidate) => candidate.id === id && candidate.lens === "system");
    if (!view) return;
    const previous = currentPresentation();
    navigateTo(presentationFromCanvasSavedView(view, previous), "saved-view", previous);
  };
  const createSavedView = (name: string) => {
    const id = uid("view");
    const snapshot = currentPresentation();
    app.updateCanvasSavedViews((views) => {
      const created = captureCanvasSavedView(project, id, name, snapshot);
      return created ? [...views, created] : views;
    });
  };
  const updateSavedView = (id: string) => {
    const snapshot = currentPresentation();
    app.updateCanvasSavedViews((views) => views.map((view) => {
      if (view.id !== id) return view;
      return captureCanvasSavedView(project, view.id, view.name, snapshot) ?? view;
    }));
  };
  const renameSavedView = (id: string, name: string) => {
    const normalized = name.trim();
    app.updateCanvasSavedViews((views) => views.map((view) => (
      view.id === id && normalized ? { ...view, name: normalized } : view
    )));
  };
  const duplicateSavedView = (id: string, name: string) => {
    const duplicateId = uid("view");
    const normalized = name.trim();
    app.updateCanvasSavedViews((views) => {
      const source = views.find((view) => view.id === id);
      return source && normalized ? [...views, structuredClone({ ...source, id: duplicateId, name: normalized })] : views;
    });
  };
  const removeSavedView = (id: string) => {
    app.updateCanvasSavedViews((views) => views.filter((view) => view.id !== id));
  };
  const fitCanvasModel = () => {
    cancelDeferredCanvasFrameNavigation();
    const previous = currentPresentation();
    const bounds = canvasModelFitBounds(architecture, resolvedGroups, previous.layers);
    if (!bounds) return;
    const measured = Number.isFinite(canvasFrameSize.width)
      && Number.isFinite(canvasFrameSize.height)
      && canvasFrameSize.width > 0
      && canvasFrameSize.height > 0;
    if (!measured) {
      scheduleDeferredCanvasFrameNavigation(project.id, { kind: "fit" });
      return;
    }
    const viewport = fitViewportIfPossible(bounds, canvasFrameSize, 56, previous.viewport);
    if (!viewport) return;
    navigateTo(captureCanvasPresentation({
      ...previous,
      viewport,
    }), "fit", previous);
  };

  const handleCanvasFrameSizeChange = (size: { width: number; height: number }) => {
    if (!mountedRef.current || !canvasFrameCallbackOwnership.owns(canvasFrameCallbackOwner)) return;
    if (latestProjectRef.current?.id !== project.id) return;
    const measured = Number.isFinite(size.width)
      && Number.isFinite(size.height)
      && size.width > 0
      && size.height > 0;
    const pending = measured && deferredCanvasFrameToken
      ? deferredCanvasFrameNavigation.take(deferredCanvasFrameToken)
      : undefined;
    if (measured && deferredCanvasFrameNavigation.peek()) return;
    if (pending) advanceCanvasFrameCallbackOwner();
    setCanvasFrameSize((current) => retainCanvasFrameSize(current, size));
    if (!pending) return;
    setDeferredCanvasFrameToken((current) => (
      current?.projectId === pending.projectId && current.generation === pending.generation
        ? undefined
        : current
    ));
    const previous = currentPresentation();
    if (pending.kind === "search") {
      const target = canvasSearchNavigation(previous, pending.hit, resolvedGroups, size, architecture);
      if (!target) return;
      setMode(target.mode);
      navigateTo(target.presentation, "search", previous);
      return;
    }
    const bounds = canvasModelFitBounds(architecture, resolvedGroups, previous.layers);
    if (!bounds) return;
    const viewport = fitViewportIfPossible(bounds, size, 56, previous.viewport);
    if (!viewport) return;
    navigateTo(captureCanvasPresentation({
      ...previous,
      viewport,
    }), "fit", previous);
  };

  const contextObjects = contextMenu?.selection
    ? routeActionObjects(selectedObjects, contextMenu.selection)
    : [];
  const contextCapabilities = canvasSelectionCapabilities(contextObjects);
  const contextMenuItems: CanvasContextMenuItem[] = contextMenu?.selection ? [
    {
      id: "edit",
      label: contextMenu.selection.kind === "boundary" ? "Rename" : "Edit",
      icon: <IconEdit size={14} />,
      disabled: contextObjects.length !== 1,
      disabledReason: "Available for one object at a time.",
      onSelect: () => editSelection(contextMenu.selection!),
    },
    ...(contextMenu.selection.kind === "element" && compatibleSourceIds.has(contextMenu.selection.id) ? [{
      id: "connect",
      label: "Connect to…",
      icon: <IconFlow size={14} />,
      onSelect: () => setConnectDraft({ sourceId: contextMenu.selection!.id }),
    }] : []),
    {
      id: "copy",
      label: "Copy",
      icon: <IconCopy size={14} />,
      shortcut: "⌘C",
      disabled: !contextCapabilities.copy,
      disabledReason: "Copy supports elements, flows, and visual groups only.",
      onSelect: () => { void copyCanvasObjects(contextObjects); },
    },
    {
      id: "duplicate",
      label: "Duplicate",
      icon: <IconCopy size={14} />,
      shortcut: "⌘D",
      disabled: !contextCapabilities.copy,
      disabledReason: "Duplicate supports elements, flows, and visual groups only.",
      onSelect: () => duplicateCanvasObjects(contextObjects, contextMenu.world)?.status !== "rejected",
    },
    {
      id: "group",
      label: "Group",
      icon: <IconCopy size={14} />,
      shortcut: "⌘G",
      disabled: !contextCapabilities.group,
      disabledReason: canvasGroupDisabledReason(contextObjects),
      onSelect: () => groupCanvasObjects(contextObjects)?.status !== "rejected",
    },
    {
      id: "lock",
      label: "Toggle position lock",
      icon: <IconLock size={14} />,
      shortcut: "L",
      disabled: !contextCapabilities.lock,
      disabledReason: "Data flows cannot be position locked.",
      onSelect: () => {
        const keys = routeLockKeys(contextObjects);
        return runCanvasCommand({ kind: "position.lock", keys, locked: !keys.every((key) => lockedObjectKeys.has(key)) }).status !== "rejected";
      },
    },
    ...(contextMenu.selection.kind === "group" ? [{
      id: "collapse",
      label: resolvedGroups?.groupById.get(contextMenu.selection.id)?.collapsed ? "Expand group" : "Collapse group",
      onSelect: () => {
        const result = runCanvasCommand({
          kind: "group.collapse",
          id: contextMenu.selection!.id,
          collapsed: !(resolvedGroups?.groupById.get(contextMenu.selection!.id)?.collapsed ?? false),
        });
        if (result.status === "applied") setCollapsedGroupOverride(null);
        return result.status !== "rejected";
      },
    }] : []),
    {
      id: "remove",
      label: contextMenu.selection.kind === "group" ? "Ungroup" : "Remove",
      icon: <IconTrash size={14} />,
      shortcut: "Delete",
      danger: true,
      disabled: !contextCapabilities.remove,
      disabledReason: "Every selected object must support removal.",
      onSelect: () => removeCanvasObjects(contextObjects)?.status !== "rejected",
    },
  ] : [
    { id: "add", label: "Add object", icon: <IconPlus size={14} />, shortcut: "A", onSelect: () => setEditing({ mode: "element", position: contextMenu?.world }) },
    { id: "paste", label: "Paste", icon: <IconCopy size={14} />, shortcut: "⌘V", onSelect: () => { if (contextMenu) void pasteCanvasObjects(contextMenu.world); } },
    {
      id: "select-all",
      label: "Select all",
      shortcut: "⌘A",
      onSelect: () => selectCanvasObjects(visibleSelectableRefs(architecture, resolvedGroups, lockedObjectKeys).filter((ref) => {
        if (ref.kind === "element") return canvasPreferences.layers.elements;
        if (ref.kind === "flow") return canvasPreferences.layers.flows;
        if (ref.kind === "boundary") return canvasPreferences.layers.trustBoundaries;
        return canvasPreferences.layers.analystGroups;
      })),
    },
    { id: "fit-model", label: "Fit model", shortcut: "Shift+F", onSelect: fitCanvasModel },
  ];

  const shortcutsEnabled = canvasRouteShortcutsEnabled({
    modal: Boolean(editing),
    placement: Boolean(placement),
    picker: Boolean(connectDraft),
    menu: Boolean(contextMenu),
    impact: Boolean(pendingImpact),
    paste: Boolean(externalPaste),
    appOverlay: Boolean(app.overlay || canvasSearchOpen),
  });

  const updateCanvasPreferences = (patch: Partial<CanvasWorkspacePreferences>) => {
    if (patch.layers) cancelDeferredCanvasFrameNavigation();
    setCanvasPreferences((current) => ({ ...current, ...patch }));
  };

  const compactCanvas = () => typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches;

  const toggleCanvasInspector = () => {
    setCanvasPreferences((current) => {
      const inspectorOpen = !current.inspectorOpen;
      return {
        ...current,
        inspectorOpen,
        railOpen: inspectorOpen && compactCanvas() ? false : current.railOpen,
      };
    });
  };

  const openCanvasRail = (railTab: CanvasRailTab) => {
    setCanvasPreferences((current) => ({
      ...current,
      railTab,
      railOpen: true,
      inspectorOpen: compactCanvas() ? false : current.inspectorOpen,
    }));
  };

  const toggleCanvasRail = () => {
    setCanvasPreferences((current) => {
      const railOpen = !current.railOpen;
      return {
        ...current,
        railOpen,
        inspectorOpen: railOpen && compactCanvas() ? false : current.inspectorOpen,
      };
    });
  };

  const undoCanvasChange = () => {
    cancelDeferredCanvasFrameNavigation();
    const label = app.undo();
    if (label) app.toast(`Undid ${label}`, "info");
  };

  const redoCanvasChange = () => {
    cancelDeferredCanvasFrameNavigation();
    const label = app.redo();
    if (label) app.toast(`Redid ${label}`, "info");
  };

  const railContent = canvasPreferences.railTab === "add" ? (
    <div className="tara-canvas-add-panel">
      {placement ? (
        <div className="tara-canvas-placement" role="status">
          <span>Place <b>{placement.name}</b> on the canvas</span>
          <Button size="sm" variant="ghost" onClick={() => setPlacement(null)}>Cancel</Button>
        </div>
      ) : null}
      <div className="tara-canvas-rail-actions">
        <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => { setPlacement(null); setEditing({ mode: "flow" }); }}>Data flow</Button>
        <Button variant="subtle" size="sm" icon={<IconPlus size={14} />} onClick={() => { setPlacement(null); setEditing({ mode: "element" }); }}>Custom object</Button>
        <Button variant="subtle" size="sm" icon={<IconShield size={14} />} onClick={() => { setPlacement(null); addBoundary(); }}>Trust zone</Button>
      </div>
      <StencilPalette architecture={architecture} onChoose={(name, kind) => setPlacement({ name, kind })} />
    </div>
  ) : canvasPreferences.railTab === "outline" ? (
    <div className="tara-canvas-outline">
      <section>
        <span>Elements · {architecture.elements.length}</span>
        {architecture.elements.map((element) => (
          <button key={element.id} type="button" className={selection?.kind === "element" && selection.id === element.id ? "active" : ""} aria-pressed={selection?.kind === "element" && selection.id === element.id} onClick={() => setSelection({ kind: "element", id: element.id })}>
            <ArchitectureElementIcon name={element.name} kind={element.kind} size={15} /><span><b>{element.name}</b><small>{KIND_LABELS[element.kind]}</small></span>
          </button>
        ))}
      </section>
      <section>
        <span>Flows · {architecture.flows.length}</span>
        {architecture.flows.map((flow) => (
          <button key={flow.id} type="button" className={selection?.kind === "flow" && selection.id === flow.id ? "active" : ""} aria-pressed={selection?.kind === "flow" && selection.id === flow.id} onClick={() => setSelection({ kind: "flow", id: flow.id })}>
            <IconFlow size={15} /><span><b>{flow.name || flow.protocol || "Data flow"}</b><small>{flow.protocol || "Data"}</small></span>
          </button>
        ))}
      </section>
      <section>
        <span>Visual groups · {resolvedGroups?.groups.length ?? 0}</span>
        {(resolvedGroups?.groups ?? []).map((group) => (
          <button key={group.id} type="button" className={selection?.kind === "group" && selection.id === group.id ? "active" : ""} aria-pressed={selection?.kind === "group" && selection.id === group.id} onClick={() => setSelection({ kind: "group", id: group.id })}>
            <IconCopy size={15} /><span><b>{group.name}</b><small>{group.memberIds.length} elements · {group.collapsed ? "Collapsed" : "Expanded"}</small></span>
          </button>
        ))}
      </section>
    </div>
  ) : canvasPreferences.railTab === "savedViews" ? (
    <CanvasSavedViewsPanel
      views={savedViews}
      availableLenses={SYSTEM_LENSES}
      currentViewId={activeSavedView?.id}
      onCreate={createSavedView}
      onApply={applySavedView}
      onUpdate={updateSavedView}
      onRename={renameSavedView}
      onDuplicate={duplicateSavedView}
      onRemove={removeSavedView}
    />
  ) : (
    <div className="tara-canvas-layers-panel">
      <section><span>Diagram overlay</span><OverlayControls
        overlay={overlay}
        lens={lens}
        onOverlay={(next) => { cancelDeferredCanvasFrameNavigation(); setOverlay(next); }}
        onLens={(next) => { cancelDeferredCanvasFrameNavigation(); setLens(next); }}
      /></section>
      <section><span>Navigation</span><Toggle checked={canvasPreferences.minimapOpen} onChange={(minimapOpen) => updateCanvasPreferences({ minimapOpen })} label="Canvas minimap" /></section>
      <section><span>ISO/SAE 21434 completeness</span>{canvasPreferences.layers.warnings ? <ModelMessages messages={messages} onSelect={setSelection} /> : <small>Warning markers and messages are hidden.</small>}</section>
    </div>
  );

  const designContent = (
    <ArchitectureDesignCanvas
      projectId={project.id}
      architecture={architecture}
      selection={selection}
      multi={multi}
      selectionRefs={selectedObjects}
      onSelect={setSelection}
      onCommand={handleCanvasCommand}
      onRequest={handleCanvasRequest}
      onShortcutAction={handleCanvasShortcut}
      onSelectAll={selectCanvasObjects}
      onStencilDrop={(stencil, position) => {
        const result = addStencilAt(stencil.name, stencil.kind, position);
        if (result.status === "applied") setPlacement(null);
      }}
      activePlacement={Boolean(placement)}
      onMulti={setMulti}
      resolvedGroups={resolvedGroups}
      lockedObjectKeys={lockedObjectKeys}
      compatibleTargetIds={compatibleTargetIds}
      compatibleSourceIds={compatibleSourceIds}
      groupWarningCounts={canvasPreferences.layers.warnings ? groupWarningCounts : undefined}
      shortcutsEnabled={shortcutsEnabled}
      overlay={overlay}
      threatIndex={threatIndex}
      trace={trace}
      messages={messages}
      initialViewport={canvasPreferences.viewport}
      viewport={canvasPreferences.viewport}
      layers={canvasPreferences.layers}
      showMinimap={canvasPreferences.minimapOpen}
      onViewportChange={handleViewportChange}
      onFrameSizeChange={handleCanvasFrameSizeChange}
      onMinimapNavigationStart={recordNavigationStart}
      onFitNavigationStart={recordNavigationStart}
    />
  );

  const analyzeContent = (
    <div className="architecture-analysis-workbench tara-canvas-analysis-content">
      <section className="architecture-analysis-canvas">
        <div className="architecture-analysis-canvas-head"><div><b>Interaction focus</b><span>{selectedThreat?.interaction.label ?? "Select a threat below"}</span></div><div className="architecture-legend"><span><i className="legend-source" /> Involved</span><span><i className="legend-flow" /> Threatened flow</span></div></div>
        <ArchitectureAnalyzeCanvas
          architecture={architecture}
          selection={selection}
          selectionRefs={selectedObjects}
          selectedThreat={selectedThreat}
          onSelect={setSelection}
          overlay={overlay}
          threatIndex={threatIndex}
          trace={trace}
          resolvedGroups={resolvedGroups}
          groupWarningCounts={canvasPreferences.layers.warnings ? groupWarningCounts : undefined}
          viewport={canvasPreferences.viewport}
          layers={canvasPreferences.layers}
          showMinimap={canvasPreferences.minimapOpen}
          onViewportChange={handleViewportChange}
          onFrameSizeChange={handleCanvasFrameSizeChange}
          onMinimapNavigationStart={recordNavigationStart}
          onFitNavigationStart={recordNavigationStart}
        />
      </section>
      <section className="threat-review-list">
        <div className="threat-review-toolbar">
          <div><b>Generated threat review</b><span>{filteredThreats.length} of {generated.length} findings · {newFindingCount} new{updateFindingCount ? ` · ${updateFindingCount} update${updateFindingCount === 1 ? "" : "s"}` : ""}</span></div>
          <label className="architecture-search"><IconSearch size={14} /><input aria-label="Search generated threats" value={threatSearch} onChange={(event) => setThreatSearch(event.target.value)} placeholder="Search threats…" /></label>
          <Select value={strideFilter} onChange={(event) => setStrideFilter(event.target.value as "all" | StrideCat)} options={STRIDE_OPTIONS} aria-label="Filter generated threats by STRIDE" />
        </div>
        <div className="threat-reading-summary" ref={readingControlsRef}>
          <span role="status">{readCount} read · {generated.length - readCount} unread</span>
          <Select aria-label="Filter threats by reading state" value={readingFilter} onChange={event => setReadingFilter(event.target.value as "all" | "unread" | "read")}
            options={[{ value: "all", label: "All findings" }, { value: "unread", label: "Unread" }, { value: "read", label: "Read" }]} />
          <span>{readingStored ? "Reading progress is saved on this device. Read does not mean assessed or approved." : "Storage unavailable: reading progress lasts for this session only."}</span>
        </div>
        <div className="threat-review-target">
          <Field label="Insert into item"><Select value={effectiveItemId} onChange={(event) => { setTargetItemId(event.target.value); setTargetAssetId(""); }} options={project.items.map((item) => ({ value: item.id, label: item.name }))} /></Field>
          <Field label="Insert into asset"><Select value={effectiveTargetAsset} onChange={(event) => setTargetAssetId(event.target.value)} options={targetAssets.map((asset) => ({ value: asset.id, label: asset.name }))} /></Field>
          <Button size="sm" variant="accent" icon={<IconPlus size={14} />} onClick={insertAll} disabled={!effectiveTargetAsset || newFindingCount === 0}>Add all new</Button>
        </div>
        {filteredThreats.length ? (
          <div className="threat-review-table-wrap">
            <table className="threat-review-table">
              <thead><tr><th>Threat</th><th>Category</th><th>Interaction</th><th>Priority</th><th>Status</th><th>Reading</th></tr></thead>
              <tbody>
                {filteredThreats.map((threat) => {
                  const active = selectedThreat?.id === threat.id;
                  const importState = generatedStates.get(generatedThreatIdentity(threat)) ?? { kind: "candidate", count: 0, versions: [] } satisfies ThreatImportState;
                  return (
                    <tr key={threat.id} className={active ? "active" : ""}>
                      <td><button type="button" aria-current={active ? "true" : undefined} onClick={() => chooseThreat(threat)}><b>{threat.title}</b><code>{threat.ruleId}</code></button></td>
                      <td><StridePill stride={threat.stride} /></td>
                      <td>{threat.interaction.label}</td>
                      <td><RiskPill value={PRIORITY_RV[threat.priority]} /></td>
                      <td>{importState.kind === "current" ? <Pill tone="success">In TARA</Pill> : importState.kind === "duplicate" ? <Pill tone="danger">{importState.count} copies</Pill> : importState.kind === "stale" ? <Pill tone="warn">Update v{importState.versions[0] ?? "?"}</Pill> : <Pill tone="warn">Candidate</Pill>}</td>
                      <td><span className={isThreatRead(reading, threat) ? "muted" : "text-accent"}>{isThreatRead(reading, threat) ? "Read" : "Unread"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <div className="threat-review-empty"><IconSearch size={22} /><b>No matching threats</b><span>{generated.length ? "Adjust the reading, STRIDE or text filter." : "Add elements and connected flows in Design to generate candidate threats."}</span>
          {generated.length > 0 && <Button variant="subtle" size="sm" onClick={() => { setReadingFilter("all"); setStrideFilter("all"); setThreatSearch(""); }}>Clear threat filters</Button>}</div>}
      </section>
    </div>
  );

  return (
    <div className="architecture-page tara-canvas-page">
      <CanvasNavigationPortsCommit
        portsRef={navigationPortsRef}
        current={currentPresentation}
        apply={applyPresentation}
      />
      <RouteWorkspace
        lensPanel={{ id: lensPanelId, active: canvasPreferences.lens }}
        canvasPanel={{ id: modePanelId, active: mode }}
        focusMode={focusMode}
        inspectorOpen={canvasPreferences.inspectorOpen}
        onExitFocus={() => setFocusMode(false)}
        onToggleInspector={toggleCanvasInspector}
        commandBar={(
          <CanvasCommandBar
            panelId={lensPanelId}
            lens={canvasPreferences.lens}
            availableLenses={SYSTEM_LENSES}
            canUndo={app.canUndo}
            canRedo={app.canRedo}
            canNavigateBack={navigationController.canBack()}
            canNavigateForward={navigationController.canForward()}
            validationCount={messages.length}
            focusMode={focusMode}
            inspectorOpen={canvasPreferences.inspectorOpen}
            savedViews={savedViews}
            onLensChange={(nextLens) => updateCanvasPreferences({ lens: nextLens })}
            onUndo={undoCanvasChange}
            onRedo={redoCanvasChange}
            onNavigateBack={goBack}
            onNavigateForward={goForward}
            onSearch={() => openCanvasSearchRef.current()}
            onToggleFocus={() => setFocusMode((current) => !current)}
            onToggleInspector={toggleCanvasInspector}
            onApplySavedView={applySavedView}
            actions={(
              <div className="row gap-8">
                <div className="tara-canvas-mode-tabs" role="tablist" aria-label="System lens mode" {...modeNavigation.listProps}>
                  <button type="button" role="tab" id={tabButtonId(modePanelId, "design")} aria-controls={modePanelId} {...modeNavigation.buttonProps("design")} aria-selected={mode === "design"} className={mode === "design" ? "active" : ""} onClick={() => { cancelDeferredCanvasFrameNavigation(); setMode("design"); }}><IconFlow size={14} /> Design <span>{architecture.elements.length}</span></button>
                  <button type="button" role="tab" id={tabButtonId(modePanelId, "analyze")} aria-controls={modePanelId} {...modeNavigation.buttonProps("analyze")} aria-selected={mode === "analyze"} className={mode === "analyze" ? "active" : ""} onClick={() => { cancelDeferredCanvasFrameNavigation(); setMode("analyze"); }}><IconSearch size={14} /> Analyze <span>{generated.length}</span></button>
                </div>
                {mode === "analyze" ? <button type="button" className="tara-canvas-mode-reset" onClick={() => setSelectedThreatId(null)} aria-label="Reset threat focus" title="Reset threat focus"><IconRefresh size={14} /></button> : null}
                {mode === "design" && architecture.elements.length > 0 ? (
                  <Button size="sm" variant="subtle" icon={<IconPlus size={14} />} onClick={() => setDraftDialogOpen(true)}>Draft assets…</Button>
                ) : null}
              </div>
            )}
          />
        )}
        rail={(
          <CanvasRail
            activeTab={canvasPreferences.railTab}
            open={canvasPreferences.railOpen}
            availableTabs={SYSTEM_RAIL_TABS}
            onTabChange={openCanvasRail}
            onToggle={toggleCanvasRail}
            layers={canvasPreferences.layers}
            onLayers={(layers) => updateCanvasPreferences({ layers })}
          >
            {railContent}
          </CanvasRail>
        )}
        canvas={mode === "design" ? designContent : analyzeContent}
        inspector={mode === "design"
          ? <SelectionInspector architecture={architecture} selection={selection} onEdit={editSelection} onDelete={removeSelection} onRenameBoundary={renameBoundary} onDeleteBoundary={(id) => handleCanvasCommand({ kind: "selection.remove", refs: [{ kind: "trustBoundary", id }] })} onResizeBoundary={resizeBoundary} trace={trace} onTrace={setTraceTargetId} resolvedGroups={resolvedGroups} groupWarningCounts={canvasPreferences.layers.warnings ? groupWarningCounts : undefined} lockedObjectKeys={lockedObjectKeys} onGroupCommand={handleCanvasCommand} />
          : <ThreatInspector threat={selectedThreat} importState={selectedImportState} canInsert={Boolean(effectiveTargetAsset)} onInsert={insertThreat}
              isRead={!!selectedThreat && isThreatRead(reading, selectedThreat)} hasUnread={filteredThreats.some(threat => !isThreatRead(reading, threat))} onReadNext={readNext}
              onUnread={() => {
                if (selectedThreat) markReading(selectedThreat, false);
                if (readingFilter === "read" && filteredThreats.length === 1) focusReadingFilter();
              }}
              assessments={selectedThreat ? importedByIdentity.get(generatedThreatIdentity(selectedThreat)) ?? [] : []} onOpenAssessment={openAssessment} />}
        statusBar={<CanvasStatusBar selectedCount={selectedCount} zoomPercent={Math.round(canvasPreferences.viewport.k * 100)} validationLabel={validationLabel} saveLabel={saveLabel} groupCount={resolvedGroups?.groups.length ?? 0} lockedCount={lockedObjectKeys.size} activeSavedViewName={activeSavedView?.name} />}
      />

      <RouteSearchDialog
        open={canvasSearchOpen}
        hits={canvasSearchHits}
        onSelect={selectCanvasSearchHit}
        onClose={() => setCanvasSearchOpen(false)}
      />

      <DiagramDraftModal
        open={draftDialogOpen}
        architecture={architecture}
        items={project.items}
        targetItemId={draftTargetItem}
        onTargetItem={setDraftTargetItem}
        selected={draftSelection}
        onSelected={setDraftSelection}
        onClose={() => setDraftDialogOpen(false)}
        onApply={(drafts, targetItemId) => {
          setDraftDialogOpen(false);
          let staged = 0;
          let linked = 0;
          app.mutateProject((p) => {
            const item = p.items.find((candidate) => candidate.id === targetItemId);
            if (!item) return;
            for (const draft of drafts) {
              const existing = item.assets.find((asset) => asset.name === draft.asset.name);
              const assetId = existing ? existing.id : draft.asset.id;
              if (!existing) { item.assets.push(draft.asset); staged += 1; }
              if (p.architecture) {
                const result = linkAssetIntoArchitecture(p.architecture, draft.asset.name, assetId);
                if (result.linked > 0) { p.architecture = result.architecture; linked += result.linked; }
              }
            }
          }, "Draft assets from diagram");
          app.toast(staged === 0 && linked === 0
            ? "Those drafts are already in this analysis"
            : `${staged} asset draft${staged === 1 ? "" : "s"} staged${linked ? ` · ${linked} diagram element${linked === 1 ? "" : "s"} linked` : ""}`,
            staged > 0 ? "success" : "info");
        }}
      />

      <ElementModal open={editing?.mode === "element"} initial={editing?.mode === "element" ? editing.initial as ArchElement | undefined : undefined} onClose={() => setEditing(null)} onSave={saveElement} allAssets={project.items.flatMap((item) => item.assets.map((asset) => ({ itemName: item.name, assetId: asset.id, assetName: asset.name })))} position={editing?.position ?? initialPosition(architecture.elements.length)} />
      <FlowModal open={editing?.mode === "flow"} initial={editing?.mode === "flow" ? editing.initial as DataFlow | undefined : undefined} onClose={() => setEditing(null)} onSave={saveFlow} elements={architecture.elements} />
      <RouteCommandSurfaces
        contextMenu={contextMenu}
        contextMenuItems={contextMenuItems}
        onCloseContext={() => setContextMenu(null)}
        connectOpen={Boolean(connectDraft)}
        compatibleTargets={compatibleConnectionTargets}
        onConnectTarget={(ref) => {
          if (connectDraft && ref.kind === "architectureElement") {
            const reason = canvasConnectionError(architecture, connectDraft.sourceId, ref.id);
            if (reason) latestAppRef.current.toast(reason, "error");
            else setEditing({ mode: "flow", initial: newFlowDraft(connectDraft.sourceId, ref.id) });
          }
          setConnectDraft(null);
        }}
        onCloseConnect={() => setConnectDraft(null)}
        pendingImpact={pendingImpact}
        onCancelImpact={() => setPendingImpact(null)}
        onConfirmImpact={(impactKey) => {
          if (pendingImpact) runCanvasCommand(pendingImpact.command, impactKey);
        }}
        externalPaste={externalPaste}
        onCloseExternalPaste={() => setExternalPaste(null)}
      />
    </div>
  );
}

function ElementModal({ open, initial, onClose, onSave, allAssets, position }: {
  open: boolean;
  initial?: ArchElement;
  onClose: () => void;
  onSave: (element: ArchElement) => boolean;
  allAssets: { itemName: string; assetId: string; assetName: string }[];
  position: CanvasPosition;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ElementKind>("process");
  const [description, setDescription] = useState("");
  const [boundaries, setBoundaries] = useState<string[]>([]);
  const [assetId, setAssetId] = useState("");
  const [security, setSecurity] = useState<ElementSecurityProfile>({});

  React.useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setKind(initial?.kind ?? "process");
    setDescription(initial?.description ?? "");
    setBoundaries(initial?.boundaries ?? []);
    setAssetId(initial?.assetId ?? "");
    setSecurity(initial?.security ?? {});
  }, [open, initial]);

  const patchSecurity = (value: Partial<ElementSecurityProfile>) => setSecurity((current) => ({ ...current, ...value }));
  const save = () => {
    if (!name.trim()) return;
    if (onSave({ id: initial?.id ?? uid("elm"), name: name.trim(), kind, description, boundaries, assetId: assetId || undefined, position: initial?.position ?? position, security })) onClose();
  };

  return (
    <Modal open={open} title={initial ? "Edit architecture element" : "Add architecture element"} onClose={onClose} width={720} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!name.trim()}>Save element</Button></>}>
      <div className="grid-2"><Field label="Name"><TextInput autoFocus value={name} onChange={(event) => { setName(event.target.value); if (!initial) setKind(elementKindFor(event.target.value)); }} placeholder="e.g. Central Gateway" /></Field><Field label="Type"><Select value={kind} onChange={(event) => setKind(event.target.value as ElementKind)} options={Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))} /></Field></div>
      <Field label="Description"><TextArea value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
      <Field label="Trust zones" group hint="The canvas draws a boundary around elements that share a zone."><TagInput ariaLabel="Add trust zone" values={boundaries} onChange={setBoundaries} suggestions={BOUNDARY_SUGGESTIONS} placeholder="Add trust zone and press Enter" /></Field>
      <Field label="Link to TARA asset"><Select value={assetId} onChange={(event) => setAssetId(event.target.value)} options={[{ value: "", label: "— none —" }, ...allAssets.map((asset) => ({ value: asset.assetId, label: `${asset.assetName} · ${asset.itemName}` }))]} /></Field>
      <div className="modal-section-title">Security properties used by the rule engine</div>
      <div className="security-toggle-grid">
        <Toggle checked={Boolean(security.safetyCritical)} onChange={(value) => patchSecurity({ safetyCritical: value })} label="Safety-critical function" />
        <Toggle checked={Boolean(security.authenticated)} onChange={(value) => patchSecurity({ authenticated: value })} label="Authenticated identity" />
        <Toggle checked={Boolean(security.authorization)} onChange={(value) => patchSecurity({ authorization: value })} label="Authorization enforced" />
        <Toggle checked={Boolean(security.secureBoot)} onChange={(value) => patchSecurity({ secureBoot: value })} label="Secure boot" />
        <Toggle checked={Boolean(security.encryptedAtRest)} onChange={(value) => patchSecurity({ encryptedAtRest: value })} label="Encrypted at rest" />
        <Toggle checked={Boolean(security.auditLogging)} onChange={(value) => patchSecurity({ auditLogging: value })} label="Audit logging" />
      </div>
      <div className="scope-control"><Toggle checked={Boolean(security.outOfScope)} onChange={(value) => patchSecurity({ outOfScope: value })} label="Exclude from threat generation" />{security.outOfScope ? <Field label="Required engineering rationale"><TextArea value={security.outOfScopeReason ?? ""} onChange={(event) => patchSecurity({ outOfScopeReason: event.target.value })} placeholder="Why is this element outside the analysis scope?" /></Field> : null}</div>
    </Modal>
  );
}

export function canSaveCanvasFlow(elements: ArchElement[], sourceId: string, targetId: string): boolean {
  return !canvasConnectionError({ elements }, sourceId, targetId);
}

function FlowModal({ open, initial, onClose, onSave, elements }: {
  open: boolean;
  initial?: DataFlow;
  onClose: () => void;
  onSave: (flow: DataFlow) => boolean;
  elements: ArchElement[];
}) {
  const [name, setName] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [protocol, setProtocol] = useState("CAN");
  const [crossesBoundary, setCrossesBoundary] = useState(false);
  const [description, setDescription] = useState("");
  const [security, setSecurity] = useState<FlowSecurityProfile>({});

  React.useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setSourceId(initial?.sourceId ?? "");
    setTargetId(initial?.targetId ?? "");
    setProtocol(initial?.protocol ?? "CAN");
    setCrossesBoundary(initial?.crossesBoundary ?? false);
    setDescription(initial?.description ?? "");
    setSecurity(initial?.security ?? {
      sourceAuthenticated: initial?.authenticated ?? false,
      destinationAuthenticated: initial?.authenticated ?? false,
      integrityProtected: initial?.authenticated ?? false,
    });
  }, [open, initial]);

  const patchSecurity = (value: Partial<FlowSecurityProfile>) => setSecurity((current) => ({ ...current, ...value }));
  const options = elements.filter((element) => element.kind !== "trustBoundary").map((element) => ({ value: element.id, label: `${element.name} · ${KIND_LABELS[element.kind]}` }));
  const save = () => {
    if (!canSaveCanvasFlow(elements, sourceId, targetId)) return;
    if (onSave({ id: initial?.id ?? uid("flw"), name: name.trim(), sourceId, targetId, protocol, crossesBoundary, authenticated: Boolean(security.sourceAuthenticated && security.destinationAuthenticated), description, security })) onClose();
  };

  return (
    <Modal open={open} title={initial ? "Edit data flow" : "Add data flow"} onClose={onClose} width={720} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!canSaveCanvasFlow(elements, sourceId, targetId)}>Save flow</Button></>}>
      <Field label="Flow name"><TextInput autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Chassis control messages" /></Field>
      <div className="grid-2"><Field label="Source"><Select value={sourceId} onChange={(event) => setSourceId(event.target.value)} options={[{ value: "", label: "— select source —" }, ...options]} /></Field><Field label="Destination"><Select value={targetId} onChange={(event) => setTargetId(event.target.value)} options={[{ value: "", label: "— select destination —" }, ...options]} /></Field></div>
      <div className="grid-2"><Field label="Protocol"><input className="input" list="architecture-protocols" value={protocol} onChange={(event) => setProtocol(event.target.value)} /><datalist id="architecture-protocols">{PROTOCOL_SUGGESTIONS.map((value) => <option key={value} value={value} />)}</datalist></Field><Field label="Description"><TextInput value={description} onChange={(event) => setDescription(event.target.value)} /></Field></div>
      <Toggle checked={crossesBoundary} onChange={setCrossesBoundary} label="Crosses a trust-zone boundary" />
      <div className="modal-section-title">Modeled controls used by threat rules</div>
      <div className="security-toggle-grid">
        <Toggle checked={Boolean(security.sourceAuthenticated)} onChange={(value) => patchSecurity({ sourceAuthenticated: value })} label="Source authenticated" />
        <Toggle checked={Boolean(security.destinationAuthenticated)} onChange={(value) => patchSecurity({ destinationAuthenticated: value })} label="Destination authenticated" />
        <Toggle checked={Boolean(security.confidentialityProtected)} onChange={(value) => patchSecurity({ confidentialityProtected: value })} label="Confidentiality protected" />
        <Toggle checked={Boolean(security.integrityProtected)} onChange={(value) => patchSecurity({ integrityProtected: value })} label="Integrity protected" />
        <Toggle checked={Boolean(security.replayProtected)} onChange={(value) => patchSecurity({ replayProtected: value })} label="Replay protected" />
        <Toggle checked={Boolean(security.rateLimited)} onChange={(value) => patchSecurity({ rateLimited: value })} label="Rate limited" />
        <Toggle checked={Boolean(security.auditLogged)} onChange={(value) => patchSecurity({ auditLogged: value })} label="Audit logged" />
      </div>
    </Modal>
  );
}
