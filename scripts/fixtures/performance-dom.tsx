import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { performanceProject } from "./performance";
import { AppProvider } from "../../src/lib/store";
import { useApp } from "../../src/lib/store-context";
import { Shell } from "../../src/components/Shell";
import { Dashboard } from "../../src/views/Dashboard";
import { TARAView } from "../../src/views/TARAView";
import { GlobalSearch } from "../../src/components/overlay/GlobalSearch";
import { OverlayListbox } from "../../src/components/overlay/listbox";
import { parseProjectFile } from "../../src/lib/project-file";
import "../../src/styles.css";

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const layout = () => document.getElementById("root")!.getBoundingClientRect();
const time = async (action: () => unknown | Promise<unknown>) => {
  const start = performance.now();
  await action();
  layout();
  return performance.now() - start;
};

async function run() {
  const sampling = {
    warmupRuns: Number(document.body.dataset.warmupRuns),
    measuredRuns: Number(document.body.dataset.measuredRuns),
  };
  if (sampling.warmupRuns !== 1 || sampling.measuredRuns !== 20) throw new Error("Invalid benchmark sampling configuration");
  const results = [];
  for (const size of [100, 1000]) {
    const trials = [];
    for (let trial = -sampling.warmupRuns; trial < sampling.measuredRuns; trial++) {
      // This page is served on a fresh origin in a disposable browser profile.
      localStorage.clear();
      let app: ReturnType<typeof useApp>;
      function Probe() {
        const value = useApp();
        useLayoutEffect(() => { app = value; });
        return <Shell>{value.current ? <TARAView /> : <Dashboard />}</Shell>;
      }
      const root = createRoot(document.getElementById("root")!);
      const mountMs = await time(async () => { flushSync(() => root.render(<AppProvider><Probe /></AppProvider>)); await frame(); });
      const project = performanceProject(size);
      const serialized = JSON.stringify(project);
      const importAndRenderMs = await time(async () => {
        const parsed = parseProjectFile(serialized);
        if (!parsed.ok || !await app.importProject(parsed.project)) throw new Error(`Could not import ${size}-threat fixture`);
        await frame();
      });
      const edits: number[] = [];
      for (let n = 0; n < 5; n++) {
        edits.push(await time(() => flushSync(() => app.mutateProject(p => { p.items[0].description = `Trial ${trial} edited revision ${n}`; }, "Edit boundary"))));
      }
      const saveMs = await time(() => app.saveNow());
      const stored = JSON.parse(localStorage.getItem("tara-agent.projects.v1") ?? "[]");
      if (stored[0]?.items[0].description !== `Trial ${trial} edited revision 4`) throw new Error("Timed save did not persist the latest edit");
      const reopenMs = await time(async () => { await app.closeProject(); await app.openProject(project.id); await frame(); });
      if (app!.current?.items[0].description !== `Trial ${trial} edited revision 4`) throw new Error("Reopened project lost the latest edit");
      if (trial >= 0) trials.push({ mountMs, importAndRenderMs, editMs: edits, saveMs, reopenMs });
      await app!.saveNow();
      flushSync(() => root.unmount());
      await frame();
    }
    results.push({ threats: size, scope: "Real browser provider and localStorage", trials });
  }
  const search = [];
  for (const size of [100, 1000, 5000]) {
    const trials = [];
    for (let trial = -sampling.warmupRuns; trial < sampling.measuredRuns; trial++) {
      const root = createRoot(document.getElementById("root")!);
      const project = performanceProject(size);
      let selected = "";
      const openMs = await time(() => flushSync(() => root.render(<GlobalSearch project={project} onSelect={hit => { selected = hit.id; }} onClose={() => {}} />)));
      const input = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
      if (!input) throw new Error("Search input missing");
      const initialOptions = document.querySelectorAll('[role="option"]').length;
      if (initialOptions > 200) throw new Error("Search rendered an unbounded result list");
      const key = (value: string) => flushSync(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true })));
      const active = () => document.getElementById(input.getAttribute("aria-activedescendant") ?? "");
      const firstId = active()?.id;
      key("ArrowUp");
      if (active()?.id !== `global-search-option-flow-flow-${size / 10 - 1}`) throw new Error("Keyboard wrap did not reach the final result");
      key("ArrowDown");
      if (active()?.id !== firstId) throw new Error("Keyboard wrap did not return to the first result");
      const lastOnFirstPage = Array.from(document.querySelectorAll('[role="option"]')).pop()!.id;
      const next = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "Next results");
      if (!next) throw new Error("Result paging action missing");
      flushSync(() => next.click());
      if (document.activeElement !== input) throw new Error("Paging lost keyboard focus");
      const firstOnSecondPage = active()?.id;
      if (!firstOnSecondPage || firstOnSecondPage === firstId) throw new Error("Next results did not advance");
      key("ArrowUp");
      if (active()?.id !== lastOnFirstPage) throw new Error("ArrowUp skipped the preceding page boundary");
      key("ArrowDown");
      if (active()?.id !== firstOnSecondPage) throw new Error("ArrowDown skipped the next page boundary");
      const previous = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "Previous results");
      flushSync(() => previous!.click());
      if (active()?.id !== firstId || document.activeElement !== input) throw new Error("Previous results did not return to the first page with focus");
      flushSync(() => next.click());
      const queryMs = await time(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "gateway firmware");
        flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true })));
      });
      if (input.value !== "gateway firmware") throw new Error("Query did not update");
      if (!document.querySelector('.cmdpal-pagination')?.textContent?.includes("1–200 of")) throw new Error("Changed query did not reset pagination");
      if (trial >= 0) trials.push({ openMs, queryMs, initialOptions, matchedOptions: document.querySelectorAll('[role="option"]').length });
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, `AP-${size * 2}`);
      flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true })));
      key("Enter");
      if (selected !== `path-${size - 1}-1`) throw new Error("Search did not select a record beyond the first result page");
      flushSync(() => root.unmount());
      await frame();
    }
    search.push({ threats: size, trials });
  }
  // The shared listbox also serves disabled commands. A page containing only
  // disabled options must stay reachable without making them selectable.
  const root = createRoot(document.getElementById("root")!);
  const items = Array.from({ length: 601 }, (_, id) => ({ id, disabled: id >= 200 && id < 400 }));
  let selections = 0;
  flushSync(() => root.render(<OverlayListbox items={items} query="" onQueryChange={() => {}}
    placeholder="Commands" listboxId="disabled-page" listboxLabel="Commands" emptyMessage="No commands"
    idOf={item => `disabled-option-${item.id}`} groupOf={() => ({ key: "commands", label: "Commands" })}
    isDisabled={item => item.disabled} onSelect={() => { selections++; }} onClose={() => {}}
    renderOption={item => `Command ${item.id}`} optionClassName={() => "cmdpal-option"} />));
  const input = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
  const next = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "Next results")!;
  const key = (key: string) => flushSync(() => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  flushSync(() => next().click());
  if (input.hasAttribute("aria-activedescendant")) throw new Error("Disabled page advertised an active option");
  key("Enter");
  if (selections) throw new Error("Enter selected a disabled option");
  key("ArrowDown");
  if (input.getAttribute("aria-activedescendant") !== "disabled-option-400") throw new Error("ArrowDown did not leave the disabled page correctly");
  const previous = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "Previous results")!;
  flushSync(() => previous.click());
  key("ArrowUp");
  if (input.getAttribute("aria-activedescendant") !== "disabled-option-199") throw new Error("ArrowUp did not leave the disabled page correctly");
  flushSync(() => root.unmount());
  return { sampling, userAgent: navigator.userAgent, viewport: { width: innerWidth, height: innerHeight }, scope: "Real clock; browser render/layout and localStorage, not native startup or IPC", provider: results, search };
}

void run().then(result => fetch(document.body.dataset.resultPath!, { method: "POST", body: JSON.stringify(result) }), error => fetch(document.body.dataset.resultPath!, { method: "POST", body: JSON.stringify({ error: String(error?.stack ?? error) }) }));
