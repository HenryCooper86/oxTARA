// App root: provider + shell + view routing
import { AppProvider, useApp } from "./lib/store";
import { Shell } from "./components/Shell";
import { ToastHost } from "./components/ui";
import { Dashboard } from "./views/Dashboard";
import { Architecture } from "./views/Architecture";
import { TARAView } from "./views/TARAView";
import { Library } from "./views/Library";
import { Reports } from "./views/Reports";
import { Settings } from "./views/Settings";
import { FunctionalSafety } from "./views/FunctionalSafety";
import { Assurance } from "./views/Assurance";

function Router() {
  const app = useApp();
  return (
    <Shell>
      {app.view === "dashboard" && <Dashboard />}
      {app.view === "tara" && <TARAView />}
      {app.view === "architecture" && <Architecture />}
      {app.view === "safety" && <FunctionalSafety />}
      {app.view === "assurance" && <Assurance />}
      {app.view === "library" && <Library />}
      {app.view === "reports" && <Reports />}
      {app.view === "settings" && <Settings />}
    </Shell>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Router />
      <Toasts />
    </AppProvider>
  );
}

function Toasts() {
  const app = useApp();
  return <ToastHost toasts={app.toasts} />;
}
