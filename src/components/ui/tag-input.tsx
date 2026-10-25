// TagInput — free-text tag entry with suggestion chips.
import React, { useState } from "react";
import { IconX } from "../icons";

export function TagInput({ values, onChange, placeholder = "Add and press Enter", suggestions = [], ariaLabel = "Add tag" }: {
  values: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[]; ariaLabel?: string;
}) {
  const [draft, setDraft] = useState("");
  const add = (v: string) => {
    const t = v.trim();
    if (t && !values.includes(t)) onChange([...values, t]);
    setDraft("");
  };
  return (
    <div className="tag-input">
      <div className="tag-list">
        {values.map((v) => (
          <span key={v} className="tag">
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><IconX size={12} /></button>
          </span>
        ))}
      </div>
      <input
        aria-label={ariaLabel}
        className="input"
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(draft); }
          if (e.key === "Backspace" && !draft && values.length) onChange(values.slice(0, -1));
        }}
        onBlur={() => draft.trim() && add(draft)}
      />
      {suggestions.length > 0 && (
        <div className="tag-suggest">
          {suggestions.filter((s) => !values.includes(s)).slice(0, 5).map((s) => (
            <button type="button" key={s} onClick={() => add(s)}>{s}</button>
          ))}
        </div>
      )}
    </div>
  );
}
