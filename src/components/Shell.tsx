// App shell: product navigation, project pulse and contextual actions
import React, { useEffect, useRef, useState } from "react";
import { useApp, type SaveState, type View } from "../lib/store";
import { NAV, type NavDescriptor } from "../lib/nav";
import { projectReadiness, summarizeProject } from "../lib/engine";
import { safetySummary } from "../lib/safety";
import { activeProvider, providerLabel as protocolLabel } from "../lib/providers";
import { detectPlatform, runShortcut, shouldSkipForTextEntry, type AppContext } from "../lib/commands";
import { matchShortcut } from "../lib/shortcuts";
import { AppearanceControls } from "./AppearanceControls";
import {
  IconArrowLeft, IconBadgeCheck, IconBrain, IconCar, IconDashboard, IconFile, IconFlow,
  IconLibrary, IconSettings, IconShield, IconSparkle, IconTaraMark, IconWarning,
} from "./icons";

// Icons are a rendering concern, not nav data -- src/lib/nav.ts (which
// commands.ts also builds from) carries `id`/`label`/`projectRequired` only.
// Keyed by `id` so it can't drift out of step with NAV's own order.
const NAV_ICON: Record<View, React.ReactNode> = {
  dashboard: <IconDashboard size={17} />,
  tara: <IconCar size={17} />,
  architecture: <IconFlow size={17} />,
  safety: <IconWarning size={17} />,
  assurance: <IconBadgeCheck size={17} />,
  library: <IconLibrary size={17} />,
  reports: <IconFile size={17} />,
  settings: <IconSettings size={17} />,
};

// Pure roving-tabindex step (Spec §4.5): given which entries are disabled,
// the currently-focused index and a direction, returns the next *enabled*
// index -- wrapping at both ends (arrow-down from the last enabled item
// lands on the first, arrow-up from the first lands on the last) and
// skipping over any disabled entries in between. Exported so the wrap/skip
// behavior is pinned directly in Shell.test.tsx: actually moving DOM focus
// via arrow keys needs a real browser, which this repo's node-environment
// vitest config doesn't have (see store.test.ts's harness() comment), but
// this is the one piece of that interaction that doesn't.
export function nextNavIndex(disabled: readonly boolean[], current: number, delta: 1 | -1): number {
  const n = disabled.length;
  if (n === 0) return current;
  let index = current;
  for (let step = 0; step < n; step++) {
    index = (index + delta + n) % n;
    if (!disabled[index]) return index;
  }
  // Nothing enabled to move to -- stay put rather than loop forever.
  return current;
}

export interface SidebarNavProps {
  items: readonly NavDescriptor[];
  activeView: View;
  hasProject: boolean;
  onSelect: (id: View) => void;
  priorityRisks: number;
  pendingEvidence: number;
  pendingSafety: number;
}

// The sidebar nav's own component, not inlined into Shell()'s JSX, so it can
// be rendered directly with plain props under `renderToStaticMarkup`
// (Shell.test.tsx) -- Shell itself reads `useApp()`, and this repo's vitest
// config can't mount AppProvider through a real DOM (again, see
// store.test.ts's harness() comment).
export function SidebarNav({
  items, activeView, hasProject, onSelect, priorityRisks, pendingEvidence, pendingSafety,
}: SidebarNavProps) {
  const disabledFlags = items.map((item) => !!item.projectRequired && !hasProject);

  // The roving tab stop: exactly one item is `tabIndex={0}` at a time, every
  // other is `tabIndex={-1}`, so Tab enters/exits the whole nav as a single
  // stop instead of eight. Deliberately keyed to whichever item last
  // *received DOM focus* (via onFocus below, or arrow-key movement) rather
  // than to `activeView` -- syncing it to the selected view instead would
  // mean a user who arrows to a different item and then tabs away and back
  // lands on the *selected* view's button, not the one focus was actually
  // left on, which is exactly the "surprising" failure mode this avoids.
  const [rovingIndex, setRovingIndex] = useState<number>(() => {
    const activeIndex = items.findIndex((item) => item.id === activeView);
    return activeIndex === -1 ? 0 : activeIndex;
  });
  // If the item currently holding the roving stop has since become disabled
  // (its project closed while focus was elsewhere), fall back to the first
  // enabled item for render purposes -- a disabled button can never
  // meaningfully hold `tabIndex={0}`, since browsers drop disabled elements
  // from the tab order regardless of the attribute's value; left pointing at
  // one, Tab would skip the whole nav rather than entering it.
  const effectiveRovingIndex = disabledFlags[rovingIndex]
    ? Math.max(0, disabledFlags.findIndex((flag) => !flag))
    : rovingIndex;

  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  return (
    <nav className="nav" aria-label="Workspace navigation">
      {items.map((item, index) => {
        const disabled = disabledFlags[index];
        return (
          <button
            key={item.id}
            ref={(el) => { itemRefs.current[index] = el; }}
            className={`nav-item ${activeView === item.id ? "active" : ""}`}
            onClick={() => onSelect(item.id)}
            onFocus={() => setRovingIndex(index)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              event.preventDefault();
              const next = nextNavIndex(disabledFlags, index, event.key === "ArrowDown" ? 1 : -1);
              setRovingIndex(next);
              itemRefs.current[next]?.focus();
            }}
            disabled={disabled}
            tabIndex={index === effectiveRovingIndex ? 0 : -1}
            title={disabled ? "Open a project to use this workspace" : undefined}
          >
            {NAV_ICON[item.id]}<span>{item.label}</span>
            {item.id === "reports" && priorityRisks + pendingEvidence > 0 && (
              <span
                className={`nav-alert ${priorityRisks === 0 ? "nav-alert-review" : ""}`}
                title={`${priorityRisks} priority risk${priorityRisks === 1 ? "" : "s"}; ${pendingEvidence} AI evidence record${pendingEvidence === 1 ? "" : "s"} awaiting review`}
              >
                {priorityRisks + pendingEvidence}
              </span>
            )}
            {item.id === "safety" && pendingSafety > 0 && (
              <span className="nav-alert nav-alert-review" title={`${pendingSafety} HARA classification${pendingSafety === 1 ? "" : "s"} awaiting review`}>
                {pendingSafety}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

// Screen-reader-only companion to the visible save-status pill in Shell()'s
// topbar: a live region only announces *changes* to content already in the
// DOM (Spec §4.5's most common way to silently do nothing), so this mounts
// unconditionally and empty, and only its text content ever changes -- the
// visible pill below it keeps its own original, unrelated conditional
// render (present only in "saving"/"saved"/"error", absent in "idle") so
// this introduces no layout change of its own. Two regions, not one whose
// `aria-live` value changes: a screen reader already mid-announcement on a
// `polite` region isn't reliably guaranteed to notice that same node
// switching to `assertive`, so normal state changes and errors get their
// own dedicated region instead. Exported for the same standalone-render
// reason as SidebarNav above.
export function SaveIndicator({ saveState }: { saveState: SaveState }) {
  const statusText = saveState === "saving" ? "Saving…" : saveState === "saved" ? "All changes saved" : "";
  const errorText = saveState === "error" ? "Save failed" : "";
  const visibleText = statusText || errorText;
  return (
    <>
      <span className="sr-only" aria-live="polite" aria-atomic="true">{statusText}</span>
      <span className="sr-only" aria-live="assertive" aria-atomic="true">{errorText}</span>
      {visibleText && <span className={`save-ind ${saveState === "error" ? "save-error" : ""}`}>{visibleText}</span>}
    </>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const mainRef = useRef<HTMLElement | null>(null);

  // The global keyboard shortcut listener (Task 7: ⌘S/⌘Z/⌘⇧Z/⌘1-8/⌘\\/?/⌘K/⌘F)
  // lives here, not inside OverlayHost (or App.tsx's OverlayShell that wraps
  // it in an ErrorBoundary). Shell mounts once, directly under AppProvider,
  // as Router's parent -- not a descendant of OverlayShell's boundary -- so
  // a crash caught there (a bad render inside the palette, search or
  // shortcut sheet) can never take this listener down with it.
  //
  // That matters concretely for Escape below, which this listener also
  // handles as a safety net alongside matchShortcut's own bindings:
  // OverlayHost owns Escape too, and normally handles it first (see its own
  // comment), but that listener dies the instant OverlayHost itself throws
  // -- and since `app.overlay` never changes on its own, nothing remounts
  // OverlayShell's boundary either, leaving the crashed overlay stuck open
  // forever with no working Esc. Calling closeOverlay() unconditionally
  // from here -- harmless and idempotent when nothing is open, or already
  // closed -- is what still gets a crashed overlay closed: it changes
  // `app.overlay`, which is exactly what remounts the boundary and lets
  // OverlayHost render fresh (with nothing open) instead of crashing again.
  //
  // appRef mirrors `app` eagerly on every render (the same pattern
  // store.tsx's settingsRef/overlayRef/currentRef use, for the same reason:
  // reading it from a stable, mount-once effect must never see a stale
  // closure over the `app` object from whichever render registered the
  // listener) so the effect itself can have empty deps and register the
  // `keydown` listener exactly once for Shell's lifetime, instead of
  // tearing it down and re-adding it on every render `app` changes.
  const appRef = useRef<AppContext>(app);
  appRef.current = app;
  useEffect(() => {
    const platform = detectPlatform();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        appRef.current.closeOverlay();
        return;
      }
      const id = matchShortcut(event, platform);
      if (!id) return;
      // Spec §4.2's text-input rule: while focus is on a text-entry target,
      // ⌘Z/⌘⇧Z belong to that field's own native undo/redo entirely -- skip
      // both preventDefault and the app-level action for it completely (see
      // shouldSkipForTextEntry's own doc for why this is the honest
      // fallback, not a best-effort guess).
      if (shouldSkipForTextEntry(id, event.target)) return;
      event.preventDefault();
      runShortcut(id, appRef.current);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const hasProject = !!app.current;
  const readiness = app.current ? projectReadiness(app.current) : null;
  const summary = app.current ? summarizeProject(app.current) : null;
  const priorityRisks = (summary?.riskCounts[5] ?? 0) + (summary?.riskCounts[4] ?? 0);
  const pendingEvidence = app.current?.aiEvidence?.filter((record) => record.decision.status === "pending").length ?? 0;
  const pendingSafety = app.current ? safetySummary(app.current).pendingCount : 0;
  const selectedProvider = activeProvider(app.settings);
  const providerStatusLabel = selectedProvider.protocol === "offline"
    ? "Offline intelligence"
    : `${selectedProvider.name} · ${protocolLabel(selectedProvider.protocol)}`;

  const viewTitle: Record<View, string> = {
    dashboard: "Command center",
    tara: "TARA workspace",
    architecture: "Architecture & data flows",
    safety: "Functional safety & HARA",
    assurance: "Cybersecurity assurance case",
    library: "Threat intelligence library",
    reports: "Evidence & reports",
    settings: "Workspace settings",
  };

  return (
    <>
      {/* First focusable element in the DOM (Spec §4.5): lets a keyboard user
          jump straight past the brand block and eight-item nav instead of
          tabbing through all of it every time. Visually hidden until focused
          (.skip-link in base.css) and moves focus itself on activation --
          `href="#main-content"` alone would, at best, only scroll; the
          `main` element it targets is not natively focusable, hence its own
          `tabIndex={-1}` below. */}
      <a
        href="#main-content"
        className="skip-link sr-only"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to main content
      </a>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-logo"><IconTaraMark size={20} /></div>
            <div>
              <div className="brand-name">TARA</div>
              <div className="brand-sub">Security workbench</div>
            </div>
          </div>

          <SidebarNav
            items={NAV}
            activeView={app.view}
            hasProject={hasProject}
            onSelect={app.setView}
            priorityRisks={priorityRisks}
            pendingEvidence={pendingEvidence}
            pendingSafety={pendingSafety}
          />

          {app.current && readiness && (
            <button className="sidebar-project" onClick={() => app.setView("tara")}>
              <div className="sidebar-project-head">
                <span>Active analysis</span>
                <b>{readiness.score}%</b>
              </div>
              <div className="sidebar-project-name">{app.current.name}</div>
              <div className="progress-track"><span style={{ width: `${readiness.score}%` }} /></div>
              <div className="sidebar-project-foot">
                {readiness.openTreatmentCount > 0 ? (
                  <><IconWarning size={12} /> {readiness.openTreatmentCount} treatment gap{readiness.openTreatmentCount === 1 ? "" : "s"}</>
                ) : (
                  <><IconShield size={12} /> Analysis pulse</>
                )}
              </div>
            </button>
          )}

          <div className="sidebar-foot">
            <div className="provider-status"><span className="status-dot" /><IconBrain size={14} /><span>{providerStatusLabel}</span></div>
            <div className="local-note">Local-first · ISO/SAE 21434 · ISO 26262</div>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            {app.current && app.view !== "dashboard" && (
              <button className="icon-btn" title="Close project and return to command center" aria-label="Close project and return to command center" onClick={app.closeProject}>
                <IconArrowLeft size={17} />
              </button>
            )}
            <div className="topbar-heading">
              <span className="topbar-title">{viewTitle[app.view]}</span>
              {app.current && app.view !== "dashboard" && <span className="topbar-project">{app.current.name}</span>}
            </div>
            <div className="topbar-spacer" />
            <AppearanceControls compact />
            <SaveIndicator saveState={app.saveState} />
            {app.view === "tara" && (
              <button
                className={`btn btn-sm ${app.assistantOpen ? "btn-accent" : "btn-subtle"}`}
                onClick={() => app.setAssistantOpen(!app.assistantOpen)}
              >
                <IconSparkle size={15} /> {app.assistantOpen ? "Hide copilot" : "Ask TARA copilot"}
              </button>
            )}
          </header>
          <main
            id="main-content"
            ref={mainRef}
            tabIndex={-1}
            className={`view-content ${app.view === "tara" ? "view-content-tara" : ""} ${app.view === "safety" ? "view-content-safety" : ""} ${app.view === "assurance" ? "view-content-assurance" : ""}`}
          >
            {children}
          </main>
        </div>
      </div>
    </>
  );
}
