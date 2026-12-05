import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AppProvider } from "../../src/lib/store";
import { useApp } from "../../src/lib/store-context";
import { ArchitectureRoute } from "../../src/views/Architecture";
import { generateThreatsFromArchitecture } from "../../src/lib/dfd";
import { importedArchitectureThreatsByIdentity, syncArchitectureThreat } from "../../src/lib/architecture-threats";
import { generatedThreatIdentity } from "../../src/lib/dfd";

export async function checkThreatReading() {
  const host = document.createElement("div");
  document.body.append(host);
  let latest: ReturnType<typeof useApp>;
  function Probe() {
    const app = useApp();
    useLayoutEffect(() => { latest = app; });
    return app.view === "architecture" ? <ArchitectureRoute app={app} composition={{ initialMode: "analyze" }} /> : <div>Other workspace</div>;
  }
  let renderError = "";
  const root = createRoot(host, { onUncaughtError: error => { renderError = String(error); } });
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 15));
  const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
  const click = async (label: string, scope: ParentNode = host) => {
    const button = Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent?.trim() === label);
    if (!button || button.disabled) throw new Error(`Missing action: ${label}`);
    button.focus(); flushSync(() => button.click()); await settle();
  };
  const change = async (label: string, value: string) => {
    const input = host.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)!;
    check(input, `Missing input ${label}`);
    const prototype = input.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    flushSync(() => input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true })));
    await settle();
  };
  try {
    flushSync(() => root.render(<AppProvider><Probe /></AppProvider>));
    await latest!.createProject({ name: "Reading test", vehicleType: "", description: "", template: "gateway-training" });
    await settle();
    const projectId = latest!.current!.id;
    const original = JSON.stringify(latest!.current);
    flushSync(() => latest.setView("architecture")); await settle();
    const count = host.querySelectorAll('.threat-review-table tbody tr').length;
    check(count > 1, `No generated reading queue: ${renderError || count}`);
    await change("Filter threats by reading state", "unread");
    await click("Mark read and next");
    check(host.querySelectorAll('.threat-review-table tbody tr').length === count - 1, "Read finding remained in unread filter");
    check(host.querySelector('.threat-reading-summary')?.textContent?.includes("1 read"), "Read count did not update");
    const activeTitle = host.querySelector('.threat-review-table button[aria-current="true"] b')?.textContent;
    check(activeTitle === host.querySelector('.threat-inspector h3')?.textContent, "Inspector drifted from visible selected finding");
    await change("Search generated threats", "no-matching-generated-threat-xyz");
    check(!host.querySelector('.threat-inspector h3'), "Hidden finding remained actionable");
    check(!Array.from(host.querySelectorAll('button')).some(b => b.textContent === "Mark read and next"), "Hidden finding could be marked read");
    await click("Clear threat filters");
    check(host.querySelectorAll('.threat-review-table tbody tr').length === count, "Clear filters did not restore findings");
    flushSync(() => latest.setView("library")); await settle();
    flushSync(() => latest.setView("architecture")); await settle();
    check(host.querySelector('.threat-reading-summary')?.textContent?.includes("1 read"), "Reading progress did not resume");
    check(JSON.stringify(latest!.current) === original, "Reading changed engineering records");

    const first = generateThreatsFromArchitecture(latest!.current!.architecture!)[0];
    flushSync(() => latest.mutateProject(p => {
      syncArchitectureThreat(p, first, { itemId: p.items[0].id, assetId: p.items[0].assets[0].id });
    })); await settle();
    const imported = importedArchitectureThreatsByIdentity(latest!.current!).get(generatedThreatIdentity(first))![0];
    await click("Open assessment");
    check(latest!.view === "tara" && latest!.pendingSelection?.id === imported.threat.id && latest!.pendingSelection.assetId === imported.assetId, "Assessment navigation lost its exact target");
    flushSync(() => latest.setView("architecture")); await settle();
    await click("Mark unread");
    check(host.querySelector('.threat-reading-summary')?.textContent?.includes("0 read"), "Mark unread did not reset reading");
    await click("Mark read and next");
    // Copying a model into a separate project must not carry device reading progress.
    await latest!.createProject({ name: "Other reading test", vehicleType: "", description: "", template: "gateway-training" }); await settle();
    flushSync(() => latest.setView("architecture")); await settle();
    check(host.querySelector('.threat-reading-summary')?.textContent?.includes("0 read"), "Reading leaked into another project");
    await latest!.openProject(projectId); await settle();
    flushSync(() => latest.setView("architecture")); await settle();
    check(host.querySelector('.threat-reading-summary')?.textContent?.includes("1 read"), "Original project lost reading progress");
    const originalSetItem = Storage.prototype.setItem;
    try {
      Storage.prototype.setItem = () => { throw new Error("Storage unavailable in test"); };
      await click("Mark unread");
      check(host.querySelector('.threat-reading-summary')?.textContent?.includes("Storage unavailable"), "Storage failure was hidden");
      flushSync(() => latest.setView("library")); await settle();
      flushSync(() => latest.setView("architecture")); await settle();
      check(host.querySelector('.threat-reading-summary')?.textContent?.includes("0 read"), "Session reading was lost when storage failed");
      check(host.querySelector('.threat-reading-summary')?.textContent?.includes("Storage unavailable"), "Storage failure state was lost after navigation");
    } finally { Storage.prototype.setItem = originalSetItem; }
    await change("Filter threats by reading state", "unread");
    for (let i = 0; i < count; i++) await click("Mark read and next");
    await new Promise(resolve => setTimeout(resolve, 30));
    check(!host.querySelector('.threat-review-table tbody tr'), "Unread queue did not finish");
    check(document.activeElement?.getAttribute("aria-label") === "Filter threats by reading state", "Completing the queue lost keyboard focus");
    return true;
  } finally { flushSync(() => root.unmount()); host.remove(); }
}
