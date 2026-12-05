import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Architecture, ArchElement, CanvasLayerVisibility, CanvasPosition, ElementKind, TrustBoundaryRegion } from "../lib/types";
import type { GeneratedThreat } from "../lib/dfd";
import {
  IconConnect, IconFit, IconFlow, IconLayout, IconLock, IconNetwork, IconZoomIn, IconZoomOut,
} from "./icons";
import { ArchitectureElementIcon } from "./ArchitectureElementIcon";
import {
  defaultPosition,
  flowCurve,
  NODE_HEIGHT,
  NODE_WIDTH,
} from "../lib/canvas-geometry";
import type { AttackTrace } from "../lib/attack-trace";
import {
  coverageGaps,
  factsFor,
  flowCoverageGaps,
  overlaySummary,
  riskBand,
  type OverlayMode,
  type ThreatIndex,
} from "../lib/canvas-overlays";
import { obstaclesForFlow, routeAround } from "../lib/canvas-routing";
import { alignRects, distributeRects, marqueeHits, toggleSelected, type AlignMode } from "../lib/canvas-align";
import {
  curveMidpoint,
  curvePath,
  placeFlowLabels,
  type FlowCurve,
  type LabelPlacement,
} from "../lib/canvas-labels";
import {
  materializeRegions,
  nestingDepth,
  normalizeRegion,
  resizeRegion,
  RESIZE_HANDLES,
  type ResizeHandle,
} from "../lib/canvas-boundaries";
import {
  alignmentGuides,
  canvasFitBounds,
  commitFittedViewport,
  fitViewportIfPossible,
  GRID,
  IDENTITY,
  layeredLayout,
  MAX_SCALE,
  MIN_SCALE,
  panBy,
  rectFromCorners,
  screenToWorld,
  worldToScreen,
  snapTo,
  zoomAround,
  type Viewport,
} from "../lib/canvas-viewport";
import type { SystemCanvasCommand } from "../lib/tara-canvas-commands";
import {
  projectFlowThroughGroups,
  type ProjectedGroupFlow,
  type ResolvedCanvasGroup,
  type ResolvedCanvasGroups,
} from "../lib/tara-canvas-groups";
import { isTextEntryTarget } from "../lib/shortcuts";
import {
  hasSystemCanvasStencilType,
  type SystemCanvasStencil,
} from "../lib/tara-canvas-stencil";
import { CanvasMinimap } from "./canvas/CanvasMinimap";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  WORLD_MARGIN,
  WORLD_MAX,
  canStartGeometryDrag,
  canvasActivatedPlacementRequest,
  canvasArrangementValidity,
  canvasBackgroundRequest,
  canvasBoundaryCommand,
  canvasContextRequest,
  canvasDraftCancellationAnnouncement,
  canvasDraftRoute,
  canvasDraftTargetIsValid,
  canvasEditingKeyEffect,
  canvasEffectiveSelectionRefs,
  canvasEffectiveShortcutSelection,
  canvasGroupKeyboardNudge,
  canvasGroupMoveCommand,
  canvasGroupTranslation,
  canvasLockKeysForSelection,
  canvasMoveCommand,
  canvasObjectKeyEffect,
  canvasRootKeyDecision,
  canvasSelectionActivation,
  canvasSelectionBounds,
  canvasStencilDrop,
  canvasWorldPosition,
  commitCanvasViewport,
  constrain,
  focusKey,
  focusOrder,
  isCompatibleConnectionSource,
  isCompatibleConnectionTarget,
  nextCanvasFocusIndex,
  nudgeAnnouncement,
  regionsFor,
  reportCanvasFrameSize,
  resolveRovingIndex,
  sameCanvasFrameSize,
  selectionAnnouncement,
  shouldCommitPointerDraft,
  visibleSelectableRefs,
  type ArchitectureObjectRef,
  type ArchitectureSelection,
  type CanvasDraftTarget,
  type CanvasShortcutAction,
  type CanvasUiRequest,
} from "./architecture-canvas-helpers";

interface ArchitectureCanvasProps {
  architecture: Architecture;
  selected: ArchitectureSelection;
  highlightedThreat?: GeneratedThreat | null;
  interactive?: boolean;
  compact?: boolean;
  onSelect: (selection: ArchitectureSelection) => void;
  onMove?: (elementId: string, position: CanvasPosition) => void;
  onLayout?: (positions: Map<string, CanvasPosition>) => void;
  onBoundaries?: (regions: TrustBoundaryRegion[]) => void;
  overlay?: OverlayMode;
  threatIndex?: ThreatIndex | null;
  trace?: AttackTrace | null;
  multi?: string[];
  onMulti?: (ids: string[]) => void;
  onMoveMany?: (moves: Map<string, CanvasPosition>) => void;
  describedById?: string;
  initialViewport?: Viewport;
  viewport?: Viewport;
  onViewportChange?: (viewport: Viewport) => void;
  onFrameSizeChange?: (size: { width: number; height: number }) => void;
  showMinimap?: boolean;
  layers?: CanvasLayerVisibility;
  onMinimapNavigationStart?: () => void;
  onFitNavigationStart?: () => void;
  onCommand?: (command: SystemCanvasCommand) => void;
  onRequest?: (request: CanvasUiRequest) => void;
  onShortcutAction?: (action: CanvasShortcutAction) => void;
  onSelectAll?: (refs: ArchitectureObjectRef[]) => void;
  onStencilDrop?: (stencil: SystemCanvasStencil, position: CanvasPosition) => void;
  activePlacement?: boolean;
  selectionRefs?: readonly ArchitectureObjectRef[];
  resolvedGroups?: ResolvedCanvasGroups;
  lockedObjectKeys?: ReadonlySet<string>;
  compatibleTargetIds?: ReadonlySet<string>;
  compatibleSourceIds?: ReadonlySet<string>;
  groupWarningCounts?: ReadonlyMap<string, number>;
  shortcutsEnabled?: boolean;
}

const ALIGN_TITLES: Record<AlignMode, string> = {
  left: "Align left edges", hcenter: "Align horizontal centres", right: "Align right edges",
  top: "Align top edges", vmiddle: "Align vertical centres", bottom: "Align bottom edges",
};
const ALIGN_SHORT: Record<AlignMode, string> = {
  left: "⇤", hcenter: "⇔", right: "⇥", top: "⇡", vmiddle: "⇕", bottom: "⇣",
};

const KIND_LABELS: Record<ElementKind, string> = {
  process: "Process / ECU",
  dataStore: "Data store",
  externalInteractor: "External interactor",
  trustBoundary: "Trust boundary",
};

export function SelectionAnnouncer({
  architecture,
  selected,
  multi = [],
  selectionRefs,
  resolvedGroups,
  layers,
}: {
  architecture: Architecture;
  selected: ArchitectureSelection;
  multi?: readonly string[];
  selectionRefs?: readonly ArchitectureObjectRef[];
  resolvedGroups?: ResolvedCanvasGroups;
  layers?: CanvasLayerVisibility;
}) {
  const refs = canvasEffectiveSelectionRefs(selected, multi, selectionRefs);
  return <span className="sr-only" aria-live="polite" aria-atomic="true">{selectionAnnouncement(architecture, selected, resolvedGroups, refs, layers)}</span>;
}

type CanvasActiveDraft =
  | {
    kind: "node"; pointerId: number; id: string; startX: number; startY: number;
    origin: CanvasPosition; position: CanvasPosition; groupOrigins: Map<string, CanvasPosition> | null;
  }
  | {
    kind: "group"; pointerId: number; id: string; startX: number; startY: number;
    originRect: ResolvedCanvasGroup["rect"]; origins: Map<string, CanvasPosition>; delta: CanvasPosition;
    objectKeys: readonly string[]; collapsed: boolean;
  }
  | {
    kind: "boundary"; pointerId: number; id: string; handle: ResizeHandle | null;
    startX: number; startY: number; origin: TrustBoundaryRegion;
    geometry: { x: number; y: number; width: number; height: number };
  }
  | { kind: "marquee"; pointerId: number; start: CanvasPosition; current: CanvasPosition }
  | { kind: "pan"; pointerId: number; startX: number; startY: number; origin: Viewport; moved: boolean }
  | { kind: "connect"; pointerId: number; sourceId: string; targetId: string | null };

export function ArchitectureCanvas({
  architecture,
  selected,
  highlightedThreat,
  interactive = false,
  compact = false,
  onSelect,
  onMove,
  onLayout,
  onBoundaries,
  overlay = "none",
  threatIndex = null,
  trace = null,
  multi = [],
  onMulti,
  onMoveMany,
  describedById,
  initialViewport,
  viewport: controlledViewport,
  onViewportChange,
  onFrameSizeChange,
  showMinimap = false,
  layers,
  onMinimapNavigationStart,
  onFitNavigationStart,
  onCommand,
  onRequest,
  onShortcutAction,
  onSelectAll,
  onStencilDrop,
  activePlacement = false,
  selectionRefs,
  resolvedGroups,
  lockedObjectKeys = new Set<string>(),
  compatibleTargetIds = new Set<string>(),
  compatibleSourceIds,
  groupWarningCounts,
  shortcutsEnabled = true,
}: ArchitectureCanvasProps) {
  // A controlled parent can lag or decline `onMulti([])` after selecting a
  // group. Keep that stale element set out of every rendered and actionable
  // canvas path while preserving the prop so selection activation can still
  // request the clear from parents that expose the compatibility callback.
  const actionableMulti = selected?.kind === "group" ? [] : multi;
  const [activeDraft, setActiveDraft] = useState<CanvasActiveDraft | null>(null);
  const activeDraftRef = useRef<CanvasActiveDraft | null>(null);
  // The Alt+Arrow nudge announcement (M8). Its own live region, separate
  // from SelectionAnnouncer's: a nudge and a selection are different events,
  // and pushing both through one region would mean a nudge that lands on the
  // text already there (re-selecting the same item, say) silently announces
  // nothing. Mounts empty, like every other live region in this app.
  const [nudgeText, setNudgeText] = useState("");
  const [focusedElementId, setFocusedElementId] = useState<string | null>(null);
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);

  const replaceActiveDraft = (next: CanvasActiveDraft | null) => {
    activeDraftRef.current = next;
    setActiveDraft(next);
  };
  const startActiveDraft = (
    event: Pick<React.PointerEvent, "pointerId" | "button" | "isPrimary">,
    draft: CanvasActiveDraft,
  ): boolean => {
    const owner = activeDraftRef.current
      ? { kind: activeDraftRef.current.kind, pointerId: activeDraftRef.current.pointerId }
      : null;
    const route = canvasDraftRoute(owner, {
      type: "start", kind: draft.kind, pointerId: event.pointerId, button: event.button, isPrimary: event.isPrimary,
    });
    if (route.effect !== "start") return false;
    replaceActiveDraft(draft);
    return true;
  };

  // The canvas's roving tab stop (Spec §4.5): elements and flows are one
  // stop, not dozens. Deliberately keyed to whichever item last *received
  // DOM focus* rather than to `selected` -- see Shell.tsx's SidebarNav for
  // why: syncing it to selection instead would mean arrowing to a
  // different item and tabbing away and back lands on the *selected*
  // item's button, not the one focus was actually left on.
  //
  // Held as a `focusKey` identity string, not a numeric array position --
  // see `resolveRovingIndex` above for why a numeric position drifts out of
  // sync with the button that's actually DOM-focused the moment a nudge or
  // deletion re-sorts `order` out from under it.
  const order = useMemo(() => focusOrder(architecture, resolvedGroups).filter((item) => {
    if (item.kind === "element") return layers?.elements !== false;
    if (item.kind === "flow") return layers?.flows !== false;
    if (item.kind === "boundary") return layers?.trustBoundaries !== false;
    return layers?.analystGroups !== false;
  }), [architecture, layers, resolvedGroups]);
  const orderIndexById = useMemo(() => {
    const map = new Map<string, number>();
    order.forEach((item, index) => map.set(focusKey(item), index));
    return map;
  }, [order]);
  const [rovingKey, setRovingKey] = useState<string>(() => {
    if (selected && orderIndexById.has(focusKey(selected))) return focusKey(selected);
    return order.length > 0 ? focusKey(order[0]) : "";
  });
  const effectiveRovingIndex = resolveRovingIndex(order, rovingKey);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Executes a `canvasKeyEffect` decision against the DOM/model. The parts
  // of this that are genuinely unpinnable under this repo's DOM-less
  // "node" test environment -- the literal `element.focus()` call, the
  // `onMove` model write -- live only here; the decision itself (which
  // effect a given keydown should produce) is the pure, fully-unit-tested
  // `canvasKeyEffect` above. Shared by both element and flow buttons
  // (`nudgeTarget` omitted for flows, which can never be nudged) so
  // Alt+Arrow's "blocked" case can't drift between the two button types
  // (Task 9 review, I3).
  // Writes one region back through `onBoundaries`, materializing the rest in
  // the same call -- see canvas-boundaries.ts on why the first edit freezes
  // every region rather than only the one touched.
  const commitBoundary = (next: TrustBoundaryRegion) => {
    const materialized = materializeRegions(boundaries).map((region) => (region.id === next.id ? { ...region, ...next } : region));
    if (onCommand) onCommand(canvasBoundaryCommand(materialized));
    else onBoundaries?.(materialized);
  };

  const onCanvasKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    orderPos: number,
    nudgeTarget?: { element: ArchElement; position: CanvasPosition },
    boundaryTarget?: TrustBoundaryRegion,
    groupTarget?: ResolvedCanvasGroup,
  ) => {
    if (orderPos < 0) return;
    // A boundary is nudgeable on exactly the same terms an element is, so the
    // whole Alt+Arrow contract (including "blocked" when it cannot move)
    // applies to it unchanged rather than growing a second code path.
    const targetKeys = nudgeTarget
      ? [`architectureElement:${nudgeTarget.element.id}`]
      : boundaryTarget ? [`trustBoundary:${boundaryTarget.id}`] : groupTarget?.memberKeys ?? [];
    const canMove = Boolean((nudgeTarget || boundaryTarget || groupTarget) && canStartGeometryDrag(
      interactive,
      Boolean(onCommand || (nudgeTarget ? onMove : boundaryTarget ? onBoundaries : undefined)),
      targetKeys,
      lockedObjectKeys,
    ));
    const effect = canvasObjectKeyEffect(event.key, event.altKey, canMove, shortcutsEnabled);
    if (effect.kind === "none") return;
    // Every other case -- move, nudge, or an Alt+Arrow this item can't act
    // on -- must never reach the browser: Alt+Left/Right is Back/Forward on
    // Chromium/WebView2, and plain arrows must not scroll the page.
    event.preventDefault();
    if (effect.kind === "move") {
      const next = nextCanvasFocusIndex(order.length, orderPos, effect.delta);
      const nextItem = order[next];
      if (nextItem) setRovingKey(focusKey(nextItem));
      itemRefs.current[next]?.focus();
      return;
    }
    if (effect.kind === "nudge" && boundaryTarget) {
      const step = event.shiftKey ? 20 : 8;
      const next = {
        ...boundaryTarget,
        x: Math.max(0, boundaryTarget.x + effect.dx * step),
        y: Math.max(0, boundaryTarget.y + effect.dy * step),
      };
      if (!shouldCommitPointerDraft("pointerup", boundaryTarget, next)) return;
      commitBoundary(next);
      setNudgeText(nudgeAnnouncement(boundaryTarget.name, { x: next.x, y: next.y }));
      return;
    }
    if (effect.kind === "nudge" && nudgeTarget) {
      const step = event.shiftKey ? 20 : 8;
      const next = constrain({
        x: nudgeTarget.position.x + effect.dx * step,
        y: nudgeTarget.position.y + effect.dy * step,
      });
      if (!shouldCommitPointerDraft("pointerup", nudgeTarget.position, next)) return;
      const moves = new Map([[nudgeTarget.element.id, next]]);
      if (onCommand) onCommand(canvasMoveCommand(moves));
      else onMove?.(nudgeTarget.element.id, next);
      // M8: announce the move. A state write from an event handler, never
      // from the render path.
      setNudgeText(nudgeAnnouncement(nudgeTarget.element.name, next));
      return;
    }
    if (effect.kind === "nudge" && groupTarget) {
      const result = canvasGroupKeyboardNudge(
        groupTarget,
        positions,
        effect,
        event.shiftKey,
        lockedObjectKeys,
      );
      if (!result || !onCommand) return;
      onCommand(result.command);
      setNudgeText(nudgeAnnouncement(groupTarget.name, result.position));
    }
    // "blocked": already prevented above; there is nothing left to do --
    // deliberately not falling through to roving navigation (I3).
  };

  const positions = useMemo(() => {
    const next = new Map<string, CanvasPosition>();
    architecture.elements.forEach((element, index) => {
      next.set(element.id, element.position ?? defaultPosition(index, architecture.elements.length));
    });
    if (activeDraft?.kind === "node") {
      next.set(activeDraft.id, activeDraft.position);
      // Everything else in the group follows the dragged node by the same
      // delta, so a multi-drag stays rigid instead of each node snapping to
      // its own grid line independently.
      if (activeDraft.groupOrigins) {
        const dx = activeDraft.position.x - (activeDraft.groupOrigins.get(activeDraft.id)?.x ?? activeDraft.position.x);
        const dy = activeDraft.position.y - (activeDraft.groupOrigins.get(activeDraft.id)?.y ?? activeDraft.position.y);
        for (const [id, origin] of activeDraft.groupOrigins) {
          if (id === activeDraft.id) continue;
          next.set(id, constrain({ x: origin.x + dx, y: origin.y + dy }));
        }
      }
    }
    if (activeDraft?.kind === "group") {
      const group = resolvedGroups?.groupById.get(activeDraft.id);
      const translation = group ? canvasGroupTranslation(group, activeDraft.origins, activeDraft.delta) : undefined;
      for (const [id, position] of translation?.positions ?? []) next.set(id, position);
    }
    return next;
  }, [architecture.elements, activeDraft, resolvedGroups]);

  const byId = useMemo(() => new Map(architecture.elements.map((element) => [element.id, element])), [architecture.elements]);
  const visibleElements = useMemo(
    () => layers?.elements === false
      ? []
      : architecture.elements.filter((element) => !resolvedGroups?.hiddenElementIds.has(element.id)),
    [architecture.elements, layers?.elements, resolvedGroups],
  );
  const visibleFlows = useMemo(
    () => layers?.flows === false
      ? []
      : architecture.flows.filter((flow) => !resolvedGroups?.hiddenFlowIds.has(flow.id)),
    [architecture.flows, layers?.flows, resolvedGroups],
  );
  const visibleGroups = useMemo(
    () => layers?.analystGroups === false ? [] : resolvedGroups?.groups ?? [],
    [layers?.analystGroups, resolvedGroups],
  );
  const collapsedGroups = useMemo(
    () => visibleGroups.filter((group) => group.collapsed),
    [visibleGroups],
  );
  const groupPreviewRects = useMemo(() => new Map((resolvedGroups?.groups ?? []).map((group) => {
    const delta = activeDraft?.kind === "group" && activeDraft.id === group.id ? activeDraft.delta : { x: 0, y: 0 };
    return [group.id, {
      ...group.rect,
      x: group.rect.x + delta.x,
      y: group.rect.y + delta.y,
    }];
  })), [resolvedGroups, activeDraft]);
  const collapsedGroupRects = useMemo(() => new Map(collapsedGroups.map((group) => [
    group.id,
    groupPreviewRects.get(group.id) ?? group.rect,
  ])), [collapsedGroups, groupPreviewRects]);
  // Draft geometry while a boundary is being dragged or resized, so the box
  // tracks the pointer without a model write per frame.
  const boundaries = useMemo(() => {
    const resolved = regionsFor({ ...architecture, elements: architecture.elements }, positions);
    if (activeDraft?.kind !== "boundary") return resolved;
    return resolved.map((region) => (region.id === activeDraft.id ? { ...region, ...activeDraft.geometry } : region));
  }, [architecture, positions, activeDraft]);
  const visibleBoundaries = useMemo(
    () => layers?.trustBoundaries === false ? [] : boundaries,
    [boundaries, layers?.trustBoundaries],
  );
  const boundaryDepth = useMemo(() => nestingDepth(boundaries), [boundaries]);

  const traceStep = useMemo(() => {
    const map = new Map<string, number>();
    trace?.steps.forEach((step, index) => map.set(step.elementId, index + 1));
    return map;
  }, [trace]);

  const traceClass = (kind: "element" | "flow", id: string) => {
    if (!trace || trace.steps.length === 0) return "";
    const onRoute = kind === "element" ? trace.elementIds.has(id) : trace.flowIds.has(id);
    return onRoute ? " is-traced" : " is-off-route";
  };

  const gaps = useMemo(
    () => (overlay === "coverage" ? coverageGaps(architecture, threatIndex) : new Set<string>()),
    [overlay, architecture, threatIndex],
  );
  const flowGaps = useMemo(
    () => (overlay === "coverage" ? flowCoverageGaps(architecture, threatIndex) : new Set<string>()),
    [overlay, architecture, threatIndex],
  );

  // The overlay class an object carries. Risk reuses the product's existing
  // risk ramp -- `risk-critical` means the same red here as on a risk pill in
  // a table -- so the diagram teaches no second colour vocabulary.
  const overlayClass = (kind: "element" | "flow", id: string) => {
    if (overlay === "none") return "";
    if (overlay === "coverage") {
      return (kind === "element" ? gaps.has(id) : flowGaps.has(id)) ? " overlay-gap" : " overlay-covered";
    }
    return ` overlay-risk overlay-${riskBand(factsFor(threatIndex, kind, id))}`;
  };
  const threatElementIds = highlightedThreat
    ? new Set([highlightedThreat.interaction.sourceId, highlightedThreat.interaction.targetId].filter((value): value is string => Boolean(value)))
    : null;

  // ---- viewport ----------------------------------------------------------
  //
  // The diagram is drawn once, in world pixels, inside a single transformed
  // layer. Before this it was positioned in percentages of the container
  // (`left: ${x / 10}%`) over an SVG with preserveAspectRatio="none", so the
  // whole diagram sheared with the container's aspect ratio: node boxes
  // stretched while the text inside them did not, and flows met their nodes at
  // an angle that changed with the window. One uniform scale cannot do that,
  // and it is what makes zoom and pan possible at all.
  const frameRef = useRef<HTMLDivElement | null>(null);
  const controlled = controlledViewport !== undefined;
  const suppliedInitialViewport = initialViewport !== undefined || controlled;
  const [internalViewport, setInternalViewport] = useState<Viewport>(() => initialViewport ?? IDENTITY);
  const viewport = controlledViewport ?? internalViewport;
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const reportedFrameSizeRef = useRef(frameSize);
  const onFrameSizeChangeRef = useRef(onFrameSizeChange);
  const [guides, setGuides] = useState<{ vertical: number[]; horizontal: number[] }>({ vertical: [], horizontal: [] });
  const commitViewport = useCallback((next: Viewport) => {
    commitCanvasViewport({ controlled, next, setInternalViewport, onViewportChange });
  }, [controlled, onViewportChange]);

  const cancelActiveDraft = (event: { type: "escape" } | { type: "lostpointercapture"; pointerId: number }): boolean => {
    const draft = activeDraftRef.current;
    const owner = draft ? { kind: draft.kind, pointerId: draft.pointerId } : null;
    if (canvasDraftRoute(owner, event).effect !== "cancel") return false;
    replaceActiveDraft(null);
    setGuides({ vertical: [], horizontal: [] });
    const announcement = canvasDraftCancellationAnnouncement(draft!.kind, event.type === "escape" ? "escape" : "passive");
    if (announcement) setNudgeText(announcement);
    return true;
  };

  useLayoutEffect(() => {
    const draft = activeDraftRef.current;
    if (!draft) return;
    let target: CanvasDraftTarget;
    let geometryEnabled = false;
    if (draft.kind === "node") {
      const memberIds = draft.groupOrigins ? [...draft.groupOrigins.keys()] : [draft.id];
      target = {
        kind: "node",
        id: draft.id,
        memberIds,
        objectKeys: memberIds.map((id) => `architectureElement:${id}`),
      };
      geometryEnabled = interactive && Boolean(onCommand || (memberIds.length > 1 ? onMoveMany : onMove));
    } else if (draft.kind === "group") {
      target = {
        kind: "group",
        id: draft.id,
        memberIds: [...draft.origins.keys()],
        objectKeys: draft.objectKeys,
        collapsed: draft.collapsed,
      };
      geometryEnabled = interactive && Boolean(onCommand);
    } else if (draft.kind === "boundary") {
      target = { kind: "boundary", id: draft.id, objectKeys: [`trustBoundary:${draft.id}`] };
      geometryEnabled = interactive && Boolean(onCommand || onBoundaries);
    } else if (draft.kind === "connect") {
      target = { kind: "connect", sourceId: draft.sourceId, targetId: draft.targetId };
    } else {
      target = { kind: draft.kind };
    }
    const valid = canvasDraftTargetIsValid(target, {
      geometryEnabled,
      multiEnabled: interactive && Boolean(onMulti),
      connectionEnabled: interactive && Boolean(onRequest)
        && target.kind === "connect"
        && Boolean(architecture.elements.find(({ id }) => id === target.sourceId))
        && (architecture.elements.find(({ id }) => id === target.sourceId)?.kind !== "trustBoundary")
        && (compatibleSourceIds === undefined || compatibleSourceIds.has(target.sourceId)),
      elementIds: new Set(architecture.elements.map(({ id }) => id)),
      visibleElementIds: new Set(visibleElements.map(({ id }) => id)),
      boundaryIds: new Set(visibleBoundaries.map(({ id }) => id)),
      groups: new Map(visibleGroups.map((group) => [group.id, {
        collapsed: group.collapsed,
        memberIds: group.memberIds,
      }])),
      lockedObjectKeys,
    });
    if (!valid) {
      replaceActiveDraft(null);
      setGuides({ vertical: [], horizontal: [] });
    }
  }, [
    architecture.elements, compatibleSourceIds, interactive, lockedObjectKeys, onBoundaries, onCommand,
    onMove, onMoveMany, onMulti, onRequest, visibleBoundaries, visibleElements, visibleGroups,
  ]);

  const nodeRects = useMemo(() => [
    ...visibleElements.map((element) => {
      const position = positions.get(element.id)!;
      return { id: element.id, x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT };
    }),
    ...collapsedGroups.map((group) => ({
      id: `group:${group.id}`,
      x: collapsedGroupRects.get(group.id)!.x,
      y: collapsedGroupRects.get(group.id)!.y,
      width: collapsedGroupRects.get(group.id)!.width ?? NODE_WIDTH,
      height: collapsedGroupRects.get(group.id)!.height ?? NODE_HEIGHT,
    })),
  ], [visibleElements, positions, collapsedGroups, collapsedGroupRects]);

  const visualFlows = useMemo(() => new Map(visibleFlows.flatMap((flow) => {
    const projected: ProjectedGroupFlow = resolvedGroups ? projectFlowThroughGroups(flow, resolvedGroups) : flow;
    const canonicalSource = positions.get(flow.sourceId);
    const canonicalTarget = positions.get(flow.targetId);
    if (!canonicalSource || !canonicalTarget) return [];
    const sourceGroupRect = projected.sourceGroupId ? collapsedGroupRects.get(projected.sourceGroupId) : undefined;
    const targetGroupRect = projected.targetGroupId ? collapsedGroupRects.get(projected.targetGroupId) : undefined;
    const source = sourceGroupRect
      ? { x: sourceGroupRect.x, y: sourceGroupRect.y }
      : projected.sourcePosition
        ? { x: projected.sourcePosition.x - NODE_WIDTH / 2, y: projected.sourcePosition.y - NODE_HEIGHT / 2 }
      : canonicalSource;
    const target = targetGroupRect
      ? { x: targetGroupRect.x, y: targetGroupRect.y }
      : projected.targetPosition
        ? { x: projected.targetPosition.x - NODE_WIDTH / 2, y: projected.targetPosition.y - NODE_HEIGHT / 2 }
      : canonicalTarget;
    return [[flow.id, {
      source,
      target,
      sourceVisualId: projected.sourceGroupId ? `group:${projected.sourceGroupId}` : flow.sourceId,
      targetVisualId: projected.targetGroupId ? `group:${projected.targetGroupId}` : flow.targetId,
      sourceName: projected.sourceGroupId
        ? resolvedGroups?.groupById.get(projected.sourceGroupId)?.name ?? "Unknown"
        : byId.get(flow.sourceId)?.name ?? "Unknown",
      targetName: projected.targetGroupId
        ? resolvedGroups?.groupById.get(projected.targetGroupId)?.name ?? "Unknown"
        : byId.get(flow.targetId)?.name ?? "Unknown",
    }] as const];
  })), [visibleFlows, resolvedGroups, positions, byId, collapsedGroupRects]);

  const fitBounds = useMemo(() => canvasFitBounds({
    nodes: visibleElements.map((element) => {
      const position = positions.get(element.id)!;
      return { x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT };
    }),
    flowEndpoints: visibleFlows.flatMap((flow) => {
      const visual = visualFlows.get(flow.id);
      return visual ? [
        { x: visual.source.x, y: visual.source.y, width: NODE_WIDTH, height: NODE_HEIGHT },
        { x: visual.target.x, y: visual.target.y, width: NODE_WIDTH, height: NODE_HEIGHT },
      ] : [];
    }),
    boundaries: visibleBoundaries,
    groups: collapsedGroups.map((group) => {
      const rect = collapsedGroupRects.get(group.id) ?? group.rect;
      return { x: rect.x, y: rect.y, width: rect.width ?? NODE_WIDTH, height: rect.height ?? NODE_HEIGHT };
    }),
  }), [
    collapsedGroupRects, collapsedGroups, positions, visibleBoundaries,
    visibleElements, visibleFlows, visualFlows,
  ]);

  // Flows are routed around the nodes they would otherwise cross, once, here.
  // The drawn path and the label anchor both read from this map, so a bowed
  // flow keeps its label on the line it actually takes.
  //
  // While a node/group drag is in flight, positions change on every
  // pointermove, and routing every flow around every obstacle per pixel of
  // drag is what made large diagrams jank. A drag only needs the flows to
  // follow their endpoints, so during one the curves are plain endpoint
  // curves; the memo recomputes with full routing once on drop.
  const dragInFlight = activeDraft?.kind === "node" || activeDraft?.kind === "group";
  const flowCurves = useMemo(() => {
    const map = new Map<string, FlowCurve>();
    for (const flow of visibleFlows) {
      const visual = visualFlows.get(flow.id);
      if (!visual) continue;
      const straight = flowCurve(visual.source, visual.target);
      if (dragInFlight) {
        map.set(flow.id, straight);
        continue;
      }
      const obstacles = obstaclesForFlow(nodeRects, visual.sourceVisualId, visual.targetVisualId);
      map.set(flow.id, routeAround(straight, obstacles).curve);
    }
    return map;
  }, [visibleFlows, visualFlows, nodeRects, dragInFlight]);

  // Label anchors come off the same curve the flow draws, then move only far
  // enough to clear a node or another label. Flows are fed in their stable
  // array order so placement never reshuffles when a node moves.
  const labelPlacements = useMemo(() => {
    // Labels sit out the drag with the routing (see flowCurves above): an
    // empty map renders no labels, and placement re-runs once on drop.
    if (dragInFlight) return new Map<string, LabelPlacement>();
    const anchors = visibleFlows.flatMap((flow) => {
      const curve = flowCurves.get(flow.id);
      return curve ? [{ id: flow.id, point: curveMidpoint(curve) }] : [];
    });
    // A zone's own name chip is an obstacle too. Without it, a flow label
    // routed clear of every node still lands on "VEHICLE PERIMETER" -- which
    // reads worse than covering a node, since a half-hidden zone name is easy
    // to misread as a different zone.
    const zoneLabels = visibleBoundaries.map((region) => ({
      x: region.x + 4, y: region.y + 2, width: 150, height: 24,
    }));
    return new Map(placeFlowLabels(anchors, [...nodeRects, ...zoneLabels]).map((placement) => [placement.id, placement]));
  }, [visibleFlows, flowCurves, nodeRects, visibleBoundaries, dragInFlight]);

  // The world grows to hold its content plus slack to drag into, so the
  // diagram is never boxed in by a constant.
  const world = useMemo(() => {
    const bounds = fitBounds;
    const right = bounds ? bounds.x + bounds.width : CANVAS_WIDTH;
    const bottom = bounds ? bounds.y + bounds.height : CANVAS_HEIGHT;
    return {
      width: Math.min(WORLD_MAX, Math.max(CANVAS_WIDTH, right + WORLD_MARGIN)),
      height: Math.min(WORLD_MAX, Math.max(CANVAS_HEIGHT, bottom + WORLD_MARGIN)),
    };
  }, [fitBounds]);

  // Reuse the resolved visual geometry already produced for the canvas. The
  // minimap receives primitives only; it never clones or queries canvas DOM.
  const minimapInput = useMemo(() => ({
    world,
    frame: frameSize,
    viewport,
    nodes: visibleElements.map((element) => {
      const position = positions.get(element.id)!;
      return {
        key: `architectureElement:${element.id}`,
        rect: { x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT },
      };
    }),
    lines: visibleFlows.flatMap((flow) => {
      const visual = visualFlows.get(flow.id);
      return visual ? [{ key: `dataFlow:${flow.id}`, source: visual.source, target: visual.target }] : [];
    }),
    regions: visibleBoundaries.map((boundary) => ({
      key: `trustBoundary:${boundary.id}`,
      rect: { x: boundary.x, y: boundary.y, width: boundary.width, height: boundary.height },
    })),
    proxies: collapsedGroups.map((group) => ({
      key: `group:${group.id}`,
      rect: {
        ...(collapsedGroupRects.get(group.id) ?? group.rect),
        width: (collapsedGroupRects.get(group.id) ?? group.rect).width ?? NODE_WIDTH,
        height: (collapsedGroupRects.get(group.id) ?? group.rect).height ?? NODE_HEIGHT,
      },
    })),
  }), [world, frameSize, viewport, visibleElements, positions, visibleFlows, visualFlows, visibleBoundaries, collapsedGroups, collapsedGroupRects]);

  useLayoutEffect(() => {
    onFrameSizeChangeRef.current = onFrameSizeChange;
  }, [onFrameSizeChange]);

  useEffect(() => {
    const size = reportedFrameSizeRef.current;
    if (!onFrameSizeChange
      || !Number.isFinite(size.width)
      || !Number.isFinite(size.height)
      || size.width <= 0
      || size.height <= 0) return;
    // Child layout effects run before the route commits its callback owner.
    // Replay the recorded positive measurement after that ownership handoff;
    // the route's equality gate keeps this from producing an equal state write.
    reportCanvasFrameSize(size, onFrameSizeChange);
  }, [onFrameSizeChange]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const publish = (size: { width: number; height: number }) => {
      if (sameCanvasFrameSize(reportedFrameSizeRef.current, size)) return;
      reportedFrameSizeRef.current = size;
      setFrameSize((current) => sameCanvasFrameSize(current, size) ? current : size);
      reportCanvasFrameSize(size, onFrameSizeChangeRef.current);
    };
    publish({ width: frame.clientWidth, height: frame.clientHeight });
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const size = { width: entry.contentRect.width, height: entry.contentRect.height };
      publish(size);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const fittedContentViewport = useCallback(() => (
    fitViewportIfPossible(fitBounds, frameSize, 56, viewport)
  ), [fitBounds, frameSize, viewport]);

  const fitToContent = useCallback((recordNavigation = false): boolean => {
    return commitFittedViewport(
      fittedContentViewport(),
      recordNavigation ? onFitNavigationStart : undefined,
      commitViewport,
    );
  }, [fittedContentViewport, onFitNavigationStart, commitViewport]);

  // Fit once, when the canvas first has both a measured size and something to
  // show. Deliberately not on every change: re-fitting after each edit would
  // yank the viewport out from under someone who has zoomed in to work on one
  // corner of the diagram.
  const hasFitted = useRef(suppliedInitialViewport);
  useEffect(() => {
    if (hasFitted.current || !fittedContentViewport()) return;
    hasFitted.current = true;
    fitToContent(false);
  }, [fittedContentViewport, fitToContent]);

  // Wheel is attached by hand rather than via onWheel because React registers
  // its wheel listener as passive, where preventDefault() is a no-op that logs
  // a console error -- the page would scroll away underneath the diagram while
  // the canvas appeared to ignore the gesture.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = frame.getBoundingClientRect();
      const pivot = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      // ctrl+wheel is also what a trackpad pinch reports, so this one branch
      // covers both "zoom" gestures; a plain wheel pans, as in every other
      // canvas tool.
      commitViewport(event.ctrlKey || event.metaKey
        ? zoomAround(viewport, Math.exp(-event.deltaY * 0.0022), pivot)
        : panBy(viewport, -event.deltaX, -event.deltaY));
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [commitViewport, viewport]);

  const zoomByButton = (factor: number) => {
    commitViewport(zoomAround(viewport, factor, {
      x: frameSize.width / 2,
      y: frameSize.height / 2,
    }));
  };

  const gridOrigin = `${viewport.x}px ${viewport.y}px`;
  const majorGridStep = 80 * viewport.k;
  const minorGridStep = 16 * viewport.k;
  const gridStyle = {
    backgroundPosition: [gridOrigin, gridOrigin, gridOrigin, gridOrigin].join(","),
    backgroundSize: [
      `${majorGridStep}px ${majorGridStep}px`,
      `${majorGridStep}px ${majorGridStep}px`,
      `${minorGridStep}px ${minorGridStep}px`,
      `${minorGridStep}px ${minorGridStep}px`,
    ].join(","),
  };

  const runAutoLayout = () => {
    if (!onCommand && !onLayout) return;
    const next = layeredLayout(
      architecture.elements.map((element) => ({ id: element.id })),
      architecture.flows,
      { nodeWidth: NODE_WIDTH, nodeHeight: NODE_HEIGHT, originX: 60, originY: 60 },
    );
    const constrained = new Map<string, CanvasPosition>();
    for (const [id, point] of next) {
      if (!lockedObjectKeys.has(`architectureElement:${id}`)) constrained.set(id, constrain(point));
    }
    if (constrained.size === 0) return;
    if (onCommand) onCommand(canvasMoveCommand(constrained));
    else onLayout?.(constrained);
  };

  const arrangement = canvasArrangementValidity(
    canvasEffectiveSelectionRefs(selected, actionableMulti, selectionRefs),
    lockedObjectKeys,
  );
  const selectedRects = () => nodeRects.filter((rect) => arrangement.elementIds.includes(rect.id));

  const applyMoves = (moves: Map<string, CanvasPosition>) => {
    if (moves.size === 0 || (!onCommand && !onMoveMany)) return;
    const constrained = new Map<string, CanvasPosition>();
    for (const [id, point] of moves) constrained.set(id, constrain(point));
    if (onCommand) onCommand(canvasMoveCommand(constrained));
    else onMoveMany?.(constrained);
  };

  const isBackground = (target: EventTarget | null) =>
    target instanceof HTMLElement && target.dataset.canvasBg === "true";

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const draft = activeDraftRef.current;
    const owner = draft ? { kind: draft.kind, pointerId: draft.pointerId } : null;
    if (canvasDraftRoute(owner, { type: "pointermove", pointerId: event.pointerId }).effect !== "preview" || !draft) return;
    if (draft.kind === "connect") {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return;
      const point = screenToWorld(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top });
      const target = visibleElements.find((element) => {
        const position = positions.get(element.id);
        return position && point.x >= position.x && point.x <= position.x + NODE_WIDTH
          && point.y >= position.y && point.y <= position.y + NODE_HEIGHT;
      });
      const targetId = target?.id ?? null;
      if (targetId !== draft.targetId) replaceActiveDraft({ ...draft, targetId });
      return;
    }
    if (draft.kind === "marquee") {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return;
      replaceActiveDraft({
        ...draft,
        current: screenToWorld(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top }),
      });
      return;
    }
    if (draft.kind === "boundary") {
      const dx = (event.clientX - draft.startX) / viewport.k;
      const dy = (event.clientY - draft.startY) / viewport.k;
      const geometry = draft.handle
        ? resizeRegion(draft.origin, draft.handle, dx, dy)
        : normalizeRegion({
          x: snapTo(draft.origin.x + dx, GRID),
          y: snapTo(draft.origin.y + dy, GRID),
          width: draft.origin.width,
          height: draft.origin.height,
        });
      replaceActiveDraft({ ...draft, geometry });
      return;
    }
    if (draft.kind === "group") {
      const free = {
        x: draft.originRect.x + (event.clientX - draft.startX) / viewport.k,
        y: draft.originRect.y + (event.clientY - draft.startY) / viewport.k,
      };
      const group = resolvedGroups?.groupById.get(draft.id);
      if (!group) return;
      const memberIds = new Set(group.memberIds);
      const others = nodeRects.filter((rect) => rect.id !== `group:${draft.id}` && !memberIds.has(rect.id));
      const aligned = event.altKey ? null : alignmentGuides(
        {
          x: free.x, y: free.y,
          width: draft.originRect.width ?? NODE_WIDTH,
          height: draft.originRect.height ?? NODE_HEIGHT,
        },
        others,
        6 / viewport.k,
      );
      setGuides(aligned
        ? { vertical: aligned.vertical, horizontal: aligned.horizontal }
        : { vertical: [], horizontal: [] });
      const target = aligned ? {
        x: aligned.vertical.length ? aligned.position.x : snapTo(free.x, GRID),
        y: aligned.horizontal.length ? aligned.position.y : snapTo(free.y, GRID),
      } : free;
      const translation = canvasGroupTranslation(group, draft.origins, {
        x: target.x - draft.originRect.x,
        y: target.y - draft.originRect.y,
      });
      if (translation) replaceActiveDraft({ ...draft, delta: translation.delta });
      return;
    }
    if (draft.kind === "pan") {
      const dx = event.clientX - draft.startX;
      const dy = event.clientY - draft.startY;
      if (!draft.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      if (!draft.moved) replaceActiveDraft({ ...draft, moved: true });
      commitViewport(panBy(draft.origin, dx, dy));
      return;
    }
    if (draft.kind !== "node") return;
    // Screen delta -> world delta is a single divide by the scale, where the
    // old percentage mapping needed the container's measured size and got the
    // two axes independently wrong whenever it was not exactly 2:1.
    const free = constrain({
      x: draft.origin.x + (event.clientX - draft.startX) / viewport.k,
      y: draft.origin.y + (event.clientY - draft.startY) / viewport.k,
    });
    // Alt suspends snapping for the one drag that needs to sit off-grid.
    if (event.altKey) {
      setGuides({ vertical: [], horizontal: [] });
      replaceActiveDraft({ ...draft, position: free });
      return;
    }
    const others = nodeRects.filter((rect) => rect.id !== draft.id);
    // Tolerance is specified in screen pixels and converted, so the pull feels
    // identical at every zoom instead of growing as you zoom in.
    const aligned = alignmentGuides(
      { x: free.x, y: free.y, width: NODE_WIDTH, height: NODE_HEIGHT },
      others,
      6 / viewport.k,
    );
    setGuides({ vertical: aligned.vertical, horizontal: aligned.horizontal });
    replaceActiveDraft({ ...draft, position: constrain({
      // An axis with no alignment guide falls back to the 8px grid -- the same
      // step Alt+Arrow nudges by, so dragging and nudging land on one lattice.
      x: aligned.vertical.length ? aligned.position.x : snapTo(free.x, GRID),
      y: aligned.horizontal.length ? aligned.position.y : snapTo(free.y, GRID),
    }) });
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const draft = activeDraftRef.current;
    const owner = draft ? { kind: draft.kind, pointerId: draft.pointerId } : null;
    const route = canvasDraftRoute(owner, {
      type: event.type as "pointerup" | "pointercancel",
      pointerId: event.pointerId,
    });
    if (route.effect === "ignore" || !draft) return;
    replaceActiveDraft(null);
    setGuides({ vertical: [], horizontal: [] });
    if (route.effect === "cancel") {
      const announcement = canvasDraftCancellationAnnouncement(draft.kind);
      if (announcement) setNudgeText(announcement);
      return;
    }
    if (draft.kind === "connect") {
      const source = architecture.elements.find(({ id }) => id === draft.sourceId);
      if (source && isCompatibleConnectionSource(source, compatibleSourceIds)
        && draft.targetId && isCompatibleConnectionTarget(
        draft.sourceId,
        draft.targetId,
        compatibleTargetIds,
      )) {
        onRequest?.({ kind: "connect-pair", sourceId: draft.sourceId, targetId: draft.targetId });
      } else if (draft.targetId) {
        setNudgeText("That target is not compatible. Connection cancelled.");
      } else {
        setNudgeText("Connection cancelled.");
      }
      return;
    }
    if (draft.kind === "group") {
      const group = resolvedGroups?.groupById.get(draft.id);
      const command = group ? canvasGroupMoveCommand(
        group,
        draft.origins,
        draft.delta,
        lockedObjectKeys,
        "pointerup",
      ) : undefined;
      if (command && onCommand) {
        onCommand(command);
        setNudgeText(nudgeAnnouncement(group!.name, {
          x: draft.originRect.x + draft.delta.x,
          y: draft.originRect.y + draft.delta.y,
        }));
      }
      return;
    }
    if (draft.kind === "marquee") {
      const box = rectFromCorners(draft.start, draft.current);
      // A stray click with Shift held makes a zero-area marquee; treat it as
      // "clear the selection" rather than selecting whatever it grazed.
      onMulti?.(box.width < 4 && box.height < 4
        ? []
        : marqueeHits(box, nodeRects.filter((rect) => !rect.id.startsWith("group:"))));
      return;
    }
    if (draft.kind === "boundary") {
      const region = boundaries.find((entry) => entry.id === draft.id);
      const changed = draft.origin.x !== draft.geometry.x || draft.origin.y !== draft.geometry.y
        || draft.origin.width !== draft.geometry.width || draft.origin.height !== draft.geometry.height;
      if (region && changed) commitBoundary({ ...region, ...draft.geometry });
      return;
    }
    if (draft.kind === "node" && shouldCommitPointerDraft("pointerup", draft.origin, draft.position)) {
      if (draft.groupOrigins && draft.groupOrigins.size > 1) {
        const moves = new Map<string, CanvasPosition>();
        const dx = draft.position.x - (draft.groupOrigins.get(draft.id)?.x ?? draft.position.x);
        const dy = draft.position.y - (draft.groupOrigins.get(draft.id)?.y ?? draft.position.y);
        for (const [id, origin] of draft.groupOrigins) {
          moves.set(id, id === draft.id ? draft.position : constrain({ x: origin.x + dx, y: origin.y + dy }));
        }
        if (onCommand) onCommand(canvasMoveCommand(moves));
        else onMoveMany?.(moves);
      } else {
        const moves = new Map([[draft.id, draft.position]]);
        if (onCommand) onCommand(canvasMoveCommand(moves));
        else onMove?.(draft.id, draft.position);
      }
      return;
    }
    // Pointer capture retargets pointer-up to this root, so the initiating pan
    // draft—not event.target—is authoritative for an unmoved background press.
    const placementRequest = canvasActivatedPlacementRequest(
      activePlacement,
      draft,
      { x: event.clientX, y: event.clientY },
      frameOrigin(),
      viewport,
    );
    if (placementRequest && onRequest) {
      onRequest(placementRequest);
      return;
    }
    // A background press that never moved is otherwise a click on empty space,
    // which clears the selection. One that moved was a pan, and must not.
    if (draft.kind === "pan" && !draft.moved) onSelect(null);
  };

  const selectionFromTarget = (target: EventTarget | null): ArchitectureSelection => {
    if (!(target instanceof Element)) return null;
    const item = target.closest<HTMLElement>("[data-canvas-selection-kind][data-canvas-selection-id]");
    if (!item) return null;
    const kind = item.dataset.canvasSelectionKind;
    if (kind !== "element" && kind !== "flow" && kind !== "boundary" && kind !== "group") return null;
    return { kind, id: item.dataset.canvasSelectionId! };
  };

  const frameOrigin = (): CanvasPosition => {
    const rect = frameRef.current?.getBoundingClientRect();
    return { x: rect?.left ?? 0, y: rect?.top ?? 0 };
  };

  const canvasCenterScreen = (): CanvasPosition => {
    const origin = frameOrigin();
    return { x: origin.x + frameSize.width / 2, y: origin.y + frameSize.height / 2 };
  };

  const selectionWorldPoint = (selection: ArchitectureSelection): CanvasPosition => {
    if (!selection) return canvasWorldPosition(canvasCenterScreen(), frameOrigin(), viewport);
    if (selection.kind === "element") {
      const position = positions.get(selection.id);
      if (position) return { x: position.x + NODE_WIDTH / 2, y: position.y + NODE_HEIGHT / 2 };
    }
    if (selection.kind === "group") {
      const rect = resolvedGroups?.groupById.get(selection.id)?.rect;
      if (rect) return { x: rect.x + (rect.width ?? NODE_WIDTH) / 2, y: rect.y + (rect.height ?? NODE_HEIGHT) / 2 };
    }
    if (selection.kind === "boundary") {
      const rect = boundaries.find((boundary) => boundary.id === selection.id);
      if (rect) return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }
    if (selection.kind === "flow") {
      const point = labelPlacements.get(selection.id);
      if (point) return { x: point.x, y: point.y };
    }
    return canvasWorldPosition(canvasCenterScreen(), frameOrigin(), viewport);
  };

  const screenPointForSelection = (selection: ArchitectureSelection): CanvasPosition => {
    const origin = frameOrigin();
    const local = worldToScreen(viewport, selectionWorldPoint(selection));
    return { x: origin.x + local.x, y: origin.y + local.y };
  };

  const activateCanvasSelection = (selection: ArchitectureSelection) => {
    const activation = canvasSelectionActivation(selection, multi, selectionRefs);
    if (activation.multi.length !== multi.length) onMulti?.(activation.multi);
    onSelect(activation.selection);
  };

  const selectedElementIds = actionableMulti.length > 0
    ? actionableMulti.filter((id) => visibleElements.some((element) => element.id === id))
    : selected?.kind === "element" ? [selected.id] : [];

  const lockKeysForSelection = (selection: ArchitectureSelection): string[] => {
    return canvasLockKeysForSelection(selection, selectedElementIds, resolvedGroups);
  };

  const removeCurrentSelection = (selection: ArchitectureSelection, elementIds: readonly string[]): boolean => {
    if (!onCommand) return false;
    if (selection?.kind === "group") {
      onCommand({ kind: "group.remove", id: selection.id });
      return true;
    }
    const refs = elementIds.length > 0
      ? elementIds.map((id) => ({ kind: "architectureElement" as const, id }))
      : selection ? [{
        kind: selection.kind === "element" ? "architectureElement" as const
          : selection.kind === "flow" ? "dataFlow" as const : "trustBoundary" as const,
        id: selection.id,
      }] : [];
    if (refs.length === 0) return false;
    onCommand({ kind: "selection.remove", refs });
    return true;
  };

  const fitSelection = (selection: ArchitectureSelection, elementIds: readonly string[]): boolean => {
    const refs = canvasEffectiveSelectionRefs(selection, elementIds, selectionRefs);
    const bounds = canvasSelectionBounds(refs, {
      nodes: nodeRects.filter(({ id }) => !id.startsWith("group:")),
      flows: visibleFlows.flatMap((flow) => {
        const visual = visualFlows.get(flow.id);
        return visual ? [{ id: flow.id, source: visual.source, target: visual.target }] : [];
      }),
      boundaries: visibleBoundaries,
      groups: visibleGroups.map((group) => ({
        id: group.id,
        x: group.rect.x,
        y: group.rect.y,
        width: group.rect.width ?? NODE_WIDTH,
        height: group.rect.height ?? NODE_HEIGHT,
      })),
    });
    const next = fitViewportIfPossible(bounds, frameSize, 56, viewport);
    return commitFittedViewport(next, onFitNavigationStart, commitViewport);
  };

  const onEditingKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const rootDecision = canvasRootKeyDecision(
      event,
      activeDraftRef.current?.kind ?? null,
      interactive,
      shortcutsEnabled,
      isTextEntryTarget(event.target),
    );
    if (rootDecision.kind === "cancel-draft") {
      if (cancelActiveDraft({ type: "escape" })) event.preventDefault();
      return;
    }
    if (rootDecision.kind === "none") return;
    const focusedSelection = selectionFromTarget(event.target) ?? selected;
    const candidateLockKeys = lockKeysForSelection(selected);
    const effect = canvasEditingKeyEffect(event, candidateLockKeys.length > 0);
    const effective = canvasEffectiveShortcutSelection(
      effect,
      focusedSelection,
      selected,
      selectionRefs !== undefined ? multi : actionableMulti,
      selectionRefs,
    );
    const effectiveElementIds = effective.multi.length > 0
      ? effective.multi.filter((id) => visibleElements.some((element) => element.id === id))
      : effective.selection?.kind === "element" ? [effective.selection.id] : [];
    const lockKeys = canvasLockKeysForSelection(effective.selection, effectiveElementIds, resolvedGroups);
    if (effect.kind === "context") {
      if (effective.multi.length !== multi.length) onMulti?.(effective.multi);
      if (effective.activate) onSelect(effective.selection);
    }
    let handled = false;
    if (effect.kind === "remove") handled = removeCurrentSelection(effective.selection, effectiveElementIds);
    else if (effect.kind === "copy" && onShortcutAction && (effective.selection || effectiveElementIds.length > 0)) {
      onShortcutAction({ kind: "copy", selection: effective.selection, elementIds: effectiveElementIds });
      handled = true;
    } else if (effect.kind === "duplicate" && onShortcutAction && (effective.selection || effectiveElementIds.length > 0)) {
      onShortcutAction({ kind: "duplicate", selection: effective.selection, elementIds: effectiveElementIds });
      handled = true;
    } else if (effect.kind === "group" && onShortcutAction && effectiveElementIds.length >= 2) {
      onShortcutAction({ kind: "group", elementIds: effectiveElementIds });
      handled = true;
    } else if (effect.kind === "ungroup" && onShortcutAction && effective.selection?.kind === "group") {
      onShortcutAction({ kind: "ungroup", groupId: effective.selection.id });
      handled = true;
    } else if (effect.kind === "paste" && onRequest) {
      onRequest({ kind: "paste-at", position: canvasWorldPosition(canvasCenterScreen(), frameOrigin(), viewport) });
      handled = true;
    } else if (effect.kind === "select-all" && (onSelectAll || onMulti)) {
      const visibleKeys = new Set(order.map(focusKey));
      const refs = visibleSelectableRefs(architecture, resolvedGroups, lockedObjectKeys)
        .filter((ref) => visibleKeys.has(focusKey(ref)));
      if (onSelectAll) onSelectAll(refs);
      else onMulti?.(refs.filter((ref) => ref.kind === "element").map(({ id }) => id));
      handled = true;
    } else if (effect.kind === "fit-selection") handled = fitSelection(effective.selection, effectiveElementIds);
    else if (effect.kind === "fit-model") {
      handled = fitToContent(true);
    } else if (effect.kind === "toggle-lock" && onCommand && lockKeys.length > 0) {
      onCommand({ kind: "position.lock", keys: lockKeys, locked: !lockKeys.every((key) => lockedObjectKeys.has(key)) });
      handled = true;
    } else if (effect.kind === "add" && onRequest) {
      onRequest(canvasBackgroundRequest(canvasCenterScreen(), frameOrigin(), viewport));
      handled = true;
    } else if (effect.kind === "context" && onRequest) {
      const screen = screenPointForSelection(effective.selection);
      onRequest(canvasContextRequest(effective.selection, screen, frameOrigin(), viewport));
      handled = true;
    }
    if (handled) event.preventDefault();
  };

  return (
    <div
      className={`architecture-canvas${compact ? " architecture-canvas-compact" : ""}${layers?.labels === false ? " are-labels-hidden" : ""}${activeDraft?.kind === "node" || activeDraft?.kind === "group" ? " is-dragging" : ""}`}
      data-testid="architecture-canvas"
      // I4 (Phase 4 review): `aria-describedby` was landing on a plain
      // <div> -- no role (implicit `generic`), no tabIndex, never focused.
      // A screen reader surfaces a description when a *widget* takes focus;
      // a generic container is a pass-through in the virtual buffer, and
      // descriptions do not inherit down to descendants, so the hint was
      // announced at no point by any AT (ARIA 1.3 additionally prohibits
      // `aria-describedby` on `role="generic"` outright). `role="group"`
      // with a name is a container role AT actually exposes -- it is
      // announced on entering the group, once, rather than re-read on every
      // arrow key the way the same description attached to each of the
      // element/flow buttons would be. The name is unconditional (both
      // modes render a diagram); only the description is optional, and only
      // Design mode has an Alt+Arrow nudge to describe.
      role="group"
      aria-label="Data-flow diagram"
      aria-describedby={describedById}
      ref={frameRef}
      onPointerDown={(event) => {
        if (!isBackground(event.target)) return;
        // Shift keeps the marquee off the default gesture: background drag has
        // panned since the viewport landed, and silently repurposing it would
        // break the habit the rest of this canvas taught.
        if (event.shiftKey && interactive && onMulti) {
          const rect = frameRef.current?.getBoundingClientRect();
          if (rect) {
            const point = screenToWorld(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top });
            if (startActiveDraft(event, { kind: "marquee", pointerId: event.pointerId, start: point, current: point })) {
              event.currentTarget.setPointerCapture(event.pointerId);
            }
            return;
          }
        }
        if (startActiveDraft(event, {
          kind: "pan", pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: viewport, moved: false,
        })) event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={pointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={(event) => {
        cancelActiveDraft({ type: "lostpointercapture", pointerId: event.pointerId });
      }}
      onDoubleClick={(event) => {
        if (!interactive || !onRequest || !isBackground(event.target)) return;
        onRequest(canvasBackgroundRequest({ x: event.clientX, y: event.clientY }, frameOrigin(), viewport));
      }}
      onDragOver={(event) => {
        if (interactive && onStencilDrop && hasSystemCanvasStencilType(event.dataTransfer)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!interactive || !onStencilDrop) return;
        const drop = canvasStencilDrop(
          event.dataTransfer,
          { x: event.clientX, y: event.clientY },
          frameOrigin(),
          viewport,
        );
        if (!drop) return;
        event.preventDefault();
        onStencilDrop(drop.stencil, drop.position);
      }}
      onContextMenu={(event) => {
        if (!interactive || !onRequest) return;
        event.preventDefault();
        const targetSelection = selectionFromTarget(event.target);
        activateCanvasSelection(targetSelection);
        onRequest(canvasContextRequest(
          targetSelection,
          { x: event.clientX, y: event.clientY },
          frameOrigin(),
          viewport,
        ));
      }}
      onKeyDown={onEditingKeyDown}
    >
      <SelectionAnnouncer
        architecture={architecture}
        selected={selected}
        multi={actionableMulti}
        selectionRefs={selectionRefs}
        resolvedGroups={resolvedGroups}
        layers={layers}
      />
      <span className="sr-only" aria-live="polite" aria-atomic="true">{nudgeText}</span>

      <div className="architecture-canvas-grid" data-canvas-bg="true" style={gridStyle} aria-hidden />

      <div
        className="architecture-world"
        data-canvas-bg="true"
        style={{
          width: world.width,
          height: world.height,
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.k})`,
        }}
      >
      {visibleBoundaries.map((boundary, index) => {
        const depth = boundaryDepth.get(boundary.id) ?? 0;
        const active = selected?.kind === "boundary" && selected.id === boundary.id;
        const orderPos = orderIndexById.get(`boundary:${boundary.id}`) ?? -1;
        const lockKey = `trustBoundary:${boundary.id}`;
        const locked = lockedObjectKeys.has(lockKey);
        const editable = canStartGeometryDrag(interactive, Boolean(onCommand || onBoundaries), [lockKey], lockedObjectKeys);
        const lockDescriptionId = `architecture-lock-boundary-${boundary.id}`;
        return (
          <div
            key={boundary.id}
            className={`architecture-boundary architecture-boundary-${index % 4}${active ? " is-selected" : ""}`}
            // A nested region must paint above its parent or it is invisible
            // inside it; depth is derived from containment, so this needs no
            // maintenance when a boundary is dragged into another.
            style={{
              left: boundary.x,
              top: boundary.y,
              width: boundary.width,
              height: boundary.height,
              zIndex: -(visibleBoundaries.length + 1) + depth,
            }}
          >
            <button
              type="button"
              data-canvas-selection-kind="boundary"
              data-canvas-selection-id={boundary.id}
              ref={(el) => { if (orderPos >= 0) itemRefs.current[orderPos] = el; }}
              className="architecture-boundary-label"
              onClick={(event) => { event.stopPropagation(); onSelect({ kind: "boundary", id: boundary.id }); }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                onRequest?.({ kind: "edit", selection: { kind: "boundary", id: boundary.id } });
              }}
              onPointerDown={(event) => {
                if (!editable) return;
                event.stopPropagation();
                if (startActiveDraft(event, {
                  kind: "boundary", pointerId: event.pointerId, id: boundary.id, handle: null,
                  startX: event.clientX, startY: event.clientY, origin: boundary,
                  geometry: { x: boundary.x, y: boundary.y, width: boundary.width, height: boundary.height },
                })) event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onFocus={() => setRovingKey(`boundary:${boundary.id}`)}
              onKeyDown={(event) => onCanvasKeyDown(event, orderPos, undefined, editable ? boundary : undefined)}
              tabIndex={orderPos === effectiveRovingIndex ? 0 : -1}
              aria-pressed={active}
              aria-label={`${boundary.name}, trust boundary${locked ? ", position locked" : ""}`}
              aria-describedby={locked ? lockDescriptionId : undefined}
            >
              {boundary.name}
              {locked ? <IconLock className="architecture-lock-icon" size={13} aria-hidden="true" /> : null}
            </button>
            {locked ? <span className="sr-only" id={lockDescriptionId}>{boundary.name} position is locked. Properties and relationships remain editable.</span> : null}
            {editable && active
              ? RESIZE_HANDLES.map((handle) => (
                <span
                  key={handle}
                  className={`architecture-boundary-grip architecture-boundary-grip-${handle}`}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    if (startActiveDraft(event, {
                      kind: "boundary", pointerId: event.pointerId, id: boundary.id, handle,
                      startX: event.clientX, startY: event.clientY, origin: boundary,
                      geometry: { x: boundary.x, y: boundary.y, width: boundary.width, height: boundary.height },
                    })) (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
                  }}
                  aria-hidden
                />
              ))
              : null}
          </div>
        );
      })}

      {visibleGroups.map((group) => {
        const active = selected?.kind === "group" && selected.id === group.id;
        const locked = group.memberKeys.some((key) => lockedObjectKeys.has(key));
        const movable = canStartGeometryDrag(interactive, Boolean(onCommand), group.memberKeys, lockedObjectKeys);
        const visibleGroupWarningCounts = layers?.warnings === false ? undefined : groupWarningCounts;
        const warningCount = Math.max(0, Math.floor(visibleGroupWarningCounts?.get(group.id) ?? 0));
        const warningLabel = `${warningCount} warning${warningCount === 1 ? "" : "s"}`;
        const orderPos = orderIndexById.get(`group:${group.id}`) ?? -1;
        const lockDescriptionId = `architecture-lock-group-${group.id}`;
        const groupRect = groupPreviewRects.get(group.id) ?? group.rect;
        if (!group.collapsed) {
          return (
            <React.Fragment key={group.id}>
              <div
                className={`architecture-analyst-group${active ? " is-selected" : ""}`}
                style={{
                  left: groupRect.x,
                  top: groupRect.y,
                  width: groupRect.width ?? NODE_WIDTH,
                  height: groupRect.height ?? NODE_HEIGHT,
                  zIndex: -1,
                }}
                aria-hidden="true"
              />
              <button
                ref={(element) => { if (orderPos >= 0) itemRefs.current[orderPos] = element; }}
                type="button"
                data-testid={`architecture-group-${group.id}`}
                data-canvas-selection-kind="group"
                data-canvas-selection-id={group.id}
                className={`architecture-analyst-group-label${active ? " is-selected" : ""}${locked ? " is-locked" : ""}${movable ? " is-movable" : ""}`}
                style={{ left: groupRect.x + 9, top: groupRect.y + 7 }}
                onClick={(event) => { event.stopPropagation(); activateCanvasSelection({ kind: "group", id: group.id }); }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  activateCanvasSelection({ kind: "group", id: group.id });
                  onRequest?.({ kind: "edit", selection: { kind: "group", id: group.id } });
                }}
                onPointerDown={(event) => {
                  if (!movable || event.shiftKey) return;
                  event.stopPropagation();
                  const origins = new Map(group.memberIds.flatMap((id) => {
                    const position = positions.get(id);
                    return position ? [[id, position] as const] : [];
                  }));
                  if (origins.size !== group.memberIds.length) return;
                  if (startActiveDraft(event, {
                    kind: "group", pointerId: event.pointerId, id: group.id,
                    startX: event.clientX, startY: event.clientY,
                    originRect: group.rect, origins, delta: { x: 0, y: 0 },
                    objectKeys: group.memberKeys, collapsed: group.collapsed,
                  })) event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onFocus={() => setRovingKey(`group:${group.id}`)}
                onKeyDown={(event) => onCanvasKeyDown(event, orderPos, undefined, undefined, movable ? group : undefined)}
                tabIndex={orderPos === effectiveRovingIndex ? 0 : -1}
                aria-pressed={active}
                aria-label={`${group.name}, expanded group, ${group.memberIds.length} elements${locked ? ", position locked" : ""}`}
                aria-describedby={locked ? lockDescriptionId : undefined}
              >
                {group.name}
                {locked ? <IconLock className="architecture-lock-icon" size={13} aria-hidden="true" /> : null}
              </button>
              {locked ? <span className="sr-only" id={lockDescriptionId}>{group.name} position is locked. Properties and relationships remain editable.</span> : null}
            </React.Fragment>
          );
        }
        return (
          <button
            key={group.id}
            ref={(element) => { if (orderPos >= 0) itemRefs.current[orderPos] = element; }}
            type="button"
            data-testid={`architecture-group-${group.id}`}
            data-canvas-selection-kind="group"
            data-canvas-selection-id={group.id}
            className={`architecture-group-proxy${active ? " is-selected" : ""}${locked ? " is-locked" : ""}${movable ? " is-movable" : ""}`}
            style={{
              left: groupRect.x,
              top: groupRect.y,
              width: groupRect.width ?? NODE_WIDTH,
              height: groupRect.height ?? NODE_HEIGHT,
            }}
            onClick={(event) => { event.stopPropagation(); activateCanvasSelection({ kind: "group", id: group.id }); }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              activateCanvasSelection({ kind: "group", id: group.id });
              onRequest?.({ kind: "edit", selection: { kind: "group", id: group.id } });
            }}
            onPointerDown={(event) => {
              if (!movable || event.shiftKey) return;
              event.stopPropagation();
              const origins = new Map(group.memberIds.flatMap((id) => {
                const position = positions.get(id);
                return position ? [[id, position] as const] : [];
              }));
              if (origins.size !== group.memberIds.length) return;
              if (startActiveDraft(event, {
                kind: "group", pointerId: event.pointerId, id: group.id,
                startX: event.clientX, startY: event.clientY,
                originRect: group.rect, origins, delta: { x: 0, y: 0 },
                objectKeys: group.memberKeys, collapsed: group.collapsed,
              })) event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onFocus={() => setRovingKey(`group:${group.id}`)}
            onKeyDown={(event) => onCanvasKeyDown(event, orderPos, undefined, undefined, movable ? group : undefined)}
            tabIndex={orderPos === effectiveRovingIndex ? 0 : -1}
            aria-pressed={active}
            aria-label={`${group.name}, collapsed group, ${group.memberIds.length} elements${visibleGroupWarningCounts ? `, ${warningLabel}` : ""}${locked ? ", position locked" : ""}`}
            aria-describedby={locked ? lockDescriptionId : undefined}
          >
            <span className="architecture-node-icon"><IconNetwork size={17} /></span>
            <span className="architecture-node-copy">
              <b>{group.name}</b>
              <small>{group.memberIds.length} elements</small>
              {visibleGroupWarningCounts ? <span className="architecture-group-warning">{warningLabel}</span> : null}
            </span>
            {locked ? <IconLock className="architecture-lock-icon" size={14} aria-hidden="true" /> : null}
            {locked ? <span className="sr-only" id={lockDescriptionId}>{group.name} position is locked. Properties and relationships remain editable.</span> : null}
          </button>
        );
      })}

      {activeDraft?.kind === "marquee" ? (() => {
        const box = rectFromCorners(activeDraft.start, activeDraft.current);
        return <div className="architecture-marquee" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} aria-hidden />;
      })() : null}

      {guides.vertical.map((x) => <div key={`gv${x}`} className="architecture-guide architecture-guide-v" style={{ left: x }} aria-hidden />)}
      {guides.horizontal.map((y) => <div key={`gh${y}`} className="architecture-guide architecture-guide-h" style={{ top: y }} aria-hidden />)}

      <svg className="architecture-flow-layer" width={world.width} height={world.height} viewBox={`0 0 ${world.width} ${world.height}`} aria-hidden>
        <defs>
          <marker id="tara-flow-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
            <path d="M 0 0 L 8 4 L 0 8 z" fill="currentColor" />
          </marker>
        </defs>
        {visibleFlows.map((flow) => {
          const visual = visualFlows.get(flow.id);
          if (!visual) return null;
          const active = selected?.kind === "flow" && selected.id === flow.id;
          const highlighted = highlightedThreat?.interaction.flowId === flow.id;
          const dimmed = Boolean(highlightedThreat && !highlighted);
          return (
            <path
              key={flow.id}
              className={`architecture-flow-path${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}${overlayClass("flow", flow.id)}${traceClass("flow", flow.id)}`}
              d={curvePath(flowCurves.get(flow.id) ?? flowCurve(visual.source, visual.target))}
              markerEnd="url(#tara-flow-arrow)"
            />
          );
        })}
      </svg>

      {visibleFlows.map((flow) => {
        const visual = visualFlows.get(flow.id);
        if (!visual) return null;
        const active = selected?.kind === "flow" && selected.id === flow.id;
        const highlighted = highlightedThreat?.interaction.flowId === flow.id;
        const dimmed = Boolean(highlightedThreat && !highlighted);
        const placement = labelPlacements.get(flow.id);
        if (!placement) return null;
        const orderPos = orderIndexById.get(`flow:${flow.id}`) ?? -1;
        // The endpoints, built once and used for both the `title` tooltip
        // and the accessible name below (I3, Phase 4 review) -- the same two
        // strings, not two independently-assembled copies of them.
        const sourceName = visual.sourceName;
        const targetName = visual.targetName;
        return (
          <button
            key={flow.id}
            ref={(el) => { if (orderPos >= 0) itemRefs.current[orderPos] = el; }}
            type="button"
            data-canvas-selection-kind="flow"
            data-canvas-selection-id={flow.id}
            className={`architecture-flow-label${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}${traceClass("flow", flow.id)}`}
            style={{ left: placement.x, top: placement.y, color: layers?.labels === false ? "transparent" : undefined }}
            onClick={(event) => { event.stopPropagation(); onSelect({ kind: "flow", id: flow.id }); }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              onRequest?.({ kind: "edit", selection: { kind: "flow", id: flow.id } });
            }}
            onFocus={() => setRovingKey(`flow:${flow.id}`)}
            onKeyDown={(event) => onCanvasKeyDown(event, orderPos)}
            tabIndex={orderPos === effectiveRovingIndex ? 0 : -1}
            aria-pressed={active}
            // I3 (Phase 4 review): a flow button got the roving tabindex, the
            // keydown handler and the focus ring -- but no accessible name,
            // so its name fell back to its own subtree text. `flow.name` is
            // optional, so an unnamed CAN flow rendered "CAN" + <small>CAN
            // </small> and announced as "CANCAN, toggle button, not pressed"
            // -- identically to every other unnamed CAN flow on the diagram.
            // `title` alone does not fix that: it is a description, not a
            // name, and only some screen readers surface it at all. Naming
            // the endpoints here is what makes a flow identifiable BEFORE
            // committing to it; SelectionAnnouncer names them only after
            // Enter, i.e. only once you have selected the flow you could not
            // identify.
            aria-label={`${flow.name || "Data flow"}: ${sourceName} to ${targetName}, ${flow.protocol || "data"}`}
            title={`${sourceName} to ${targetName}`}
          >
            {flow.name || flow.protocol || "data"}
            <small>{flow.protocol || "data"}</small>
          </button>
        );
      })}

      {visibleElements.map((element) => {
        const position = positions.get(element.id)!;
        const active = selected?.kind === "element" && selected.id === element.id;
        const highlighted = threatElementIds?.has(element.id) ?? false;
        const dimmed = Boolean(threatElementIds && !highlighted);
        const orderPos = orderIndexById.get(`element:${element.id}`) ?? -1;
        const lockKey = `architectureElement:${element.id}`;
        const locked = lockedObjectKeys.has(lockKey);
        const dragIds = actionableMulti.includes(element.id) && actionableMulti.length > 1 ? actionableMulti : [element.id];
        const dragKeys = dragIds.map((id) => `architectureElement:${id}`);
        const canDrag = canStartGeometryDrag(
          interactive,
          Boolean(onCommand || (dragIds.length > 1 ? onMoveMany : onMove)),
          dragKeys,
          lockedObjectKeys,
        );
        const canConnectFrom = isCompatibleConnectionSource(element, compatibleSourceIds);
        const showConnect = canConnectFrom && interactive && Boolean(onRequest)
          && (active || focusedElementId === element.id || hoveredElementId === element.id);
        const connectionDraft = activeDraft?.kind === "connect" ? activeDraft : null;
        const compatible = connectionDraft
          ? isCompatibleConnectionTarget(connectionDraft.sourceId, element.id, compatibleTargetIds)
          : false;
        const connectionTarget = connectionDraft?.targetId === element.id;
        const lockDescriptionId = `architecture-lock-element-${element.id}`;
        return (
          <React.Fragment key={element.id}>
            <button
              ref={(el) => { if (orderPos >= 0) itemRefs.current[orderPos] = el; }}
              type="button"
              data-testid={`architecture-node-${element.id}`}
              data-canvas-selection-kind="element"
              data-canvas-selection-id={element.id}
              data-canvas-focus-element={element.id}
              className={`architecture-node architecture-node-${element.kind}${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}${element.security?.outOfScope ? " is-out-of-scope" : ""}${overlayClass("element", element.id)}${traceClass("element", element.id)}${actionableMulti.includes(element.id) ? " is-multi" : ""}${locked ? " is-locked" : ""}${compatible ? " is-connect-compatible" : ""}${connectionTarget ? compatible ? " is-connect-target" : " is-connect-incompatible" : ""}`}
              style={{ left: position.x, top: position.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
              onClick={(event) => {
                event.stopPropagation();
                if (event.shiftKey && onMulti) {
                  onMulti(toggleSelected(actionableMulti, element.id));
                  return;
                }
                // A plain click on a node outside the group replaces the group:
                // leaving a stale multi-selection lit while editing something
                // else invites moving boxes you had forgotten were selected.
                if (multi.length > 0 && (selected?.kind === "group" || !actionableMulti.includes(element.id))) onMulti?.([]);
                onSelect({ kind: "element", id: element.id });
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                onRequest?.({ kind: "edit", selection: { kind: "element", id: element.id } });
              }}
              onPointerDown={(event) => {
                if (!canDrag || event.shiftKey) return;
                // Dragging any member moves the whole group; dragging a
                // non-member is an ordinary single move.
                let origins: Map<string, CanvasPosition> | null = null;
                if (dragIds.length > 1) {
                  origins = new Map<string, CanvasPosition>();
                  for (const id of dragIds) {
                    const start = positions.get(id);
                    if (start) origins.set(id, start);
                  }
                }
                if (startActiveDraft(event, {
                  kind: "node", pointerId: event.pointerId, id: element.id,
                  startX: event.clientX, startY: event.clientY,
                  origin: position, position, groupOrigins: origins,
                })) event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onMouseEnter={() => setHoveredElementId(element.id)}
              onMouseLeave={() => setHoveredElementId((current) => current === element.id ? null : current)}
              onFocus={() => { setRovingKey(`element:${element.id}`); setFocusedElementId(element.id); }}
              onBlur={(event) => {
                const next = event.relatedTarget;
                if (!(next instanceof HTMLElement) || next.dataset.canvasFocusElement !== element.id) {
                  setFocusedElementId((current) => current === element.id ? null : current);
                }
              }}
              onKeyDown={(event) => onCanvasKeyDown(event, orderPos, { element, position })}
              tabIndex={orderPos === effectiveRovingIndex ? 0 : -1}
              aria-pressed={active}
              aria-label={`${element.name}, ${KIND_LABELS[element.kind]}${locked ? ", position locked" : ""}`}
              aria-describedby={locked ? lockDescriptionId : undefined}
            >
              <span className="architecture-node-icon"><ArchitectureElementIcon name={element.name} kind={element.kind} size={17} /></span>
              <span className="architecture-node-copy">
                <b>{element.name}</b>
                <small>{KIND_LABELS[element.kind]}</small>
              </span>
              {element.security?.safetyCritical ? <span className="architecture-node-safety">S</span> : null}
              {locked ? <IconLock className="architecture-lock-icon" size={14} aria-hidden="true" /> : null}
              {traceStep.has(element.id) ? <span className="architecture-node-step" aria-hidden>{traceStep.get(element.id)}</span> : null}
            </button>
            {locked ? <span className="sr-only" id={lockDescriptionId}>{element.name} position is locked. Properties and relationships remain editable.</span> : null}
            {interactive && onRequest && canConnectFrom ? (
              <button
                type="button"
                className={`architecture-connect-handle${showConnect ? " is-visible" : ""}`}
                data-canvas-selection-kind="element"
                data-canvas-selection-id={element.id}
                data-canvas-focus-element={element.id}
                style={{ left: position.x + NODE_WIDTH - 9, top: position.y + NODE_HEIGHT / 2 - 10 }}
                aria-label={`Connect from ${element.name}`}
                aria-hidden={!showConnect}
                tabIndex={showConnect ? 0 : -1}
                disabled={!showConnect}
                onMouseEnter={() => setHoveredElementId(element.id)}
                onMouseLeave={() => setHoveredElementId((current) => current === element.id ? null : current)}
                onFocus={() => setFocusedElementId(element.id)}
                onBlur={(event) => {
                  const next = event.relatedTarget;
                  if (!(next instanceof HTMLElement) || next.dataset.canvasFocusElement !== element.id) {
                    setFocusedElementId((current) => current === element.id ? null : current);
                  }
                }}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  if (startActiveDraft(event, {
                    kind: "connect", pointerId: event.pointerId, sourceId: element.id, targetId: null,
                  })) event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  if (event.detail === 0) onRequest({ kind: "connect-from", sourceId: element.id });
                }}
              >
                <IconConnect size={13} aria-hidden="true" />
              </button>
            ) : null}
          </React.Fragment>
        );
      })}

      </div>

      {architecture.elements.length === 0 ? (
        <div className="architecture-canvas-empty">
          <IconFlow size={26} />
          <b>Start with an automotive stencil</b>
          <span>Add ECUs, stores and external systems, then connect their data flows.</span>
        </div>
      ) : null}

      {interactive && (onCommand || onMoveMany) && arrangement.elementIds.length >= 2 ? (
        <div className="architecture-align-bar" role="group" aria-label="Align selected elements">
          <span>{arrangement.elementIds.length} selected</span>
          {(["left", "hcenter", "right", "top", "vmiddle", "bottom"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              disabled={arrangement.status === "rejected"}
              aria-describedby={arrangement.status === "rejected" ? "architecture-arrangement-reason" : undefined}
              title={arrangement.status === "rejected" ? arrangement.reason : ALIGN_TITLES[mode]}
              aria-label={ALIGN_TITLES[mode]}
              onClick={() => applyMoves(alignRects(selectedRects(), mode))}
            >
              {ALIGN_SHORT[mode]}
            </button>
          ))}
          {arrangement.elementIds.length >= 3 ? (["horizontal", "vertical"] as const).map((axis) => (
            <button
              key={axis}
              type="button"
              disabled={arrangement.status === "rejected"}
              aria-describedby={arrangement.status === "rejected" ? "architecture-arrangement-reason" : undefined}
              title={arrangement.status === "rejected" ? arrangement.reason : `Distribute ${axis}ly`}
              aria-label={`Distribute ${axis}ly`}
              onClick={() => applyMoves(distributeRects(selectedRects(), axis))}
            >
              {axis === "horizontal" ? "↔" : "↕"}
            </button>
          )) : null}
          {arrangement.status === "rejected" ? (
            <span id="architecture-arrangement-reason" className="architecture-arrangement-reason" role="status">
              {arrangement.reason}
            </span>
          ) : null}
        </div>
      ) : null}

      {showMinimap ? (
        <CanvasMinimap
          input={minimapInput}
          onNavigate={(next) => commitViewport(next)}
          onFit={fittedContentViewport}
          onNavigationStart={onMinimapNavigationStart}
        />
      ) : null}

      {/* A legend, because a coloured diagram with no key is a decoration. Sits
          outside the transformed layer with the controls, so it stays legible
          at any zoom. */}
      {overlay !== "none" ? (
        <div className="architecture-overlay-legend" aria-live="polite">
          <b>{overlay === "risk" ? "Risk" : "Coverage"}</b>
          <span className="architecture-legend-keys">
            {overlay === "risk"
              ? (["unassessed", "none", "low", "medium", "high", "critical"] as const).map((band) => (
                <span key={band} className={`architecture-legend-key overlay-${band}`}>{band === "unassessed" ? "not analysed" : band}</span>
              ))
              : (
                <>
                  <span className="architecture-legend-key overlay-gap">no threats</span>
                  <span className="architecture-legend-key overlay-covered">analysed</span>
                </>
              )}
          </span>
          <small>{overlaySummary(overlay, threatIndex, gaps.size)}</small>
        </div>
      ) : null}

      {/* Outside the transformed layer: the controls stay a constant size and
          in a constant corner however far the diagram is zoomed or panned. */}
      <div className="architecture-viewport-controls">
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoomByButton(1 / 1.25)} disabled={viewport.k <= MIN_SCALE}>
          <IconZoomOut size={14} />
        </button>
        {/* The readout doubles as the reset: every canvas tool puts "back to
            100%" behind the number, and it saves a fifth button. */}
        <button type="button" className="architecture-zoom-level" title="Reset to 100%" aria-label={`Zoom ${Math.round(viewport.k * 100)} percent. Reset to 100 percent`} onClick={() => zoomByButton(1 / viewport.k)}>
          {Math.round(viewport.k * 100)}%
        </button>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoomByButton(1.25)} disabled={viewport.k >= MAX_SCALE}>
          <IconZoomIn size={14} />
        </button>
        <button type="button" title="Fit diagram" aria-label="Fit diagram to view" onClick={() => fitToContent(true)} disabled={!fitBounds}>
          <IconFit size={14} />
        </button>
        {interactive && (onCommand || onLayout) ? (
          <button type="button" title="Arrange automatically" aria-label="Arrange the diagram automatically" onClick={runAutoLayout} disabled={architecture.elements.length === 0}>
            <IconLayout size={14} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
