// App root: provider + shell + view routing
import { lazy, Suspense, useState, type ReactNode } from "react";
import { AppProvider } from "./lib/store";
import { useApp, type View } from "./lib/store-context";
import { Shell } from "./components/Shell";
import { ConfirmHost, ToastHost } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { OverlayHost } from "./components/overlay/OverlayHost";
import { OVERLAY_TITLES } from "./components/overlay/overlay-host-helpers";
import type { ReportTracePosition } from "./views/Reports";
import { Dashboard, type PortfolioPosition } from "./views/Dashboard";

const DesktopTestBridge = import.meta.env.MODE === "desktop-tests"
  ? lazy(() => import("./testing/DesktopTestBridge"))
  : null;

// Only Dashboard stays eager -- it is the first-paint view every session lands
// on. Each other routed view streams in on demand, keeping its code out of the
// initial bundle. Every lazy import resolves the view's *named* module export.
const Architecture = lazy(() => import("./views/Architecture")
  .then((module) => ({ default: module.Architecture })));
const TARAView = lazy(() => import("./views/TARAView")
  .then((module) => ({ default: module.TARAView })));
const FunctionalSafety = lazy(() => import("./views/FunctionalSafety")
  .then((module) => ({ default: module.FunctionalSafety })));
const Assurance = lazy(() => import("./views/Assurance")
  .then((module) => ({ default: module.Assurance })));
const Governance = lazy(() => import("./views/Governance")
  .then((module) => ({ default: module.Governance })));
const ContinuousAssurance = lazy(() => import("./views/ContinuousAssurance")
  .then((module) => ({ default: module.ContinuousAssurance })));
const Library = lazy(() => import("./views/Library")
  .then((module) => ({ default: module.Library })));
const Reports = lazy(() => import("./views/Reports")
  .then((module) => ({ default: module.Reports })));
const Settings = lazy(() => import("./views/Settings")
  .then((module) => ({ default: module.Settings })));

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

/** Suspense for a lazily-imported routed view. Must sit *inside* the routed
 *  ErrorBoundary below: a failed chunk import throws during the suspended
 *  render, and the boundary's VIEW_LABEL fallback is what turns that into a
 *  recovery message instead of a blank screen. */
function LazyView({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="view-loading" role="status">Loading view…</div>}>
      {children}
    </Suspense>
  );
}

function Router() {
  const app = useApp();
  const [portfolioPosition, setPortfolioPosition] = useState<PortfolioPosition | null>(null);
  const [tracePosition, setTracePosition] = useState<ReportTracePosition | null>(null);
  const reportPosition = tracePosition?.projectId === app.current?.id ? tracePosition : null;
  const reportRecord = reportPosition && ("assessment" in reportPosition ? reportPosition.assessment
    : "narrativeSource" in reportPosition ? reportPosition.narrativeSource
    : "claimSource" in reportPosition ? reportPosition.claimSource
    : "treatmentPathId" in reportPosition ? { kind: "attackPath" as const, id: reportPosition.treatmentPathId } : undefined);
  return (
    <Shell>
      {/* Keyed on the current view: switching views remounts the boundary, so a failed
          boundary does not keep showing the fallback after the user navigates away. */}
      <ErrorBoundary key={app.view} fallbackLabel={VIEW_LABEL[app.view]}>
        {app.view === "dashboard" && <Dashboard position={portfolioPosition} onPositionChange={setPortfolioPosition} />}
        {app.view === "tara" && <LazyView><TARAView reportRecord={reportRecord ?? undefined} /></LazyView>}
        {app.view === "architecture" && <LazyView><Architecture /></LazyView>}
        {app.view === "safety" && <LazyView><FunctionalSafety /></LazyView>}
        {app.view === "assurance" && <LazyView><Assurance /></LazyView>}
        {app.view === "governance" && <LazyView><Governance /></LazyView>}
        {app.view === "continuousAssurance" && <LazyView><ContinuousAssurance /></LazyView>}
        {app.view === "library" && <LazyView><Library /></LazyView>}
        {app.view === "reports" && <LazyView><Reports key={app.current?.id} returnTrace={reportPosition} onTracePosition={setTracePosition} /></LazyView>}
        {app.view === "settings" && <LazyView><Settings /></LazyView>}
      </ErrorBoundary>
    </Shell>
  );
}

export default function App() {
  return (
    <AppProvider>
      {DesktopTestBridge && <Suspense fallback={null}><DesktopTestBridge /></Suspense>}
      <Router />
      <Toasts />
      <ConfirmHost />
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
  return <ToastHost toasts={app.toasts} onDismiss={app.dismissToast} />;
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
