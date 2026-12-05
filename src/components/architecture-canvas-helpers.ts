// Pure geometry, selection, focus-order, keyboard, draft, and announcement helpers for ArchitectureCanvas
import type { Architecture, ArchElement, CanvasLayerVisibility, CanvasPosition, TrustBoundaryRegion } from "../lib/types";
import { defaultPosition, NODE_HEIGHT, NODE_WIDTH, positionsFor } from "../lib/canvas-geometry";
import { resolveRegions } from "../lib/canvas-boundaries";
import { contentBounds, screenToWorld, type Rect, type Viewport } from "../lib/canvas-viewport";
import type { SystemCanvasCommand } from "../lib/tara-canvas-commands";
import type { ResolvedCanvasGroup, ResolvedCanvasGroups } from "../lib/tara-canvas-groups";
import {
  parseSystemCanvasStencil,
  type CanvasStencilTransfer,
  type SystemCanvasStencil,
} from "../lib/tara-canvas-stencil";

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

export const CANVAS_WIDTH = 1000;
export const CANVAS_HEIGHT = 500;
export const WORLD_MAX = 12000;
export const WORLD_MARGIN = 320;

export function focusKey(ref: { kind: "element" | "flow" | "boundary" | "group"; id: string }): string {
  return `${ref.kind}:${ref.id}`;
}

export function constrain(position: CanvasPosition): CanvasPosition {
  return {
    x: Math.max(18, Math.min(WORLD_MAX - NODE_WIDTH, Math.round(position.x))),
    y: Math.max(24, Math.min(WORLD_MAX - NODE_HEIGHT, Math.round(position.y))),
  };
}

export function regionsFor(architecture: Architecture, positions: Map<string, CanvasPosition>): TrustBoundaryRegion[] {
  return resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT);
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
  const boundaryRefs: FocusableRef[] = regionsFor(architecture, positionsFor(architecture))
    .map((region) => ({ kind: "boundary", id: region.id }));
  return [...orderedNodes, ...flowRefs, ...boundaryRefs];
}

export function nextCanvasFocusIndex(total: number, current: number, delta: 1 | -1): number {
  if (total <= 0) return current;
  return (current + delta + total) % total;
}

export function resolveRovingIndex(order: FocusableRef[], rovingKey: string): number {
  const index = order.findIndex((item) => focusKey(item) === rovingKey);
  return index === -1 ? 0 : index;
}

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

export function nudgeAnnouncement(name: string, position: CanvasPosition): string {
  return `${name} moved to x ${position.x}, y ${position.y}`;
}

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
