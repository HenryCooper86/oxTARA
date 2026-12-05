import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React, { isValidElement, type ReactNode } from "react";
import {
  activateRouteSelection,
  advanceCanvasProjectEpoch,
  canvasGroupCommand,
  canvasSelectionCapabilities,
  canvasRouteShortcutsEnabled,
  canvasConnectionError,
  createCanvasCommandRunner,
  deriveGroupWarningCounts,
  nextCanvasAsyncOperation,
  routeActionObjects,
  routeObjectsToSystemRefs,
  routeSelectionStateFromRefs,
  routeSelectionCommand,
  selectedCanvasObjects,
  selectionStateForCommandResult,
  settleCanvasAsyncOperation,
  shouldCancelCanvasPlacement,
} from "../lib/tara-canvas-route";
import {
  executeSystemCanvasCommand,
  type CanvasCommandExecution,
  type SystemCanvasCommand,
} from "../lib/tara-canvas-commands";
import { newProject } from "../lib/engine";
import type { useApp } from "../lib/store-context";
import { ArchitectureCanvas } from "../components/ArchitectureCanvas";
import {
  CanvasCommandBar,
  CanvasSavedViewsPanel,
  CanvasSearchDialog,
  CanvasStatusBar,
  TaraCanvasWorkspace,
} from "../components/canvas";
import { DEFAULT_CANVAS_PREFERENCES, saveCanvasPreferences, type CanvasWorkspacePreferences } from "../lib/tara-canvas";
import { fitViewportIfPossible } from "../lib/canvas-viewport";
import { createCanvasNavigationHistory, type CanvasNavigationHistory, type CanvasPresentationState } from "../lib/tara-canvas-navigation";
import { collectSystemCanvasHits } from "../lib/tara-canvas-search";
import { resolveCanvasGroups } from "../lib/tara-canvas-groups";
import {
  ArchitectureAnalyzeCanvas,
  ArchitectureCommandSurfaces,
  ArchitectureDesignCanvas,
  ArchitectureRoute,
  InspectorRenameField,
  type ArchitectureRouteCompositionAdapter,
} from "./Architecture";
import {
  architectureSelectionCount,
  canSaveCanvasFlow,
  canvasConnectionCandidates,
  canvasDeferredModelRevision,
  canvasModelFitBounds,
  canvasSearchNavigation,
  canvasSearchShortcut,
  canvasValidationLabel,
  captureCanvasPresentation,
  captureCanvasSavedView,
  dispatchArchitectureCanvasRequest,
  installCanvasSearchShortcutListener,
  keyboardBoundaryResizeCommand,
  presentationFromCanvasSavedView,
  renameCommitValue,
  renameKeyEffect,
  retainCanvasFrameSize,
  syncCanvasNavigationProject,
} from "./architecture-view-helpers";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function findElementByType(node: ReactNode, type: unknown): React.ReactElement<Record<string, unknown>> | undefined {
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  if (node.type === type) return node;
  const children = node.props.children;
  const entries = Array.isArray(children) ? children : [children];
  for (const child of entries) {
    const found = findElementByType(child, type);
    if (found) return found;
  }
  return undefined;
}

function findElementByProp(node: ReactNode, name: string, value: unknown): React.ReactElement<Record<string, unknown>> | undefined {
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  if (node.props[name] === value) return node;
  const children = node.props.children;
  const entries = Array.isArray(children) ? children : [children];
  for (const child of entries) {
    const found = findElementByProp(child, name, value);
    if (found) return found;
  }
  return undefined;
}

function renderArchitectureRouteBindings(
  app: ReturnType<typeof useApp>,
  initial?: Omit<ArchitectureRouteCompositionAdapter, "Workspace" | "CommandSurfaces" | "SearchDialog">,
) {
  let workspaceProps: React.ComponentProps<typeof TaraCanvasWorkspace> | undefined;
  let commandSurfaceProps: React.ComponentProps<typeof ArchitectureCommandSurfaces> | undefined;
  let searchProps: React.ComponentProps<typeof CanvasSearchDialog> | undefined;
  const WorkspaceProbe = (props: React.ComponentProps<typeof TaraCanvasWorkspace>) => {
    workspaceProps = props;
    return <div>workspace probe</div>;
  };
  const CommandSurfacesProbe = (props: React.ComponentProps<typeof ArchitectureCommandSurfaces>) => {
    commandSurfaceProps = props;
    return null;
  };
  const SearchProbe = (props: React.ComponentProps<typeof CanvasSearchDialog>) => {
    searchProps = props;
    return null;
  };
  renderToStaticMarkup(
    <ArchitectureRoute
      app={app}
      composition={{ ...initial, Workspace: WorkspaceProbe, CommandSurfaces: CommandSurfacesProbe, SearchDialog: SearchProbe }}
    />,
  );
  if (!workspaceProps || !commandSurfaceProps || !searchProps) throw new Error("ArchitectureRoute did not compose its supported probes");
  return { workspaceProps, commandSurfaceProps, searchProps };
}

function routePreferences(overrides: Partial<CanvasWorkspacePreferences> = {}): CanvasWorkspacePreferences {
  return {
    ...DEFAULT_CANVAS_PREFERENCES,
    viewport: { ...DEFAULT_CANVAS_PREFERENCES.viewport },
    layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
    ...overrides,
  };
}

function routeFixture() {
  const project = newProject({ id: "project-1", name: "Vehicle" });
  project.architecture = {
    diagramName: "Vehicle network",
    elements: [
      { id: "ecu-1", name: "Gateway", kind: "process", description: "", boundaries: [], position: { x: 40, y: 80 } },
      { id: "ecu-2", name: "Cloud", kind: "externalInteractor", description: "", boundaries: [], position: { x: 320, y: 80 } },
    ],
    flows: [{ id: "flow-1", name: "Telemetry", sourceId: "ecu-1", targetId: "ecu-2", protocol: "TLS", crossesBoundary: true, authenticated: true, description: "" }],
    boundaries: [{ id: "zone-1", name: "Vehicle", x: 10, y: 20, width: 540, height: 260 }],
  };
  project.canvasWorkspace = {
    schemaVersion: 1,
    layouts: {},
    groups: [{ id: "group-1", lens: "system", name: "Gateway cluster", memberKeys: ["architectureElement:ecu-1"] }],
    collapsedGroupIds: [],
    lockedObjectKeys: [],
    savedViews: [],
  };
  return project;
}

function rejectedProbe(command: SystemCanvasCommand): CanvasCommandExecution {
  return { status: "rejected", command, affectedRefs: [], warnings: [], reason: "Probe rejection" };
}

function routeApp(current: ReturnType<typeof newProject> | null): ReturnType<typeof useApp> {
  return {
    current,
    pendingSelection: null,
    feasibilityMethod: "max",
    saveState: "idle",
    canUndo: false,
    canRedo: false,
    overlay: null,
    executeCanvasCommand: vi.fn(),
    mutateProject: vi.fn(),
    toast: vi.fn(),
    setView: vi.fn(),
    consumePendingSelection: vi.fn(() => null),
    undo: vi.fn(),
    redo: vi.fn(),
    openOverlay: vi.fn(),
    updateCanvasSavedViews: vi.fn(),
  } as unknown as ReturnType<typeof useApp>;
}

describe("deferred System model revision", () => {
  it("equates an absent workspace with first saved-view materialization", () => {
    const absent = routeFixture();
    delete absent.canvasWorkspace;
    const materialized = structuredClone(absent);
    materialized.canvasWorkspace = {
      schemaVersion: 1,
      layouts: {},
      groups: [],
      collapsedGroupIds: [],
      lockedObjectKeys: [],
      savedViews: [{
        id: "first-view",
        name: "First view",
        lens: "system",
        viewport: { x: 10, y: 20, k: 1 },
        layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
        overlay: "none",
        overlayLens: { stride: "all", focus: "all" },
        collapsedGroupIds: [],
      }],
    };

    expect(canvasDeferredModelRevision(materialized)).toBe(canvasDeferredModelRevision(absent));
  });

  it("ignores saved-view-only and future-lens-only workspace changes", () => {
    const current = routeFixture();
    const changed = structuredClone(current);
    changed.canvasWorkspace!.savedViews.push({
      id: "saved-only",
      name: "Saved only",
      lens: "system",
      viewport: { x: 70, y: 30, k: 1.2 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, labels: false },
      overlay: "coverage",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
    });
    changed.canvasWorkspace!.layouts.threats = {
      "item:item-1": { x: 800, y: 500 },
    };
    changed.canvasWorkspace!.groups.push({
      id: "future-group",
      lens: "threats",
      name: "Future group",
      memberKeys: ["architectureElement:ecu-2"],
    });
    changed.canvasWorkspace!.collapsedGroupIds.push("future-group");

    expect(canvasDeferredModelRevision(changed)).toBe(canvasDeferredModelRevision(current));
  });

  it("changes when a stored System boundary becomes searchable even if its geometry matches the legacy projection", () => {
    const legacy = routeFixture();
    legacy.architecture!.elements[0].boundaries = ["Legacy zone"];
    delete legacy.architecture!.boundaries;
    const materialized = structuredClone(legacy);
    materialized.architecture!.boundaries = [{
      id: "derived:Legacy zone",
      name: "Legacy zone",
      x: 16,
      y: 42,
      width: 220,
      height: 142,
    }];

    expect(canvasDeferredModelRevision(materialized)).not.toBe(canvasDeferredModelRevision(legacy));
  });

  it.each([
    ["architecture", (project: ReturnType<typeof routeFixture>) => { project.architecture!.elements[0].name = "Renamed gateway"; }],
    ["System layout", (project: ReturnType<typeof routeFixture>) => {
      project.canvasWorkspace!.layouts.system = { "architectureElement:ecu-1": { x: 210, y: 180 } };
    }],
    ["System group", (project: ReturnType<typeof routeFixture>) => {
      project.canvasWorkspace!.groups[0].name = "Renamed cluster";
    }],
    ["System collapse", (project: ReturnType<typeof routeFixture>) => {
      project.canvasWorkspace!.collapsedGroupIds.push("group-1");
    }],
    ["System lock", (project: ReturnType<typeof routeFixture>) => {
      project.canvasWorkspace!.lockedObjectKeys.push("architectureElement:ecu-1");
    }],
  ])("changes for a real %s change", (_label, mutate) => {
    const current = routeFixture();
    const changed = structuredClone(current);
    mutate(changed);

    expect(canvasDeferredModelRevision(changed)).not.toBe(canvasDeferredModelRevision(current));
  });
});

describe("TARA Canvas route composition", () => {
  it("captures one clone-safe presentation and sanitizes saved-view capture/application", () => {
    const project = routeFixture();
    const presentation = captureCanvasPresentation({
      lens: "system",
      viewport: { x: 12, y: -4, k: 99 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, flows: false },
      overlay: "risk",
      overlayLens: { stride: "tampering", focus: "unmitigated" },
      collapsedGroupIds: ["missing", "group-1", "group-1"],
      selection: { kind: "element", id: "ecu-1" },
    });
    const saved = captureCanvasSavedView(project, "view-1", "  Review  ", presentation);

    expect(saved).toEqual({
      id: "view-1",
      name: "Review",
      lens: "system",
      viewport: { x: 12, y: -4, k: 2.5 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, flows: false },
      overlay: "risk",
      overlayLens: { stride: "tampering", focus: "unmitigated" },
      collapsedGroupIds: ["group-1"],
      selected: { kind: "architectureElement", id: "ecu-1" },
    });
    presentation.layers.flows = true;
    presentation.collapsedGroupIds.length = 0;
    expect(saved?.layers.flows).toBe(false);
    expect(saved?.collapsedGroupIds).toEqual(["group-1"]);

    const current = captureCanvasPresentation({
      lens: "system",
      viewport: { x: 0, y: 0, k: 1 },
      layers: DEFAULT_CANVAS_PREFERENCES.layers,
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
      selection: null,
    });
    expect(presentationFromCanvasSavedView(saved!, current)).toEqual({
      lens: "system",
      viewport: { x: 12, y: -4, k: 2.5 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, flows: false },
      overlay: "risk",
      overlayLens: { stride: "tampering", focus: "unmitigated" },
      collapsedGroupIds: ["group-1"],
      selection: { kind: "element", id: "ecu-1" },
    });
  });

  it("captures and reapplies the complete ordered multi-selection with the primary first", () => {
    const project = routeFixture();
    const current = captureCanvasPresentation({
      lens: "system",
      viewport: { x: 12, y: -4, k: 1 },
      layers: DEFAULT_CANVAS_PREFERENCES.layers,
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
      selection: { kind: "elements", ids: ["ecu-2", "ecu-1"] },
    });

    const saved = captureCanvasSavedView(project, "multi", "Multi", current)!;

    expect(saved).toEqual(expect.objectContaining({
      selected: { kind: "architectureElement", id: "ecu-2" },
      selection: [
        { kind: "architectureElement", id: "ecu-2" },
        { kind: "architectureElement", id: "ecu-1" },
      ],
    }));
    expect(presentationFromCanvasSavedView(saved, { ...current, selection: null }).selection).toEqual({
      kind: "elements",
      ids: ["ecu-2", "ecu-1"],
    });
  });

  it("does not report a multi-selection saved view as current when an object is missing", () => {
    const project = routeFixture();
    project.canvasWorkspace!.savedViews = [{
      id: "multi",
      name: "Multi",
      lens: "system",
      viewport: { x: 0, y: 0, k: 1 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
      selected: { kind: "architectureElement", id: "ecu-1" },
      selection: [
        { kind: "architectureElement", id: "ecu-1" },
        { kind: "architectureElement", id: "ecu-2" },
      ],
    }];

    const { workspaceProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialSelectionState: {
        selection: { kind: "element", id: "ecu-1" },
        multi: ["ecu-1"],
        refs: [{ kind: "element", id: "ecu-1" }],
      },
    });
    const status = workspaceProps.statusBar as React.ReactElement<React.ComponentProps<typeof CanvasStatusBar>>;
    expect(status.props.activeSavedViewName).toBeUndefined();
  });

  it("does not report a saved view as current when the same selection has a different primary", () => {
    const project = routeFixture();
    project.canvasWorkspace!.savedViews = [{
      id: "multi",
      name: "Multi",
      lens: "system",
      viewport: { x: 0, y: 0, k: 1 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
      selected: { kind: "architectureElement", id: "ecu-1" },
      selection: [
        { kind: "architectureElement", id: "ecu-1" },
        { kind: "architectureElement", id: "ecu-2" },
      ],
    }];

    const { workspaceProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialSelectionState: {
        selection: { kind: "element", id: "ecu-2" },
        multi: ["ecu-1", "ecu-2"],
        refs: [{ kind: "element", id: "ecu-1" }, { kind: "element", id: "ecu-2" }],
      },
    });
    const status = workspaceProps.statusBar as React.ReactElement<React.ComponentProps<typeof CanvasStatusBar>>;
    expect(status.props.activeSavedViewName).toBeUndefined();
  });

  it("round-trips a mixed legacy System selection as one supported primary and matches it accurately", () => {
    const project = routeFixture();
    project.canvasWorkspace!.savedViews = [{
      id: "legacy-mixed",
      name: "Legacy mixed",
      lens: "system",
      viewport: { x: 0, y: 0, k: 1 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
      selected: { kind: "dataFlow", id: "flow-1" },
      selection: [
        { kind: "architectureElement", id: "ecu-1" },
        { kind: "dataFlow", id: "flow-1" },
      ],
    }];

    const { workspaceProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialSelectionState: {
        selection: { kind: "flow", id: "flow-1" },
        multi: [],
        refs: [{ kind: "flow", id: "flow-1" }],
      },
    });
    const status = workspaceProps.statusBar as React.ReactElement<React.ComponentProps<typeof CanvasStatusBar>>;
    expect(status.props.activeSavedViewName).toBe("Legacy mixed");
  });

  it("installs local platform-correct mod+F capture precedence and removes the same listener", () => {
    expect(canvasSearchShortcut({ key: "f", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, "mac")).toBe(true);
    expect(canvasSearchShortcut({ key: "f", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }, "other")).toBe(true);
    expect(canvasSearchShortcut({ key: "f", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }, "mac")).toBe(false);
    expect(canvasSearchShortcut({ key: "f", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true }, "mac")).toBe(false);

    let listener: EventListener | undefined;
    const addEventListener = vi.fn((_type: string, next: EventListener, capture?: boolean) => {
      listener = next;
      expect(capture).toBe(true);
    });
    const removeEventListener = vi.fn();
    const order: string[] = [];
    let blocked = false;
    const bubble = vi.fn(() => order.push("bubble"));
    const cleanup = installCanvasSearchShortcutListener({ addEventListener, removeEventListener }, {
      platform: "mac",
      isBlocked: () => blocked,
      onOpen: () => order.push("open"),
    });
    const event = {
      key: "f", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, target: null,
      preventDefault: () => order.push("prevent"),
      stopImmediatePropagation: () => order.push("stop"),
    } as unknown as KeyboardEvent;

    listener?.(event);
    expect(order).toEqual(["prevent", "stop", "open"]);
    blocked = true;
    listener?.(event);
    if (!order.includes("stop", 3)) bubble();
    expect(order).toEqual(["prevent", "stop", "open", "stop"]);
    expect(bubble).not.toHaveBeenCalled();

    blocked = false;
    listener?.({
      ...event,
      target: { closest: (selector: string) => selector === '[role="dialog"]' ? {} : null },
    } as unknown as KeyboardEvent);
    expect(order.slice(-1)).toEqual(["stop"]);
    expect(order.filter((entry) => entry === "prevent")).toHaveLength(1);
    expect(order.filter((entry) => entry === "open")).toHaveLength(1);

    for (const target of [
      { closest: (selector: string) => selector.includes("input") ? {} : null },
      { closest: (selector: string) => selector.includes("textarea") ? {} : null },
      { closest: (selector: string) => selector.includes("select") ? {} : null },
      { closest: (selector: string) => selector.includes("contenteditable") ? {} : null },
    ]) {
      const before = order.length;
      listener?.({ ...event, target } as unknown as KeyboardEvent);
      if (order.length === before) bubble();
    }
    expect(bubble).toHaveBeenCalledTimes(4);
    expect(order.filter((entry) => entry === "prevent")).toHaveLength(1);
    expect(order.filter((entry) => entry === "stop")).toHaveLength(3);
    expect(order.filter((entry) => entry === "open")).toHaveLength(1);
    cleanup();
    expect(removeEventListener).toHaveBeenCalledWith("keydown", listener, true);
  });

  it("reveals and frames a hidden collapsed search hit before selecting it in Design", () => {
    const project = routeFixture();
    project.canvasWorkspace!.collapsedGroupIds = ["group-1"];
    const hit = collectSystemCanvasHits(project, []).find(({ ref }) => ref.id === "ecu-1")!;
    const current = captureCanvasPresentation({
      lens: "system",
      viewport: { x: -100, y: -50, k: 0.8 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, elements: false },
      overlay: "coverage",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: ["group-1"],
      selection: null,
    });

    expect(canvasSearchNavigation(current, hit, resolveCanvasGroups(project), { width: 900, height: 600 }, project.architecture!)).toEqual({
      mode: "design",
      inspectorOpen: true,
      presentation: {
        lens: "system",
        viewport: { x: 324, y: 182, k: 1 },
        layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, elements: true },
        overlay: "coverage",
        overlayLens: { stride: "all", focus: "all" },
        collapsedGroupIds: [],
        selection: { kind: "element", id: "ecu-1" },
      },
    });
  });

  it("expands the collapsed group that hides an internal flow search result", () => {
    const project = routeFixture();
    project.canvasWorkspace!.groups[0].memberKeys = ["architectureElement:ecu-1", "architectureElement:ecu-2"];
    project.canvasWorkspace!.collapsedGroupIds = ["group-1"];
    const hit = collectSystemCanvasHits(project, []).find(({ ref }) => ref.id === "flow-1")!;
    const current = captureCanvasPresentation({
      lens: "system",
      viewport: { x: 0, y: 0, k: 1 },
      layers: DEFAULT_CANVAS_PREFERENCES.layers,
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: ["group-1"],
      selection: null,
    });

    expect(canvasSearchNavigation(current, hit, resolveCanvasGroups(project), { width: 900, height: 600 }, project.architecture!)!.presentation)
      .toEqual(expect.objectContaining({
        collapsedGroupIds: [],
        selection: { kind: "flow", id: "flow-1" },
      }));
  });

  it("reveals an internal flow through semantic endpoint ownership, not an overlapping group rectangle", () => {
    const project = routeFixture();
    project.architecture!.elements.push(
      { id: "outer-left", name: "Outer left", kind: "process", description: "", boundaries: [], position: { x: 0, y: 0 } },
      { id: "outer-right", name: "Outer right", kind: "process", description: "", boundaries: [], position: { x: 680, y: 220 } },
    );
    project.canvasWorkspace!.groups = [
      { id: "overlap", lens: "system", name: "Overlapping bounds", memberKeys: ["architectureElement:outer-left", "architectureElement:outer-right"] },
      { id: "endpoints", lens: "system", name: "Endpoint owners", memberKeys: ["architectureElement:ecu-1", "architectureElement:ecu-2"] },
    ];
    project.canvasWorkspace!.collapsedGroupIds = ["overlap", "endpoints"];
    const hit = collectSystemCanvasHits(project, []).find(({ ref }) => ref.id === "flow-1")!;
    const current = captureCanvasPresentation({
      lens: "system",
      viewport: { x: 0, y: 0, k: 1 },
      layers: DEFAULT_CANVAS_PREFERENCES.layers,
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: ["overlap", "endpoints"],
      selection: null,
    });

    expect(canvasSearchNavigation(current, hit, resolveCanvasGroups(project), { width: 900, height: 600 }, project.architecture!)!.presentation.collapsedGroupIds)
      .toEqual(["overlap"]);
  });

  it("does not synthesize or record an identity search viewport before the frame is measured", () => {
    const project = routeFixture();
    const hit = collectSystemCanvasHits(project, []).find(({ ref }) => ref.id === "ecu-1")!;
    const current = captureCanvasPresentation({
      lens: "system",
      viewport: { x: -100, y: -50, k: 0.8 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, elements: false },
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
      selection: null,
    });

    expect(canvasSearchNavigation(current, hit, resolveCanvasGroups(project), { width: 0, height: 0 }, project.architecture!)).toBeUndefined();
  });

  it("fits boundary-only System geometry and excludes a hidden boundary layer", () => {
    const project = routeFixture();
    project.architecture!.elements = [];
    project.architecture!.flows = [];
    const architecture = project.architecture!;
    expect(canvasModelFitBounds(architecture, undefined, DEFAULT_CANVAS_PREFERENCES.layers))
      .toEqual({ x: 10, y: 20, width: 540, height: 260 });
    expect(canvasModelFitBounds(architecture, undefined, {
      ...DEFAULT_CANVAS_PREFERENCES.layers,
      trustBoundaries: false,
    })).toBeNull();
  });

  it("records one route Fit for a boundary-only project", () => {
    const project = routeFixture();
    project.architecture!.elements = [];
    project.architecture!.flows = [];
    project.canvasWorkspace!.groups = [];
    const history = createCanvasNavigationHistory();
    const push = vi.spyOn(history, "push");
    const { commandSurfaceProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialFrameSize: { width: 900, height: 600 },
      initialContextMenu: { kind: "context", selection: null, screen: { x: 10, y: 10 }, world: { x: 10, y: 10 } },
      navigationHistory: history,
    });
    commandSurfaceProps.contextMenuItems.find(({ id }) => id === "fit-model")?.onSelect();
    expect(push).toHaveBeenCalledOnce();
  });

  it("does not record route Fit when the measured viewport is already fitted", () => {
    const project = routeFixture();
    const bounds = canvasModelFitBounds(project.architecture!, resolveCanvasGroups(project), DEFAULT_CANVAS_PREFERENCES.layers)!;
    const viewport = fitViewportIfPossible(bounds, { width: 900, height: 600 })!;
    const history = createCanvasNavigationHistory();
    const push = vi.spyOn(history, "push");
    const { commandSurfaceProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialCanvasPreferences: routePreferences({ viewport }),
      initialFrameSize: { width: 900, height: 600 },
      initialContextMenu: { kind: "context", selection: null, screen: { x: 10, y: 10 }, world: { x: 10, y: 10 } },
      navigationHistory: history,
    });
    commandSurfaceProps.contextMenuItems.find(({ id }) => id === "fit-model")?.onSelect();
    expect(push).not.toHaveBeenCalled();
  });

  it("clears navigation on every rendered project transition, including A to B to A", () => {
    const clear = vi.fn();
    const history = { clear } as unknown as CanvasNavigationHistory;
    let epoch = { projectId: "project-a" as string | null, epoch: 0 };
    epoch = syncCanvasNavigationProject(history, epoch, "project-b");
    epoch = syncCanvasNavigationProject(history, epoch, "project-a");
    expect(clear).toHaveBeenCalledTimes(2);
    expect(epoch).toEqual({ projectId: "project-a", epoch: 2 });
  });

  it("composes controlled Phase 2B search, navigation, minimap, layers, saved views, and accurate status", () => {
    const project = routeFixture();
    project.canvasWorkspace!.savedViews = [{
      id: "review",
      name: "Review",
      lens: "system",
      viewport: { x: 16, y: 24, k: 1.25 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
      overlay: "none",
      overlayLens: { stride: "all", focus: "all" },
      collapsedGroupIds: [],
    }];
    const history = createCanvasNavigationHistory();
    const onSearchOpen = vi.fn();
    const app = routeApp(project);
    const { workspaceProps, searchProps } = renderArchitectureRouteBindings(app, {
      initialCanvasPreferences: routePreferences({ viewport: { x: 16, y: 24, k: 1.25 }, railTab: "savedViews" }),
      initialSearchOpen: true,
      navigationHistory: history,
      onSearchOpen,
    });
    const commandBar = workspaceProps.commandBar as React.ReactElement<React.ComponentProps<typeof CanvasCommandBar>>;
    const rail = workspaceProps.rail as React.ReactElement<Record<string, unknown>>;
    const design = workspaceProps.canvas as React.ReactElement<Record<string, unknown>>;
    const canvas = findElementByType((design.type as (props: Record<string, unknown>) => ReactNode)(design.props), ArchitectureCanvas);
    const status = workspaceProps.statusBar as React.ReactElement<React.ComponentProps<typeof CanvasStatusBar>>;

    expect(searchProps.open).toBe(true);
    expect(searchProps.hits.map(({ lens }) => lens)).toEqual(["system", "system", "system", "system"]);
    expect(commandBar.props.savedViews?.map(({ id }) => id)).toEqual(["review"]);
    expect(commandBar.props.canNavigateBack).toBe(false);
    expect(commandBar.props.canNavigateForward).toBe(false);
    commandBar.props.onSearch();
    expect(onSearchOpen).toHaveBeenCalledOnce();
    expect(app.openOverlay).not.toHaveBeenCalled();
    expect((rail.props.availableTabs as Set<string>).has("savedViews")).toBe(true);
    expect(rail.props.layers).toEqual(DEFAULT_CANVAS_PREFERENCES.layers);
    expect(canvas?.props).toEqual(expect.objectContaining({
      viewport: { x: 16, y: 24, k: 1.25 },
      layers: DEFAULT_CANVAS_PREFERENCES.layers,
      showMinimap: true,
      onMinimapNavigationStart: expect.any(Function),
      onFitNavigationStart: expect.any(Function),
    }));
    expect(status.props.activeSavedViewName).toBe("Review");
  });

  it("restores a persisted Saved views rail tab while invalid persisted tabs still sanitize", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
    };
    const project = routeFixture();
    saveCanvasPreferences(storage, project.id, routePreferences({ railTab: "savedViews" }));
    const preferenceKey = [...memory.keys()][0]!;
    vi.stubGlobal("window", { localStorage: storage });
    try {
      const restored = renderArchitectureRouteBindings(routeApp(project));
      const restoredRail = restored.workspaceProps.rail as React.ReactElement<Record<string, unknown>>;
      expect(restoredRail.props.activeTab).toBe("savedViews");

      memory.set(preferenceKey, JSON.stringify({
        ...routePreferences(),
        railTab: "invalid",
      }));
      const sanitized = renderArchitectureRouteBindings(routeApp(project));
      const sanitizedRail = sanitized.workspaceProps.rail as React.ReactElement<Record<string, unknown>>;
      expect(sanitizedRail.props.activeTab).toBe("add");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("records a validated route Fit model action once", () => {
    const history = createCanvasNavigationHistory();
    const push = vi.spyOn(history, "push");
    const applied: Array<{ next: CanvasPresentationState; source: string }> = [];
    const { commandSurfaceProps } = renderArchitectureRouteBindings(routeApp(routeFixture()), {
      initialCanvasPreferences: routePreferences({ viewport: { x: -400, y: -200, k: 0.5 } }),
      initialFrameSize: { width: 900, height: 600 },
      initialContextMenu: {
        kind: "context",
        selection: null,
        screen: { x: 20, y: 30 },
        world: { x: 200, y: 300 },
      },
      navigationHistory: history,
      onPresentationApplied: (next, source) => applied.push({ next, source }),
    });

    commandSurfaceProps.contextMenuItems.find(({ id }) => id === "fit-model")?.onSelect();

    expect(push).toHaveBeenCalledOnce();
    expect(applied).toEqual([]);
  });

  it("limits context Select all to the layer-visible focus order", () => {
    const selected = vi.fn();
    const { commandSurfaceProps } = renderArchitectureRouteBindings(routeApp(routeFixture()), {
      initialCanvasPreferences: routePreferences({
        layers: {
          elements: false,
          flows: true,
          trustBoundaries: false,
          analystGroups: false,
          labels: true,
          warnings: true,
        },
      }),
      initialContextMenu: {
        kind: "context",
        selection: null,
        screen: { x: 20, y: 30 },
        world: { x: 200, y: 300 },
      },
      onSelectionApplied: selected,
    });

    commandSurfaceProps.contextMenuItems.find(({ id }) => id === "select-all")?.onSelect();

    expect(selected).toHaveBeenCalledOnce();
    expect(selected).toHaveBeenCalledWith([{ kind: "flow", id: "flow-1" }]);
  });

  it("removes group warning counts from the inspector when the warnings layer is off", () => {
    const project = routeFixture();
    project.architecture!.flows[0].sourceId = "missing";
    const { workspaceProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialSelectionState: {
        selection: { kind: "group", id: "group-1" },
        multi: [],
        refs: [{ kind: "group", id: "group-1" }],
      },
      initialCanvasPreferences: routePreferences({
        layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, warnings: false },
      }),
    });
    const inspector = workspaceProps.inspector as React.ReactElement<Record<string, unknown>>;
    const markup = renderToStaticMarkup((inspector.type as (props: Record<string, unknown>) => ReactNode)(inspector.props));

    expect(markup).not.toContain("Warnings");
  });

  it("does not record deferred route Fit before a committed positive frame measurement", () => {
    const history = createCanvasNavigationHistory();
    const push = vi.spyOn(history, "push");
    const applied: Array<{ next: CanvasPresentationState; source: string }> = [];
    const { commandSurfaceProps } = renderArchitectureRouteBindings(routeApp(routeFixture()), {
      initialCanvasPreferences: routePreferences({ viewport: { x: -400, y: -200, k: 0.5 } }),
      initialFrameSize: { width: 900, height: 0 },
      initialContextMenu: {
        kind: "context",
        selection: null,
        screen: { x: 20, y: 30 },
        world: { x: 200, y: 300 },
      },
      navigationHistory: history,
      onPresentationApplied: (next, source) => applied.push({ next, source }),
    });
    commandSurfaceProps.contextMenuItems.find(({ id }) => id === "fit-model")?.onSelect();
    expect(push).not.toHaveBeenCalled();
    expect(applied).toEqual([]);
  });

  it("does not reveal, select, frame, or record deferred search before a committed positive measurement", () => {
    const project = routeFixture();
    project.canvasWorkspace!.collapsedGroupIds = ["group-1"];
    const history = createCanvasNavigationHistory();
    const push = vi.spyOn(history, "push");
    const applied: Array<{ next: CanvasPresentationState; source: string }> = [];
    const { searchProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialCanvasPreferences: routePreferences({
        layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, elements: false },
      }),
      initialCollapsedGroupIds: ["group-1"],
      initialFrameSize: { width: 0, height: 0 },
      navigationHistory: history,
      onPresentationApplied: (next, source) => applied.push({ next, source }),
    });
    const gateway = searchProps.hits.find(({ ref }) => ref.id === "ecu-1")!;

    searchProps.onSelect(gateway);
    expect(push).not.toHaveBeenCalled();
    expect(applied).toEqual([]);

  });

  it("does not record route Fit when there is no visible content to frame", () => {
    const project = routeFixture();
    project.architecture = { diagramName: "Empty", elements: [], flows: [], boundaries: [] };
    project.canvasWorkspace!.groups = [];
    const history = createCanvasNavigationHistory();
    const push = vi.spyOn(history, "push");
    const applied = vi.fn();
    const { commandSurfaceProps } = renderArchitectureRouteBindings(routeApp(project), {
      initialFrameSize: { width: 900, height: 600 },
      initialContextMenu: {
        kind: "context",
        selection: null,
        screen: { x: 20, y: 30 },
        world: { x: 200, y: 300 },
      },
      navigationHistory: history,
      onPresentationApplied: applied,
    });

    commandSurfaceProps.contextMenuItems.find(({ id }) => id === "fit-model")?.onSelect();

    expect(push).not.toHaveBeenCalled();
    expect(applied).not.toHaveBeenCalled();
  });

  it("routes each saved-view CRUD action through exactly one narrow update", () => {
    const project = routeFixture();
    const original = {
      id: "review", name: "Review", lens: "system" as const, viewport: { x: -20, y: -10, k: 0.8 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, flows: false }, overlay: "risk" as const,
      overlayLens: { stride: "spoofing" as const, focus: "all" as const }, collapsedGroupIds: [],
    };
    project.canvasWorkspace!.savedViews = [original];
    const app = routeApp(project);
    const { workspaceProps } = renderArchitectureRouteBindings(app, {
      initialCanvasPreferences: routePreferences({ railTab: "savedViews", viewport: { x: 80, y: 40, k: 1.2 } }),
    });
    const panel = findElementByType(workspaceProps.rail, CanvasSavedViewsPanel)!;

    (panel.props.onCreate as (name: string) => void)("New view");
    (panel.props.onUpdate as (id: string) => void)("review");
    (panel.props.onRename as (id: string, name: string) => void)("review", "Renamed");
    (panel.props.onDuplicate as (id: string, name: string) => void)("review", "Review copy");
    (panel.props.onRemove as (id: string) => void)("review");
    expect(app.updateCanvasSavedViews).toHaveBeenCalledTimes(5);

    const transforms = vi.mocked(app.updateCanvasSavedViews).mock.calls.map(([transform]) => transform);
    const created = transforms[0]([original]);
    const updated = transforms[1]([original]);
    const renamed = transforms[2]([original]);
    const duplicated = transforms[3]([original]);
    const removed = transforms[4]([original]);
    expect(created).toHaveLength(2);
    expect(created[1]).toEqual(expect.objectContaining({ name: "New view", viewport: { x: 80, y: 40, k: 1.2 } }));
    expect(updated).toEqual([expect.objectContaining({ id: "review", name: "Review", viewport: { x: 80, y: 40, k: 1.2 } })]);
    expect(renamed).toEqual([{ ...original, name: "Renamed" }]);
    expect(duplicated).toEqual([original, { ...original, id: expect.stringMatching(/^view_/), name: "Review copy" }]);
    expect(removed).toEqual([]);
    expect(project.canvasWorkspace!.savedViews).toEqual([original]);
  });
  it("renders the actual hook-bearing route for empty and active-project composition", () => {
    expect(renderToStaticMarkup(<ArchitectureRoute app={routeApp(null)} />)).toContain("No project open");
    const project = newProject({
      id: "project-1",
      name: "Vehicle",
      architecture: { elements: [], flows: [], diagramName: "Vehicle network" },
    });
    const markup = renderToStaticMarkup(<ArchitectureRoute app={routeApp(project)} />);
    expect(markup).toContain("System model · Vehicle network");
    expect(markup).toContain('aria-label="Data-flow diagram"');
  });

  it("binds every live Design port and keeps the Analyze canvas read-only", () => {
    const architecture = { elements: [], flows: [] };
    const onSelect = vi.fn();
    const onCommand = vi.fn();
    const onRequest = vi.fn();
    const onShortcutAction = vi.fn();
    const onSelectAll = vi.fn();
    const onStencilDrop = vi.fn();
    const onMulti = vi.fn();
    const onViewportChange = vi.fn();
    const design = ArchitectureDesignCanvas({
      projectId: "project-1",
      architecture,
      selection: null,
      multi: [],
      selectionRefs: [{ kind: "flow", id: "flow-1" }],
      onSelect,
      onCommand,
      onRequest,
      onShortcutAction,
      onSelectAll,
      onStencilDrop,
      onMulti,
      resolvedGroups: undefined,
      lockedObjectKeys: new Set(),
      compatibleTargetIds: new Set(),
      compatibleSourceIds: new Set(),
      groupWarningCounts: new Map(),
      shortcutsEnabled: true,
      overlay: "none",
      threatIndex: null,
      trace: null,
      messages: [],
      initialViewport: { x: 0, y: 0, k: 1 },
      onViewportChange,
    });
    const canvas = findElementByType(design, ArchitectureCanvas);
    expect(canvas).toBeDefined();
    expect(canvas?.props).toEqual(expect.objectContaining({
      interactive: true,
      onSelect,
      onCommand,
      onRequest,
      onShortcutAction,
      onSelectAll,
      onStencilDrop,
      onMulti,
      selectionRefs: [{ kind: "flow", id: "flow-1" }],
      shortcutsEnabled: true,
    }));
    expect("onMove" in (canvas?.props ?? {})).toBe(false);
    expect("onLayout" in (canvas?.props ?? {})).toBe(false);
    expect("onBoundaries" in (canvas?.props ?? {})).toBe(false);
    expect("onMoveMany" in (canvas?.props ?? {})).toBe(false);
    (canvas?.props.onCommand as (command: SystemCanvasCommand) => void)({
      kind: "elements.move",
      positions: { gateway: { x: 10, y: 20 } },
    });
    expect(onCommand).toHaveBeenCalledTimes(1);

    const analyzeViewport = { x: -30, y: 15, k: 1.4 };
    const analyzeLayers = { ...DEFAULT_CANVAS_PREFERENCES.layers, labels: false, warnings: false };
    const onFrameSizeChange = vi.fn();
    const onMinimapNavigationStart = vi.fn();
    const onFitNavigationStart = vi.fn();
    const analyze = findElementByType(ArchitectureAnalyzeCanvas({
      architecture,
      selection: null,
      selectedThreat: null,
      onSelect,
      overlay: "none",
      threatIndex: null,
      trace: null,
      resolvedGroups: undefined,
      groupWarningCounts: undefined,
      viewport: analyzeViewport,
      layers: analyzeLayers,
      showMinimap: false,
      onViewportChange,
      onFrameSizeChange,
      onMinimapNavigationStart,
      onFitNavigationStart,
    }), ArchitectureCanvas);
    expect(analyze?.props).toEqual(expect.objectContaining({
      compact: true,
      onSelect,
      viewport: analyzeViewport,
      layers: analyzeLayers,
      showMinimap: false,
      onViewportChange,
      onFrameSizeChange,
      onMinimapNavigationStart,
      onFitNavigationStart,
    }));
    expect(analyze?.props.interactive).toBeUndefined();
    expect(analyze?.props.onCommand).toBeUndefined();
    expect(analyze?.props.onRequest).toBeUndefined();
  });

  it("composes Analyze over the same controlled presentation and navigation ports as Design", () => {
    const preferences = routePreferences({
      viewport: { x: -120, y: 30, k: 1.35 },
      layers: { ...DEFAULT_CANVAS_PREFERENCES.layers, flows: false, labels: false },
      minimapOpen: false,
    });
    const { workspaceProps } = renderArchitectureRouteBindings(routeApp(routeFixture()), {
      initialMode: "analyze",
      initialCanvasPreferences: preferences,
      initialFrameSize: { width: 900, height: 600 },
      initialSelectionState: routeSelectionStateFromRefs([
        { kind: "element", id: "ecu-1" },
        { kind: "flow", id: "flow-1" },
        { kind: "boundary", id: "zone-1" },
      ]),
    });
    const analyze = findElementByType(workspaceProps.canvas, ArchitectureAnalyzeCanvas);

    expect(analyze).toBeDefined();
    expect(analyze?.props).toEqual(expect.objectContaining({
      viewport: preferences.viewport,
      layers: preferences.layers,
      showMinimap: false,
      resolvedGroups: expect.any(Object),
      selectionRefs: [
        { kind: "element", id: "ecu-1" },
        { kind: "flow", id: "flow-1" },
        { kind: "boundary", id: "zone-1" },
      ],
      onViewportChange: expect.any(Function),
      onFrameSizeChange: expect.any(Function),
      onMinimapNavigationStart: expect.any(Function),
      onFitNavigationStart: expect.any(Function),
    }));
  });

  it("drives a Design command through ArchitectureRoute into the store dispatcher", () => {
    const app = routeApp(routeFixture());
    const command: SystemCanvasCommand = {
      kind: "elements.move",
      positions: { "ecu-1": { x: 96, y: 144 } },
    };
    vi.mocked(app.executeCanvasCommand).mockImplementation(rejectedProbe);
    const { workspaceProps } = renderArchitectureRouteBindings(app);
    const design = workspaceProps.canvas as React.ReactElement<Record<string, unknown>>;
    const canvas = findElementByType(
      (design.type as (props: Record<string, unknown>) => ReactNode)(design.props),
      ArchitectureCanvas,
    );

    expect(canvas).toBeDefined();
    (canvas?.props.onCommand as (value: SystemCanvasCommand) => void)(command);
    expect(app.executeCanvasCommand).toHaveBeenCalledTimes(1);
    expect(app.executeCanvasCommand).toHaveBeenCalledWith(command, undefined);
    expect(app.mutateProject).not.toHaveBeenCalled();
  });

  it("labels a route-added boundary as Add when legacy member elements have no stored positions", () => {
    const project = routeFixture();
    if (!project.architecture) throw new Error("Expected architecture fixture");
    project.architecture.elements.forEach((element) => {
      delete element.position;
      element.boundaries = ["Vehicle"];
    });
    delete project.architecture.boundaries;
    const app = routeApp(project);
    let execution: CanvasCommandExecution | undefined;
    vi.mocked(app.executeCanvasCommand).mockImplementation((command) => {
      execution = executeSystemCanvasCommand(project, command);
      return execution;
    });
    const { workspaceProps } = renderArchitectureRouteBindings(app);
    const addBoundary = findElementByProp(workspaceProps.rail, "children", "Trust zone");

    expect(addBoundary).toBeDefined();
    (addBoundary?.props.onClick as () => void)();

    expect(execution).toEqual(expect.objectContaining({
      status: "applied",
      label: "Add trust boundary",
      announcement: "Trust boundary added",
    }));
  });

  it("offers the same authoritative Group command from context and Cmd/Ctrl+G", () => {
    const app = routeApp(routeFixture());
    vi.mocked(app.executeCanvasCommand).mockImplementation(rejectedProbe);
    const initialSelectionState = routeSelectionStateFromRefs([
      { kind: "element", id: "ecu-1" },
      { kind: "element", id: "ecu-2" },
    ]);
    const { workspaceProps, commandSurfaceProps } = renderArchitectureRouteBindings(app, {
      initialSelectionState,
      initialContextMenu: {
        kind: "context",
        selection: { kind: "element", id: "ecu-1" },
        screen: { x: 20, y: 30 },
        world: { x: 200, y: 300 },
      },
    });
    const group = commandSurfaceProps.contextMenuItems.find(({ id }) => id === "group");
    expect(group).toEqual(expect.objectContaining({ label: "Group", shortcut: "⌘G", disabled: false }));
    group?.onSelect();

    const design = workspaceProps.canvas as React.ReactElement<Record<string, unknown>>;
    const canvas = findElementByType(
      (design.type as (props: Record<string, unknown>) => ReactNode)(design.props),
      ArchitectureCanvas,
    );
    (canvas?.props.onShortcutAction as (action: { kind: "group"; elementIds: string[] }) => void)({
      kind: "group",
      elementIds: ["ecu-1", "ecu-2"],
    });

    expect(app.executeCanvasCommand).toHaveBeenCalledTimes(2);
    for (const [command] of vi.mocked(app.executeCanvasCommand).mock.calls) {
      expect(command).toEqual(expect.objectContaining({
        kind: "group.create",
        group: expect.objectContaining({
          lens: "system",
          memberKeys: ["architectureElement:ecu-1", "architectureElement:ecu-2"],
        }),
      }));
    }
  });

  it("routes keyboard Ungroup through the override-clearing command path", () => {
    const project = routeFixture();
    project.canvasWorkspace!.collapsedGroupIds = ["group-1"];
    const app = routeApp(project);
    vi.mocked(app.executeCanvasCommand).mockImplementation((command) => ({
      status: "applied",
      project,
      label: "Ungroup canvas objects",
      nextSelection: null,
      announcement: "Visual group removed",
      command,
    } as CanvasCommandExecution));
    const overrideCleared = vi.fn();
    const { workspaceProps } = renderArchitectureRouteBindings(app, {
      initialSelectionState: routeSelectionStateFromRefs([{ kind: "group", id: "group-1" }]),
      initialCollapsedGroupIds: ["group-1"],
      onCollapsedOverrideCleared: overrideCleared,
    });
    const design = workspaceProps.canvas as React.ReactElement<Record<string, unknown>>;
    const canvas = findElementByType((design.type as (props: Record<string, unknown>) => ReactNode)(design.props), ArchitectureCanvas)!;

    (canvas.props.onShortcutAction as (action: { kind: "ungroup"; groupId: string }) => void)({
      kind: "ungroup",
      groupId: "group-1",
    });

    expect(app.executeCanvasCommand).toHaveBeenCalledOnce();
    expect(overrideCleared).toHaveBeenCalledOnce();
  });

  it("keeps Group labeled with an actionable disabled reason for an invalid context selection", () => {
    const app = routeApp(routeFixture());
    const { commandSurfaceProps } = renderArchitectureRouteBindings(app, {
      initialSelectionState: routeSelectionStateFromRefs([{ kind: "element", id: "ecu-1" }]),
      initialContextMenu: {
        kind: "context",
        selection: { kind: "element", id: "ecu-1" },
        screen: { x: 20, y: 30 },
        world: { x: 200, y: 300 },
      },
    });
    expect(commandSurfaceProps.contextMenuItems.find(({ id }) => id === "group")).toEqual(expect.objectContaining({
      label: "Group",
      disabled: true,
      disabledReason: "Select at least two architecture elements to create a visual group.",
    }));
  });

  it("builds one normalized group command or the same actionable rejection", () => {
    expect(canvasGroupCommand([
      { kind: "element", id: "ecu-2" },
      { kind: "element", id: "ecu-1" },
    ], 3, "group-new")).toEqual({
      status: "command",
      command: {
        kind: "group.create",
        group: {
          id: "group-new",
          lens: "system",
          name: "Visual group 4",
          memberKeys: ["architectureElement:ecu-1", "architectureElement:ecu-2"],
        },
      },
    });
    expect(canvasGroupCommand([{ kind: "element", id: "ecu-1" }], 3, "group-new")).toEqual({
      status: "rejected",
      reason: "Select at least two architecture elements to create a visual group.",
    });
  });

  it("routes boundary inspector deletion across the authoritative mixed selection", () => {
    const app = routeApp(routeFixture());
    vi.mocked(app.executeCanvasCommand).mockImplementation(rejectedProbe);
    const selectionState = routeSelectionStateFromRefs([
      { kind: "boundary", id: "zone-1" },
      { kind: "flow", id: "flow-1" },
    ]);
    const { workspaceProps } = renderArchitectureRouteBindings(app, { initialSelectionState: selectionState });
    const inspector = workspaceProps.inspector as React.ReactElement<Record<string, unknown>>;
    const tree = (inspector.type as (props: Record<string, unknown>) => ReactNode)(inspector.props);
    const remove = findElementByProp(tree, "title", "Delete trust boundary");

    expect(remove).toBeDefined();
    (remove?.props.onClick as () => void)();
    expect(app.executeCanvasCommand).toHaveBeenCalledWith({
      kind: "selection.remove",
      refs: [
        { kind: "trustBoundary", id: "zone-1" },
        { kind: "dataFlow", id: "flow-1" },
      ],
    }, undefined);
  });

  it("exposes labeled keyboard boundary resizing and dispatches one typed replacement", () => {
    const app = routeApp(routeFixture());
    vi.mocked(app.executeCanvasCommand).mockImplementation(() => ({
      status: "applied",
      project: routeFixture(),
      label: "Edit trust boundary",
      nextSelection: { kind: "boundary", id: "zone-1" },
      announcement: "Trust boundary geometry updated",
    }));
    const { workspaceProps } = renderArchitectureRouteBindings(app, {
      initialSelectionState: routeSelectionStateFromRefs([{ kind: "boundary", id: "zone-1" }]),
    });
    const inspector = workspaceProps.inspector as React.ReactElement<Record<string, unknown>>;
    const tree = (inspector.type as (props: Record<string, unknown>) => ReactNode)(inspector.props);
    const increaseWidth = findElementByProp(tree, "aria-label", "Increase Vehicle width by 20");
    const decreaseHeight = findElementByProp(tree, "aria-label", "Decrease Vehicle height by 20");

    expect(increaseWidth).toBeDefined();
    expect(decreaseHeight).toBeDefined();
    (increaseWidth?.props.onClick as () => void)();
    expect(app.executeCanvasCommand).toHaveBeenCalledTimes(1);
    expect(app.executeCanvasCommand).toHaveBeenCalledWith({
      kind: "boundary.replace-all",
      boundaries: [{ id: "zone-1", name: "Vehicle", x: 10, y: 20, width: 560, height: 260 }],
    }, undefined);
    expect(app.toast).toHaveBeenCalledWith("Trust boundary geometry updated", "success");
  });

  it("materializes one boundary resize command and refuses a stale target", () => {
    const architecture = routeFixture().architecture!;
    expect(keyboardBoundaryResizeCommand(architecture, "zone-1", "height", 20)).toEqual({
      kind: "boundary.replace-all",
      boundaries: [{ id: "zone-1", name: "Vehicle", x: 10, y: 20, width: 540, height: 280 }],
    });
    expect(keyboardBoundaryResizeCommand(architecture, "missing", "width", 20)).toBeUndefined();
  });

  it("materializes legacy boundary resize from the same default positions the canvas renders", () => {
    const architecture = {
      elements: [
        { id: "ecu-1", name: "Gateway", kind: "process" as const, description: "", boundaries: ["Vehicle"] },
        { id: "ecu-2", name: "Cloud", kind: "externalInteractor" as const, description: "", boundaries: ["Vehicle"] },
      ],
      flows: [],
    };

    expect(keyboardBoundaryResizeCommand(architecture, "derived:Vehicle", "width", 20)).toEqual({
      kind: "boundary.replace-all",
      boundaries: [{ id: "derived:Vehicle", name: "Vehicle", x: 10, y: 167, width: 1000, height: 142 }],
    });
  });

  it("rejects boundary inspector deletion when select-all contains a visual group", () => {
    const app = routeApp(routeFixture());
    vi.mocked(app.executeCanvasCommand).mockImplementation(rejectedProbe);
    const selectionState = {
      selection: { kind: "boundary" as const, id: "zone-1" },
      multi: ["ecu-1", "ecu-2"],
      refs: [
        { kind: "element" as const, id: "ecu-1" },
        { kind: "element" as const, id: "ecu-2" },
        { kind: "flow" as const, id: "flow-1" },
        { kind: "boundary" as const, id: "zone-1" },
        { kind: "group" as const, id: "group-1" },
      ],
    };
    const { workspaceProps } = renderArchitectureRouteBindings(app, { initialSelectionState: selectionState });
    const inspector = workspaceProps.inspector as React.ReactElement<Record<string, unknown>>;
    const tree = (inspector.type as (props: Record<string, unknown>) => ReactNode)(inspector.props);
    const remove = findElementByProp(tree, "title", "Delete trust boundary");

    expect(remove).toBeDefined();
    (remove?.props.onClick as () => void)();
    expect(app.executeCanvasCommand).not.toHaveBeenCalled();
    expect(app.toast).toHaveBeenCalledWith("Every selected object must support removal.", "error");
  });

  it("rejects group inspector ungroup and lock when any authoritative member is incompatible", () => {
    const app = routeApp(routeFixture());
    vi.mocked(app.executeCanvasCommand).mockImplementation(rejectedProbe);
    const selectionState = {
      selection: { kind: "group" as const, id: "group-1" },
      multi: ["ecu-1", "ecu-2"],
      refs: [
        { kind: "element" as const, id: "ecu-1" },
        { kind: "element" as const, id: "ecu-2" },
        { kind: "flow" as const, id: "flow-1" },
        { kind: "boundary" as const, id: "zone-1" },
        { kind: "group" as const, id: "group-1" },
      ],
    };
    const { workspaceProps } = renderArchitectureRouteBindings(app, { initialSelectionState: selectionState });
    const inspector = workspaceProps.inspector as React.ReactElement<Record<string, unknown>>;
    const tree = (inspector.type as (props: Record<string, unknown>) => ReactNode)(inspector.props);
    const ungroup = findElementByProp(tree, "title", "Ungroup elements");
    const lock = findElementByProp(tree, "children", "Lock positions");

    expect(ungroup).toBeDefined();
    (ungroup?.props.onClick as () => void)();
    expect(app.executeCanvasCommand).not.toHaveBeenCalled();
    expect(app.toast).toHaveBeenLastCalledWith("Every selected object must support removal.", "error");

    expect(lock).toBeDefined();
    (lock?.props.onClick as () => void)();
    expect(app.executeCanvasCommand).not.toHaveBeenCalled();
    expect(app.toast).toHaveBeenLastCalledWith("Position lock is unavailable while a data flow is selected.", "error");
  });

  it("commits inspector renames once from a meaningful draft and treats Escape/composition safely", () => {
    expect(renameCommitValue("  Renamed zone  ", "Zone")).toBe("Renamed zone");
    expect(renameCommitValue(" Zone ", "Zone")).toBeUndefined();
    expect(renameCommitValue("   ", "Zone")).toBeUndefined();
    expect(renameKeyEffect("Enter", false)).toBe("commit");
    expect(renameKeyEffect("Enter", true)).toBe("none");
    expect(renameKeyEffect("Escape", false)).toBe("revert");
    expect(renameKeyEffect("Tab", false)).toBe("none");

    const markup = renderToStaticMarkup(
      <InspectorRenameField
        objectId="zone-1"
        label="Zone name"
        value="Vehicle perimeter"
        onCommit={vi.fn()}
      />,
    );
    expect(markup).toContain('value="Vehicle perimeter"');
    expect(markup).toContain("Save name");
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Save name<\/button>/);
  });
  it("counts a single architecture selection once", () => {
    expect(architectureSelectionCount({ kind: "element", id: "ecu-1" }, [])).toBe(1);
    expect(architectureSelectionCount({ kind: "flow", id: "flow-1" }, [])).toBe(1);
    expect(architectureSelectionCount(null, [])).toBe(0);
  });

  it("deduplicates the selected element from a multi-selection", () => {
    expect(architectureSelectionCount({ kind: "element", id: "ecu-1" }, ["ecu-1", "ecu-2", "ecu-2"])).toBe(2);
    expect(architectureSelectionCount({ kind: "flow", id: "flow-1" }, ["ecu-1", "ecu-2"])).toBe(3);
    expect(architectureSelectionCount({ kind: "boundary", id: "zone-1" }, ["ecu-1"])).toBe(2);
  });

  it("does not report local selections whose model objects were removed by undo", () => {
    const exists = (candidate: { id: string }) => candidate.id === "ecu-1";
    expect(architectureSelectionCount({ kind: "element", id: "stale" }, ["ecu-1", "stale"], exists)).toBe(1);
  });

  it("summarizes validation severity with readable singular and plural labels", () => {
    expect(canvasValidationLabel(0, 0)).toBe("Model valid");
    expect(canvasValidationLabel(0, 1)).toBe("1 warning");
    expect(canvasValidationLabel(0, 2)).toBe("2 warnings");
    expect(canvasValidationLabel(1, 0)).toBe("1 error");
    expect(canvasValidationLabel(2, 3)).toBe("2 errors · 3 warnings");
  });

  it("retains the parent frame-size state object for an equal callback and replaces it for a real size change", () => {
    const current = { width: 900, height: 600 };

    expect(retainCanvasFrameSize(current, { width: 900, height: 600 })).toBe(current);
    const changed = retainCanvasFrameSize(current, { width: 920, height: 600 });
    expect(changed).toEqual({ width: 920, height: 600 });
    expect(changed).not.toBe(current);
  });

  it("preserves legitimate mixed route selection from primary, element multi, and typed select-all refs", () => {
    expect(selectedCanvasObjects({
      selection: { kind: "flow", id: "flow-1" },
      multi: ["ecu-1", "ecu-2", "ecu-1"],
      refs: [
        { kind: "flow", id: "flow-1" },
        { kind: "boundary", id: "zone-1" },
        { kind: "group", id: "group-1" },
      ],
    })).toEqual([
      { kind: "flow", id: "flow-1" },
      { kind: "element", id: "ecu-1" },
      { kind: "element", id: "ecu-2" },
      { kind: "boundary", id: "zone-1" },
      { kind: "group", id: "group-1" },
    ]);
  });

  it("preserves an authoritative typed set when activating a member and collapses when activating an outsider", () => {
    const selected = routeSelectionStateFromRefs([
      { kind: "group", id: "group-1" },
      { kind: "element", id: "ecu-1" },
      { kind: "flow", id: "flow-1" },
      { kind: "boundary", id: "zone-1" },
    ]);
    expect(selected.selection).toEqual({ kind: "element", id: "ecu-1" });
    expect(selected.multi).toEqual(["ecu-1"]);
    expect(selected.refs).toHaveLength(4);

    expect(activateRouteSelection(selected, { kind: "group", id: "group-1" })).toEqual({
      ...selected,
      selection: { kind: "group", id: "group-1" },
    });
    expect(activateRouteSelection(selected, { kind: "element", id: "outside" })).toEqual({
      selection: { kind: "element", id: "outside" },
      multi: [],
      refs: [{ kind: "element", id: "outside" }],
    });
    expect(activateRouteSelection(selected, null)).toEqual({ selection: null, multi: [], refs: [] });
  });

  it("keeps the whole authoritative selection for inspector and context actions on a selected member", () => {
    const objects = [
      { kind: "element" as const, id: "ecu-1" },
      { kind: "flow" as const, id: "flow-1" },
      { kind: "boundary" as const, id: "zone-1" },
    ];
    expect(routeActionObjects(objects, { kind: "flow", id: "flow-1" })).toEqual(objects);
    expect(routeActionObjects(objects, { kind: "element", id: "outside" })).toEqual([
      { kind: "element", id: "outside" },
    ]);
    expect(routeActionObjects(objects, null)).toEqual([]);
  });

  it("maps applied command selection into one coherent route selection update", () => {
    expect(selectionStateForCommandResult({ kind: "elements", ids: ["ecu-2", "ecu-1", "ecu-2"] })).toEqual({
      selection: { kind: "element", id: "ecu-2" },
      multi: ["ecu-2", "ecu-1"],
      refs: [],
    });
    expect(selectionStateForCommandResult({ kind: "group", id: "group-1" })).toEqual({
      selection: { kind: "group", id: "group-1" },
      multi: [],
      refs: [],
    });
  });

  it("makes Escape a keyboard alternative for cancelling click-to-place", () => {
    expect(shouldCancelCanvasPlacement("Escape", true)).toBe(true);
    expect(shouldCancelCanvasPlacement("Escape", false)).toBe(false);
    expect(shouldCancelCanvasPlacement("Enter", true)).toBe(false);
  });

  it("suspends canvas shortcuts while any transient surface owns interaction", () => {
    const idle = {
      modal: false,
      placement: false,
      picker: false,
      menu: false,
      impact: false,
      paste: false,
      appOverlay: false,
    };
    expect(canvasRouteShortcutsEnabled(idle)).toBe(true);
    for (const surface of Object.keys(idle) as (keyof typeof idle)[]) {
      expect(canvasRouteShortcutsEnabled({ ...idle, [surface]: true }), surface).toBe(false);
    }
  });

  it("silently drops an async canvas completion after project navigation or unmount", async () => {
    const navigation = deferred<"clipboard-read">();
    const operation = nextCanvasAsyncOperation(0, "project-1");
    let state = {
      mounted: true,
      generation: operation.generation,
      project: { id: "project-1", name: "Original" },
    };
    const afterNavigation = settleCanvasAsyncOperation(navigation.promise, operation, () => state);
    state = { ...state, project: { id: "project-2", name: "Other" } };
    navigation.resolve("clipboard-read");
    await expect(afterNavigation).resolves.toBeUndefined();

    const unmount = deferred<"clipboard-write">();
    const unmountOperation = nextCanvasAsyncOperation(operation.generation, "project-2");
    state = { mounted: true, generation: unmountOperation.generation, project: state.project };
    const afterUnmount = settleCanvasAsyncOperation(unmount.promise, unmountOperation, () => state);
    state = { ...state, mounted: false };
    unmount.resolve("clipboard-write");
    await expect(afterUnmount).resolves.toBeUndefined();
  });

  it("invalidates a pending clipboard settlement across the exact A to B to A transition", async () => {
    const pending = deferred<"clipboard-read">();
    let epoch = { projectId: "project-a" as string | null, epoch: 0 };
    const operation = nextCanvasAsyncOperation(0, "project-a", epoch.epoch);
    let state = {
      mounted: true,
      generation: operation.generation,
      projectEpoch: epoch.epoch,
      project: { id: "project-a" },
    };
    const completion = settleCanvasAsyncOperation(pending.promise, operation, () => state);
    epoch = advanceCanvasProjectEpoch(epoch, "project-b");
    state = { ...state, projectEpoch: epoch.epoch, project: { id: "project-b" } };
    epoch = advanceCanvasProjectEpoch(epoch, "project-a");
    state = { ...state, projectEpoch: epoch.epoch, project: { id: "project-a" } };
    pending.resolve("clipboard-read");

    await expect(completion).resolves.toBeUndefined();
    expect(epoch.epoch).toBe(2);
  });

  it("materializes an async canvas completion against the latest same-project object", async () => {
    const pending = deferred<"clipboard-read">();
    const operation = nextCanvasAsyncOperation(4, "project-1");
    let state = {
      mounted: true,
      generation: operation.generation,
      project: { id: "project-1", revision: 1 },
    };
    const completion = settleCanvasAsyncOperation(pending.promise, operation, () => state);
    state = { ...state, project: { id: "project-1", revision: 2 } };
    pending.resolve("clipboard-read");
    await expect(completion).resolves.toEqual({ value: "clipboard-read", project: { id: "project-1", revision: 2 } });
  });

  it("keeps only the newest overlapping clipboard completion", async () => {
    const older = deferred<"older">();
    const newer = deferred<"newer">();
    const first = nextCanvasAsyncOperation(0, "project-1");
    const second = nextCanvasAsyncOperation(first.generation, "project-1");
    const state = { mounted: true, generation: second.generation, project: { id: "project-1" } };
    const firstCompletion = settleCanvasAsyncOperation(older.promise, first, () => state);
    const secondCompletion = settleCanvasAsyncOperation(newer.promise, second, () => state);
    older.resolve("older");
    newer.resolve("newer");
    await expect(firstCompletion).resolves.toBeUndefined();
    await expect(secondCompletion).resolves.toEqual({ value: "newer", project: { id: "project-1" } });
  });

  it("converts only canonical System objects and never invents a group domain ref", () => {
    expect(routeObjectsToSystemRefs([
      { kind: "element", id: "ecu-1" },
      { kind: "flow", id: "flow-1" },
      { kind: "boundary", id: "zone-1" },
      { kind: "group", id: "group-1" },
    ])).toEqual([
      { kind: "architectureElement", id: "ecu-1" },
      { kind: "dataFlow", id: "flow-1" },
      { kind: "trustBoundary", id: "zone-1" },
    ]);
  });

  it("rejects spoofed legacy trust-boundary flow endpoints before picker, modal, or save", () => {
    const architecture = {
      elements: [
        { id: "gateway", name: "Gateway", kind: "process" as const, description: "", boundaries: [] },
        { id: "gateway-2", name: "Gateway 2", kind: "dataStore" as const, description: "", boundaries: [] },
        { id: "legacy-zone", name: "Legacy zone", kind: "trustBoundary" as const, description: "", boundaries: [] },
      ],
      flows: [],
    };
    expect(canvasConnectionError(architecture, "legacy-zone")).toBe(
      "Choose an ECU, data store, or external interactor as the connection source.",
    );
    expect(canvasConnectionError(architecture, "gateway", "legacy-zone")).toBe(
      "Choose an ECU, data store, or external interactor as the connection target.",
    );
    expect(canvasConnectionError(architecture, "gateway", "gateway")).toBe(
      "Choose a different connection target.",
    );
    expect(canvasConnectionError(architecture, "gateway", "missing")).toBe(
      "Choose an ECU, data store, or external interactor as the connection target.",
    );
    expect(canvasConnectionError(architecture, "gateway", "legacy-zone")).toBeTruthy();
    expect(canSaveCanvasFlow(architecture.elements, "gateway", "legacy-zone")).toBe(false);
    expect(canSaveCanvasFlow(architecture.elements, "gateway", "gateway")).toBe(false);
    expect(canSaveCanvasFlow(architecture.elements, "gateway", "")).toBe(false);
    expect(canSaveCanvasFlow(architecture.elements, "gateway", "gateway-2")).toBe(true);

    expect(canvasConnectionCandidates(architecture, "gateway").map(({ id }) => id)).toEqual(["gateway-2"]);
    const setEditing = vi.fn();
    const setConnectDraft = vi.fn();
    const toast = vi.fn();
    const ports = {
      architecture,
      placement: null,
      addStencilAt: vi.fn(),
      setPlacement: vi.fn(),
      setEditing,
      editSelection: vi.fn(),
      setConnectDraft,
      setContextMenu: vi.fn(),
      pasteCanvasObjects: vi.fn(),
      toast,
    };
    dispatchArchitectureCanvasRequest({ kind: "connect-from", sourceId: "legacy-zone" }, ports);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(setConnectDraft).not.toHaveBeenCalled();
    toast.mockClear();
    dispatchArchitectureCanvasRequest({ kind: "connect-pair", sourceId: "gateway", targetId: "legacy-zone" }, ports);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(setEditing).not.toHaveBeenCalled();
    toast.mockClear();
    dispatchArchitectureCanvasRequest({ kind: "connect-pair", sourceId: "gateway", targetId: "gateway-2" }, ports);
    expect(toast).not.toHaveBeenCalled();
    expect(setEditing).toHaveBeenCalledWith(expect.objectContaining({
      mode: "flow",
      initial: expect.objectContaining({ sourceId: "gateway", targetId: "gateway-2" }),
    }));
  });

  it("admits an operation only when every selected object supports it", () => {
    expect(canvasSelectionCapabilities([
      { kind: "element", id: "ecu-1" },
      { kind: "element", id: "ecu-2" },
    ])).toEqual({ copy: true, remove: true, fit: true, group: true, lock: true });
    expect(canvasSelectionCapabilities([
      { kind: "element", id: "ecu-1" },
      { kind: "flow", id: "flow-1" },
    ])).toEqual({ copy: true, remove: true, fit: true, group: false, lock: false });
    expect(canvasSelectionCapabilities([
      { kind: "boundary", id: "zone-1" },
      { kind: "group", id: "group-1" },
    ])).toEqual({ copy: false, remove: false, fit: true, group: false, lock: true });
  });

  it("routes remove and lock across the whole mixed route selection", () => {
    const mixed = [
      { kind: "element" as const, id: "ecu-1" },
      { kind: "flow" as const, id: "flow-1" },
    ];
    expect(routeSelectionCommand(
      { kind: "selection.remove", refs: [{ kind: "architectureElement", id: "ecu-1" }] },
      mixed,
      ["architectureElement:ecu-1"],
      new Set(),
    )).toEqual({
      status: "command",
      command: {
        kind: "selection.remove",
        refs: [
          { kind: "architectureElement", id: "ecu-1" },
          { kind: "dataFlow", id: "flow-1" },
        ],
      },
    });
    expect(routeSelectionCommand(
      { kind: "position.lock", keys: ["architectureElement:ecu-1"], locked: true },
      mixed,
      ["architectureElement:ecu-1"],
      new Set(),
    )).toEqual({ status: "rejected", reason: "Position lock is unavailable while a data flow is selected." });

    expect(routeSelectionCommand(
      { kind: "position.lock", keys: ["architectureElement:ecu-1"], locked: true },
      [{ kind: "element", id: "ecu-1" }, { kind: "element", id: "ecu-2" }],
      ["architectureElement:ecu-1", "architectureElement:ecu-2"],
      new Set(["architectureElement:ecu-1", "architectureElement:ecu-2"]),
    )).toEqual({
      status: "command",
      command: {
        kind: "position.lock",
        keys: ["architectureElement:ecu-1", "architectureElement:ecu-2"],
        locked: false,
      },
    });
  });

  it("removes a visual group only when it is the entire authoritative selection", () => {
    expect(routeSelectionCommand(
      { kind: "group.remove", id: "group-1" },
      [{ kind: "group", id: "group-1" }, { kind: "element", id: "ecu-1" }],
      [],
      new Set(),
    )).toEqual({ status: "rejected", reason: "Every selected object must support removal." });
    expect(routeSelectionCommand(
      { kind: "group.remove", id: "group-1" },
      [{ kind: "group", id: "group-1" }],
      [],
      new Set(),
    )).toEqual({ status: "command", command: { kind: "group.remove", id: "group-1" } });
  });

  it("derives deterministic group warning counts from member and incident-flow validation", () => {
    const counts = deriveGroupWarningCounts(
      [{
        id: "group-1",
        lens: "system",
        name: "Gateway cluster",
        memberKeys: ["architectureElement:ecu-1", "architectureElement:ecu-2"],
        memberIds: ["ecu-1", "ecu-2"],
        collapsed: true,
        expandedRect: { x: 0, y: 0 },
        rect: { x: 0, y: 0 },
      }],
      [
        { id: "flow-in", sourceId: "outside", targetId: "ecu-1" },
        { id: "flow-out", sourceId: "outside", targetId: "outside-2" },
      ],
      [
        { id: "warn-element", severity: "warning", entity: { kind: "element", id: "ecu-2" } },
        { id: "warn-incident", severity: "warning", entity: { kind: "flow", id: "flow-in" } },
        { id: "error-incident", severity: "error", entity: { kind: "flow", id: "flow-in" } },
        { id: "warn-outside", severity: "warning", entity: { kind: "flow", id: "flow-out" } },
      ],
    );

    expect([...counts]).toEqual([["group-1", 2]]);
  });

  it("routes confirmation, stale refresh, rejection, and apply through one latest-project dispatcher", () => {
    const command: SystemCanvasCommand = {
      kind: "selection.remove",
      refs: [{ kind: "architectureElement", id: "ecu-1" }],
    };
    const confirmation = {
      status: "confirmation",
      command,
      affectedRefs: [{ kind: "architectureElement", id: "ecu-1" }],
      warnings: [],
      label: "Remove canvas object",
      nextSelection: null,
      impact: {
        roots: [{ kind: "architectureElement", id: "ecu-1" }],
        items: [{
          category: "architecture",
          consequence: "remove",
          ref: { kind: "architectureElement", id: "ecu-1" },
          label: "Gateway",
          detail: "The selected architecture element will be removed.",
        }],
      },
      impactKey: "impact-v1",
    } satisfies Extract<CanvasCommandExecution, { status: "confirmation" }>;
    const refreshed = { ...confirmation, impactKey: "impact-v2" };
    const applied = {
      status: "applied",
      project: { id: "project-1" },
      label: "Remove canvas object",
      nextSelection: null,
      announcement: "1 canvas object removed",
    } as CanvasCommandExecution;
    const rejected = {
      status: "rejected",
      command,
      affectedRefs: [],
      warnings: [],
      reason: "Canvas object no longer exists.",
    } satisfies Extract<CanvasCommandExecution, { status: "rejected" }>;
    const executeCanvasCommand = vi.fn()
      .mockReturnValueOnce(confirmation)
      .mockReturnValueOnce(refreshed)
      .mockReturnValueOnce(rejected)
      .mockReturnValueOnce(applied);
    const setPendingImpact = vi.fn();
    const setSelectionState = vi.fn();
    const toast = vi.fn();
    const runCanvasCommand = createCanvasCommandRunner({
      executeCanvasCommand,
      setPendingImpact,
      setSelectionState,
      toast,
    });

    runCanvasCommand(command);
    runCanvasCommand(command, "impact-v1");
    runCanvasCommand(command, "impact-v2");
    runCanvasCommand(command, "impact-v2");

    expect(executeCanvasCommand.mock.calls).toEqual([
      [command, undefined],
      [command, "impact-v1"],
      [command, "impact-v2"],
      [command, "impact-v2"],
    ]);
    expect(setPendingImpact.mock.calls).toEqual([[confirmation], [refreshed], [null]]);
    expect(setSelectionState).toHaveBeenCalledTimes(1);
    expect(setSelectionState).toHaveBeenCalledWith(selectionStateForCommandResult(null));
    expect(toast.mock.calls).toEqual([
      ["Canvas object no longer exists.", "error"],
      ["1 canvas object removed", "success"],
    ]);
  });

  it("preserves the current group inspector after a successful position lock", () => {
    const command: SystemCanvasCommand = {
      kind: "position.lock",
      keys: ["architectureElement:ecu-1", "architectureElement:ecu-2"],
      locked: true,
    };
    const setSelectionState = vi.fn();
    const setPendingImpact = vi.fn();
    const toast = vi.fn();
    const runCanvasCommand = createCanvasCommandRunner({
      executeCanvasCommand: vi.fn(() => ({
        status: "applied",
        project: { id: "project-1" },
        label: "Lock positions",
        nextSelection: null,
        announcement: "2 positions locked",
      } as CanvasCommandExecution)),
      setPendingImpact,
      setSelectionState,
      toast,
    });

    expect(runCanvasCommand(command).status).toBe("applied");
    expect(setSelectionState).not.toHaveBeenCalled();
    expect(setPendingImpact).toHaveBeenCalledWith(null);
    expect(toast).toHaveBeenCalledWith("2 positions locked", "success");
  });

  it("renders the real context, picker, impact, and external-paste command surfaces", () => {
    const command: SystemCanvasCommand = {
      kind: "selection.remove",
      refs: [{ kind: "architectureElement", id: "ecu-1" }],
    };
    const impact = {
      status: "confirmation" as const,
      command,
      affectedRefs: command.refs,
      warnings: [],
      label: "Remove canvas object",
      nextSelection: null,
      impact: {
        roots: command.refs,
        items: [{
          category: "architecture" as const,
          consequence: "remove" as const,
          ref: command.refs[0],
          label: "Gateway",
          detail: "The selected architecture element will be removed.",
        }],
      },
      impactKey: "impact-v1",
    };
    const markup = renderToStaticMarkup(
      <ArchitectureCommandSurfaces
        contextMenu={{ kind: "context", selection: { kind: "element", id: "ecu-1" }, screen: { x: 20, y: 30 }, world: { x: 200, y: 300 } }}
        contextMenuItems={[{ id: "remove", label: "Remove", onSelect: vi.fn() }]}
        onCloseContext={vi.fn()}
        connectOpen
        compatibleTargets={[{ ref: { kind: "architectureElement", id: "ecu-2" }, label: "Brake ECU", kindLabel: "Process / ECU" }]}
        onConnectTarget={vi.fn()}
        onCloseConnect={vi.fn()}
        pendingImpact={impact}
        onCancelImpact={vi.fn()}
        onConfirmImpact={vi.fn()}
        externalPaste={{ kind: "external", format: "json", text: '{"name":"external"}' }}
        onCloseExternalPaste={vi.fn()}
      />,
    );

    expect(markup).toContain('role="menu"');
    expect(markup).toContain("Compatible connection targets");
    expect(markup).toContain("Removal impact");
    expect(markup).toContain("External JSON detected");
  });
});
