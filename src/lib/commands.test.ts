// commands.ts + CommandPalette.tsx together, since the palette is what makes
// a Command actually reachable -- a registry test alone can't catch a broken
// wire-up between the two (e.g. an option nobody can select, or an
// `aria-activedescendant` pointing at an id nothing renders).
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  baseCommands,
  detectPlatform,
  undoHint,
  undoDeleteAction,
  navTargetForShortcut,
  runShortcut,
  shouldSkipForTextEntry,
  type AppContext,
  type Command,
} from "./commands";
import { VIEWS } from "./store-context";
import { DEFAULT_AI_SETTINGS } from "./providers";
import { makeProject, makeThreat } from "./__fixtures__/project";
import type { ProjectMeta } from "./types";
import type { ShortcutId } from "./shortcuts";
import { CommandPalette } from "../components/overlay/CommandPalette";
import {
  activeCommand,
  nextActiveId,
  optionId,
  rankedGroups,
  runIfEnabled,
} from "../components/overlay/command-palette-helpers";

// A full, mutable stand-in for AppContext (= ReturnType<typeof useApp>) --
// every field is exercised by at least one command below, so this can't be
// trimmed to a subset without a command's `run`/`enabled` throwing. Setters
// write back onto the same `app` object (not a snapshot) so a command's
// effect is observable afterwards via `app.<field>`, and so a command that
// reads `app.current` after an earlier command's setter ran sees the
// updated value -- exactly how the real store and CommandPalette (which
// rebuilds `baseCommands(app)` fresh on every OverlayHost render) behave.
function stubApp(overrides: Partial<AppContext> = {}): AppContext {
  const app: AppContext = {
    view: "dashboard",
    openSection: () => {},
    setView: (v) => { app.view = v; },
    storedProjectExists: async () => false,
    projects: [], projectListStatus: "ready", projectListWarnings: [], projectRecoveries: [], acknowledgeProjectRecoveries: () => {},
    refreshProjects: async () => {},
    current: null,
    defaultRiskModel: null,
    setDefaultRiskModel: () => {},
    controlLibrary: [],
    saveControlToLibrary: () => false,
    removeControlFromLibrary: () => {},
    clearControlLibrary: () => {},
    openProject: async () => {},
    closeProject: async () => { app.current = null; },
    createProject: async () => makeProject(),
    deleteProject: async () => true,
    listTrashedProjects: async () => ({ entries: [], warnings: [] }),
    restoreTrashedProject: async () => true,
    purgeTrashedProject: async () => true,
    loadProject: async () => null,
    importProject: async () => null,
    updateProject: () => {},
    updateCanvasSavedViews: () => {},
    previewCanvasCommand: (command) => ({
      status: "rejected", command, affectedRefs: [], warnings: [], reason: "Not exercised by command tests.",
    }),
    executeCanvasCommand: (command) => ({
      status: "rejected", command, affectedRefs: [], warnings: [], reason: "Not exercised by command tests.",
    }),
    mutateProject: (mutate) => {
      if (!app.current) return;
      const clone = structuredClone(app.current);
      mutate(clone);
      app.current = clone;
    },
    importTeamApproval: async () => {},
    commitGovernance: () => {},
    commitContinuousAssurance: () => true,
    undo: () => undefined,
    undoMark: () => undefined,
    redo: () => undefined,
    canUndo: false,
    canRedo: false,
    saveNow: async () => {},
    saveState: "idle",
    settings: DEFAULT_AI_SETTINGS,
    updateSettings: () => {},
    saveSettingsNow: async () => true,
    feasibilityMethod: "max",
    setFeasibilityMethod: () => {},
    defaultFeasibilityMethod: "average",
    setDefaultFeasibilityMethod: () => {},
    theme: "system",
    setTheme: (t) => { app.theme = t; },
    density: "comfortable",
    setDensity: (d) => { app.density = d; },
    toasts: [],
    toast: () => {},
    dismissToast: () => {},
    assistantOpen: false,
    setAssistantOpen: (b) => { app.assistantOpen = b; },
    overlay: null,
    openOverlay: () => {},
    closeOverlay: () => {},
    // Not exercised by any command below (nothing in commands.ts reads or
    // writes it -- Task 11's pendingSelection is set by OverlayHost's
    // GlobalSearch result handler, outside this file's scope) -- present
    // only so this stub keeps satisfying AppContext's full shape.
    pendingSelection: null,
    setPendingSelection: (hit) => { app.pendingSelection = hit; },
    consumePendingSelection: () => { const hit = app.pendingSelection; app.pendingSelection = null; return hit; },
  };
  return Object.assign(app, overrides);
}

// The IDs the enablement-gate test below pins directly, rather than
// filtering `baseCommands(...)` for `enabled !== undefined` -- a filter that
// happened to select zero commands would make that test vacuously pass
// (`for (const x of [])` never runs its body), which is exactly the
// "filter-then-assert on a possibly-empty list" failure mode described in
// this task's brief. Naming the ids means each one is independently pinned:
// deleting or un-gating any single one fails this test, not just an empty
// list of them all failing together.
const PROJECT_SCOPED_IDS = [
  "nav:tara", "nav:architecture", "nav:safety", "nav:assurance", "nav:reports",
  "project:close", "add:asset", "add:damage", "add:threat", "add:attack-path",
  "report:export-json", "report:export-markdown", "report:print",
];

function findCommand(commands: Command[], id: string): Command {
  const found = commands.find((c) => c.id === id);
  if (!found) throw new Error(`no command with id "${id}"`);
  return found;
}

describe("baseCommands", () => {
  it("gives every command a unique id, a non-empty label and a group", () => {
    const commands = baseCommands(stubApp());
    expect(commands.length).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (const command of commands) {
      expect(seen.has(command.id)).toBe(false);
      seen.add(command.id);
      expect(command.label.trim().length).toBeGreaterThan(0);
      expect(command.group.trim().length).toBeGreaterThan(0);
    }
  });

  it("has a navigation command for every view in VIEWS -- adding a view to the union and not to VIEWS is a type error, so this loop is exhaustive by construction", () => {
    const commands = baseCommands(stubApp());
    expect(VIEWS.length).toBe(10); // pins the count this test is actually iterating
    for (const view of VIEWS) {
      const nav = findCommand(commands, `nav:${view}`);
      expect(nav.group).toBe("Navigate");
    }
  });

  it("finds the Risk evidence workspace when the user types \"risk\" -- the palette's nav labels must match Shell.tsx's sidebar, not App.tsx's unrelated error-region label set (finding 6)", () => {
    // Regression: the palette's nav labels were a byte-for-byte copy of
    // App.tsx's VIEW_LABEL (error-boundary fallback text), not Shell.tsx's
    // sidebar labels. Shell calls this workspace "Risk evidence"; the old
    // copy called it "Evidence & reports" -- and fuzzyRank is a strict
    // subsequence matcher, so "risk" is not a subsequence of "go to
    // evidence & reports" at all. Typing the one word most likely to be
    // typed for this workspace found nothing.
    const commands = baseCommands(stubApp({ current: makeProject() }));
    const matches = rankedGroups("risk", commands).flatMap((group) => group.commands);
    expect(matches.some((c) => c.id === "nav:reports")).toBe(true);
    expect(findCommand(commands, "nav:reports").label).toBe("Go to Reports");
  });

  it("PROJECT_SCOPED_IDS names at least one command per project-scoped concern this file cares about", () => {
    // Guards the fixture list itself: if baseCommands ever drops one of these
    // ids, this fails here with a clear message instead of the enablement
    // test below silently skipping it via `.find(...) === undefined`.
    const commands = baseCommands(stubApp({ current: makeProject() }));
    for (const id of PROJECT_SCOPED_IDS) expect(commands.some((c) => c.id === id)).toBe(true);
  });

  it("disables every project-scoped command when no project is open -- the bug the brief calls out by name (\"Add asset\" with nothing open)", () => {
    const commands = baseCommands(stubApp({ current: null }));
    for (const id of PROJECT_SCOPED_IDS) {
      const command = findCommand(commands, id);
      expect(typeof command.enabled).toBe("function");
      expect(command.enabled?.()).toBe(false);
    }
  });

  it("enables project-close and the project-scoped nav commands once a project is open, even with nothing in it yet", () => {
    const commands = baseCommands(stubApp({ current: makeProject({ items: [] }) }));
    expect(findCommand(commands, "project:close").enabled?.()).toBe(true);
    expect(findCommand(commands, "nav:tara").enabled?.()).toBe(true);
    expect(findCommand(commands, "report:export-json").enabled?.()).toBe(true);
  });

  it("keeps add-asset disabled with a project but no item, and add-damage/add-threat disabled with an item but no asset", () => {
    const noItems = baseCommands(stubApp({ current: makeProject({ items: [] }) }));
    expect(findCommand(noItems, "add:asset").enabled?.()).toBe(false);

    const project = makeProject();
    project.items[0].assets = []; // an item exists, nothing inside it does
    const noAssets = baseCommands(stubApp({ current: project }));
    expect(findCommand(noAssets, "add:asset").enabled?.()).toBe(true); // an item exists to add into
    expect(findCommand(noAssets, "add:damage").enabled?.()).toBe(false);
    expect(findCommand(noAssets, "add:threat").enabled?.()).toBe(false);
  });

  it("enables add-damage/add-threat once an asset exists, but keeps add-attack-path disabled until a threat scenario does", () => {
    const commands = baseCommands(stubApp({ current: makeProject() })); // fixture: 1 item, 1 asset, no threats
    expect(findCommand(commands, "add:damage").enabled?.()).toBe(true);
    expect(findCommand(commands, "add:threat").enabled?.()).toBe(true);
    expect(findCommand(commands, "add:attack-path").enabled?.()).toBe(false);
  });

  it("enables add-attack-path once a threat scenario exists somewhere in the project", () => {
    const project = makeProject();
    project.items[0].assets[0].threatScenarios.push(makeThreat());
    const commands = baseCommands(stubApp({ current: project }));
    expect(findCommand(commands, "add:attack-path").enabled?.()).toBe(true);
  });

  it("running add:asset appends one asset to the first item and navigates to tara", () => {
    const project = makeProject();
    const before = project.items[0].assets.length;
    const app = stubApp({ current: project });
    findCommand(baseCommands(app), "add:asset").run();
    expect(app.current?.items[0].assets.length).toBe(before + 1);
    expect(app.view).toBe("tara");
  });

  it("running add:attack-path appends to the existing threat, not a new one", () => {
    const project = makeProject();
    project.items[0].assets[0].threatScenarios.push(makeThreat());
    const app = stubApp({ current: project });
    const threatCountBefore = app.current!.items[0].assets[0].threatScenarios.length;
    const pathCountBefore = app.current!.items[0].assets[0].threatScenarios[0].attackPaths.length;
    findCommand(baseCommands(app), "add:attack-path").run();
    expect(app.current?.items[0].assets[0].threatScenarios.length).toBe(threatCountBefore);
    expect(app.current?.items[0].assets[0].threatScenarios[0].attackPaths.length).toBe(pathCountBefore + 1);
  });

  it("running a project-scoped navigation command sets the view", () => {
    const app = stubApp({ current: makeProject(), view: "dashboard" });
    findCommand(baseCommands(app), "nav:architecture").run();
    expect(app.view).toBe("architecture");
  });

  it("running project:close clears the current project", () => {
    const app = stubApp({ current: makeProject() });
    findCommand(baseCommands(app), "project:close").run();
    expect(app.current).toBeNull();
  });

  it("offers Import project… regardless of whether a project is open", () => {
    const closed = findCommand(baseCommands(stubApp({ current: null })), "project:import");
    expect(closed.label).toBe("Import project…");
    expect(closed.enabled?.() ?? true).toBe(true);
    const open = findCommand(baseCommands(stubApp({ current: makeProject() })), "project:import");
    expect(open.enabled?.() ?? true).toBe(true);
  });

  it("creates one open-project command per project, labeled with its name, and running it opens that project by id", () => {
    let openedId: string | null = null;
    const projects: ProjectMeta[] = [
      { id: "p1", name: "Alpha Gateway", updatedAt: "", itemCount: 0, description: "" },
      { id: "p2", name: "Beta Sensor Suite", updatedAt: "", itemCount: 0, description: "" },
    ];
    const app = stubApp({ projects, openProject: async (id) => { openedId = id; } });
    const commands = baseCommands(app);
    const openAlpha = findCommand(commands, "project:open:p1");
    expect(openAlpha.label).toContain("Alpha Gateway");
    const openBeta = findCommand(commands, "project:open:p2");
    expect(openBeta.label).toContain("Beta Sensor Suite");
    openAlpha.run();
    expect(openedId).toBe("p1");
  });

  it("cycles theme dark -> light -> system -> dark using the header's order", () => {
    const app = stubApp({ theme: "dark" });
    const toggle = findCommand(baseCommands(app), "pref:theme");
    for (const expected of ["light", "system", "dark", "light"]) {
      toggle.run();
      expect(app.theme).toBe(expected);
    }
  });

  it("toggles density between comfortable and compact", () => {
    const app = stubApp({ density: "comfortable" });
    const commands = baseCommands(app);
    const toggle = findCommand(commands, "pref:density");
    toggle.run();
    expect(app.density).toBe("compact");
    toggle.run();
    expect(app.density).toBe("comfortable");
  });

  it("labels the assistant toggle by current state and flips it on run, on the TARA workspace", () => {
    const closed = stubApp({ view: "tara", assistantOpen: false });
    expect(findCommand(baseCommands(closed), "pref:assistant").label).toBe("Show AI assistant");
    findCommand(baseCommands(closed), "pref:assistant").run();
    expect(closed.assistantOpen).toBe(true);

    const open = stubApp({ view: "tara", assistantOpen: true });
    expect(findCommand(baseCommands(open), "pref:assistant").label).toBe("Hide AI assistant");
  });

  // The palette is reachable from every view, unlike the toolbar toggle
  // (Shell.tsx, gated on app.view === "tara") -- without this gate, ⌘K -> "Show
  // AI assistant" from any other view would flip assistantOpen with no visible
  // effect anywhere, then surprise the engineer with the panel already open (or
  // closed) next time TARA is opened. Same failure runShortcut's "assistant"
  // case now guards against; this is the palette's own copy of that gate.
  it("disables the assistant toggle outside the TARA workspace, and run() does not flip assistantOpen", () => {
    const app = stubApp({ view: "dashboard", assistantOpen: false });
    const command = findCommand(baseCommands(app), "pref:assistant");
    expect(command.enabled?.()).toBe(false);
    command.run();
    expect(app.assistantOpen).toBe(false);
  });

  it("enables the assistant toggle on the TARA workspace", () => {
    const app = stubApp({ view: "tara", assistantOpen: false });
    expect(findCommand(baseCommands(app), "pref:assistant").enabled?.()).toBe(true);
  });

  // Task 7: mutateProject's second parameter exists specifically so the
  // undo toast can name the action -- add:asset et al. must actually pass
  // it, not just have it available. A stub mutateProject that ignores its
  // second argument (this repo's plain-object AppContext.mutateProject
  // override, unlike the real store.tsx one, has no way to "forget" it
  // structurally) would still catch a caller that never passes one.
  it("labels each add:* command's undo entry with its own action name, not the generic default", () => {
    const cases: Array<{ id: string; label: string }> = [
      { id: "add:asset", label: "Add asset" },
      { id: "add:damage", label: "Add damage scenario" },
      { id: "add:threat", label: "Add threat scenario" },
      { id: "add:attack-path", label: "Add attack path" },
    ];
    for (const { id, label } of cases) {
      const project = makeProject();
      project.items[0].assets[0].threatScenarios.push(makeThreat()); // so add:attack-path is enabled too
      const labels: (string | undefined)[] = [];
      const app = stubApp({
        current: project,
        mutateProject: (mutate, passedLabel) => {
          labels.push(passedLabel);
          if (!app.current) return;
          const clone = structuredClone(app.current);
          mutate(clone);
          app.current = clone;
        },
      });
      findCommand(baseCommands(app), id).run();
      expect(labels).toEqual([label]);
    }
  });

  it("includes a Keyboard shortcuts command, not gated on a project being open", () => {
    const command = findCommand(baseCommands(stubApp({ current: null })), "help:shortcuts");
    expect(command.label).toBe("Keyboard shortcuts");
    expect(command.enabled).toBeUndefined();
  });

  // CommandPalette.tsx's runIfEnabled always calls onClose() (== closeOverlay)
  // immediately after run() returns, in the same synchronous handler -- see
  // this command's own comment in commands.ts. Calling openOverlay
  // synchronously would have that same-tick closeOverlay() win (React only
  // commits the last of two same-tick calls to the same setter), so this
  // pins the deferral directly: not yet called synchronously, called after
  // the deferred tick runs.
  it("defers opening the shortcut sheet past the current tick, so the palette's own onClose can't immediately undo it", () => {
    vi.useFakeTimers();
    try {
      const opened: string[] = [];
      const app = stubApp({ openOverlay: (id) => opened.push(id) });
      findCommand(baseCommands(app), "help:shortcuts").run();
      expect(opened).toEqual([]);
      vi.runAllTimers();
      expect(opened).toEqual(["shortcuts"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("detectPlatform", () => {
  it("identifies a mac from navigator.platform", () => {
    expect(detectPlatform({ platform: "MacIntel" })).toBe("mac");
  });

  it("identifies a mac from userAgent alone when platform is absent", () => {
    expect(detectPlatform({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" })).toBe("mac");
  });

  it("treats Windows as other", () => {
    expect(detectPlatform({ platform: "Win32" })).toBe("other");
  });

  it("treats Linux as other", () => {
    expect(detectPlatform({ platform: "Linux x86_64" })).toBe("other");
  });

  it("falls back to other for an empty/unknown source", () => {
    expect(detectPlatform({})).toBe("other");
  });
});

describe("navTargetForShortcut", () => {
  it("maps view1 (dashboard, not project-required) to its View regardless of whether a project is open", () => {
    expect(navTargetForShortcut("view1", false)).toBe("dashboard");
    expect(navTargetForShortcut("view1", true)).toBe("dashboard");
  });

  it("maps view2 (tara, project-required) to its View only once a project is open", () => {
    expect(navTargetForShortcut("view2", false)).toBeUndefined();
    expect(navTargetForShortcut("view2", true)).toBe("tara");
  });

  it("maps every workspace shortcut id to NAV's own declaration order", () => {
    const ids: ShortcutId[] = ["view1", "view2", "view3", "view4", "view5", "view6", "view7", "view8", "view9", "view0"];
    ids.forEach((id, index) => expect(navTargetForShortcut(id, true)).toBe(VIEWS[index]));
  });

  it("returns undefined for a non-view id", () => {
    expect(navTargetForShortcut("save", true)).toBeUndefined();
    expect(navTargetForShortcut("undo", true)).toBeUndefined();
  });
});

describe("shouldSkipForTextEntry", () => {
  function target(init: { tagName: string; type?: string }): EventTarget {
    return init as unknown as EventTarget;
  }
  const textInput = target({ tagName: "INPUT" });
  const checkbox = target({ tagName: "INPUT", type: "checkbox" });
  const plainDiv = target({ tagName: "DIV" });

  it("skips undo while a text input has focus", () => {
    expect(shouldSkipForTextEntry("undo", textInput)).toBe(true);
  });

  it("skips redo while a text input has focus", () => {
    expect(shouldSkipForTextEntry("redo", textInput)).toBe(true);
  });

  it("does not skip undo outside a text-entry target", () => {
    expect(shouldSkipForTextEntry("undo", plainDiv)).toBe(false);
  });

  it("does not skip undo while a checkbox (not a text field) has focus", () => {
    expect(shouldSkipForTextEntry("undo", checkbox)).toBe(false);
  });

  it("does not skip save or palette over a text input", () => {
    expect(shouldSkipForTextEntry("save", textInput)).toBe(false);
    expect(shouldSkipForTextEntry("palette", textInput)).toBe(false);
  });

  it("leaves global search native over every editing control, including nested roles", () => {
    const nestedTextbox = target({ tagName: "SPAN" }) as EventTarget & { closest?: (selector: string) => object | null };
    nestedTextbox.closest = (selector) => selector.includes('[role="textbox"]') ? {} : null;
    const editable = { tagName: "EM", closest: (selector: string) => selector.includes("[contenteditable]") ? {} : null } as unknown as EventTarget;
    for (const editingTarget of [
      textInput,
      target({ tagName: "TEXTAREA" }),
      target({ tagName: "SELECT" }),
      target({ tagName: "INPUT", type: "checkbox" }),
      editable,
      nestedTextbox,
      { tagName: "DIV", role: "combobox" } as unknown as EventTarget,
    ]) {
      expect(shouldSkipForTextEntry("search", editingTarget)).toBe(true);
    }
    expect(shouldSkipForTextEntry("search", plainDiv)).toBe(false);
  });
});

describe("runShortcut", () => {
  it("opens the palette/search/shortcuts overlay for their own ids", () => {
    for (const id of ["palette", "search", "shortcuts"] as const) {
      const opened: string[] = [];
      runShortcut(id, stubApp({ openOverlay: (o) => opened.push(o) }));
      expect(opened).toEqual([id]);
    }
  });

  it("calls saveNow for the save id when a project is open", () => {
    let called = false;
    runShortcut("save", stubApp({ current: makeProject(), saveNow: async () => { called = true; } }));
    expect(called).toBe(true);
  });

  it("toasts instead of saving for the save id with no project open, and never calls saveNow", () => {
    let called = false;
    const toasts: string[] = [];
    runShortcut("save", stubApp({ current: null, saveNow: async () => { called = true; }, toast: (msg) => toasts.push(msg) }));
    expect(called).toBe(false);
    expect(toasts).toEqual(["Open a project before saving"]);
  });

  it("toggles the assistant open state for the assistant id on the TARA workspace", () => {
    let assistantOpen = false;
    runShortcut("assistant", stubApp({ view: "tara", assistantOpen: false, setAssistantOpen: (b) => { assistantOpen = b; } }));
    expect(assistantOpen).toBe(true);
  });

  it("toasts instead of toggling the assistant outside the TARA workspace, and never flips assistantOpen", () => {
    // assistantOpen has no visible effect anywhere outside TARAView -- flipping it here
    // would silently arm (or disarm) the panel for the next time TARA is opened, with
    // no feedback now and a surprise later. See runShortcut's own doc comment.
    let assistantOpen = false;
    const toasts: string[] = [];
    runShortcut("assistant", stubApp({
      view: "dashboard", assistantOpen: false,
      setAssistantOpen: (b) => { assistantOpen = b; },
      toast: (msg) => toasts.push(msg),
    }));
    expect(assistantOpen).toBe(false);
    expect(toasts).toEqual(["Switch to the TARA workspace to use the AI assistant"]);
  });

  it("navigates for a view id, respecting navTargetForShortcut's project gate", () => {
    let view = "dashboard";
    runShortcut("view3", stubApp({ current: makeProject(), setView: (v) => { view = v; } }));
    expect(view).toBe("architecture");
  });

  it("does not navigate for a project-required view id when no project is open, and toasts naming the workspace", () => {
    let view = "dashboard";
    const toasts: string[] = [];
    runShortcut("view3", stubApp({ current: null, setView: (v) => { view = v; }, toast: (msg) => toasts.push(msg) }));
    expect(view).toBe("dashboard"); // setView never called
    expect(toasts).toEqual(["Open a project to use TARA Canvas"]);
  });

  // spec §4.2: "a toast confirms what was undone, naming the action".
  it("toasts naming the action when undo actually undoes something", () => {
    const toasts: string[] = [];
    runShortcut("undo", stubApp({ undo: () => "Add asset", toast: (msg) => toasts.push(msg) }));
    expect(toasts).toEqual(["Undo: Add asset"]);
  });

  describe("undoDeleteAction (the Undo button on delete toasts)", () => {
    it("undoes the delete and toasts it like the shortcut when its entry is still on top", () => {
      const toasts: string[] = [];
      let undone = 0;
      const app = stubApp({ undoMark: () => 7, undo: () => { undone++; return "Delete threat scenario"; }, toast: (msg) => toasts.push(msg) });
      const action = undoDeleteAction(app);
      expect(action.label).toBe("Undo");
      action.run();
      expect(undone).toBe(1);
      expect(toasts).toEqual(["Undo: Delete threat scenario"]);
    });

    it("does not undo something else once the history has moved on", () => {
      const toasts: string[] = [];
      let undone = 0;
      let mark: number | undefined = 7;
      const app = stubApp({ undoMark: () => mark, undo: () => { undone++; return "Edit"; }, toast: (msg) => toasts.push(msg) });
      const action = undoDeleteAction(app);
      mark = 8; // another edit landed after the delete
      action.run();
      expect(undone).toBe(0);
      expect(toasts).toHaveLength(1);
      expect(toasts[0]).toMatch(/no longer be undone/);
    });
  });

  it("does not toast when undo has nothing to undo", () => {
    const toasts: string[] = [];
    runShortcut("undo", stubApp({ undo: () => undefined, toast: (msg) => toasts.push(msg) }));
    expect(toasts).toEqual([]);
  });

  it("toasts naming the action when redo actually redoes something", () => {
    const toasts: string[] = [];
    runShortcut("redo", stubApp({ redo: () => "Add asset", toast: (msg) => toasts.push(msg) }));
    expect(toasts).toEqual(["Redo: Add asset"]);
  });

  it("does not toast when redo has nothing to redo", () => {
    const toasts: string[] = [];
    runShortcut("redo", stubApp({ redo: () => undefined, toast: (msg) => toasts.push(msg) }));
    expect(toasts).toEqual([]);
  });
});

describe("CommandPalette", () => {
  function command(over: Partial<Command>): Command {
    return { id: "x", label: "X", group: "Group", run: () => {}, ...over };
  }

  // JSX needs a .tsx file; this file is pinned to .test.ts (see the brief),
  // so the element is built by hand with createElement instead -- identical
  // output, renderToStaticMarkup can't tell the difference.
  function renderPalette(commands: Command[]): string {
    return renderToStaticMarkup(createElement(CommandPalette, { commands, onClose: () => {} }));
  }

  it("renders the input as a combobox wired to the listbox, and one option per command", () => {
    const commands = [
      command({ id: "a", label: "Alpha command", group: "One" }),
      command({ id: "b", label: "Bravo command", group: "One" }),
    ];
    const markup = renderPalette(commands);
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('role="listbox"');
    expect(markup).toContain('role="option"');
    expect(markup).toContain("Alpha command");
    expect(markup).toContain("Bravo command");
  });

  it("points aria-activedescendant at the first NAVIGABLE option's id, skipping a disabled one ahead of it -- and that id is a real option element in the markup", () => {
    const commands = [
      command({ id: "blocked", label: "Blocked command", group: "One", enabled: () => false }),
      command({ id: "ready", label: "Ready command", group: "One" }),
    ];
    const markup = renderPalette(commands);
    const activeDescendantMatch = markup.match(/aria-activedescendant="([^"]+)"/);
    expect(activeDescendantMatch).not.toBeNull();
    const activeId = activeDescendantMatch![1];
    expect(activeId).toContain("ready");
    expect(activeId).not.toContain("blocked");
    // The id activedescendant points at must actually exist as an element id.
    expect(markup).toContain(`id="${activeId}"`);
  });

  it("marks a disabled command's option aria-disabled, and does not mark it as the active option", () => {
    const commands = [
      command({ id: "blocked", label: "Blocked command", group: "One", enabled: () => false }),
      command({ id: "ready", label: "Ready command", group: "One" }),
    ];
    const markup = renderPalette(commands);
    // Isolate the "Blocked command" option's own opening tag rather than
    // searching the whole markup string, so this can't accidentally match
    // aria-disabled/aria-selected belonging to the OTHER option.
    const optionTag = markup.match(/<div id="command-palette-option-blocked"[^>]*>/)?.[0];
    expect(optionTag).toBeDefined();
    expect(optionTag).toContain('aria-disabled="true"');
    expect(optionTag).toContain('aria-selected="false"');
  });

  // Was "groups options under their category label", asserting only
  // `toContain("Navigate")` / `toContain("Preferences")` on the whole
  // markup string -- passes whether or not grouping actually nests options
  // under their own group (Navigate and Preferences would appear on the
  // page regardless, since they're each still SOME command's group name
  // somewhere), and passes even with role="group"/aria-label stripped
  // entirely, since neither is asserted. Rewritten to isolate each group's
  // own element and prove both properties instead.
  it("gives each group its own role=\"group\" region named by aria-label, hides the visual label from assistive tech, and nests only that group's own options inside it", () => {
    const commands = [
      command({ id: "a", label: "Alpha command", group: "Navigate" }),
      command({ id: "b", label: "Bravo command", group: "Preferences" }),
    ];
    const markup = renderPalette(commands);

    const navGroupTag = markup.match(/<div class="cmdpal-group"[^>]*aria-label="Navigate"[^>]*>/)?.[0];
    const prefGroupTag = markup.match(/<div class="cmdpal-group"[^>]*aria-label="Preferences"[^>]*>/)?.[0];
    expect(navGroupTag).toBeDefined();
    expect(prefGroupTag).toBeDefined();
    expect(navGroupTag).toContain('role="group"');
    expect(prefGroupTag).toContain('role="group"');

    const labelTag = markup.match(/<div class="cmdpal-group-label"[^>]*>Navigate<\/div>/)?.[0];
    expect(labelTag).toBeDefined();
    expect(labelTag).toContain('aria-hidden="true"');

    // Isolate each group's own markup span (from its aria-label to the next
    // group's, or the end of the string) so this can't pass the way a bare
    // toContain on the whole markup could -- by the OTHER group's option
    // text merely existing somewhere on the page, not specifically nested
    // under THIS group's own role="group" element.
    const navStart = markup.indexOf('aria-label="Navigate"');
    const prefStart = markup.indexOf('aria-label="Preferences"');
    expect(navStart).toBeGreaterThan(-1);
    expect(prefStart).toBeGreaterThan(navStart);
    const navSegment = markup.slice(navStart, prefStart);
    const prefSegment = markup.slice(prefStart);
    expect(navSegment).toContain("Alpha command");
    expect(navSegment).not.toContain("Bravo command");
    expect(prefSegment).toContain("Bravo command");
    expect(prefSegment).not.toContain("Alpha command");
  });

  it("renders an empty-results message when there are no commands to show, and NOT as a child of the listbox", () => {
    const markup = renderPalette([]);
    expect(markup).toContain("No matching commands");

    // WAI-ARIA 1.2 permits only "option" and "group" as listbox's owned
    // elements -- a role="status" row (or any other element) nested inside
    // the listbox would still violate that, no matter what role it carries
    // itself. With no results, the listbox must render with zero owned
    // elements: this captures its own inner content directly (up to its
    // first closing tag, which is safe here since an empty listbox has no
    // nested divs to confuse the match) and asserts it's genuinely empty.
    const listboxInner = markup.match(/<div[^>]*id="command-palette-listbox"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    expect(listboxInner).toBe("");
  });

  // I4/I6 (Phase 4 whole-branch review): this file only ever rendered
  // `renderPalette([])`, so it could not tell "the live region exists when the
  // palette is empty" apart from "the live region ONLY exists when the palette
  // is empty" -- and the second was the actual bug. A live region that enters
  // the DOM in the same commit as its text commonly announces nothing at all,
  // so the one message it existed to deliver was exactly the one it could not.
  // Rendering a NON-empty palette is what distinguishes the two.
  describe("result-count live region", () => {
    function liveRegionTag(markup: string): string | undefined {
      return markup.match(/<div class="sr-only"[^>]*>/)?.[0];
    }

    function liveRegionText(markup: string): string {
      const tag = liveRegionTag(markup);
      expect(tag).toBeDefined();
      const start = markup.indexOf(tag!);
      return markup.slice(start + tag!.length, markup.indexOf("</div>", start));
    }

    it("is mounted with results on screen, not only when there are none", () => {
      const markup = renderPalette([
        command({ id: "a", label: "Alpha command", group: "One" }),
        command({ id: "b", label: "Bravo command", group: "One" }),
      ]);
      const tag = liveRegionTag(markup);
      expect(tag).toBeDefined();
      expect(tag).toContain('role="status"');
      expect(tag).toContain('aria-atomic="true"');
      expect(liveRegionText(markup)).toBe("2 results");
    });

    it("is the identical element with no results, carrying the empty message as its text", () => {
      const empty = renderPalette([]);
      const populated = renderPalette([command({ id: "a", label: "Alpha command", group: "One" })]);
      // Byte-identical opening tag: only the TEXT may differ between the two
      // states, or the region is being remounted and the announcement is lost.
      expect(liveRegionTag(empty)).toBe(liveRegionTag(populated));
      expect(liveRegionText(empty)).toBe("No matching commands");
    });

    it("hides the visible empty box from assistive tech so its text is not announced twice", () => {
      const emptyTag = renderPalette([]).match(/<div class="cmdpal-empty"[^>]*>/)?.[0];
      expect(emptyTag).toBeDefined();
      expect(emptyTag).toContain('aria-hidden="true"');
      expect(emptyTag).not.toContain('role="status"');
    });
  });

  describe("rankedGroups", () => {
    // The regression this guards (previously named "shows the full command
    // list with an empty query" -- a test that never actually queried
    // anything: it always rendered with the component's default empty
    // `query` state, so a mutation that deleted the fuzzyRank call entirely
    // and returned every command, unranked and unfiltered, passed it too).
    // A naive "does the markup contain the word Preferences" check has the
    // same hole: it passes whether or not group filtering actually filters
    // anything, since that's static text unrelated to the option list.
    // Asserting the OTHER group's option text/id is genuinely absent -- not
    // just that this group's text is present -- is what a toContain-only
    // check on one string can't prove.
    it("drops a group whose commands don't match the query entirely, not just fails to add the other one", () => {
      const commands = [
        command({ id: "a", label: "Alpha command", group: "Navigate" }),
        command({ id: "b", label: "Bravo command", group: "Preferences" }),
      ];
      const groups = rankedGroups("alpha", commands);
      expect(groups).toHaveLength(1);
      expect(groups[0].name).toBe("Navigate");
      expect(groups.some((g) => g.name === "Preferences")).toBe(false);
      expect(groups.flatMap((g) => g.commands).some((c) => c.id === "b")).toBe(false);
    });

    it("reproduces baseCommands' own construction order for an empty query, per fuzzyRank's documented empty-query behaviour", () => {
      const commands = [
        command({ id: "a", label: "Alpha command", group: "Navigate" }),
        command({ id: "b", label: "Bravo command", group: "Preferences" }),
      ];
      const groups = rankedGroups("", commands);
      expect(groups.map((g) => g.name)).toEqual(["Navigate", "Preferences"]);
    });
  });

  describe("nextActiveId", () => {
    it("steps forward and backward through navigable options in order", () => {
      const a = command({ id: "a" });
      const b = command({ id: "b" });
      const c = command({ id: "c" });
      const nav = [a, b, c];
      expect(nextActiveId(nav, optionId(a), 1)).toBe(optionId(b));
      expect(nextActiveId(nav, optionId(b), 1)).toBe(optionId(c));
      expect(nextActiveId(nav, optionId(c), -1)).toBe(optionId(b));
    });

    // Pins the `+ navigable.length` wrap term directly: mutation testing
    // found that deleting it (leaving `(currentIndex + delta) %
    // navigable.length`) passed the whole suite, because nothing exercised
    // wraparound at either end of the list.
    it("wraps from the last option to the first going forward, and from the first to the last going backward", () => {
      const a = command({ id: "a" });
      const b = command({ id: "b" });
      const c = command({ id: "c" });
      const nav = [a, b, c];
      expect(nextActiveId(nav, optionId(c), 1)).toBe(optionId(a));
      expect(nextActiveId(nav, optionId(a), -1)).toBe(optionId(c));
    });

    it("returns null when there is nothing navigable to move to", () => {
      expect(nextActiveId([], null, 1)).toBeNull();
      expect(nextActiveId([], "command-palette-option-a", -1)).toBeNull();
    });
  });

  describe("activeCommand", () => {
    it("finds the command whose option id matches activeId", () => {
      const a = command({ id: "a" });
      const b = command({ id: "b" });
      expect(activeCommand([a, b], optionId(b))).toBe(b);
    });

    // Pins "Enter restricted to navigable": the live component always calls
    // this with `navigable` (already filtered to enabled commands), never
    // the full unfiltered group list -- so a disabled command's id can never
    // resolve to a runnable command here, no matter how a caller reached it.
    it("does not find a command that isn't in the navigable list handed to it, even if activeId names it", () => {
      const excluded = command({ id: "blocked", enabled: () => false });
      const ready = command({ id: "ready" });
      expect(activeCommand([ready], optionId(excluded))).toBeUndefined();
    });

    it("returns undefined when activeId is null or matches nothing", () => {
      const a = command({ id: "a" });
      expect(activeCommand([a], null)).toBeUndefined();
      expect(activeCommand([a], "command-palette-option-does-not-exist")).toBeUndefined();
    });
  });

  describe("runIfEnabled", () => {
    it("runs an enabled command and closes the palette", () => {
      let ran = false;
      let closed = false;
      const cmd = command({ run: () => { ran = true; } });
      runIfEnabled(cmd, () => { closed = true; });
      expect(ran).toBe(true);
      expect(closed).toBe(true);
    });

    // Pins the guard clause directly: mutation testing found that deleting
    // `if (isDisabled(command)) return;` from runCommand's body specifically
    // (as opposed to breaking `isDisabled` itself, which the rendering tests
    // above already cover) passed the whole suite -- only the option's
    // rendered `aria-disabled` markup was tested, never that a disabled
    // command actually can't be executed.
    it("does not run a disabled command, and does not close the palette", () => {
      let ran = false;
      let closed = false;
      const cmd = command({ enabled: () => false, run: () => { ran = true; } });
      runIfEnabled(cmd, () => { closed = true; });
      expect(ran).toBe(false);
      expect(closed).toBe(false);
    });
  });
});

describe("undoHint", () => {
  it("names the platform's undo shortcut", () => {
    expect(undoHint("mac")).toBe("Press ⌘Z to undo");
    expect(undoHint("other")).toBe("Press Ctrl+Z to undo");
  });
});
