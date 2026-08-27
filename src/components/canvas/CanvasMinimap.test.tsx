import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CanvasMinimap } from "./CanvasMinimap";

const input = {
  world: { width: 1000, height: 500 },
  frame: { width: 400, height: 240 },
  viewport: { x: -80, y: -40, k: 1 },
  nodes: [{ key: "gateway", rect: { x: 100, y: 50, width: 200, height: 100 } }],
  lines: [{ key: "telemetry", source: { x: 200, y: 100 }, target: { x: 700, y: 300 } }],
  regions: [{ key: "vehicle", rect: { x: 20, y: 20, width: 760, height: 380 } }],
};

describe("CanvasMinimap", () => {
  it("renders one focusable named group with instructions and a current viewport status", () => {
    const markup = renderToStaticMarkup(
      <CanvasMinimap input={input} onNavigate={() => {}} onFit={() => {}} />,
    );

    expect(markup.match(/role="group"/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="Canvas minimap"');
    expect(markup).toContain("Use arrow keys to pan the canvas. Press Home to fit the model.");
    expect(markup).toContain("Current viewport:");
    expect(markup).toContain('tabindex="0"');
  });

  it("uses simplified data geometry without reproducing canvas controls or hidden records", () => {
    const markup = renderToStaticMarkup(
      <CanvasMinimap
        input={{ ...input, nodes: [], lines: [], regions: [] }}
        onNavigate={() => {}}
        onFit={() => {}}
      />,
    );

    expect(markup).not.toContain("architecture-node");
    expect(markup).not.toContain("architecture-flow-label");
    expect(markup).not.toContain("tara-canvas-minimap-node");
    expect(markup).not.toContain("<button");
  });
});
