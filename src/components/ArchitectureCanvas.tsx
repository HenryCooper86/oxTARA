import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Architecture, ArchElement, CanvasPosition, ElementKind, TrustBoundaryRegion } from "../lib/types";
import type { GeneratedThreat } from "../lib/dfd";
import {
  IconCar, IconFile, IconFit, IconFlow, IconLayout, IconShield, IconZoomIn, IconZoomOut,
} from "./icons";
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
} from "../lib/canvas-labels";
import {
  materializeRegions,
  membershipFor,
  MIN_BOUNDARY_SIZE,
  nestingDepth,
  resizeRegion,
  resolveRegions,
  RESIZE_HANDLES,
  type ResizeHandle,
} from "../lib/canvas-boundaries";
import {
  alignmentGuides,
  contentBounds,
  fitViewport,
  GRID,
  IDENTITY,
  layeredLayout,
  MAX_SCALE,
  MIN_SCALE,
  panBy,
  rectFromCorners,
  screenToWorld,
  snapTo,
  zoomAround,
  type Rect,
  type Viewport,
} from "../lib/canvas-viewport";

export type ArchitectureSelection = { kind: "element" | "flow" | "boundary"; id: string } | null;

// One entry in the canvas's documented keyboard order (Spec §4.5).
export interface FocusableRef {
  kind: "element" | "flow" | "boundary";
  id: string;
}

// The stable identity key a `FocusableRef` (or an `ArchitectureSelection`,
// which shares its exact `{kind, id}` shape) is addressed by across a
// re-render. `resolveRovingIndex` and the roving-tabindex state below both
// key off this same string so a re-sort of `focusOrder`'s output can move an
// item's numeric position without ever invalidating the key that still
// names it.
function focusKey(ref: { kind: "element" | "flow" | "boundary"; id: string }): string {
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
  /** Reports pan/zoom changes to the workspace preference layer. */
  onViewportChange?: (viewport: Viewport) => void;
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

function kindIcon(kind: ElementKind) {
  if (kind === "dataStore") return <IconFile size={17} />;
  if (kind === "externalInteractor") return <IconFlow size={17} />;
  if (kind === "trustBoundary") return <IconShield size={17} />;
  return <IconCar size={17} />;
}

// The boundary regions to draw: the project's own geometry once it has any,
// and the old name-derived bounding boxes until then (canvas-boundaries.ts
// explains why there is no migration). Shared by `focusOrder` and the render so
// the keyboard order can never list a region the canvas does not draw.
function regionsFor(architecture: Architecture, positions: Map<string, CanvasPosition>): TrustBoundaryRegion[] {
  return resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT);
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
export function focusOrder(architecture: Architecture): FocusableRef[] {
  const total = architecture.elements.length;
  const orderedElements: FocusableRef[] = architecture.elements
    .map((element, index) => ({
      id: element.id,
      index,
      position: element.position ?? defaultPosition(index, total),
    }))
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x || a.index - b.index)
    .map((entry) => ({ kind: "element", id: entry.id }));
  const elementIds = new Set(architecture.elements.map((element) => element.id));
  const flowRefs: FocusableRef[] = architecture.flows
    .filter((flow) => elementIds.has(flow.sourceId) && elementIds.has(flow.targetId))
    .map((flow) => ({ kind: "flow", id: flow.id }));
  // Boundaries come last, after every element and flow. They are the diagram's
  // containers rather than its contents: a keyboard user arrowing through the
  // canvas wants the things inside the zones before the zones themselves, and
  // putting them first would mean tabbing past every trust zone to reach the
  // first ECU.
  const boundaryRefs: FocusableRef[] = regionsFor(architecture, positionsFor(architecture))
    .map((region) => ({ kind: "boundary", id: region.id }));
  return [...orderedElements, ...flowRefs, ...boundaryRefs];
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

// The text an aria-live region announces on selection (Spec §4.5). A flow
// is named by its endpoints -- source -> target -- rather than by its own
// id or internal name, since "flow selected" alone tells a keyboard user
// nothing they didn't already know.
export function selectionAnnouncement(architecture: Architecture, selected: ArchitectureSelection): string {
  if (!selected) return "";
  if (selected.kind === "element") {
    const element = architecture.elements.find((entry) => entry.id === selected.id);
    return element ? `Selected element: ${element.name}` : "";
  }
  if (selected.kind === "boundary") {
    const region = regionsFor(architecture, positionsFor(architecture)).find((entry) => entry.id === selected.id);
    return region ? `Selected trust boundary: ${region.name}` : "";
  }
  const flow = architecture.flows.find((entry) => entry.id === selected.id);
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
export function SelectionAnnouncer({ architecture, selected }: { architecture: Architecture; selected: ArchitectureSelection }) {
  return <span className="sr-only" aria-live="polite" aria-atomic="true">{selectionAnnouncement(architecture, selected)}</span>;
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
  onViewportChange,
}: ArchitectureCanvasProps) {
  const [drag, setDrag] = useState<{ id: string; startX: number; startY: number; origin: CanvasPosition } | null>(null);
  const [draftPosition, setDraftPosition] = useState<CanvasPosition | null>(null);
  const [boundaryDrag, setBoundaryDrag] = useState<{
    id: string;
    /** null = moving the whole region; otherwise the grip being pulled. */
    handle: ResizeHandle | null;
    startX: number;
    startY: number;
    origin: TrustBoundaryRegion;
  } | null>(null);
  const [boundaryDraft, setBoundaryDraft] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  // Marquee in world coordinates, so it stays anchored to the diagram while
  // the viewport pans under it mid-drag.
  const [marquee, setMarquee] = useState<{ start: CanvasPosition; current: CanvasPosition } | null>(null);
  // Where every co-moving node started, captured once at pointerdown: deriving
  // it per frame from live positions would compound rounding every move.
  const [groupOrigins, setGroupOrigins] = useState<Map<string, CanvasPosition> | null>(null);
  // The Alt+Arrow nudge announcement (M8). Its own live region, separate
  // from SelectionAnnouncer's: a nudge and a selection are different events,
  // and pushing both through one region would mean a nudge that lands on the
  // text already there (re-selecting the same item, say) silently announces
  // nothing. Mounts empty, like every other live region in this app.
  const [nudgeText, setNudgeText] = useState("");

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
  const order = useMemo(() => focusOrder(architecture), [architecture]);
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
    if (!onBoundaries) return;
    onBoundaries(materializeRegions(boundaries).map((region) => (region.id === next.id ? { ...region, ...next } : region)));
  };

  const onCanvasKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    orderPos: number,
    nudgeTarget?: { element: ArchElement; position: CanvasPosition },
    boundaryTarget?: TrustBoundaryRegion,
  ) => {
    if (orderPos < 0) return;
    // A boundary is nudgeable on exactly the same terms an element is, so the
    // whole Alt+Arrow contract (including "blocked" when it cannot move)
    // applies to it unchanged rather than growing a second code path.
    const canMove = Boolean(
      (nudgeTarget && interactive && onMove) || (boundaryTarget && interactive && onBoundaries),
    );
    const effect = canvasKeyEffect(event.key, event.altKey, canMove);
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
    if (effect.kind === "nudge" && boundaryTarget && onBoundaries) {
      const step = event.shiftKey ? 20 : 8;
      const next = {
        ...boundaryTarget,
        x: Math.max(0, boundaryTarget.x + effect.dx * step),
        y: Math.max(0, boundaryTarget.y + effect.dy * step),
      };
      commitBoundary(next);
      setNudgeText(nudgeAnnouncement(boundaryTarget.name, { x: next.x, y: next.y }));
      return;
    }
    if (effect.kind === "nudge" && nudgeTarget && onMove) {
      const step = event.shiftKey ? 20 : 8;
      const next = constrain({
        x: nudgeTarget.position.x + effect.dx * step,
        y: nudgeTarget.position.y + effect.dy * step,
      });
      onMove(nudgeTarget.element.id, next);
      // M8: announce the move. A state write from an event handler, never
      // from the render path.
      setNudgeText(nudgeAnnouncement(nudgeTarget.element.name, next));
    }
    // "blocked": already prevented above; there is nothing left to do --
    // deliberately not falling through to roving navigation (I3).
  };

  const positions = useMemo(() => {
    const next = new Map<string, CanvasPosition>();
    architecture.elements.forEach((element, index) => {
      next.set(element.id, element.position ?? defaultPosition(index, architecture.elements.length));
    });
    if (drag && draftPosition) {
      next.set(drag.id, draftPosition);
      // Everything else in the group follows the dragged node by the same
      // delta, so a multi-drag stays rigid instead of each node snapping to
      // its own grid line independently.
      if (groupOrigins) {
        const dx = draftPosition.x - (groupOrigins.get(drag.id)?.x ?? draftPosition.x);
        const dy = draftPosition.y - (groupOrigins.get(drag.id)?.y ?? draftPosition.y);
        for (const [id, origin] of groupOrigins) {
          if (id === drag.id) continue;
          next.set(id, constrain({ x: origin.x + dx, y: origin.y + dy }));
        }
      }
    }
    return next;
  }, [architecture.elements, drag, draftPosition, groupOrigins]);

  const byId = useMemo(() => new Map(architecture.elements.map((element) => [element.id, element])), [architecture.elements]);
  // Draft geometry while a boundary is being dragged or resized, so the box
  // tracks the pointer without a model write per frame.
  const boundaries = useMemo(() => {
    const resolved = regionsFor({ ...architecture, elements: architecture.elements }, positions);
    if (!boundaryDrag || !boundaryDraft) return resolved;
    return resolved.map((region) => (region.id === boundaryDrag.id ? { ...region, ...boundaryDraft } : region));
  }, [architecture, positions, boundaryDrag, boundaryDraft]);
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

  // The overlay class an object carries. Risk reuses the product's existing
  // risk ramp -- `risk-critical` means the same red here as on a risk pill in
  // a table -- so the diagram teaches no second colour vocabulary.
  const overlayClass = (kind: "element" | "flow", id: string) => {
    if (overlay === "none") return "";
    if (overlay === "coverage") {
      return kind === "element" && gaps.has(id) ? " overlay-gap" : " overlay-covered";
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
  const suppliedInitialViewport = initialViewport !== undefined;
  const [viewport, setViewport] = useState<Viewport>(() => initialViewport ?? IDENTITY);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [guides, setGuides] = useState<{ vertical: number[]; horizontal: number[] }>({ vertical: [], horizontal: [] });
  // A background press is a pan *or* a deselect -- which one is only known
  // once the pointer either moves or doesn't, so `moved` decides on release.
  const [pan, setPan] = useState<{ startX: number; startY: number; origin: Viewport; moved: boolean } | null>(null);

  const nodeRects = useMemo(
    () => architecture.elements.map((element, index) => {
      const position = positions.get(element.id) ?? defaultPosition(index, architecture.elements.length);
      return { id: element.id, x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT };
    }),
    [architecture.elements, positions],
  );

  // Flows are routed around the nodes they would otherwise cross, once, here.
  // The drawn path and the label anchor both read from this map, so a bowed
  // flow keeps its label on the line it actually takes.
  const flowCurves = useMemo(() => {
    const map = new Map<string, FlowCurve>();
    for (const flow of architecture.flows) {
      const source = positions.get(flow.sourceId);
      const target = positions.get(flow.targetId);
      if (!source || !target) continue;
      const obstacles = obstaclesForFlow(nodeRects, flow.sourceId, flow.targetId);
      map.set(flow.id, routeAround(flowCurve(source, target), obstacles).curve);
    }
    return map;
  }, [architecture.flows, positions, nodeRects]);

  // Label anchors come off the same curve the flow draws, then move only far
  // enough to clear a node or another label. Flows are fed in their stable
  // array order so placement never reshuffles when a node moves.
  const labelPlacements = useMemo(() => {
    const anchors = architecture.flows.flatMap((flow) => {
      const curve = flowCurves.get(flow.id);
      return curve ? [{ id: flow.id, point: curveMidpoint(curve) }] : [];
    });
    // A zone's own name chip is an obstacle too. Without it, a flow label
    // routed clear of every node still lands on "VEHICLE PERIMETER" -- which
    // reads worse than covering a node, since a half-hidden zone name is easy
    // to misread as a different zone.
    const zoneLabels = boundaries.map((region) => ({
      x: region.x + 4, y: region.y + 2, width: 150, height: 24,
    }));
    return new Map(placeFlowLabels(anchors, [...nodeRects, ...zoneLabels]).map((placement) => [placement.id, placement]));
  }, [architecture.flows, flowCurves, nodeRects, boundaries]);

  // The world grows to hold its content plus slack to drag into, so the
  // diagram is never boxed in by a constant.
  const world = useMemo(() => {
    const bounds = contentBounds(nodeRects);
    const right = bounds ? bounds.x + bounds.width : CANVAS_WIDTH;
    const bottom = bounds ? bounds.y + bounds.height : CANVAS_HEIGHT;
    return {
      width: Math.min(WORLD_MAX, Math.max(CANVAS_WIDTH, right + WORLD_MARGIN)),
      height: Math.min(WORLD_MAX, Math.max(CANVAS_HEIGHT, bottom + WORLD_MARGIN)),
    };
  }, [nodeRects]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setFrameSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const fitToContent = useCallback(() => {
    const bounds = contentBounds(nodeRects);
    if (!bounds || !frameSize.width) return;
    setViewport(fitViewport(bounds, frameSize.width, frameSize.height));
  }, [nodeRects, frameSize]);

  // Fit once, when the canvas first has both a measured size and something to
  // show. Deliberately not on every change: re-fitting after each edit would
  // yank the viewport out from under someone who has zoomed in to work on one
  // corner of the diagram.
  const hasFitted = useRef(suppliedInitialViewport);
  useEffect(() => {
    if (hasFitted.current || !frameSize.width || nodeRects.length === 0) return;
    hasFitted.current = true;
    fitToContent();
  }, [frameSize, nodeRects, fitToContent]);

  useEffect(() => {
    onViewportChange?.(viewport);
  }, [viewport, onViewportChange]);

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
      setViewport((current) => (event.ctrlKey || event.metaKey
        ? zoomAround(current, Math.exp(-event.deltaY * 0.0022), pivot)
        : panBy(current, -event.deltaX, -event.deltaY)));
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, []);

  const zoomByButton = (factor: number) => {
    setViewport((current) => zoomAround(current, factor, {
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
    if (!onLayout) return;
    const next = layeredLayout(
      architecture.elements.map((element) => ({ id: element.id, kind: element.kind })),
      architecture.flows,
      { nodeWidth: NODE_WIDTH, nodeHeight: NODE_HEIGHT, originX: 60, originY: 60 },
    );
    const constrained = new Map<string, CanvasPosition>();
    for (const [id, point] of next) constrained.set(id, constrain(point));
    onLayout(constrained);
  };

  const selectedRects = () => nodeRects.filter((rect) => multi.includes(rect.id));

  const applyMoves = (moves: Map<string, CanvasPosition>) => {
    if (moves.size === 0 || !onMoveMany) return;
    const constrained = new Map<string, CanvasPosition>();
    for (const [id, point] of moves) constrained.set(id, constrain(point));
    onMoveMany(constrained);
  };

  const isBackground = (target: EventTarget | null) =>
    target instanceof HTMLElement && target.dataset.canvasBg === "true";

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (marquee) {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMarquee({
        ...marquee,
        current: screenToWorld(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top }),
      });
      return;
    }
    if (boundaryDrag) {
      const dx = (event.clientX - boundaryDrag.startX) / viewport.k;
      const dy = (event.clientY - boundaryDrag.startY) / viewport.k;
      setBoundaryDraft(boundaryDrag.handle
        ? resizeRegion(boundaryDrag.origin, boundaryDrag.handle, dx, dy)
        : {
          x: Math.max(0, snapTo(boundaryDrag.origin.x + dx, GRID)),
          y: Math.max(0, snapTo(boundaryDrag.origin.y + dy, GRID)),
          width: boundaryDrag.origin.width,
          height: boundaryDrag.origin.height,
        });
      return;
    }
    if (pan) {
      const dx = event.clientX - pan.startX;
      const dy = event.clientY - pan.startY;
      if (!pan.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      if (!pan.moved) setPan({ ...pan, moved: true });
      setViewport(panBy(pan.origin, dx, dy));
      return;
    }
    if (!drag) return;
    // Screen delta -> world delta is a single divide by the scale, where the
    // old percentage mapping needed the container's measured size and got the
    // two axes independently wrong whenever it was not exactly 2:1.
    const free = constrain({
      x: drag.origin.x + (event.clientX - drag.startX) / viewport.k,
      y: drag.origin.y + (event.clientY - drag.startY) / viewport.k,
    });
    // Alt suspends snapping for the one drag that needs to sit off-grid.
    if (event.altKey) {
      setGuides({ vertical: [], horizontal: [] });
      setDraftPosition(free);
      return;
    }
    const others = nodeRects.filter((rect) => rect.id !== drag.id);
    // Tolerance is specified in screen pixels and converted, so the pull feels
    // identical at every zoom instead of growing as you zoom in.
    const aligned = alignmentGuides(
      { x: free.x, y: free.y, width: NODE_WIDTH, height: NODE_HEIGHT },
      others,
      6 / viewport.k,
    );
    setGuides({ vertical: aligned.vertical, horizontal: aligned.horizontal });
    setDraftPosition(constrain({
      // An axis with no alignment guide falls back to the 8px grid -- the same
      // step Alt+Arrow nudges by, so dragging and nudging land on one lattice.
      x: aligned.vertical.length ? aligned.position.x : snapTo(free.x, GRID),
      y: aligned.horizontal.length ? aligned.position.y : snapTo(free.y, GRID),
    }));
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (marquee) {
      const box = rectFromCorners(marquee.start, marquee.current);
      // A stray click with Shift held makes a zero-area marquee; treat it as
      // "clear the selection" rather than selecting whatever it grazed.
      onMulti?.(box.width < 4 && box.height < 4 ? [] : marqueeHits(box, nodeRects));
      setMarquee(null);
      return;
    }
    if (boundaryDrag && boundaryDraft) {
      const region = boundaries.find((entry) => entry.id === boundaryDrag.id);
      if (region) commitBoundary({ ...region, ...boundaryDraft });
      setBoundaryDrag(null);
      setBoundaryDraft(null);
      return;
    }
    if (drag && draftPosition) {
      if (groupOrigins && groupOrigins.size > 1 && onMoveMany) {
        const moves = new Map<string, CanvasPosition>();
        const dx = draftPosition.x - (groupOrigins.get(drag.id)?.x ?? draftPosition.x);
        const dy = draftPosition.y - (groupOrigins.get(drag.id)?.y ?? draftPosition.y);
        for (const [id, origin] of groupOrigins) {
          moves.set(id, id === drag.id ? draftPosition : constrain({ x: origin.x + dx, y: origin.y + dy }));
        }
        onMoveMany(moves);
      } else if (onMove) {
        onMove(drag.id, draftPosition);
      }
    }
    // A background press that never moved is a click on empty space, which
    // clears the selection. One that moved was a pan, and must not.
    if (pan && !pan.moved && isBackground(event.target)) onSelect(null);
    setDrag(null);
    setDraftPosition(null);
    setGroupOrigins(null);
    setPan(null);
    setGuides({ vertical: [], horizontal: [] });
  };

  return (
    <div
      className={`architecture-canvas${compact ? " architecture-canvas-compact" : ""}${drag ? " is-dragging" : ""}`}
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
            setMarquee({ start: point, current: point });
            return;
          }
        }
        setPan({ startX: event.clientX, startY: event.clientY, origin: viewport, moved: false });
      }}
      onPointerMove={pointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      <SelectionAnnouncer architecture={architecture} selected={selected} />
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
      {boundaries.map((boundary, index) => {
        const depth = boundaryDepth.get(boundary.id) ?? 0;
        const active = selected?.kind === "boundary" && selected.id === boundary.id;
        const orderPos = orderIndexById.get(`boundary:${boundary.id}`) ?? -1;
        const editable = interactive && Boolean(onBoundaries);
        return (
          <div
            key={boundary.id}
            className={`architecture-boundary architecture-boundary-${index % 4}${active ? " is-selected" : ""}`}
            // A nested region must paint above its parent or it is invisible
            // inside it; depth is derived from containment, so this needs no
            // maintenance when a boundary is dragged into another.
            style={{ left: boundary.x, top: boundary.y, width: boundary.width, height: boundary.height, zIndex: -2 + depth }}
          >
            <button
              type="button"
              ref={(el) => { if (orderPos >= 0) itemRefs.current[orderPos] = el; }}
              className="architecture-boundary-label"
              onClick={(event) => { event.stopPropagation(); onSelect({ kind: "boundary", id: boundary.id }); }}
              onPointerDown={(event) => {
                if (!editable) return;
                event.stopPropagation();
                event.currentTarget.setPointerCapture(event.pointerId);
                setBoundaryDrag({ id: boundary.id, handle: null, startX: event.clientX, startY: event.clientY, origin: boundary });
                setBoundaryDraft({ x: boundary.x, y: boundary.y, width: boundary.width, height: boundary.height });
              }}
              onFocus={() => setRovingKey(`boundary:${boundary.id}`)}
              onKeyDown={(event) => onCanvasKeyDown(event, orderPos, undefined, editable ? boundary : undefined)}
              tabIndex={orderPos === effectiveRovingIndex ? 0 : -1}
              aria-pressed={active}
              aria-label={`${boundary.name}, trust boundary`}
            >
              {boundary.name}
            </button>
            {editable && active
              ? RESIZE_HANDLES.map((handle) => (
                <span
                  key={handle}
                  className={`architecture-boundary-grip architecture-boundary-grip-${handle}`}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
                    setBoundaryDrag({ id: boundary.id, handle, startX: event.clientX, startY: event.clientY, origin: boundary });
                    setBoundaryDraft({ x: boundary.x, y: boundary.y, width: boundary.width, height: boundary.height });
                  }}
                  aria-hidden
                />
              ))
              : null}
          </div>
        );
      })}

      {marquee ? (() => {
        const box = rectFromCorners(marquee.start, marquee.current);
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
        {architecture.flows.map((flow) => {
          const source = positions.get(flow.sourceId);
          const target = positions.get(flow.targetId);
          if (!source || !target) return null;
          const active = selected?.kind === "flow" && selected.id === flow.id;
          const highlighted = highlightedThreat?.interaction.flowId === flow.id;
          const dimmed = Boolean(highlightedThreat && !highlighted);
          return (
            <path
              key={flow.id}
              className={`architecture-flow-path${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}${overlayClass("flow", flow.id)}${traceClass("flow", flow.id)}`}
              d={curvePath(flowCurves.get(flow.id) ?? flowCurve(source, target))}
              markerEnd="url(#tara-flow-arrow)"
            />
          );
        })}
      </svg>

      {architecture.flows.map((flow, index) => {
        const source = positions.get(flow.sourceId);
        const target = positions.get(flow.targetId);
        if (!source || !target) return null;
        const active = selected?.kind === "flow" && selected.id === flow.id;
        const highlighted = highlightedThreat?.interaction.flowId === flow.id;
        const dimmed = Boolean(highlightedThreat && !highlighted);
        const placement = labelPlacements.get(flow.id);
        if (!placement) return null;
        const orderPos = orderIndexById.get(`flow:${flow.id}`) ?? -1;
        // The endpoints, built once and used for both the `title` tooltip
        // and the accessible name below (I3, Phase 4 review) -- the same two
        // strings, not two independently-assembled copies of them.
        const sourceName = byId.get(flow.sourceId)?.name ?? "Unknown";
        const targetName = byId.get(flow.targetId)?.name ?? "Unknown";
        return (
          <button
            key={flow.id}
            ref={(el) => { if (orderPos >= 0) itemRefs.current[orderPos] = el; }}
            type="button"
            className={`architecture-flow-label${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}${traceClass("flow", flow.id)}`}
            style={{ left: placement.x, top: placement.y }}
            onClick={(event) => { event.stopPropagation(); onSelect({ kind: "flow", id: flow.id }); }}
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

      {architecture.elements.map((element, index) => {
        const position = positions.get(element.id) ?? defaultPosition(index, architecture.elements.length);
        const active = selected?.kind === "element" && selected.id === element.id;
        const highlighted = threatElementIds?.has(element.id) ?? false;
        const dimmed = Boolean(threatElementIds && !highlighted);
        const orderPos = orderIndexById.get(`element:${element.id}`) ?? -1;
        return (
          <button
            key={element.id}
            ref={(el) => { if (orderPos >= 0) itemRefs.current[orderPos] = el; }}
            type="button"
            data-testid={`architecture-node-${element.id}`}
            className={`architecture-node architecture-node-${element.kind}${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}${element.security?.outOfScope ? " is-out-of-scope" : ""}${overlayClass("element", element.id)}${traceClass("element", element.id)}${multi.includes(element.id) ? " is-multi" : ""}`}
            style={{ left: position.x, top: position.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
            onClick={(event) => {
              event.stopPropagation();
              if (event.shiftKey && onMulti) {
                onMulti(toggleSelected(multi, element.id));
                return;
              }
              // A plain click on a node outside the group replaces the group:
              // leaving a stale multi-selection lit while editing something
              // else invites moving boxes you had forgotten were selected.
              if (multi.length > 0 && !multi.includes(element.id)) onMulti?.([]);
              onSelect({ kind: "element", id: element.id });
            }}
            onPointerDown={(event) => {
              if (!interactive || !onMove) return;
              if (event.shiftKey) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ id: element.id, startX: event.clientX, startY: event.clientY, origin: position });
              setDraftPosition(position);
              // Dragging any member moves the whole group; dragging a
              // non-member is an ordinary single move.
              if (multi.includes(element.id) && multi.length > 1) {
                const origins = new Map<string, CanvasPosition>();
                for (const id of multi) {
                  const start = positions.get(id);
                  if (start) origins.set(id, start);
                }
                setGroupOrigins(origins);
              }
            }}
            onFocus={() => setRovingKey(`element:${element.id}`)}
            onKeyDown={(event) => onCanvasKeyDown(event, orderPos, { element, position })}
            tabIndex={orderPos === effectiveRovingIndex ? 0 : -1}
            aria-pressed={active}
            aria-label={`${element.name}, ${KIND_LABELS[element.kind]}`}
          >
            <span className="architecture-node-icon">{kindIcon(element.kind)}</span>
            <span className="architecture-node-copy">
              <b>{element.name}</b>
              <small>{KIND_LABELS[element.kind]}</small>
            </span>
            {element.security?.safetyCritical ? <span className="architecture-node-safety">S</span> : null}
            {traceStep.has(element.id) ? <span className="architecture-node-step" aria-hidden>{traceStep.get(element.id)}</span> : null}
          </button>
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

      {interactive && onMoveMany && multi.length >= 2 ? (
        <div className="architecture-align-bar" role="group" aria-label="Align selected elements">
          <span>{multi.length} selected</span>
          {(["left", "hcenter", "right", "top", "vmiddle", "bottom"] as const).map((mode) => (
            <button key={mode} type="button" title={ALIGN_TITLES[mode]} aria-label={ALIGN_TITLES[mode]} onClick={() => applyMoves(alignRects(selectedRects(), mode))}>
              {ALIGN_SHORT[mode]}
            </button>
          ))}
          {multi.length >= 3 ? (["horizontal", "vertical"] as const).map((axis) => (
            <button key={axis} type="button" title={`Distribute ${axis}ly`} aria-label={`Distribute ${axis}ly`} onClick={() => applyMoves(distributeRects(selectedRects(), axis))}>
              {axis === "horizontal" ? "↔" : "↕"}
            </button>
          )) : null}
        </div>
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
        <button type="button" title="Fit diagram" aria-label="Fit diagram to view" onClick={fitToContent} disabled={architecture.elements.length === 0}>
          <IconFit size={14} />
        </button>
        {interactive && onLayout ? (
          <button type="button" title="Arrange automatically" aria-label="Arrange the diagram automatically" onClick={runAutoLayout} disabled={architecture.elements.length === 0}>
            <IconLayout size={14} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
