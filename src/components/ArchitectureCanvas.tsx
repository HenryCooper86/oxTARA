import React, { useMemo, useState } from "react";
import type { Architecture, ArchElement, CanvasPosition, ElementKind } from "../lib/types";
import type { GeneratedThreat } from "../lib/dfd";
import { IconCar, IconFile, IconFlow, IconShield } from "./icons";

export type ArchitectureSelection = { kind: "element" | "flow"; id: string } | null;

interface ArchitectureCanvasProps {
  architecture: Architecture;
  selected: ArchitectureSelection;
  highlightedThreat?: GeneratedThreat | null;
  interactive?: boolean;
  compact?: boolean;
  onSelect: (selection: ArchitectureSelection) => void;
  onMove?: (elementId: string, position: CanvasPosition) => void;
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

export function ArchitectureCanvas({
  architecture,
  selected,
  highlightedThreat,
  interactive = false,
  compact = false,
  onSelect,
  onMove,
}: ArchitectureCanvasProps) {
  const [drag, setDrag] = useState<{ id: string; startX: number; startY: number; origin: CanvasPosition } | null>(null);
  const [draftPosition, setDraftPosition] = useState<CanvasPosition | null>(null);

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

  const moveSelected = (event: React.KeyboardEvent<HTMLButtonElement>, element: ArchElement, position: CanvasPosition) => {
    if (!interactive || !onMove || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 20 : 8;
    const delta = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    }[event.key] ?? { x: 0, y: 0 };
    onMove(element.id, constrain({ x: position.x + delta.x, y: position.y + delta.y }));
  };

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
      onPointerMove={pointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={(event) => { if (event.target === event.currentTarget) onSelect(null); }}
    >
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
        return (
          <button
            key={flow.id}
            type="button"
            className={`architecture-flow-label${active ? " is-selected" : ""}${highlighted ? " is-highlighted" : ""}${dimmed ? " is-dimmed" : ""}`}
            style={{ left: `${midpoint.x / 10}%`, top: `${midpoint.y / 5}%` }}
            onClick={(event) => { event.stopPropagation(); onSelect({ kind: "flow", id: flow.id }); }}
            aria-pressed={active}
            title={`${byId.get(flow.sourceId)?.name ?? "Unknown"} to ${byId.get(flow.targetId)?.name ?? "Unknown"}`}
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
        return (
          <button
            key={element.id}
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
            onKeyDown={(event) => moveSelected(event, element, position)}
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
