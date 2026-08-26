import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CanvasPastePreview } from "./CanvasPastePreview";

describe("CanvasPastePreview", () => {
  it("explains external JSON detection without offering an import or conversion action", () => {
    const markup = renderToStaticMarkup(
      <CanvasPastePreview open read={{ kind: "external", format: "json", text: "{\"name\":\"gateway\"}" }} onClose={() => {}} />,
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain("External JSON detected");
    expect(markup).toContain("future import workflow");
    expect(markup).toContain(">Close<");
    expect(markup).not.toContain("Import");
    expect(markup).not.toContain("Convert");
  });

  it("names external plain text distinctly and shows a read-only preview", () => {
    const markup = renderToStaticMarkup(
      <CanvasPastePreview open read={{ kind: "external", format: "text", text: "gateway notes" }} onClose={() => {}} />,
    );
    expect(markup).toContain("External text detected");
    expect(markup).toContain("gateway notes");
    expect(markup).toContain('aria-label="Clipboard text preview"');
  });
});
