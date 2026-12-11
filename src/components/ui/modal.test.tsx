// Renders the real Modal to static markup (react-dom/server, no DOM needed --
// vitest runs `environment: "node"`, see vitest.config.ts). SSR never runs
// effects, so this can't exercise the focus trap or Tab cycling themselves,
// but it does exercise every line that runs during render -- which is
// exactly where the render-phase focus capture in modal.tsx lives, and where
// an unguarded `document.activeElement` read used to throw for an open
// Modal (`document is not defined`, since there is no `document` under this
// environment). This is also the barrier this repo's other component tests
// (ErrorBoundary.test.tsx, ReportDocument.test.tsx) work around by never
// rendering an open Modal -- this file is what proves that barrier is gone.
import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Modal } from "./modal";
import {
  FOCUSABLE_EXCLUSIONS, FOCUSABLE_SELECTOR, isTopFocusTrap, isVisible,
  popFocusTrap, pushFocusTrap, resetFocusTraps,
} from "./focus-trap";
// The literal text of modal.tsx and focus-trap.ts -- Vite's `?raw` suffix imports a module's file
// content as a plain string, the same technique OverlayHost.test.tsx, base.test.ts,
// store.test.ts and Shell.test.tsx already use. Needed here because the focus trap
// and the Esc listener both live inside `useEffect`s registered on `document`, and
// this repo's vitest environment is `node` -- effects never run and there is no
// `document` to dispatch against, so the wiring itself is unreachable any other way.
import modalSource from "./modal.tsx?raw";
import focusTrapSource from "./focus-trap.ts?raw";

describe("Modal", () => {
  it("renders nothing while closed", () => {
    const markup = renderToStaticMarkup(
      <Modal open={false} title="Untitled" onClose={() => {}}>
        <p>body</p>
      </Modal>,
    );
    expect(markup).toBe("");
  });

  // The regression this pins: modal.tsx used to read `document.activeElement`
  // unconditionally during render (to capture what focus to restore later),
  // which crashed under SSR the moment `open` was true -- no test in this
  // repo could render a tree containing an open Modal at all.
  it("renders while open without needing a DOM", () => {
    expect(() =>
      renderToStaticMarkup(
        <Modal open title="Untitled" onClose={() => {}}>
          <p>body</p>
        </Modal>,
      ),
    ).not.toThrow();
  });

  it("renders the title and children", () => {
    const markup = renderToStaticMarkup(
      <Modal open title="Edit provider" onClose={() => {}}>
        <p>Provider details go here</p>
      </Modal>,
    );
    expect(markup).toContain("Edit provider");
    expect(markup).toContain("Provider details go here");
  });

  it("renders the footer only when one is passed", () => {
    const withFooter = renderToStaticMarkup(
      <Modal open title="t" onClose={() => {}} footer={<button type="button">Save</button>}>
        <p>body</p>
      </Modal>,
    );
    expect(withFooter).toContain("Save");

    const withoutFooter = renderToStaticMarkup(
      <Modal open title="t" onClose={() => {}}>
        <p>body</p>
      </Modal>,
    );
    expect(withoutFooter).not.toContain("modal-foot");
  });

  // The surface the focus trap falls back to when nothing inside is
  // focusable (see useFocusTrap in modal.tsx) must itself be programmatically
  // focusable -- tabIndex={-1} is what makes that possible.
  it("makes the modal surface programmatically focusable", () => {
    const markup = renderToStaticMarkup(
      <Modal open title="t" onClose={() => {}}>
        <p>body</p>
      </Modal>,
    );
    expect(markup).toContain('tabindex="-1"');
  });

  // C3 (Phase 4 whole-branch review): Phase 4 gave this container a focus
  // trap, a document Esc listener and focus restore, but left it a bare
  // `<div className="modal" tabIndex={-1}>` -- no dialog role, no aria-modal,
  // no accessible name. Before the trap a screen-reader user could browse in
  // and out freely; after it, Tab is captured inside a region assistive tech
  // has no reason to believe is a dialog and cannot name. OverlayHost's panel
  // got all three in the same phase, so the asymmetry was new.
  describe("dialog semantics", () => {
    function modalTag(title = "Edit provider"): string {
      const markup = renderToStaticMarkup(
        <Modal open title={title} onClose={() => {}}>
          <p>body</p>
        </Modal>,
      );
      const tag = markup.match(/<div class="modal"[^>]*>/)?.[0];
      expect(tag).toBeDefined();
      return tag!;
    }

    it("declares the trapped container a modal dialog", () => {
      const tag = modalTag();
      expect(tag).toContain('role="dialog"');
      expect(tag).toContain('aria-modal="true"');
    });

    // Not "aria-labelledby exists somewhere": the id it names has to be on
    // the element that actually holds the title, and that element has to
    // hold the title TEXT -- an aria-labelledby pointing at nothing (or at
    // the wrong node) leaves the dialog with no accessible name at all,
    // which is the failure this is here to catch.
    it("names the dialog from its own title element, resolving to the title text", () => {
      const markup = renderToStaticMarkup(
        <Modal open title="Edit provider" onClose={() => {}}>
          <p>body</p>
        </Modal>,
      );
      const labelledBy = markup.match(/<div class="modal"[^>]*aria-labelledby="([^"]+)"/)?.[1];
      expect(labelledBy).toBeTruthy();

      const titleTag = markup.match(/<div class="modal-title"[^>]*>/)?.[0];
      expect(titleTag).toBeDefined();
      expect(titleTag).toContain(`id="${labelledBy}"`);

      const titleStart = markup.indexOf(titleTag!);
      const titleText = markup.slice(titleStart + titleTag!.length, markup.indexOf("</div>", titleStart));
      expect(titleText).toBe("Edit provider");
    });

    // useId, not a module counter: two Modals can be mounted at once (a
    // confirm dialog raised from inside an editor), and two dialogs sharing
    // one title id would name both from whichever element the document
    // happened to hold first.
    it("gives two simultaneously-rendered modals different title ids", () => {
      const markup = renderToStaticMarkup(
        <>
          <Modal open title="First" onClose={() => {}}><p>a</p></Modal>
          <Modal open title="Second" onClose={() => {}}><p>b</p></Modal>
        </>,
      );
      const ids = [...markup.matchAll(/<div class="modal"[^>]*aria-labelledby="([^"]+)"/g)].map((m) => m[1]);
      expect(ids).toHaveLength(2);
      expect(ids[0]).not.toBe(ids[1]);
    });
  });
});

// C2 (Phase 4 whole-branch review): with a Modal and an overlay both open --
// reachable because matchShortcut only suppresses BARE-key shortcuts inside
// text fields, so ⌘K fires straight from a modal's own input -- two
// useFocusTrap instances were active and both document Tab handlers ran.
// Modal's saw focus outside its container and yanked it in, OverlayHost's
// yanked it back, and Tab inside the palette always reset to the query input:
// the palette's own results were unreachable by keyboard entirely.
describe("focus-trap stack", () => {
  beforeEach(resetFocusTraps);

  it("reports nothing as topmost while no trap is registered", () => {
    expect(isTopFocusTrap({})).toBe(false);
  });

  it("makes a lone registered trap the topmost one", () => {
    const modal = {};
    pushFocusTrap(modal);
    expect(isTopFocusTrap(modal)).toBe(true);
  });

  // The fix itself: the outer trap must STOP acting the moment an inner one
  // registers. Deleting the stack (or comparing against activeTraps[0]
  // instead of the last entry) makes this fail.
  it("makes only the innermost trap topmost, so an outer one stops acting on Tab", () => {
    const modal = {};
    const overlay = {};
    pushFocusTrap(modal);
    pushFocusTrap(overlay);
    expect(isTopFocusTrap(overlay)).toBe(true);
    expect(isTopFocusTrap(modal)).toBe(false);
  });

  it("hands control back to the trap underneath when the innermost one unregisters", () => {
    const modal = {};
    const overlay = {};
    pushFocusTrap(modal);
    pushFocusTrap(overlay);
    popFocusTrap(overlay);
    expect(isTopFocusTrap(modal)).toBe(true);
    expect(isTopFocusTrap(overlay)).toBe(false);
  });

  it("never reports an unregistered trap as topmost, even while others are active", () => {
    pushFocusTrap({});
    expect(isTopFocusTrap({})).toBe(false);
  });

  // Pins `lastIndexOf` specifically. StrictMode double-invokes an effect on
  // mount (setup -> cleanup -> setup), so one trap can legitimately appear
  // twice; removing its FIRST registration instead of its most recent one
  // would leave the outer trap sitting on top of the inner one and reinstate
  // the exact bug this stack exists to fix.
  it("unregisters a trap's most recent registration, not its first", () => {
    const outer = {};
    const inner = {};
    pushFocusTrap(outer);
    pushFocusTrap(inner);
    pushFocusTrap(outer);
    expect(isTopFocusTrap(outer)).toBe(true);
    popFocusTrap(outer);
    expect(isTopFocusTrap(inner)).toBe(true);
    expect(isTopFocusTrap(outer)).toBe(false);
  });

  it("ignores an unregister for a trap that was never registered", () => {
    const modal = {};
    pushFocusTrap(modal);
    popFocusTrap({});
    expect(isTopFocusTrap(modal)).toBe(true);
  });
});

// M7: querySelectorAll happily returns `display: none` descendants and
// elements the app has disabled through ARIA rather than the native
// attribute, so `first`/`last` used to be computed against elements the user
// cannot see or act on -- and Tab would appear to do nothing.
describe("FOCUSABLE_SELECTOR", () => {
  it("matches contenteditable regions, which no other clause reaches", () => {
    // A rich-text region is focusable and tabbable with no tabindex and no
    // native disabled attribute, so none of the other clauses find it.
    expect(FOCUSABLE_SELECTOR).toContain('[contenteditable]:not([contenteditable="false"])');
  });

  it("still matches every element shape it matched before", () => {
    for (const base of [
      "a[href]", "button:not([disabled])", "textarea:not([disabled])",
      "input:not([disabled])", "select:not([disabled])", '[tabindex]:not([tabindex="-1"])',
    ]) {
      expect(FOCUSABLE_SELECTOR).toContain(base);
    }
  });

  // Every clause, not just one: an exclusion appended to a single clause
  // would leave the other six matching hidden/aria-disabled elements, which
  // is the same bug in six-sevenths of the cases.
  it("excludes hidden and aria-disabled elements from EVERY clause", () => {
    expect(FOCUSABLE_EXCLUSIONS).toBe(':not([hidden]):not([aria-disabled="true"])');
    const clauses = FOCUSABLE_SELECTOR.split(", ");
    expect(clauses.length).toBeGreaterThanOrEqual(7);
    for (const clause of clauses) {
      expect(clause.endsWith(FOCUSABLE_EXCLUSIONS)).toBe(true);
    }
  });
});

describe("isVisible", () => {
  function element(over: Partial<{ offsetWidth: number; offsetHeight: number; rects: unknown[] }>): HTMLElement {
    const { offsetWidth = 0, offsetHeight = 0, rects = [] } = over;
    return { offsetWidth, offsetHeight, getClientRects: () => rects } as unknown as HTMLElement;
  }

  // The `display: none` case the selector itself cannot express.
  it("rejects an element with no box and no client rects", () => {
    expect(isVisible(element({}))).toBe(false);
  });

  it("accepts an element with either dimension", () => {
    expect(isVisible(element({ offsetWidth: 10 }))).toBe(true);
    expect(isVisible(element({ offsetHeight: 10 }))).toBe(true);
  });

  // position: fixed and inline elements can report 0 for both offsets while
  // being perfectly visible -- dropping this arm would make the focus trap
  // skip every fixed-position control inside a modal.
  it("accepts a zero-offset element that still has client rects", () => {
    expect(isVisible(element({ rects: [{}] }))).toBe(true);
  });
});

// The trap's registration and its topmost check both live inside a `useEffect`
// registered on `document`; effects never run under this repo's DOM-less
// vitest environment, so this pins the wiring in source text -- the same
// technique OverlayHost.test.tsx and Shell.test.tsx use for their own
// document-level listeners.
describe("modal.tsx source — focus-trap and Esc wiring", () => {
  it("imports real source text, not an empty stub", () => {
    expect(modalSource.length).toBeGreaterThan(1000);
    expect(focusTrapSource.length).toBeGreaterThan(1000);
  });

  it("registers the trap while active and unregisters it in the effect's cleanup", () => {
    expect(focusTrapSource).toMatch(/pushFocusTrap\(\s*containerRef\s*\)/);
    expect(focusTrapSource).toMatch(/popFocusTrap\(\s*containerRef\s*\)/);
  });

  it("makes the Tab handler bail out unless this trap is the innermost one", () => {
    const handlerStart = focusTrapSource.indexOf('if (event.key !== "Tab") return;');
    expect(handlerStart).toBeGreaterThan(-1);
    const wrapStart = focusTrapSource.indexOf("const focusables = focusableElements(container);");
    expect(wrapStart).toBeGreaterThan(handlerStart);
    // The guard has to run BEFORE any focus is moved, not after.
    expect(focusTrapSource.slice(handlerStart, wrapStart)).toMatch(/if \(!isTopFocusTrap\(\s*containerRef\s*\)\) return;/);
  });

  it("filters querySelectorAll's matches down to the ones actually on screen", () => {
    expect(focusTrapSource).toMatch(/querySelectorAll<HTMLElement>\(\s*FOCUSABLE_SELECTOR\s*\)\s*\)\s*\.filter\(\s*isVisible\s*\)/);
  });

  // C1: Modal's Esc listener stays in the BUBBLE phase deliberately, so
  // OverlayHost's capture-phase listener can outrank it (see OverlayHost.tsx).
  // Adding `true` here would put both on the same footing again and let one
  // Esc close the overlay AND the modal behind it.
  it("lets only the innermost dialog handle Esc, so a confirmation closes without its parent Modal", () => {
    const escStart = modalSource.indexOf('if (event.key !== "Escape") return;');
    const preventAt = modalSource.indexOf("event.preventDefault();", escStart);
    expect(modalSource.slice(escStart, preventAt)).toMatch(/if \(!isTopFocusTrap\(containerRef\)\) return;/);
  });

  it("keeps Modal's own Esc listener in the bubble phase", () => {
    const escStart = modalSource.indexOf('if (event.key !== "Escape") return;');
    expect(escStart).toBeGreaterThan(-1);
    const escEnd = modalSource.indexOf("}, [open, onClose]);", escStart);
    expect(escEnd).toBeGreaterThan(escStart);
    const escEffect = modalSource.slice(escStart, escEnd);
    // No third argument: a `true` here would put this listener in the capture
    // phase too, on the same node as OverlayHost's, and one Esc would once
    // again close the overlay AND the modal behind it.
    expect(escEffect).toContain('document.addEventListener("keydown", onKeyDown);');
    expect(escEffect).not.toContain("onKeyDown, true");
  });
});
