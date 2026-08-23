// OverlayHost — mounts whichever of the command palette, global search, or
// shortcut sheet is active, and owns the single document-level Esc listener
// that closes it. This is the foundation the three real panels (Tasks 5-7)
// render into; for now each renders a placeholder so the stack is
// exercisable end to end before that content exists.
//
// Esc ordering: closes the topmost (and only) overlay and nothing else. When
// no overlay is open this component renders nothing and its listener no-ops,
// so it never intercepts Esc from a `Modal` open elsewhere in the app --
// Modal owns its own Esc handling independently (see modal.tsx).
import { useEffect, useRef } from "react";
import { useApp, type OverlayId } from "../../lib/store";
import { firstFocusable } from "../ui/modal";

const OVERLAY_TITLES: Record<OverlayId, string> = {
  palette: "Command palette",
  search: "Search this project",
  shortcuts: "Keyboard shortcuts",
};

export function OverlayHost() {
  const { overlay, closeOverlay } = useApp();
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || !overlay) return;
      event.preventDefault();
      closeOverlay();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [overlay, closeOverlay]);

  // Move focus into the panel on open, unless something inside it already
  // has focus (a future panel's own autofocused input, say) -- same
  // deference `Modal` gives `autoFocus` children, kept independent here
  // since OverlayHost owns its own focus lifecycle rather than delegating to
  // Modal (see the file comment).
  useEffect(() => {
    if (!overlay) return;
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      (firstFocusable(panel) ?? panel).focus();
    }
  }, [overlay]);

  if (!overlay) return null;

  return (
    <div className="overlay-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeOverlay(); }}>
      <div
        className="overlay-panel"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={OVERLAY_TITLES[overlay]}
      >
        {overlay === "palette" && <OverlayPlaceholder title={OVERLAY_TITLES.palette} />}
        {overlay === "search" && <OverlayPlaceholder title={OVERLAY_TITLES.search} />}
        {overlay === "shortcuts" && <OverlayPlaceholder title={OVERLAY_TITLES.shortcuts} />}
      </div>
    </div>
  );
}

// Stands in for CommandPalette / GlobalSearch / ShortcutSheet until Tasks
// 5-7 add them -- proves the overlay stack's open/close, Esc and focus
// round trip end to end without depending on content that doesn't exist yet.
function OverlayPlaceholder({ title }: { title: string }) {
  return (
    <div className="overlay-panel-placeholder">
      <div className="overlay-panel-title">{title}</div>
      <p className="overlay-panel-hint">Coming soon.</p>
    </div>
  );
}
