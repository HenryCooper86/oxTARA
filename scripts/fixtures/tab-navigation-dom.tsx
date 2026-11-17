import React, { useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AppProvider, useApp, type View } from "../../src/lib/store";
import { Shell } from "../../src/components/Shell";
import { Tabs } from "../../src/components/ui/tabs";
import { tabPanelProps } from "../../src/lib/tab-navigation";
import { Reports } from "../../src/views/Reports";
import { Library } from "../../src/views/Library";
import { Governance } from "../../src/views/Governance";
import { FunctionalSafety } from "../../src/views/FunctionalSafety";
import { Assurance } from "../../src/views/Assurance";
import { ContinuousAssurance } from "../../src/views/ContinuousAssurance";
import "../../src/styles.css";

async function run() {
  let app: ReturnType<typeof useApp>;
  let changeFixture: React.Dispatch<React.SetStateAction<string>>;
  let changeRemoved: React.Dispatch<React.SetStateAction<boolean>>;
  let changeDisabled: React.Dispatch<React.SetStateAction<boolean>>;
  const groups: { label: string; count: number }[] = [];
  let trustedEvents = 0, untrustedEvents = 0;
  const bubbled: { key: string; defaultPrevented: boolean }[] = [];
  document.addEventListener("keydown", event => bubbled.push({ key: event.key, defaultPrevented: event.defaultPrevented }));
  document.addEventListener("keydown", event => { if (event.isTrusted) trustedEvents++; else untrustedEvents++; }, true);
  function Fixture() {
    const [active, setActive] = useState("one"); const [disabled, setDisabled] = useState(true); const [removed, setRemoved] = useState(false);
    useLayoutEffect(() => { changeFixture = setActive; changeDisabled = setDisabled; changeRemoved = setRemoved; }, []);
    return <><button id="before-tabs">Before tabs</button><Tabs panelId="fixture-panel" label="Fixture tabs" active={active} onChange={setActive} tabs={[{ id: "one", label: "One" }, { id: "two", label: "Two", disabled }, ...(!removed ? [{ id: "three", label: "Three" }] : [])]} /><div {...tabPanelProps("fixture-panel", active)}>{active} content</div><button id="after-tabs">After tabs</button></>;
  }
  function Probe() {
    const value = useApp(); useLayoutEffect(() => { app = value; });
    const views: Partial<Record<View, React.ReactNode>> = { dashboard: <Fixture />, reports: <Reports />, library: <Library />, governance: <Governance />, safety: <FunctionalSafety />, assurance: <Assurance />, continuousAssurance: <ContinuousAssurance /> };
    return <Shell>{views[value.view] ?? <p>Test workspace</p>}</Shell>;
  }
  const root = createRoot(document.getElementById("root")!);
  const pause = () => new Promise<void>(resolve => setTimeout(resolve, 25));
  const assert = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
  const key = async (key: string, modifiers = 0) => {
    const before = bubbled.length;
    const response = await fetch("/__key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, modifiers }) });
    if (!response.ok) throw new Error(await response.text()); await pause(); return bubbled.slice(before);
  };
  const group = (label: string) => {
    const list = Array.from(document.querySelectorAll<HTMLDivElement>('[role="tablist"]')).find(item => item.getAttribute("aria-label") === label);
    assert(list, `Named group missing: ${label}`); return list!;
  };
  const buttons = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]')).filter(button => button.closest('[role="tablist"]') === list);
  function verifyPanel(list: HTMLElement) {
    const selected = buttons(list).filter(button => button.getAttribute("aria-selected") === "true");
    assert(selected.length === 1, "Expected one selected tab");
    const active = selected[0]; const panelId = active.getAttribute("aria-controls");
    const panel = panelId ? document.getElementById(panelId) : null;
    assert(panel?.getAttribute("role") === "tabpanel", `Missing panel for ${active.textContent}`);
    assert(panel?.getAttribute("aria-labelledby") === active.id, `Panel label does not match ${active.textContent}`);
    assert(buttons(list).filter(button => button.tabIndex === 0 && !button.disabled).length === 1, "Expected one available tab stop");
    assert(buttons(list).every(button => button.getAttribute("aria-controls") === panelId), "Tabs must reference their existing shared panel");
    return panel!;
  }
  flushSync(() => root.render(<AppProvider><Probe /></AppProvider>)); await pause();
  const list = group("Fixture tabs"), tabs = buttons(list);
  document.getElementById("before-tabs")!.focus(); await key("Tab");
  assert(document.activeElement === tabs[0], "Tab did not enter selected tab");
  await key("ArrowRight");
  assert(document.activeElement === tabs[2], "Right arrow did not skip disabled tab");
  assert(tabs[0].getAttribute("aria-selected") === "true", "Arrow navigation should not activate a heavy panel");
  await key(" "); verifyPanel(list);
  assert(tabs[2].getAttribute("aria-selected") === "true", "Space did not activate tab");
  await key("ArrowRight"); assert(document.activeElement === tabs[0], "Right arrow did not wrap");
  await key("ArrowLeft"); assert(document.activeElement === tabs[2], "Left arrow did not wrap");
  await key("Home"); assert(document.activeElement === tabs[0], "Home did not focus first tab");
  await key("End"); assert(document.activeElement === tabs[2], "End did not focus last tab");
  const upEvents = await key("ArrowUp"); assert(document.activeElement === tabs[2] && upEvents.some(event => event.key === "ArrowUp" && !event.defaultPrevented), "Horizontal tabs consumed vertical movement");
  const modifiedEvents = await key("ArrowLeft", 2); assert(document.activeElement === tabs[2] && modifiedEvents.some(event => event.key === "ArrowLeft" && !event.defaultPrevented), "Modified arrow was intercepted");
  await key("Home"); await key("Enter"); const panel = verifyPanel(list);
  assert(tabs[0].getAttribute("aria-selected") === "true", "Enter did not activate tab");
  await key("Tab"); assert(document.activeElement === panel, "Tab did not leave group for its panel");
  await key("Tab", 8); assert(document.activeElement === tabs[0], "Shift+Tab did not return to selection");
  await key("ArrowRight"); await key("Tab");
  assert(document.activeElement === panel, "Tab from an unselected focused tab stayed inside group");
  await key("Tab", 8); assert(document.activeElement === tabs[0], "Reentry did not restore selected tab");
  flushSync(() => changeFixture("three")); assert(document.activeElement === tabs[2], "External selection did not repair focus inside group");
  document.getElementById("after-tabs")!.focus(); flushSync(() => changeFixture("one"));
  assert(document.activeElement?.id === "after-tabs", "External selection stole editor focus");
  tabs[2].focus(); flushSync(() => changeDisabled(false));
  assert(document.activeElement === tabs[2], "Unrelated availability change moved valid focus");
  tabs[0].focus(); await key("ArrowRight"); assert(document.activeElement === tabs[1], "Newly enabled tab unreachable");
  flushSync(() => changeDisabled(true)); assert(document.activeElement === tabs[0], "Disabling focused tab did not repair focus");

  tabs[2].focus(); flushSync(() => changeRemoved(true));
  assert(document.activeElement === tabs[0], "Removing focused tab did not repair focus");
  flushSync(() => changeRemoved(false));

  const project = await app!.createProject({ name: "Keyboard practice", description: "Synthetic", vehicleType: "Passenger car", template: "gateway-training" });
  assert(project, "Training project missing"); await pause();
  async function exercise(label: string, count: number) {
    const current = group(label); const entries = buttons(current);
    assert(entries.length === count, `Unexpected tabs in ${label}`); verifyPanel(current);
    entries.find(button => button.getAttribute("aria-selected") === "true")!.focus(); await key("Home");
    for (let i = 0; i < count; i++) {
      assert(document.activeElement === entries[i], `${label}: focus on wrong tab ${i}`);
      await key(i % 2 ? " " : "Enter"); verifyPanel(current);
      assert(entries[i].getAttribute("aria-selected") === "true", `${label}: activation failed ${i}`);
      if (label === "Product assurance sections" && entries[i].textContent?.startsWith("Operations")) {
        await exercise("Assurance operation sections", 4);
        entries[i].focus();
      }
      if (i < count - 1) await key("ArrowRight");
    }
    await key("Tab"); assert(!current.contains(document.activeElement), `${label}: Tab trapped inside group`);
    groups.push({ label, count });
  }
  for (const [view, label, count] of [
    ["reports", "Report sections", 5], ["library", "Engineering library sections", 4],
    ["safety", "Functional safety sections", 3], ["assurance", "Assurance sections", 3],
    ["governance", "Local governance sections", 4], ["continuousAssurance", "Product assurance sections", 6],
  ] as const) { flushSync(() => app.setView(view)); await pause(); await exercise(label, count); }
  root.unmount(); return { groups, trustedEvents, untrustedEvents, checks: ["disabled skip", "arrow wrap", "Home/End", "Space/Enter", "manual activation", "Tab exit", "Shift+Tab reentry", "external selection", "disabled focus repair", "preserved valid focus", "removed focus repair", "unhandled key propagation", "nested tab groups", "tab/panel links"] };
}
run().then(result => fetch("/__result", { method: "POST", body: JSON.stringify(result) }), error => fetch("/__result", { method: "POST", body: JSON.stringify({ error: error instanceof Error ? error.stack : String(error) }) }));
