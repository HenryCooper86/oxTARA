// TagInput's per-tag remove button (Task 8, Spec §4.5): it renders only an
// <IconX>, no text, and previously carried neither `title` nor `aria-label`
// -- the worst case in the icon-only-control inventory, a control with no
// accessible name at all. This pins that it now names each button after the
// specific tag it removes (not a generic "Remove"), so a screen-reader user
// working through several tags can tell them apart.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TagInput } from "./tag-input";

describe("TagInput", () => {
  it("labels each remove button with the tag it removes", () => {
    const markup = renderToStaticMarkup(
      <TagInput values={["spoofing", "tampering"]} onChange={() => {}} />,
    );
    expect(markup).toContain('aria-label="Remove spoofing"');
    expect(markup).toContain('aria-label="Remove tampering"');
  });

  it("renders no remove buttons when there are no tags", () => {
    const markup = renderToStaticMarkup(<TagInput values={[]} onChange={() => {}} />);
    expect(markup).not.toContain("aria-label");
  });
});
