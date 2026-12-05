import { createContrastReviewer, verifyContrastGuard } from "./contrast-review";
import { boundaryPaletteContrast, verifyBoundaryPaletteMath } from "./boundary-palette-contrast";
import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import axe from "axe-core";
import { AppProvider } from "../../src/lib/store";
import { useApp } from "../../src/lib/store-context";
import { Shell } from "../../src/components/Shell";
import { OverlayHost } from "../../src/components/overlay/OverlayHost";
import { Dashboard } from "../../src/views/Dashboard";
import { TARAView } from "../../src/views/TARAView";
import { Settings } from "../../src/views/Settings";
import { Reports } from "../../src/views/Reports";
import { Architecture } from "../../src/views/Architecture";
import { performanceProject } from "./performance";
import "../../src/styles.css";

async function run() {
  // Audit settled theme colors, not transient interpolated colors between two
  // themes. Motion and transition accessibility need their own manual checks.
  const settledStyles = document.createElement("style");
  settledStyles.textContent = "*, *::before, *::after { animation: none !important; transition: none !important; }";
  document.head.append(settledStyles);
  let app: ReturnType<typeof useApp>;
  function Probe() {
    const value = useApp();
    useLayoutEffect(() => { app = value; });
    return <><Shell>{value.view === "dashboard" ? <Dashboard /> : value.view === "settings" ? <Settings /> : value.view === "reports" ? <Reports /> : value.view === "architecture" ? <Architecture /> : <TARAView />}</Shell><OverlayHost /></>;
  }
  const root = createRoot(document.getElementById("root")!);
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 50));
  const results: object[] = [];
  const contrast = createContrastReviewer();
  flushSync(() => root.render(<AppProvider><Probe /></AppProvider>));
  await settle();
  await document.fonts.ready;
  await verifyContrastGuard();
  verifyBoundaryPaletteMath();
  async function scan(screen: string) {
    await settle();
    const focusChecks: { label: string; visible: boolean }[] = [];
    if (screen === "draft-reports" || screen === "training-assessment") {
      const main = document.querySelector<HTMLElement>("#main-content")!;
      const selector = screen === "draft-reports" ? ".report-studio-toolbar [role=tab]" : ".asset-card-heading > button";
      const controls = Array.from(document.querySelectorAll<HTMLButtonElement>(selector));
      if (screen === "draft-reports" ? controls.length !== 5 : controls.length === 0) throw new Error(`Expected focus targets missing in ${screen}`);
      const previous = document.activeElement as HTMLElement | null;
      const scrollTop = main.scrollTop, scrollLeft = main.scrollLeft;
      for (const control of controls) {
        main.scrollLeft = 0;
        control.focus();
        const bounds = control.getBoundingClientRect(), workspace = main.getBoundingClientRect();
        focusChecks.push({ label: control.getAttribute("aria-label") ?? control.textContent ?? "", visible: document.activeElement === control && main.scrollLeft === 0 && bounds.left >= workspace.left - 1 && bounds.right <= workspace.right + 1 });
      }
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      previous?.focus({ preventScroll: true }); main.scrollTop = scrollTop; main.scrollLeft = scrollLeft;
    }
    const result = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    const canvasContrast = screen.startsWith("canvas-") ? ["passes", "violations", "incomplete"].flatMap(status =>
      result[status as "passes" | "violations" | "incomplete"].filter(rule => rule.id === "color-contrast").flatMap(rule => rule.nodes).filter(node =>
        node.target.length === 1 && typeof node.target[0] === "string" && document.querySelector(node.target[0])?.matches(".architecture-zoom-level, .risk-high"))
        .map(node => ({ status, target: node.target, checks: node.any.map(check => ({ id: check.id, data: check.data })) }))) : [];
    const summarize = (items: typeof result.violations) => items.map(item => ({ id: item.id, impact: item.impact, help: item.help, helpUrl: item.helpUrl, nodes: item.nodes.map(node => ({ target: node.target, html: node.html, failureSummary: node.failureSummary })) }));
    const layout = [document.documentElement, document.querySelector<HTMLElement>("#main-content")!, document.querySelector<HTMLElement>(".topbar")!].map(element => ({ element: element.id || element.tagName.toLowerCase(), width: element.clientWidth, scrollWidth: element.scrollWidth }));
    const wide = Array.from(document.querySelectorAll<HTMLElement>("#main-content *, .topbar *")).filter(element => element.checkVisibility() && element.getBoundingClientRect().right > document.querySelector<HTMLElement>("#main-content")!.getBoundingClientRect().right + 1).map(element => ({ tag: element.tagName, className: element.className, width: element.getBoundingClientRect().width, right: element.getBoundingClientRect().right, text: element.textContent?.slice(0, 90) })).slice(0, 20);
    const boundaryPalettes = screen.startsWith("canvas-") ? boundaryPaletteContrast() : [];
    results.push({ screen, theme: app.theme, layout, wide, focusChecks, canvasContrast, boundaryPalettes, violations: summarize(result.violations), incomplete: summarize(result.incomplete) });
    await contrast.review(screen, app.theme, result);
    if (new URL(location.href).searchParams.get("preview") === `${screen}:${app.theme}`) {
      if (screen === "training-assessment") document.querySelector(".asset-card-grid")?.scrollIntoView({ block: "center" });
      document.getElementById("result")!.textContent = JSON.stringify({ preview: true, viewport: { width: innerWidth, height: innerHeight }, results });
      await new Promise(() => {});
    }
  }
  async function scanTrash(screen: string, expectedName?: string) {
    const trash = document.querySelector<HTMLButtonElement>('button[aria-label="Open Trash"]');
    if (!trash) throw new Error("Trash opener missing");
    trash.focus();
    flushSync(() => trash.click());
    const deadline = performance.now() + 3000;
    while (document.querySelector('.project-trash')?.getAttribute("aria-busy") !== "false") {
      if (performance.now() >= deadline) throw new Error("Trash did not finish loading");
      await settle();
    }
    const contents = document.querySelector('.project-trash')!;
    if (contents.querySelector('[role="alert"]')) throw new Error("Trash contains a storage error or warning");
    if (expectedName) {
      if (!Array.from(contents.querySelectorAll("h3")).some(heading => heading.textContent === expectedName)) throw new Error(`Trash fixture missing: ${expectedName}`);
    } else if (!contents.textContent?.includes("Trash is empty.")) throw new Error("Expected empty Trash");
    await scan(screen);
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog?.contains(document.activeElement)) throw new Error("Trash did not receive keyboard focus");
    const close = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(button => button.textContent === 'Close Trash');
    if (!close) throw new Error("Trash close action missing");
    flushSync(() => close.click());
    await settle();
    await contrast.afterDialogClosed();
    if (document.activeElement !== trash) throw new Error("Trash did not restore keyboard focus");
  }
  for (const theme of ["dark", "light"] as const) {
    flushSync(() => { app.setTheme(theme); app.setView("dashboard"); });
    await scan("empty-home");
    await scanTrash("empty-trash-dialog");
    for (const overlay of ["palette", "shortcuts"] as const) {
      flushSync(() => app.openOverlay(overlay));
      await scan(overlay);
      flushSync(() => app.closeOverlay());
      await settle();
      await contrast.afterDialogClosed();
    }
    flushSync(() => app.setView("settings"));
    await scan("settings");
    flushSync(() => app.setView("reports"));
    await scan("empty-reports");
  }
  const fixture = await app!.createProject({ name: "Accessibility practice", vehicleType: "Passenger car", description: "Synthetic assessment", template: "gateway-training" });
  if (!fixture) throw new Error("Could not create synthetic assessment");
  for (const theme of ["dark", "light"] as const) {
    flushSync(() => { app.setTheme(theme); app.setView("tara"); });
    await scan("training-assessment");
    flushSync(() => app.setView("reports"));
    await scan("draft-reports");
    const sections = document.querySelectorAll<HTMLDetailsElement>(".report-review-notes, .report-passed-checks");
    if (!sections.length) throw new Error("Expandable report checks missing");
    for (const section of sections) section.open = true;
    await scan("expanded-report-checks");
    flushSync(() => app.setView("architecture"));
    await settle();
    if (!app!.current?.architecture?.elements.length) throw new Error("Canvas model fixture must contain real elements");
    const canvasTab = (label: string) => {
      const tab = document.querySelector<HTMLButtonElement>(`[role="tab"][aria-label="${label}"]`);
      if (!tab || tab.disabled) throw new Error(`Missing available Canvas tab: ${label}`);
      return tab;
    };
    flushSync(() => canvasTab("Add objects").click());
    const design = document.querySelector<HTMLButtonElement>('[role="tab"][data-tab-key="design"]');
    const analyze = document.querySelector<HTMLButtonElement>('[role="tab"][data-tab-key="analyze"]');
    if (!design || !analyze) throw new Error("Canvas mode tabs missing");
    flushSync(() => design.click());
    if (!document.querySelector('.tara-canvas-system-content') || design.getAttribute("aria-selected") !== "true") throw new Error("Canvas Design fixture missing");
    await scan("canvas-design");
    flushSync(() => analyze.click());
    if (!document.querySelector('.tara-canvas-analysis-content') || analyze.getAttribute("aria-selected") !== "true") throw new Error("Canvas Analyze fixture missing");
    await scan("canvas-analyze");
    const collapse = document.querySelector<HTMLButtonElement>('button[aria-label="Collapse canvas tools"]');
    if (!collapse) throw new Error("Open Canvas tools fixture missing");
    flushSync(() => collapse.click());
    if (!document.querySelector<HTMLElement>('.tara-canvas-rail-panel')?.hidden || collapse.getAttribute("aria-expanded") !== "false") throw new Error("Collapsed Canvas tools fixture missing");
    await scan("canvas-collapsed-tools");
    flushSync(() => app.setView("dashboard"));
    await scan("portfolio");
  }
  if (!await app!.deleteProject(fixture.id)) throw new Error("Could not create synthetic Trash fixture");
  for (const theme of ["dark", "light"] as const) {
    flushSync(() => { app.setTheme(theme); app.setView("dashboard"); });
    await settle();
    await scanTrash("populated-trash-dialog", fixture.name);
  }
  if (!await app!.importProject(performanceProject(100))) throw new Error("Could not create paginated search fixture");
  for (const theme of ["dark", "light"] as const) {
    flushSync(() => { app.setTheme(theme); app.openOverlay("search"); });
    await scan("paginated-search");
    if (!document.querySelector('.cmdpal-pagination')) throw new Error("Search pagination missing");
    flushSync(() => app.closeOverlay());
    await settle();
    await contrast.afterDialogClosed();
  }
  const result = { axeVersion: axe.version, viewport: { width: innerWidth, height: innerHeight }, results, contrastReviews: contrast.finish() };
  flushSync(() => root.unmount());
  document.getElementById("result")!.textContent = JSON.stringify(result);
}

void run().catch(error => { document.getElementById("result")!.textContent = JSON.stringify({ error: String(error?.stack ?? error) }); });
