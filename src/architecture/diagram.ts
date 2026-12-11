/**
 * Draws one architecture diagram as a standalone, animated SVG.
 *
 * The same file serves the README, docs/architecture.md and the website, so it moves with
 * CSS inside the SVG alone: no script, no external font or image. Colours read CSS custom
 * properties (--ad-*) with oxTARA's dark theme as the fallback, so a page can restyle an
 * inline copy while GitHub shows the defaults.
 *
 * Motion is decoration. Each connection carries small packets, and a diagram with steps
 * lights them one after another. With reduced motion the packets stop and every step shows.
 */

/** Diagram tones. accent, info, ok and warn are the validated flow palette (dark surface). */
export type Tone = "accent" | "info" | "ok" | "warn" | "plain" | "muted";

export type DiagramNode = {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  lines?: readonly string[];
  tone?: Tone;
  /** A record reference drawn as a chip at the top right, such as AS-001. */
  reference?: string;
  /** Lit during this step of the diagram's cycle (0-based), dimmed the rest of the time. */
  step?: number;
  /** A small cell: its title in the size of the lines. */
  small?: boolean;
};

export type DiagramGroup = { x: number; y: number; w: number; h: number; title: string; tone?: Tone };

export type DiagramFlow = {
  /** An SVG path, drawn in the direction the packets travel. */
  d: string;
  tone: Tone;
  step?: number;
  /** Seconds for one packet spacing to pass; smaller is faster. */
  speed?: number;
  /** A connection that exists but carries nothing in this picture. */
  quiet?: boolean;
  dashed?: boolean;
  arrow?: boolean;
};

export type DiagramNote = {
  x: number;
  y: number;
  text: string;
  tone?: Tone;
  anchor?: "start" | "middle" | "end";
  step?: number;
  mono?: boolean;
};

/** A filled cell, such as one cell of the risk matrix: risk 1 to 5 picks the risk colour. */
export type DiagramCell = {
  x: number;
  y: number;
  w: number;
  h: number;
  risk: 1 | 2 | 3 | 4 | 5;
  label?: string;
  /** Ringed and fully opaque during this step. */
  step?: number;
};

export type Diagram = {
  id: string;
  width: number;
  height: number;
  title: string;
  summary: string;
  groups?: readonly DiagramGroup[];
  nodes: readonly DiagramNode[];
  flows?: readonly DiagramFlow[];
  notes?: readonly DiagramNote[];
  cells?: readonly DiagramCell[];
  legend?: readonly { tone: Tone; text: string }[];
  /** How many steps light in turn, and how long each stays lit. */
  steps?: { count: number; seconds: number };
};

export const NODE_PADDING = 14;
export const TITLE_SIZE = 14;
export const LINE_SIZE = 12;
export const REFERENCE_SIZE = 10.5;
const LINE_GAP = 16;
/** Room above the drawing for the title and summary. */
export const FRAME_HEADER = 76;
/** Room below the drawing for the legend. */
export const LEGEND_ROW = 34;
export const LEGEND_SPACING = 228;

const TONES: Record<Tone, string> = {
  accent: "var(--ad-accent, #a8943f)",
  info: "var(--ad-info, #4f8fd6)",
  ok: "var(--ad-ok, #2fa872)",
  warn: "var(--ad-warn, #e0702c)",
  plain: "var(--ad-text-2, #aaa59e)",
  muted: "var(--ad-text-3, #8c8881)",
};

/** The risk ramp of the oxTARA website's calculator, which every cell also labels with its value. */
const RISK = ["#4f8a63", "#93a654", "#d6a936", "#d27a32", "#bb3a30"];

const FONT = 'var(--ad-font, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif)';
const MONO = 'var(--ad-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)';

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (value: number) => String(Math.round(value * 100) / 100);

/** The stylesheet inside one diagram, scoped by its class so several can share a page. */
function styles(diagram: Diagram): string {
  const scope = `.ad-${diagram.id}`;
  const tones = (Object.keys(TONES) as Tone[])
    .map((tone) => `${scope} .s-${tone}{stroke:${TONES[tone]}}${scope} .f-${tone}{fill:${TONES[tone]}}`)
    .join("");
  const risk = RISK.map((colour, index) => `${scope} .r${index + 1}{fill:var(--ad-risk-${index + 1}, ${colour})}`).join("");
  let stepCss = "";
  if (diagram.steps) {
    // One slot of the cycle per step: fade in, stay lit for the slot, fade out.
    const slot = 100 / diagram.steps.count;
    const fade = Math.min(slot * 0.12, 3);
    const total = diagram.steps.count * diagram.steps.seconds;
    stepCss =
      `@keyframes ad-${diagram.id}-step{0%{opacity:.24}${n(fade)}%{opacity:1}${n(slot)}%{opacity:1}${n(Math.min(slot + fade, 99.9))}%{opacity:.24}100%{opacity:.24}}` +
      `${scope} .step{opacity:.24;animation:ad-${diagram.id}-step ${n(total)}s linear infinite both}` +
      `@keyframes ad-${diagram.id}-ring{0%{opacity:0}${n(fade)}%{opacity:1}${n(slot)}%{opacity:1}${n(Math.min(slot + fade, 99.9))}%{opacity:0}100%{opacity:0}}` +
      `${scope} .ring{opacity:0;animation:ad-${diagram.id}-ring ${n(total)}s linear infinite both}`;
  }
  return (
    `${scope}{font-family:${FONT}}` +
    `${scope} .bg{fill:var(--ad-surface-1, #0f0f0f);stroke:var(--ad-line, rgba(255,255,255,.15))}` +
    `${scope} .group{fill:rgba(255,255,255,.018);stroke:var(--ad-line, rgba(255,255,255,.15));stroke-dasharray:4 5}` +
    `${scope} .gt{font-family:${MONO};font-size:10.5px;letter-spacing:.08em;fill:var(--ad-text-3, #8c8881)}` +
    `${scope} .box{fill:var(--ad-surface-2, #1c1c1c);stroke:var(--ad-line, rgba(255,255,255,.15))}` +
    `${scope} .nt{font-size:${TITLE_SIZE}px;font-weight:600;fill:var(--ad-text, #e8e6e1)}` +
    `${scope} .nt.small{font-size:${LINE_SIZE + 1}px}` +
    `${scope} .nl{font-size:${LINE_SIZE}px;fill:var(--ad-text-2, #aaa59e)}` +
    `${scope} .ref{font-family:${MONO};font-size:${REFERENCE_SIZE}px;fill:var(--ad-text-2, #aaa59e)}` +
    `${scope} .chip{fill:rgba(255,255,255,.04);stroke:var(--ad-line, rgba(255,255,255,.15))}` +
    `${scope} .mono{font-family:${MONO}}` +
    `${scope} .ht{font-size:20px;font-weight:700;fill:var(--ad-text, #e8e6e1)}` +
    `${scope} .hs{font-size:13px;fill:var(--ad-text-2, #aaa59e)}` +
    `${scope} .lt{font-size:12px;fill:var(--ad-text-2, #aaa59e)}` +
    `${scope} .cell{opacity:.5}` +
    `${scope} .cl{font-size:12px;font-weight:700;fill:#fff;text-anchor:middle}` +
    `${scope} .ring rect{fill:none;stroke:var(--ad-text, #e8e6e1);stroke-width:2.5}` +
    `${scope} .ring .fill{stroke:none;opacity:1}` +
    `${scope} .track{fill:none;stroke:var(--ad-line, rgba(255,255,255,.15));stroke-width:1.5}` +
    `${scope} .track.dashed{stroke-dasharray:5 5}` +
    `${scope} .pulse{fill:none;stroke-width:3;stroke-linecap:round;stroke-dasharray:3 22;animation:ad-move 1.6s linear infinite}` +
    `${scope} .legend-line{stroke-width:3;stroke-linecap:round}` +
    tones +
    risk +
    stepCss +
    "@keyframes ad-move{from{stroke-dashoffset:25}to{stroke-dashoffset:0}}" +
    `@media (prefers-reduced-motion: reduce){${scope} .pulse{animation:none}${scope} .step{animation:none;opacity:1}${scope} .ring{animation:none;opacity:1}}`
  );
}

function stepAttrs(step: number | undefined, diagram: Diagram, className = "step"): string {
  if (step === undefined || !diagram.steps) return "";
  return ` class="${className}" style="animation-delay:${n(step * diagram.steps.seconds)}s"`;
}

export function titleSize(node: DiagramNode): number {
  return node.small ? LINE_SIZE + 1 : TITLE_SIZE;
}

/** Where a node's text sits: a title alone is centred; a title with lines starts at the top. */
export function nodeTextLayout(node: DiagramNode): { titleY: number; lineYs: number[] } {
  const lines = node.lines ?? [];
  const size = titleSize(node);
  if (lines.length === 0) return { titleY: node.y + node.h / 2 + size * 0.35, lineYs: [] };
  const block = size + lines.length * LINE_GAP;
  const top = node.y + (node.h - block) / 2 + size * 0.85;
  return { titleY: top, lineYs: lines.map((_, index) => top + (index + 1) * LINE_GAP) };
}

/** The reference chip's box, measured in monospace characters. */
export function referenceBox(node: DiagramNode): { x: number; y: number; w: number; h: number } | null {
  if (!node.reference) return null;
  const w = node.reference.length * REFERENCE_SIZE * 0.62 + 12;
  return { x: node.x + node.w - w - 10, y: node.y + 9, w, h: 18 };
}

function renderNode(node: DiagramNode, diagram: Diagram): string {
  const layout = nodeTextLayout(node);
  const chip = referenceBox(node);
  let out = `<g${stepAttrs(node.step, diagram)}>`;
  out += `<rect class="box" x="${n(node.x)}" y="${n(node.y)}" width="${n(node.w)}" height="${n(node.h)}" rx="10"/>`;
  out += `<rect class="f-${node.tone ?? "muted"}" x="${n(node.x)}" y="${n(node.y + 10)}" width="3" height="${n(node.h - 20)}" rx="1.5"/>`;
  out += `<text class="nt${node.small ? " small" : ""}" x="${n(node.x + NODE_PADDING)}" y="${n(layout.titleY)}">${escape(node.title)}</text>`;
  (node.lines ?? []).forEach((line, index) => {
    out += `<text class="nl" x="${n(node.x + NODE_PADDING)}" y="${n(layout.lineYs[index])}">${escape(line)}</text>`;
  });
  if (chip) {
    out += `<rect class="chip" x="${n(chip.x)}" y="${n(chip.y)}" width="${n(chip.w)}" height="${chip.h}" rx="4"/>`;
    out += `<text class="ref" x="${n(chip.x + 6)}" y="${n(chip.y + 12.5)}">${escape(node.reference!)}</text>`;
  }
  return `${out}</g>`;
}

/** The whole diagram as an SVG document, its title and summary drawn in above it. */
export function renderDiagram(diagram: Diagram): string {
  const legendHeight = diagram.legend?.length ? LEGEND_ROW : 0;
  const width = diagram.width;
  const height = diagram.height + FRAME_HEADER + legendHeight;
  const id = `ad-${diagram.id}`;
  const markerTones = Array.from(new Set((diagram.flows ?? []).filter((flow) => flow.arrow !== false).map((flow) => flow.tone)));
  let out = `<svg xmlns="http://www.w3.org/2000/svg" class="${id}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="${id}-title ${id}-desc">`;
  out += `<title id="${id}-title">${escape(diagram.title)}</title><desc id="${id}-desc">${escape(diagram.summary)}</desc>`;
  out += `<style>${styles(diagram)}</style><defs>`;
  for (const tone of markerTones) {
    out += `<marker id="${id}-arrow-${tone}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="f-${tone}"/></marker>`;
  }
  out += `</defs><rect class="bg" x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="18"/>`;
  out += `<text class="ht" x="28" y="40">${escape(diagram.title)}</text><text class="hs" x="28" y="62">${escape(diagram.summary)}</text>`;
  out += `<g transform="translate(0 ${FRAME_HEADER})">`;
  for (const group of diagram.groups ?? []) {
    out += `<rect class="group" x="${n(group.x)}" y="${n(group.y)}" width="${n(group.w)}" height="${n(group.h)}" rx="14"/>`;
    out += `<text class="gt${group.tone ? ` f-${group.tone}` : ""}" x="${n(group.x + 14)}" y="${n(group.y + 20)}">${escape(group.title.toUpperCase())}</text>`;
  }
  for (const flow of diagram.flows ?? []) {
    out += `<g${stepAttrs(flow.step, diagram)}>`;
    out += `<path class="track${flow.dashed ? " dashed" : ""}" d="${flow.d}"${flow.arrow === false ? "" : ` marker-end="url(#${id}-arrow-${flow.tone})"`}/>`;
    if (!flow.quiet) {
      out += `<path class="pulse s-${flow.tone}" d="${flow.d}" pathLength="100" style="animation-duration:${n(flow.speed ?? 1.6)}s"/>`;
    }
    out += "</g>";
  }
  for (const cell of diagram.cells ?? []) {
    out += `<rect class="cell r${cell.risk}" x="${n(cell.x)}" y="${n(cell.y)}" width="${n(cell.w)}" height="${n(cell.h)}" rx="4"/>`;
    if (cell.label) out += `<text class="cl" x="${n(cell.x + cell.w / 2)}" y="${n(cell.y + cell.h / 2 + 4.2)}">${escape(cell.label)}</text>`;
    if (cell.step !== undefined) {
      out += `<g${stepAttrs(cell.step, diagram, "ring")}><rect class="fill r${cell.risk}" x="${n(cell.x)}" y="${n(cell.y)}" width="${n(cell.w)}" height="${n(cell.h)}" rx="4"/>`;
      if (cell.label) out += `<text class="cl" x="${n(cell.x + cell.w / 2)}" y="${n(cell.y + cell.h / 2 + 4.2)}">${escape(cell.label)}</text>`;
      out += `<rect x="${n(cell.x - 3)}" y="${n(cell.y - 3)}" width="${n(cell.w + 6)}" height="${n(cell.h + 6)}" rx="6"/></g>`;
    }
  }
  for (const node of diagram.nodes) out += renderNode(node, diagram);
  for (const note of diagram.notes ?? []) {
    const steps = stepAttrs(note.step, diagram);
    const cls = `lt f-${note.tone ?? "plain"}${note.mono ? " mono" : ""}`;
    out += steps
      ? `<g${steps}><text class="${cls}" x="${n(note.x)}" y="${n(note.y)}" text-anchor="${note.anchor ?? "start"}">${escape(note.text)}</text></g>`
      : `<text class="${cls}" x="${n(note.x)}" y="${n(note.y)}" text-anchor="${note.anchor ?? "start"}">${escape(note.text)}</text>`;
  }
  out += "</g>";
  if (diagram.legend?.length) {
    out += `<g transform="translate(28 ${height - 20})">`;
    diagram.legend.forEach((item, index) => {
      out += `<g transform="translate(${index * LEGEND_SPACING} 0)"><line class="legend-line s-${item.tone}" x1="0" y1="-4" x2="22" y2="-4"/><text class="lt" x="32" y="0">${escape(item.text)}</text></g>`;
    });
    out += "</g>";
  }
  return `${out}</svg>`;
}

/**
 * A conservative estimate of a label's width in pixels for the system sans-serif fonts the
 * diagrams fall back to (Helvetica, Arial, Segoe UI), used by the tests to keep every label
 * inside its box.
 */
export function textWidth(text: string, size: number, mono = false): number {
  if (mono) return text.length * size * 0.62;
  let units = 0;
  for (const ch of text) {
    if (" .,:;'!|il".includes(ch)) units += 0.29;
    else if ("()[]-/fjrtI".includes(ch)) units += 0.36;
    else if ("mwMW@".includes(ch)) units += 0.88;
    else if (/[A-Z]/.test(ch)) units += 0.68;
    else if (/[0-9]/.test(ch)) units += 0.56;
    else if ("…→·×+=<>".includes(ch)) units += 0.6;
    else units += 0.56;
  }
  return units * size;
}
