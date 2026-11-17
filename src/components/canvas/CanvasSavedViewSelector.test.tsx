import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CanvasSavedView } from "../../lib/types";
import { CanvasCommandBar } from "./CanvasCommandBar";
import { CanvasSavedViewSelector } from "./CanvasSavedViewSelector";

const noop = () => {};

function savedView(id: string, name: string, lens: CanvasSavedView["lens"] = "system"): CanvasSavedView {
  return {
    id,
    name,
    lens,
    viewport: { x: 0, y: 0, k: 1 },
    layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
    overlay: "none",
    overlayLens: { stride: "all", focus: "all" },
    collapsedGroupIds: [],
  };
}

describe("CanvasSavedViewSelector", () => {
  it("uses a labeled native select and filters unavailable lenses", () => {
    const markup = renderToStaticMarkup(
      <CanvasSavedViewSelector
        views={[savedView("review", "Security review"), savedView("future", "Threat triage", "threats")]}
        availableLenses={new Set(["system"])}
        onApply={noop}
      />,
    );

    expect(markup).toContain("<select");
    expect(markup).toContain("Apply saved canvas view");
    expect(markup).toContain('<option value="" selected="">Saved views</option>');
    expect(markup).toContain('<option value="review">Security review</option>');
    expect(markup).not.toContain("Threat triage");
  });

  it("keeps its accessible label but disables the native control when no visible view can be applied", () => {
    const markup = renderToStaticMarkup(
      <CanvasSavedViewSelector
        views={[savedView("future", "Threat triage", "threats")]}
        availableLenses={new Set(["system"])}
        onApply={noop}
      />,
    );

    expect(markup).toContain("Apply saved canvas view");
    expect(markup).toMatch(/<select[^>]*disabled=""/);
    expect(markup).not.toContain("Threat triage");
  });

  it("composes the compact selector into the existing command bar hierarchy", () => {
    const markup = renderToStaticMarkup(
      <CanvasCommandBar
          panelId="test-lens-panel"
        lens="system"
        availableLenses={new Set(["system"])}
        canUndo={false}
        canRedo={false}
        validationCount={0}
        focusMode={false}
        inspectorOpen
        savedViews={[savedView("review", "Security review")]}
        onApplySavedView={noop}
        onLensChange={noop}
        onUndo={noop}
        onRedo={noop}
        onSearch={noop}
        onToggleFocus={noop}
        onToggleInspector={noop}
      />,
    );

    const searchAt = markup.indexOf('class="tara-canvas-search"');
    const selectorAt = markup.indexOf('class="tara-canvas-saved-view-selector"');
    const actionsAt = markup.indexOf('class="tara-canvas-command-actions"');
    expect(searchAt).toBeGreaterThan(-1);
    expect(selectorAt).toBeGreaterThan(searchAt);
    expect(actionsAt).toBeGreaterThan(selectorAt);
  });
});
