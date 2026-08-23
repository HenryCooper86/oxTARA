// Tooltip — a small hover/focus-triggered label anchored to its child.
//
// Usage:
//   <Tooltip content="Delete this asset">
//     <IconBtn icon={<IconTrash />} onClick={onDelete} />
//   </Tooltip>
import React, { useState } from "react";

export function Tooltip({ content, children, placement = "top", className = "" }: {
  content: React.ReactNode;
  children: React.ReactElement;
  placement?: "top" | "bottom" | "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={`tooltip-wrap ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <span className={`tooltip tooltip-${placement}`} role="tooltip">
          {content}
        </span>
      )}
    </span>
  );
}
