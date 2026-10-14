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
  positionsFor,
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
import { alignRects, distributeRects, marqueeHits, toggleSelected, type AlignMode, type DistributeAxis } from "../lib/canvas-align";
import {
  curveMidpoint,
  curvePath,
  placeFlowLabels,
  type FlowCurve,
  type LabelPlacement,
} from "../lib/canvas-labels";
import {
  materializeRegions,
  membershipFor,
  MIN_BOUNDARY_SIZE,
  nestingDepth,
  normalizeRegion,
  resizeRegion,
  resolveRegions,
  RESIZE_HANDLES,
  type ResizeHandle,
} from "../lib/canvas-boundaries";
import {
  alignmentGuides,
  canvasFitBounds,
  commitFittedViewport,
  contentBounds,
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
  type Rect,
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
  parseSystemCanvasStencil,
  type CanvasStencilTransfer,
  type SystemCanvasStencil,
} from "../lib/tara-canvas-stencil";
import { CanvasMinimap } from "./canvas/CanvasMinimap";

export type ArchitectureSelection = { kind: "element" | "flow" | "boundary" | "group"; id: string } | null;
export type ArchitectureObjectRef = Exclude<ArchitectureSelection, null>;

export type CanvasUiRequest =
  | { kind: "add-at"; position: CanvasPosition }
  | { kind: "edit"; selection: Exclude<ArchitectureSelection, null> }
  | { kind: "connect-from"; sourceId: string }
  | { kind: "connect-pair"; sourceId: string; targetId: string }
  | { kind: "context"; selection: ArchitectureSelection; screen: CanvasPosition; world: CanvasPosition }
  | { kind: "paste-at"; position: CanvasPosition };

/** UI-owned editing work that cannot be materialized into a System command
 * without clipboard state, id generation, or a group-name decision. */
export type CanvasShortcutAction =
  | { kind: "copy"; selection: ArchitectureSelection; elementIds: string[] }
  | { kind: "duplicate"; selection: ArchitectureSelection; elementIds: string[] }
  | { kind: "group"; elementIds: string[] }
  | { kind: "ungroup"; groupId: string };

// One entry in the canvas's documented keyboard order (Spec §4.5).
export interface FocusableRef {
  kind: "element" | "flow" | "boundary" | "group";
  id: string;
}

export interface CanvasSelectionGeometry {
  nodes: readonly (Rect & { id: string })[];
  flows: readonly { id: string; source: CanvasPosition; target: CanvasPosition }[];
  boundaries: readonly (Rect & { id: string })[];
  groups: readonly (Rect & { id: string })[];
}

export function canvasEffectiveSelectionRefs(
  selected: ArchitectureSelection,
  multi: readonly string[],
  selectionRefs?: readonly ArchitectureObjectRef[],
): ArchitectureObjectRef[] {
  if (selectionRefs !== undefined) {
    return [...new Map(selectionRefs.map((ref) => [focusKey(ref), ref])).values()];
  }
  if (selected?.kind === "group") return [selected];
  const refs: ArchitectureObjectRef[] = multi.map((id) => ({ kind: "element", id }));
  if (selected) refs.push(selected);
  return [...new Map(refs.map((ref) => [focusKey(ref), ref])).values()];
}

export type CanvasArrangementValidity =
  | { status: "ready"; elementIds: string[] }
  | { status: "rejected"; elementIds: string[]; reason: string };

export function canvasArrangementValidity(
  refs: readonly ArchitectureObjectRef[],
  lockedObjectKeys: ReadonlySet<string>,
): CanvasArrangementValidity {
  const unique = [...new Map(refs.map((ref) => [focusKey(ref), ref])).values()];
  const elementIds = unique.filter((ref) => ref.kind === "element").map(({ id }) => id);
  if (unique.some((ref) => ref.kind !== "element")) {
    return { status: "rejected", elementIds, reason: "Align and Distribute require an element-only selection." };
  }
  const lockedCount = elementIds.filter((id) => lockedObjectKeys.has(`architectureElement:${id}`)).length;
  if (lockedCount > 0) {
    return {
      status: "rejected",
      elementIds,
      reason: `Unlock ${lockedCount} position${lockedCount === 1 ? "" : "s"} before aligning or distributing this selection.`,
    };
  }
  return { status: "ready", elementIds };
}

export function canvasSelectionBounds(
  refs: readonly ArchitectureObjectRef[],
  geometry: CanvasSelectionGeometry,
): Rect | null {
  const nodes = new Map(geometry.nodes.map((rect) => [rect.id, rect]));
  const flows = new Map(geometry.flows.map((flow) => [flow.id, flow]));
  const boundaries = new Map(geometry.boundaries.map((rect) => [rect.id, rect]));
  const groups = new Map(geometry.groups.map((rect) => [rect.id, rect]));
  const rects = refs.flatMap<Rect>((ref) => {
    if (ref.kind === "element") return nodes.get(ref.id) ? [nodes.get(ref.id)!] : [];
    if (ref.kind === "boundary") return boundaries.get(ref.id) ? [boundaries.get(ref.id)!] : [];
    if (ref.kind === "group") return groups.get(ref.id) ? [groups.get(ref.id)!] : [];
    const flow = flows.get(ref.id);
    return flow ? [
      { x: flow.source.x, y: flow.source.y, width: NODE_WIDTH, height: NODE_HEIGHT },
      { x: flow.target.x, y: flow.target.y, width: NODE_WIDTH, height: NODE_HEIGHT },
    ] : [];
  });
  return contentBounds(rects);
}

// The stable identity key a `FocusableRef` (or an `ArchitectureSelection`,
// which shares its exact `{kind, id}` shape) is addressed by across a
// re-render. `resolveRovingIndex` and the roving-tabindex state below both
// key off this same string so a re-sort of `focusOrder`'s output can move an
// item's numeric position without ever invalidating the key that still
// names it.
function focusKey(ref: { kind: "element" | "flow" | "boundary" | "group"; id: string }): string {
  return `${ref.kind}:${ref.id}`;
}

interface ArchitectureCanvasProps {
  architecture: Architecture;
  selected: ArchitectureSelection;
  highlightedThreat?: GeneratedThreat | null;
  interactive?: boolean;
  compact?: boolean;
  onSelect: (selection: ArchitectureSelection) => void;
  onMove?: (elementId: string, position: CanvasPosition) => void;
  /** Apply a whole computed layout at once. The canvas owns the node metrics
   *  and so computes the positions; the caller owns the model write, and must
   *  apply them as ONE mutation -- an auto-layout that lands as one undo entry
   *  per node would take fifty ⌘Z presses to take back. */
  onLayout?: (positions: Map<string, CanvasPosition>) => void;
  /** Persist boundary geometry. Receives the full region list, already
   *  materialized: the first edit to any boundary freezes all of them, so a
   *  diagram never mixes regions that stay put with regions that still snap
   *  back around their members. */
  onBoundaries?: (regions: TrustBoundaryRegion[]) => void;
  /** Which TARA overlay to paint. The canvas stays ignorant of projects and
   *  risk arithmetic: the caller builds the index, the canvas renders bands. */
  overlay?: OverlayMode;
  threatIndex?: ThreatIndex | null;
  /** A derived attack route to highlight. Everything off the route dims, so
   *  the chain reads as a chain rather than as more coloured boxes. */
  trace?: AttackTrace | null;
  /** Element ids in the multi-selection. Separate from `selected`, which stays
   *  a single object and drives the inspector: "which one am I editing" and
   *  "which ones am I moving together" are different questions. */
  multi?: string[];
  onMulti?: (ids: string[]) => void;
  /** Apply many moves as ONE mutation -- see onLayout for why. */
  onMoveMany?: (moves: Map<string, CanvasPosition>) => void;
  /** Id of an element elsewhere in the page describing the canvas's keyboard
   *  path (Task 9 review, C2) -- wired onto the root as `aria-describedby`
   *  when given. Optional and omitted by the read-only Analyze-mode canvas
   *  (Architecture.tsx), which has no Alt+Arrow nudge to describe. */
  describedById?: string;
  /** Restores the local workspace view without writing it into the analytical model. */
  initialViewport?: Viewport;
  /** Parent-owned viewport for controlled canvas navigation. */
  viewport?: Viewport;
  /** Reports pan/zoom changes to the workspace preference layer. */
  onViewportChange?: (viewport: Viewport) => void;
  /** Reports the measured frame size for controlled framing consumers. */
  onFrameSizeChange?: (size: { width: number; height: number }) => void;
  /** Keeps the projection-only minimap out of canvas variants that do not expose it. */
  showMinimap?: boolean;
  /** Presentation layers filter minimap primitives before they are projected. */
  layers?: CanvasLayerVisibility;
  /** Records one local-navigation entry before a minimap gesture changes the viewport. */
  onMinimapNavigationStart?: () => void;
  /** Records one local-navigation entry before a fit command changes the viewport. */
  onFitNavigationStart?: () => void;
  onCommand?: (command: SystemCanvasCommand) => void;
  onRequest?: (request: CanvasUiRequest) => void;
  onShortcutAction?: (action: CanvasShortcutAction) => void;
  onSelectAll?: (refs: ArchitectureObjectRef[]) => void;
  onStencilDrop?: (stencil: SystemCanvasStencil, position: CanvasPosition) => void;
  /** An Add-rail stencil is waiting for one native background click. */
  activePlacement?: boolean;
  /** Complete parent-authoritative typed selection. When omitted, the canvas
   * retains its standalone selected+element-multi fallback. */
  selectionRefs?: readonly ArchitectureObjectRef[];
  resolvedGroups?: ResolvedCanvasGroups;
  lockedObjectKeys?: ReadonlySet<string>;
  compatibleTargetIds?: ReadonlySet<string>;
  compatibleSourceIds?: ReadonlySet<string>;
  groupWarningCounts?: ReadonlyMap<string, number>;
  /** Parent-owned dialogs and menus can suspend canvas editing shortcuts
   * without changing the read-only rendering contract. */
  shortcutsEnabled?: boolean;
}

// The area `defaultPosition` lays unpositioned elements out across. It is no
// longer the canvas's size -- the world grows with its content (see
// `worldSize`) -- only the region a brand-new diagram starts in.
const CANVAS_WIDTH = 1000;
const CANVAS_HEIGHT = 500;
// How far a node may be dragged or nudged from the origin. Positions stay in
// the positive quadrant: `fitViewport` and the SVG export both take the world
// as a box starting at 0,0, and letting nodes go negative would put content
// outside it. 12000 is roughly 70 nodes across at the layout's own spacing --
// far past any real vehicle architecture, but bounded, so a runaway drag
// cannot push a node somewhere `fit` has to travel miles to find.
const WORLD_MAX = 12000;
// Slack kept beyond the content's own bounds so there is somewhere to drag to.
const WORLD_MARGIN = 320;

type CanvasEditingKeyInput = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

export type CanvasEditingKeyEffect =
  | { kind: "remove" | "copy" | "paste" | "duplicate" | "group" | "ungroup" | "select-all" }
  | { kind: "fit-selection" | "fit-model" | "toggle-lock" | "add" | "context" | "cancel" | "none" };

export function canvasEditingKeyEffect(event: CanvasEditingKeyInput, canToggleLock: boolean): CanvasEditingKeyEffect {
  if (event.altKey) return { kind: "none" };
  const key = event.key.toLowerCase();
  const mod = event.metaKey !== event.ctrlKey && (event.metaKey || event.ctrlKey);
  if ((event.key === "Delete" || event.key === "Backspace") && !mod && !event.shiftKey) return { kind: "remove" };
  if (event.key === "Escape" && !mod && !event.shiftKey) return { kind: "cancel" };
  if (event.key === "F10" && event.shiftKey && !mod) return { kind: "context" };
  if (mod) {
    if (key === "a" && !event.shiftKey) return { kind: "select-all" };
    if (key === "c" && !event.shiftKey) return { kind: "copy" };
    if (key === "v" && !event.shiftKey) return { kind: "paste" };
    if (key === "d" && !event.shiftKey) return { kind: "duplicate" };
    if (key === "g") return { kind: event.shiftKey ? "ungroup" : "group" };
    return { kind: "none" };
  }
  if (event.metaKey || event.ctrlKey) return { kind: "none" };
  if (key === "f") return { kind: event.shiftKey ? "fit-model" : "fit-selection" };
  if (key === "l" && !event.shiftKey) return canToggleLock ? { kind: "toggle-lock" } : { kind: "none" };
  if (key === "a" && !event.shiftKey) return { kind: "add" };
  return { kind: "none" };
}

export function canvasRootKeyDecision(
  event: CanvasEditingKeyInput,
  activeDraftKind: CanvasDraftKind | null,
  interactive: boolean,
  shortcutsEnabled: boolean,
  editableTarget: boolean,
): { kind: "cancel-draft" | "admit-editing" | "none" } {
  if (activeDraftKind && canvasEditingKeyEffect(event, false).kind === "cancel") return { kind: "cancel-draft" };
  if (!interactive || !shortcutsEnabled || editableTarget) return { kind: "none" };
  return { kind: "admit-editing" };
}

export function canvasDraftCancellationAnnouncement(
  kind: CanvasDraftKind,
  cause: "escape" | "passive" = "passive",
): string {
  if (kind === "connect") return "Connection cancelled.";
  return cause === "escape" ? "Canvas action cancelled." : "";
}

export function canvasWorldPosition(screen: CanvasPosition, frameOrigin: CanvasPosition, viewport: Viewport): CanvasPosition {
  return screenToWorld(viewport, { x: screen.x - frameOrigin.x, y: screen.y - frameOrigin.y });
}

export function canvasBackgroundRequest(
  screen: CanvasPosition,
  frameOrigin: CanvasPosition,
  viewport: Viewport,
): Extract<CanvasUiRequest, { kind: "add-at" }> {
  return { kind: "add-at", position: canvasWorldPosition(screen, frameOrigin, viewport) };
}

export function canvasActivatedPlacementRequest(
  active: boolean,
  draft: { kind: CanvasDraftKind; moved?: boolean } | null,
  screen: CanvasPosition,
  frameOrigin: CanvasPosition,
  viewport: Viewport,
): Extract<CanvasUiRequest, { kind: "add-at" }> | undefined {
  if (!active || draft?.kind !== "pan" || draft.moved) return undefined;
  return canvasBackgroundRequest(screen, frameOrigin, viewport);
}

export function canvasStencilDrop(
  transfer: CanvasStencilTransfer,
  screen: CanvasPosition,
  frameOrigin: CanvasPosition,
  viewport: Viewport,
): { stencil: SystemCanvasStencil; position: CanvasPosition } | undefined {
  const stencil = parseSystemCanvasStencil(transfer);
  return stencil ? { stencil, position: canvasWorldPosition(screen, frameOrigin, viewport) } : undefined;
}

export function canvasContextRequest(
  selection: ArchitectureSelection,
  screen: CanvasPosition,
  frameOrigin: CanvasPosition,
  viewport: Viewport,
): Extract<CanvasUiRequest, { kind: "context" }> {
  return { kind: "context", selection, screen, world: canvasWorldPosition(screen, frameOrigin, viewport) };
}

export function isCompatibleConnectionTarget(
  sourceId: string,
  targetId: string,
  compatibleTargetIds: ReadonlySet<string>,
): boolean {
  return sourceId !== targetId && compatibleTargetIds.has(targetId);
}

export function isCompatibleConnectionSource(
  element: Pick<ArchElement, "id" | "kind">,
  compatibleSourceIds?: ReadonlySet<string>,
): boolean {
  return element.kind !== "trustBoundary"
    && (compatibleSourceIds === undefined || compatibleSourceIds.has(element.id));
}

export function canStartGeometryDrag(
  interactive: boolean,
  hasCommitPort: boolean,
  objectKeys: readonly string[],
  lockedObjectKeys: ReadonlySet<string>,
): boolean {
  return interactive && hasCommitPort && objectKeys.every((key) => !lockedObjectKeys.has(key));
}

export function canvasMoveCommand(
  moves: ReadonlyMap<string, CanvasPosition>,
): Extract<SystemCanvasCommand, { kind: "elements.move" }> {
  return { kind: "elements.move", positions: Object.fromEntries(moves) };
}

export function canvasGroupMoveCommand(
  group: ResolvedCanvasGroup,
  positions: ReadonlyMap<string, CanvasPosition>,
  delta: CanvasPosition,
  lockedObjectKeys: ReadonlySet<string>,
  commitKind: "pointerup" | "pointercancel" | "keyboard",
): Extract<SystemCanvasCommand, { kind: "elements.move" }> | undefined {
  if (commitKind === "pointercancel" || (delta.x === 0 && delta.y === 0)
    || group.memberKeys.some((key) => lockedObjectKeys.has(key))) return undefined;
  const translation = canvasGroupTranslation(group, positions, delta);
  if (!translation || (translation.delta.x === 0 && translation.delta.y === 0)) return undefined;
  return canvasMoveCommand(translation.positions);
}

export function canvasGroupTranslation(
  group: ResolvedCanvasGroup,
  positions: ReadonlyMap<string, CanvasPosition>,
  delta: CanvasPosition,
): { delta: CanvasPosition; positions: Map<string, CanvasPosition> } | undefined {
  const origins = group.memberIds.map((id) => positions.get(id));
  if (origins.length === 0 || origins.some((origin) => !origin)) return undefined;
  const points = origins as CanvasPosition[];
  const roundedDelta = { x: Math.round(delta.x), y: Math.round(delta.y) };
  const sharedDelta = {
    x: Math.max(
      18 - Math.min(...points.map(({ x }) => x)),
      Math.min(WORLD_MAX - NODE_WIDTH - Math.max(...points.map(({ x }) => x)), roundedDelta.x),
    ),
    y: Math.max(
      24 - Math.min(...points.map(({ y }) => y)),
      Math.min(WORLD_MAX - NODE_HEIGHT - Math.max(...points.map(({ y }) => y)), roundedDelta.y),
    ),
  };
  const moves = new Map<string, CanvasPosition>();
  for (const id of group.memberIds) {
    const origin = positions.get(id)!;
    moves.set(id, { x: origin.x + sharedDelta.x, y: origin.y + sharedDelta.y });
  }
  return { delta: sharedDelta, positions: moves };
}

export function canvasGroupKeyboardNudge(
  group: ResolvedCanvasGroup,
  positions: ReadonlyMap<string, CanvasPosition>,
  effect: Extract<CanvasKeyEffect, { kind: "nudge" }>,
  shiftKey: boolean,
  lockedObjectKeys: ReadonlySet<string>,
): { command: Extract<SystemCanvasCommand, { kind: "elements.move" }>; position: CanvasPosition } | undefined {
  if (group.memberKeys.some((key) => lockedObjectKeys.has(key))) return undefined;
  const step = shiftKey ? 20 : 8;
  const translation = canvasGroupTranslation(group, positions, {
    x: effect.dx * step,
    y: effect.dy * step,
  });
  if (!translation || (translation.delta.x === 0 && translation.delta.y === 0)) return undefined;
  return {
    command: canvasMoveCommand(translation.positions),
    position: {
      x: group.rect.x + translation.delta.x,
      y: group.rect.y + translation.delta.y,
    },
  };
}

export function canvasGroupPreviewRect(
  group: ResolvedCanvasGroup,
  activeGroupId: string | undefined,
  draftPosition: CanvasPosition | null,
): ResolvedCanvasGroup["rect"] {
  return activeGroupId === group.id && draftPosition
    ? { ...group.rect, x: draftPosition.x, y: draftPosition.y }
    : group.rect;
}

export function canvasBoundaryCommand(
  boundaries: TrustBoundaryRegion[],
): Extract<SystemCanvasCommand, { kind: "boundary.replace-all" }> {
  return { kind: "boundary.replace-all", boundaries };
}

export function shouldCommitPointerDraft(
  eventType: string,
  origin: CanvasPosition,
  draft: CanvasPosition,
): boolean {
  return eventType === "pointerup" && (origin.x !== draft.x || origin.y !== draft.y);
}

export function isPrimaryCanvasPointer(event: Pick<PointerEvent, "button" | "isPrimary">): boolean {
  return event.button === 0 && event.isPrimary;
}

export type CanvasDraftKind = "node" | "group" | "boundary" | "marquee" | "pan" | "connect";
export type CanvasDraftOwner = { kind: CanvasDraftKind; pointerId: number };
export type CanvasDraftRouteEvent =
  | { type: "start"; kind: CanvasDraftKind; pointerId: number; button: number; isPrimary: boolean }
  | { type: "pointermove" | "pointerup" | "pointercancel" | "lostpointercapture"; pointerId: number }
  | { type: "escape" };

export function canvasDraftRoute(
  owner: CanvasDraftOwner | null,
  event: CanvasDraftRouteEvent,
): { owner: CanvasDraftOwner | null; effect: "start" | "preview" | "commit" | "cancel" | "ignore" } {
  if (event.type === "start") {
    if (owner || !isPrimaryCanvasPointer(event)) return { owner, effect: "ignore" };
    return { owner: { kind: event.kind, pointerId: event.pointerId }, effect: "start" };
  }
  if (event.type === "escape") return owner ? { owner: null, effect: "cancel" } : { owner, effect: "ignore" };
  if (!owner || owner.pointerId !== event.pointerId) return { owner, effect: "ignore" };
  if (event.type === "pointermove") return { owner, effect: "preview" };
  return { owner: null, effect: event.type === "pointerup" ? "commit" : "cancel" };
}

export type CanvasDraftTarget =
  | { kind: "node"; id: string; memberIds: readonly string[]; objectKeys: readonly string[] }
  | { kind: "group"; id: string; memberIds: readonly string[]; objectKeys: readonly string[]; collapsed: boolean }
  | { kind: "boundary"; id: string; objectKeys: readonly string[] }
  | { kind: "marquee" }
  | { kind: "pan" }
  | { kind: "connect"; sourceId: string; targetId?: string | null };

export interface CanvasDraftAvailability {
  geometryEnabled: boolean;
  multiEnabled: boolean;
  connectionEnabled: boolean;
  elementIds: ReadonlySet<string>;
  visibleElementIds?: ReadonlySet<string>;
  boundaryIds: ReadonlySet<string>;
  groups: ReadonlyMap<string, { collapsed: boolean; memberIds: readonly string[] }>;
  lockedObjectKeys: ReadonlySet<string>;
}

export function canvasDraftTargetIsValid(
  target: CanvasDraftTarget,
  availability: CanvasDraftAvailability,
): boolean {
  if (target.kind === "pan") return true;
  if (target.kind === "marquee") return availability.multiEnabled;
  if (target.kind === "connect") {
    return availability.connectionEnabled
      && (availability.visibleElementIds ?? availability.elementIds).has(target.sourceId)
      && (!target.targetId || (availability.visibleElementIds ?? availability.elementIds).has(target.targetId));
  }
  if (!availability.geometryEnabled || target.objectKeys.some((key) => availability.lockedObjectKeys.has(key))) return false;
  if (target.kind === "boundary") return availability.boundaryIds.has(target.id);
  if (target.memberIds.some((id) => !availability.elementIds.has(id))) return false;
  if (target.kind === "node") {
    const visibleIds = availability.visibleElementIds ?? availability.elementIds;
    return target.memberIds.every((id) => visibleIds.has(id));
  }
  const current = availability.groups.get(target.id);
  if (!current || current.collapsed !== target.collapsed || current.memberIds.length !== target.memberIds.length) return false;
  const capturedIds = new Set(target.memberIds);
  return current.memberIds.every((id) => capturedIds.has(id));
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

// Clamps a position into the world. Previously this clamped into the fixed
// 1000x500 viewport, which meant the diagram could hold about a dozen nodes
// before they had nowhere left to go -- a vehicle E/E architecture is 30-100
// ECUs. The floor stays off the exact origin so a node at the top-left still
// has its boundary label and drop shadow inside the world.
function constrain(position: CanvasPosition): CanvasPosition {
  return {
    x: Math.max(18, Math.min(WORLD_MAX - NODE_WIDTH, Math.round(position.x))),
    y: Math.max(24, Math.min(WORLD_MAX - NODE_HEIGHT, Math.round(position.y))),
  };
}

// The boundary regions to draw: the project's own geometry once it has any,
// and the old name-derived bounding boxes until then (canvas-boundaries.ts
// explains why there is no migration). Shared by `focusOrder` and the render so
// the keyboard order can never list a region the canvas does not draw.
function regionsFor(architecture: Architecture, positions: Map<string, CanvasPosition>): TrustBoundaryRegion[] {
  return resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT);
}

export function visibleSelectableRefs(
  architecture: Architecture,
  resolvedGroups?: ResolvedCanvasGroups,
  _lockedObjectKeys?: ReadonlySet<string>,
): ArchitectureObjectRef[] {
  return focusOrder(architecture, resolvedGroups);
}

export function canvasSelectionActivation(
  selection: ArchitectureSelection,
  multi: readonly string[],
  selectionRefs?: readonly ArchitectureObjectRef[],
): { selection: ArchitectureSelection; multi: string[] } {
  const selectionIsAuthoritative = Boolean(selection
    && selectionRefs?.some((ref) => focusKey(ref) === focusKey(selection)));
  return {
    selection,
    multi: selection?.kind === "group" && !selectionIsAuthoritative ? [] : [...multi],
  };
}

export function canvasEffectiveShortcutSelection(
  effect: CanvasEditingKeyEffect,
  focusedSelection: ArchitectureSelection,
  controlledSelection: ArchitectureSelection,
  controlledMulti: readonly string[],
  selectionRefs?: readonly ArchitectureObjectRef[],
): { selection: ArchitectureSelection; multi: string[]; activate: boolean } {
  const controlled = canvasSelectionActivation(controlledSelection, controlledMulti, selectionRefs);
  if (effect.kind !== "context") return { ...controlled, activate: false };
  const selection = focusedSelection ?? controlled.selection;
  const activation = canvasSelectionActivation(selection, controlled.multi, selectionRefs);
  return {
    ...activation,
    activate: Boolean(focusedSelection
      && focusKey(focusedSelection) !== (controlled.selection ? focusKey(controlled.selection) : "")),
  };
}

export function canvasLockKeysForSelection(
  selection: ArchitectureSelection,
  selectedElementIds: readonly string[],
  resolvedGroups?: ResolvedCanvasGroups,
): string[] {
  if (selection?.kind === "group") {
    return [...(resolvedGroups?.groupById.get(selection.id)?.memberKeys ?? [])];
  }
  if (selection?.kind === "boundary") return [`trustBoundary:${selection.id}`];
  if (selectedElementIds.length > 0) {
    return selectedElementIds.map((id) => `architectureElement:${id}`);
  }
  return [];
}

// Spec §4.5's "documented order": reading order, top-to-bottom then
// left-to-right, with every flow placed after every element. Elements sit
// at x/y positions on a canvas -- following `architecture.elements`' own
// array order would tab around the screen unpredictably, since that array
// order is creation order, not layout order. Positions that tie (two
// elements pinned to the exact same spot) break on the element's original
// array index via the explicit `|| a.index - b.index` below. Correction
// (Task 9 review, M2): that explicit tie-break is belt-and-braces, not what
// makes the order deterministic on its own -- `Array.prototype.sort` has
// been a stable sort since ES2019, so equal-position entries would already
// keep their relative input order (and therefore this same result) without
// it. It stays because it pins the contract explicitly rather than leaning
// on an engine guarantee the reader has to already know to trust, and
// because `focusOrder`'s own test suite asserts on it directly.
//
// Flows are left in their given array order rather than sorted by their
// endpoints' positions: unlike elements they have no single x/y of their
// own (their label floats at the midpoint of two elements that can each
// move independently), so there is no reading-order coordinate to sort
// them by that wouldn't itself be arbitrary.
//
// A flow whose sourceId/targetId no longer resolves to an element (Task 9
// review, C1 -- validateArchitecture's "Broken data flow" message models
// exactly this) is excluded here, matching the render below (`if (!source
// || !target) return null`) element for element. Without this filter,
// `order` could list more stops than the canvas actually renders --
// tabindex="0" landing on an index with no button behind it, and arrowing
// onto that index becoming a dead end that no key press can leave, since
// `itemRefs.current[next]?.focus()` is a no-op against a slot that was
// never assigned. `elementIds` (not `positions`) is the source of truth for
// "does this flow's endpoint still exist": positions always has an entry
// for every element in `architecture.elements` (defaultPosition never
// fails), so `elementIds.has(id)` and the render's `positions.get(id)`
// agree exactly on which flows are renderable.
export function focusOrder(architecture: Architecture, resolvedGroups?: ResolvedCanvasGroups): FocusableRef[] {
  const total = architecture.elements.length;
  const orderedNodes: FocusableRef[] = [
    ...architecture.elements
      .map((element, index) => ({
        kind: "element" as const,
        id: element.id,
        index,
        position: element.position ?? defaultPosition(index, total),
      }))
      .filter((element) => !resolvedGroups?.hiddenElementIds.has(element.id)),
    ...(resolvedGroups?.groups.map((group, index) => ({
      kind: "group" as const,
      id: group.id,
      index: total + index,
      position: { x: group.rect.x, y: group.rect.y },
    })) ?? []),
  ]
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x || a.index - b.index)
    .map(({ kind, id }) => ({ kind, id }));
  const elementIds = new Set(architecture.elements.map((element) => element.id));
  const flowRefs: FocusableRef[] = architecture.flows
    .filter((flow) => !resolvedGroups?.hiddenFlowIds.has(flow.id)
      && elementIds.has(flow.sourceId) && elementIds.has(flow.targetId))
    .map((flow) => ({ kind: "flow", id: flow.id }));
  // Boundaries come last, after every element and flow. They are the diagram's
  // containers rather than its contents: a keyboard user arrowing through the
  // canvas wants the things inside the zones before the zones themselves, and
  // putting them first would mean tabbing past every trust zone to reach the
  // first ECU.
  const boundaryRefs: FocusableRef[] = regionsFor(architecture, positionsFor(architecture))
    .map((region) => ({ kind: "boundary", id: region.id }));
  return [...orderedNodes, ...flowRefs, ...boundaryRefs];
}

// Roving-tabindex step for the canvas's single tab stop, mirroring
// Shell.tsx's nextNavIndex. Unlike the sidebar nav, nothing on the canvas
// is ever disabled -- every element and flow is always a valid stop -- so
// there is no "keep looking" loop to bound in the first place: a wrapping
// modulo already can't spin, because it never loops at all.
export function nextCanvasFocusIndex(total: number, current: number, delta: 1 | -1): number {
  if (total <= 0) return current;
  return (current + delta + total) % total;
}

// Resolves the roving tab stop's current numeric index from its stable
// identity key (Task 9 review, logged-not-fixed observation -- fixed here).
// `rovingKey` in state below is a `focusKey` string, not a number: a nudge
// (Alt+Arrow) or a deletion can change which numeric index an item sits at
// in a freshly-recomputed `order`, and a numeric index stored in state has
// no way to notice that -- it just keeps pointing at whatever slot it used
// to name, stripping tabindex="0" off the item the user is still literally
// focused on and putting it on an unrelated item instead (`document.activeElement`
// is unaffected -- the browser doesn't blur an element just because its
// tabindex attribute changes -- so the only user-visible symptom is tabbing
// away and back landing somewhere other than where focus was left).
// Deriving the index fresh from the identity key here, every render, means
// a re-sort moves the item and the roving stop follows it, because they're
// the same fact rather than two numbers that can drift apart. Falls back to
// the first item in reading order if the key doesn't resolve at all -- the
// item it named was deleted, or (per C1 above) a flow's endpoint just broke
// -- and equally when `order` is empty outright, since `findIndex` on an
// empty array already returns -1, needing no separate empty-array branch.
export function resolveRovingIndex(order: FocusableRef[], rovingKey: string): number {
  const index = order.findIndex((item) => focusKey(item) === rovingKey);
  return index === -1 ? 0 : index;
}

// The canvas's key -> effect decision (Task 9 review, I1/I2/I3): what a
// keydown on an element or flow button should do, extracted the same way
// listbox.tsx's own `listboxKeyEffect` extracts its key->decision, so it's
// directly unit-testable without a DOM. Before this, the decision lived
// split across two closures wired together by hand inside the keydown
// handler -- removing the Alt gate entirely, or inverting the arrow->delta
// mapping below, both left the full suite green, because nothing exercised
// the decision on its own, independent of the closures that acted on it.
//
// `canMove` is the caller's "can Alt+Arrow actually reposition this item"
// fact -- true only for an element button in interactive Design mode with
// `onMove` wired; always false for a flow button, since a flow has no x/y
// of its own to nudge (its label floats at the midpoint of two elements
// that can each move independently). When Alt is held but the item can't
// move, this returns "blocked" rather than falling through to "move":
// Alt+Arrow must never drive roving-focus navigation (before this, a
// flow's Alt+Arrow silently navigated focus instead, while an element's
// did nothing and leaked to the browser's Back/Forward) -- the caller
// still calls `preventDefault()` for a "blocked" effect, so the keystroke
// never reaches the webview either way.
export type CanvasKeyEffect =
  | { kind: "nudge"; dx: -1 | 0 | 1; dy: -1 | 0 | 1 }
  | { kind: "move"; delta: 1 | -1 }
  | { kind: "blocked" }
  | { kind: "none" };

export function canvasKeyEffect(key: string, altKey: boolean, canMove: boolean): CanvasKeyEffect {
  const dx = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  const dy = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
  if (dx === 0 && dy === 0) return { kind: "none" };
  if (altKey) return canMove ? { kind: "nudge", dx, dy } : { kind: "blocked" };
  return { kind: "move", delta: dx === 1 || dy === 1 ? 1 : -1 };
}

export function canvasObjectKeyEffect(
  key: string,
  altKey: boolean,
  canMove: boolean,
  shortcutsEnabled: boolean,
): CanvasKeyEffect {
  return shortcutsEnabled ? canvasKeyEffect(key, altKey, canMove) : { kind: "none" };
}

// The text an aria-live region announces on selection (Spec §4.5). A flow
// is named by its endpoints -- source -> target -- rather than by its own
// id or internal name, since "flow selected" alone tells a keyboard user
// nothing they didn't already know.
export function selectionAnnouncement(
  architecture: Architecture,
  selected: ArchitectureSelection,
  resolvedGroups?: ResolvedCanvasGroups,
  selectionRefs?: readonly ArchitectureObjectRef[],
  layers?: CanvasLayerVisibility,
): string {
  const boundaryIds = new Set(regionsFor(architecture, positionsFor(architecture)).map(({ id }) => id));
  const refs = canvasEffectiveSelectionRefs(selected, [], selectionRefs).filter((ref) => {
    if (ref.kind === "element") return architecture.elements.some(({ id }) => id === ref.id);
    if (ref.kind === "flow") return architecture.flows.some(({ id }) => id === ref.id);
    if (ref.kind === "boundary") return boundaryIds.has(ref.id);
    return resolvedGroups?.groupById.has(ref.id) ?? false;
  });
  if (refs.length === 0) return "";
  const hiddenCount = refs.filter((ref) => {
    if (ref.kind === "element") {
      return layers?.elements === false || Boolean(resolvedGroups?.hiddenElementIds.has(ref.id));
    }
    if (ref.kind === "flow") {
      return layers?.flows === false || Boolean(resolvedGroups?.hiddenFlowIds.has(ref.id));
    }
    if (ref.kind === "boundary") return layers?.trustBoundaries === false;
    return layers?.analystGroups === false;
  }).length;
  if (refs.length > 1 || hiddenCount > 0) {
    const count = `${refs.length} object${refs.length === 1 ? "" : "s"} selected.`;
    return hiddenCount > 0
      ? `${count} ${hiddenCount} selected object${hiddenCount === 1 ? "" : "s"} hidden.`
      : count;
  }
  const selectedRef = refs[0];
  if (selectedRef.kind === "element") {
    const element = architecture.elements.find((entry) => entry.id === selectedRef.id);
    return element ? `Selected element: ${element.name}` : "";
  }
  if (selectedRef.kind === "boundary") {
    const region = regionsFor(architecture, positionsFor(architecture)).find((entry) => entry.id === selectedRef.id);
    return region ? `Selected trust boundary: ${region.name}` : "";
  }
  if (selectedRef.kind === "group") {
    const group = resolvedGroups?.groupById.get(selectedRef.id);
    return group ? `Selected group: ${group.name}` : "";
  }
  const flow = architecture.flows.find((entry) => entry.id === selectedRef.id);
  if (!flow) return "";
  const source = architecture.elements.find((entry) => entry.id === flow.sourceId)?.name ?? "Unknown";
  const target = architecture.elements.find((entry) => entry.id === flow.targetId)?.name ?? "Unknown";
  return `Selected flow: ${source} to ${target}`;
}

// What the canvas announces after an Alt+Arrow nudge (M8, Phase 4 review).
// A nudge writes a new position and nothing else: `SelectionAnnouncer` above
// reacts only to `selected`, and a nudge deliberately never selects, so a
// screen-reader user pressing Alt+Arrow got no confirmation that anything
// moved and no way to tell how far -- silence the shortcut sheet now teaches
// people to discover. Names the element (the nudge target is the *focused*
// item, which need not be the selected one -- see shortcuts.ts's canvas-nudge
// row) and reports the post-`constrain` coordinates, so a nudge that the
// canvas edge clamped announces the same position twice and, correctly,
// re-announces nothing: the node did not move.
export function nudgeAnnouncement(name: string, position: CanvasPosition): string {
  return `${name} moved to x ${position.x}, y ${position.y}`;
}

// Screen-reader-only companion to the canvas: a live region only announces
// *changes* to content already in the DOM (the same subtlety Shell.tsx's
// SaveIndicator documents), so this mounts unconditionally and empty, and
// only its text content ever changes -- there is no conditional wrapper to
// silently swallow the first announcement. Exported (like SidebarNav /
// SaveIndicator) so it is directly testable with `toBe()` on its exact
// empty-state markup, independent of the rest of the canvas.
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

export function commitCanvasViewport({
  controlled,
  next,
  setInternalViewport,
  onViewportChange,
}: {
  controlled: boolean;
  next: Viewport;
  setInternalViewport: (viewport: Viewport) => void;
  onViewportChange?: (viewport: Viewport) => void;
}): void {
  if (!controlled) setInternalViewport(next);
  onViewportChange?.(next);
}

export function reportCanvasFrameSize(
  size: { width: number; height: number },
  onFrameSizeChange?: (size: { width: number; height: number }) => void,
): void {
  onFrameSizeChange?.(size);
}

export function sameCanvasFrameSize(
  left: { width: number; height: number },
  right: { width: number; height: number },
): boolean {
  return left.width === right.width && left.height === right.height;
}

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
