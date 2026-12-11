// One plain sentence under a Product assurance heading saying what the area is for and when an
// engineer needs it. Always visible (not a dismissible banner) so the guidance cannot be lost.
import React from "react";

export function WhenToUse({ children }: { children: React.ReactNode }) {
  return <p className="continuous-when"><b>When to use this:</b> {children}</p>;
}
