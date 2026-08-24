import React, { useMemo, useRef, useState } from "react";
import type { Architecture, ArchElement, CanvasPosition, ElementKind } from "../lib/types";
import type { GeneratedThreat } from "../lib/dfd";
import { IconCar, IconFile, IconFlow, IconShield } from "./icons";

export type ArchitectureSelection = { kind: "element" | "flow"; id: string } | null;

// One entry in the canvas's documented keyboard order (Spec §4.5).
export interface FocusableRef {
  kind: "element" | "flow";
  id: string;
}

// The stable identity key a `FocusableRef` (or an `ArchitectureSelection`,
// which shares its exact `{kind, id}` shape) is addressed by across a
// re-render. `resolveRovingIndex` and the roving-tabindex state below both
// key off this same string so a re-sort of `focusOrder`'s output can move an
// item's numeric position without ever invalidating the key that still
// names it.
function focusKey(ref: { kind: "element" | "flow"; id: string }): string {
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
  /** Id of an element elsewhere in the page describing the canvas's keyboard
   *  path (Task 9 review, C2) -- wired onto the root as `aria-describedby`
   *  when given. Optional and omitted by the read-only Analyze-mode canvas
   *  (Architecture.tsx), which has no Alt+Arrow nudge to describe. */
  describedById?: string;
}

const CANVAS_WIDTH = 1000;
const CANVAS_HEIGHT = 500;
const NODE_WIDTH = 172;
const NODE_HEIGHT = 76;

const KIND_LABELS: Record<ElementKind, string> = {
  process: "Process / ECU",
  dataStore: "Data store",
  externalInteractor: "External interactor",
  trustBoundary: "Trust boundary",
};

function defaultPosition(index: number, total: number): CanvasPosition {
  const columns = Math.min(Math.max(total, 1), 5);
  const column = index % columns;
  const row = Math.floor(index / columns);
  const horizontalSpace = columns === 1 ? 0 : 760 / (columns - 1);
  return {
    x: Math.round(columns === 1 ? 414 : 34 + column * horizontalSpace),
    y: Math.round(total <= 5 ? 205 : 105 + row * 190),
  };
}

function constrain(position: CanvasPosition): CanvasPosition {
  return {
    x: Math.max(18, Math.min(CANVAS_WIDTH - NODE_WIDTH - 18, Math.round(position.x))),
    y: Math.max(48, Math.min(CANVAS_HEIGHT - NODE_HEIGHT - 22, Math.round(position.y))),
  };
}

function kindIcon(kind: ElementKind) {
  if (kind === "dataStore") return <IconFile size={17} />;
  if (kind === "externalInteractor") return <IconFlow size={17} />;
  if (kind === "trustBoundary") return <IconShield size={17} />;
  return <IconCar size={17} />;
}

function flowPath(source: CanvasPosition, target: CanvasPosition): string {
  const startX = source.x + NODE_WIDTH;
  const startY = source.y + NODE_HEIGHT / 2;
  const endX = target.x;
  const endY = target.y + NODE_HEIGHT / 2;
  const distance = endX - startX;
  if (distance >= 40) {
    const bend = Math.max(48, distance * 0.42);
    return `M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`;
  }
  const startCenterX = source.x + NODE_WIDTH / 2;
  const endCenterX = target.x + NODE_WIDTH / 2;
  const offset = Math.max(88, Math.abs(startCenterX - endCenterX) * 0.3);
  return `M ${startCenterX} ${source.y + NODE_HEIGHT} C ${startCenterX} ${source.y + NODE_HEIGHT + offset}, ${endCenterX} ${target.y - offset}, ${endCenterX} ${target.y}`;
}

function boundaryRegions(elements: ArchElement[], positions: Map<string, CanvasPosition>) {
  const groups = new Map<string, CanvasPosition[]>();
  for (const element of elements) {
    if (element.kind === "trustBoundary") continue;
    const position = positions.get(element.id);
    if (!position) continue;
    for (const boundary of element.boundaries ?? []) {
      const current = groups.get(boundary) ?? [];
      current.push(position);
      groups.set(boundary, current);
    }
  }
  return [...groups.entries()].map(([name, members], index) => {
    const left = Math.max(8, Math.min(...members.map((position) => position.x)) - 24);
    const top = Math.max(30, Math.min(...members.map((position) => position.y)) - 38);
    const right = Math.min(CANVAS_WIDTH - 8, Math.max(...members.map((position) => position.x + NODE_WIDTH)) + 24);
    const bottom = Math.min(CANVAS_HEIGHT - 8, Math.max(...members.map((position) => position.y + NODE_HEIGHT)) + 28);
    return { name, index, left, top, width: right - left, height: bottom - top };
  });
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
  return [...orderedElements, ...flowRefs];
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
  describedById,
}: ArchitectureCanvasProps) {
  const [drag, setDrag] = useState<{ id: string; startX: number; startY: number; origin: CanvasPosition } | null>(null);
  const [draftPosition, setDraftPosition] = useState<CanvasPosition | null>(null);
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
  const onCanvasKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    orderPos: number,
    nudgeTarget?: { element: ArchElement; position: CanvasPosition },
  ) => {
    if (orderPos < 0) return;
    const canMove = Boolean(nudgeTarget && interactive && onMove);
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
    if (drag && draftPosition) next.set(drag.id, draftPosition);
    return next;
  }, [architecture.elements, drag, draftPosition]);

  const byId = useMemo(() => new Map(architecture.elements.map((element) => [element.id, element])), [architecture.elements]);
  const boundaries = useMemo(() => boundaryRegions(architecture.elements, positions), [architecture.elements, positions]);
  const threatElementIds = highlightedThreat
    ? new Set([highlightedThreat.interaction.sourceId, highlightedThreat.interaction.targetId].filter((value): value is string => Boolean(value)))
    : null;

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    setDraftPosition(constrain({
      x: drag.origin.x + (event.clientX - drag.startX) * (CANVAS_WIDTH / bounds.width),
      y: drag.origin.y + (event.clientY - drag.startY) * (CANVAS_HEIGHT / bounds.height),
    }));
  };

  const finishDrag = () => {
    if (drag && draftPosition && onMove) onMove(drag.id, draftPosition);
    setDrag(null);
    setDraftPosition(null);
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
      onPointerMove={pointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={(event) => { if (event.target === event.currentTarget) onSelect(null); }}
    >
      <SelectionAnnouncer architecture={architecture} selected={selected} />
      <span className="sr-only" aria-live="polite" aria-atomic="true">{nudgeText}</span>
      <div className="architecture-canvas-grid" aria-hidden />

      {boundaries.map((boundary) => (
        <div
          key={boundary.name}
          className={`architecture-boundary architecture-boundary-${boundary.index % 4}`}
          style={{ left: `${boundary.left / 10}%`, top: `${boundary.top / 5}%`, width: `${boundary.width / 10}%`, height: `${boundary.height / 5}%` }}
          aria-hidden
        >
          <span>{boundary.name}</span>
        </div>
      ))}

      <svg className="architecture-flow-layer" viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`} preserveAspectRatio="none" aria-hidden>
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
              className={`architecture-flow-path${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}`}
              d={flowPath(source, target)}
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
        const midpoint = {
          x: (source.x + target.x + NODE_WIDTH) / 2,
          y: (source.y + target.y + NODE_HEIGHT) / 2 + ((index % 3) - 1) * 18,
        };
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
            className={`architecture-flow-label${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}`}
            style={{ left: `${midpoint.x / 10}%`, top: `${midpoint.y / 5}%` }}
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
            className={`architecture-node architecture-node-${element.kind}${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}${element.security?.outOfScope ? " is-out-of-scope" : ""}`}
            style={{ left: `${position.x / 10}%`, top: `${position.y / 5}%`, width: `${NODE_WIDTH / 10}%`, height: `${NODE_HEIGHT / 5}%` }}
            onClick={(event) => { event.stopPropagation(); onSelect({ kind: "element", id: element.id }); }}
            onPointerDown={(event) => {
              if (!interactive || !onMove) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ id: element.id, startX: event.clientX, startY: event.clientY, origin: position });
              setDraftPosition(position);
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
          </button>
        );
      })}

      {architecture.elements.length === 0 ? (
        <div className="architecture-canvas-empty">
          <IconFlow size={26} />
          <b>Start with an automotive stencil</b>
          <span>Add ECUs, stores and external systems, then connect their data flows.</span>
        </div>
      ) : null}
    </div>
  );
}
