// Card — a raised surface, optionally clickable (keyboard-accessible when it is).
//
// Deliberately has no `role="button"`: both clickable-card call sites nest a
// real interactive descendant (a delete `<button>`), and `role="button"`
// must not contain interactive descendants — assistive tech flattens the
// subtree to the accessible name, making the nested button hard to reach
// and the card announce as one concatenated string. `tabIndex` and the
// keydown guard below still make the card itself focusable and
// keyboard-activatable (Enter/Space); it just isn't announced as a button.
import React from "react";

export function Card({ children, className = "", title, subtitle, actions, onClick, style }: {
  children?: React.ReactNode; className?: string; title?: React.ReactNode; subtitle?: React.ReactNode;
  actions?: React.ReactNode; onClick?: () => void; style?: React.CSSProperties;
}) {
  const clickable = Boolean(onClick);
  return (
    <div
      className={`card ${className} ${clickable ? "card-clickable" : ""}`}
      onClick={onClick}
      style={style}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={clickable ? (e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick?.(); } } : undefined}
    >
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <div className="card-title">{title}</div>}
            {subtitle && <div className="card-subtitle">{subtitle}</div>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
