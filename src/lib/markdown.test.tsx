import { describe, expect, it } from "vitest";
import { safeLinkHref } from "./markdown";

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
