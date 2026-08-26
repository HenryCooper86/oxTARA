import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CanvasCommandBar,
  CanvasRail,
  CanvasStatusBar,
  TaraCanvasWorkspace,
} from ".";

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
        />
      )}
    />,
  );
}

describe("Analyst Command Deck components", () => {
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
    expect(markup).not.toContain('aria-label="Canvas inspector"');
    expect(markup).not.toContain("Hidden inspector");
  });
});
