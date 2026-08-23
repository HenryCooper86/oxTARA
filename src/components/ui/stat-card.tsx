// StatCard — a single labelled metric tile.
import React from "react";

export function StatCard({ label, value, tone = "default" }: { label: React.ReactNode; value: React.ReactNode; tone?: string }) {
  return (
    <div className={`stat ${tone}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
