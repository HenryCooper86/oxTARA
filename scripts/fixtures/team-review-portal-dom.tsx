import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import axe from "axe-core";
import { TeamReviewPortal } from "../../services/team-review/portal/Portal";
import { createReviewSnapshot } from "../../src/lib/team-review-snapshot";
import { performanceProject } from "./performance";

const pause = () => new Promise(resolve => setTimeout(resolve, 25));
async function waitFor(predicate: () => unknown, label: string) {
  const deadline = performance.now() + 10000;
  while (!predicate()) { if (performance.now() > deadline) throw new Error(`Timed out: ${label}`); await pause(); }
}
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.trim() === label);
const click = (label: string) => { const element = button(label); if (!element || element.disabled) throw new Error(`Action unavailable: ${label}`); flushSync(() => element.click()); };
const field = (label: string) => document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
function change(label: string, value: string) {
  const element = field(label);
  if (!element) throw new Error(`Field missing: ${label}`);
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  flushSync(() => element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })));
}
function chooseFile(text: string) {
  const input = field("Assessment snapshot") as HTMLInputElement;
  const transfer = new DataTransfer(); transfer.items.add(new File([text], "gateway-review.json", { type: "application/json" }));
  input.files = transfer.files;
  flushSync(() => input.dispatchEvent(new Event("change", { bubbles: true })));
}

async function run() {
  const root = createRoot(document.getElementById("root")!);
  let generation = 0;
  const mount = () => flushSync(() => root.render(<TeamReviewPortal key={generation++} />));
  const scans: unknown[] = [];
  const scan = async (screen: string) => {
    for (const theme of ["light", "dark"]) {
      change("Theme", theme);
      await document.fonts.ready;
      const result = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
      scans.push({ screen, theme, violations: result.violations, incomplete: result.incomplete });
      if (result.violations.length) throw new Error(`${screen}/${theme}: ${result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(", ")}`).join("; ")}`);
    }
  };
  const login = async (id: string) => { await fetch(`/__test/session/${id}`); mount(); await waitFor(() => document.body.textContent?.includes(`user-${id}`), "session account"); };
  mount();
  await waitFor(() => document.querySelector('a[href^="/auth/start"]'), "sign-in page");
  await scan("signed-out");
  await login("101");
  await waitFor(() => button("Submit for review"), "new review form");
  await scan("empty-queue");
  chooseFile("not-json");
  await waitFor(() => document.querySelector('[role="alert"]'), "invalid file error");
  if (!button("Submit for review")?.disabled) throw new Error("Invalid file enabled submission");
  const project = performanceProject(100);
  delete (project.items[0].assets[0].threatScenarios[0] as Partial<typeof project.items[0]["assets"][0]["threatScenarios"][0]>).controlLinks;
  project.name = "Gateway <img src=x onerror=alert(1)>";
  chooseFile(createReviewSnapshot(project).text);
  await waitFor(() => document.body.textContent?.includes("100 threats"), "snapshot preview");
  change("Review title", "Gateway release");
  change("Reviewer", "202"); change("Approver", "303");
  await fetch("/__test/fail-submission-response");
  click("Submit for review");
  await waitFor(() => document.querySelector('[role="alert"]'), "lost submission response");
  if (field("Review title").value !== "Gateway release") throw new Error("Failed submission lost its title");
  click("Submit for review");
  await waitFor(() => document.querySelector('[data-review-status="submitted"]'), "submitted review");
  if (button("Approve snapshot")) throw new Error("Requester was offered approval");
  const reviewId = new URL(location.href).searchParams.get("review");
  if (!reviewId) throw new Error("Review link was not preserved");
  if (document.querySelector("img[src=x]")) throw new Error("Snapshot text became HTML");
  const session = await (await fetch("/api/session")).json();
  const parallelProject = { ...project, name: "Parallel assessment", description: "Different submitted evidence" };
  const parallel = await (await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": session.csrfToken }, body: JSON.stringify({ title: "Parallel review", snapshot: createReviewSnapshot(parallelProject).text, reviewerId: "202", approverId: "303" }) })).json();
  await scan("submitted");
  await login("202");
  await waitFor(() => button("Recommend approval"), "reviewer decision");
  await waitFor(() => document.querySelector('[data-snapshot-ready="true"]'), "assessment loaded");
  if (document.activeElement?.textContent !== "Gateway release") throw new Error("Review heading did not receive keyboard focus");
  const evidence = Array.from(document.querySelectorAll<HTMLElement>("summary")).find(node => node.textContent?.startsWith("All assessment records"))!;
  flushSync(() => evidence.click());
  await waitFor(() => Array.from(document.querySelectorAll("summary")).some(node => node.textContent === "Controls (100)"), "complete controls reader");
  const controls = Array.from(document.querySelectorAll<HTMLElement>("summary")).find(node => node.textContent === "Controls (100)")!;
  flushSync(() => controls.click());
  await waitFor(() => document.querySelector('[aria-label="Next records: controls"]'), "control details");
  const nextControls = document.querySelector<HTMLButtonElement>('[aria-label="Next records: controls"]')!;
  flushSync(() => nextControls.click());
  await waitFor(() => document.body.textContent?.includes("Diagnostic authorization 20"), "next controls page");
  if (!button("Recommend approval")!.disabled) throw new Error("Blank decision note accepted");
  change("Decision note", "Reviewed controls and attack paths.");
  await scan("reviewer");
  // A stale decision must remain visible and retain the user's note.
  await fetch("/__test/fail-next-decision");
  click("Recommend approval");
  await waitFor(() => document.querySelector('[role="alert"]'), "decision failure");
  if (field("Decision note").value !== "Reviewed controls and attack paths.") throw new Error("Failed decision lost its note");
  if (!document.querySelector('[data-review-status="submitted"]')) throw new Error("Failed decision showed success");
  await fetch("/__test/delay-next-decision");
  click("Recommend approval");
  const deadline = performance.now() + 10000;
  while (!(await (await fetch("/__test/decision-pending")).json()).pending) { if (performance.now() > deadline) throw new Error("Decision did not reach server"); await pause(); }
  click("Back to reviews");
  const parallelButton = Array.from(document.querySelectorAll<HTMLButtonElement>(".queue-link")).find(node => node.querySelector("b")?.textContent === "Parallel review")!;
  flushSync(() => parallelButton.click());
  await waitFor(() => document.querySelector("h1")?.textContent === "Parallel review" && document.querySelector('[data-snapshot-ready="true"]'), "parallel review");
  await fetch("/__test/release-decision"); await pause(); await pause();
  if (document.querySelector("h1")?.textContent !== "Parallel review" || !document.body.textContent?.includes("Different submitted evidence") || new URL(location.href).searchParams.get("review") !== parallel.id) throw new Error("Late decision response replaced another review's record or evidence");
  click("Back to reviews");
  const original = Array.from(document.querySelectorAll<HTMLButtonElement>(".queue-link")).find(node => node.querySelector("b")?.textContent === "Gateway release")!;
  flushSync(() => original.click());
  await waitFor(() => document.querySelector('[data-review-status="reviewed"]'), "recommendation persisted");
  await login("303");
  await waitFor(() => button("Approve snapshot") && document.querySelector('[data-snapshot-ready="true"]'), "approver decision");
  change("Decision note", "Release approval for this exact snapshot.");
  click("Approve snapshot");
  await waitFor(() => document.querySelector('[data-review-status="approved"]'), "approval persisted");
  if (!document.querySelector(`a[href="/api/reviews/${reviewId}/receipt"]`)) throw new Error("Signed receipt download missing");
  await scan("approved");
  click("Sign out");
  await waitFor(() => document.querySelector('a[href^="/auth/start"]'), "sign out");
  await login("101");
  click("Back to reviews");
  await waitFor(() => button("Submit for review"), "new submission after approved review");
  chooseFile(createReviewSnapshot(project).text);
  await waitFor(() => document.body.textContent?.includes("100 threats"), "second snapshot");
  change("Review title", "Gateway follow-up"); change("Reviewer", "202"); change("Approver", "303");
  click("Submit for review");
  await waitFor(() => document.querySelector('[data-review-status="submitted"]'), "second submission");
  await fetch("/__test/fail-next-snapshot");
  await login("202");
  await waitFor(() => document.querySelector('[role="alert"]'), "snapshot load failure");
  if (button("Recommend approval")) throw new Error("Decision offered before snapshot verification");
  click("Reload reviews");
  await waitFor(() => document.querySelector('[data-snapshot-ready="true"]'), "snapshot retry");
  change("Decision note", "Clarify the diagnostic boundary before release.");
  click("Request changes");
  await waitFor(() => document.querySelector('[data-review-status="changesRequested"]'), "changes requested");
  await scan("changes-requested");
  await fetch("/__test/expire-session");
  click("Back to reviews"); click("Refresh");
  await waitFor(() => document.querySelector('a[href^="/auth/start"]'), "session expiry");
  if (document.querySelector(".review-queue")) throw new Error("Expired session retained private review UI");
  return { scans, reviewId, workflow: "Real browser UI and HTTP/SQLite; synthetic authenticated sessions, no live GitHub" };
}
void run().then(result => fetch("/__test/result", { method: "POST", body: JSON.stringify(result) }), error => fetch("/__test/result", { method: "POST", body: JSON.stringify({ error: String(error?.stack ?? error) }) }));
