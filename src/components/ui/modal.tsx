// Modal — a centered dialog with backdrop dismiss.
import React from "react";
import { IconX } from "../icons";
import { IconBtn } from "./button";

export function Modal({ open, title, onClose, children, footer, width = 560 }: {
  open: boolean; title: React.ReactNode; onClose: () => void; children: React.ReactNode;
  footer?: React.ReactNode; width?: number;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* width is a per-call layout knob (data-driven), not a static style — stays inline */}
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
