// Modal — a centered dialog with backdrop dismiss, a focus trap, and focus
// restore. Standalone: used for plain dialogs (create/confirm) anywhere in
// the app, independent of the overlay stack in components/overlay. Modal and
// OverlayHost each own Esc and focus-restore on their own terms (see the
// comment on createOverlayMutators in store.tsx), but share the same
// entry-focus/Tab-trap mechanics below via `useFocusTrap` so neither
// reinvents it.
import React, { useEffect, useId, useRef } from "react";
import { IconX } from "../icons";
import { IconBtn } from "./button";

// Elements Tab can land on inside a trapped region.
//
// Every base clause carries the same two exclusions:
//
//   :not([hidden])              -- the `hidden` attribute takes an element out
//                                  of the tab order entirely; matching it would
//                                  make Tab appear to do nothing.
//   :not([aria-disabled="true"]) -- an element the app has declared disabled to
//                                  assistive tech. `:not([disabled])` above only
//                                  covers the native form attribute; the palette's
//                                  own disabled options (listbox.tsx) and every
//                                  aria-disabled button use the ARIA one instead.
//
// `[contenteditable]:not([contenteditable="false"])` is here because a rich-text
// region is focusable and tabbable with no tabindex and no native disabled
// attribute, so none of the other clauses reach it.
//
// The CSS-hidden case (`display: none` on a collapsed section, a `hidden`
// ancestor) can't be expressed as a selector at all -- querySelectorAll happily
// returns descendants of a display:none subtree -- so `visible()` below filters
// those out by measurement instead, which is what keeps `first`/`last` from
// being computed against elements the user cannot see.
const FOCUSABLE_BASES = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
];
export const FOCUSABLE_EXCLUSIONS = ':not([hidden]):not([aria-disabled="true"])';
export const FOCUSABLE_SELECTOR = FOCUSABLE_BASES.map((base) => base + FOCUSABLE_EXCLUSIONS).join(", ");

/** Whether an element actually occupies space on screen. The `getClientRects`
 *  fallback matters for `position: fixed` and inline elements, whose
 *  offsetWidth/offsetHeight can both read 0 while they are perfectly
 *  visible. Exported for its own test: this repo's vitest environment is
 *  `node`, so there is no layout engine to build a really-collapsed section
 *  against, but the three-way OR is exactly the part worth pinning. */
export function isVisible(element: HTMLElement): boolean {
  return element.offsetWidth > 0 || element.offsetHeight > 0 || element.getClientRects().length > 0;
}

export function firstFocusable(container: HTMLElement): HTMLElement | null {
  return focusableElements(container)[0] ?? null;
}

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

/** Keep the original ancestor elements, not selectors: a form submission may
 * replace the opener while retaining its editor or the main workspace. */
function focusAncestors(element: HTMLElement | null): HTMLElement[] {
  const ancestors: HTMLElement[] = [];
  for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
    if (parent.hasAttribute("tabindex") && parent.tabIndex >= -1) ancestors.push(parent);
  }
  return ancestors;
}

/**
 * The stack of focus traps that are active right now, outermost first.
 *
 * Both `Modal` and `OverlayHost` register a document-level Tab handler through
 * `useFocusTrap`, and both listeners run for every Tab when both are open at
 * once (a Modal with the ⌘K palette on top of it -- reachable because
 * matchShortcut only suppresses BARE-key shortcuts inside text fields, so ⌘K
 * fires from a modal's own input). Without this stack the two fight: the
 * Modal's handler sees focus outside its container and yanks it in, the
 * overlay's handler yanks it straight back, and the net effect is that Tab
 * inside the palette always resets to the query input -- its results are
 * unreachable by keyboard entirely.
 *
 * The token is the caller's own `containerRef`, which is stable for the life
 * of the component instance and unique per trap, so nothing extra has to be
 * minted or threaded through.
 */
export type FocusTrapToken = object;
const activeTraps: FocusTrapToken[] = [];

export function pushFocusTrap(token: FocusTrapToken): void {
  activeTraps.push(token);
}

/** Removes the LAST occurrence, not the first: React's StrictMode double-invokes
 *  an effect on mount (setup -> cleanup -> setup), and a trap that pushed twice
 *  must pop the entry it pushed most recently to leave the stack's ordering
 *  intact. */
export function popFocusTrap(token: FocusTrapToken): void {
  const index = activeTraps.lastIndexOf(token);
  if (index !== -1) activeTraps.splice(index, 1);
}

/** Whether `token` names the innermost active trap -- the only one allowed to
 *  act on a Tab. False for a token that was never pushed, so a trap can never
 *  act by accident. */
export function isTopFocusTrap(token: FocusTrapToken): boolean {
  return activeTraps.length > 0 && activeTraps[activeTraps.length - 1] === token;
}

/** Test seam only: drops every registered trap. Effects never run under this
 *  repo's DOM-less vitest environment, so nothing pops on its own there. */
export function resetFocusTraps(): void {
  activeTraps.length = 0;
}

/**
 * Shared focus-trap mechanics for a modal-like container: on activation,
 * moves focus inside (deferring to a descendant that already has it -- e.g.
 * an `autoFocus` field, which React focuses during commit, before this
 * effect runs); while active, Tab/Shift+Tab cycle within the container
 * instead of escaping to the page behind it.
 *
 * Used by both `Modal` and `OverlayHost` so this logic exists exactly once.
 * Deliberately does NOT handle Esc or focus-restore-on-close -- those differ
 * between the two callers (Modal restores via its own `previouslyFocusedRef`;
 * OverlayHost delegates to store.tsx's `closeOverlay`/`openerRef`) and stay
 * in each caller.
 *
 * While active, the trap registers itself on `activeTraps` above and its Tab
 * handler no-ops unless it is the innermost one -- see that stack's own doc
 * for the two-traps-fighting bug this closes.
 */
export function useFocusTrap(containerRef: React.RefObject<HTMLElement | null>, active: boolean): void {
  const initialFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!active) {
      initialFocus.current = null;
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    const current = document.activeElement;
    if (current instanceof HTMLElement && container.contains(current)) {
      initialFocus.current = current;
      return;
    }
    // A repeated mount effect can run after the modal's cleanup restored its opener.
    // Restore the same field React focused during commit if it still belongs to this dialog.
    const previous = initialFocus.current;
    const target = previous && container.contains(previous) && isVisible(previous)
      ? previous : firstFocusable(container) ?? container;
    target.focus();
  }, [active, containerRef]);

  useEffect(() => {
    if (!active) return;
    pushFocusTrap(containerRef);
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      // Only the innermost trap acts. Both listeners are on `document` and
      // both run for every Tab, so without this the outer one drags focus
      // back out of the inner layer on every keystroke.
      if (!isTopFocusTrap(containerRef)) return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = focusableElements(container);
      if (focusables.length === 0) {
        // Nothing to cycle through -- keep focus pinned on the container
        // rather than letting Tab escape to the page behind it.
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeElement = document.activeElement;
      // Focus sitting on the container itself (reachable by clicking its own
      // padding, since it's tabIndex={-1}) counts as "outside" the tracked
      // focusables, same as focus being outside the container entirely --
      // `container.contains(activeElement)` is true for the container
      // itself, so without this it's neither `first`/`last` nor "outside",
      // and neither wrap branch below would fire.
      const inside = container.contains(activeElement) && activeElement !== container;
      if (event.shiftKey) {
        if (!inside || activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      popFocusTrap(containerRef);
    };
  }, [active, containerRef]);
}

export function Modal({ open, title, onClose, children, footer, width = 560, restoreFocusOnClose = true }: {
  open: boolean; title: React.ReactNode; onClose: () => void; children: React.ReactNode;
  footer?: React.ReactNode; width?: number; restoreFocusOnClose?: boolean | (() => boolean);
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const previousFocusAncestorsRef = useRef<HTMLElement[]>([]);
  const restoreFocusOnCloseRef = useRef(restoreFocusOnClose);
  restoreFocusOnCloseRef.current = restoreFocusOnClose;
  // Ties aria-labelledby on the dialog container to the title element below,
  // so the dialog has an accessible name without any of the nine call sites
  // having to supply one. useId (not a hand-rolled counter) because several
  // Modals can be mounted at once across the app and every id has to stay
  // unique and stable across re-renders.
  const titleId = useId();
  // Tracks the previous render's `open`, purely to detect the closed->open
  // transition below. `if (!open) return null` means this component instance
  // never unmounts across an open/close cycle -- only its rendered output
  // does -- so hooks and refs persist and this needs to distinguish "just
  // opened" from "still open" across re-renders.
  const wasOpenRef = useRef(false);

  // Capture "what had focus" here, during render, on the closed->open
  // transition -- not in an effect. Several call sites put `autoFocus` on a
  // field inside the modal's body (e.g. ItemEditor, Dashboard's "create
  // project" form); React applies `autoFocus` during commit, which happens
  // before any effect runs, so by the time an effect could read
  // `document.activeElement` it would already be that field, not the page
  // element focused before the modal opened. Render runs before commit, so
  // it's the only point this is still accurate. Writing a ref during render
  // like this is safe here because it's idempotent per open (guarded by
  // wasOpenRef) and touches nothing render output depends on.
  //
  // Guarded by `typeof document !== "undefined"`: `renderToStaticMarkup` (the
  // only way this repo renders a component tree under vitest's DOM-less
  // "node" environment -- see ErrorBoundary.test.tsx / ReportDocument.test.tsx)
  // still executes render, just not effects, so an open Modal used to throw
  // `document is not defined` right here.
  if (open && !wasOpenRef.current) {
    previouslyFocusedRef.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    previousFocusAncestorsRef.current = focusAncestors(previouslyFocusedRef.current);
  }
  wasOpenRef.current = open;

  // Dev-only StrictMode fix. React double-invokes an effect that registers a
  // cleanup on its very first mount (setup -> cleanup -> setup) to
  // stress-test that the cleanup is correct. Two call sites (EvidenceLedger's
  // EvidenceDetails, Settings' ProviderEditor) mount `Modal` with `open`
  // already `true` -- their wrapper returns `null` until a record/draft
  // exists, then renders `<Modal open ...>` outright -- so that first mount
  // IS this component's first-ever render, and the restore-on-close effect
  // below registers a cleanup immediately. React's simulated cleanup then
  // calls `previouslyFocusedRef.current.focus()` and nulls the ref -- correct
  // for a real close, but here it fires as part of React's stress test, not
  // a real close, and the real close (or true unmount) is still to come.
  // Left alone, the real close would find the ref already null and restore
  // nothing -- focus would drop to <body> instead of back to the page.
  //
  // Fixed by re-capturing here, before focus moves into the modal, whenever
  // the ref is unexpectedly empty: by this point the simulated cleanup has
  // already called `.focus()` on the original target, so `document.
  // activeElement` is -- once again -- correctly that target. This effect is
  // declared before `useFocusTrap` below so its setup always runs first
  // (React runs every effect's setup for a commit in declaration order, both
  // in a real mount and in each half of StrictMode's simulated one), which is
  // what lets the re-capture land before `useFocusTrap` moves focus into the
  // container again. It self-heals no matter how many of these dev-only
  // cycles run, without needing to distinguish a real close from a simulated
  // one.
  useEffect(() => {
    if (!open || previouslyFocusedRef.current !== null) return;
    previouslyFocusedRef.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    previousFocusAncestorsRef.current = focusAncestors(previouslyFocusedRef.current);
  }, [open]);

  useFocusTrap(containerRef, open);

  // Focus restore on exit (including when the parent flips `open` to false
  // directly, not just via onClose -- the cleanup below runs either way).
  useEffect(() => {
    if (!open) return;
    return () => {
      const toRestore = previouslyFocusedRef.current;
      const ancestors = previousFocusAncestorsRef.current;
      previouslyFocusedRef.current = null;
      previousFocusAncestorsRef.current = [];
      const restorePolicy = restoreFocusOnCloseRef.current;
      const shouldRestore = typeof restorePolicy === "function" ? restorePolicy() : restorePolicy;
      if (!shouldRestore) return;
      toRestore?.focus();
      // An opener removed by a successful submit cannot receive focus. Recover
      // to its closest surviving region, but preserve any new focus already
      // assigned by navigation or a newly opened dialog.
      if (document.activeElement === document.body) {
        for (const ancestor of ancestors) {
          if (!ancestor.isConnected || !isVisible(ancestor) || ancestor.closest('[inert], [aria-hidden="true"]')) continue;
          ancestor.focus();
          if (document.activeElement === ancestor) break;
        }
      }
    };
  }, [open]);

  // Esc-to-close. Registered in the BUBBLE phase on purpose: OverlayHost's
  // own Esc listener is a CAPTURE-phase listener on this same node, so
  // whenever an overlay is open on top of this modal that one runs first and
  // stops the event outright (see OverlayHost.tsx's own comment). That
  // ordering is what makes "one Esc closes exactly one layer, the topmost"
  // structurally true regardless of which component mounted first -- before
  // it, a single Esc closed the palette AND the modal underneath, discarding
  // the user's whole in-progress draft with no confirmation.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* width is a per-call layout knob (data-driven), not a static style — stays inline */}
      {/* role="dialog" + aria-modal + aria-labelledby: this container traps Tab
          and swallows Esc, so assistive tech has to be told it IS a dialog and
          what it is called. Without them the trap reads as an unexplained cage
          -- a region focus cannot leave, with no accessible name and no reason
          for a screen reader to treat it as modal. OverlayHost's panel carries
          the same three (see OverlayHost.tsx); this is the same contract, not
          a second convention. */}
      <div
        className="modal"
        ref={containerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ width }}
      >
        <div className="modal-head">
          <div className="modal-title" id={titleId}>{title}</div>
          <IconBtn icon={<IconX size={16} />} onClick={onClose} title="Close" />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
