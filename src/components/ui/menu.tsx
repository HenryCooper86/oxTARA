// Menu — a trigger-driven dropdown menu. Closes on outside click, Escape, or
// item select.
//
// Usage:
//   <Menu
//     trigger={<IconBtn icon={<IconMenu />} title="More actions" />}
//     items={[
//       { id: "dup", label: "Duplicate", onSelect: onDuplicate },
//       { id: "del", label: "Delete", danger: true, onSelect: onDelete },
//     ]}
//   />
import React, { useEffect, useRef, useState } from "react";

export interface MenuItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

export function Menu({ trigger, items, align = "start", className = "" }: {
  trigger: React.ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={`menu-wrap ${className}`} ref={ref}>
      <span className="menu-trigger" onClick={() => setOpen((o) => !o)}>{trigger}</span>
      {open && (
        <div className={`menu menu-${align}`} role="menu">
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              className={`menu-item ${it.danger ? "menu-item-danger" : ""}`}
              onClick={() => { it.onSelect?.(); setOpen(false); }}
            >
              {it.icon}{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
