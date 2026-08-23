// OverlayHost — mounts whichever of the command palette, global search, or
// shortcut sheet is active, and owns the single document-level Esc listener
// that closes it. The command palette (Task 5) and global search (Task 6)
// are real; the shortcut sheet (Task 7) still renders a placeholder so the
// stack stays exercisable end to end before that content exists.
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
import { GlobalSearch } from "./GlobalSearch";
import type { SearchHit } from "../../lib/search";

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
        {overlay === "search" && (
          // GlobalSearch takes a real Project, not `Project | null` -- when
          // no project is open there is nothing to search, so this falls
          // back to the same placeholder shape the shortcut sheet still
          // uses below, with search-specific copy instead of "Coming soon."
          app.current
            ? <GlobalSearch project={app.current} onSelect={(hit: SearchHit) => app.setView(hit.view)} onClose={closeOverlay} />
            : <OverlayPlaceholder title={OVERLAY_TITLES.search} hint="Open a project to search it." />
        )}
        {overlay === "shortcuts" && <OverlayPlaceholder title={OVERLAY_TITLES.shortcuts} />}
      </div>
    </div>
  );
}

// Stands in for the shortcut sheet (Task 7) -- proves the overlay stack's
// open/close, Esc, focus-trap and focus round trip end to end without
// depending on content that doesn't exist yet. It has no focusable content
// of its own, which exercises useFocusTrap's zero-focusables fallback
// (focus pins to the panel surface). Also doubles as global search's own
// "no project open" body above -- same empty shape, different copy.
function OverlayPlaceholder({ title, hint = "Coming soon." }: { title: string; hint?: string }) {
  return (
    <div className="overlay-panel-placeholder">
      <div className="overlay-panel-title">{title}</div>
      <p className="overlay-panel-hint">{hint}</p>
    </div>
  );
}
