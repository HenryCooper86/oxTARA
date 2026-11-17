import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AppProvider, useApp } from "../../src/lib/store";
import { newAsset, newAttackPath, newDamage, newItem, newThreat } from "../../src/lib/engine";
import { TARAView } from "../../src/views/TARAView";
import { Shell } from "../../src/components/Shell";

/** Runs inside the existing isolated browser harness, never the user's app storage. */
export async function checkOnboarding() {
  const host = document.createElement("div");
  document.body.append(host);
  let latest: ReturnType<typeof useApp>;
  function Probe() {
    const app = useApp();
    useLayoutEffect(() => { latest = app; });
    return <Shell>{app.view === "tara" ? <TARAView /> : <div>Other workspace</div>}</Shell>;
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
    check(!host.querySelector('.training-practice'), "Practice leaked into an ordinary project");
    await latest!.openProject(practiceId);
    await settle();
    check(host.textContent?.includes("Practice finished"), "Practice lost progress when reopened");
    await click("Restart practice");
    check(host.textContent?.includes("Practice 1 of 6"), "Practice did not restart");
    return true;
  } finally {
    flushSync(() => root.unmount());
    host.remove();
  }
}
