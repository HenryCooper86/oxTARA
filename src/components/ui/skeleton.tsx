// Skeleton — a loading placeholder block. width/height are per-call layout
// knobs (data-driven), so they stay inline; the shimmer, color and corner
// radius are all tokenized in primitives.css.
//
// Usage:
//   {loading ? <Skeleton width="60%" height={18} /> : <div>{title}</div>}
import React from "react";

export function Skeleton({ width = "100%", height = 14, radius = "sm", className = "" }: {
  width?: string | number;
  height?: string | number;
  radius?: "sm" | "md" | "lg" | "full";
  className?: string;
}) {
  return (
    <span
      className={`skeleton skeleton-${radius} ${className}`}
      style={{ width, height }}
      aria-hidden="true"
    />
  );
}
