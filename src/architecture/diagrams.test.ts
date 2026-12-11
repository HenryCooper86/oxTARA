import { describe, expect, it } from "vitest";
import {
  FRAME_HEADER,
  LEGEND_SPACING,
  LINE_SIZE,
  NODE_PADDING,
  REFERENCE_SIZE,
  nodeTextLayout,
  referenceBox,
  renderDiagram,
  textWidth,
  titleSize,
} from "./diagram.ts";
import { DIAGRAMS } from "./diagrams.ts";
import { architectureFile } from "./file.ts";

const FILES = import.meta.glob("../../docs/architecture/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("architecture diagrams", () => {
  it("have unique ids, and a file for each and no other", () => {
    expect(new Set(DIAGRAMS.map((d) => d.id)).size).toBe(DIAGRAMS.length);
    expect(Object.keys(FILES).sort()).toEqual(DIAGRAMS.map((d) => `../../docs/architecture/${d.id}.svg`).sort());
  });

  for (const diagram of DIAGRAMS) {
    describe(diagram.id, () => {
      it("keeps every box, group and cell inside the drawing", () => {
        for (const box of [...diagram.nodes, ...(diagram.groups ?? []), ...(diagram.cells ?? [])]) {
          expect(box.x, `${diagram.id}: ${JSON.stringify(box)}`).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.w, `${diagram.id}: right edge`).toBeLessThanOrEqual(diagram.width);
          expect(box.y + box.h, `${diagram.id}: bottom edge`).toBeLessThanOrEqual(diagram.height);
        }
      });

      it("fits every label inside its box", () => {
        for (const node of diagram.nodes) {
          const chip = referenceBox(node);
          const room = (chip ? chip.x - 8 : node.x + node.w - NODE_PADDING) - (node.x + NODE_PADDING);
          expect(textWidth(node.title, titleSize(node)), `${diagram.id}: "${node.title}"`).toBeLessThanOrEqual(room);
          for (const line of node.lines ?? []) {
            expect(textWidth(line, LINE_SIZE), `${diagram.id}: "${line}"`).toBeLessThanOrEqual(node.w - 2 * NODE_PADDING);
          }
          const layout = nodeTextLayout(node);
          const last = layout.lineYs.length ? layout.lineYs[layout.lineYs.length - 1] : layout.titleY;
          expect(last + 4, `${diagram.id}: text of "${node.title}" runs off the bottom`).toBeLessThanOrEqual(node.y + node.h);
          if (chip) {
            expect(textWidth(node.reference!, REFERENCE_SIZE, true)).toBeLessThanOrEqual(chip.w - 10);
            expect(layout.titleY - titleSize(node), `${diagram.id}: "${node.title}" sits under its reference`).toBeGreaterThanOrEqual(node.y);
          }
        }
      });

      it("keeps the title, summary, notes and legend inside the frame", () => {
        expect(textWidth(diagram.title, 20)).toBeLessThanOrEqual(diagram.width - 56);
        expect(textWidth(diagram.summary, 13), diagram.summary).toBeLessThanOrEqual(diagram.width - 56);
        for (const note of diagram.notes ?? []) {
          const width = textWidth(note.text, 12, note.mono);
          const left = note.anchor === "middle" ? note.x - width / 2 : note.anchor === "end" ? note.x - width : note.x;
          expect(left, note.text).toBeGreaterThanOrEqual(8);
          expect(left + width, note.text).toBeLessThanOrEqual(diagram.width - 8);
        }
        (diagram.legend ?? []).forEach((item) => {
          expect(textWidth(item.text, 12), item.text).toBeLessThanOrEqual(LEGEND_SPACING - 44);
        });
        expect(28 + (diagram.legend?.length ?? 0) * LEGEND_SPACING).toBeLessThanOrEqual(diagram.width + 28);
      });

      it("gives every step something to light", () => {
        if (!diagram.steps) return;
        const used = new Set([...diagram.nodes, ...(diagram.flows ?? []), ...(diagram.notes ?? []), ...(diagram.cells ?? [])].map((part) => part.step));
        for (let step = 0; step < diagram.steps.count; step++) expect(used.has(step), `${diagram.id}: step ${step}`).toBe(true);
      });

      it("renders a titled, self-contained SVG", () => {
        const svg = renderDiagram(diagram);
        expect(svg).toContain(`<title id="ad-${diagram.id}-title">`);
        expect(svg).toContain("prefers-reduced-motion");
        expect(svg).not.toMatch(/<script|<image|@import|url\((?!#)/);
        expect(svg).toContain(`height="${diagram.height + FRAME_HEADER + (diagram.legend?.length ? 34 : 0)}"`);
      });

      it("matches the file in docs/architecture (npm run docs:architecture)", () => {
        const file = FILES[`../../docs/architecture/${diagram.id}.svg`];
        expect(file).toBe(architectureFile(diagram));
      });
    });
  }
});
