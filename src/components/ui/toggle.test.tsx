// Toggle's accessible name (Phase 4). The `ToggleName` union in toggle.tsx
// makes "neither `label` nor `ariaLabel`" a compile error, and that half is
// checked by tsc on every build -- but the union says nothing about whether
// the `ariaLabel` a caller passes ever reaches the rendered `<button>`.
// Before this file there was no toggle test at all, so deleting
// `aria-label={ariaLabel}` from toggle.tsx left the whole suite green while
// silently re-opening the exact Settings.tsx provider-card regression this
// phase closed (the one call site of 17 that shipped with no name at all).
// `noUnusedLocals: false` in tsconfig means tsc will not even flag the
// now-orphaned prop. So: the type union is checked by the compiler, and the
// rendered attribute is checked here.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Toggle } from "./toggle";

describe("Toggle", () => {
  it("renders ariaLabel onto the switch button as a real aria-label attribute", () => {
    const markup = renderToStaticMarkup(
      <Toggle checked onChange={() => {}} ariaLabel="Enable X" />,
    );
    expect(markup).toContain('aria-label="Enable X"');
  });

  it("puts that aria-label on the button itself -- the element with role=switch -- not the wrapping label", () => {
    // A name on the <label> wrapper would not name the widget: it is the
    // element carrying role="switch" that a screen reader announces, and
    // that is the one the accessible name has to land on.
    const markup = renderToStaticMarkup(
      <Toggle checked={false} onChange={() => {}} ariaLabel="Use this provider" />,
    );
    const buttonStart = markup.indexOf("<button");
    expect(buttonStart).toBeGreaterThan(-1);
    expect(markup.slice(buttonStart)).toContain('aria-label="Use this provider"');
    // ...and not on the wrapper before it.
    expect(markup.slice(0, buttonStart)).not.toContain("aria-label");
  });

  it("renders visible label text when given a label, and no aria-label to duplicate it", () => {
    const markup = renderToStaticMarkup(
      <Toggle checked={false} onChange={() => {}} label="Redact evidence" />,
    );
    expect(markup).toContain("<span>Redact evidence</span>");
    // The wrapping <label> already names the button (a <button> is a
    // labelable element), so no aria-label attribute is emitted at all --
    // one that were emitted empty would *override* the visible text with
    // nothing, which is worse than not having it.
    expect(markup).not.toContain("aria-label");
  });

  it("lets an explicit ariaLabel override the visible label text when both are given", () => {
    const markup = renderToStaticMarkup(
      <Toggle checked onChange={() => {}} label="On" ariaLabel="Enable offline intelligence" />,
    );
    expect(markup).toContain("<span>On</span>");
    expect(markup).toContain('aria-label="Enable offline intelligence"');
  });

  it("exposes the switch role and the checked state, both ways round", () => {
    const on = renderToStaticMarkup(<Toggle checked onChange={() => {}} ariaLabel="X" />);
    expect(on).toContain('role="switch"');
    expect(on).toContain('aria-checked="true"');

    const off = renderToStaticMarkup(<Toggle checked={false} onChange={() => {}} ariaLabel="X" />);
    expect(off).toContain('aria-checked="false"');
  });

  it("renders a disabled toggle as a genuinely disabled button, not just a greyed class", () => {
    const markup = renderToStaticMarkup(
      <Toggle checked onChange={() => {}} ariaLabel="X" disabled />,
    );
    expect(markup).toContain("disabled");
    expect(markup).toContain("toggle-row-disabled");
  });
});
