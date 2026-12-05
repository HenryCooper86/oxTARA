// listbox.tsx's generic pure helpers and the shared ARIA shell
// (`OverlayListbox`) itself -- pinned once, here, so both CommandPalette.tsx
// and GlobalSearch.tsx inherit the same tested guarantees rather than each
// carrying (or failing to carry) its own copy. Real JSX is used throughout
// (this file isn't pinned to `.test.ts` the way commands.test.ts/
// search.test.ts are -- see their own headers for why those two are).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OverlayListbox, type OverlayListboxProps } from "./listbox";
import {
  activeItem, groupItems, hoverActivate, listboxKeyEffect, listboxStatus, NEVER_DISABLED,
  nextActiveId, queryChanged, resolveActiveId, selectItem,
} from "./listbox-helpers";
// The literal text of listbox.tsx and listbox-helpers.ts. Every interactive handler on this component
// (the input's onChange/onKeyDown, each option's onClick/onMouseEnter, the
// preventDefault inside onKeyDown, autoFocus and the scrollIntoView effect) is
// either a DOM event body or an effect, and this repo's vitest environment is
// `node` -- there is no DOM to type into, click, or run an effect against. A
// reviewer unwired each of those individually with the whole suite still green.
// The `?raw` source assertions below close the highest-value ones, the same
// technique OverlayHost.test.tsx, base.test.ts, store.test.ts and Shell.test.tsx
// already use.
import listboxSource from "./listbox.tsx?raw";
import listboxHelpersSource from "./listbox-helpers.ts?raw";

interface Thing { id: string; group: string; label: string; disabled?: boolean }
function thing(over: Partial<Thing> = {}): Thing {
  return { id: "x", group: "Group", label: "X", ...over };
}
const idOf = (t: Thing) => `thing-option-${t.id}`;
const groupOf = (t: Thing) => ({ key: t.group, label: t.group });
const isThingDisabled = (t: Thing) => !!t.disabled;

describe("groupItems", () => {
  it("buckets items by group key, preserving first-appearance order and within-group order", () => {
    const a = thing({ id: "a", group: "Alpha" });
    const b = thing({ id: "b", group: "Beta" });
    const c = thing({ id: "c", group: "Alpha" });
    const groups = groupItems([a, b, c], groupOf);
    expect(groups.map((g) => g.key)).toEqual(["Alpha", "Beta"]);
    expect(groups[0].items).toEqual([a, c]);
    expect(groups[1].items).toEqual([b]);
  });

  // Pins the property that was entirely untested through both callers'
  // first versions (CommandPalette.tsx's groupRanked, GlobalSearch.tsx's
  // groupByKind): forcing this function to never reuse a group -- so three
  // items sharing a key rendered as three separate, single-item groups
  // instead of one -- passed both suites unnoticed, since neither ever put
  // two items of the same group/kind through it at once.
  it("reuses the same group for every item sharing a key, rather than creating one group per item", () => {
    const items = [thing({ id: "a", group: "G" }), thing({ id: "b", group: "G" }), thing({ id: "c", group: "G" })];
    const groups = groupItems(items, groupOf);
    expect(groups).toHaveLength(1);
    expect(groups[0].items).toEqual(items);
  });

  it("returns no groups for an empty input", () => {
    expect(groupItems([], groupOf)).toEqual([]);
  });
});

describe("nextActiveId", () => {
  it("steps forward and backward through navigable items in order", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    const c = thing({ id: "c" });
    const nav = [a, b, c];
    expect(nextActiveId(nav, idOf(a), 1, idOf)).toBe(idOf(b));
    expect(nextActiveId(nav, idOf(b), 1, idOf)).toBe(idOf(c));
    expect(nextActiveId(nav, idOf(c), -1, idOf)).toBe(idOf(b));
  });

  // Pins the `+ navigable.length` wrap term directly: dropping it (leaving
  // `(currentIndex + delta) % navigable.length`) passed both callers'
  // suites unnoticed before extraction, since nothing exercised wraparound
  // at either end.
  it("wraps from the last item to the first going forward, and from the first to the last going backward", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    const c = thing({ id: "c" });
    const nav = [a, b, c];
    expect(nextActiveId(nav, idOf(c), 1, idOf)).toBe(idOf(a));
    expect(nextActiveId(nav, idOf(a), -1, idOf)).toBe(idOf(c));
  });

  it("returns null when there is nothing navigable to move to", () => {
    expect(nextActiveId([], null, 1, idOf)).toBeNull();
    expect(nextActiveId([], "thing-option-a", -1, idOf)).toBeNull();
  });
});

describe("activeItem", () => {
  it("finds the item whose id matches activeId", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    expect(activeItem([a, b], idOf(b), idOf)).toBe(b);
  });

  it("returns undefined when activeId is null or matches nothing in the navigable list", () => {
    const a = thing({ id: "a" });
    expect(activeItem([a], null, idOf)).toBeUndefined();
    expect(activeItem([a], "thing-option-does-not-exist", idOf)).toBeUndefined();
  });

  // The same "search only navigable" guarantee CommandPalette.tsx's
  // original activeCommand pinned: OverlayListbox only ever calls this
  // with `navigable` (already filtered to non-disabled items), never the
  // full unfiltered group list -- so a disabled item's id can never
  // resolve to a selectable item here, no matter how a caller reached it.
  it("does not find an item that isn't in the navigable list handed to it, even if activeId names it", () => {
    const excluded = thing({ id: "blocked" });
    const ready = thing({ id: "ready" });
    expect(activeItem([ready], idOf(excluded), idOf)).toBeUndefined();
  });
});

describe("resolveActiveId", () => {
  it("returns rawActiveId when it still names a navigable item", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    expect(resolveActiveId([a, b], idOf(b), idOf)).toBe(idOf(b));
  });

  it("falls back to the first navigable item's id when rawActiveId is null", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    expect(resolveActiveId([a, b], null, idOf)).toBe(idOf(a));
  });

  it("falls back to the first navigable item's id when rawActiveId names something no longer navigable", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    // "stale-id" was navigable a moment ago (before a keystroke re-ranked,
    // or a mutation elsewhere disabled it) but is not in THIS navigable list.
    expect(resolveActiveId([a, b], "thing-option-stale-id", idOf)).toBe(idOf(a));
  });

  it("returns null when there is nothing navigable, regardless of rawActiveId", () => {
    expect(resolveActiveId([], null, idOf)).toBeNull();
    expect(resolveActiveId([], "thing-option-a", idOf)).toBeNull();
  });
});

describe("selectItem", () => {
  it("selects an enabled item and closes the overlay", () => {
    let selected: Thing | null = null;
    let closed = false;
    const t = thing({ id: "a" });
    selectItem(t, (item) => { selected = item; }, () => { closed = true; });
    expect(selected).toBe(t);
    expect(closed).toBe(true);
  });

  // Pins the guard clause directly -- coverage GlobalSearch.tsx's own
  // inline `selectHit` never had through its first version: mutation
  // testing found that making it skip `onSelect(hit)` entirely, or making
  // Enter a no-op, both passed the whole 31-test suite unnoticed, since
  // there was no exported, independently-testable guard to mutate-test.
  it("does not select a disabled item, and does not close the overlay", () => {
    let selected: Thing | null = null;
    let closed = false;
    const t = thing({ id: "a", disabled: true });
    selectItem(t, (item) => { selected = item; }, () => { closed = true; }, isThingDisabled);
    expect(selected).toBeNull();
    expect(closed).toBe(false);
  });

  it("defaults to never-disabled when no isDisabled is supplied -- GlobalSearch's own case", () => {
    let selected: Thing | null = null;
    const t = thing({ id: "a" });
    selectItem(t, (item) => { selected = item; }, () => {});
    expect(selected).toBe(t);
  });
});

// M8: written inline as `= () => false`, this default was a FRESH FUNCTION
// IDENTITY on every render -- and `OverlayListbox` uses `isDisabled` as a
// useMemo dependency, so for GlobalSearch (which never passes one) `navigable`
// recomputed on every keystroke render. A module constant has one identity for
// the life of the module.
describe("NEVER_DISABLED", () => {
  it("reports nothing as disabled", () => {
    expect(NEVER_DISABLED()).toBe(false);
  });

  it("is the same function object every time it is read, so it is a stable memo dependency", () => {
    expect(NEVER_DISABLED).toBe(NEVER_DISABLED);
    // Both defaults have to point at it, or the one that doesn't is still
    // minting a fresh closure per render/call.
    expect(listboxHelpersSource).toMatch(/isDisabled\??:?\s*\(item: T\) => boolean = NEVER_DISABLED/);
    expect(listboxSource).toMatch(/isDisabled = NEVER_DISABLED/);
  });
});

// I4: the live region's text. Counting `items.length` (every result on screen)
// rather than only the navigable ones is deliberate -- this number has to agree
// with whether the visible empty box is showing, and groupItems returns no
// groups exactly when `items` is empty.
describe("listboxStatus", () => {
  it("announces the empty message when there are no results", () => {
    expect(listboxStatus(0, "No matching things")).toBe("No matching things");
  });

  it("announces the result count when there are results", () => {
    expect(listboxStatus(4, "No matching things")).toBe("4 results");
  });

  it("says \"1 result\", not \"1 results\"", () => {
    expect(listboxStatus(1, "No matching things")).toBe("1 result");
  });
});

describe("queryChanged", () => {
  it("forwards the new value and resets rawActiveId to null", () => {
    let queried: string | null = null;
    let reset: string | null | "not-called" = "not-called";
    queryChanged("gateway", (q) => { queried = q; }, (id) => { reset = id; });
    expect(queried).toBe("gateway");
    expect(reset).toBeNull();
  });
});

describe("listboxKeyEffect", () => {
  it("returns a move effect with delta 1 for ArrowDown", () => {
    expect(listboxKeyEffect("ArrowDown", [], null, idOf)).toEqual({ type: "move", delta: 1 });
  });

  it("returns a move effect with delta -1 for ArrowUp", () => {
    expect(listboxKeyEffect("ArrowUp", [], null, idOf)).toEqual({ type: "move", delta: -1 });
  });

  // Pins the decision itself, independently of whatever closure eventually
  // acts on it: mutation testing found that replacing the inline
  // `if (active) select(active)` with a no-op passed 577/577, since nothing
  // exercised "what should Enter do" as a fact on its own.
  it("returns a select effect naming the active item for Enter", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    expect(listboxKeyEffect("Enter", [a, b], idOf(b), idOf)).toEqual({ type: "select", item: b });
  });

  // Enter must still resolve to a "select" effect (never "none") when
  // nothing is active, so the caller still knows to preventDefault --
  // matching the original inline handler, which called preventDefault()
  // on Enter unconditionally, whether or not anything was active.
  it("returns a select effect with a null item for Enter when nothing is active", () => {
    expect(listboxKeyEffect("Enter", [], null, idOf)).toEqual({ type: "select", item: null });
  });

  it("returns a none effect for any other key", () => {
    expect(listboxKeyEffect("a", [], null, idOf)).toEqual({ type: "none" });
    expect(listboxKeyEffect("Tab", [], null, idOf)).toEqual({ type: "none" });
  });
});

describe("hoverActivate", () => {
  it("activates the hovered item's id when it is not disabled", () => {
    let activated: string | null | "not-called" = "not-called";
    hoverActivate("thing-option-a", false, (id) => { activated = id; });
    expect(activated).toBe("thing-option-a");
  });

  // Pins the guard directly: mutation testing found that deleting
  // `if (disabled) return;` passed the whole suite unnoticed when this
  // guard lived only inside the onMouseEnter closure -- and since both
  // overlays now share this one function, the hole would have affected
  // both, not just one caller's own copy.
  it("does not activate a disabled item's id", () => {
    let activated: string | null | "not-called" = "not-called";
    hoverActivate("thing-option-a", true, (id) => { activated = id; });
    expect(activated).toBe("not-called");
  });
});

function renderListbox(items: Thing[], overrides: Partial<OverlayListboxProps<Thing>> = {}): string {
  const props: OverlayListboxProps<Thing> = {
    items,
    query: "",
    onQueryChange: () => {},
    placeholder: "Search…",
    listboxId: "test-listbox",
    listboxLabel: "Things",
    emptyMessage: "No matching things",
    idOf,
    groupOf,
    onSelect: () => {},
    onClose: () => {},
    optionClassName: () => "thing-option",
    renderOption: (t) => <span className="thing-option-label">{t.label}</span>,
    ...overrides,
  };
  return renderToStaticMarkup(<OverlayListbox {...props} />);
}

describe("OverlayListbox", () => {
  it("renders the input as a combobox wired to the listbox, and one option per item", () => {
    const items = [thing({ id: "a", label: "Alpha" }), thing({ id: "b", label: "Bravo" })];
    const markup = renderListbox(items);
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('role="listbox"');
    expect(markup).toContain('role="option"');
    expect(markup).toContain("Alpha");
    expect(markup).toContain("Bravo");
  });

  // C1: GlobalSearch.tsx's first version rendered its empty-results message
  // INSIDE role="listbox" -- ARIA-legal as a role, not as a listbox child
  // regardless. CommandPalette.tsx had already fixed the identical bug
  // (commit a35ceec) by the time this was written; this pins the fix once,
  // generically, so neither caller can reintroduce it independently.
  it("shows the empty-results message, and NOT as a child of the listbox", () => {
    const markup = renderListbox([]);
    expect(markup).toContain("No matching things");

    // WAI-ARIA 1.2 permits only "option" and "group" as listbox's owned
    // elements -- a role="status" row (or any other element) nested inside
    // the listbox would still violate that regardless of which role it
    // carries itself. With no groups, the listbox must render with zero
    // owned elements: this captures its own inner content directly and
    // asserts it's genuinely empty.
    const listboxInner = markup.match(/<div[^>]*id="test-listbox"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    expect(listboxInner).toBe("");
  });

  // I4 (Phase 4 whole-branch review): the live region used to be mounted
  // CONDITIONALLY -- `{groups.length === 0 && <div role="status">...}` -- so
  // the region and its text entered the DOM in the same commit, which is the
  // case that commonly announces nothing at all. The one message it existed
  // to announce was exactly the one it could not deliver. toast-host.tsx and
  // Shell.tsx's SaveIndicator both already hold the opposite invariant, with
  // tests; these pin it here too.
  describe("result-count live region", () => {
    function liveRegionTag(markup: string): string | undefined {
      return markup.match(/<div class="sr-only"[^>]*>/)?.[0];
    }

    function liveRegionText(markup: string): string {
      const tag = liveRegionTag(markup);
      expect(tag).toBeDefined();
      const start = markup.indexOf(tag!);
      return markup.slice(start + tag!.length, markup.indexOf("</div>", start));
    }

    it("mounts the live region even when there ARE results, so it is already in the DOM to announce into", () => {
      const markup = renderListbox([thing({ id: "a" }), thing({ id: "b" })]);
      const tag = liveRegionTag(markup);
      expect(tag).toBeDefined();
      expect(tag).toContain('role="status"');
      expect(tag).toContain('aria-atomic="true"');
    });

    it("carries the result count as its text when there are results", () => {
      expect(liveRegionText(renderListbox([thing({ id: "a" }), thing({ id: "b" })]))).toBe("2 results");
    });

    it("carries the empty message as its text when there are none", () => {
      expect(liveRegionText(renderListbox([]))).toBe("No matching things");
    });

    // Only the TEXT changes between the two states -- the region element
    // itself must be byte-identical, or it is being remounted and the
    // announcement is lost again.
    it("renders the identical region element in both states, changing only its text", () => {
      expect(liveRegionTag(renderListbox([]))).toBe(liveRegionTag(renderListbox([thing({ id: "a" })])));
    });

    // The visible box is what a sighted user reads; the live region is what a
    // screen reader reads. Both showing the same text would announce it twice,
    // so the visible one is hidden from assistive tech.
    it("hides the visible empty box from assistive tech so its text is not announced twice", () => {
      const emptyTag = renderListbox([]).match(/<div class="cmdpal-empty"[^>]*>/)?.[0];
      expect(emptyTag).toBeDefined();
      expect(emptyTag).toContain('aria-hidden="true"');
      expect(emptyTag).not.toContain('role="status"');
    });

    it("does not render the visible empty box while there are results", () => {
      expect(renderListbox([thing({ id: "a" })])).not.toContain("cmdpal-empty");
    });

    // The live region is a SIBLING of role="listbox", never a child -- the
    // same owned-element rule the empty box has always had to respect.
    it("keeps the live region outside the listbox's owned elements", () => {
      const markup = renderListbox([thing({ id: "a" })]);
      const listboxStart = markup.indexOf('id="test-listbox"');
      const liveStart = markup.indexOf('class="sr-only"');
      expect(listboxStart).toBeGreaterThan(-1);
      expect(liveStart).toBeGreaterThan(-1);
      expect(markup.indexOf('role="listbox"')).toBeLessThan(liveStart);
      // ...and it is genuinely after the listbox element closes, not nested
      // somewhere inside it.
      expect(markup.slice(liveStart)).not.toContain('role="option"');
    });
  });

  // I1: passed with role="group"/aria-label stripped entirely (the label
  // div supplies the text either way) AND with the label div deleted (the
  // aria-label supplies it) -- a bare toContain can't distinguish an
  // accessible name from decorative text. Isolating each group's own
  // markup segment is what a whole-markup toContain can't do.
  it("gives each group its own role=\"group\" region named by aria-label, hides the visual label from assistive tech, and nests only that group's own items inside it", () => {
    const items = [
      thing({ id: "a", group: "Alpha", label: "Alpha item" }),
      thing({ id: "b", group: "Beta", label: "Beta item" }),
    ];
    const markup = renderListbox(items);

    const alphaGroupTag = markup.match(/<div class="cmdpal-group"[^>]*aria-label="Alpha"[^>]*>/)?.[0];
    const betaGroupTag = markup.match(/<div class="cmdpal-group"[^>]*aria-label="Beta"[^>]*>/)?.[0];
    expect(alphaGroupTag).toBeDefined();
    expect(betaGroupTag).toBeDefined();
    expect(alphaGroupTag).toContain('role="group"');
    expect(betaGroupTag).toContain('role="group"');

    const labelTag = markup.match(/<div class="cmdpal-group-label"[^>]*>Alpha<\/div>/)?.[0];
    expect(labelTag).toBeDefined();
    expect(labelTag).toContain('aria-hidden="true"');

    const alphaStart = markup.indexOf('aria-label="Alpha"');
    const betaStart = markup.indexOf('aria-label="Beta"');
    expect(alphaStart).toBeGreaterThan(-1);
    expect(betaStart).toBeGreaterThan(alphaStart);
    const alphaSegment = markup.slice(alphaStart, betaStart);
    const betaSegment = markup.slice(betaStart);
    expect(alphaSegment).toContain("Alpha item");
    expect(alphaSegment).not.toContain("Beta item");
    expect(betaSegment).toContain("Beta item");
    expect(betaSegment).not.toContain("Alpha item");
  });

  // I3, at the render level: proves groupItems' reuse-not-recreate contract
  // (pinned directly above) actually reaches the DOM -- three items sharing
  // a group render as ONE role="group" region containing three options, not
  // three single-item regions.
  it("reuses one rendered group for several items sharing a group key, not one group per item", () => {
    const items = [
      thing({ id: "a", group: "Same", label: "Item A" }),
      thing({ id: "b", group: "Same", label: "Item B" }),
      thing({ id: "c", group: "Same", label: "Item C" }),
    ];
    const markup = renderListbox(items);
    expect((markup.match(/role="group"/g) ?? []).length).toBe(1);
    expect((markup.match(/role="option"/g) ?? []).length).toBe(3);
  });

  it("points aria-activedescendant at the first item's id by default, and marks that option aria-selected and active", () => {
    const a = thing({ id: "a" });
    const b = thing({ id: "b" });
    const markup = renderListbox([a, b]);
    const match = markup.match(/aria-activedescendant="([^"]+)"/);
    expect(match).not.toBeNull();
    expect(match![1]).toBe(idOf(a));

    const optionTag = markup.match(/<div id="thing-option-a"[^>]*>/)?.[0];
    expect(optionTag).toBeDefined();
    expect(optionTag).toContain('aria-selected="true"');
    expect(optionTag).toContain('class="thing-option active"');
  });

  it("marks a disabled item's option aria-disabled, and never marks it the active option", () => {
    const blocked = thing({ id: "blocked", disabled: true });
    const ready = thing({ id: "ready" });
    const markup = renderListbox([blocked, ready], { isDisabled: isThingDisabled });

    const blockedTag = markup.match(/<div id="thing-option-blocked"[^>]*>/)?.[0];
    expect(blockedTag).toBeDefined();
    expect(blockedTag).toContain('aria-disabled="true"');
    expect(blockedTag).toContain('aria-selected="false"');

    const activeDescendantMatch = markup.match(/aria-activedescendant="([^"]+)"/);
    expect(activeDescendantMatch![1]).toBe(idOf(ready));
  });
});

// I6 (Phase 4 whole-branch review): a reviewer unwired each of these handlers
// individually with 772/772 still green -- `onChange` (the user types and no
// text appears), `onKeyDown` (arrows and Enter dead), an option's `onClick`
// (clicking a result does nothing), the `preventDefault` (arrows move the text
// caret instead of the selection), `autoFocus` (the palette opens with focus
// nowhere) and `scrollIntoView` (arrowing past the fold leaves the active
// option off screen). That is the entire interactive surface of BOTH overlays.
// None of it is reachable from a test here: vitest runs `environment: "node"`,
// so there is no DOM to type into or click, and effects never run. Pinning the
// wiring in source text is the only lever this repo has -- and it is the one it
// already uses for exactly this class of gap (see this file's import comment).
//
// The regexes are whitespace-tolerant on purpose: an exact string match on
// source breaks on a reformat that changes no behaviour, which is a false
// failure rather than a caught regression.
describe("listbox.tsx source — interactive wiring", () => {
  it("imports real source text, not an empty stub", () => {
    expect(listboxSource.length).toBeGreaterThan(1000);
  });

  const inputTag = () => {
    const tag = listboxSource.match(/<input\b[\s\S]*?\/>/)?.[0];
    expect(tag).toBeDefined();
    return tag!;
  };

  it("routes the input's onChange through queryChanged, with the new value", () => {
    expect(inputTag()).toMatch(
      /onChange=\{\s*\([^)]*\)\s*=>\s*queryChanged\(\s*\w+\.target\.value\s*,\s*onQueryChange\s*,\s*setRawActiveId\s*\)\s*\}/,
    );
  });

  it("wires the input's onKeyDown to the listbox key handler", () => {
    expect(inputTag()).toMatch(/onKeyDown=\{\s*onKeyDown\s*\}/);
  });

  // React deliberately omits autoFocus from server-rendered markup, so this
  // cannot be asserted against renderToStaticMarkup output at all.
  it("autofocuses the input, so the overlay opens ready to type", () => {
    expect(inputTag()).toMatch(/\bautoFocus\b/);
  });

  it("wires each option's click and hover to select and hoverActivate", () => {
    expect(listboxSource).toMatch(/onClick=\{\s*\(\)\s*=>\s*select\(\s*item\s*\)\s*\}/);
    expect(listboxSource).toMatch(
      /onMouseEnter=\{\s*\(\)\s*=>\s*hoverActivate\(\s*id\s*,\s*disabled\s*,\s*setRawActiveId\s*\)\s*\}/,
    );
  });

  it("acts on listboxKeyEffect's decision, and suppresses the default only for keys it handles", () => {
    const start = listboxSource.indexOf("const onKeyDown = (event");
    expect(start).toBeGreaterThan(-1);
    const end = listboxSource.indexOf("return (", start);
    expect(end).toBeGreaterThan(start);
    const body = listboxSource.slice(start, end);

    expect(body).toMatch(/listboxKeyEffect\(\s*event\.key\s*,\s*navigable\s*,\s*activeId\s*,\s*idOf\s*\)/);
    expect(body).toMatch(/moveActive\(\s*effect\.delta\s*\)/);
    expect(body).toMatch(/select\(\s*effect\.item\s*\)/);

    // Order matters, not just presence: preventDefault has to sit AFTER the
    // "none" early return. Ahead of it, every ordinary letter key would be
    // suppressed too and the user could not type into the box at all.
    const bail = body.indexOf('if (effect.type === "none") return;');
    const prevent = body.indexOf("event.preventDefault();");
    expect(bail).toBeGreaterThan(-1);
    expect(prevent).toBeGreaterThan(bail);
  });

  // Focus never moves to the options (aria-activedescendant, not real focus),
  // so nothing scrolls the active one into view for free.
  it("scrolls the active option into view by hand, by the id activedescendant points at", () => {
    expect(listboxSource).toMatch(
      /document\.getElementById\(\s*activeId\s*\)\?\.scrollIntoView\(\s*\{\s*block:\s*"nearest"\s*\}\s*\)/,
    );
  });
});

describe("large result sets", () => {
  it("renders a bounded page while reporting the complete result count", () => {
    const items = Array.from({ length: 501 }, (_, n) => thing({ id: String(n), label: `Result ${n}` }));
    const markup = renderListbox(items);
    expect(markup.match(/role="option"/g)).toHaveLength(200);
    expect(markup).toContain("501 results");
    expect(markup).toContain("Next results");
    expect(markup).toContain("1–200 of 501");
  });
});
