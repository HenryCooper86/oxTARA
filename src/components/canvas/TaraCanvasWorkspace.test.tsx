import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CanvasCommandBar,
  CanvasRail,
  CanvasStatusBar,
  TaraCanvasWorkspace,
} from ".";
import workspaceSource from "./TaraCanvasWorkspace.tsx?raw";
import taraCanvasCss from "../../styles/tara-canvas.css?raw";

const noop = () => {};

function renderWorkspace() {
  return renderToStaticMarkup(
    <TaraCanvasWorkspace
      focusMode={false}
      inspectorOpen
      onExitFocus={noop}
      onToggleInspector={noop}
      commandBar={(
        <CanvasCommandBar
          lens="system"
          availableLenses={new Set(["system"])}
          canUndo
          canRedo={false}
          validationCount={2}
          focusMode={false}
          inspectorOpen
          onLensChange={noop}
          onUndo={noop}
          onRedo={noop}
          onSearch={noop}
          onToggleFocus={noop}
          onToggleInspector={noop}
        />
      )}
      rail={(
        <CanvasRail
          activeTab="add"
          open
          availableTabs={new Set(["add", "outline", "layers"])}
          onTabChange={noop}
          onToggle={noop}
        >
          Add panel
        </CanvasRail>
      )}
      canvas={<div>Canvas content</div>}
      inspector={<div>Inspector content</div>}
      statusBar={(
        <CanvasStatusBar
          selectedCount={1}
          zoomPercent={80}
          validationLabel="2 model messages"
          saveLabel="All changes saved"
          groupCount={2}
          lockedCount={3}
        />
      )}
    />,
  );
}

describe("Analyst Command Deck components", () => {
  it("implements a reversible in-app focus lifecycle", () => {
    expect(workspaceSource).toContain('document.documentElement.classList.toggle("tara-canvas-focus-mode", focusMode)');
    expect(workspaceSource).toContain('document.documentElement.classList.remove("tara-canvas-focus-mode")');
    expect(workspaceSource).toContain("canvasFocusKeyEffect(event.key, event.metaKey, event.ctrlKey, event.altKey)");
    expect(workspaceSource).toContain("previousFocusRef.current?.isConnected");
  });

  it("defines the complete Analyst Command Deck visual hierarchy", () => {
    for (const selector of [
      ".tara-canvas-workspace",
      ".tara-canvas-commandbar",
      ".tara-canvas-grid",
      ".tara-canvas-rail",
      ".tara-canvas-inspector",
      ".tara-canvas-statusbar",
      ".tara-canvas-focus-mode",
    ]) expect(taraCanvasCss).toContain(selector);
  });

  it("renders the canvas workspace regions and primary command semantics", () => {
    const markup = renderWorkspace();
    expect(markup).toContain('aria-label="TARA Canvas lenses"');
    expect(markup).toContain('role="tab"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('aria-label="Search or jump in TARA Canvas"');
    expect(markup).toContain('aria-label="Undo"');
    expect(markup).toContain('aria-label="Redo"');
    expect(markup).toContain('aria-label="Enter canvas focus mode"');
    expect(markup).toContain('aria-label="Hide canvas inspector"');
    expect(markup).toContain('aria-label="Canvas tools"');
    expect(markup).toContain('aria-label="TARA model canvas"');
    expect(markup).toContain('aria-label="Canvas inspector"');
    expect(markup).toContain('aria-label="Canvas status"');
    expect(markup).toContain("All changes saved");
    expect(markup).toContain("2 groups");
    expect(markup).toContain("3 positions locked");
  });

  it("keeps unavailable lenses visible with an accessible explanation", () => {
    const markup = renderWorkspace();
    expect(markup).toContain(">Assets &amp; Harm</button>");
    expect(markup).toContain(">Threats</button>");
    expect(markup).toContain('title="Available in a later canvas phase"');
    const lensesAt = markup.indexOf('aria-label="TARA Canvas lenses"');
    const lensesMarkup = markup.slice(lensesAt, markup.indexOf("</div>", lensesAt));
    expect(lensesMarkup.match(/aria-disabled="true"/g)?.length).toBe(4);
  });

  it("retains labelled rail controls while omitting a collapsed panel body", () => {
    const markup = renderToStaticMarkup(
      <CanvasRail
        activeTab="add"
        open={false}
        availableTabs={new Set(["add", "outline", "layers"])}
        onTabChange={noop}
        onToggle={noop}
      >
        Hidden panel body
      </CanvasRail>,
    );
    expect(markup).toContain('aria-label="Add objects"');
    expect(markup).toContain('aria-label="Model outline"');
    expect(markup).toContain('aria-label="Canvas layers"');
    expect(markup).not.toContain("Hidden panel body");
  });

  it("omits the inspector region when its controlled state is closed", () => {
    const markup = renderToStaticMarkup(
      <TaraCanvasWorkspace
        focusMode={false}
        inspectorOpen={false}
        onExitFocus={noop}
        onToggleInspector={noop}
        commandBar={<div>Commands</div>}
        rail={<div>Rail</div>}
        canvas={<div>Canvas</div>}
        inspector={<div>Hidden inspector</div>}
        statusBar={<div>Status</div>}
      />,
    );
    expect(markup).toContain('class="tara-canvas-grid is-inspector-closed"');
    expect(markup).not.toContain('aria-label="Canvas inspector"');
    expect(markup).not.toContain("Hidden inspector");
    expect(taraCanvasCss).toContain(".tara-canvas-grid.is-inspector-closed");
    expect(taraCanvasCss).toContain("grid-template-columns: max-content minmax(0, 1fr);");
  });
});
