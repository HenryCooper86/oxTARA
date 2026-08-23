// App root: provider + shell + view routing
import { AppProvider, useApp, type View } from "./lib/store";
import { Shell } from "./components/Shell";
import { ToastHost } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { OverlayHost } from "./components/overlay/OverlayHost";
import { Dashboard } from "./views/Dashboard";
import { Architecture } from "./views/Architecture";
import { TARAView } from "./views/TARAView";
import { Library } from "./views/Library";
import { Reports } from "./views/Reports";
import { Settings } from "./views/Settings";
import { FunctionalSafety } from "./views/FunctionalSafety";
import { Assurance } from "./views/Assurance";

// Labels shown by the routed-view ErrorBoundary's fallback -- kept separate from Shell's
// topbar titles because they name the failed *region* for a recovery message, not a page.
const VIEW_LABEL: Record<View, string> = {
  dashboard: "Command center",
  tara: "TARA workspace",
  architecture: "Architecture & data flows",
  safety: "Functional safety & HARA",
  assurance: "Cybersecurity assurance case",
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
          The ErrorBoundary wrap below is a separate deliberate decision from
          the mount position, not a consequence of it: every *routed* view
          already gets its own boundary (see Router below), but this sibling
          sits outside that tree entirely, so without its own boundary a
          throw inside baseCommands or CommandPalette would white-screen the
          whole app instead of just losing the overlay. */}
      <ErrorBoundary fallbackLabel="Command palette">
        <OverlayHost />
      </ErrorBoundary>
    </AppProvider>
  );
}

function Toasts() {
  const app = useApp();
  return <ToastHost toasts={app.toasts} />;
}
