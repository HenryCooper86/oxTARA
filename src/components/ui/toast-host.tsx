// ToastHost — fixed-position transient notification stack.
import React from "react";

export function ToastHost({ toasts }: { toasts: { id: number; kind: string; msg: string }[] }) {
  return (
    <div className="toast-host">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>{t.msg}</div>
      ))}
    </div>
  );
}
