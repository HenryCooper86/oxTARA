// Toggle — a labelled switch. Every toggle needs an accessible name one way
// or another: either visible `label` text (rendered inside the wrapping
// <label>, which associates with the inner <button> exactly as it would with
// a checkbox -- <button> is a "labelable element" per the HTML5 spec) or, for
// a toggle with no room for visible text next to it, an `ariaLabel` applied
// directly to the button. The union below makes supplying neither a type
// error instead of a silent accessibility gap -- see Settings.tsx's
// provider-card toggle, the one call site (of 17) that shipped with neither.
import React from "react";

type ToggleName =
  | { label: React.ReactNode; ariaLabel?: string }
  | { label?: undefined; ariaLabel: string };

type ToggleProps = {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
} & ToggleName;

export function Toggle({ checked, onChange, label, ariaLabel, disabled = false }: ToggleProps) {
  return (
    <label className={`toggle-row ${disabled ? "toggle-row-disabled" : ""}`}>
      {label && <span>{label}</span>}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        className={`toggle ${checked ? "toggle-on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span className="toggle-knob" />
      </button>
    </label>
  );
}
