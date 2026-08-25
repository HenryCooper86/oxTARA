// App root: provider + shell + view routing
import { lazy, Suspense } from "react";
import { AppProvider, useApp, type View } from "./lib/store";
import { Shell } from "./components/Shell";
import { ToastHost } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { OverlayHost, OVERLAY_TITLES } from "./components/overlay/OverlayHost";
import { Dashboard } from "./views/Dashboard";
import { Architecture } from "./views/Architecture";
import { TARAView } from "./views/TARAView";
import { Library } from "./views/Library";
import { Reports } from "./views/Reports";
import { Settings } from "./views/Settings";
import { FunctionalSafety } from "./views/FunctionalSafety";
import { Assurance } from "./views/Assurance";
import { Governance } from "./views/Governance";

const ContinuousAssurance = lazy(() => import("./views/ContinuousAssurance")
  .then((module) => ({ default: module.ContinuousAssurance })));

// Labels shown by the routed-view ErrorBoundary's fallback -- kept separate from Shell's
// topbar titles because they name the failed *region* for a recovery message, not a page.
const VIEW_LABEL: Record<View, string> = {
  dashboard: "Command center",
  tara: "TARA workspace",
  architecture: "Architecture & data flows",
  safety: "Functional safety & HARA",
  assurance: "Cybersecurity assurance case",
  governance: "Enterprise governance",
  continuousAssurance: "Continuous product assurance",
  library: "Threat intelligence library",
  reports: "Evidence & reports",
  settings: "Workspace settings",
};

function Router() {
  const app = useApp();
  return (
    <Shell>
      {/* Keyed on the current view: switching views remounts the boundary, so a failed
          boundary does not keep showing the fallback after the user navigates away. */}
      <ErrorBoundary key={app.view} fallbackLabel={VIEW_LABEL[app.view]}>
        {app.view === "dashboard" && <Dashboard />}
        {app.view === "tara" && <TARAView />}
        {app.view === "architecture" && <Architecture />}
        {app.view === "safety" && <FunctionalSafety />}
        {app.view === "assurance" && <Assurance />}
        {app.view === "governance" && <Governance />}
        {app.view === "continuousAssurance" && (
          <Suspense fallback={<div className="view-loading" role="status">Loading product assurance…</div>}>
            <ContinuousAssurance />
          </Suspense>
        )}
        {app.view === "library" && <Library />}
        {app.view === "reports" && <Reports />}
        {app.view === "settings" && <Settings />}
      </ErrorBoundary>
    </Shell>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Router />
      <Toasts />
      {/* Mounted here, not inside Router/Shell: the palette/search/shortcut
          stack is global chrome, reachable from every view (and from no
          project being open at all), not scoped to whichever view is
          currently routed. OverlayHost itself renders nothing while no
          overlay is open, so this costs nothing until something opens one.
          The ErrorBoundary wrap is a separate deliberate decision from the
          mount position, not a consequence of it: every *routed* view
          already gets its own boundary (see Router below), but this sibling
          sits outside that tree entirely, so without its own boundary a
          throw inside baseCommands or CommandPalette would white-screen the
          whole app instead of just losing the overlay. */}
      <OverlayShell />
    </AppProvider>
  );
}

function Toasts() {
  const app = useApp();
  return <ToastHost toasts={app.toasts} />;
}

function OverlayShell() {
  const app = useApp();
  return (
    // Keyed on `overlay`, the same pattern Router's boundary uses keyed on
    // `app.view` (:35): without a key, a caught throw's fallback replaces
    // OverlayHost *permanently*, including its Esc listener and the
    // closeOverlay path -- `app.overlay` stays "palette", "Try again"
    // re-renders straight back into the same throw, and there is no way
    // back to a working overlay short of reloading the whole app. Keying
    // on `overlay` remounts the boundary (and clears its `failed` state)
    // the moment the overlay closes or changes, which is the one thing
    // that reliably changes after a throw here -- the user dismissing it.
    //
    // presentation="overlay" (Task 7 review, C1): OverlayHost renders
    // nothing in normal flow while healthy (null, or a position: fixed
    // backdrop), so the DEFAULT "inline" fallback -- correct for Router's
    // boundary above, which sits inside an in-flow, scrollable <main> --
    // would render into flow with nothing to anchor to and end up entirely
    // off-screen. See ErrorBoundary.tsx's `presentation` doc comment.
    //
    // fallbackLabel names whichever overlay is actually open, from
    // OverlayHost's own OVERLAY_TITLES, rather than the hardcoded "Command
    // palette" it used to carry -- which mislabelled a crash in GlobalSearch
    // or ShortcutSheet both on screen AND in ErrorBoundary's console.error,
    // currently the only record of the failure that exists anywhere. The
    // "none" fallback is unreachable in practice (nothing renders inside
    // OverlayHost to throw while no overlay is open) and exists only because
    // `app.overlay` is nullable.
    //
    // onDismiss (this review, I5): "Try again" cannot clear this particular
    // boundary -- resetting `failed` re-renders the same children from the
    // same unchanged `app.overlay` straight back into the same throw.
    // closeOverlay changes `app.overlay`, which changes the key above, which
    // remounts the boundary clean. See ErrorBoundary.tsx's `onDismiss` doc.
    <ErrorBoundary
      key={app.overlay ?? "none"}
      fallbackLabel={app.overlay ? OVERLAY_TITLES[app.overlay] : "Command palette"}
      presentation="overlay"
      onDismiss={app.closeOverlay}
    >
      <OverlayHost />
    </ErrorBoundary>
  );
}
