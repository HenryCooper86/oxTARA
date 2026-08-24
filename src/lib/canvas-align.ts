// oxTARA — aligning and distributing a multi-selection.
//
// Hand-placing forty ECUs on a grid by dragging is the kind of work a diagram
// tool is supposed to do for you. Auto-layout arranges the whole diagram;
// these operate on a chosen few, which is what you want once the overall shape
// is right and three boxes are a few pixels out.
//
// Pure, so the arithmetic is checked here rather than by dragging boxes and
// squinting.
import type { Point, Rect } from "./canvas-viewport";

export interface IdRect extends Rect {
  id: string;
}

export type AlignMode = "left" | "hcenter" | "right" | "top" | "vmiddle" | "bottom";
export type DistributeAxis = "horizontal" | "vertical";

/**
 * Align every rect to the selection's own bounding box.
 *
 * The bounding box, not the first or last selected rect: selection order is
 * invisible on a canvas, so aligning to "the first one you clicked" produces a
 * result the user cannot predict from what they can see. The extreme edge is
 * visible in the diagram itself.
 *
 * Returns only the rects that actually move, so a caller writing to a model
 * records nothing for an already-aligned selection -- an undo entry that
 * changes nothing is worse than no entry.
 */
export function alignRects(rects: IdRect[], mode: AlignMode): Map<string, Point> {
  const moves = new Map<string, Point>();
  if (rects.length < 2) return moves;

  const left = Math.min(...rects.map((rect) => rect.x));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const top = Math.min(...rects.map((rect) => rect.y));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;

  for (const rect of rects) {
    let { x, y } = rect;
    if (mode === "left") x = left;
    if (mode === "right") x = right - rect.width;
    if (mode === "hcenter") x = centerX - rect.width / 2;
    if (mode === "top") y = top;
    if (mode === "bottom") y = bottom - rect.height;
    if (mode === "vmiddle") y = centerY - rect.height / 2;
    const next = { x: Math.round(x), y: Math.round(y) };
    if (next.x !== rect.x || next.y !== rect.y) moves.set(rect.id, next);
  }
  return moves;
}

/**
 * Space rects evenly along an axis, leaving the two extremes where they are.
 *
 * Equal *gaps* rather than equal centre spacing, so a row of differently-sized
 * boxes looks evenly spaced instead of merely being evenly numbered -- with
 * mixed widths, equal centre spacing leaves visibly uneven whitespace, which
 * is the thing the eye actually reads.
 *
 * Needs three rects to mean anything: with two there is nothing between the
 * ends to distribute, and with fewer there is nothing at all.
 */
export function distributeRects(rects: IdRect[], axis: DistributeAxis): Map<string, Point> {
  const moves = new Map<string, Point>();
  if (rects.length < 3) return moves;

  const horizontal = axis === "horizontal";
  const sorted = [...rects].sort((a, b) => (horizontal ? a.x - b.x || a.id.localeCompare(b.id) : a.y - b.y || a.id.localeCompare(b.id)));

  const start = horizontal ? sorted[0].x : sorted[0].y;
  const last = sorted[sorted.length - 1];
  const end = horizontal ? last.x + last.width : last.y + last.height;
  const span = end - start;
  const occupied = sorted.reduce((total, rect) => total + (horizontal ? rect.width : rect.height), 0);
  // Negative when the selection overlaps more than it spans; clamped so the
  // result stacks rather than running the rects backwards past each other.
  const gap = Math.max(0, (span - occupied) / (sorted.length - 1));

  let cursor = start;
  for (const rect of sorted) {
    const next = horizontal
      ? { x: Math.round(cursor), y: rect.y }
      : { x: rect.x, y: Math.round(cursor) };
    if (next.x !== rect.x || next.y !== rect.y) moves.set(rect.id, next);
    cursor += (horizontal ? rect.width : rect.height) + gap;
  }
  return moves;
}

/** Ids of rects the marquee touches, in the order they were given. */
export function marqueeHits(marquee: Rect, rects: IdRect[]): string[] {
  return rects
    .filter((rect) =>
      rect.x < marquee.x + marquee.width &&
      rect.x + rect.width > marquee.x &&
      rect.y < marquee.y + marquee.height &&
      rect.y + rect.height > marquee.y)
    .map((rect) => rect.id);
}

/**
 * Toggle one id in a selection, for shift-clicking.
 *
 * Returns a new array rather than mutating: the selection is React state, and
 * a mutated array would not re-render the nodes whose highlight just changed.
 */
export function toggleSelected(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((entry) => entry !== id) : [...selected, id];
}
