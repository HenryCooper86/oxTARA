// Shared UI primitives
import React, { useState } from "react";
import { RISK_NAMES, STRIDE_LABELS, RISK_LABELS } from "../lib/engine";
import type { RiskValue, StrideCat } from "../lib/types";
import { IconX } from "./icons";

// ---------- Button ----------
export function Button({ children, variant = "primary", size = "md", icon, onClick, disabled, title, type = "button", className = "", style }: {
  children?: React.ReactNode; variant?: "primary" | "ghost" | "danger" | "subtle" | "accent";
  size?: "sm" | "md" | "lg"; icon?: React.ReactNode; onClick?: (e: React.MouseEvent) => void;
  disabled?: boolean; title?: string; type?: "button" | "submit"; className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={style}
      className={`btn btn-${variant} btn-${size} ${className}`}
    >
      {icon}{children}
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

// ---------- Card ----------
export function Card({ children, className = "", title, subtitle, actions, onClick, style }: {
  children?: React.ReactNode; className?: string; title?: React.ReactNode; subtitle?: React.ReactNode;
  actions?: React.ReactNode; onClick?: () => void; style?: React.CSSProperties;
}) {
  return (
    <div className={`card ${className} ${onClick ? "card-clickable" : ""}`} onClick={onClick} style={style}>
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

// ---------- Badge / Pill ----------
export function Pill({ children, tone = "default", className = "" }: {
  children: React.ReactNode; tone?: "default" | "accent" | "success" | "warn" | "danger" | "info"; className?: string;
}) {
  return <span className={`pill pill-${tone} ${className}`}>{children}</span>;
}

export function StridePill({ stride }: { stride: StrideCat }) {
  return <span className={`pill stride stride-${stride}`}>{STRIDE_LABELS[stride]}</span>;
}

export function RiskPill({ value, showLabel = true }: { value: RiskValue; showLabel?: boolean }) {
  return (
    <span className={`risk-pill risk-${RISK_LABELS[value]}`}>
      {showLabel ? RISK_NAMES[value] : value}
    </span>
  );
}

// ---------- Form fields ----------
export function Field({ label, hint, children, className = "" }: {
  label?: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <label className={`field ${className}`}>
      {label && <span className="field-label">{label}</span>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className="input" {...props} />;
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className="input textarea" {...props} />;
}

export function Select({ options, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & {
  options: { value: string; label: string }[];
}) {
  return (
    <select className="input select" {...props}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Toggle({ checked, onChange, label }: {
  checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode;
}) {
  return (
    <label className="toggle-row">
      {label && <span>{label}</span>}
      <button type="button" role="switch" aria-checked={checked} className={`toggle ${checked ? "toggle-on" : ""}`} onClick={() => onChange(!checked)}>
        <span className="toggle-knob" />
      </button>
    </label>
  );
}

// ---------- Tag input ----------
export function TagInput({ values, onChange, placeholder = "Add and press Enter", suggestions = [] }: {
  values: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = (v: string) => {
    const t = v.trim();
    if (t && !values.includes(t)) onChange([...values, t]);
    setDraft("");
  };
  return (
    <div className="tag-input">
      <div className="tag-list">
        {values.map((v) => (
          <span key={v} className="tag">
            {v}
            <button type="button" onClick={() => onChange(values.filter((x) => x !== v))}><IconX size={12} /></button>
          </span>
        ))}
      </div>
      <input
        className="input"
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(draft); }
          if (e.key === "Backspace" && !draft && values.length) onChange(values.slice(0, -1));
        }}
        onBlur={() => draft.trim() && add(draft)}
      />
      {suggestions.length > 0 && (
        <div className="tag-suggest">
          {suggestions.filter((s) => !values.includes(s)).slice(0, 5).map((s) => (
            <button type="button" key={s} onClick={() => add(s)}>{s}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Modal ----------
export function Modal({ open, title, onClose, children, footer, width = 560 }: {
  open: boolean; title: React.ReactNode; onClose: () => void; children: React.ReactNode;
  footer?: React.ReactNode; width?: number;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ width }}>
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

// ---------- Tabs ----------
export function Tabs({ tabs, active, onChange }: {
  tabs: { id: string; label: React.ReactNode }[]; active: string; onChange: (id: string) => void;
}) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.id} type="button" className={`tab ${active === t.id ? "tab-active" : ""}`} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Empty state ----------
export function EmptyState({ icon, title, hint, action }: {
  icon?: React.ReactNode; title: React.ReactNode; hint?: React.ReactNode; action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {hint && <div className="empty-hint">{hint}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

// ---------- Stat card ----------
export function StatCard({ label, value, tone = "default" }: { label: React.ReactNode; value: React.ReactNode; tone?: string }) {
  return (
    <div className={`stat ${tone}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

// ---------- Toast host ----------
export function ToastHost({ toasts }: { toasts: { id: number; kind: string; msg: string }[] }) {
  return (
    <div className="toast-host">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>{t.msg}</div>
      ))}
    </div>
  );
}

// ---------- Rating dots (0..4 impact) ----------
export function RatingDots({ value, max = 4 }: { value: number; max?: number }) {
  return (
    <span className="dots">
      {Array.from({ length: max + 1 }, (_, i) => (
        <span key={i} className={`dot ${i <= value ? "dot-on" : ""} ${i === value ? "dot-active" : ""}`} />
      ))}
    </span>
  );
}
