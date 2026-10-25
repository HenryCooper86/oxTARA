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
  it("names the entry field independently of existing tags and suggestion buttons", () => {
    const markup = renderToStaticMarkup(<TagInput ariaLabel="Add trust zone" values={["Safety domain"]} suggestions={["Vehicle perimeter"]} onChange={() => {}} />);
    expect(markup).toMatch(/<input[^>]*aria-label="Add trust zone"/);
    expect(markup).toContain('aria-label="Remove Safety domain"');
  });
  it("labels each remove button with the tag it removes", () => {
    const markup = renderToStaticMarkup(
      <TagInput values={["spoofing", "tampering"]} onChange={() => {}} />,
    );
    expect(markup).toContain('aria-label="Remove spoofing"');
    expect(markup).toContain('aria-label="Remove tampering"');
  });

  it("renders no remove buttons when there are no tags", () => {
    // Asserting `not.toContain("aria-label")` here previously passed for the
    // wrong reason: it was checking the whole markup for that attribute
    // string, not for the presence of a button element at all. A mutation
    // that deleted the remove button's `aria-label` outright (rather than
    // removing the button itself) would have left this test green while the
    // "labels each remove button" test above went red -- this test cannot
    // tell "no buttons rendered" apart from "buttons rendered with no
    // label" unless it looks at the button element directly.
    const markup = renderToStaticMarkup(<TagInput values={[]} onChange={() => {}} />);
    expect(markup).not.toContain("<button");
  });
});
