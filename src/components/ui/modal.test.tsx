// Renders the real Modal to static markup (react-dom/server, no DOM needed --
// vitest runs `environment: "node"`, see vitest.config.ts). SSR never runs
// effects, so this can't exercise the focus trap or Tab cycling themselves,
// but it does exercise every line that runs during render -- which is
// exactly where the render-phase focus capture in modal.tsx lives, and where
// an unguarded `document.activeElement` read used to throw for an open
// Modal (`document is not defined`, since there is no `document` under this
// environment). This is also the barrier this repo's other component tests
// (ErrorBoundary.test.tsx, ReportDocument.test.tsx) work around by never
// rendering an open Modal -- this file is what proves that barrier is gone.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Modal } from "./modal";

describe("Modal", () => {
  it("renders nothing while closed", () => {
    const markup = renderToStaticMarkup(
      <Modal open={false} title="Untitled" onClose={() => {}}>
        <p>body</p>
      </Modal>,
    );
    expect(markup).toBe("");
  });

  // The regression this pins: modal.tsx used to read `document.activeElement`
  // unconditionally during render (to capture what focus to restore later),
  // which crashed under SSR the moment `open` was true -- no test in this
  // repo could render a tree containing an open Modal at all.
  it("renders while open without needing a DOM", () => {
    expect(() =>
      renderToStaticMarkup(
        <Modal open title="Untitled" onClose={() => {}}>
          <p>body</p>
        </Modal>,
      ),
    ).not.toThrow();
  });

  it("renders the title and children", () => {
    const markup = renderToStaticMarkup(
      <Modal open title="Edit provider" onClose={() => {}}>
        <p>Provider details go here</p>
      </Modal>,
    );
    expect(markup).toContain("Edit provider");
    expect(markup).toContain("Provider details go here");
  });

  it("renders the footer only when one is passed", () => {
    const withFooter = renderToStaticMarkup(
      <Modal open title="t" onClose={() => {}} footer={<button type="button">Save</button>}>
        <p>body</p>
      </Modal>,
    );
    expect(withFooter).toContain("Save");

    const withoutFooter = renderToStaticMarkup(
      <Modal open title="t" onClose={() => {}}>
        <p>body</p>
      </Modal>,
    );
    expect(withoutFooter).not.toContain("modal-foot");
  });

  // The surface the focus trap falls back to when nothing inside is
  // focusable (see useFocusTrap in modal.tsx) must itself be programmatically
  // focusable -- tabIndex={-1} is what makes that possible.
  it("makes the modal surface programmatically focusable", () => {
    const markup = renderToStaticMarkup(
      <Modal open title="t" onClose={() => {}}>
        <p>body</p>
      </Modal>,
    );
    expect(markup).toContain('tabindex="-1"');
  });
});
