// Field, TextInput, TextArea, Select — the label wrapper and the three text-entry
// controls it usually wraps. Grouped because they are used together and share the
// same `.input` visual treatment.
import React from "react";

export function Field({ label, hint, children, className = "", group = false }: {
  label?: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string; group?: boolean;
}) {
  if (group) return (
    <fieldset className={`field field-group ${className}`}>
      {label && <legend className="field-label">{label}</legend>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </fieldset>
  );
  return (
    <label className={`field ${className}`}>
      {label && <span className="field-label">{label}</span>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function TextInput({ className = "", ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`input ${className}`} {...props} />;
}

export function TextArea({ className = "", ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`input textarea ${className}`} {...props} />;
}

export function Select({ options, className = "", ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & {
  options: { value: string; label: string }[];
}) {
  return (
    <select className={`input select ${className}`} {...props}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
