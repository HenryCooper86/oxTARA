// SegmentedControl — a small set of mutually exclusive options rendered as one
// button group (radio-group semantics). Generic over the option value type so it
// works directly with a string-literal union, e.g. Task 10's theme/density
// preferences (`ThemePreference`, `DensityPreference` in ../../lib/theme).
//
// Usage:
//   <SegmentedControl
//     aria-label="Theme"
//     value={theme}
//     onChange={setTheme}
//     options={[
//       { value: "system", label: "System" },
//       { value: "light", label: "Light" },
//       { value: "dark", label: "Dark" },
//     ]}
//   />
import React from "react";

export function SegmentedControl<T extends string>({
  value, onChange, options, "aria-label": ariaLabel, className = "",
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: React.ReactNode; disabled?: boolean; ariaLabel?: string; title?: string }[];
  "aria-label": string;
  className?: string;
}) {
  return (
    <div className={`segmented ${className}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-label={o.ariaLabel}
          title={o.title}
          disabled={o.disabled}
          className={`segmented-btn ${value === o.value ? "segmented-btn-active" : ""}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
