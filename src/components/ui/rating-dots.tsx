// RatingDots — a fixed-scale dot rating (0..max impact).
import React from "react";

export function RatingDots({ value, max = 4 }: { value: number; max?: number }) {
  return (
    <span className="dots">
      {Array.from({ length: max + 1 }, (_, i) => (
        <span key={i} className={`dot ${i <= value ? "dot-on" : ""} ${i === value ? "dot-active" : ""}`} />
      ))}
    </span>
  );
}
