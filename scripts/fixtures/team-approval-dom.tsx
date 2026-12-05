import { createContrastReviewer } from "./contrast-review";
import { performanceProject } from "./performance";
import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import axe from "axe-core";
import { AppProvider } from "../../src/lib/store";
import { useApp } from "../../src/lib/store-context";
import { Shell } from "../../src/components/Shell";
import { Settings } from "../../src/views/Settings";
import { Governance } from "../../src/views/Governance";
import { approvalFixture } from "../../src/lib/__fixtures__/team-approval";
import { createReviewSnapshot } from "../../src/lib/team-review-snapshot";
import "../../src/styles.css";

async function run() {
  const preview = new URL(location.href).searchParams.get("preview");
  let app: ReturnType<typeof useApp>;
  function Probe() { const value = useApp(); useLayoutEffect(() => { app = value; }); return <Shell>{value.view === "settings" ? <Settings /> : <Governance />}</Shell>; }
  const root = createRoot(document.getElementById("root")!);
  const pause = () => new Promise<void>(resolve => setTimeout(resolve, 30));
  const assert = (value: unknown, message: string) => { if (!value) throw new Error(message); };
  const wait = async (test: () => unknown, message: string) => { for (let i = 0; i < 160; i++) { if (test()) return; await pause(); } throw new Error(message); };
  const button = (text: string) => { const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent === text); if (!found) throw new Error(`Missing button: ${text}`); return found; };
  const click = (text: string) => flushSync(() => button(text).click());
  const content = () => document.body.textContent ?? "";
  const enter = (selector: string, value: string) => { const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!; assert(input, selector); const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value); flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true }))); };
  const scans: object[] = [];
  const contrast = createContrastReviewer();
  async function scan(screen: string) { await pause(); const result = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }); scans.push({ screen, theme: app.theme, violations: result.violations, incomplete: result.incomplete }); await contrast.review(screen, app.theme, result); }
  const style = document.createElement("style"); style.textContent = "*, *::before, *::after { animation: none !important; transition: none !important; }"; document.head.append(style);
  flushSync(() => root.render(<AppProvider><Probe /></AppProvider>)); await pause();
  const project = await app!.createProject({ name: "Signed approval practice", vehicleType: "Passenger car", description: "Synthetic evidence", template: "gateway-training" });
  assert(project, "Project creation failed"); await pause();
  flushSync(() => app.setView("settings"));
  const fixture = await approvalFixture();
  enter('input[placeholder="https://reviews.example.com"]', fixture.trust.origin);
  enter('textarea[placeholder="-----BEGIN PUBLIC KEY-----"]', "invalid"); click("Save review service");
  await wait(() => content().includes("Enter an HTTPS"), "Invalid trust error missing");
  assert(!app!.settings.teamReview, "Invalid trust was saved");
  enter('textarea[placeholder="-----BEGIN PUBLIC KEY-----"]', fixture.trust.publicKey); click("Save review service");
  await wait(() => content().includes("Review service saved. Key fingerprint"), "Trust save failed");
  for (const theme of ["dark", "light"] as const) { flushSync(() => app.setTheme(theme)); await scan("review-settings"); }
  flushSync(() => app.setView("governance")); await pause();
  let picked: File | null = null;
  let delayedInput: HTMLInputElement | undefined;
  let delay = false;
  const originalClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type !== "file") return originalClick.call(this);
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- retain the actual picker element to release the selection after a project change
    if (delay) { delayedInput = this; return; }
    if (!picked) this.dispatchEvent(new Event("cancel"));
    else { Object.defineProperty(this, "files", { value: [picked], configurable: true }); this.dispatchEvent(new Event("change")); }
  };
  try {
    click("Import approval receipt"); await wait(() => content().includes("Import cancelled."), "Cancel did not settle");
    let exported: Promise<string> | undefined;
    const originalAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { exported = fetch(this.href).then(response => response.text()); };
    try { click("Export review snapshot"); await wait(() => exported, "No snapshot download"); assert(await exported! === createReviewSnapshot(app!.current!).text, "Exported snapshot differs from assessment"); }
    finally { HTMLAnchorElement.prototype.click = originalAnchorClick; }
    await wait(() => !button("Import approval receipt").disabled, "Export still busy");
    const current = app!.current!;
    const record = { ...fixture.record, projectId: current.id, name: current.name, digest: createReviewSnapshot(current).digest };
    const envelope = await fixture.sign(record);
    picked = new File([JSON.stringify({ ...envelope, payload: envelope.payload + " " })], "tampered.json");
    click("Import approval receipt"); await wait(() => content().includes("Approval signature does not match"), "Tampered receipt accepted");
    assert(!app!.current!.teamApprovals?.length, "Tampered receipt attached");
    picked = new File(["x".repeat(65537)], "oversized.json");
    click("Import approval receipt"); await wait(() => content().includes("File exceeds 64 KiB"), "Oversized receipt not rejected");
    picked = new File([JSON.stringify(envelope)], "approval.json");
    click("Import approval receipt"); await wait(() => content().includes("Verified approval · current snapshot"), "Valid approval not displayed");
    click("Import approval receipt"); await wait(() => !button("Import approval receipt").disabled, "Duplicate import pending");
    assert(app!.current!.teamApprovals?.length === 1, "Duplicate receipt attached twice");
    for (const theme of ["dark", "light"] as const) { flushSync(() => app.setTheme(theme)); await scan("verified-approval"); }
    if (preview === "light" || preview === "dark") { flushSync(() => app.setTheme(preview)); return { results: scans }; }
    flushSync(() => app.updateProject(p => ({ ...p, name: "Edited after approval" }), "Rename"));
    await wait(() => content().includes("earlier or different snapshot"), "Stale approval still current");
    flushSync(() => app.undo()); await wait(() => content().includes("Verified approval · current snapshot"), "Undo lost receipt or status");
    const wrong = await approvalFixture(); flushSync(() => app.updateSettings({ teamReview: wrong.trust }));
    assert(!content().includes("Verified approval · current snapshot"), "Old key verification displayed after trust changed");
    await wait(() => content().includes("Unverified receipt"), "Wrong key not marked unverified");
    flushSync(() => app.updateSettings({ teamReview: fixture.trust })); await app!.saveSettingsNow();
    await wait(() => content().includes("Verified approval · current snapshot"), "Restored key failed");
    await app!.saveNow();
    await app!.openProject(current.id); await wait(() => content().includes("Verified approval · current snapshot"), "Reopened project lost approval");
    delay = true; click("Import approval receipt"); await wait(() => delayedInput, "Picker not opened");
    flushSync(() => app.updateProject(p => ({ ...p, description: "Changed during file selection" }), "Edit description"));
    Object.defineProperty(delayedInput!, "files", { value: [picked], configurable: true }); delayedInput!.dispatchEvent(new Event("change"));
    await wait(() => content().includes("project changed while choosing"), "File-picker race accepted");
    assert(app!.current!.teamApprovals?.length === 1, "Picker race altered receipts");
    // A settings validation that finishes after navigating away must not restore forgotten trust.
    flushSync(() => app.setView("settings"));
    const originalImportKey = crypto.subtle.importKey.bind(crypto.subtle);
    let releaseKey: (() => void) | undefined;
    crypto.subtle.importKey = ((...args: Parameters<SubtleCrypto["importKey"]>) => new Promise<CryptoKey>((resolve, reject) => {
      releaseKey = () => { void originalImportKey(...args).then(resolve, reject); };
    })) as SubtleCrypto["importKey"];
    try {
      click("Save review service"); await wait(() => releaseKey, "Key validation did not start");
      const finishValidation = releaseKey!;
      flushSync(() => app.setView("governance")); flushSync(() => app.setView("settings"));
      click("Forget service"); await wait(() => !app!.settings.teamReview, "Trust not forgotten");
      finishValidation(); await pause(); await pause();
      assert(!app!.settings.teamReview, "Stale settings save restored forgotten trust");
    } finally { crypto.subtle.importKey = originalImportKey; }
    flushSync(() => app.updateSettings({ teamReview: fixture.trust }));
    const large = performanceProject(1000);
    const largeEnvelope = await fixture.sign({ ...fixture.record, projectId: large.id, name: large.name, digest: createReviewSnapshot(large).digest });
    large.teamApprovals = Array.from({ length: 100 }, () => ({ ...largeEnvelope }));
    const wallClock = async () => (await (await fetch("/__clock")).json()).now as number;
    const started = await wallClock();
    assert(await app!.importProject(large), "Large approval fixture import failed");
    flushSync(() => app.setView("governance"));
    await wait(() => document.querySelectorAll(".team-approval-receipt h3").length === 100, "Large receipt collection not verified");
    const largeReceiptMs = await wallClock() - started;
    assert(largeReceiptMs < 2500, `Receipt collection blocked rendering: ${largeReceiptMs.toFixed(0)} ms`);
    return { largeReceiptMs, contrastReviews: contrast.finish(), results: scans, checks: ["invalid trust", "saved trust", "snapshot export", "cancel", "tamper", "size bound", "valid receipt", "duplicate", "stale snapshot", "undo", "changed key", "persistence/reopen", "picker race", "stale settings save", "100-receipt scale"] };
  } finally { HTMLInputElement.prototype.click = originalClick; if (!preview) root.unmount(); }
}
run().then(result => { document.getElementById("result")!.textContent = JSON.stringify(result); }, error => { document.getElementById("result")!.textContent = JSON.stringify({ error: error instanceof Error ? error.stack : String(error) }); });
