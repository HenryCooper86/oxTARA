import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CanvasSavedView } from "../../lib/types";
import {
  CanvasSavedViewNameDialog,
  CanvasSavedViewRemoveDialog,
  CanvasSavedViewsPanel,
} from "./CanvasSavedViewsPanel";
import {
  commitSavedViewName,
  copyName,
  duplicateSavedViewName,
} from "./canvas-saved-views-panel-helpers";

const noop = () => {};

function savedView(name: string, id = name.toLocaleLowerCase().split(" ").join("-"), lens: CanvasSavedView["lens"] = "system"): CanvasSavedView {
  return {
    id,
    name,
    lens,
    viewport: { x: 20, y: 30, k: 1 },
    layers: {
      elements: true,
      flows: true,
      trustBoundaries: true,
      analystGroups: true,
      labels: true,
      warnings: true,
    },
    overlay: "none",
    overlayLens: { stride: "all", focus: "all" },
    collapsedGroupIds: [],
  };
}

function panelProps(views: CanvasSavedView[]): React.ComponentProps<typeof CanvasSavedViewsPanel> {
  return {
    views,
    availableLenses: new Set(["system"]),
    currentViewId: views[0]?.id,
    onCreate: noop,
    onApply: noop,
    onUpdate: noop,
    onRename: noop,
    onDuplicate: noop,
    onRemove: noop,
  };
}

describe("CanvasSavedViewsPanel", () => {
  it("renders a clear empty state without exposing future-lens views", () => {
    const markup = renderToStaticMarkup(
      <CanvasSavedViewsPanel {...panelProps([savedView("Threat triage", "future", "threats")])} />,
    );

    expect(markup).toContain("No saved views yet");
    expect(markup).toContain("Save the current canvas presentation");
    expect(markup).not.toContain("Threat triage");
  });

  it("shows named rows, marks the current view, and separates apply from explicit update", () => {
    const markup = renderToStaticMarkup(
      <CanvasSavedViewsPanel {...panelProps([savedView("Security review"), savedView("Safety review")])} />,
    );

    expect(markup).toContain("Security review");
    expect(markup).toContain('aria-current="true"');
    expect(markup).toContain("Current");
    expect(markup).toContain("Apply view");
    expect(markup).toContain("Update saved view");
    expect(markup).toContain("Rename saved view");
    expect(markup).toContain("Duplicate saved view");
    expect(markup).toContain("Remove saved view");
    for (const viewName of ["Security review", "Safety review"]) {
      expect(markup).toContain(`aria-label="Saved view ${viewName}"`);
      for (const action of ["Apply", "Update", "Rename", "Duplicate", "Remove"]) {
        expect(markup).toContain(`aria-label="${action} saved view ${viewName}"`);
      }
    }
  });

  it("creates collision-free copy names case-insensitively across hidden and visible views", () => {
    expect(copyName("Security review", ["Security review"]))
      .toBe("Security review copy");
    expect(copyName("Security review", ["Security review", "security REVIEW copy"]))
      .toBe("Security review copy 2");
    expect(copyName("Security review", ["Security review copy", "SECURITY REVIEW COPY 2"]))
      .toBe("Security review copy 3");

    expect(duplicateSavedViewName(
      savedView("Security review", "review"),
      [savedView("Security review", "review"), savedView("Security review copy", "future", "threats")],
    ))
      .toBe("Security review copy 2");
  });

  it("normalizes local create and rename drafts and refuses blank confirmation", () => {
    const onConfirm = vi.fn();

    expect(commitSavedViewName("   ", onConfirm)).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(commitSavedViewName("  Safety review  ", onConfirm)).toBe(true);
    expect(onConfirm).toHaveBeenCalledWith("Safety review");

    const createMarkup = renderToStaticMarkup(
      <CanvasSavedViewNameDialog mode="create" initialName="   " onClose={noop} onConfirm={noop} />,
    );
    expect(createMarkup).toContain('role="dialog"');
    expect(createMarkup).toContain("Create saved view");
    expect(createMarkup).toMatch(/<button[^>]*disabled=""[^>]*>Create saved view<\/button>/);

    const renameMarkup = renderToStaticMarkup(
      <CanvasSavedViewNameDialog mode="rename" initialName="Security review" onClose={noop} onConfirm={noop} />,
    );
    expect(renameMarkup).toContain('value="Security review"');
    expect(renameMarkup).toContain("Rename saved view");
  });

  it("presents an accessible Modal confirmation before remove", () => {
    const view = savedView("Security review", "review");
    const markup = renderToStaticMarkup(
      <CanvasSavedViewRemoveDialog view={view} onCancel={noop} onConfirm={noop} />,
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain("Remove saved view?");
    expect(markup).toContain("Security review");
    expect(markup).toContain("Remove saved view");
  });
});
