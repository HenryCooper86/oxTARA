// Card — a raised surface, optionally clickable.
//
// A clickable card cannot simply become `role="button"`: both call sites nest
// a real interactive descendant (a delete button, an asset action), and a
// button role must not contain interactive descendants — assistive tech
// flattens the subtree to the accessible name, which both hides the nested
// control and announces the card as one long concatenated string.
//
// The previous answer was to leave the card a plain `<div>` with `tabIndex`
// and a keydown handler. That is keyboard-operable but not *announced*: with
// no role and no accessible name, a screen-reader user lands on a focusable
// generic container with nothing to say it can be activated or what it would
// do. It also made activation positional — the keydown guard (correctly)
// requires the card itself to be the event target, so Enter silently does
// nothing whenever focus is on any descendant.
//
// So the primary action is now a real `<button>` stretched across the card,
// sitting *under* the card's own interactive descendants in the stacking
// order. That gives one properly-named control per card, keeps the nested
// button reachable as a sibling rather than swallowed inside a button, and
// leaves click-anywhere working for mouse users. It is the standard
// "stretched primary action" pattern, and it is why `actionLabel` is required
// alongside `onClick`: a button whose entire content is a background has no
// name unless one is supplied.
import React from "react";

type CardProps = {
  children?: React.ReactNode;
  className?: string;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  style?: React.CSSProperties;
};

type ClickableCardProps = CardProps & {
  onClick: () => void;
  /** What activating the card does, e.g. "Open Zonal Gateway Reference TARA".
   *  Required with `onClick`: the stretched button has no text of its own. */
  actionLabel: string;
};

type StaticCardProps = CardProps & { onClick?: undefined; actionLabel?: never };

export function Card({ children, className = "", title, subtitle, actions, onClick, actionLabel, style }: ClickableCardProps | StaticCardProps) {
  const clickable = Boolean(onClick);
  return (
    <div className={`card ${className} ${clickable ? "card-clickable" : ""}`} style={style}>
      {clickable && (
        <button type="button" className="card-primary-action" onClick={onClick}>
          <span className="sr-only">{actionLabel}</span>
        </button>
      )}
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <div className="card-title">{title}</div>}
            {subtitle && <div className="card-subtitle">{subtitle}</div>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
