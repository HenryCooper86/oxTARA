// Command palette registry (⌘K). `baseCommands` builds the static base set --
// see spec §4.1 -- from the live app context. CommandPalette.tsx fuzzy-ranks
// this list against the query and renders it; nothing here touches the DOM.
//
// `AppContext` is deliberately not a hand-duplicated interface: it's inferred
// from `useApp`'s own return type, so this file can never drift from the real
// shape of the store's context without a type error, and never needs to touch
// store.tsx to get it (store.tsx already exports `useApp`; that's enough).
import type { useApp, View } from "./store";
import { isTauri, VIEWS } from "./store";
import { newAsset, newAttackPath, newDamage, newThreat, generateReport } from "./engine";
import { reportExport, reportStudioState } from "./reporting";
import type { Project } from "./types";
import type { ThemePreference } from "./theme";

export type AppContext = ReturnType<typeof useApp>;

export interface Command {
  id: string;
  label: string;
  group: string;
  run(): void;
  enabled?(): boolean;
}

// Mirrors Shell.tsx's NAV `projectRequired` flags: the same four workspaces
// (plus Reports) that are unreachable from the sidebar with nothing open are
// unreachable from the palette too, for the same reason -- each renders an
// empty-state or throws reaching for `project.items` with `current` null.
const PROJECT_REQUIRED_VIEWS: ReadonlySet<View> = new Set<View>([
  "tara", "architecture", "safety", "assurance", "reports",
]);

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

function navCommand(app: AppContext, view: View): Command {
  const cmd: Command = {
    id: `nav:${view}`,
    label: `Go to ${VIEW_LABEL[view]}`,
    group: "Navigate",
    run: () => app.setView(view),
  };
  if (PROJECT_REQUIRED_VIEWS.has(view)) cmd.enabled = () => !!app.current;
  return cmd;
}

/** First item that already has at least one asset, and that asset's id. */
function firstAssetLocation(project: Project): { itemId: string; assetId: string } | null {
  for (const item of project.items) {
    if (item.assets.length > 0) return { itemId: item.id, assetId: item.assets[0].id };
  }
  return null;
}

/** First asset that already has at least one threat scenario, and that threat's id. */
function firstThreatLocation(project: Project): { itemId: string; assetId: string; threatId: string } | null {
  for (const item of project.items) {
    for (const asset of item.assets) {
      if (asset.threatScenarios.length > 0) {
        return { itemId: item.id, assetId: asset.id, threatId: asset.threatScenarios[0].id };
      }
    }
  }
  return null;
}

function slugify(name: string): string {
  return name.replace(/[^a-z0-9]+/gi, "-");
}

// Mirrors Reports.tsx's exportText: same Tauri-save-dialog-vs-browser-download
// branch, same filename/content shape (reportStudioState/reportExport/
// generateReport are pure and shared with it), reimplemented here rather than
// imported because that logic is a local closure in Reports.tsx, not an
// exported interface -- see the "don't rewrite interfaces already in place"
// rule; this only *consumes* the exported pure functions Reports.tsx also
// consumes, so the two can't drift on what a report actually contains.
async function exportProject(app: AppContext, project: Project, kind: "markdown" | "json"): Promise<void> {
  const method = app.feasibilityMethod;
  const studio = reportStudioState(project);
  const base = slugify(project.name);
  const filename = kind === "markdown" ? `${base}-TARA-R${studio.revision}.md` : `${base}-TARA-R${studio.revision}.json`;
  const content = kind === "markdown"
    ? generateReport(project, method)
    : JSON.stringify(reportExport(project, method), null, 2);
  try {
    if (isTauri()) {
      const [{ save }, { invoke }] = await Promise.all([
        import("@tauri-apps/plugin-dialog"),
        import("@tauri-apps/api/core"),
      ]);
      const path = await save({
        defaultPath: filename,
        filters: [{ name: kind === "markdown" ? "Markdown" : "JSON", extensions: [kind === "markdown" ? "md" : "json"] }],
      });
      if (path) await invoke("write_text_file", { path, content });
    } else {
      const url = URL.createObjectURL(new Blob([content], { type: kind === "markdown" ? "text/markdown" : "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
    app.toast(`${kind === "markdown" ? "Report" : "Project package"} exported`, "success");
  } catch (error) {
    app.toast(`Export failed: ${String(error)}`, "error");
  }
}

const THEME_CYCLE: readonly ThemePreference[] = ["light", "dark", "system"];

/**
 * The palette's base command set -- spec §4.1: navigate to each workspace;
 * create, open (fuzzy over project names, via one command per project) and
 * close a project; add asset/damage scenario/threat scenario/attack path;
 * toggle theme/density/assistant; export JSON/Markdown; print; open settings
 * (folded into the navigate set below, since settings is itself a `View`).
 *
 * Every command that reads or writes `app.current` is project-scoped and
 * carries `enabled`, gated at minimum on a project being open -- some (add
 * asset/damage/threat/path) are gated further, on the specific piece of the
 * hierarchy they'd attach to already existing, since e.g. "add a damage
 * scenario" has nowhere to attach one without an asset yet. `run()` still
 * checks defensively (never assumes `enabled()` was honored by the caller).
 */
export function baseCommands(app: AppContext): Command[] {
  const commands: Command[] = VIEWS.map((view) => navCommand(app, view));

  commands.push({
    id: "project:create",
    label: "Create project",
    group: "Project",
    run: () => { void app.createProject({ name: "New TARA project", vehicleType: "", description: "" }); },
  });

  for (const meta of app.projects) {
    commands.push({
      id: `project:open:${meta.id}`,
      label: `Open "${meta.name}"`,
      group: "Project",
      run: () => { void app.openProject(meta.id); },
    });
  }

  commands.push({
    id: "project:close",
    label: "Close project",
    group: "Project",
    enabled: () => !!app.current,
    run: () => app.closeProject(),
  });

  commands.push({
    id: "add:asset",
    label: "Add asset",
    group: "Add",
    enabled: () => !!app.current && app.current.items.length > 0,
    run: () => {
      const project = app.current;
      const itemId = project?.items[0]?.id;
      if (!project || !itemId) return;
      app.mutateProject((p) => {
        p.items.find((item) => item.id === itemId)?.assets.push(newAsset());
      });
      app.setView("tara");
      app.toast("Asset added", "success");
    },
  });

  commands.push({
    id: "add:damage",
    label: "Add damage scenario",
    group: "Add",
    enabled: () => !!app.current && firstAssetLocation(app.current) !== null,
    run: () => {
      const project = app.current;
      const location = project && firstAssetLocation(project);
      if (!project || !location) return;
      app.mutateProject((p) => {
        const asset = p.items.find((item) => item.id === location.itemId)?.assets.find((a) => a.id === location.assetId);
        asset?.damageScenarios.push(newDamage());
      });
      app.setView("tara");
      app.toast("Damage scenario added", "success");
    },
  });

  commands.push({
    id: "add:threat",
    label: "Add threat scenario",
    group: "Add",
    enabled: () => !!app.current && firstAssetLocation(app.current) !== null,
    run: () => {
      const project = app.current;
      const location = project && firstAssetLocation(project);
      if (!project || !location) return;
      app.mutateProject((p) => {
        const asset = p.items.find((item) => item.id === location.itemId)?.assets.find((a) => a.id === location.assetId);
        asset?.threatScenarios.push(newThreat());
      });
      app.setView("tara");
      app.toast("Threat scenario added", "success");
    },
  });

  commands.push({
    id: "add:attack-path",
    label: "Add attack path",
    group: "Add",
    enabled: () => !!app.current && firstThreatLocation(app.current) !== null,
    run: () => {
      const project = app.current;
      const location = project && firstThreatLocation(project);
      if (!project || !location) return;
      app.mutateProject((p) => {
        const threat = p.items
          .find((item) => item.id === location.itemId)
          ?.assets.find((a) => a.id === location.assetId)
          ?.threatScenarios.find((t) => t.id === location.threatId);
        threat?.attackPaths.push(newAttackPath());
      });
      app.setView("tara");
      app.toast("Attack path added", "success");
    },
  });

  commands.push({
    id: "pref:theme",
    label: "Toggle theme",
    group: "Preferences",
    run: () => {
      const next = THEME_CYCLE[(THEME_CYCLE.indexOf(app.theme) + 1) % THEME_CYCLE.length];
      app.setTheme(next);
    },
  });

  commands.push({
    id: "pref:density",
    label: "Toggle density",
    group: "Preferences",
    run: () => app.setDensity(app.density === "compact" ? "comfortable" : "compact"),
  });

  commands.push({
    id: "pref:assistant",
    label: app.assistantOpen ? "Hide AI assistant" : "Show AI assistant",
    group: "Preferences",
    run: () => app.setAssistantOpen(!app.assistantOpen),
  });

  commands.push({
    id: "report:export-json",
    label: "Export project as JSON",
    group: "Report",
    enabled: () => !!app.current,
    run: () => { if (app.current) void exportProject(app, app.current, "json"); },
  });

  commands.push({
    id: "report:export-markdown",
    label: "Export report as Markdown",
    group: "Report",
    enabled: () => !!app.current,
    run: () => { if (app.current) void exportProject(app, app.current, "markdown"); },
  });

  commands.push({
    id: "report:print",
    label: "Print the report",
    group: "Report",
    enabled: () => !!app.current,
    run: () => {
      app.setView("reports");
      if (typeof window !== "undefined") setTimeout(() => window.print(), 150);
    },
  });

  return commands;
}
