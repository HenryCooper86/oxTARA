// Button and IconBtn — the two clickable-surface primitives.
import React from "react";

export function Button({
  children, variant = "primary", size = "md", icon, onClick, disabled, loading = false,
  title, ariaLabel, ariaDescribedBy, type = "button", className = "", style, autoFocus,
}: {
  children?: React.ReactNode; variant?: "primary" | "ghost" | "danger" | "subtle" | "accent";
  size?: "sm" | "md" | "lg"; icon?: React.ReactNode; onClick?: (e: React.MouseEvent) => void;
  disabled?: boolean; loading?: boolean; title?: string; ariaLabel?: string; ariaDescribedBy?: string; type?: "button" | "submit"; className?: string;
  style?: React.CSSProperties; autoFocus?: boolean;
}) {
  return (
    <button
      type={type}
      title={title}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={loading ? undefined : onClick}
      style={style}
      autoFocus={autoFocus}
      className={`btn btn-${variant} btn-${size} ${loading ? "btn-loading" : ""} ${className}`}
    >
      {loading ? <span className="btn-spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

// `title` alone is not a reliable accessible name across screen-reader/browser
// combinations (Spec §4.5). Every call site in this codebase already passes a
// descriptive `title` for icon-only buttons ("Close", "Delete goal", ...), so
// that string doubles as `aria-label` by default here -- fixing every existing
// call site in one place instead of touching each of them. A caller with a
// title that would make a poor accessible name (or none at all) can still
// override it explicitly via `ariaLabel`.
export function IconBtn({ icon, onClick, title, ariaLabel, danger = false, disabled = false, className = "", style }: {
  icon: React.ReactNode; onClick?: (e: React.MouseEvent) => void; title?: string; ariaLabel?: string; danger?: boolean; disabled?: boolean; className?: string; style?: React.CSSProperties;
}) {
  return (
    <button type="button" title={title} aria-label={ariaLabel ?? title} disabled={disabled} onClick={onClick} style={style}
      className={`icon-btn ${danger ? "icon-btn-danger" : ""} ${className}`}>
      {icon}
    </button>
  );
}
