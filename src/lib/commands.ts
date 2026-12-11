// Command palette registry (⌘K). `baseCommands` builds the static base set --
// see spec §4.1 -- from the live app context. CommandPalette.tsx fuzzy-ranks
// this list against the query and renders it. This file does touch the DOM
// in two places: `report:print` dispatches a `window` event (see
// PRINT_REPORT_EVENT below) and the JSON/Markdown export commands route
// through src/lib/file-exchange.ts (native save dialog under Tauri, a
// browser download otherwise).
//
// `AppContext` is deliberately not a hand-duplicated interface: it's inferred
// from `useApp`'s own return type, so this file can never drift from the real
// shape of the store's context without a type error, and never needs to touch
// store.tsx to get it (store.tsx already exports `useApp`; that's enough).
import { persistenceErrorMessage } from "./store-helpers";
import type { ToastAction, useApp, View } from "./store-context";
import { newAsset, newAttackPath, newDamage, newThreat } from "./engine";
import { reportMarkdown, reportStudioState } from "./reporting";
import { slugify } from "./download";
import { saveTextFile } from "./file-exchange";
import { exportProjectFlow, importProjectFlow } from "./project-exchange";
import { NAV, type NavDescriptor } from "./nav";
import { isNativeUndoTarget, isShortcutEditingTarget, type Platform, type ShortcutId } from "./shortcuts";
import type { Project } from "./types";
import { nextTheme } from "./theme";

export type AppContext = ReturnType<typeof useApp>;

export interface Command {
  id: string;
  label: string;
  group: string;
  searchTerms?: string;
  run(): void;
  enabled?(): boolean;
}

// `NAV` is the single shared descriptor list -- Shell.tsx's sidebar and this
// file's "Go to ..." commands both build from it, so a label or a
// project-required flag can no longer diverge between the two by accident
// (see src/lib/nav.ts's header comment for the bug that motivated this).
function navCommand(app: AppContext, item: NavDescriptor): Command {
  const cmd: Command = {
    id: `nav:${item.id}`,
    label: `Go to ${item.label}`,
    searchTerms: item.searchTerms,
    group: "Navigate",
    run: () => app.setView(item.id),
  };
  if (item.projectRequired) cmd.enabled = () => !!app.current;
  return cmd;
}

// ---------------------------------------------------------------------------
// Keyboard shortcut dispatch (Task 7) -- Shell.tsx owns the single global
// `keydown` listener and matchShortcut() (shortcuts.ts) turns a raw event
// into a ShortcutId, but neither of those files is a place that can be
// exercised without a real DOM (there is none under vitest's "node"
// environment -- see store.test.ts's header comment). Every piece of logic
// past "which id fired" lives here instead, as plain functions over a
// stubbable AppContext, so it's pinned the same way the rest of this file
// already is (see commands.test.ts's stubApp()).
// ---------------------------------------------------------------------------

/**
 * "mac" if the runtime's own navigator identifies as one, "other" for
 * Windows/Linux -- matchShortcut's Cmd-vs-Ctrl branch keys off exactly this.
 * Takes an optional nav-shaped object (only the two fields read) so a test
 * can pin the result without a real `navigator` global to depend on, the
 * same reason shortcuts.ts's `isTextEntryTarget` duck-types its DOM target
 * instead of using `instanceof`. With no argument and no `navigator` at all
 * (there isn't one under vitest), falls back to "other" -- never throws.
 */
export function detectPlatform(nav?: { platform?: string; userAgent?: string }): Platform {
  const source = nav ?? (typeof navigator === "undefined" ? {} : navigator);
  const signal = `${source.platform ?? ""} ${source.userAgent ?? ""}`;
  return /Mac|iPhone|iPad|iPod/.test(signal) ? "mac" : "other";
}

/** Toast suffix telling the engineer how to undo an immediate delete. */
export function undoHint(platform: Platform = detectPlatform()): string {
  return platform === "mac" ? "Press ⌘Z to undo" : "Press Ctrl+Z to undo";
}

/**
 * The "Undo" button on a delete toast. Call it right AFTER the delete: it
 * records which history entry is on top then. The button undoes only if that
 * entry is still on top; if anything was pushed or undone since, it says so
 * instead of reverting some other change. (A label check would not be enough:
 * two deletes of the same kind carry the same label.) Otherwise it behaves
 * exactly like the undo shortcut, including the "Undo: <label>" toast.
 */
export function undoDeleteAction(app: AppContext): ToastAction {
  const mark = app.undoMark();
  return {
    label: "Undo",
    run: () => {
      if (mark === undefined || app.undoMark() !== mark) {
        app.toast("Other changes were made since this delete, so it can no longer be undone from here.", "info");
        return;
      }
      runShortcut("undo", app);
    },
  };
}

// Every "view<N>" member of ShortcutId -- computed from the type itself
// (not hand-listed) purely so the exhaustiveness guard just below has
// something to check the hand-written VIEW_SHORTCUT_IDS array against.
type ViewShortcutId = Extract<ShortcutId, `view${number}`>;

// view1..view9 followed by view0, in NAV's own declaration order -- see shortcuts.ts's header
// comment on DEFS, which documents ⌘1..⌘8 as following exactly this order.
// `as const satisfies readonly ShortcutId[]` -- deliberately NOT an explicit
// `: readonly ShortcutId[]` annotation -- so the array's own inferred type
// stays the narrow literal tuple of exactly what's listed. An explicit
// widening annotation here would make the completeness guard right below
// vacuously true no matter what's actually in the array (`Exclude<X,
// ShortcutId>` is `never` for any `X` that's itself a subset of
// `ShortcutId`) -- see nav.ts's own header comment on `AllViewsInNav` for
// the identical trap, already caught there once; `satisfies` still checks
// every listed string really is a ShortcutId, same as the plain annotation
// did.
const VIEW_SHORTCUT_IDS = [
  "view1", "view2", "view3", "view4", "view5", "view6", "view7", "view8", "view9", "view0",
] as const satisfies readonly ShortcutId[];

// M1 (Task 7 review): a ViewShortcutId missing from VIEW_SHORTCUT_IDS above
// is a type error here, not a silent gap -- the same "loud failure"
// contract nav.ts's AllViewsInNav and store.tsx's AllViewsListed already
// use for their own hand-written lists. Without this, a future `view9`
// added to ShortcutId (and to NAV) would compile cleanly here and simply
// never resolve to a View.
type AllViewShortcutIdsListed = Exclude<ViewShortcutId, typeof VIEW_SHORTCUT_IDS[number]> extends never ? true : never;
const _allViewShortcutIdsListed: AllViewShortcutIdsListed = true;
void _allViewShortcutIdsListed;

/**
 * The `View` a workspace-switch shortcut (`view1`..`view8`) targets, via
 * NAV -- the single shared list Shell.tsx's sidebar and this file's own
 * "Go to ..." commands above already build from, so ⌘-digit navigation
 * can't drift onto a different label/order than either of those (see
 * nav.ts's header comment for the bug two independent copies of this data
 * once caused). Returns undefined for a non-view id, or for a
 * project-required workspace while no project is open -- the same gate the
 * sidebar's disabled nav-item and this file's own `navCommand` `enabled`
 * check already apply, so a shortcut can't jump the app somewhere its own
 * UI simultaneously shows as unreachable.
 */
export function navTargetForShortcut(id: ShortcutId, hasProject: boolean): View | undefined {
  // Widened to `readonly string[]` only for this lookup: VIEW_SHORTCUT_IDS'
  // own type is deliberately the narrow literal tuple above (that's what
  // makes its completeness guard mean anything), but `id` here is the full
  // ShortcutId union -- most calls into this function are for a non-view
  // id, which this simply won't find (`-1`, same as before).
  const index = (VIEW_SHORTCUT_IDS as readonly string[]).indexOf(id);
  if (index === -1) return undefined;
  const item = NAV[index];
  if (!item) return undefined;
  if (item.projectRequired && !hasProject) return undefined;
  return item.id;
}

/**
 * True for `undo`/`redo` while focus sits on a target that has its own native
 * undo stack, and for global search over any editing control. The ⌘Z/⌘⇧Z rule
 * from spec §4.2 says the browser's native
 * undo owns that field's own history first, and app-level undo takes over
 * only once that's exhausted. There is no reliable, cross-engine
 * (WebKit/WebView2/WebKitGTK) way to ask "is the field's native undo history
 * exhausted yet" -- see the Task 7 report for what was actually checked
 * versus assumed. The honest fallback implemented here is the one the brief
 * calls for: while such a field has focus, it owns ⌘Z/⌘⇧Z entirely, so
 * Shell.tsx's listener must skip `preventDefault` and app-level undo/redo
 * for it completely rather than guess wrong and eat a keystroke.
 *
 * `isNativeUndoTarget`, NOT `isTextEntryTarget` (Phase 4 review, I1). The
 * two differ on exactly one tag: <select>. It belongs to the bare-`?` rule
 * (type-ahead consumes printable keys) and not to this one, because no
 * engine gives a <select> an undo stack -- so deferring to it meant ⌘Z
 * reverted nothing, prevented nothing, and reached nobody, precisely while
 * focus sat on the impact/feasibility dropdown whose value the user was
 * trying to take back. Every other shortcut is unaffected -- including bare
 * `?`, which matchShortcut itself still suppresses over a <select> for that
 * unrelated type-ahead reason. Mod+F is the separate exception: inputs,
 * textareas, selects, contenteditable regions and ARIA textbox/combobox
 * widgets keep their native find/editing behavior and do not open Shell search.
 */
export function shouldSkipForTextEntry(id: ShortcutId, target: EventTarget | null): boolean {
  if (id === "search") return isShortcutEditingTarget(target);
  return (id === "undo" || id === "redo") && isNativeUndoTarget(target);
}

/**
 * What a matched `ShortcutId` actually does. Kept separate from Shell.tsx's
 * listener (which only matches, gates on shouldSkipForTextEntry, calls
 * preventDefault, and hands off here) so the mapping itself is directly
 * testable against a stub AppContext.
 *
 * M1 (Task 7 review): deliberately no `default:` case. Every non-view id has
 * its own case above and returns, so TypeScript narrows `id` after the
 * switch to exactly the remaining members of ShortcutId -- assigning that to
 * `ViewShortcutId` below is a compile error, not a silent no-op at runtime,
 * the moment any ShortcutId (view or otherwise) exists that isn't handled by
 * a case above and isn't a recognized workspace id. The previous `default:`
 * catch-all had no such check: any unrecognized id -- current or future --
 * silently fell into navTargetForShortcut, which returns undefined for a
 * non-view id, and the shortcut simply did nothing.
 *
 * Shell.tsx calls `preventDefault` unconditionally the moment `matchShortcut`
 * resolves an id -- these are keys the app has claimed everywhere (⌘1-9, ⌘S,
 * ⌘\, ...), so letting one fall through to the webview's own handling when it
 * can't act (a raw ⌘S can prompt a native "Save Page" dialog in some webview
 * embeddings) would be worse than a no-op, and inconsistent besides -- the
 * same key would sometimes be the app's and sometimes not. That still leaves
 * three cases where the key is eaten and nothing else happens: a
 * project-required view shortcut with no project open, ⌘S with no project
 * open, and ⌘\ outside the TARA workspace (`assistantOpen` would flip with no
 * visible effect anywhere else, then surprise the engineer with the assistant
 * already open -- or closed -- next time they do visit TARA). Every one of
 * those is a real "I pressed a real shortcut and nothing happened" moment, so
 * each gets a toast saying why, in place of the action it couldn't take.
 */
export function runShortcut(id: ShortcutId, app: AppContext): void {
  switch (id) {
    case "palette":
    case "search":
    case "shortcuts":
      app.openOverlay(id);
      return;
    case "save":
      if (!app.current) { app.toast("Open a project before saving", "info"); return; }
      void app.saveNow();
      return;
    case "undo": {
      const label = app.undo();
      if (label) app.toast(`Undo: ${label}`, "info");
      return;
    }
    case "redo": {
      const label = app.redo();
      if (label) app.toast(`Redo: ${label}`, "info");
      return;
    }
    case "assistant":
      if (app.view !== "tara") { app.toast("Switch to the TARA workspace to use the AI assistant", "info"); return; }
      app.setAssistantOpen(!app.assistantOpen);
      return;
  }
  const view: ViewShortcutId = id;
  const target = navTargetForShortcut(view, !!app.current);
  if (target) { app.setView(target); return; }
  // The only way navTargetForShortcut returns undefined for a real view id:
  // that workspace requires a project and none is open (see its own doc).
  // Same index lookup navTargetForShortcut itself uses -- `view` (e.g.
  // "view3") is the ShortcutId, not the NAV entry's own `id` (e.g.
  // "architecture"), so this can't be a plain `NAV.find(entry => entry.id === view)`.
  const item = NAV[(VIEW_SHORTCUT_IDS as readonly string[]).indexOf(view)];
  app.toast(item ? `Open a project to use ${item.label}` : "Open a project first", "info");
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

// Mirrors Reports.tsx's exportText. The JSON branch delegates to
// project-exchange.ts's exportProjectFlow -- the same flow the dashboard and
// Report Studio call -- so all three write the same project package the same
// way and can't drift on filename/content shape. The Markdown branch keeps
// its own filename/content shape and the same save-dialog path, via
// file-exchange.ts's saveTextFile.
async function exportProject(app: AppContext, project: Project, kind: "markdown" | "json"): Promise<void> {
  if (kind === "json") {
    await exportProjectFlow(app, project);
    return;
  }
  const method = app.feasibilityMethod;
  const base = slugify(project.name);
  const filename = `${base}-TARA-R${reportStudioState(project).revision}.md`;
  const content = reportMarkdown(project, method);
  try {
    const written = await saveTextFile(filename, content, kind, "Markdown");
    if (written) app.toast("Report exported", "success");
  } catch (error) {
    app.toast(persistenceErrorMessage("Report export failed", error), "error");
  }
}

/**
 * `report:print` dispatches this on `window` instead of calling
 * `window.print()` itself. `.report-print-root` (report.css's print stylesheet
 * target) is only ever rendered by ReportDocument, which Reports.tsx mounts
 * only while its own local `mode` state is "studio" -- and that state lives
 * in Reports.tsx, not the store (deliberately: another change is in flight on
 * store.tsx during this task, so lifting `mode` there is out of scope). If
 * the user is already on Reports in matrix/evidence mode, `app.setView` is a
 * no-op, Reports never remounts, and a bare `window.print()` here would print
 * a page with everything `visibility: hidden`. Reports.tsx listens for this
 * event and hands it to its own `printReport`, which already knows how to
 * force `mode` back to "studio" first -- so this file still doesn't
 * reimplement that decision, it just asks the one place that owns it to run.
 */
export const PRINT_REPORT_EVENT = "tara:print-report";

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
  const commands: Command[] = NAV.map((item) => navCommand(app, item));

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
    id: "project:import",
    label: "Import project…",
    group: "Project",
    run: () => { void importProjectFlow(app); },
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
      }, "Add asset");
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
      }, "Add damage scenario");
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
      }, "Add threat scenario");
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
      }, "Add attack path");
      app.setView("tara");
      app.toast("Attack path added", "success");
    },
  });

  commands.push({
    id: "pref:theme",
    label: "Toggle theme",
    group: "Preferences",
    run: () => {
      app.setTheme(nextTheme(app.theme));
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
    // The assistant panel only renders inside TARAView, and its toolbar toggle
    // (Shell.tsx) is only rendered on that view too -- gate this the same way
    // runShortcut's own "assistant" case now does (see its doc comment): flipping
    // assistantOpen from anywhere else has zero visible effect now and silently
    // arms (or disarms) the panel for whenever TARA is next opened.
    enabled: () => app.view === "tara",
    run: () => { if (app.view === "tara") app.setAssistantOpen(!app.assistantOpen); },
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
      // Deferred so Reports.tsx has mounted (or, if it was already mounted,
      // has re-rendered) by the time the event fires -- see
      // PRINT_REPORT_EVENT's comment for why this doesn't just print here.
      if (typeof window !== "undefined") {
        setTimeout(() => window.dispatchEvent(new Event(PRINT_REPORT_EVENT)), 150);
      }
    },
  });

  commands.push({
    id: "help:shortcuts",
    label: "Keyboard shortcuts",
    group: "Help",
    run: () => {
      // CommandPalette.tsx's runIfEnabled always calls onClose() (==
      // closeOverlay) immediately after run() returns, in the same
      // synchronous handler -- calling app.openOverlay("shortcuts")
      // synchronously here would have its state update overwritten, in the
      // same React batch, by that same-tick closeOverlay() (React only
      // commits the *last* of two same-tick calls to the same setter; see
      // store.tsx's openOverlay/closeOverlay). Deferred one tick past it,
      // the same pattern report:print above already uses to run after the
      // current render pass instead of during it.
      setTimeout(() => app.openOverlay("shortcuts"), 0);
    },
  });

  return commands;
}
