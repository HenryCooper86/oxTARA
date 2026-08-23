// Card — a raised surface, optionally clickable (keyboard-accessible when it is).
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
      role={clickable ? "button" : undefined}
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
