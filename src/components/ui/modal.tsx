// Modal — a centered dialog with backdrop dismiss, a focus trap, and focus
// restore. Standalone: used for plain dialogs (create/confirm) anywhere in
// the app, independent of the overlay stack in components/overlay. Modal and
// OverlayHost each own Esc and focus-restore on their own terms (see the
// comment on createOverlayMutators in store.tsx), but share the same
// entry-focus/Tab-trap mechanics below via `useFocusTrap` so neither
// reinvents it.
import React, { useEffect, useRef } from "react";
import { IconX } from "../icons";
import { IconBtn } from "./button";

// Elements Tab can land on inside a trapped region.
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), ' +
  'select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function firstFocusable(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
}

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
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
 */
export function useFocusTrap(containerRef: React.RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (container && !container.contains(document.activeElement)) {
      // No focusable descendant falls back to the container itself, which
      // callers make programmatically focusable via tabIndex={-1} -- focus
      // still moves off the page behind it either way.
      (firstFocusable(container) ?? container).focus();
    }
  }, [active, containerRef]);

  useEffect(() => {
    if (!active) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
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
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, containerRef]);
}

export function Modal({ open, title, onClose, children, footer, width = 560 }: {
  open: boolean; title: React.ReactNode; onClose: () => void; children: React.ReactNode;
  footer?: React.ReactNode; width?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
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
  }, [open]);

  useFocusTrap(containerRef, open);

  // Focus restore on exit (including when the parent flips `open` to false
  // directly, not just via onClose -- the cleanup below runs either way).
  useEffect(() => {
    if (!open) return;
    return () => {
      const toRestore = previouslyFocusedRef.current;
      previouslyFocusedRef.current = null;
      toRestore?.focus();
    };
  }, [open]);

  // Esc-to-close.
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
      <div className="modal" ref={containerRef} tabIndex={-1} style={{ width }}>
        <div className="modal-head">
          <div className="modal-title">{title}</div>
          <IconBtn icon={<IconX size={16} />} onClick={onClose} title="Close" />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
