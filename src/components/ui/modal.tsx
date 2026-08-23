// Modal — a centered dialog with backdrop dismiss, a focus trap, and focus
// restore. Standalone: used for plain dialogs (create/confirm) anywhere in
// the app, independent of the overlay stack in components/overlay --
// OverlayHost owns Esc/focus-restore for the palette, search and shortcut
// sheet on its own terms (see the comment on createOverlayMutators in
// store.tsx), so Modal implements the same behaviour itself rather than
// depending on that stack.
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
  if (open && !wasOpenRef.current) {
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  wasOpenRef.current = open;

  // Focus trap entry: move focus into the modal, unless something inside it
  // already has focus (the `autoFocus` case above -- leave that alone rather
  // than overriding it with the first focusable element, which is often the
  // header's Close button). Focus restore on exit (including when the parent
  // flips `open` to false directly, not just via onClose -- the cleanup
  // below runs either way).
  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (container && !container.contains(document.activeElement)) {
      // No focusable descendant (an unusual, content-less modal) falls back
      // to the modal surface itself, which is programmatically focusable via
      // the tabIndex={-1} below -- focus still moves off the page behind it.
      (firstFocusable(container) ?? container).focus();
    }

    return () => {
      const toRestore = previouslyFocusedRef.current;
      previouslyFocusedRef.current = null;
      toRestore?.focus();
    };
  }, [open]);

  // Esc-to-close and Tab/Shift+Tab cycling. A separate effect from the one
  // above so a change to `onClose` (a new function identity from the
  // caller, common when it closes over other state) doesn't re-run the
  // focus-capture effect and steal focus back from wherever the user has
  // since tabbed to.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = focusableElements(container);
      if (focusables.length === 0) {
        // Nothing to cycle through -- keep focus pinned inside the modal
        // rather than letting Tab escape to the page behind it.
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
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
