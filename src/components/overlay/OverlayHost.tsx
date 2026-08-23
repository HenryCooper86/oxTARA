// OverlayHost — mounts whichever of the command palette, global search, or
// shortcut sheet is active, and owns the single document-level Esc listener
// that closes it. The command palette (Task 5) is real; search and the
// shortcut sheet (Tasks 6-7) still render a placeholder so the stack stays
// exercisable end to end before that content exists.
//
// Esc ordering: closes the topmost (and only) overlay and nothing else. When
// no overlay is open this component renders nothing and its listener no-ops,
// so it never intercepts Esc from a `Modal` open elsewhere in the app --
// Modal owns its own Esc handling independently (see modal.tsx). The panel
// carries `aria-modal="true"`, so it borrows `useFocusTrap` from modal.tsx
// for entry focus and Tab/Shift+Tab cycling -- the same mechanics `Modal`
// uses, kept in one place rather than reinvented here.
import { useEffect, useRef } from "react";
import { useApp, type OverlayId } from "../../lib/store";
import { useFocusTrap } from "../ui/modal";
import { baseCommands } from "../../lib/commands";
import { CommandPalette } from "./CommandPalette";

const OVERLAY_TITLES: Record<OverlayId, string> = {
  palette: "Command palette",
  search: "Search this project",
  shortcuts: "Keyboard shortcuts",
};

export function OverlayHost() {
  const app = useApp();
  const { overlay, closeOverlay } = app;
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

  useFocusTrap(panelRef, overlay !== null);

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
        {overlay === "palette" && <CommandPalette commands={baseCommands(app)} onClose={closeOverlay} />}
        {overlay === "search" && <OverlayPlaceholder title={OVERLAY_TITLES.search} />}
        {overlay === "shortcuts" && <OverlayPlaceholder title={OVERLAY_TITLES.shortcuts} />}
      </div>
    </div>
  );
}

// Stands in for CommandPalette / GlobalSearch / ShortcutSheet until Tasks
// 5-7 add them -- proves the overlay stack's open/close, Esc, focus-trap and
// focus round trip end to end without depending on content that doesn't
// exist yet. It has no focusable content of its own, which exercises
// useFocusTrap's zero-focusables fallback (focus pins to the panel surface).
function OverlayPlaceholder({ title }: { title: string }) {
  return (
    <div className="overlay-panel-placeholder">
      <div className="overlay-panel-title">{title}</div>
      <p className="overlay-panel-hint">Coming soon.</p>
    </div>
  );
}
