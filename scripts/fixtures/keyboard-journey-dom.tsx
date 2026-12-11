import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import App from "../../src/App";
import type { Project } from "../../src/lib/types";
import { parseProjectFile } from "../../src/lib/project-file";
import "../../src/styles.css";

const trace: string[] = [];
const checks: string[] = [];
let trustedEvents = 0, untrustedEvents = 0, trustedInputs = 0, untrustedInputs = 0;
document.addEventListener("keydown", event => { if (event.isTrusted) trustedEvents++; else untrustedEvents++; }, true);
document.addEventListener("input", event => { if (event.isTrusted) trustedInputs++; else untrustedInputs++; }, true);
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 30));
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const describe = (element: Element | null) => element ? `${element.tagName} ${element.getAttribute("aria-label") ?? element.getAttribute("name") ?? element.textContent?.trim().slice(0, 70)}` : "none";
async function send(route: string, body: object) {
  const response = await fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(await response.text());
  await pause();
}
async function key(key: string, modifiers = 0) { await send("/__key", { key, modifiers }); }
async function waitFor(condition: () => unknown, message: string) {
  const deadline = performance.now() + 5000;
  while (!condition()) { if (performance.now() > deadline) throw new Error(message); await pause(); }
}
const button = (name: string, scope: ParentNode = document) => Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find(element => (element.getAttribute("aria-label") ?? element.textContent?.trim()) === name);
function dialog() { const value = document.querySelector<HTMLElement>('[role="dialog"]'); assert(value, "Expected an open dialog"); return value; }
async function tabTo(target: Element | undefined | null) {
  assert(target instanceof HTMLElement, "Requested keyboard target is missing");
  const visited = new Set<Element | null>();
  for (let i = 0; document.activeElement !== target; i++) {
    assert(i < 160 && !visited.has(document.activeElement), `Target unreachable by Tab: ${describe(target)}; stopped at ${describe(document.activeElement)}`);
    visited.add(document.activeElement); await key("Tab");
  }
  const bounds = target.getBoundingClientRect();
  assert(target.checkVisibility() && bounds.width > 0 && bounds.height > 0 && bounds.top >= -1 && bounds.bottom <= innerHeight + 1 && bounds.left >= -1 && bounds.right <= innerWidth + 1, `Focused control is not fully visible: ${describe(target)}`);
  trace.push(`Tab: ${describe(target)}`);
}
async function activate(target: Element | undefined | null) { await tabTo(target); await key("Enter"); }
async function type(target: Element | undefined | null, text: string) { await tabTo(target); await send("/__text", { text }); }
async function replaceText(target: Element | undefined | null, text: string) {
  assert(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement, "Expected an editable text field");
  await tabTo(target); await key("a", /Mac/.test(navigator.platform) ? 4 : 2);
  assert(target.selectionStart === 0 && target.selectionEnd === target.value.length, "Select-all keyboard command did not select the full value");
  await send("/__text", { text });
  assert(target.value === text, "Browser text input did not replace the selected value");
}
function field(name: string, scope: ParentNode = document) {
  return Array.from(scope.querySelectorAll("label.field")).find(label => label.querySelector(".field-label")?.textContent === name)?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
}
async function navigate(name: string) {
  const nav = document.querySelector('[aria-label="Workspace navigation"]'); assert(nav, "Workspace navigation missing");
  await tabTo(nav.querySelector('.nav-item[tabindex="0"]'));
  for (let i = 0; document.activeElement?.querySelector(".nav-item-label")?.textContent !== name; i++) {
    assert(i < 12, `Navigation destination unavailable: ${name}`); await key("ArrowDown");
  }
  const destination = document.activeElement;
  await key("Enter"); await waitFor(() => !document.querySelector(".view-loading"), "Route did not finish loading");
  assert(document.activeElement === destination, "Sidebar navigation stole focus from its surviving button");
  trace.push(`Navigate: ${name}`);
}
function stored() { return JSON.parse(localStorage.getItem("tara-agent.projects.v1") ?? "[]") as Project[]; }
async function downloaded(extension: string) {
  const deadline = performance.now() + 5000;
  while (performance.now() < deadline) {
    const response = await fetch("/__downloads"); assert(response.ok, "Could not read test downloads");
    const files: { name: string; text: string }[] = await response.json();
    const file = files.find(file => file.name.endsWith(extension)); if (file) return file;
    await pause();
  }
  throw new Error(`Download missing: ${extension}`);
}

async function run() {
  assert(stored().length === 0, "Journey needs a fresh disposable browser profile");
  const root = createRoot(document.getElementById("root")!);
  flushSync(() => root.render(<App />));
  await waitFor(() => button("Start my own assessment"), "First-use choices missing");
  const opener = button("Start my own assessment")!;
  await activate(opener);
  const nameInput = dialog().querySelector<HTMLInputElement>('input[name="name"]')!;
  assert(document.activeElement === nameInput, "Setup did not focus the name field");
  assert(button("Create and define boundary", dialog())?.disabled, "Empty setup can be submitted");
  // Traverse the actual native Tab order, including both wraps, without calling focus().
  for (let i = 0; i < 30; i++) {
    await key("Tab"); assert(dialog().contains(document.activeElement), "Setup Tab escaped its dialog");
    if (document.activeElement === nameInput) break;
    assert(i < 29, "Setup Tab cycle did not return to the name");
  }
  await key("Tab", 8); assert(dialog().contains(document.activeElement), "Setup Shift+Tab escaped its dialog");
  await key("Escape"); assert(!document.querySelector('[role="dialog"]') && document.activeElement === opener, "Setup Escape did not restore opener focus");
  checks.push("setup-dialog");

  await activate(opener);
  await type(dialog().querySelector('input[name="name"]'), "Keyboard assessment");
  await type(dialog().querySelector('input[name="vehicleType"]'), "Connected passenger vehicle");
  await type(dialog().querySelector("textarea"), "Review the diagnostic gateway boundary.");
  await activate(button("Create and define boundary", dialog()));
  await waitFor(() => button("Define system boundary") && !document.querySelector('[role="dialog"]'), "Assessment creation did not open boundary guidance");
  assert(document.activeElement?.id === "main-content", "Creating an assessment did not focus the new workspace");
  await waitFor(() => stored().length === 1, "Created assessment was not stored");
  const projectId = stored()[0].id;
  checks.push("create-assessment");

  await activate(button("Define system boundary"));
  await type(dialog().querySelector("input"), "Diagnostic gateway");
  await type(dialog().querySelector("textarea"), "Routes diagnostic requests; excludes the external tester.");
  await activate(button("Save boundary", dialog()));
  await waitFor(() => button("Add asset") && !document.querySelector('[role="dialog"]'), "Boundary did not open its editor");
  assert(document.activeElement?.getAttribute("aria-label") === "Analysis editor", "Saving the first boundary did not focus its editor");
  checks.push("define-boundary");
  await activate(button("Edit", document.querySelector('[aria-label="Analysis editor"]')!));
  const boundaryName = dialog().querySelector<HTMLInputElement>("input")!;
  await tabTo(boundaryName); await key("Home"); await key("End", 8);
  await send("/__text", { text: "Diagnostic gateway reviewed" });
  await activate(button("Save", dialog()));
  await waitFor(() => !document.querySelector('[role="dialog"]'), "Boundary edit did not close");
  assert(document.activeElement === button("Edit", document.querySelector('[aria-label="Analysis editor"]')!), "Boundary edit did not restore its surviving opener");
  await waitFor(() => stored()[0]?.items[0]?.name === "Diagnostic gateway reviewed", "Boundary edit was not autosaved");
  const mod = /Mac/.test(navigator.platform) ? 4 : 2;
  await navigate("Home");
  await activate(button("Open Keyboard assessment"));
  await waitFor(() => button("Add asset"), "Current assessment did not reopen");
  await key("z", mod);
  await waitFor(() => stored()[0]?.items[0]?.name === "Diagnostic gateway", "Returning via Home lost boundary undo");
  await navigate("Home");
  await activate(button("Open Keyboard assessment"));
  await waitFor(() => button("Add asset"), "Assessment did not reopen after undo");
  await key("z", mod | 8);
  await waitFor(() => stored()[0]?.items[0]?.name === "Diagnostic gateway reviewed", "Returning via Home lost boundary redo");
  checks.push("edit-boundary");
  await activate(button("Add asset"));
  await type(dialog().querySelector("input"), "Routing policy");
  await type(dialog().querySelector("textarea"), "Authenticated diagnostic routing rules.");
  await activate(button("Add asset", dialog()));
  await waitFor(() => !document.querySelector('[role="dialog"]'), "Asset dialog did not close");
  assert(document.activeElement?.getAttribute("aria-label") === "Analysis editor", "Adding an asset did not focus its editor");
  await waitFor(() => stored()[0]?.items[0]?.assets[0]?.name === "Routing policy", "Asset edits were not autosaved");
  const beforeTrash = JSON.stringify(stored()[0]);
  checks.push("add-asset");

  await navigate("Reports");
  await waitFor(() => button("Export report"), "Report studio did not load");
  await activate(button("Export report"));
  await activate(button("Markdown (.md)", dialog()));
  const report = await downloaded(".md");
  assert(report.text.includes("Keyboard assessment") && report.text.includes("Diagnostic gateway reviewed") && report.text.includes("Routing policy") && report.text.includes("Status:** draft"), "Downloaded report omitted assessment content or draft status");
  checks.push("markdown-export");
  await activate(button("Export report"));
  await activate(dialog().querySelector("summary"));
  await activate(button("Export project package (.json)", dialog()));
  const backup = await downloaded(".json"), parsed = parseProjectFile(backup.text);
  assert(parsed.ok && parsed.project.id === projectId && parsed.project.items[0]?.assets[0]?.description === "Authenticated diagnostic routing rules.", "Downloaded backup omitted the stored assessment");
  checks.push("package-export");

  await navigate("Home");
  const removeName = "Move Keyboard assessment to Trash";
  const message = 'Move project "Keyboard assessment" to Trash? You can restore it from Trash on Home.';
  // The in-app confirmation dialog (not a native one): labelled by its title, described by the
  // message, initial focus on the safe choice, Tab trapped, Escape cancels and focus returns.
  const confirmDialog = () => {
    const value = dialog();
    const title = document.getElementById(value.getAttribute("aria-labelledby") ?? "");
    const body = document.getElementById(value.getAttribute("aria-describedby") ?? "");
    assert(value.getAttribute("aria-modal") === "true" && title?.textContent === "Move project to Trash?", "Confirmation dialog is not labelled by its title");
    assert(body?.textContent === message, "Confirmation dialog lost the explanatory message");
    return value;
  };
  await activate(button(removeName));
  await waitFor(() => document.querySelector('[role="dialog"]'), "Move to Trash did not open the confirmation dialog");
  assert(document.activeElement === button("Cancel", confirmDialog()), "Confirmation did not start on its safe choice (Cancel)");
  await key("Tab"); assert(document.activeElement === button("Move to Trash", confirmDialog()), "Tab from Cancel did not reach the confirm button");
  for (let i = 0; i < 3; i++) { await key("Tab"); assert(confirmDialog().contains(document.activeElement), "Confirmation Tab escaped its dialog"); }
  await key("Escape");
  await waitFor(() => !document.querySelector('[role="dialog"]'), "Escape did not close the confirmation");
  assert(stored().some(project => project.id === projectId) && document.activeElement === button(removeName), "Canceling Trash changed the project or lost focus");
  checks.push("cancel-trash");
  await key("Enter");
  await waitFor(() => document.querySelector('[role="dialog"]'), "Move to Trash did not reopen the confirmation dialog");
  assert(document.activeElement === button("Cancel", confirmDialog()), "Reopened confirmation did not start on Cancel");
  await key("Tab"); assert(document.activeElement === button("Move to Trash", confirmDialog()), "Tab from Cancel did not reach the confirm button");
  await key("Enter");
  await waitFor(() => stored().length === 0 && document.activeElement === button("Open Trash"), "Moving to Trash did not preserve a usable focus target");
  await key("Enter");
  await waitFor(() => document.querySelector('.project-trash[aria-busy="false"]'), "Trash did not finish loading");
  await activate(button("Restore Keyboard assessment", dialog()));
  await waitFor(() => document.querySelector(".project-trash")?.textContent?.includes("Restored Keyboard assessment"), "Trash restore did not announce success");
  assert(JSON.stringify(stored()[0]) === beforeTrash, "Trash restore changed assessment content");
  assert(document.activeElement?.classList.contains("project-trash"), "Restore lost focus when its row disappeared");
  await activate(button("Close Trash", dialog()));
  assert(document.activeElement === button("Open Trash"), "Closing Trash did not restore opener focus");
  checks.push("restore-trash");
  await activate(button("Open Keyboard assessment"));
  await waitFor(() => document.querySelector('[aria-label="Analysis editor"]')?.textContent?.includes("Diagnostic gateway"), "Restored assessment did not reopen");
  assert(document.activeElement?.id === "main-content", "Reopening the assessment did not focus its workspace");
  assert(stored()[0].id === projectId && JSON.stringify(stored()[0]) === beforeTrash, "Reopening changed restored content");
  checks.push("reopen-assessment");

  await navigate("Home");
  await activate(button("Create training example"));
  await waitFor(() => document.querySelector('.training-practice h2')?.textContent?.startsWith("Practice 1 of 6"), "Training walkthrough did not start");
  const training = () => stored().find(project => project.trainingExample)!;
  const trainingPath = () => training().items[0].assets[0].threatScenarios[0].attackPaths[0];
  assert(training() && stored().length === 2, "Training must be a separate persisted assessment");
  await activate(button("Open boundary"));
  assert(document.querySelector('[aria-label="Analysis editor"]')?.textContent?.includes("Gateway diagnostic boundary"), "Practice boundary is missing");
  await activate(button("I've reviewed this · Next"));
  await activate(button("Open asset"));
  assert(document.querySelector(".asset-title")?.textContent?.includes("Central gateway routing policy"), "Practice asset is missing");
  await activate(button("I've reviewed this · Next"));
  await activate(button("Open damage scenario"));
  const damageId = training().items[0].assets[0].damageScenarios[0].id;
  const damageRow = document.getElementById(`asset-record-damage-${damageId}`);
  assert(damageRow?.classList.contains("is-selected") && damageRow.textContent?.includes("teaching assumptions"), "Practice did not select the damage and its rationale");
  checks.push("practice-records");

  await activate(button("I've reviewed this · Next"));
  await activate(button("Open attack path"));
  const pathRow = document.getElementById(`asset-record-attackPath-${trainingPath().id}`);
  assert(pathRow && pathRow.classList.contains("is-selected") && pathRow.textContent?.includes("AF 3 · risk 3"), "Training attack path or initial risk is missing");
  const elapsed = pathRow.querySelector<HTMLSelectElement>('select[aria-label^="Elapsed time"]');
  await tabTo(elapsed); await key("5"); await key("Tab");
  trace.push(`Feasibility select after keyboard: ${elapsed?.value}`);
  await waitFor(() => trainingPath().feasibility.elapsedTime === 5, "Keyboard feasibility change did not persist");
  assert(elapsed?.value === "5" && pathRow.textContent?.includes("AF 5 · risk 5"), "Risk did not reflect the changed feasibility rating");
  checks.push("feasibility-rating");

  await activate(button("I've reviewed this · Next"));
  await activate(button("Open treatment decision"));
  await waitFor(() => document.querySelector(".treatment-editor-scroll"), "Practice did not open treatment");
  const originalDecision = JSON.stringify(trainingPath().treatment);
  await replaceText(field("Rationale"), " ");
  assert(button("Save decision")?.disabled, "Whitespace-only treatment rationale can be saved");
  const rationale = "Synthetic keyboard review: share gateway validation with the platform team; verify residual assumptions before release.";
  await replaceText(field("Rationale"), rationale);
  await replaceText(field("Decided by"), "Keyboard practice reviewer (synthetic)");
  const decision = document.querySelector('[role="radiogroup"][aria-label="Risk treatment decision"]')!;
  await tabTo(decision.querySelector('[aria-checked="true"]')); await key("ArrowRight");
  assert(decision.querySelector('[aria-checked="true"]')?.textContent === "Share", "Treatment radio arrow did not change the draft");
  assert(document.querySelector(".treatment-editor-heading")?.textContent?.includes("Unsaved changes") && JSON.stringify(trainingPath().treatment) === originalDecision, "Treatment draft was recorded before Save");
  await navigate("Home"); await navigate("Analysis");
  await activate(button("Open treatment decision"));
  await waitFor(() => field("Rationale")?.value === rationale, "Treatment draft was lost across navigation");
  assert(JSON.stringify(trainingPath().treatment) === originalDecision, "Navigating saved an unrecorded treatment draft");
  checks.push("treatment-draft");
  await activate(button("Save decision"));
  await waitFor(() => trainingPath().treatment?.rationale === rationale && trainingPath().treatment?.option === "share", "Treatment decision was not persisted");
  assert(trainingPath().treatment?.decidedBy === "Keyboard practice reviewer (synthetic)" && !document.querySelector(".treatment-editor-heading")?.textContent?.includes("Unsaved changes"), "Treatment save left stale draft state");
  checks.push("treatment-save");

  await activate(button("Risk register"));
  const registerSearch = () => document.querySelector<HTMLInputElement>('[aria-label="Search risk register"]');
  await type(registerSearch(), "AP-001");
  const reviewDecision = () => button(`Review decision for ${trainingPath().title}`);
  await activate(reviewDecision());
  await activate(button("Back to risk register"));
  assert(registerSearch()?.value === "AP-001" && document.activeElement === reviewDecision(), "Returning from a decision lost the search or keyboard position");
  await activate(button("Clear filters"));
  assert(registerSearch()?.value === "" && document.activeElement === registerSearch(), "Clearing register filters lost keyboard focus");
  checks.push("register-review-return");

  const beforeFinish = JSON.stringify(training());
  await activate(button("I've reviewed this · Next"));
  await activate(button("Open report checks"));
  await waitFor(() => document.querySelector(".report-studio-sidebar"), "Practice did not open report checks");
  assert(document.querySelector(".report-studio-panel-head")?.textContent?.includes("Draft"), "Practice report must remain Draft");
  await activate(button("Finish practice"));
  assert(document.querySelector(".practice-copy")?.textContent?.includes("Practice finished") && document.querySelector(".practice-copy")?.textContent?.includes("does not approve"), "Practice completion did not explain its scope");
  assert(document.activeElement === button("Restart practice"), "Completing practice did not recover focus to Restart");
  assert(JSON.stringify(training()) === beforeFinish && (training().reportStudio?.status ?? "draft") === "draft", "Completing practice changed or approved the assessment");
  assert(JSON.stringify(stored().find(project => project.id === projectId)) === beforeTrash, "Training changed the user's separate assessment");
  checks.push("practice-complete");
  await key("Enter");
  assert(document.querySelector('.training-practice h2')?.textContent?.startsWith("Practice 1 of 6") && document.activeElement === button("Open boundary"), "Restart did not focus the first practice action");
  await activate(button("I've reviewed this · Next"));
  await activate(button("Previous step"));
  assert(document.querySelector('.training-practice h2')?.textContent?.startsWith("Practice 1 of 6") && document.activeElement === button("Open boundary"), "Returning to the first practice step lost focus");
  assert(JSON.stringify(training()) === beforeFinish, "Revisiting practice changed the assessment");
  checks.push("practice-focus-recovery");
  if (!document.querySelector(".report-narrative-review")) await navigate("Reports");
  await activate(document.querySelector(".report-narrative-review > summary"));
  await activate(button("Draft narrative"));
  await waitFor(() => document.querySelector(".report-narrative-evidence > summary"), "Narrative draft did not expose its evidence");
  await activate(document.querySelector(".report-narrative-evidence > summary"));
  const narrativeThreat = () => document.querySelector<HTMLButtonElement>('.report-narrative-evidence button[data-source-kind="threat"]');
  const threatId = narrativeThreat()?.dataset.sourceId;
  assert(threatId, "Draft did not include the training scenario");
  await activate(narrativeThreat());
  await waitFor(() => document.getElementById(`asset-record-threat-${threatId}`)?.classList.contains("is-selected"), "Narrative reference opened the wrong scenario");
  await activate(button("Back to report"));
  assert(document.activeElement === narrativeThreat(), "Returning to the draft lost the evidence reference");
  assert(training().reportStudio?.narrative?.decision.status === "pending", "Inspecting a reference changed the review decision");
  await activate(button("Accept", document.querySelector(".report-narrative-review")!));
  await waitFor(() => training().reportStudio?.narrative?.decision.status === "accepted", "Review decision was not persisted");
  assert(document.activeElement === document.querySelector(".report-narrative-review > summary"), "Accepting the draft lost keyboard focus");
  checks.push("narrative-evidence-return");
  root.unmount();
  return { checks, trace, projectId, downloads: [report.name, backup.name], trustedEvents, untrustedEvents, trustedInputs, untrustedInputs };
}
run().then(result => send("/__result", result), error => send("/__result", { error: String(error?.stack ?? error), checks, trace, focus: describe(document.activeElement), trustedEvents, untrustedEvents, trustedInputs, untrustedInputs }));
