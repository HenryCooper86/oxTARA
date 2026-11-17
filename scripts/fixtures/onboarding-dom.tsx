import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AppProvider, useApp } from "../../src/lib/store";
import { newAsset, newAttackPath, newDamage, newItem, newThreat } from "../../src/lib/engine";
import { TARAView } from "../../src/views/TARAView";
import { Shell } from "../../src/components/Shell";
import { Dashboard } from "../../src/views/Dashboard";

/** Runs inside the existing isolated browser harness, never the user's app storage. */
export async function checkOnboarding() {
  const host = document.createElement("div");
  document.body.append(host);
  let latest: ReturnType<typeof useApp>;
  function Probe() {
    const app = useApp();
    useLayoutEffect(() => { latest = app; });
    return <Shell>{app.view === "tara" ? <TARAView /> : app.view === "dashboard" ? <Dashboard /> : <div>Other workspace</div>}</Shell>;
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
  const change = async (label: string, value: string) => {
    const input = host.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)!;
    check(input, `Missing input: ${label}`);
    const prototype = input.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    flushSync(() => input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true })));
    await settle();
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
    flushSync(() => root.render(<AppProvider><Probe /></AppProvider>));
    await latest!.createProject({ name: "Beginner checks", vehicleType: "", description: "" });
    await settle();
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
    flushSync(() => latest.mutateProject(p => { p.items[0].assets[0].damageScenarios.push(newDamage({ id: "learn-damage", title: "Service unavailable" })); }));
    await settle();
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
    return true;
  } finally {
    flushSync(() => root.unmount());
    host.remove();
  }
}
