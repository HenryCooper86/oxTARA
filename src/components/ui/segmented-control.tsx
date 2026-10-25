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
  const selected = options.findIndex((option) => option.value === value && !option.disabled);
  const tabStop = selected >= 0 ? selected : options.findIndex((option) => !option.disabled);
  return (
    <div className={`segmented ${className}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((o, index) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          tabIndex={index === tabStop ? 0 : -1}
          aria-label={o.ariaLabel}
          title={o.title}
          disabled={o.disabled}
          className={`segmented-btn ${value === o.value ? "segmented-btn-active" : ""}`}
          onClick={() => onChange(o.value)}
          onKeyDown={(event) => {
            if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const enabled = options.map((option, i) => option.disabled ? -1 : i).filter((i) => i >= 0);
            if (!enabled.length) return;
            const current = enabled.indexOf(index);
            const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled[enabled.length - 1]
              : enabled[(current + (event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1) + enabled.length) % enabled.length];
            onChange(options[next].value);
            event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
