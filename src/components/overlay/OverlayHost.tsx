// OverlayHost — mounts whichever of the command palette, global search, or
// shortcut sheet is active, and owns the single document-level Esc listener
// that closes it. All three (Tasks 5, 6 and 7) are real now.
//
// Esc ordering: closes the topmost (and only) overlay and nothing else. When
// no overlay is open this component renders nothing and its listener no-ops,
// so it never intercepts Esc from a `Modal` open elsewhere in the app --
// Modal owns its own Esc handling independently (see modal.tsx). The panel
// carries `aria-modal="true"`, so it borrows `useFocusTrap` from modal.tsx
// for entry focus and Tab/Shift+Tab cycling -- the same mechanics `Modal`
// uses, kept in one place rather than reinvented here.
//
// This Esc listener is deliberately NOT the only way to close an overlay
// (Task 7): Shell.tsx carries a second one, living outside App.tsx's
// OverlayShell ErrorBoundary that wraps this component, specifically so a
// crash in here (a bad render inside the palette, search or shortcut sheet)
// can't take overlay-closing down with it too -- see Shell.tsx's own
// comment for why that matters. The two listeners don't conflict: both call
// the same idempotent `closeOverlay` (a no-op once nothing is open).
import { useEffect, useMemo, useRef } from "react";
import { useApp, type OverlayId } from "../../lib/store";
import { useFocusTrap } from "../ui/modal";
import { baseCommands, detectPlatform } from "../../lib/commands";
import { CommandPalette } from "./CommandPalette";
import { GlobalSearch } from "./GlobalSearch";
import { ShortcutSheet } from "./ShortcutSheet";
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
  // Computed once per mount, not per render -- the runtime's platform never
  // changes mid-session, and this is shared with Shell.tsx's own listener
  // only in spirit (both call the same pure detectPlatform()), not by
  // reference, since the two live in separate component trees.
  const platform = useMemo(() => detectPlatform(), []);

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
          // back to OverlayPlaceholder's generic shape, with search-specific
          // copy instead of its own default "Coming soon." hint.
          app.current
            ? (
              <GlobalSearch
                project={app.current}
                // setPendingSelection before setView: both are state updates in
                // this one handler, so React batches them into a single render --
                // the target view mounts (App.tsx's `app.view === "x" && <View />`
                // chain unmounts the old one first) with pendingSelection already
                // set, and its own mount effect consumes it. See store.tsx's
                // pendingSelection doc and each Tier-1 view's consuming effect.
                onSelect={(hit: SearchHit) => { app.setPendingSelection(hit); app.setView(hit.view); }}
                onClose={closeOverlay}
              />
            )
            : <OverlayPlaceholder title={OVERLAY_TITLES.search} hint="Open a project to search it." />
        )}
        {overlay === "shortcuts" && <ShortcutSheet platform={platform} />}
      </div>
    </div>
  );
}

// Global search's own "no project open" body above -- there is nothing to
// search with no project, so this stands in with search-specific copy
// instead of the empty listbox GlobalSearch would otherwise render.
function OverlayPlaceholder({ title, hint = "Coming soon." }: { title: string; hint?: string }) {
  return (
    <div className="overlay-panel-placeholder">
      <div className="overlay-panel-title">{title}</div>
      <p className="overlay-panel-hint">{hint}</p>
    </div>
  );
}
