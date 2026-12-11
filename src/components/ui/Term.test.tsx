import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Term } from "./Term";
import { GLOSSARY } from "../../lib/glossary";

describe("Term", () => {
  it("is a focusable button whose aria-describedby points at the rendered definition", () => {
    const html = renderToStaticMarkup(<Term k="ftti" />);
    const button = /<button[^>]*>/.exec(html)?.[0] ?? "";
    expect(button).toContain('type="button"');
    const describedBy = /aria-describedby="([^"]+)"/.exec(button)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain('role="tooltip"');
    expect(html).toContain(GLOSSARY.ftti.definition);
  });

  it("renders custom children as the visible text", () => {
    expect(renderToStaticMarkup(<Term k="asil">ASIL pill</Term>)).toContain(">ASIL pill</button>");
  });
});
