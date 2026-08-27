import type { ReactElement, ReactNode } from "react";
import { Children, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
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

function findElement(node: ReactNode, predicate: (element: ReactElement) => boolean): ReactElement {
  if (isValidElement(node)) {
    if (predicate(node)) return node;
    for (const child of Children.toArray((node.props as { children?: ReactNode }).children)) {
      try {
        return findElement(child, predicate);
      } catch {
        // Continue through siblings.
      }
    }
  }
  throw new Error("requested saved-view selector control was not rendered");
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

  it("resets to its placeholder so the same saved view can be applied repeatedly", () => {
    const onApply = vi.fn();
    const tree = CanvasSavedViewSelector({
      views: [savedView("review", "Security review")],
      availableLenses: new Set(["system"]),
      onApply,
    });
    const select = findElement(tree, (element) => element.type === "select");
    const apply = (select.props as {
      onChange: (event: { currentTarget: { value: string } }) => void;
    }).onChange;
    const control = { value: "review" };

    apply({ currentTarget: control });
    expect(control.value).toBe("");
    control.value = "review";
    apply({ currentTarget: control });

    expect(onApply).toHaveBeenCalledTimes(2);
    expect(onApply).toHaveBeenNthCalledWith(1, "review");
    expect(onApply).toHaveBeenNthCalledWith(2, "review");
  });

  it("composes the compact selector into the existing command bar hierarchy", () => {
    const markup = renderToStaticMarkup(
      <CanvasCommandBar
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
