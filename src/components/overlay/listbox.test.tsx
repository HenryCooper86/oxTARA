// listbox.tsx's generic pure helpers and the shared ARIA shell
// (`OverlayListbox`) itself -- pinned once, here, so both CommandPalette.tsx
// and GlobalSearch.tsx inherit the same tested guarantees rather than each
// carrying (or failing to carry) its own copy. Real JSX is used throughout
// (this file isn't pinned to `.test.ts` the way commands.test.ts/
// search.test.ts are -- see their own headers for why those two are).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  activeItem, groupItems, hoverActivate, listboxKeyEffect, nextActiveId, OverlayListbox,
  queryChanged, resolveActiveId, selectItem, type OverlayListboxProps,
} from "./listbox";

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
  it("renders an empty-results message as a role=\"status\" live region and NOT as a child of the listbox", () => {
    const markup = renderListbox([]);
    expect(markup).toContain("No matching things");

    const emptyTag = markup.match(/<div class="cmdpal-empty"[^>]*>/)?.[0];
    expect(emptyTag).toBeDefined();
    expect(emptyTag).toContain('role="status"');

    // WAI-ARIA 1.2 permits only "option" and "group" as listbox's owned
    // elements -- a role="status" row (or any other element) nested inside
    // the listbox would still violate that regardless of which role it
    // carries itself. With no groups, the listbox must render with zero
    // owned elements: this captures its own inner content directly and
    // asserts it's genuinely empty.
    const listboxInner = markup.match(/<div[^>]*id="test-listbox"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    expect(listboxInner).toBe("");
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
