// ToastHost — fixed-position transient notification stack.
import React, { useEffect, useRef, useState } from "react";

/** How long a toast carrying an action stays up. Plain toasts keep the store's shorter timer. */
const ACTION_TOAST_MS = 10_000;

type HostToast = { id: number; kind: string; msg: string; action?: { label: string; run: () => void } };

// A toast with an action must not vanish while someone is reaching for it
// (WCAG 2.2.1 Timing Adjustable): the countdown is paused while the pointer is
// over the toast or focus is anywhere inside it, and restarts in full on
// leave/blur. The timer lives here, not in the store, because only the host
// knows about hover and focus.
function ActionToast({ toast, onDismiss }: { toast: HostToast & { action: NonNullable<HostToast["action"]> }; onDismiss?: (id: number) => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const paused = hovered || focused;
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => onDismissRef.current?.(toast.id), ACTION_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [paused, toast.id]);
  return (
    <div
      className={`toast toast-${toast.kind} toast-with-action`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}
    >
      <span className="toast-msg">{toast.msg}</span>
      <button
        type="button"
        className="toast-action"
        onClick={() => { toast.action.run(); onDismiss?.(toast.id); }}
      >
        {toast.action.label}
      </button>
    </div>
  );
}

// `aria-live="polite"` (Spec §4.5): the host div itself always renders,
// toast or not, so a live region only ever gains/loses *children* here --
// never the region itself -- which is what lets a screen reader announce a
// toast reliably (a live region only announces changes to content already
// in the DOM; adding the region and its content in the same commit is
// commonly silent -- see Task 8's brief).
export function ToastHost({ toasts, onDismiss }: { toasts: HostToast[]; onDismiss?: (id: number) => void }) {
  return (
    <div className="toast-host" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => t.action
        ? <ActionToast key={t.id} toast={{ ...t, action: t.action }} onDismiss={onDismiss} />
        : <div key={t.id} className={`toast toast-${t.kind}`}>{t.msg}</div>)}
    </div>
  );
}
