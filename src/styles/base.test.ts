import { describe, expect, it } from "vitest";
// The literal text of base.css, for the source-level `.sr-only` /
// `.skip-link:focus` reveal-parity guard below -- Vite's `?raw` suffix
// imports a module's file content as a plain string (typed via vite/client,
// referenced from src/vite-env.d.ts; no node:fs needed, which this project
// has no @types/node to typecheck). See store.test.ts's
// "applyCurrent invariant" describe block for the same technique applied to
// a .tsx source file.
import baseCss from "./base.css?raw";

// Extracts the declaration block of a single CSS rule, keyed by its exact
// selector text anchored to the start of a line (so `.skip-link` never
// matches inside `.skip-link:focus`'s selector, and vice versa -- both
// exist in this file). Throws instead of returning an empty block on a
// miss, so a future rename of either selector fails this test loudly
// instead of the property-set comparison below silently passing on two
// empty sets.
function extractRuleBlock(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, "m");
  const match = source.match(pattern);
  if (!match) {
    throw new Error(`base.css: no rule block found for selector "${selector}"`);
  }
  return match[1];
}

// Property names declared directly in a block (one level, no nesting is
// used in this file's rules). Splitting on ";" is safe here: neither
// `.sr-only` nor `.skip-link:focus` has a value containing a semicolon
// (no url(), no data URIs, no font shorthand lists).
function declaredProperties(block: string): Set<string> {
  const props = new Set<string>();
  for (const declaration of block.split(";")) {
    const trimmed = declaration.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon === -1) continue;
    props.add(trimmed.slice(0, colon).trim());
  }
  return props;
}

// `.sr-only` (base.css) hides an element via a stack of clip/size/position
// properties; `.skip-link:focus` (base.css) is supposed to undo every one
// of them so the skip link becomes visible once focused. A prior commit
// added `clip-path: inset(50%)` to `.sr-only` as belt-and-braces alongside
// the deprecated `clip`, but never added a matching `clip-path: none` to
// `.skip-link:focus` -- so the skip link stayed invisible even when
// focused, silently, because no other gate can see this: lint-styles.mjs
// only checks color/font-size/border-radius literals, and there is no DOM
// under vitest to actually render CSS and notice the element paints
// nothing. This test pins the *shape* of that relationship instead of one
// instance of it, so the next person who adds a sixth clipping property to
// `.sr-only` (or renames one) gets a red test instead of silently
// reopening this exact bug.
describe(".sr-only / .skip-link:focus reveal parity", () => {
  it("resets every visibility-affecting .sr-only property in .skip-link:focus", () => {
    const srOnlyProps = declaredProperties(extractRuleBlock(baseCss, ".sr-only"));
    const focusProps = declaredProperties(extractRuleBlock(baseCss, ".skip-link:focus"));

    // Sanity check on the parser itself, not the rule under test: if this
    // ever fails, the regexes above stopped matching real declarations
    // (e.g. the CSS was reformatted onto one line) and the assertion below
    // would otherwise pass vacuously on an empty set.
    for (const expected of [
      "position",
      "width",
      "height",
      "padding",
      "margin",
      "overflow",
      "clip",
      "clip-path",
      "white-space",
    ]) {
      expect(srOnlyProps.has(expected)).toBe(true);
    }

    // `border` is deliberately excluded from the required set: unlike
    // every other `.sr-only` declaration, it plays no part in *hiding* the
    // element -- a 1px-by-1px, `overflow: hidden`, `clip-path: inset(50%)`
    // box is invisible whether or not it has a border -- and it is already
    // permanently overridden regardless of focus state by the plain
    // `.skip-link` rule's own `border: 1px solid ...` (equal specificity,
    // later in the file, so it always wins over `.sr-only`'s `border: 0`).
    // Every other property `.sr-only` declares IS part of the clip/size/
    // position mechanism that makes the element invisible, so each one
    // must be explicitly undone in `.skip-link:focus` or the skip link
    // stays invisible even once focused -- exactly this regression.
    const visibilityAffecting = [...srOnlyProps].filter((prop) => prop !== "border");

    const notReset = visibilityAffecting.filter((prop) => !focusProps.has(prop));
    expect(notReset).toEqual([]);
  });
});
