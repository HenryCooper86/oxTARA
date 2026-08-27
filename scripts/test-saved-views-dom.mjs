import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  "/usr/bin/chromium",
].filter(Boolean);
const chrome = chromeCandidates.find((candidate) => {
  try {
    execFileSync("test", ["-x", candidate]);
    return true;
  } catch {
    return false;
  }
});

if (!chrome) throw new Error("Chrome/Chromium is required for the saved-view DOM interaction test");

// Keep the temporary Vite root beneath the repository so bare React imports
// resolve through the existing node_modules without adding a test-only copy.
const testDir = await mkdtemp(path.join(repoRoot, ".tara-saved-view-dom-"));
try {
  await writeFile(path.join(testDir, "index.html"), '<div id="root"></div><div id="empty-root"></div><div id="route-root"></div><pre id="result">pending</pre><script type="module" src="/harness.tsx"></script>');
  await writeFile(path.join(testDir, "harness.tsx"), `
    import React, { useState } from "react";
    import { flushSync } from "react-dom";
    import { createRoot } from "react-dom/client";
    import { CanvasSavedViewsPanel } from ${JSON.stringify(path.join(repoRoot, "src/components/canvas/CanvasSavedViewsPanel.tsx"))};
    import { CanvasSavedViewSelector } from ${JSON.stringify(path.join(repoRoot, "src/components/canvas/CanvasSavedViewSelector.tsx"))};
    import { ArchitectureRoute } from ${JSON.stringify(path.join(repoRoot, "src/views/Architecture.tsx"))};
    import { newProject } from ${JSON.stringify(path.join(repoRoot, "src/lib/engine.ts"))};
    import { DEFAULT_CANVAS_PREFERENCES } from ${JSON.stringify(path.join(repoRoot, "src/lib/tara-canvas.ts"))};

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

    const routeApplied = [];
    let routeWorkspace;
    let routeSearch;
    let routeCommands;
    const RouteWorkspace = (props) => { routeWorkspace = props; return <div data-route-workspace />; };
    const RouteSearch = (props) => { routeSearch = props; return null; };
    const RouteCommands = (props) => { routeCommands = props; return null; };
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
    function routeApp(project) {
      return {
        current: project, pendingSelection: null, feasibilityMethod: "max", saveState: "idle",
        canUndo: false, canRedo: false, overlay: null,
        executeCanvasCommand: () => ({ status: "rejected", affectedRefs: [], warnings: [], reason: "browser probe" }),
        mutateProject: () => {}, toast: () => {}, setView: () => {}, consumePendingSelection: () => null,
        undo: () => undefined, redo: () => undefined, openOverlay: () => {},
        updateCanvasSavedViews: (transform) => { project.canvasWorkspace.savedViews = transform(project.canvasWorkspace.savedViews); },
      };
    }
    const routeRoot = createRoot(document.getElementById("route-root"));
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    async function renderRoute(project) {
      flushSync(() => routeRoot.render(<ArchitectureRoute app={routeApp(project)} composition={routeComposition} />));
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
      flushSync(() => routeSearch.onSelect(hit));
    }

    const projectA = routeProject("project-a");
    const projectB = routeProject("project-b");
    await renderRoute(projectA);
    selectSearch("project-a-one");
    const beforeProjectTransition = routeApplied.length;
    await renderRoute(projectB);
    frame(900, 600);
    await tick();
    const projectTransitionCancelled = routeApplied.length === beforeProjectTransition && commandBar().canNavigateBack === false;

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
    const secondHit = routeSearch.hits.find(({ ref }) => ref.id === "project-b-two");
    flushSync(() => routeSearch.onSelect(secondHit));
    frame(900, 600);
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
    flushSync(() => routeRoot.unmount());

    document.getElementById("result").textContent = JSON.stringify({
      removeCalls,
      focusAfterCancel,
      focusAfterRemove,
      labels,
      applyCalls,
      resets: [firstReset, secondReset],
      emptyDisabled: selectors[1].disabled,
      routeLifecycle: {
        projectTransitionCancelled,
        deferredFitApplied,
        savedCancelledSearch,
        replacementSelection,
        backViewport,
        forwardSelection,
        branchClearedForward,
        manualCancelledSearch,
        layersCancelledSearch,
        fitReplacedSearch,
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
    html = await new Promise((resolve, reject) => {
      const child = spawn(chrome, [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--virtual-time-budget=1000",
        "--dump-dom",
        `http://127.0.0.1:${address.port}/`,
      ]);
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => { stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) resolve(stdout);
        else reject(new Error(`Chrome exited ${code}: ${stderr}`));
      });
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  const serialized = html.match(/<pre id="result">([^<]+)<\/pre>/)?.[1];
  if (!serialized || serialized === "pending") {
    throw new Error(`browser harness did not finish: ${html.slice(-2000)}`);
  }
  const result = JSON.parse(serialized.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));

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
  const expectedRouteLifecycle = {
    projectTransitionCancelled: true,
    deferredFitApplied: true,
    savedCancelledSearch: true,
    replacementSelection: { kind: "element", id: "project-b-two" },
    backViewport: { x: -333, y: -111, k: 0.75 },
    forwardSelection: { kind: "element", id: "project-b-two" },
    branchClearedForward: true,
    manualCancelledSearch: true,
    layersCancelledSearch: true,
    fitReplacedSearch: true,
  };
  if (JSON.stringify(result.routeLifecycle) !== JSON.stringify(expectedRouteLifecycle)) {
    throw new Error(`Architecture route lifecycle mismatch: ${JSON.stringify(result)}`);
  }
  console.log("Saved-view and Architecture route browser DOM interactions passed.");
} finally {
  await rm(testDir, { recursive: true, force: true });
}
