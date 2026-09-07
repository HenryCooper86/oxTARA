// Pill, StridePill, RiskPill — the three badge-shaped primitives, sharing one
// visual language (rounded, small, low-emphasis) so they belong together.
import React from "react";
import { RISK_NAMES, STRIDE_LABELS, RISK_LABELS } from "../../lib/engine";
import type { RiskValue, StrideCat } from "../../lib/types";

export function Pill({ children, tone = "default", className = "" }: {
  children: React.ReactNode; tone?: "default" | "accent" | "success" | "warn" | "danger" | "info"; className?: string;
}) {
  return <span className={`pill pill-${tone} ${className}`}>{children}</span>;
}

export function StridePill({ stride }: { stride: StrideCat }) {
  return <span className={`pill stride stride-${stride}`}>{STRIDE_LABELS[stride]}</span>;
}

export function RiskPill({ value, showLabel = true }: { value: RiskValue | null; showLabel?: boolean }) {
  if (value === null) return <Pill tone="warn">Needs assessment</Pill>;
  return (
    <span className={`risk-pill risk-${RISK_LABELS[value]}`}>
      {showLabel ? RISK_NAMES[value] : value}
    </span>
  );
}

/** The short display reference of a TARA record ("AP-007"). Renders nothing when absent. */
export function RecordRef({ value }: { value?: string }) {
  if (!value) return null;
  return <code className="record-ref">{value}</code>;
}
