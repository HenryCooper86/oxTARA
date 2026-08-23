// Button and IconBtn — the two clickable-surface primitives.
import React from "react";

export function Button({
  children, variant = "primary", size = "md", icon, onClick, disabled, loading = false,
  title, type = "button", className = "", style,
}: {
  children?: React.ReactNode; variant?: "primary" | "ghost" | "danger" | "subtle" | "accent";
  size?: "sm" | "md" | "lg"; icon?: React.ReactNode; onClick?: (e: React.MouseEvent) => void;
  disabled?: boolean; loading?: boolean; title?: string; type?: "button" | "submit"; className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <button
      type={type}
      title={title}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={loading ? undefined : onClick}
      style={style}
      className={`btn btn-${variant} btn-${size} ${loading ? "btn-loading" : ""} ${className}`}
    >
      {loading ? <span className="btn-spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function IconBtn({ icon, onClick, title, danger = false, disabled = false, className = "", style }: {
  icon: React.ReactNode; onClick?: (e: React.MouseEvent) => void; title?: string; danger?: boolean; disabled?: boolean; className?: string; style?: React.CSSProperties;
}) {
  return (
    <button type="button" title={title} disabled={disabled} onClick={onClick} style={style}
      className={`icon-btn ${danger ? "icon-btn-danger" : ""} ${className}`}>
      {icon}
    </button>
  );
}
