// ToastHost — fixed-position transient notification stack.
import React from "react";

// `aria-live="polite"` (Spec §4.5): the host div itself always renders,
// toast or not, so a live region only ever gains/loses *children* here --
// never the region itself -- which is what lets a screen reader announce a
// toast reliably (a live region only announces changes to content already
// in the DOM; adding the region and its content in the same commit is
// commonly silent -- see Task 8's brief).
export function ToastHost({ toasts }: { toasts: { id: number; kind: string; msg: string }[] }) {
  return (
    <div className="toast-host" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>{t.msg}</div>
      ))}
    </div>
  );
}
