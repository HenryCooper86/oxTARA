// App shell: product navigation, project pulse and contextual actions
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useApp, type SaveState, type View } from "../lib/store";
import { NAV, type NavDescriptor } from "../lib/nav";
import { projectReadiness, summarizeProject } from "../lib/engine";
import { treatmentSummary } from "../lib/treatment";
import { safetySummary } from "../lib/safety";
import { activeProvider, providerLabel as protocolLabel } from "../lib/providers";
import { detectPlatform, navTargetForShortcut, runShortcut, shouldSkipForTextEntry, type AppContext } from "../lib/commands";
import { matchShortcut, type Platform, type ShortcutId } from "../lib/shortcuts";
import { version } from "../../package.json";
import type { DensityPreference } from "../lib/theme";
import { TrainingWalkthrough } from "./TrainingWalkthrough";
import { WorkbenchTools } from "./WorkbenchTools";
import { AppearanceControls } from "./AppearanceControls";
import {
  IconAnalysis, IconArrowLeft, IconAssurance, IconBrain, IconCanvas, IconChevronDown,
  IconChevronRight, IconGovernance, IconGuidance, IconHome, IconOxTaraMark,
  IconProductAssurance, IconReports, IconSafety, IconSettings, IconShield, IconSidebar,
  IconSparkle, IconWarning, type IconProps,
} from "./icons";

// Icons are a rendering concern, not nav data -- src/lib/nav.ts (which
// commands.ts also builds from) carries `id`/`label`/`projectRequired` only.
// Keyed by `id` so it can't drift out of step with NAV's own order.
export type NavIconId =
  | "home"
  | "analysis"
  | "canvas"
  | "safety"
  | "assurance"
  | "governance"
  | "product-assurance"
  | "guidance"
  | "reports"
  | "settings";

const NAV_ICON_ID: Record<View, NavIconId> = {
  dashboard: "home",
  tara: "analysis",
  architecture: "canvas",
  safety: "safety",
  assurance: "assurance",
  governance: "governance",
  continuousAssurance: "product-assurance",
  library: "guidance",
  reports: "reports",
  settings: "settings",
};

const NAV_ICON_COMPONENT: Record<NavIconId, React.ComponentType<IconProps>> = {
  home: IconHome,
  analysis: IconAnalysis,
  canvas: IconCanvas,
  safety: IconSafety,
  assurance: IconAssurance,
  governance: IconGovernance,
  "product-assurance": IconProductAssurance,
  guidance: IconGuidance,
  reports: IconReports,
  settings: IconSettings,
};

export function navIconId(view: View): NavIconId {
  return NAV_ICON_ID[view];
}

function NavIcon({ view }: { view: View }) {
  const Icon = NAV_ICON_COMPONENT[navIconId(view)];
  return <Icon size={18} weight="regular" aria-hidden="true" />;
}

const SIDEBAR_COLLAPSED_KEY = "oxtara.sidebar-collapsed";
const ADVANCED_NAV_EXPANDED_KEY = "oxtara.advanced-nav-expanded";

function readSidebarCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

function readAdvancedNavExpanded(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ADVANCED_NAV_EXPANDED_KEY) === "true";
  } catch {
    return false;
  }
}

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

/** The real global shortcut pipeline used by Shell's document listener. */
export function dispatchShellShortcut(
  event: KeyboardEvent,
  platform: Platform,
  app: AppContext,
): ShortcutId | undefined {
  const id = matchShortcut(event, platform);
  if (!id || shouldSkipForTextEntry(id, event.target)) return undefined;
  event.preventDefault();
  runShortcut(id, app);
  return id;
}

export interface SidebarNavProps {
  items: readonly NavDescriptor[];
  activeView: View;
  hasProject: boolean;
  onSelect: (id: View) => void;
  priorityRisks: number;
  pendingEvidence: number;
  pendingSafety: number;
  pendingAssurance: number;
  advancedExpanded: boolean;
  onToggleAdvanced: () => void;
  collapsed?: boolean;
}

// The sidebar nav's own component, not inlined into Shell()'s JSX, so it can
// be rendered directly with plain props under `renderToStaticMarkup`
// (Shell.test.tsx) -- Shell itself reads `useApp()`, and this repo's vitest
// config can't mount AppProvider through a real DOM (again, see
// store.test.ts's harness() comment).
export function SidebarNav({
  items, activeView, hasProject, onSelect, priorityRisks, pendingEvidence, pendingSafety, pendingAssurance,
  advancedExpanded, onToggleAdvanced, collapsed = false,
}: SidebarNavProps) {
  const activeDescriptor = items.find((item) => item.id === activeView);
  const effectiveAdvancedExpanded = advancedExpanded || activeDescriptor?.group === "advanced";
  const visibleItems = useMemo(() => [
    ...items.filter((item) => item.group === "primary"),
    ...(effectiveAdvancedExpanded ? items.filter((item) => item.group === "advanced") : []),
    ...items.filter((item) => item.group === "utility"),
  ], [items, effectiveAdvancedExpanded]);
  const disabledFlags = visibleItems.map((item) => !!item.projectRequired && !hasProject);

  // The roving tab stop: exactly one item is `tabIndex={0}` at a time, every
  // other is `tabIndex={-1}`, so Tab enters/exits the whole nav as a single
  // stop instead of nine. It follows two things, in this order: whichever
  // item last *received DOM focus* (onFocus below, or arrow-key movement),
  // and -- whenever the workspace itself changes -- the newly active item.
  //
  // M9 (Phase 4 review): it used to seed from `activeView` and then never
  // resync, which contradicted its own comment. Seeding from the active item
  // asserts "the tab stop is the current workspace"; ⌘1-9, the palette's "Go
  // to ..." commands and every other `app.setView` caller then moved the
  // active item without moving the stop, so tabbing into the sidebar after
  // ⌘3 landed on Command center while Architecture was the workspace on
  // screen. Either half is defensible alone; the mix was not. This picks
  // "follow activeView", because that is what the seed already claimed, and
  // because a keyboard user's own arrow-key movement within the nav still
  // wins for as long as the workspace doesn't change under them.
  const [rovingIndex, setRovingIndex] = useState<number>(() => {
    const activeIndex = visibleItems.findIndex((item) => item.id === activeView);
    return activeIndex === -1 ? 0 : activeIndex;
  });
  useEffect(() => {
    const activeIndex = visibleItems.findIndex((item) => item.id === activeView);
    if (activeIndex !== -1) setRovingIndex(activeIndex);
  }, [visibleItems, activeView]);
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

  const renderDestination = (item: NavDescriptor) => {
    const index = visibleItems.findIndex((visible) => visible.id === item.id);
    const disabled = disabledFlags[index];
    return (
      <button
        key={item.id}
        ref={(el) => { itemRefs.current[index] = el; }}
        className={`nav-item ${activeView === item.id ? "active" : ""}`}
        aria-current={activeView === item.id ? "page" : undefined}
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
        title={disabled ? "Open a project to use this workspace" : collapsed ? item.label : undefined}
      >
        <span className="nav-item-icon"><NavIcon view={item.id} /></span>
        <span className={collapsed ? "sr-only" : "nav-item-label"}>{item.label}</span>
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
        {item.id === "continuousAssurance" && pendingAssurance > 0 && (
          <span className="nav-alert" title={`${pendingAssurance} continuous assurance finding${pendingAssurance === 1 ? "" : "s"} unresolved`}>
            {pendingAssurance}
          </span>
        )}
      </button>
    );
  };

  const primaryItems = visibleItems.filter((item) => item.group === "primary");
  const advancedItems = visibleItems.filter((item) => item.group === "advanced");
  const utilityItems = visibleItems.filter((item) => item.group === "utility");

  return (
    <nav className="nav" aria-label="Workspace navigation">
      <div className="nav-workspaces">
        {!collapsed && <div className="nav-section-label">Workspace</div>}
        {primaryItems.map(renderDestination)}
        <button
          type="button"
          className="nav-disclosure"
          aria-expanded={effectiveAdvancedExpanded}
          aria-controls="advanced-workspaces"
          onClick={onToggleAdvanced}
          title={collapsed ? "Advanced" : undefined}
        >
          <span className="nav-item-icon">
            {effectiveAdvancedExpanded ? <IconChevronDown size={18} /> : <IconChevronRight size={18} />}
          </span>
          <span className={collapsed ? "sr-only" : "nav-item-label"}>Advanced</span>
        </button>
        <div id="advanced-workspaces" className="nav-advanced" hidden={!effectiveAdvancedExpanded}>
          {advancedItems.map(renderDestination)}
        </div>
      </div>
      <div className="nav-utility">
        {utilityItems.map(renderDestination)}
      </div>
    </nav>
  );
}

// Screen-reader-only companion to the visible save-status pill in Shell()'s
// status bar: a live region only announces *changes* to content already in the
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

export function WorkspaceStatusBar({ saveState, providerLabel, density, onToggleDensity, onOpenSettings }: {
  saveState: SaveState;
  providerLabel: string;
  density: DensityPreference;
  onToggleDensity: () => void;
  onOpenSettings: () => void;
}) {
  const densityLabel = density === "compact" ? "Compact" : "Comfortable";
  const densityAction = `Switch to ${density === "compact" ? "comfortable" : "compact"} density`;
  return (
    <footer className="workspace-statusbar" aria-label="Workspace status">
      <div className="workspace-save-status">
        <SaveIndicator saveState={saveState} />
        {saveState === "idle" && <span>Local workspace</span>}
      </div>
      <button type="button" className="workspace-status-action workspace-status-density" title={densityAction}
        aria-label={`${densityLabel} density. ${densityAction}`} onClick={onToggleDensity}>{densityLabel}</button>
      <button type="button" className="workspace-status-action workspace-status-provider" title={`${providerLabel} · Open provider settings`}
        aria-label={`${providerLabel}. Open provider settings`} onClick={onOpenSettings}>
        <IconBrain size={14} aria-hidden="true" /><span>{providerLabel}</span>
      </button>
      <span className="workspace-status-product">oxTARA v{version}</span>
    </footer>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const mainRef = useRef<HTMLElement | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [advancedExpanded, setAdvancedExpanded] = useState(readAdvancedNavExpanded);
  // Armed by the shortcut listener below when a ⌘-digit resolves a workspace
  // other than the one on screen; consumed by the effect that follows it.
  const focusMainOnViewChangeRef = useRef(false);
  const lastFocusedElementRef = useRef<HTMLElement | null>(null);

  // The global keyboard shortcut listener (Task 7: ⌘S/⌘Z/⌘⇧Z/⌘1-9/⌘\\/?/⌘K/⌘F)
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
    function onFocusIn(event: FocusEvent) {
      if (event.target instanceof HTMLElement) lastFocusedElementRef.current = event.target;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        appRef.current.closeOverlay();
        return;
      }
      const id = dispatchShellShortcut(event, platform, appRef.current);
      if (!id) return;
      // I2 (Phase 4 review): a ⌘-digit that actually lands on a *different*
      // workspace unmounts whatever held focus, dropping it to <body> -- the
      // next Tab then restarts at the skip link, from the top of the shell.
      // Arming this here (rather than moving focus unconditionally on every
      // view change) is what keeps a *click* on a sidebar item leaving focus
      // on the button the user just clicked, where the roving nav needs it.
      // `navTargetForShortcut` is the same pure function `runShortcut` itself
      // calls to resolve the target, not a second copy of that mapping, so
      // this cannot arm for a shortcut that turns out to do nothing (a
      // project-required workspace with no project open resolves to
      // undefined and gets a toast instead) or for one landing on the
      // workspace already on screen -- where `setView` bails out, no effect
      // re-runs, and a flag left armed would later steal focus from an
      // unrelated click.
      const { current: project, view } = appRef.current;
      const navTarget = navTargetForShortcut(id, !!project);
      if (navTarget && navTarget !== view) focusMainOnViewChangeRef.current = true;
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  // The other half of I2: consume the flag armed above once the new view has
  // actually rendered, so focus lands inside the workspace the user just
  // switched to instead of on <body>. `mainRef` is the very same
  // programmatically-focusable `<main tabIndex={-1}>` target the skip link
  // already moves focus to, reused rather than re-invented.
  //
  // Deliberately NOT the overlay's own focus-restore path: a separate change
  // in this phase adds a `restoreFocus` port to store.tsx for returning focus
  // to whatever the palette/search/shortcut sheet was opened from. That is a
  // different question (where focus goes when an overlay *closes*) from this
  // one (where focus goes when a keyboard shortcut replaces the entire view),
  // and the two never fire for the same keystroke -- ⌘K/⌘F/? open overlays
  // and resolve no nav target, ⌘1-9 resolve a nav target and open nothing.
  useEffect(() => {
    if (!focusMainOnViewChangeRef.current) return;
    focusMainOnViewChangeRef.current = false;
    mainRef.current?.focus();
  }, [app.view]);

  // Opening a project or following an in-page action can remove the focused
  // control without using a shell shortcut. Keep a surviving sidebar button
  // or newly focused editor alone; recover only a focus target that vanished.
  useEffect(() => {
    const previous = lastFocusedElementRef.current;
    if (previous && !previous.isConnected && document.activeElement === document.body) mainRef.current?.focus();
  }, [app.view]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ADVANCED_NAV_EXPANDED_KEY, String(advancedExpanded));
    } catch {
      // Hardened webviews can block storage. The disclosure still works for
      // this session because React state remains the source of truth.
    }
  }, [advancedExpanded]);

  // `app` itself is a fresh object every AppProvider render (store.tsx), so
  // the memo keys below destructure it once and key on the stable fields.
  const { current: project, feasibilityMethod } = app;
  const hasProject = !!project;
  // Shell subscribes to the whole store, so every keystroke re-renders it —
  // memoize the full items→assets→threats→attackPaths walks exactly as the
  // views do (TARAView.tsx), keyed on the project reference + primitive args.
  const readiness = useMemo(() => (project ? projectReadiness(project, feasibilityMethod) : null), [project, feasibilityMethod]);
  const decisions = useMemo(() => project ? treatmentSummary(project, feasibilityMethod) : null, [project, feasibilityMethod]);
  const summary = useMemo(() => (project ? summarizeProject(project, feasibilityMethod) : null), [project, feasibilityMethod]);
  const pendingSafety = useMemo(() => (project ? safetySummary(project).pendingCount : 0), [project]);
  const pendingEvidence = useMemo(() => project?.aiEvidence?.filter((record) => record.decision.status === "pending").length ?? 0, [project?.aiEvidence]);
  const pendingAssurance = useMemo(() => project?.continuousAssurance?.monitorFindings?.filter((finding) => finding.status !== "resolved").length ?? 0, [project?.continuousAssurance?.monitorFindings]);
  const priorityRisks = (summary?.riskCounts[5] ?? 0) + (summary?.riskCounts[4] ?? 0);
  const selectedProvider = activeProvider(app.settings);
  const providerStatusLabel = selectedProvider.protocol === "offline"
    ? "Offline intelligence"
    : `${selectedProvider.name} · ${protocolLabel(selectedProvider.protocol)}`;

  const viewTitle = NAV.find((item) => item.id === app.view)!.label;

  const toggleSidebar = () => {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // Storage can be unavailable in hardened webviews. The control still
        // works for the current session when persistence is blocked.
      }
      return next;
    });
  };

  const toggleAdvanced = () => {
    if (sidebarCollapsed) {
      setSidebarCollapsed(false);
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "false");
      } catch {
        // Keep the expanded state in memory when persistence is blocked.
      }
      setAdvancedExpanded(true);
      return;
    }
    setAdvancedExpanded((current) => !current);
  };

  return (
    <>
      {/* First focusable element in the DOM (Spec §4.5): lets a keyboard user
          jump straight past the brand block and nine-item nav instead of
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
        <aside
          id="app-sidebar"
          className={`sidebar ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
          aria-label="Application sidebar"
        >
          <div className="sidebar-header">
            <div className="brand" title={sidebarCollapsed ? "oxTARA — Security workbench" : undefined}>
              <div className="brand-logo"><IconOxTaraMark size={24} /></div>
              <div className="brand-copy">
                <div className="brand-name">oxTARA</div>
              </div>
            </div>
          </div>

          {!sidebarCollapsed && app.current && readiness && (
            <button className="sidebar-project" onClick={() => app.setView("tara")}>
              <div className="sidebar-project-head">
                <span>Active analysis</span>
                <b>{readiness.score}%</b>
              </div>
              <div className="sidebar-project-name">{app.current.name}</div>
              <div className="progress-track"><span style={{ width: `${readiness.score}%` }} /></div>
              <div className="sidebar-project-foot">
                {decisions && decisions.required > decisions.decided ? (
                  <><IconWarning size={12} /> {decisions.required - decisions.decided} decisions needed</>
                ) : readiness.openTreatmentCount > 0 ? (
                  <><IconWarning size={12} /> {readiness.openTreatmentCount} control coverage gap{readiness.openTreatmentCount === 1 ? "" : "s"}</>
                ) : (
                  <><IconShield size={12} /> Analysis checks completed</>
                )}
              </div>
            </button>
          )}

          <SidebarNav
            items={NAV}
            activeView={app.view}
            hasProject={hasProject}
            onSelect={app.setView}
            priorityRisks={priorityRisks}
            pendingEvidence={pendingEvidence}
            pendingSafety={pendingSafety}
            pendingAssurance={pendingAssurance}
            advancedExpanded={advancedExpanded}
            onToggleAdvanced={toggleAdvanced}
            collapsed={sidebarCollapsed}
          />
        </aside>

        <div className="main">
          <header className="topbar">
            <button
              type="button"
              className="icon-btn sidebar-toggle"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-controls="app-sidebar"
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleSidebar}
            >
              <IconSidebar size={18} weight="bold" mirrored={sidebarCollapsed} />
            </button>
            {app.current && app.view !== "dashboard" && (
              <button className="icon-btn" title="Close project and return Home" aria-label="Close project and return Home" onClick={app.closeProject}>
                <IconArrowLeft size={17} />
              </button>
            )}
            <div className="topbar-heading">
              {/* The third part of I2 (Phase 4 review): a workspace switch
                  announced nothing at all. The perverse result was that a
                  ⌘-digit that FAILED was announced (runShortcut toasts, and
                  ToastHost is a correct polite region) while one that
                  succeeded was silent. This is the visible title itself made
                  a polite live region, rather than a second sr-only copy of
                  the same string next to it: the region is then present in
                  the DOM from first paint (a region and its first content
                  arriving in the same commit announces nothing -- the
                  subtlety SaveIndicator below documents), its content changes
                  on every view change from any source (⌘1-9, the palette's
                  "Go to ..." commands, a sidebar click), and the workspace
                  name is not duplicated in the accessibility tree. */}
              <span className="topbar-title" aria-live="polite" aria-atomic="true">{viewTitle}</span>
              {app.current && app.view !== "dashboard" && <span className="topbar-project">{app.current.name}</span>}
            </div>
            <div className="topbar-spacer" />
            <WorkbenchTools hasProject={!!app.current} platform={detectPlatform()} onOpen={app.openOverlay} />
            <AppearanceControls compact />
            {app.saveState === "error" && <span className="header-save-error"><IconWarning size={15} />Save failed</span>}
            {app.view === "tara" && (
              <button
                className={`btn btn-sm ${app.assistantOpen ? "btn-accent" : "btn-subtle"}`}
                onClick={() => app.setAssistantOpen(!app.assistantOpen)}
              >
                <IconSparkle size={15} /> {app.assistantOpen ? "Hide copilot" : "Ask TARA copilot"}
              </button>
            )}
          </header>
          {app.current?.trainingExample && app.view !== "dashboard" && (
            <TrainingWalkthrough key={`${app.current.id}:${app.current.trainingExample.version}`} project={app.current}
              onOpen={(step) => {
                app.setPendingSelection(step.target);
                app.setView(step.view);
              }} />
          )}
          <main
            id="main-content"
            ref={mainRef}
            tabIndex={-1}
            className={`view-content ${app.view === "tara" ? "view-content-tara" : ""} ${app.view === "safety" ? "view-content-safety" : ""} ${app.view === "assurance" ? "view-content-assurance" : ""} ${app.view === "architecture" ? "view-content-architecture" : ""}`}
          >
            {children}
          </main>
          <WorkspaceStatusBar saveState={app.saveState} providerLabel={providerStatusLabel} density={app.density}
            onToggleDensity={() => app.setDensity(app.density === "compact" ? "comfortable" : "compact")}
            onOpenSettings={() => app.setView("settings")} />
        </div>
      </div>
    </>
  );
}
