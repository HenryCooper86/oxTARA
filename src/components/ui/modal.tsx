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
import { isTopFocusTrap, isVisible, useFocusTrap } from "./focus-trap";

/** Keep the original ancestor elements, not selectors: a form submission may
 * replace the opener while retaining its editor or the main workspace. */
function focusAncestors(element: HTMLElement | null): HTMLElement[] {
  const ancestors: HTMLElement[] = [];
  for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
    if (parent.hasAttribute("tabindex") && parent.tabIndex >= -1) ancestors.push(parent);
  }
  return ancestors;
}

export function Modal({ open, title, onClose, children, footer, width = 560, restoreFocusOnClose = true, describedBy }: {
  open: boolean; title: React.ReactNode; onClose: () => void; children: React.ReactNode;
  footer?: React.ReactNode; width?: number; restoreFocusOnClose?: boolean | (() => boolean);
  /** id of the element holding the dialog's explanatory text (aria-describedby); optional. */
  describedBy?: string;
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
      // Only the innermost dialog answers: a confirmation opened from inside another
      // Modal (e.g. "Delete permanently" in Trash) must close alone, not take its parent with it.
      if (!isTopFocusTrap(containerRef)) return;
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
        aria-describedby={describedBy}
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
