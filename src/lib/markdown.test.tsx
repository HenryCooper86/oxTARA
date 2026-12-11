import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Md } from "./markdown";
import { openExternalLink, safeLinkHref } from "./markdown-links";

describe("safeLinkHref", () => {
  it.each(["https://example.com/a", "http://example.com", "mailto:a@b.c"])(
    "allows %s",
    (href) => { expect(safeLinkHref(href)).toBe(href); },
  );

  // The sink is AI output. These are the shapes a model can emit that execute on click.
  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "  javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
  ])("refuses %s", (href) => { expect(safeLinkHref(href)).toBeUndefined(); });

  it("refuses a scheme-relative URL, which inherits the page scheme", () => {
    expect(safeLinkHref("//evil.example.com")).toBeUndefined();
  });

  // safeLinkHref matches against a stripped copy but must never return a href that differs
  // from what it validated -- these two are only "safe" once stripped, so returning the
  // original (unstripped) string back to the caller would be a validate-X/use-Y mismatch.
  it("refuses a URL that is only safe after stripping a leading space", () => {
    expect(safeLinkHref(" https://example.com")).toBeUndefined();
  });

  it("refuses a URL with a raw embedded space instead of silently rewriting it away", () => {
    expect(safeLinkHref("https://example.com/a b")).toBeUndefined();
  });
});

// safeLinkHref only settles the *scheme*. The destination host is still chosen
// by whatever the model wrote, so the window handed to it must not be able to
// reach back and navigate the workbench (reverse tabnabbing). These two pin the
// two independent halves of that: the feature string on the programmatic open,
// and the `rel` on the anchor for every path that never runs the handler.
describe("openExternalLink", () => {
  it("passes noopener, so the opened page gets no handle on the oxTARA window", () => {
    const open = vi.fn();
    // Node has no `window`; this defines one for the duration of the test. Also
    // the only way to see the third argument at all -- it leaves no trace in the
    // rendered anchor, so dropping it is invisible to a markup assertion.
    vi.stubGlobal("window", { open });
    try {
      openExternalLink("https://example.com/a");
      expect(open).toHaveBeenCalledWith("https://example.com/a", "_blank", "noopener");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Md link rendering", () => {
  // Asserts the whole tag, not a substring of it: a `toContain("rel=")` would
  // still pass if the href moved, the text changed, or the anchor picked up an
  // unrelated attribute.
  it("renders an allowed href as an anchor carrying rel=noopener noreferrer", () => {
    const markup = renderToStaticMarkup(<Md text="[docs](https://example.com/a)" />);
    expect(markup).toContain('<a href="https://example.com/a" rel="noopener noreferrer">docs</a>');
  });

  // The other half of safeLinkHref's contract, at the render site rather than
  // in isolation: a refused href must produce no anchor at all, not an anchor
  // with an empty or undefined href.
  it("renders a refused href as plain text, never as a link", () => {
    const markup = renderToStaticMarkup(<Md text="[click](javascript:void)" />);
    expect(markup).toContain("<span>click</span>");
    expect(markup).not.toContain("<a ");
  });
});

describe("Md block structure", () => {
  // Regression (2026-12-10 audit): a list or heading directly after a sentence was
  // folded into that sentence's paragraph, so built-in answers read as one run-on block.
  it("lets a list and a heading interrupt a paragraph", () => {
    const html = renderToStaticMarkup(<Md text={"Rated 1 to 5:\n1. **Elapsed time** — how long\n2. Expertise\nAfter the list.\n## Next\n- a\n- b"} />);
    expect(html).toContain("<p>Rated 1 to 5:</p><ol><li><strong>Elapsed time</strong> — how long</li><li>Expertise</li></ol>");
    expect(html).toContain("<h2>Next</h2><ul><li>a</li><li>b</li></ul>");
  });

  it("keeps prose that merely starts with a number or a hash in its paragraph", () => {
    expect(renderToStaticMarkup(<Md text={"It was published in\n2021. It defines the TARA."} />)).toContain("<p>It was published in 2021. It defines the TARA.</p>");
    expect(renderToStaticMarkup(<Md text={"This is the\n#2 risk overall."} />)).toContain("<p>This is the #2 risk overall.</p>");
    expect(renderToStaticMarkup(<Md text={"#hashtag"} />)).toContain("<p>#hashtag</p>");
  });

  it("still joins wrapped paragraph lines", () => {
    expect(renderToStaticMarkup(<Md text={"one\ntwo"} />)).toContain("<p>one two</p>");
  });
});
