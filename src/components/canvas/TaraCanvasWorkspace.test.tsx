import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CanvasLayerControls,
  CanvasCommandBar,
  CanvasRail,
  CanvasStatusBar,
  TaraCanvasWorkspace,
} from ".";
import workspaceSource from "./TaraCanvasWorkspace.tsx?raw";
import taraCanvasCss from "../../styles/tara-canvas.css?raw";
import primitivesCss from "../../styles/primitives.css?raw";
import overlayCss from "../../styles/overlay.css?raw";

/** The z-index declared in the rule whose selector list is exactly `selector`. */
function zIndexOf(css: string, selector: string): number {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css);
  const value = rule ? /z-index:\s*(-?\d+)/.exec(rule[1]) : null;
  if (!value) throw new Error(`No z-index for ${selector}`);
  return Number(value[1]);
}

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
          panelId="test-lens-panel"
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

  it("keeps dialogs, overlays and toasts above the focus-mode canvas", () => {
    const canvas = zIndexOf(taraCanvasCss, ".tara-canvas-workspace.is-focus-mode");
    expect(canvas).toBeLessThan(zIndexOf(primitivesCss, ".modal-backdrop"));
    expect(canvas).toBeLessThan(zIndexOf(overlayCss, ".overlay-backdrop"));
    expect(canvas).toBeLessThan(zIndexOf(primitivesCss, ".toast-host"));
  });

  it("leaves focus mode on when an open dialog takes the Escape key", () => {
    const handler = workspaceSource.slice(workspaceSource.indexOf("const handleKeyDown"));
    expect(handler.indexOf("if (event.defaultPrevented) return;")).toBeGreaterThan(-1);
    expect(handler.indexOf("if (event.defaultPrevented) return;")).toBeLessThan(handler.indexOf("canvasFocusKeyEffect("));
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
    expect(markup).toContain('title="Search or jump in TARA Canvas"');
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

  it("keeps lens navigation and canvas controls in separate ordered command rows", () => {
    const markup = renderWorkspace();
    const lensRowAt = markup.indexOf('class="tara-canvas-commandbar-lens-row"');
    const controlRowAt = markup.indexOf('class="tara-canvas-commandbar-control-row"');
    const searchAt = markup.indexOf('class="tara-canvas-search"');
    const actionsAt = markup.indexOf('class="tara-canvas-command-actions"');

    expect(lensRowAt).toBeGreaterThan(-1);
    expect(controlRowAt).toBeGreaterThan(lensRowAt);
    expect(searchAt).toBeGreaterThan(controlRowAt);
    expect(actionsAt).toBeGreaterThan(searchAt);
  });

  it("renders separate canvas navigation controls and an active saved-view status", () => {
    const markup = renderToStaticMarkup(
      <>
        <CanvasCommandBar
          panelId="test-lens-panel"
          lens="system"
          availableLenses={new Set(["system"])}
          canUndo={false}
          canRedo={false}
          canNavigateBack
          canNavigateForward={false}
          validationCount={0}
          focusMode={false}
          inspectorOpen
          onLensChange={noop}
          onUndo={noop}
          onRedo={noop}
          onNavigateBack={noop}
          onNavigateForward={noop}
          onSearch={noop}
          onToggleFocus={noop}
          onToggleInspector={noop}
        />
        <CanvasStatusBar selectedCount={0} zoomPercent={125} validationLabel="Model valid" saveLabel="Ready" activeSavedViewName="Review" />
      </>,
    );
    expect(markup).toContain('aria-label="Back in canvas navigation"');
    expect(markup).toContain('aria-label="Forward in canvas navigation"');
    expect(markup).toContain("Saved view: Review");
    for (const statusClass of [
      "tara-canvas-status-selection",
      "tara-canvas-status-zoom",
      "tara-canvas-status-validation",
      "tara-canvas-status-groups",
      "tara-canvas-status-locks",
      "tara-canvas-status-saved-view",
      "tara-canvas-status-locality",
      "tara-canvas-status-save",
    ]) expect(markup).toContain(`class="${statusClass}"`);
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

  it("shows Saved views as an available Phase 2B rail tab", () => {
    const markup = renderToStaticMarkup(
      <CanvasRail
        activeTab="savedViews"
        open
        availableTabs={new Set(["add", "outline", "layers", "savedViews"])}
        onTabChange={noop}
        onToggle={noop}
      >
        Saved view panel
      </CanvasRail>,
    );
    const controlAt = markup.indexOf('aria-label="Saved views in canvas"');
    const control = markup.slice(controlAt, markup.indexOf("</button>", controlAt));
    expect(controlAt).toBeGreaterThan(-1);
    expect(control).not.toContain('aria-disabled="true"');
    expect(control).not.toContain(' disabled=""');
  });

  it("renders six labeled local layer toggles and emits one cloned transient layer state", () => {
    const layers = {
      elements: true,
      flows: true,
      trustBoundaries: true,
      analystGroups: true,
      labels: true,
      warnings: true,
    };
    const onLayers: Array<typeof layers> = [];
    const markup = renderToStaticMarkup(
      <CanvasRail
        activeTab="layers"
        open
        availableTabs={new Set(["add", "outline", "layers", "savedViews"])}
        onTabChange={noop}
        onToggle={noop}
        layers={layers}
        onLayers={(next) => onLayers.push(next)}
      >
        Diagram overlays
      </CanvasRail>,
    );

    const panelLabel = markup.match(/role="tabpanel" aria-labelledby="([^"]+)"/)?.[1];
    expect(panelLabel).toMatch(/-tab-layers$/);
    expect(markup).toContain(`id="${panelLabel}"`);
    expect(markup).toContain('role="group" aria-label="Canvas layer visibility"');
    expect(markup).toContain("Diagram overlays");
    expect(markup.match(/role="switch"/g)).toHaveLength(6);
    for (const label of ["Elements", "Data flows", "Trust boundaries", "Analyst groups", "Labels", "Warnings"]) {
      expect(markup).toContain(label);
    }

    const tree = CanvasLayerControls({ layers, onLayers: (next) => onLayers.push(next) });
    const toggles = tree.props.children as React.ReactElement<{
      label: string;
      onChange: (checked: boolean) => void;
    }>[];
    const flows = toggles.find((toggle) => toggle.props.label === "Data flows");
    expect(flows).toBeDefined();
    flows?.props.onChange(false);
    expect(onLayers).toEqual([{ ...layers, flows: false }]);
    expect(layers.flows).toBe(true);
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
