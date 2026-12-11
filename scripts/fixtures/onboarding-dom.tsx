import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ConfirmHost } from "../../src/components/ui";
import { AppProvider } from "../../src/lib/store";
import { useApp } from "../../src/lib/store-context";
import { newAsset, newAttackPath, newDamage, newItem, newProject, newThreat } from "../../src/lib/engine";
import { createProjectBaseline } from "../../src/lib/governance";
import { FunctionalSafety } from "../../src/views/FunctionalSafety";
import { ContinuousAssurance } from "../../src/views/ContinuousAssurance";
import { Library } from "../../src/views/Library";
import { TARAView } from "../../src/views/TARAView";
import { performanceProject } from "./performance";
import { Shell } from "../../src/components/Shell";
import { Dashboard, type PortfolioPosition } from "../../src/views/Dashboard";

/** Runs inside the existing isolated browser harness, never the user's app storage. */
export async function checkOnboarding() {
  const host = document.createElement("div");
  document.body.append(host);
  let latest: ReturnType<typeof useApp>;
  function Probe() {
    const app = useApp();
    const [homePosition, setHomePosition] = React.useState<PortfolioPosition | null>(null);
    useLayoutEffect(() => { latest = app; });
    let workspace: React.ReactNode = <div>Other workspace</div>;
    if (app.view === "tara") workspace = <TARAView />;
    if (app.view === "dashboard") workspace = <Dashboard position={homePosition} onPositionChange={setHomePosition} />;
    if (app.view === "library") workspace = <Library />;
    if (app.view === "safety") workspace = <FunctionalSafety />;
    if (app.view === "continuousAssurance") workspace = <ContinuousAssurance />;
    return <Shell>{workspace}</Shell>;
  }
  const root = createRoot(host);
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 10));
  const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
  const click = async (label: string, scope: ParentNode = host) => {
    const button = Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent?.trim() === label);
    if (!button || button.disabled) throw new Error(`Missing enabled action: ${label}`);
    button.focus();
    flushSync(() => button.click());
    await settle();
  };
  const change = async (label: string | HTMLInputElement, value: string) => {
    const input = typeof label === "string" ? host.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)! : label;
    check(input, `Missing input: ${label}`);
    const prototype = input.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    flushSync(() => input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true })));
    await settle();
  };
  // Supply the file choice in the headless harness. The register still reads and previews it.
  const chooseRegisterFile = async (file: File | null) => {
    const clickElement = HTMLElement.prototype.click;
    HTMLElement.prototype.click = function () {
      if (!(this instanceof HTMLInputElement) || this.type !== "file") return clickElement.call(this);
      if (file) {
        const selected = new DataTransfer();
        selected.items.add(file);
        this.files = selected.files;
      }
      this.dispatchEvent(new Event(file ? "change" : "cancel"));
    };
    try { await click("Import rows…"); }
    finally { HTMLElement.prototype.click = clickElement; }
  };
  const guidedModal = async (action: string, title: string) => {
    const before = JSON.stringify(latest.current);
    await click(action, host.querySelector(".guided-stage-banner")!);
    const dialog = document.querySelector('[role="dialog"]');
    check(dialog?.textContent?.includes(title), `${action} did not open ${title}`);
    check(dialog?.contains(document.activeElement) && document.activeElement?.tagName === "INPUT", `${action} did not focus the form`);
    await click("Cancel", dialog!);
    check(!document.querySelector('[role="dialog"]'), `${action} reopened after cancel`);
    check(JSON.stringify(latest.current) === before, `${action} changed records before Save`);
  };
  try {
    flushSync(() => root.render(<AppProvider><Probe /><ConfirmHost /></AppProvider>));
    const openGuide = async () => {
      await click("Guidance");
      const summary = host.querySelector<HTMLElement>(".engineering-workflow-guide > summary")!;
      if (!summary.closest("details")?.open) flushSync(() => summary.click());
      await settle();
    };
    await openGuide();
    const roleButtons = host.querySelectorAll<HTMLButtonElement>(".engineering-workflow-grid button");
    check(roleButtons.length > 0 && Array.from(roleButtons).every(button => button.disabled), "Project guidance offered record actions without an open analysis");
    await click("Choose or create an analysis");
    await latest!.createProject({ name: "Beginner checks", vehicleType: "", description: "" });
    await settle();
    await openGuide();
    await click("Review controls");
    check(host.querySelector(".controls-register") && !host.querySelector(".controls-table tbody tr[id]"), "A new analysis needs to open its empty controls register");
    await openGuide();
    await click("Open Analysis");
    check(!host.querySelector(".controls-register"), "Normal analysis navigation reopened the earlier controls shortcut");
    flushSync(() => latest.mutateProject(p => { p.items = [newItem({ id: "learn-boundary", name: "Boundary", description: "" })]; }));
    await settle();
    await guidedModal("Describe this boundary", "Edit boundary");
    // Repeated invocation proves the request is consumed, without preventing a new request.
    await guidedModal("Describe this boundary", "Edit boundary");
    flushSync(() => latest.mutateProject(p => { p.items[0].description = "Gateway routing and interfaces"; }));
    await settle();
    await guidedModal("Add your first asset", "Add asset");
    flushSync(() => latest.mutateProject(p => { p.items[0].assets.push(newAsset({ id: "learn-asset", name: "Routing rules" })); }));
    await settle();
    await guidedModal("Describe possible harm", "Add damage scenario");
    await click("Describe possible harm", host.querySelector(".guided-stage-banner")!);
    const activeDialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
    const title = activeDialog().querySelector<HTMLInputElement>("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(title, "Service unavailable");
    flushSync(() => title.dispatchEvent(new Event("input", { bubbles: true })));
    const rate = (category: string, value: string) => {
      const select = activeDialog().querySelector<HTMLSelectElement>(`[aria-label="${category} impact"]`)!;
      select.value = value;
      flushSync(() => select.dispatchEvent(new Event("change", { bubbles: true })));
    };
    check(Array.from(activeDialog().querySelectorAll('select[aria-label$=" impact"]')).every(el => (el as HTMLSelectElement).value === ""), "New damage has a preselected rating");
    rate("Safety", "0");
    await click("Save", activeDialog());
    const partial = latest!.current!.items[0].assets[0].damageScenarios[0].impact;
    check(partial.safety === 0 && partial.financial === null && partial.operational === null && partial.privacy === null, "Saving partial impact lost the distinction between zero and unrated");
    await click("Review impact ratings", host.querySelector(".guided-stage-banner")!);
    check(document.activeElement?.getAttribute("aria-label") === "Financial impact", "Resuming damage assessment did not focus the first missing rating");
    rate("Financial", "1");
    rate("Operational", "0");
    rate("Privacy", "0");
    await click("Save", activeDialog());
    await guidedModal("Add a threat scenario", "Add threat scenario");
    flushSync(() => latest.mutateProject(p => { p.items[0].assets[0].threatScenarios.push(newThreat({ id: "learn-threat", title: "Routing tampering" })); }));
    await settle();
    await guidedModal("Describe an attack path", "Add attack path");
    flushSync(() => latest.mutateProject(p => {
      p.items[0].assets[0].threatScenarios[0].attackPaths.push(newAttackPath({ id: "learn-path", title: "Specific unfinished path", feasibility: { elapsedTime: 0, specialistExpertise: 0, knowledge: 0, windowOfOpportunity: 0, equipment: 0 } }));
    }));
    await settle();
    await click("Review this attack path", host.querySelector(".guided-stage-banner")!);
    check(document.querySelector<HTMLInputElement>('[role="dialog"] input')?.value === "Specific unfinished path", "Opened a different path");
    await click("Cancel", document.querySelector('[role="dialog"]')!);

    flushSync(() => latest.mutateProject(p => {
      p.readinessPolicy = { treatment: "verified" };
      p.items[0].assets[0].damageScenarios[0].impact = { safety: 4, financial: 4, operational: 4, privacy: 4 };
      p.items[0].assets[0].threatScenarios[0].attackPaths[0].feasibility = { elapsedTime: 5, specialistExpertise: 5, knowledge: 5, windowOfOpportunity: 5, equipment: 5 };
    }));
    await settle();
    await click("Add a control", host.querySelector(".guided-stage-banner")!);
    check(document.activeElement?.getAttribute("aria-label") === "Control title", "Missing controls did not open the creation input");

    await latest!.createProject({ name: "Practice test", vehicleType: "", description: "", template: "gateway-training" });
    await settle();
    const practiceId = latest!.current!.id;
    const practiceName = latest!.current!.name;
    const practiceBefore = JSON.stringify(latest!.current);
    await click("Open boundary");
    await click("I've reviewed this · Next");
    await click("Pause practice");
    check(!host.textContent?.includes("Practice 2 of 6"), "Paused practice remained expanded");
    flushSync(() => latest.setView("dashboard"));
    await settle();
    flushSync(() => latest.setView("tara"));
    await settle();
    await click("Resume practice");
    check(host.textContent?.includes("Practice 2 of 6"), "Practice did not resume");
    for (let i = 0; i < 3; i++) await click("I've reviewed this · Next");
    await click("Open treatment decision");
    check(!!host.querySelector('.analysis-treatment'), "Practice did not open treatment editor");
    await click("I've reviewed this · Next");
    await click("Open report checks");
    check(latest!.view === "reports", "Practice did not open Reports");
    await click("Finish practice");
    check(host.textContent?.includes("Practice finished"), "Practice did not finish");
    check(JSON.stringify(latest!.current) === practiceBefore, "Practice changed assessment records");
    await openGuide();
    await click("Review controls");
    check(document.activeElement?.getAttribute("aria-label") === "Search controls register", "ECU guidance did not focus the control search");
    await change("Search controls register", latest!.current!.controls[0].owner!);
    await click("View test", host.querySelector(".controls-table")!);
    const teachingTest = latest!.current!.continuousAssurance!.testEvidence[0];
    check(activeDialog().textContent?.includes(teachingTest.title), "The assigned control opened unrelated evidence");
    flushSync(() => activeDialog().querySelector<HTMLButtonElement>('button[title="Close"]')!.click());
    await settle();
    await openGuide();
    await click("Review test evidence");
    check(document.activeElement?.textContent?.startsWith("Test evidence") && host.querySelector('[role="tabpanel"]')?.textContent?.includes(teachingTest.title), "ECU guidance did not open and focus test evidence");
    await openGuide();
    await click("Review safety links");
    check(document.activeElement?.textContent?.startsWith("TARA interface") && host.querySelector('[role="tabpanel"] .safety-damage-link'), "Safety guidance missed the linked damage scenario");
    check(JSON.stringify(latest!.current) === practiceBefore, "Reading evidence from Guidance changed the assessment");
    // Two same-named events cite the same damage, and both damage records have the same title.
    flushSync(() => latest.mutateProject(p => {
      const event = p.functionalSafety!.hazardousEvents[0];
      const asset = p.items[0].assets[0];
      asset.damageScenarios.push({ ...asset.damageScenarios[0], id: "other-damage" });
      event.linkedDamageScenarioIds.push("other-damage");
      p.functionalSafety!.hazardousEvents.push({ ...structuredClone(event), id: "other-event" });
    }, "Add shared safety evidence"));
    await settle();
    const sharedEvidence = JSON.stringify(latest!.current);
    const interfaceRows = () => host.querySelectorAll<HTMLTableRowElement>(".safety-interface-table tbody tr");
    const followLink = async (scope: ParentNode, index: number) => {
      const link = scope.querySelectorAll<HTMLButtonElement>(".safety-damage-link")[index];
      flushSync(() => link.click()); await settle();
      check(document.getElementById("asset-record-damage-other-damage")?.classList.contains("is-selected"), "A shared link opened the wrong damage scenario");
    };
    await followLink(interfaceRows()[1], 1);
    await click("Back to TARA interface");
    check(document.activeElement === interfaceRows()[1]?.querySelectorAll(".safety-damage-link")[1], "Return lost the originating interface row or damage link");
    flushSync(() => interfaceRows()[1].cells[1].querySelector("button")!.click()); await settle();
    await followLink(host.querySelector(".safety-linked-evidence")!, 1);
    await click("Back to hazardous event");
    check(document.getElementById("safety-event-other-event")?.classList.contains("active")
      && document.activeElement === host.querySelectorAll(".safety-linked-evidence .safety-damage-link")[1], "Return lost the originating event or its evidence link");
    check(JSON.stringify(latest!.current) === sharedEvidence, "Following shared damage evidence changed the assessment");

    await followLink(host.querySelector(".safety-linked-evidence")!, 1);
    flushSync(() => latest.mutateProject(p => { p.functionalSafety!.hazardousEvents[1].linkedDamageScenarioIds.pop(); }, "Unlink safety evidence"));
    await settle();
    await click("Back to hazardous event");
    check(document.activeElement?.id === "safety-event-other-event", "A removed damage link sent focus to a different event");
    flushSync(() => latest.undo()); await settle();

    await openGuide();
    await click("Review safety links");
    await followLink(interfaceRows()[1], 1);
    flushSync(() => latest.mutateProject(p => { p.functionalSafety!.hazardousEvents.pop(); }, "Remove source event"));
    await settle();
    await click("Back to TARA interface");
    check(interfaceRows().length === 1 && document.activeElement?.getAttribute("role") === "tab"
      && document.activeElement.textContent?.startsWith("TARA interface"), "Removing the source event stranded the reviewer");
    flushSync(() => latest.undo()); await settle();
    flushSync(() => latest.undo()); await settle();
    flushSync(() => latest.setView("tara")); await settle();
    await click("Risk register");
    const registerBefore = JSON.stringify(latest!.current);
    const unavailable = new File([], "supplier.csv");
    unavailable.arrayBuffer = async () => { throw new DOMException("The source file moved", "NotFoundError"); };
    await chooseRegisterFile(unavailable);
    check(host.querySelector('.register-import-error[role="alert"]')?.textContent?.includes("The source file moved"), "Register read failure was silent");
    await chooseRegisterFile(null);
    check(!host.querySelector(".register-import-error") && !document.querySelector('[role="dialog"]'), "Cancelled retry showed an error or preview");

    const csv = "Item,Asset,Threat,Attack path\nSupplier boundary,Display,Continuity review,Bench observation";
    const delayed = new File([], "earlier.csv");
    let releaseRead!: (bytes: ArrayBuffer) => void;
    delayed.arrayBuffer = () => new Promise(resolve => { releaseRead = resolve; });
    await chooseRegisterFile(delayed);
    const replacement = new File([csv], "replacement.csv");
    replacement.arrayBuffer = async () => new TextEncoder().encode(csv).buffer;
    await chooseRegisterFile(replacement);
    const preview = document.querySelector('[role="dialog"]');
    check(preview?.textContent?.includes("replacement.csv"), "Retry did not open the replacement preview");
    releaseRead(new TextEncoder().encode(csv).buffer); await settle();
    check(preview?.isConnected && preview.textContent?.includes("replacement.csv"), "An earlier read replaced the current preview");
    await click("Cancel", preview!);
    await chooseRegisterFile(delayed);
    await click("Controls");
    releaseRead(new TextEncoder().encode(csv).buffer); await settle();
    check(!document.querySelector('[role="dialog"]'), "A late register preview opened over Controls");
    check(JSON.stringify(latest!.current) === registerBefore, "A cancelled or superseded import changed the project");
    await click("All assessments");
    await change("Search risk register", "unrelated filter");
    await chooseRegisterFile(replacement);
    await click("Import 1 new row", document.querySelector('[role="dialog"]')!);
    const importedRecord = () => host.querySelector<HTMLSelectElement>(".register-import-followup select");
    check(importedRecord()?.selectedOptions[0].textContent?.includes("Bench observation"), "Import follow-up missed the created path");
    check(host.querySelectorAll("tr[data-review-row]").length === 0, "Import removed the active filter");
    await click("Open imported record");
    check(document.activeElement?.classList.contains("repair-path-impact"), "Imported path did not focus its missing damage input");
    await click("Back to risk register");
    check(document.activeElement?.classList.contains("open-imported-record"), "Return lost focus on the import action");
    check(host.querySelector<HTMLInputElement>('[aria-label="Search risk register"]')?.value === "unrelated filter", "Import follow-up lost the register search");
    flushSync(() => latest.undo()); await settle();
    check(!importedRecord(), "Undo left a link to a removed record");
    flushSync(() => latest.redo()); await settle();
    check(importedRecord()?.selectedOptions[0].textContent?.includes("Bench observation"), "Redo lost the imported record");
    await click("Controls");
    const control = latest!.current!.controls[0];
    const ownerLabel = `Owner of ${control.title}`;
    await change("Search controls register", control.owner!);
    const ownerInput = host.querySelector<HTMLInputElement>(`[aria-label="${ownerLabel}"]`)!;
    flushSync(() => ownerInput.focus());
    await change(ownerLabel, "R");
    check(document.activeElement === ownerInput && ownerInput.isConnected, "Editing a filtered owner removed the field");
    await change(ownerLabel, "Release validation");
    flushSync(() => ownerInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    check(latest!.current!.controls[0].owner === "Release validation", "Reassignment saved a partial owner");
    check(host.querySelector(".controls-register")?.textContent?.includes("No matching controls"), "Old owner filter retained reassigned control");
    await change("Search controls register", "Release validation");
    await change("Filter control status", "verified");
    const source = host.querySelector<HTMLButtonElement>(".controls-table button[data-threat-id]")!;
    flushSync(() => source.click()); await settle();
    await click("Back to controls register");
    check(document.activeElement?.getAttribute("data-threat-id") === source.dataset.threatId, "Returning from threat lost the control link focus");
    check(host.querySelector<HTMLInputElement>('[aria-label="Search controls register"]')?.value === "Release validation"
      && host.querySelector<HTMLSelectElement>('[aria-label="Filter control status"]')?.value === "verified", "Returning from threat lost control filters");

    flushSync(() => latest.commitGovernance(p => createProjectBaseline(p, { name: "Before owner review" }, p.governance!.activeMemberId, "2026-11-01T12:00:00Z")));
    await settle();
    flushSync(() => latest.mutateProject(p => {
      p.controls[0].owner = "Updated validation owner";
      p.items[0].assets[0].damageScenarios[0].impact = { safety: 0, financial: 0, operational: 0, privacy: 0 };
    }));
    await settle();
    flushSync(() => latest.commitGovernance(p => createProjectBaseline(p, { name: "After owner review" }, p.governance!.activeMemberId, "2026-11-02T12:00:00Z")));
    await settle();
    const older = latest!.current!.governance!.baselines.find(entry => entry.name === "Before owner review")!;
    await click("Changes since baseline");
    await change("Comparison baseline", older.id);
    const changeButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>(".assessment-change button"))
      .find(button => button.getAttribute("aria-label") === `Open changed record ${control.title}`)!;
    const changeCard = changeButton().closest("article")!;
    const fields = changeCard.querySelector("details")!;
    fields.open = true;
    flushSync(() => changeButton().click()); await settle();
    check(document.activeElement?.id === `control-row-${control.id}`, "Changed control did not open its register row");
    const linkedThreat = host.querySelector<HTMLButtonElement>(".controls-table button[data-threat-id]")!;
    flushSync(() => linkedThreat.click()); await settle();
    await click("Back to controls register");
    check(document.activeElement?.getAttribute("data-threat-id") === linkedThreat.dataset.threatId, "Nested inspection lost the control's threat link");
    await click("Back to comparison");
    check((host.querySelector('[aria-label="Comparison baseline"]') as HTMLSelectElement).value === older.id, "Comparison reset to latest baseline");
    check(document.activeElement === changeButton() && changeButton().closest("article")?.querySelector("details")?.open, "Comparison lost the focused action or expanded fields");

    const decisionsOnly = () => host.querySelector<HTMLInputElement>(".assessment-changes-check input")!;
    flushSync(() => decisionsOnly().click()); await settle();
    flushSync(() => decisionsOnly().click()); await settle();
    check(changeButton().closest("article")?.querySelector("details")?.open, "Filtering decisions lost the expanded control comparison");
    flushSync(() => decisionsOnly().click()); await settle();
    const pathBefore = latest!.current!.items[0].assets[0].threatScenarios[0].attackPaths[0];
    await click("Open record", host.querySelector(".assessment-change-actions")!);
    check(document.activeElement?.classList.contains("path-row"), "Changed path did not receive focus");
    await click("Back to comparison");
    check(decisionsOnly().checked && document.activeElement?.classList.contains("change-record-action"), "Comparison lost its decision filter or source row");
    await click("Review decision", host.querySelector(".assessment-change-actions")!);
    const rationale = host.querySelector<HTMLTextAreaElement>(".analysis-treatment textarea")!;
    check(rationale?.value === pathBefore.treatment?.rationale, "Decision review opened a different path");
    const revised = "Updated after reviewing the revised impact evidence.";
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(rationale, revised);
    flushSync(() => rationale.dispatchEvent(new Event("input", { bubbles: true }))); await settle();
    await click("Save decision");
    await click("Back to comparison");
    check(latest!.current!.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment?.rationale === revised, "Decision edit did not persist");
    check(decisionsOnly().checked && host.querySelector(".assessment-changes-empty")?.textContent?.includes("No unchanged decisions"), "Completed comparison did not update the filtered list");
    check(document.activeElement === host.querySelector('[aria-label="Comparison baseline"]'), "Disappearing review row lost keyboard focus");

    flushSync(() => latest.mutateProject(p => {
      p.items[0].assets[0].damageScenarios.push({
        ...newDamage({ title: "Pilot display delay", impact: { safety: 0, financial: 0, operational: 1, privacy: null } }),
        impactRationale: "Observed in the bench test",
      });
    }));
    await settle();
    await click("Review draft");
    const impactFinding = () => host.querySelector<HTMLElement>('[data-finding-kind="incompleteImpact"]')!;
    check(impactFinding()?.textContent?.includes("Privacy impact is unrated"), "Review missed an unlinked damage scenario");
    await click("Rate impact", impactFinding());
    check(document.activeElement?.getAttribute("aria-label") === "Privacy impact", "Review did not open the missing impact category");
    await click("Cancel", activeDialog());
    await click("Back to review draft");
    check(impactFinding().contains(document.activeElement), "Returning from impact review lost the source row");
    await click("Rate impact", impactFinding());
    rate("Privacy", "0");
    await click("Save", activeDialog());
    await click("Back to review draft");
    check(!impactFinding(), "Completing a standalone impact left a finding open");
    check(document.activeElement?.closest(".review-draft"), "Resolving the finding lost the review position");

    await latest!.createProject({ name: "Real work", vehicleType: "", description: "" });
    await settle();
    const realId = latest!.current!.id;
    check(!host.querySelector('.training-practice'), "Practice leaked into an ordinary project");
    await latest!.openProject(practiceId);
    await settle();
    check(host.textContent?.includes("Practice finished"), "Practice lost progress when reopened");
    await click("Restart practice");
    check(host.textContent?.includes("Practice 1 of 6"), "Practice did not restart");

    const originalSetItem = Storage.prototype.setItem;
    let blockTargets = false;
    try {
      Storage.prototype.setItem = function(key, value) {
        if (key.startsWith("oxtara.practice.v1:") && (blockTargets || !key.endsWith(":targets"))) throw Error("Practice storage unavailable");
        originalSetItem.call(this, key, value);
      };
      await click("I've reviewed this · Next");
      check(host.textContent?.includes("Device storage is unavailable"), "Successful target save hid failed progress write");
      blockTargets = true;
      localStorage.removeItem(`oxtara.practice.v1:${encodeURIComponent(practiceId)}:1:targets`);
      flushSync(() => latest.mutateProject(p => { p.items[0].assets[0].name = "Renamed practice asset"; }));
      await settle();
      const beforeNavigation = JSON.stringify(latest!.current);
      await latest!.openProject(realId); await settle();
      check(!host.querySelector('.training-practice'), "Failed practice state leaked into another project");
      await latest!.openProject(practiceId); await settle();
      check(host.textContent?.includes("Practice 2 of 6"), "Failed practice write was lost across projects");
      check(host.textContent?.includes("Device storage is unavailable"), `Practice failure notice disappeared after remount: ${host.querySelector('.training-practice')?.textContent}`);
      await click("Open asset");
      check(JSON.stringify(latest!.current) === beforeNavigation, "Recovered practice navigation changed assessment data");
    } finally { Storage.prototype.setItem = originalSetItem; }
    await click("I've reviewed this · Next");
    check(!host.textContent?.includes("Device storage is unavailable"), "Practice did not recover after storage became available");
    check(JSON.parse(localStorage.getItem(`oxtara.practice.v1:${encodeURIComponent(practiceId)}:1`)!).step === 2, "Recovered practice was not persisted");

    flushSync(() => latest.setView("dashboard")); await settle();
    const totalsBeforeFilters = host.querySelector('.portfolio-stats')?.textContent;
    await change("Search analyses", practiceName.toUpperCase());
    check(host.querySelectorAll('.project-row').length === 1, `Home search did not narrow the list: ${host.querySelector('.dashboard-page')?.textContent}`);
    check(host.querySelector('.project-row')?.textContent?.includes("Training example · Synthetic data"), "Practice row is not labeled");
    await change("Show analyses", "assessments");
    check(host.textContent?.includes("No matching analyses"), "Combined Home filters did not show an empty state");
    check(!host.querySelector('.project-row'), "Filtered project remained actionable");
    await click("Show all analyses");
    check(host.querySelectorAll('.project-row').length > 1, "Reset did not restore project list");
    check(document.activeElement?.getAttribute("aria-label") === "Search analyses", "Resetting Home filters lost keyboard focus");
    await change("Show analyses", "attention");
    check(!host.querySelector(`[aria-labelledby="project-${practiceId}"]`), "Attention filter includes synthetic risk");
    check(host.querySelector('.project-list')?.textContent?.includes("Beginner checks"), "Attention filter omitted untreated risk");
    check(host.querySelector('.portfolio-stats')?.textContent === totalsBeforeFilters, "List filters changed portfolio totals");

    await click("Clear filters");
    // Destructive actions ask through the in-app dialog: answer it by activating its own buttons.
    const answerConfirm = async (label: string) => {
      const dialog = document.querySelector('.confirm-message')?.closest<HTMLElement>('[role="dialog"]');
      check(dialog?.querySelector(".confirm-message"), `Expected a confirmation dialog before choosing ${label}`);
      check(document.activeElement?.textContent?.trim() === "Cancel" && dialog!.contains(document.activeElement), "Confirmation did not focus Cancel first");
      await click(label, dialog!); await settle();
      check(!document.querySelector(".confirm-message"), `Confirmation stayed open after ${label}`);
    };
    const namedClick = async (label: string, scope: ParentNode = document) => {
      const button = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(b => b.getAttribute('aria-label') === label);
      check(button && !button.disabled, `Missing enabled named action ${label}`);
      button!.focus(); flushSync(() => button!.click()); await settle();
    };
    try {
      await namedClick(`Move ${practiceName} to Trash`, host);
      await answerConfirm("Cancel");
      check(!!host.querySelector(`[aria-labelledby="project-${practiceId}"]`), "Cancelled move removed a project");
      const projectBeforeTrash = JSON.stringify(latest!.current);
      await namedClick(`Move ${practiceName} to Trash`, host);
      await answerConfirm("Move to Trash");
      check(!host.querySelector(`[aria-labelledby="project-${practiceId}"]`), "Moved project remained active");
      check(document.activeElement?.getAttribute('aria-label') === "Open Trash", "Moving a project lost focus");
      await namedClick("Open Trash", host);
      check(document.querySelector('[role="dialog"]')?.textContent?.includes(practiceName), "Deleted project missing from Trash");
      await namedClick(`Restore ${practiceName}`);
      check(document.querySelector('[role="dialog"]')?.textContent?.includes("Trash is empty"), "Restored project remained in Trash");
      await click("Close Trash", document.querySelector('[role="dialog"]')!);
      check(!!host.querySelector(`[aria-labelledby="project-${practiceId}"]`), "Restored project missing from Home");
      await latest!.openProject(practiceId); await settle();
      check(JSON.stringify(latest!.current) === projectBeforeTrash, "Trash round trip changed assessment content");
      flushSync(() => latest.mutateProject(p => { p.description = "Restored project remains editable"; }));
      await latest!.saveNow();
      check((await latest!.loadProject(practiceId))?.description === "Restored project remains editable", "Restored project's autosave guard was not cleared");
      flushSync(() => latest.setView("dashboard")); await settle();
      await namedClick(`Move ${practiceName} to Trash`, host);
      await answerConfirm("Move to Trash");
      await namedClick("Open Trash", host);
      await namedClick(`Delete permanently: ${practiceName}`);
      // Escape closes only the innermost dialog: the confirmation, not Trash behind it.
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
      check(!document.querySelector(".confirm-message") && document.querySelector(".project-trash"), "Escape on the confirmation did not close it alone");
      await namedClick(`Delete permanently: ${practiceName}`);
      await answerConfirm("Cancel");
      check(document.querySelector('[role="dialog"]')?.textContent?.includes(practiceName), "Cancelled permanent deletion removed the archive");
      await namedClick(`Delete permanently: ${practiceName}`);
      await answerConfirm("Delete permanently");
      check(document.querySelector('[role="dialog"]')?.textContent?.includes("Trash is empty"), "Permanent deletion did not remove the recovery copy");
      check(await latest!.loadProject(practiceId) === null, "Permanent deletion recreated an active project");
      await click("Close Trash", document.querySelector('[role="dialog"]')!);
    } finally { /* nothing to restore: no native dialog is stubbed */ }
    const scale = await latest!.importProject(performanceProject(110));
    await settle();
    check(scale && latest!.current?.id === scale.id, "Scale fixture did not open");
    await click("Risk register");
    await change("Filter risk register", "treatment");
    await change("Assessment page", "3");
    const assessmentRows = () => Array.from(host.querySelectorAll<HTMLElement>("tr[data-review-row]"));
    check(assessmentRows().length === 20, "Last page should show the remaining 20 assessments");
    const nextRowId = assessmentRows()[8].dataset.reviewRow;
    const nextAction = assessmentRows()[8].querySelector(".register-treatment-action")!.getAttribute("aria-label")!;
    const nextPath = nextAction.slice("Record decision for ".length);
    await click("Record decision", assessmentRows()[7]);
    const assessmentRationale = host.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(assessmentRationale, "Bench evidence reviewed");
    flushSync(() => assessmentRationale.dispatchEvent(new Event("input", { bubbles: true }))); await settle();
    await click("Save decision");
    const nextButton = Array.from(host.querySelectorAll("button")).find(b => b.textContent?.startsWith("Next decision · "));
    check(nextButton?.textContent === `Next decision · ${nextPath}`, "Next decision jumped away from the current page");
    await click("Back to risk register", host.querySelector(".analysis-treatment")!);
    check(document.activeElement?.closest<HTMLElement>("tr")?.dataset.reviewRow === nextRowId, "Resolving a paged decision lost the next open row");
    await change("Search risk register", "AP-220");
    check(assessmentRows().length === 1, "Register search missed a record outside the current page");
    await click("Clear filters");
    check(host.querySelector<HTMLSelectElement>('[aria-label="Assessment page"]')?.value === "1", "Clearing filters did not restore the first page");
    await click("Next page");
    check(document.activeElement?.getAttribute("aria-label") === "Assessment page" && assessmentRows().length === 100, "Paging lost keyboard position");
    await click("Review draft");
    await change("Finding page", "3");
    const finding = host.querySelectorAll<HTMLElement>("article[data-finding-kind]")[4];
    await click("Record decision", finding);
    await click("Back to review draft");
    const restored = document.activeElement?.closest<HTMLElement>("[data-finding-kind]");
    check(restored?.dataset.recordId === finding.dataset.recordId && restored?.dataset.findingKind === finding.dataset.findingKind, "Returning from a finding lost its page or source action");
    await click("Controls");
    const sourceRow = () => host.querySelector<HTMLElement>("#control-row-control-0");
    const targetRow = () => host.querySelector<HTMLElement>("#control-row-control-1");
    const destination = () => activeDialog().querySelector("select")!;
    const chooseDestination = async () => {
      destination().value = "control-1";
      flushSync(() => destination().dispatchEvent(new Event("change", { bubbles: true })));
      await settle();
    };
    await click("Merge into…", sourceRow()!);
    check(!Array.from(destination().options).some(option => option.value === "control-0"), "Merge chooser offered its own source");
    await chooseDestination();
    await click("Cancel", activeDialog());
    check(sourceRow()?.contains(document.activeElement) && targetRow(), "Cancelling a merge lost the source action or changed the registry");
    await click("Merge into…", sourceRow()!);
    await chooseDestination();
    await click("Merge controls", activeDialog());
    check(!sourceRow() && document.activeElement === targetRow(), "Merge did not focus the surviving control");
    check(targetRow()?.textContent?.includes("4 linked attack paths"), "Merge lost links from a second threat");
    flushSync(() => latest.undo()); await settle();
    check(sourceRow()?.textContent?.includes("2 linked attack paths") && targetRow()?.textContent?.includes("2 linked attack paths"), "Undo failed to restore the original links");

    const beforeDuplicate = latest!.current!;
    const existing = beforeDuplicate.controls!.find(control => control.id === "control-0")!;
    const statusFilter = host.querySelector<HTMLSelectElement>('[aria-label="Filter control status"]')!;
    const search = host.querySelector<HTMLInputElement>('[aria-label="Search controls register"]')!;
    await change("Filter control status", existing.status);
    await change("Search controls register", "absent owner");
    await click("New control");
    await change(activeDialog().querySelector("input")!, ` ${existing.title.toUpperCase()} `);
    await click("Open existing control", activeDialog());
    check(document.activeElement === sourceRow() && search.value === "" && statusFilter.value === existing.status, "Opening an existing control lost the row or a matching filter");
    check(latest!.current === beforeDuplicate && latest!.canRedo, "Opening a duplicate changed project history");
    await change("Filter control status", "verified");
    await change("Search controls register", "Bench");
    await click("New control");
    await change(activeDialog().querySelector("input")!, " Bench sign-off ");
    await click("Add control", activeDialog());
    const created = latest!.current!.controls!.find(control => control.title === "Bench sign-off");
    check(created?.status === "proposed" && document.activeElement?.id === `control-row-${created.id}`, "New control was hidden or did not receive focus");
    check(search.value === "Bench" && statusFilter.value === "all", "Creating a control failed to retain the matching filter");

    await click("Save to library", document.getElementById(`control-row-${created!.id}`)!);
    await click("Guidance");
    await click("Control library");
    const libraryBefore = latest!.current!;
    await click("Open control");
    check(latest!.current === libraryBefore && document.activeElement?.id === `control-row-${created!.id}`, "Library did not open the existing record without changing it");

    const createdRow = () => document.getElementById(`control-row-${created!.id}`)!;
    await click("Link threat…", createdRow());
    check(activeDialog().querySelectorAll("option").length === 101, "Threat picker rendered more than its first page");
    await click("Show more threats", activeDialog());
    check(activeDialog().querySelectorAll("option").length === 111, "Additional threats were unreachable");
    await change(activeDialog().querySelector("input")!, "TS-110");
    const pickedThreat = activeDialog().querySelector("select")!;
    pickedThreat.value = "threat-109";
    flushSync(() => pickedThreat.dispatchEvent(new Event("change", { bubbles: true })));
    await settle();
    const selectedPath = activeDialog().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1];
    flushSync(() => selectedPath.click());
    await click("Link threat", activeDialog());
    const linkedThreatId = document.activeElement?.getAttribute("data-threat-id");
    check(linkedThreatId === "threat-109" && createdRow().contains(document.activeElement), "Saved link did not focus the new threat reference");
    const lastThreat = () => latest!.current!.items[1].assets[0].threatScenarios.find(threat => threat.id === "threat-109")!;
    check(JSON.stringify(lastThreat().controlLinks.find(link => link.controlId === created!.id)?.attackPathIds) === '["path-109-1"]', "Saving a link changed its selected path scope");
    flushSync(() => latest.undo()); await settle();
    check(!lastThreat().controlLinks.some(link => link.controlId === created!.id) && createdRow(), "Undo removed more than the new threat link");
    flushSync(() => latest.redo()); await settle();
    check(createdRow().querySelector('[data-threat-id="threat-109"]'), "Redo did not restore the threat link");

    const beforeDeletion = JSON.stringify(lastThreat());
    const openLastThreat = createdRow().querySelector<HTMLButtonElement>('[data-threat-id="threat-109"]')!;
    await namedClick(openLastThreat.getAttribute("aria-label")!, createdRow());
    const deletedRef = latest!.current!.recordRefs!.byId["path-109-1"];
    await namedClick(`Delete attack path ${deletedRef}`, host);
    check(!lastThreat().controlLinks.some(link => link.controlId === created!.id) && lastThreat().attackPaths.length === 1, "Deleting the selected path broadened a control to threat level");
    check(document.activeElement?.id === "asset-record-attackPath-path-109-0", "Deleting a path lost focus on the surviving path");
    flushSync(() => latest.undo()); await settle();
    check(JSON.stringify(lastThreat()) === beforeDeletion, "Undo failed to restore the path and its exact control scopes");
    const restoredControl = host.querySelector('[aria-label="Owner of Bench sign-off"]')!.closest("li")!;
    await namedClick("Edit", restoredControl);
    flushSync(() => latest.redo()); await settle();
    const saveStaleControl = Array.from(activeDialog().querySelectorAll("button")).find(button => button.textContent === "Save");
    check(saveStaleControl?.disabled && activeDialog().textContent?.includes("no longer linked"), "A stale control editor could recreate a removed link");
    await click("Cancel", activeDialog());
    await click("Back to controls register");
    check(document.activeElement === createdRow() && createdRow().textContent?.includes("Unlinked"), "Returning after unlinking lost the control row");

    for (const name of ["Display validation A", "Display validation B"]) {
      const damage = newDamage({ title: "Delayed status", impact: { safety: 0, financial: 0, operational: 0, privacy: null } });
      await latest!.importProject(newProject({ name, items: [newItem({ assets: [newAsset({ damageScenarios: [damage] })] })] }));
    }
    await latest!.importProject(newProject({ name: "Display validation C", items: [newItem({
      assets: [newAsset({ threatScenarios: [newThreat()] })],
    })] }));
    flushSync(() => latest.setView("dashboard")); await settle();
    await change("Search analyses", "different team");
    await change("Show analyses", "training");
    const impactQueue = Array.from(host.querySelectorAll<HTMLButtonElement>(".portfolio-attention-actions button"))
      .find(button => button.textContent?.includes("incomplete impact ratings"));
    check(impactQueue, "No portfolio shortcut for incomplete impact ratings");
    await click(impactQueue!.textContent!);
    const filterMenu = host.querySelector<HTMLSelectElement>('[aria-label="Show analyses"]')!;
    check(filterMenu.value === "impacts" && document.activeElement === filterMenu, "Impact count did not select and focus the matching portfolio filter");
    check(host.querySelector<HTMLInputElement>('[aria-label="Search analyses"]')?.value === "", "Portfolio-wide shortcut retained an unrelated search");
    await change("Search analyses", "Display validation");
    const projectRows = () => Array.from(host.querySelectorAll<HTMLElement>(".project-row"));
    check(projectRows().length === 2 && projectRows().every(row => !row.textContent?.includes("Display validation C")), "Impact queue mixed in a project with only incomplete threats");
    const nextProjectId = projectRows()[1].dataset.projectId;
    await click("Review impact ratings (1 scenario)", projectRows()[0]);
    check(document.activeElement?.getAttribute("aria-label") === "Privacy impact", "Home did not focus the missing impact category");
    rate("Privacy", "0");
    await click("Save", activeDialog());
    flushSync(() => latest.setView("dashboard")); await settle();
    check(projectRows().length === 1 && projectRows()[0].dataset.projectId === nextProjectId, "Home lost the filtered queue after an assessment");
    check(document.activeElement === projectRows()[0].querySelector(".review-action-impact"), "Resolving a project's last impact lost the next project's action");
    await click("Review impact ratings (1 scenario)", projectRows()[0]);
    rate("Privacy", "0");
    await click("Save", activeDialog());
    flushSync(() => latest.setView("dashboard")); await settle();
    check(!projectRows().length && host.textContent?.includes("No matching analyses"), "Completed impact queue still contains a project");
    check(document.activeElement?.getAttribute("aria-label") === "Search analyses", "Finishing the filtered queue lost keyboard focus");
    await change("Search analyses", "Beginner checks");
    await change("Show analyses", "initial");
    const reviewInitial = projectRows()[0]?.querySelector<HTMLButtonElement>(".review-action-initial-above");
    check(reviewInitial, "Home omitted the initial-risk register action");
    await click(reviewInitial!.textContent!, projectRows()[0]);
    check(host.querySelector<HTMLSelectElement>('[aria-label="Filter risk register"]')?.value === "initial-above", "Home opened an unfiltered register");
    check(host.querySelectorAll("tr[data-review-row]").length === 1 && host.querySelector("tr[data-review-row]")?.textContent?.includes("Specific unfinished path"), "Initial risk queue opened the wrong records");
    check(document.activeElement === host.querySelector(".register-record"), "Initial risk review did not focus the first matching path");
    await click("Home");
    check(projectRows().length === 1 && document.activeElement === projectRows()[0].querySelector(".review-action-initial-above"), "Returning from initial risk review lost the Home queue");
    await change("Show analyses", "priority");
    await click("Review high and critical scenarios", projectRows()[0]);
    check(host.querySelector<HTMLSelectElement>('[aria-label="Filter risk register"]')?.value === "priority-scenarios", "Home did not open the scenario risk filter");
    check(host.querySelector(".register-result-note")?.textContent?.includes("1 highest-rated path across 1 scenario"), "Scenario review did not distinguish paths and threats");
    check(document.activeElement === host.querySelector(".register-record"), "Scenario review did not focus the first path");
    await click("Home");
    check(document.activeElement === projectRows()[0].querySelector(".review-action-priority-scenarios"), "Returning from scenario review lost the project action");

    const ratings = { elapsedTime: 1, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    const decision = { option: "retain" as const, rationale: "Review the display evidence at handoff." };
    const impact = { safety: 0, financial: 0, operational: 1, privacy: 0 };
    const readyPath = { ...newAttackPath({ title: "Display review", feasibility: ratings }), treatment: decision };
    const partialPath = { ...newAttackPath({ title: "Bench review", feasibility: { ...ratings, equipment: null } }), treatment: { ...decision, residualImpact: impact } };
    const residualProject = newProject({ name: "Residual handoff", items: [newItem({ assets: [newAsset({
      damageScenarios: [newDamage({ impact })], threatScenarios: [newThreat({ attackPaths: [partialPath, readyPath] })],
    })] })] });
    await latest!.importProject(residualProject);
    flushSync(() => latest.setView("dashboard")); await settle();
    const missingResults = Array.from(host.querySelectorAll<HTMLButtonElement>(".portfolio-attention-actions button"))
      .find(button => button.textContent?.includes("without a residual risk result"));
    check(missingResults, "Home omitted decisions with missing residual results");
    await click(missingResults!.textContent!);
    await change("Search analyses", residualProject.name);
    await click("Review missing residual results", projectRows()[0]);
    const results = () => Array.from(host.querySelectorAll<HTMLTableRowElement>("tr[data-review-row]"));
    check(results().length === 2 && results()[0].textContent?.includes(readyPath.title), "Residual queue did not include both reviewed and incomplete initial assessments");
    check(host.querySelector(".register-summary")?.textContent?.includes("2Decisions recorded") && results()[1].textContent?.includes("Retain decision recorded"), "An unfinished initial rating hid a saved decision");
    await change("Search risk register", "Unknown path");
    check(!results().length && !host.textContent?.includes("Every recorded decision has a residual risk result"), "An empty search claimed every residual risk was assessed");
    await change("Search risk register", "");
    await click("Review decision", results()[0]);
    await click("Rate residual feasibility");
    await click("Save decision");
    await click("Next residual review · Bench review");
    const equipment = host.querySelector<HTMLSelectElement>('.path-row.is-selected select[aria-label^="Equipment"]');
    check(equipment && document.activeElement === equipment && equipment.value === "", "Next review did not focus the missing initial rating");
    await click("Back to risk register");
    check(results().length === 1 && document.activeElement === results()[0].querySelector(".register-record"), "Returning lost the remaining residual review");
    await namedClick(results()[0].querySelector(".register-record")!.getAttribute("aria-label")!, results()[0]);
    const missingField = host.querySelector<HTMLSelectElement>('.path-row.is-selected select[aria-label^="Equipment"]')!;
    check(document.activeElement === missingField, "Opening the incomplete path did not focus the initial rating");
    await change(missingField.getAttribute("aria-label")!, "2");
    await click("Back to risk register");
    check(!results().length && host.textContent?.includes("Every recorded decision has a residual risk result"), "Repairing the initial rating did not calculate the saved residual result");
    await click("Home");
    check(!projectRows().length && document.activeElement?.getAttribute("aria-label") === "Search analyses", "Home retained a completed residual review or lost focus");
    return true;
  } finally {
    flushSync(() => root.unmount());
    host.remove();
  }
}
