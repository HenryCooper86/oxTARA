// OverlayHost — mounts whichever of the command palette, global search, or
// shortcut sheet is active, and owns the single document-level Esc listener
// that closes it. All three (Tasks 5, 6 and 7) are real now.
//
// Esc ordering: closes the topmost overlay and NOTHING else. The listener is
// registered in the CAPTURE phase on `document`, and stops the event the
// moment it actually closes something. That matters because an overlay can
// sit on top of an open `Modal` -- ⌘K is a modifier binding, and matchShortcut
// only suppresses BARE-key shortcuts inside text fields, so the palette opens
// straight from a modal's own text input. Both components register a
// document-level Esc listener; a capture-phase listener on `document` runs
// before every bubble-phase listener on that same node, whatever order they
// were added in, so this one wins by structure rather than by mount order.
// Before this, one Esc closed the palette AND the modal behind it, and
// FlowEditor's `useEffect([open, initial])` then reset every field -- the
// user's whole in-progress draft, gone with no confirmation.
//
// When no overlay is open this component renders nothing and its listener
// no-ops without touching the event at all, so a `Modal`'s own Esc (bubble
// phase, see modal.tsx) is untouched whenever there is no overlay above it.
// The panel carries `aria-modal="true"`, so it borrows `useFocusTrap` from
// modal.tsx for entry focus and Tab/Shift+Tab cycling -- the same mechanics
// `Modal` uses, kept in one place rather than reinvented here.
//
// This Esc listener is deliberately NOT the only way to close an overlay
// (Task 7): Shell.tsx carries a second one, living outside App.tsx's
// OverlayShell ErrorBoundary that wraps this component, specifically so a
// crash in here (a bad render inside the palette, search or shortcut sheet)
// can't take overlay-closing down with it too -- see Shell.tsx's own
// comment for why that matters. Stopping the event here does not weaken that
// safety net: when OverlayHost has crashed it is unmounted, this listener is
// gone with it, and Shell's reaches the event exactly as before.
import { useEffect, useMemo, useRef } from "react";
import { useApp, type OverlayId } from "../../lib/store";
import { useFocusTrap } from "../ui/modal";
import { baseCommands, detectPlatform } from "../../lib/commands";
import { CommandPalette } from "./CommandPalette";
import { GlobalSearch } from "./GlobalSearch";
import { ShortcutSheet } from "./ShortcutSheet";
import type { SearchHit } from "../../lib/search";

/** The accessible name of each overlay panel. Exported because App.tsx's
 *  OverlayShell names the same regions in its ErrorBoundary fallback -- a
 *  crash in GlobalSearch has to say "Search this project", not the
 *  hardcoded "Command palette" it used to say regardless of what was open,
 *  including in the console.error that is currently the only record of the
 *  failure. */
export const OVERLAY_TITLES: Record<OverlayId, string> = {
  palette: "Command palette",
  search: "Search this project",
  shortcuts: "Keyboard shortcuts",
};

/**
 * The document-level Esc handler's body, as a plain function of an event-like
 * object. Extracted (rather than left inline in the effect below) because this
 * repo's vitest environment is `node` -- there is no DOM to dispatch a real
 * keydown against, so an inline closure registered on `document` is literally
 * unreachable from a test, and dropping `stopImmediatePropagation` here (the
 * one line standing between "Esc closes the palette" and "Esc closes the
 * palette AND the modal behind it, discarding the draft") would pass the whole
 * suite unnoticed.
 *
 * `stopImmediatePropagation`, not `stopPropagation`: the listeners this has to
 * outrank -- Modal's, Shell's, menu.tsx's -- are on `document` too, and
 * `stopPropagation` only stops OTHER nodes, leaving every sibling listener on
 * the same node to run anyway. `preventDefault` alone stops none of them.
 */
export function overlayEscape(
  event: { key: string; preventDefault(): void; stopImmediatePropagation(): void },
  overlay: OverlayId | null,
  closeOverlay: () => void,
): void {
  // Nothing open: leave the event completely untouched, so a Modal's own Esc
  // (and every other Esc consumer in the app) behaves exactly as it would if
  // this listener did not exist.
  if (event.key !== "Escape" || !overlay) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  closeOverlay();
}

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
      overlayEscape(event, overlay, closeOverlay);
    }
    // `true` == capture phase. See this file's header for why.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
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
