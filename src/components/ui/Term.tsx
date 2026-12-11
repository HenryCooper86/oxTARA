// Term — a domain term with a subtle dotted underline whose one-line definition
// appears on hover AND keyboard focus. The trigger is a real <button> so it is
// focusable; the definition is always in the DOM and linked with aria-describedby,
// so assistive tech announces it on focus whether or not it is visible.
// Escape dismisses it without moving focus (nothing is trapped).
//
// Do NOT place a <Term> inside a <Field label/hint>: those render within a <label>,
// and a button inside a label would steal the label's association with its control.
// Wrap headings and plain text instead.
import React, { useId, useState } from "react";
import { GLOSSARY, type GlossaryEntry, type GlossaryKey } from "../../lib/glossary";

export function Term({ k, children }: { k: GlossaryKey; children?: React.ReactNode }) {
  const entry: GlossaryEntry = GLOSSARY[k];
  const id = useId();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = (hover || focus) && !dismissed;
  return (
    <span
      className="term-wrap"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); setDismissed(false); }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) { e.stopPropagation(); setDismissed(true); }
      }}
    >
      <button
        type="button"
        className="term-trigger"
        aria-describedby={id}
        onFocus={() => setFocus(true)}
        onBlur={() => { setFocus(false); setDismissed(false); }}
      >
        {children ?? entry.term}
      </button>
      <span id={id} role="tooltip" className={`term-def${open ? " is-open" : ""}`}>
        <b>{entry.expansion}.</b> {entry.definition}{entry.clause ? ` (${entry.clause})` : ""}
      </span>
    </span>
  );
}
