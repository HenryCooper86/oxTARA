// IconBtn's accessible-name fallback (Task 8, Spec §4.5): `title` alone is not
// a reliable accessible name in every screen-reader/browser combination, so
// IconBtn must also emit `aria-label`. Every existing call site in this
// codebase passes `title` and nothing else, so this pins the one change that
// fixes all of them at once -- see button.tsx's own comment.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { IconBtn } from "./button";

describe("IconBtn", () => {
  it("uses title as the accessible name when no explicit ariaLabel is given", () => {
    const markup = renderToStaticMarkup(
      <IconBtn icon={<svg />} title="Close" onClick={() => {}} />,
    );
    expect(markup).toContain('aria-label="Close"');
  });

  it("still renders title itself, for the mouse tooltip", () => {
    const markup = renderToStaticMarkup(
      <IconBtn icon={<svg />} title="Delete goal" onClick={() => {}} />,
    );
    expect(markup).toContain('title="Delete goal"');
  });

  it("prefers an explicit ariaLabel over title when both are given", () => {
    const markup = renderToStaticMarkup(
      <IconBtn icon={<svg />} title="Close" ariaLabel="Dismiss this dialog" onClick={() => {}} />,
    );
    expect(markup).toContain('aria-label="Dismiss this dialog"');
    expect(markup).not.toContain('aria-label="Close"');
  });

  it("renders no aria-label attribute at all when neither title nor ariaLabel is given", () => {
    // Documents the one remaining gap rather than hiding it: a caller that
    // supplies neither still produces an unlabeled icon-only button. Every
    // call site in this codebase today passes `title`, so this case does not
    // currently occur, but the fallback (`ariaLabel ?? title`) only helps
    // when at least one of the two is present.
    const markup = renderToStaticMarkup(<IconBtn icon={<svg />} onClick={() => {}} />);
    expect(markup).not.toContain("aria-label");
  });
});
