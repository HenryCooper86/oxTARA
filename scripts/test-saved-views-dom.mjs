import { spawn } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { createServer } from "node:http";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chromeCandidates = [
  process.env.CHROME_BIN,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
  process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
].filter(Boolean);
let chrome;
for (const candidate of chromeCandidates) {
  try {
    await access(candidate, fsConstants.X_OK);
    chrome = candidate;
    break;
  } catch {
    // Try the next platform-specific executable candidate.
  }
}

if (!chrome) throw new Error("Chrome/Chromium is required for the saved-view DOM interaction test");

const browserTimeoutMs = Number.parseInt(process.env.TARA_BROWSER_TIMEOUT_MS ?? "", 10);
const resolvedBrowserTimeoutMs = Number.isFinite(browserTimeoutMs) && browserTimeoutMs > 0 ? browserTimeoutMs : 30_000;

function runBrowser(executable, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args);
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    let forceKillTimer;

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      clearTimeout(forceKillTimer);
      if (error) reject(error);
      else resolve(value);
    };
    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      child.kill();
      forceKillTimer = setTimeout(() => child.kill("SIGKILL"), 1_000);
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (timedOut) {
        finish(new Error(`Chrome timed out after ${timeoutMs}ms${stderr ? `: ${stderr}` : ""}`));
      } else if (code === 0) {
        finish(undefined, stdout);
      } else {
        finish(new Error(`Chrome exited ${code}: ${stderr}`));
      }
    });
  });
}

// Keep the temporary Vite root beneath the repository so bare React imports
// resolve through the existing node_modules without adding a test-only copy.
const testDir = await mkdtemp(path.join(repoRoot, ".tara-saved-view-dom-"));
try {
  await writeFile(path.join(testDir, "index.html"), '<style>.architecture-canvas{width:640px;height:360px}</style><div id="root"></div><div id="empty-root"></div><div id="modal-root"></div><div id="route-root"></div><div id="frame-route-root"></div><div id="frame-fallback-root"></div><div id="pointer-root"></div><pre id="result">pending</pre><script type="module" src="/harness.tsx"></script>');
  await writeFile(path.join(testDir, "harness.tsx"), `
    import { checkThreatReading } from ${JSON.stringify(path.join(repoRoot, "scripts/fixtures/threat-reading-dom.tsx"))};
    import { checkOnboarding } from ${JSON.stringify(path.join(repoRoot, "scripts/fixtures/onboarding-dom.tsx"))};
    import React, { StrictMode, useEffect, useState } from "react";
    import { flushSync } from "react-dom";
    import { createRoot } from "react-dom/client";
    import { CanvasSavedViewsPanel } from ${JSON.stringify(path.join(repoRoot, "src/components/canvas/CanvasSavedViewsPanel.tsx"))};
    import { CanvasSavedViewSelector } from ${JSON.stringify(path.join(repoRoot, "src/components/canvas/CanvasSavedViewSelector.tsx"))};
    import { ArchitectureCanvas } from ${JSON.stringify(path.join(repoRoot, "src/components/ArchitectureCanvas.tsx"))};
    import { Modal } from ${JSON.stringify(path.join(repoRoot, "src/components/ui/modal.tsx"))};
    import { Assurance } from ${JSON.stringify(path.join(repoRoot, "src/views/Assurance.tsx"))};
    import { newClaim, newGoal } from ${JSON.stringify(path.join(repoRoot, "src/lib/assurance.ts"))};
    import { ArchitectureRoute } from ${JSON.stringify(path.join(repoRoot, "src/views/Architecture.tsx"))};
    import { dispatchShellShortcut } from ${JSON.stringify(path.join(repoRoot, "src/components/shell-helpers.ts"))};
    import { newProject } from ${JSON.stringify(path.join(repoRoot, "src/lib/engine.ts"))};
    import { AppProvider } from ${JSON.stringify(path.join(repoRoot, "src/lib/store.tsx"))};
    import { useApp } from ${JSON.stringify(path.join(repoRoot, "src/lib/store-context.ts"))};
    import { DEFAULT_CANVAS_PREFERENCES } from ${JSON.stringify(path.join(repoRoot, "src/lib/tara-canvas.ts"))};
    import { createCanvasNavigationHistory } from ${JSON.stringify(path.join(repoRoot, "src/lib/tara-canvas-navigation.ts"))};

    window.addEventListener("error", (event) => {
      document.getElementById("result").textContent = JSON.stringify({ browserError: event.message });
    });
    window.addEventListener("unhandledrejection", (event) => {
      document.getElementById("result").textContent = JSON.stringify({ browserError: String(event.reason) });
    });

    const layers = { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true };
    const savedView = (id, name, lens = "system") => ({ id, name, lens, viewport: { x: 0, y: 0, k: 1 }, layers, overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: [] });
    const initialViews = [savedView("alpha", "Alpha"), savedView("beta", "Beta"), savedView("gamma", "Gamma")];
    const removeCalls = [];
    const applyCalls = [];

    function Harness() {
      const [views, setViews] = useState(initialViews);
      return <>
        <CanvasSavedViewsPanel
          views={views}
          availableLenses={new Set(["system"])}
          currentViewId="alpha"
          onCreate={() => {}}
          onApply={() => {}}
          onUpdate={() => {}}
          onRename={() => {}}
          onDuplicate={() => {}}
          onRemove={(id) => { removeCalls.push(id); setViews((current) => current.filter((view) => view.id !== id)); }}
        />
        <CanvasSavedViewSelector views={[savedView("alpha", "Alpha")]} availableLenses={new Set(["system"])} onApply={(id) => applyCalls.push(id)} />
      </>;
    }

    flushSync(() => createRoot(document.getElementById("root")).render(<Harness />));
    const focusAfterRemove = [];
    async function removeNamedView(name) {
      const row = [...document.querySelectorAll(".tara-canvas-saved-view-row")]
        .find((candidate) => candidate.textContent.includes(name));
      const remove = [...row.querySelectorAll("button")]
        .find((button) => button.textContent.trim() === "Remove saved view");
      remove.focus();
      remove.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.querySelector(".modal-foot .btn-danger").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      focusAfterRemove.push(
        document.activeElement?.getAttribute("aria-label")
          ?? document.activeElement?.textContent.trim()
          ?? null,
      );
    }

    const betaRemove = document.querySelector('[aria-label="Remove saved view Beta"]');
    betaRemove.focus();
    betaRemove.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    [...document.querySelectorAll(".modal-foot button")]
      .find((button) => button.textContent.trim() === "Cancel")
      .click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const focusAfterCancel = document.activeElement?.getAttribute("aria-label") ?? null;

    await removeNamedView("Beta");
    const labels = [...document.querySelectorAll(".tara-canvas-saved-view-row button")].map((button) => button.getAttribute("aria-label"));
    await removeNamedView("Gamma");
    await removeNamedView("Alpha");

    const selector = document.querySelector(".tara-canvas-saved-view-selector select");
    selector.value = "alpha";
    selector.dispatchEvent(new Event("change", { bubbles: true }));
    const firstReset = selector.value;
    selector.value = "alpha";
    selector.dispatchEvent(new Event("change", { bubbles: true }));
    const secondReset = selector.value;

    flushSync(() => createRoot(document.getElementById("empty-root")).render(
      <CanvasSavedViewSelector views={[savedView("future", "Future", "threats")]} availableLenses={new Set(["system"])} onApply={() => {}} />
    ));
    const selectors = document.querySelectorAll(".tara-canvas-saved-view-selector select");

    let setModalOpen;
    let setModalRestore;
    let setModalLayout;
    function ModalHarness() {
      const [open, setOpen] = useState(false);
      const [restore, setRestore] = useState(true);
      const [layout, setLayout] = useState("opener");
      setModalOpen = setOpen;
      setModalRestore = setRestore;
      setModalLayout = setLayout;
      return <>
        <section id="modal-outer-region" tabIndex={-1}>
          <div id="modal-inner-region" tabIndex={-1} hidden={layout === "hidden"}>
            {layout === "opener" ? <button id="modal-opener" type="button">Open modal probe</button> : null}
            {layout === "replacement" ? <input id="modal-replacement" autoFocus aria-label="Replacement editor" /> : null}
          </div>
          <p>Surviving workspace</p>
        </section>
        {open ? <Modal
          open
          title="Focus restoration probe"
          restoreFocusOnClose={restore}
          onClose={() => setOpen(false)}
          footer={<button type="button">Modal action</button>}
        ><select id="modal-intended-field" aria-label="Linked record" autoFocus><option>Example record</option></select></Modal> : null}
      </>;
    }
    flushSync(() => createRoot(document.getElementById("modal-root")).render(
      <StrictMode><ModalHarness /></StrictMode>
    ));
    const modalTick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const modalOpener = document.getElementById("modal-opener");
    async function openModal(restore = true) {
      modalOpener.focus();
      flushSync(() => {
        setModalRestore(restore);
        setModalOpen(true);
      });
      await modalTick();
    }
    async function closeModalWith(action) {
      await openModal(true);
      action();
      await modalTick();
      return document.activeElement === modalOpener;
    }
    const modalRestoration = {
      closeButton: await closeModalWith(() => document.querySelector(".modal-head button").click()),
      escape: await closeModalWith(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))),
      backdrop: await closeModalWith(() => document.querySelector(".modal-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))),
      directFalse: await closeModalWith(() => flushSync(() => setModalOpen(false))),
    };
    await openModal(false);
    modalRestoration.initialField = document.activeElement.id === "modal-intended-field";
    flushSync(() => setModalOpen(false));
    await modalTick();
    modalRestoration.disabled = document.activeElement !== modalOpener;

    async function removeModalOpener(layout, restore = true) {
      flushSync(() => setModalLayout("opener"));
      document.getElementById("modal-opener").focus();
      flushSync(() => { setModalRestore(restore); setModalOpen(true); });
      await modalTick();
      flushSync(() => { setModalLayout(layout); setModalOpen(false); });
      await modalTick();
      return document.activeElement.id;
    }
    modalRestoration.removedOpener = await removeModalOpener("removed") === "modal-inner-region";
    modalRestoration.hiddenAncestor = await removeModalOpener("hidden") === "modal-outer-region";
    modalRestoration.newEditorFocus = await removeModalOpener("replacement") === "modal-replacement";
    const disabledFallback = await removeModalOpener("removed", false);
    modalRestoration.disabledFallback = disabledFallback !== "modal-inner-region" && disabledFallback !== "modal-outer-region";

    const routeApplied = [];
    let routeWorkspace;
    let routeSearch;
    let routeCommands;
    let routeWorkspaceRenderCount = 0;
    const RouteWorkspace = (props) => { routeWorkspaceRenderCount += 1; routeWorkspace = props; return <div data-route-workspace />; };
    const RouteSearch = (props) => { routeSearch = props; return null; };
    const RouteCommands = (props) => { routeCommands = props; return null; };
    const routeNavigationHistory = createCanvasNavigationHistory();
    const routeComposition = {
      Workspace: RouteWorkspace,
      SearchDialog: RouteSearch,
      CommandSurfaces: RouteCommands,
      initialFrameSize: { width: 0, height: 0 },
      initialCanvasPreferences: {
        ...DEFAULT_CANVAS_PREFERENCES,
        viewport: { x: -40, y: -20, k: 0.8 },
        layers: { ...DEFAULT_CANVAS_PREFERENCES.layers },
      },
      initialContextMenu: { kind: "context", selection: null, screen: { x: 10, y: 10 }, world: { x: 10, y: 10 } },
      navigationHistory: routeNavigationHistory,
      onPresentationApplied: (presentation, source) => routeApplied.push({ source, presentation: structuredClone(presentation) }),
    };
    function routeProject(id) {
      const project = newProject({ id, name: id });
      project.architecture = {
        diagramName: id,
        elements: [
          { id: id + "-one", name: id + " one", kind: "process", description: "", boundaries: [], position: { x: 40, y: 80 } },
          { id: id + "-two", name: id + " two", kind: "externalInteractor", description: "", boundaries: [], position: { x: 420, y: 240 } },
        ],
        flows: [{ id: id + "-flow", name: "flow", sourceId: id + "-one", targetId: id + "-two", protocol: "TLS", crossesBoundary: false, authenticated: true, description: "" }],
        boundaries: [{ id: id + "-zone", name: "Zone", x: 10, y: 20, width: 640, height: 360 }],
      };
      project.canvasWorkspace = {
        schemaVersion: 1, layouts: {}, groups: [], collapsedGroupIds: [], lockedObjectKeys: [],
        savedViews: [
          { ...savedView("saved-" + id, "Saved " + id), viewport: { x: -333, y: -111, k: 0.75 } },
          { ...savedView("branch-" + id, "Branch " + id), viewport: { x: 222, y: 88, k: 1.2 } },
        ],
      };
      return project;
    }
    let routeUndoAction = () => undefined;
    let routeRedoAction = () => undefined;
    function routeApp(project) {
      return {
        current: project, pendingSelection: null, feasibilityMethod: "max", saveState: "idle",
        canUndo: true, canRedo: true, overlay: null,
        executeCanvasCommand: () => ({ status: "rejected", affectedRefs: [], warnings: [], reason: "browser probe" }),
        mutateProject: () => {}, toast: () => {}, setView: () => {}, consumePendingSelection: () => null,
        undo: () => routeUndoAction(), redo: () => routeRedoAction(), openOverlay: () => {},
        updateCanvasSavedViews: (transform) => {
          project.canvasWorkspace ??= { schemaVersion: 1, layouts: {}, groups: [], collapsedGroupIds: [], lockedObjectKeys: [], savedViews: [] };
          project.canvasWorkspace.savedViews = transform(project.canvasWorkspace.savedViews);
        },
      };
    }
    const routeRoot = createRoot(document.getElementById("route-root"));
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    async function renderRoute(project) {
      flushSync(() => routeRoot.render(
        <StrictMode><ArchitectureRoute app={routeApp(project)} composition={routeComposition} /></StrictMode>
      ));
      await tick();
    }
    function commandBar() { return routeWorkspace.commandBar.props; }
    function canvasPorts() { return routeWorkspace.canvas.props; }
    function railPorts() { return routeWorkspace.rail.props; }
    function fitRoute() { routeCommands.contextMenuItems.find(({ id }) => id === "fit-model").onSelect(); }
    function frame(width, height) { flushSync(() => canvasPorts().onFrameSizeChange({ width, height })); }
    function selectSearch(id) {
      flushSync(() => commandBar().onSearch());
      const hit = routeSearch.hits.find(({ ref }) => ref.id === id);
      if (!hit) throw new Error("Missing route search hit " + id + " from " + routeSearch.hits.map(({ ref }) => ref.id).join(","));
      flushSync(() => routeSearch.onSelect(hit));
    }

    const projectA = routeProject("project-a");
    const projectB = routeProject("project-b");
    await renderRoute(projectA);
    selectSearch("project-a-one");
    const retainedProjectAFrame = canvasPorts().onFrameSizeChange;
    const beforeProjectTransition = routeApplied.length;
    await renderRoute(projectB);
    selectSearch("project-b-one");
    const matchingProjectBFrame = canvasPorts().onFrameSizeChange;
    flushSync(() => retainedProjectAFrame({ width: 900, height: 600 }));
    await tick();
    const oldProjectFramePreservedNew = routeApplied.length === beforeProjectTransition;
    flushSync(() => matchingProjectBFrame({ width: 900, height: 600 }));
    await tick();
    const projectTransitionCancelled = oldProjectFramePreservedNew
      && routeApplied.length === beforeProjectTransition + 1
      && routeApplied.at(-1)?.presentation.selection?.id === "project-b-one";

    frame(0, 0);
    flushSync(() => fitRoute());
    frame(900, 600);
    await tick();
    const deferredFitApplied = routeApplied.at(-1)?.source === "fit";

    frame(0, 0);
    selectSearch("project-b-one");
    flushSync(() => commandBar().onApplySavedView("saved-project-b"));
    const afterSavedApply = routeApplied.length;
    frame(900, 600);
    await tick();
    const savedCancelledSearch = routeApplied.length === afterSavedApply && routeApplied.at(-1)?.source === "saved-view";

    frame(0, 0);
    selectSearch("project-b-one");
    const retainedFirstSearchFrame = canvasPorts().onFrameSizeChange;
    const secondHit = routeSearch.hits.find(({ ref }) => ref.id === "project-b-two");
    flushSync(() => routeSearch.onSelect(secondHit));
    const matchingReplacementFrame = canvasPorts().onFrameSizeChange;
    const beforeRetainedReplacement = routeApplied.length;
    flushSync(() => retainedFirstSearchFrame({ width: 900, height: 600 }));
    await tick();
    const oldSameProjectFramePreservedReplacement = routeApplied.length === beforeRetainedReplacement;
    flushSync(() => matchingReplacementFrame({ width: 900, height: 600 }));
    await tick();
    const replacementSelection = routeApplied.at(-1)?.presentation.selection;
    flushSync(() => commandBar().onNavigateBack());
    await tick();
    const backViewport = routeApplied.at(-1)?.presentation.viewport;
    flushSync(() => commandBar().onNavigateForward());
    await tick();
    const forwardSelection = routeApplied.at(-1)?.presentation.selection;

    flushSync(() => commandBar().onNavigateBack());
    flushSync(() => commandBar().onApplySavedView("branch-project-b"));
    await tick();
    const branchClearedForward = commandBar().canNavigateForward === false;

    frame(0, 0);
    selectSearch("project-b-one");
    const beforeManualCancel = routeApplied.length;
    flushSync(() => canvasPorts().onViewportChange({ x: 777, y: 333, k: 1 }));
    frame(900, 600);
    await tick();
    const manualCancelledSearch = routeApplied.length === beforeManualCancel;

    frame(0, 0);
    selectSearch("project-b-one");
    const beforeLayerCancel = routeApplied.length;
    flushSync(() => railPorts().onLayers({ ...DEFAULT_CANVAS_PREFERENCES.layers, flows: false }));
    frame(900, 600);
    await tick();
    const layersCancelledSearch = routeApplied.length === beforeLayerCancel;

    frame(0, 0);
    selectSearch("project-b-one");
    const beforeFitReplacement = routeApplied.length;
    flushSync(() => fitRoute());
    frame(900, 600);
    await tick();
    const fitReplacedSearch = routeApplied.length === beforeFitReplacement + 1 && routeApplied.at(-1)?.source === "fit";

    frame(0, 0);
    selectSearch("project-b-one");
    const retainedUndoFrame = canvasPorts().onFrameSizeChange;
    const beforeRouteUndo = routeApplied.length;
    routeUndoAction = () => {
      retainedUndoFrame({ width: 900, height: 600 });
      return "route probe";
    };
    flushSync(() => commandBar().onUndo());
    await tick();
    const routeUndoCancelledBeforeApp = routeApplied.length === beforeRouteUndo;
    routeUndoAction = () => undefined;

    frame(0, 0);
    selectSearch("project-b-two");
    const retainedRedoFrame = canvasPorts().onFrameSizeChange;
    const beforeRouteRedo = routeApplied.length;
    routeRedoAction = () => {
      retainedRedoFrame({ width: 900, height: 600 });
      return "route probe";
    };
    flushSync(() => commandBar().onRedo());
    await tick();
    const routeRedoCancelledBeforeApp = routeApplied.length === beforeRouteRedo;
    routeRedoAction = () => undefined;

    function dispatchShellHistory(key, app, shiftKey = false) {
      return dispatchShellShortcut({
        key, metaKey: true, ctrlKey: false, altKey: false, shiftKey,
        target: document.body, preventDefault: () => {},
      }, "mac", app);
    }

    frame(0, 0);
    selectSearch("project-b-one");
    const retainedGlobalUndoFrame = canvasPorts().onFrameSizeChange;
    routeUndoAction = () => "global probe";
    const shellUndoDispatched = dispatchShellHistory("z", routeApp(projectB)) === "undo";
    const undoModel = structuredClone(projectB);
    undoModel.architecture.elements[0].name = "Undo replacement";
    await renderRoute(undoModel);
    const beforeGlobalUndoFrame = routeApplied.length;
    flushSync(() => retainedGlobalUndoFrame({ width: 900, height: 600 }));
    await tick();
    const globalUndoRevisionCancelled = shellUndoDispatched && routeApplied.length === beforeGlobalUndoFrame;
    routeUndoAction = () => undefined;

    frame(0, 0);
    selectSearch("project-b-two");
    const retainedGlobalRedoFrame = canvasPorts().onFrameSizeChange;
    routeRedoAction = () => "global probe";
    const shellRedoDispatched = dispatchShellHistory("z", routeApp(undoModel), true) === "redo";
    const redoModel = structuredClone(undoModel);
    redoModel.architecture.elements[1].position.x += 80;
    await renderRoute(redoModel);
    const beforeGlobalRedoFrame = routeApplied.length;
    flushSync(() => retainedGlobalRedoFrame({ width: 900, height: 600 }));
    await tick();
    const globalRedoRevisionCancelled = shellRedoDispatched && routeApplied.length === beforeGlobalRedoFrame;
    routeRedoAction = () => undefined;

    frame(0, 0);
    selectSearch("project-b-one");
    const retainedModelFrame = canvasPorts().onFrameSizeChange;
    const replacementModel = structuredClone(redoModel);
    replacementModel.architecture.elements[0].position.y += 60;
    await renderRoute(replacementModel);
    const beforeReplacementFrame = routeApplied.length;
    flushSync(() => retainedModelFrame({ width: 900, height: 600 }));
    await tick();
    const sameProjectModelReplacementCancelled = routeApplied.length === beforeReplacementFrame;

    frame(0, 0);
    selectSearch("project-b-one");
    const retainedCancelledFrame = canvasPorts().onFrameSizeChange;
    flushSync(() => commandBar().onApplySavedView("saved-project-b"));
    const beforeCancelledFrame = routeApplied.length;
    flushSync(() => retainedCancelledFrame({ width: 900, height: 600 }));
    await tick();
    flushSync(() => fitRoute());
    await tick();
    const cancelledFrameDidNotPrimeFit = routeApplied.length === beforeCancelledFrame;
    const matchingCancelledFitFrame = canvasPorts().onFrameSizeChange;
    flushSync(() => matchingCancelledFitFrame({ width: 900, height: 600 }));
    await tick();
    const cancelledFrameNextFitApplied = routeApplied.length === beforeCancelledFrame + 1
      && routeApplied.at(-1)?.source === "fit";

    frame(0, 0);
    selectSearch("project-b-one");
    const retainedConsumedReplacementFrame = canvasPorts().onFrameSizeChange;
    selectSearch("project-b-two");
    const matchingConsumedReplacementFrame = canvasPorts().onFrameSizeChange;
    flushSync(() => matchingConsumedReplacementFrame({ width: 900, height: 600 }));
    await tick();
    const afterConsumedReplacement = routeApplied.length;
    flushSync(() => retainedConsumedReplacementFrame({ width: 0, height: 0 }));
    await tick();
    flushSync(() => fitRoute());
    await tick();
    const consumedReplacementFrameDidNotClearSize = routeApplied.length === afterConsumedReplacement + 1
      && routeApplied.at(-1)?.source === "fit";
    flushSync(() => commandBar().onApplySavedView("saved-project-b"));

    frame(0, 0);
    selectSearch("project-b-one");
    const retainedNonPositiveFrame = canvasPorts().onFrameSizeChange;
    selectSearch("project-b-two");
    const matchingNonPositiveReplacementFrame = canvasPorts().onFrameSizeChange;
    const beforeNonPositiveFrame = routeApplied.length;
    const beforeNonPositiveRender = routeWorkspaceRenderCount;
    flushSync(() => retainedNonPositiveFrame({ width: 0, height: 0 }));
    await tick();
    const nonPositiveStaleFrameDidNotMutate = routeWorkspaceRenderCount === beforeNonPositiveRender;
    flushSync(() => matchingNonPositiveReplacementFrame({ width: 900, height: 600 }));
    await tick();
    const nonPositiveStaleFramePreservedReplacement = routeApplied.length === beforeNonPositiveFrame + 1
      && routeApplied.at(-1)?.presentation.selection?.id === "project-b-two";

    async function retainedSearchAcrossRevision(current, mutate) {
      await renderRoute(current);
      frame(0, 0);
      selectSearch(current.architecture.elements[0].id);
      const retained = canvasPorts().onFrameSizeChange;
      const before = routeApplied.length;
      const next = structuredClone(current);
      mutate(next);
      await renderRoute(next);
      flushSync(() => retained({ width: 900, height: 600 }));
      await tick();
      return { next, applied: routeApplied.length - before };
    }

    const absentWorkspace = routeProject("project-revision");
    delete absentWorkspace.canvasWorkspace;
    const firstSavedViewResult = await retainedSearchAcrossRevision(absentWorkspace, (next) => {
      next.canvasWorkspace = {
        schemaVersion: 1, layouts: {}, groups: [], collapsedGroupIds: [], lockedObjectKeys: [],
        savedViews: [savedView("first-project-revision", "First project-revision")],
      };
    });
    const firstSavedViewPreservedPending = firstSavedViewResult.applied === 1;

    const savedOnlyResult = await retainedSearchAcrossRevision(firstSavedViewResult.next, (next) => {
      next.canvasWorkspace.savedViews.push(savedView("second-project-revision", "Second project-revision"));
    });
    const savedOnlyRevisionPreservedPending = savedOnlyResult.applied === 1;

    const futureLensResult = await retainedSearchAcrossRevision(savedOnlyResult.next, (next) => {
      next.canvasWorkspace.layouts.threats = { "item:item-1": { x: 800, y: 500 } };
      next.canvasWorkspace.groups.push({
        id: "future-group", lens: "threats", name: "Future group",
        memberKeys: ["architectureElement:project-revision-one"],
      });
      next.canvasWorkspace.collapsedGroupIds.push("future-group");
    });
    const futureLensRevisionPreservedPending = futureLensResult.applied === 1;

    async function realSystemRevisionCancels(current, mutate) {
      const result = await retainedSearchAcrossRevision(current, mutate);
      return { next: result.next, cancelled: result.applied === 0 };
    }

    const architectureRevision = await realSystemRevisionCancels(futureLensResult.next, (next) => {
      next.architecture.elements[0].name = "Renamed System element";
    });
    const beforeArchitectureFit = routeApplied.length;
    flushSync(() => fitRoute());
    await tick();
    const architectureRevisionDidNotPrimeFit = routeApplied.length === beforeArchitectureFit;
    flushSync(() => canvasPorts().onFrameSizeChange({ width: 900, height: 600 }));
    await tick();

    const layoutRevision = await realSystemRevisionCancels(architectureRevision.next, (next) => {
      next.canvasWorkspace.layouts.system = {
        "architectureElement:project-revision-one": { x: 260, y: 190 },
      };
    });
    const groupRevision = await realSystemRevisionCancels(layoutRevision.next, (next) => {
      next.canvasWorkspace.groups.push({
        id: "system-group", lens: "system", name: "System group",
        memberKeys: ["architectureElement:project-revision-one"],
      });
    });
    const lockRevision = await realSystemRevisionCancels(groupRevision.next, (next) => {
      next.canvasWorkspace.lockedObjectKeys.push("architectureElement:project-revision-one");
    });

    await renderRoute(lockRevision.next);
    frame(0, 0);
    selectSearch("project-revision-one");
    const retainedUnmountedFrame = canvasPorts().onFrameSizeChange;
    const beforeUnmountedFrame = routeApplied.length;
    const beforeUnmountedHistory = routeNavigationHistory.size();
    flushSync(() => routeRoot.unmount());
    retainedUnmountedFrame({ width: 900, height: 600 });
    await tick();
    const unmountedRetainedFrameWasInert = routeApplied.length === beforeUnmountedFrame
      && routeNavigationHistory.size() === beforeUnmountedHistory;

    // The real mounted route must receive the canvas's initial positive frame
    // through its committed callback owner. Trigger Fit from a passive child
    // effect so it is initially deferred at the same commit boundary as the
    // application, then prove it completes before any observer delta or
    // manually invoked frame callback. The canvas must still keep one
    // ResizeObserver subscription, suppress equal notifications, and
    // propagate a real size change.
    const frameObservers = [];
    let frameObserverSubscriptions = 0;
    class FrameResizeObserver {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        if (target.classList.contains("architecture-canvas")) {
          frameObserverSubscriptions += 1;
          frameObservers.push(this);
        }
      }
      disconnect() {}
      emit(width, height) { this.callback([{ contentRect: { width, height } }]); }
    }
    window.ResizeObserver = FrameResizeObserver;
    let frameWorkspaceRenders = 0;
    const FrameWorkspace = (props) => {
      frameWorkspaceRenders += 1;
      return props.canvas;
    };
    let initialFitTriggered = false;
    const initialFrameRouteApplied = [];
    const InitialFitCommandSurfaces = ({ contextMenuItems }) => {
      useEffect(() => {
        if (initialFitTriggered) return;
        const fit = contextMenuItems.find(({ id }) => id === "fit-model");
        if (!fit) return;
        initialFitTriggered = true;
        fit.onSelect();
      }, [contextMenuItems]);
      return null;
    };
    const frameRouteRoot = createRoot(document.getElementById("frame-route-root"));
    const frameRouteProject = routeProject("frame-project");
    window.localStorage.setItem("oxtara.tara-canvas." + frameRouteProject.id, JSON.stringify({
      ...DEFAULT_CANVAS_PREFERENCES,
      viewport: { x: 0, y: 0, k: 1 },
      minimapOpen: false,
    }));
    flushSync(() => frameRouteRoot.render(
      <ArchitectureRoute
        app={routeApp(frameRouteProject)}
        composition={{
          Workspace: FrameWorkspace,
          SearchDialog: () => null,
          CommandSurfaces: InitialFitCommandSurfaces,
          initialFrameSize: { width: 0, height: 0 },
          initialCanvasPreferences: {
            ...DEFAULT_CANVAS_PREFERENCES,
            viewport: { x: 0, y: 0, k: 1 },
            minimapOpen: false,
          },
          initialContextMenu: { kind: "context", selection: null, screen: { x: 10, y: 10 }, world: { x: 10, y: 10 } },
          onPresentationApplied: (presentation, source) => initialFrameRouteApplied.push({
            source,
            presentation: structuredClone(presentation),
          }),
        }}
      />
    ));
    await tick();
    await tick();
    const initialFrameSubscriptions = frameObserverSubscriptions;
    const initialDeferredFitApplied = initialFitTriggered
      && initialFrameRouteApplied.some(({ source }) => source === "fit");
    const beforeInitialEqualRenders = frameWorkspaceRenders;
    flushSync(() => frameObservers.at(-1).emit(640, 360));
    await tick();
    const observerInitialEqualWasGated = frameWorkspaceRenders === beforeInitialEqualRenders;
    const subscriptionsAfterInitialMeasurement = frameObserverSubscriptions;

    const beforeObserverEqualRenders = frameWorkspaceRenders;
    flushSync(() => frameObservers.at(-1).emit(640, 360));
    await tick();
    const observerEqualFrameWasGated = frameWorkspaceRenders === beforeObserverEqualRenders
      && frameObserverSubscriptions === subscriptionsAfterInitialMeasurement;

    const beforeChangedFrameRenders = frameWorkspaceRenders;
    flushSync(() => frameObservers.at(-1).emit(648, 360));
    await tick();
    const changedFrameProducedUpdate = frameWorkspaceRenders > beforeChangedFrameRenders
      && frameObserverSubscriptions === subscriptionsAfterInitialMeasurement;
    flushSync(() => frameRouteRoot.unmount());

    // Initial measurement must not depend on ResizeObserver existing. This
    // mounts the real canvas against the fixed 640x360 harness box.
    window.ResizeObserver = undefined;
    const fallbackFrameSizes = [];
    const fallbackRoot = createRoot(document.getElementById("frame-fallback-root"));
    flushSync(() => fallbackRoot.render(
      <ArchitectureCanvas
        architecture={frameRouteProject.architecture}
        selected={null}
        onSelect={() => {}}
        initialViewport={{ x: 0, y: 0, k: 1 }}
        onFrameSizeChange={(size) => fallbackFrameSizes.push(size)}
      />
    ));
    await tick();
    const observerAbsentInitialMeasurement = fallbackFrameSizes.some(
      (size) => size.width === 640 && size.height === 360,
    );
    flushSync(() => fallbackRoot.unmount());

    // Captured pointer-up is retargeted to the canvas root, not the painted
    // background child that initiated the pan draft. Exercise the real React
    // handlers across placement, inactive clear, moved pan, and non-pan draft.
    const pointerSelections = [];
    const pointerRequests = [];
    const pointerRoot = createRoot(document.getElementById("pointer-root"));
    const originalSetPointerCapture = HTMLElement.prototype.setPointerCapture;
    HTMLElement.prototype.setPointerCapture = () => {};
    function renderPointerCanvas(activePlacement) {
      flushSync(() => pointerRoot.render(
        <ArchitectureCanvas
          architecture={frameRouteProject.architecture}
          selected={{ kind: "element", id: "frame-project-one" }}
          interactive
          onSelect={(selection) => pointerSelections.push(selection)}
          onCommand={() => {}}
          onRequest={(request) => pointerRequests.push(request)}
          activePlacement={activePlacement}
          initialViewport={{ x: 0, y: 0, k: 1 }}
        />
      ));
    }
    function pointerEvent(type, target, pointerId, x, y) {
      flushSync(() => target.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        button: 0,
        buttons: type === "pointerup" ? 0 : 1,
        pointerId,
        isPrimary: true,
        clientX: x,
        clientY: y,
      })));
    }

    renderPointerCanvas(true);
    let capturedCanvas = document.querySelector("#pointer-root .architecture-canvas");
    let capturedBackground = document.querySelector("#pointer-root .architecture-canvas-grid");
    pointerEvent("pointerdown", capturedBackground, 101, 120, 100);
    pointerEvent("pointerup", capturedCanvas, 101, 120, 100);
    const activePlacementEmittedAdd = pointerRequests.at(-1)?.kind === "add-at";

    renderPointerCanvas(false);
    capturedCanvas = document.querySelector("#pointer-root .architecture-canvas");
    capturedBackground = document.querySelector("#pointer-root .architecture-canvas-grid");
    const beforeInactiveClear = pointerSelections.length;
    pointerEvent("pointerdown", capturedBackground, 102, 140, 120);
    pointerEvent("pointerup", capturedCanvas, 102, 140, 120);
    const inactiveCapturedClickCleared = pointerSelections.length === beforeInactiveClear + 1
      && pointerSelections.at(-1) === null;

    const beforeMovedPan = pointerSelections.length;
    pointerEvent("pointerdown", capturedBackground, 103, 160, 140);
    pointerEvent("pointermove", capturedCanvas, 103, 180, 160);
    pointerEvent("pointerup", capturedCanvas, 103, 180, 160);
    const movedPanPreservedSelection = pointerSelections.length === beforeMovedPan;

    const beforeNodeDraft = pointerSelections.length;
    const node = document.querySelector('#pointer-root [data-testid="architecture-node-frame-project-one"]');
    pointerEvent("pointerdown", node, 104, 200, 180);
    pointerEvent("pointerup", capturedCanvas, 104, 200, 180);
    const nonPanDraftPreservedSelection = pointerSelections.length === beforeNodeDraft;
    flushSync(() => pointerRoot.unmount());
    HTMLElement.prototype.setPointerCapture = originalSetPointerCapture;

    // Exercise the real provider: either lifecycle wiring or dirty-revision tracking
    // missing would lose these edits before the 700 ms autosave debounce fires.
    const projectHost = document.createElement("div");
    document.body.append(projectHost);
    let liveApp;
    function ProjectSaveProbe() {
      liveApp = useApp();
      return liveApp.view === "assurance" ? <Assurance /> : <span>{liveApp.current?.name ?? "No analysis"}</span>;
    }
    const projectRoot = createRoot(projectHost);
    flushSync(() => projectRoot.render(<StrictMode><AppProvider><ProjectSaveProbe /></AppProvider></StrictMode>));
    const created = await liveApp.createProject({ name: "Shutdown test", vehicleType: "passenger", description: "" });
    const storedName = () => JSON.parse(localStorage.getItem("tara-agent.projects.v1") ?? "[]")
      .find((project) => project.id === created.id)?.name;
    flushSync(() => liveApp.mutateProject((project) => { project.name = "Before unload"; }));
    const beforeUnloadWasPending = storedName() === "Shutdown test";
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const beforeUnloadSaved = storedName() === "Before unload";
    flushSync(() => liveApp.mutateProject((project) => { project.name = "Before pagehide"; }));
    window.dispatchEvent(new Event("pagehide"));
    const pagehideSaved = storedName() === "Before pagehide";
    const goals = ["first", "second"].map(id => newGoal({ id, statement: "Display timing" }));
    const claims = goals.map(goal => newClaim({ id: "review-" + goal.id, statement: "Workshop notes", goalId: goal.id }));
    flushSync(() => {
      liveApp.mutateProject(project => { project.assurance = { goals, claims }; });
      liveApp.setPendingSelection({ kind: "goal", view: "assurance", id: "second", label: "Display timing", context: "" });
      liveApp.setView("assurance");
    });
    const activeRow = () => projectHost.querySelector(".assurance-record-row.active")?.id;
    await modalTick();
    const openedGoal = activeRow();
    const linked = projectHost.querySelector('[aria-label="Claims linked to goal"] li button');
    flushSync(() => linked?.click());
    await modalTick();
    const openedClaim = activeRow();
    const returnToGoal = [...projectHost.querySelectorAll("button")].find(button => button.textContent === "Open linked goal");
    flushSync(() => returnToGoal?.click());
    await modalTick();
    const returnedGoal = activeRow();
    flushSync(() => projectRoot.unmount());

    let onboarding;
    try { onboarding = await checkOnboarding(); } catch (error) { onboarding = { error: String(error) }; }
    let threatReading;
    try { threatReading = await checkThreatReading(); } catch (error) { threatReading = { error: String(error) }; }
    document.getElementById("result").textContent = JSON.stringify({
      onboarding,
      threatReading,
      claimNavigation: [openedGoal, openedClaim, returnedGoal],
      projectShutdown: { beforeUnloadWasPending, beforeUnloadSaved, pagehideSaved },
      removeCalls,
      focusAfterCancel,
      focusAfterRemove,
      labels,
      applyCalls,
      resets: [firstReset, secondReset],
      emptyDisabled: selectors[1].disabled,
      modalRestoration,
      frameMeasurement: {
        initialFrameSubscriptions,
        initialDeferredFitApplied,
        observerInitialEqualWasGated,
        subscriptionsAfterInitialMeasurement,
        observerEqualFrameWasGated,
        changedFrameProducedUpdate,
        observerAbsentInitialMeasurement,
      },
      capturedPointerUp: {
        activePlacementEmittedAdd,
        inactiveCapturedClickCleared,
        movedPanPreservedSelection,
        nonPanDraftPreservedSelection,
      },
      routeLifecycle: {
        projectTransitionCancelled,
        oldSameProjectFramePreservedReplacement,
        deferredFitApplied,
        savedCancelledSearch,
        replacementSelection,
        backViewport,
        forwardSelection,
        branchClearedForward,
        manualCancelledSearch,
        layersCancelledSearch,
        fitReplacedSearch,
        routeUndoCancelledBeforeApp,
        routeRedoCancelledBeforeApp,
        globalUndoRevisionCancelled,
        globalRedoRevisionCancelled,
        sameProjectModelReplacementCancelled,
        cancelledFrameDidNotPrimeFit,
        cancelledFrameNextFitApplied,
        consumedReplacementFrameDidNotClearSize,
        nonPositiveStaleFrameDidNotMutate,
        nonPositiveStaleFramePreservedReplacement,
        firstSavedViewPreservedPending,
        savedOnlyRevisionPreservedPending,
        futureLensRevisionPreservedPending,
        architectureRevisionCancelled: architectureRevision.cancelled,
        architectureRevisionDidNotPrimeFit,
        layoutRevisionCancelled: layoutRevision.cancelled,
        groupRevisionCancelled: groupRevision.cancelled,
        lockRevisionCancelled: lockRevision.cancelled,
        unmountedRetainedFrameWasInert,
      },
    });
  `);

  await build({
    root: testDir,
    base: "./",
    configFile: false,
    logLevel: "error",
    plugins: [react()],
    resolve: { dedupe: ["react", "react-dom"] },
    build: { outDir: path.join(testDir, "dist"), emptyOutDir: true },
  });

  const distDir = path.join(testDir, "dist");
  const server = createServer(async (request, response) => {
    const requestPath = request.url === "/" ? "/index.html" : request.url;
    const filePath = path.join(distDir, requestPath.replace(/^\//, ""));
    try {
      const body = await readFile(filePath);
      response.setHeader("Content-Type", filePath.endsWith(".js") ? "text/javascript" : filePath.endsWith(".css") ? "text/css" : "text/html");
      response.end(body);
    } catch {
      response.statusCode = 404;
      response.end("Not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    await new Promise((resolve) => server.close(resolve));
    throw new Error("browser harness server did not bind a TCP port");
  }
  let html;
  try {
    html = await runBrowser(chrome, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--virtual-time-budget=5000",
      "--dump-dom",
      `http://127.0.0.1:${address.port}/`,
    ], resolvedBrowserTimeoutMs);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  const serialized = html.match(/<pre id="result">([^<]+)<\/pre>/)?.[1];
  if (!serialized || serialized === "pending") {
    throw new Error(`browser harness did not finish: ${html.slice(-2000)}`);
  }
  const result = JSON.parse(serialized.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));

  if (JSON.stringify(result.projectShutdown) !== JSON.stringify({
    beforeUnloadWasPending: true, beforeUnloadSaved: true, pagehideSaved: true,
  })) throw new Error(`Project shutdown persistence mismatch: ${JSON.stringify(result.projectShutdown)}`);

  if (result.onboarding !== true) throw new Error(`Onboarding interaction failure: ${JSON.stringify(result.onboarding)}`);

  if (result.threatReading !== true) throw new Error(`Threat reading interaction failure: ${JSON.stringify(result.threatReading)}`);

  const expectedNavigation = ["assurance-goal-row-second", "assurance-claim-row-review-second", "assurance-goal-row-second"];
  if (JSON.stringify(result.claimNavigation) !== JSON.stringify(expectedNavigation)) {
    throw new Error(`Linked claim navigation mismatch: ${JSON.stringify(result.claimNavigation)}`);
  }

  const expectedLabels = [
    "Apply saved view Alpha", "Update saved view Alpha", "Rename saved view Alpha", "Duplicate saved view Alpha", "Remove saved view Alpha",
    "Apply saved view Gamma", "Update saved view Gamma", "Rename saved view Gamma", "Duplicate saved view Gamma", "Remove saved view Gamma",
  ];
  if (result.focusAfterCancel !== "Remove saved view Beta") throw new Error(`cancel did not restore the remove opener: ${JSON.stringify(result)}`);
  if (JSON.stringify(result.removeCalls) !== JSON.stringify(["beta", "gamma", "alpha"])) throw new Error(`remove callback mismatch: ${JSON.stringify(result)}`);
  if (JSON.stringify(result.focusAfterRemove) !== JSON.stringify(["Saved view Gamma", "Saved view Alpha", "New saved view"])) {
    throw new Error(`post-remove focus did not follow next/previous/create fallback order: ${JSON.stringify(result)}`);
  }
  if (JSON.stringify(result.labels) !== JSON.stringify(expectedLabels)) throw new Error(`saved-view action labels are not unique: ${JSON.stringify(result)}`);
  if (JSON.stringify(result.applyCalls) !== JSON.stringify(["alpha", "alpha"]) || JSON.stringify(result.resets) !== JSON.stringify(["", ""])) {
    throw new Error(`native selector did not reset/reapply: ${JSON.stringify(result)}`);
  }
  if (!result.emptyDisabled) throw new Error(`empty native selector remained enabled: ${JSON.stringify(result)}`);
  const expectedModalRestoration = {
    closeButton: true,
    escape: true,
    backdrop: true,
    directFalse: true,
    initialField: true,
    disabled: true,
    removedOpener: true,
    hiddenAncestor: true,
    newEditorFocus: true,
    disabledFallback: true,
  };
  if (JSON.stringify(result.modalRestoration) !== JSON.stringify(expectedModalRestoration)) {
    throw new Error(`shared Modal focus restoration mismatch: ${JSON.stringify(result)}`);
  }
  const expectedFrameMeasurement = {
    initialFrameSubscriptions: 1,
    initialDeferredFitApplied: true,
    observerInitialEqualWasGated: true,
    subscriptionsAfterInitialMeasurement: 1,
    observerEqualFrameWasGated: true,
    changedFrameProducedUpdate: true,
    observerAbsentInitialMeasurement: true,
  };
  if (JSON.stringify(result.frameMeasurement) !== JSON.stringify(expectedFrameMeasurement)) {
    throw new Error(`Architecture frame measurement ownership mismatch: ${JSON.stringify(result)}`);
  }
  const expectedCapturedPointerUp = {
    activePlacementEmittedAdd: true,
    inactiveCapturedClickCleared: true,
    movedPanPreservedSelection: true,
    nonPanDraftPreservedSelection: true,
  };
  if (JSON.stringify(result.capturedPointerUp) !== JSON.stringify(expectedCapturedPointerUp)) {
    throw new Error(`Architecture captured pointer-up mismatch: ${JSON.stringify(result)}`);
  }
  const expectedRouteLifecycle = {
    projectTransitionCancelled: true,
    oldSameProjectFramePreservedReplacement: true,
    deferredFitApplied: true,
    savedCancelledSearch: true,
    replacementSelection: { kind: "element", id: "project-b-two" },
    backViewport: { x: -333, y: -111, k: 0.75 },
    forwardSelection: { kind: "element", id: "project-b-two" },
    branchClearedForward: true,
    manualCancelledSearch: true,
    layersCancelledSearch: true,
    fitReplacedSearch: true,
    routeUndoCancelledBeforeApp: true,
    routeRedoCancelledBeforeApp: true,
    globalUndoRevisionCancelled: true,
    globalRedoRevisionCancelled: true,
    sameProjectModelReplacementCancelled: true,
    cancelledFrameDidNotPrimeFit: true,
    cancelledFrameNextFitApplied: true,
    consumedReplacementFrameDidNotClearSize: true,
    nonPositiveStaleFrameDidNotMutate: true,
    nonPositiveStaleFramePreservedReplacement: true,
    firstSavedViewPreservedPending: true,
    savedOnlyRevisionPreservedPending: true,
    futureLensRevisionPreservedPending: true,
    architectureRevisionCancelled: true,
    architectureRevisionDidNotPrimeFit: true,
    layoutRevisionCancelled: true,
    groupRevisionCancelled: true,
    lockRevisionCancelled: true,
    unmountedRetainedFrameWasInert: true,
  };
  if (JSON.stringify(result.routeLifecycle) !== JSON.stringify(expectedRouteLifecycle)) {
    throw new Error(`Architecture route lifecycle mismatch: ${JSON.stringify(result)}`);
  }
  console.log("Saved-view, Architecture route, project shutdown, onboarding and threat reading browser DOM interactions passed.");
} finally {
  await rm(testDir, { recursive: true, force: true });
}
