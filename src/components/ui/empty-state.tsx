// EmptyState — a centered placeholder for empty lists/views.
import React from "react";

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
