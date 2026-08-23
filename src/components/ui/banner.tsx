// Banner — a full-width inline notice (page or section level), distinct from
// ToastHost's transient corner stack.
//
// Usage:
//   <Banner tone="warn" icon={<IconWarning size={16} />} onDismiss={() => setShown(false)}>
//     This project has unresolved high-risk findings.
//   </Banner>
import React from "react";
import { IconX } from "../icons";
import { IconBtn } from "./button";

export function Banner({ tone = "info", icon, children, action, onDismiss, className = "" }: {
  tone?: "info" | "success" | "warn" | "danger";
  icon?: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  return (
    <div className={`banner banner-${tone} ${className}`} role={tone === "danger" ? "alert" : "status"}>
      {icon && <span className="banner-icon">{icon}</span>}
      <div className="banner-body">{children}</div>
      {action && <div className="banner-action">{action}</div>}
      {onDismiss && (
        <IconBtn icon={<IconX size={14} />} onClick={onDismiss} title="Dismiss" className="banner-dismiss" />
      )}
    </div>
  );
}
