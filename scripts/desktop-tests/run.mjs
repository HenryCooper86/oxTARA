import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { DesktopClient } from "./client.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const reviewPicker = process.argv.includes("--review-picker");
const registerPicker = process.argv.includes("--register-picker");
const binary = await realpath(path.join(repo, "src-tauri/target/debug", process.platform === "win32" ? "tara-agent.exe" : "tara-agent"));
const pickerBinary = process.platform === "darwin" && (reviewPicker || registerPicker)
  ? await realpath(path.join(path.dirname(binary), "bundle/macos/oxTARA Desktop Tests.app/Contents/MacOS/tara-agent"))
  : binary;
const artifacts = path.join(repo, "artifacts/desktop-tests");
await mkdir(artifacts, { recursive: true });
// Only this runner-created root is ever modified or removed. Never accept a
// user-supplied root or attach to an already running application/driver.
const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "oxtara-desktop-tests-")));
await writeFile(path.join(root, ".oxtara-test-root"), "oxTARA isolated desktop tests\n");
const report = { platform: process.platform, release: os.release(), arch: os.arch(), startedAt: new Date().toISOString(), checks: [], limitations: ["Instrumented debug executable, not release-installer acceptance", ...(registerPicker ? [] : ["Native register export dialogs require a separate operator-assisted run"]), "No power-loss simulation or credential/provider integration"] };
let active;

async function until(label, check, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (active?.error) throw active.error;
    if (active && (active.child.exitCode !== null || active.child.signalCode !== null)) throw new Error(`Desktop app exited ${active.child.exitCode} during ${label}`);
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function launch(label, executable = binary) {
  const port = await reservePort();
  const log = createWriteStream(path.join(artifacts, `${label}.log`));
  const child = spawn(executable, [], { cwd: repo, env: { ...process.env, OXTARA_TEST_DATA_DIR: root, TAURI_WEBDRIVER_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  const client = new DesktopClient(`http://127.0.0.1:${port}`);
  active = { child, client, log, error: null };
  const state = active;
  child.once("error", error => { state.error = error; });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  const quick = new DesktopClient(client.base, 1000);
  await until("embedded driver startup", async () => {
    try { await quick.request("GET", "/status"); return true; }
    catch { return false; }
  });
  await client.start();
  quick.session = client.session;
  await until("application test bridge", async () => {
    try { return await quick.execute("return !!window.__oxtaraDesktop && !!window.__TAURI__?.core;"); }
    catch (error) {
      if (error.name === "TimeoutError") return false;
      throw error;
    }
  });
  const info = await native("desktop_test_info");
  assert.equal(info.identifier, "com.oxtara.taraagent.desktop-tests");
  assert.equal(info.backend, "native");
  assert.equal(await realpath(info.dataDir), root, "native storage must use our scratch root");
  assert.ok(await client.execute("return !!document.querySelector('main')"), "application shell rendered");
}

async function stop() {
  if (!active) return;
  const { child, client, log } = active;
  // Shutdown must remain bounded even if the WebView/driver is unresponsive.
  client.timeoutMs = 2000;
  try { await client.close(); } catch { /* process termination below is authoritative */ }
  if (child.exitCode === null && child.signalCode === null) {
    child.kill();
    const deadline = Date.now() + 3000;
    while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) await delay(50);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    const forceDeadline = Date.now() + 3000;
    while (child.exitCode === null && child.signalCode === null && Date.now() < forceDeadline) await delay(50);
    if (child.exitCode === null && child.signalCode === null) throw new Error("Could not stop isolated desktop process; preserving scratch data");
  }
  await new Promise(resolve => log.end(resolve));
  active = undefined;
}

async function evaluateAsync(script, args) {
  const result = await active.client.execute(`
    const done = arguments[arguments.length - 1];
    const inputs = Array.from(arguments).slice(0, -1);
    Promise.resolve().then(() => { ${script} }).then(
      value => done({ ok: true, value: value ?? null }),
      error => done({ ok: false, error: String(error) })
    );
  `, args, true);
  if (!result?.ok) throw new Error(result?.error ?? "Missing desktop callback result");
  return result.value;
}

function native(command, args = {}) {
  return evaluateAsync("return window.__TAURI__.core.invoke(inputs[0], inputs[1]);", [command, args]);
}
function call(operation, ...args) {
  return evaluateAsync("return window.__oxtaraDesktop[inputs[0]](...inputs.slice(1));", [operation, ...args]);
}
// The driver uses the native window's close request, the same event the app's
// Quit menu routes through. Closing the last window may end the driver before
// its HTTP response arrives, so the process exit is checked independently.
async function closeNativeWindow() {
  const { client, child } = active;
  let responseError;
  try { await client.request("DELETE", `/session/${client.session}/window`); }
  catch (error) { responseError = error; }
  // WebView2 teardown on a Windows runner can outlast 3 s after the window has closed;
  // the loop returns as soon as the process exits, so a longer bound only affects a hang.
  const deadline = Date.now() + 10000;
  while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) await delay(50);
  if (child.exitCode !== 0 || child.signalCode) {
    const detail = await client.execute("return window.closeError ?? 'No close error reported'").catch(() => String(responseError ?? ""));
    throw new Error(`Native close failed (exit ${child.exitCode}, signal ${child.signalCode}). ${detail}`);
  }
}
async function openIncompleteFromHome() {
  await until("Home incomplete-assessment action", () => active.client.execute(`
    const button = document.querySelector('button[aria-label^="Review incomplete assessment"]');
    if (!button) return false;
    button.scrollIntoView({ block: "center" });
    const rect = button.getBoundingClientRect();
    if (!button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) {
      throw new Error("Home review action obscured by " + (document.querySelector('[role="dialog"]')?.textContent?.slice(0, 80) ?? "another surface"));
    }
    button.click();
    return true;
  `));
  const values = await until("unfinished ratings in the selected path", () => active.client.execute(`
    const fields = [...document.querySelectorAll('.path-row.is-selected select')];
    return fields.length === 5 ? fields.map(field => field.value) : false;
  `));
  await until("keyboard focus on the next unrated factor", () => active.client.execute(`
    const next = [...document.querySelectorAll('.path-row.is-selected select')].find(field => field.value === "");
    return !!next && document.activeElement === next;
  `));
  return values;
}
function button(label, scope = "main") {
  return until(label, () => active.client.execute(`
    const buttons = Array.from(document.querySelector(arguments[1])?.querySelectorAll("button") ?? []);
    const target = buttons.find(el => el.textContent.trim() === arguments[0] && !el.disabled);
    if (!target) return false;
    target.focus();
    target.click();
    return true;
  `, [label, scope]));
}

async function currentIs(id, description) {
  return until("current project render", async () => {
    const state = await call("snapshot");
    return state.current?.id === id && (description === undefined || state.current.description === description) ? state.current : false;
  });
}
async function check(name, action) {
  const start = Date.now();
  await action();
  report.checks.push({ name, passed: true, durationMs: Date.now() - start });
  console.log(`PASS ${name}`);
}
const projectPath = id => {
  assert.match(id, /^[A-Za-z0-9_-]{1,128}$/);
  return path.join(root, "projects", `${id}.tara.json`);
};

try {
  await launch("first-session");
  let project;
  await check("create, edit, persist and reopen through real provider/native IPC", async () => {
    project = await call("create");
    assert.ok(project?.items.length, "representative training assessment created");
    await currentIs(project.id);
    await call("edit", "Saved desktop revision");
    await currentIs(project.id, "Saved desktop revision");
    await call("save");
    assert.equal(JSON.parse(await readFile(projectPath(project.id), "utf8")).data.description, "Saved desktop revision");
    await call("open", project.id);
    await call("save");
    const backup = JSON.parse(await readFile(projectPath(project.id) + ".bak", "utf8"));
    assert.equal(backup.data.description, project.description, "reopening and saving should preserve the previous revision");
    assert.ok(await call("undo"), "returning to the open assessment retains Undo");
    await currentIs(project.id, project.description);
    await call("open", project.id);
    assert.ok(await call("redo"), "returning after undo retains Redo");
    await currentIs(project.id, "Saved desktop revision");
    await call("close");
    await call("open", project.id);
    await currentIs(project.id, "Saved desktop revision");
    assert.equal(await call("undo"), null, "explicit close ends edit history");
  });
  await check("JSON and Word exports write actual files; import cancellation preserves project", async () => {
    await call("exportFiles");
    const exported = JSON.parse(await readFile(path.join(root, "export.json"), "utf8"));
    assert.equal(exported.project.id, project.id);
    assert.equal(exported.project.description, "Saved desktop revision");
    assert.deepEqual(exported.project.items, (await call("snapshot")).current.items);
    const docx = await readFile(path.join(root, "report.docx"));
    assert.equal(docx.subarray(0, 4).toString("hex"), "504b0304");
    assert.ok(docx.length > 1000);
    const before = (await call("snapshot")).current;
    assert.equal(await call("cancelImport"), "cancelled");
    assert.equal(await call("cancelExport"), false);
    assert.equal(await call("importExport", false), "cancelled");
    assert.deepEqual((await call("snapshot")).current, before);
    await call("edit", "Changed after export");
    await currentIs(project.id, "Changed after export");
    assert.equal(await call("importExport", true), "replaced");
    await currentIs(project.id, "Saved desktop revision");
    await call("save");
  });
  await check("filesystem save failure keeps edits available and retry persists them", async () => {
    const projects = path.join(root, "projects");
    const held = path.join(root, "projects-held");
    await rename(projects, held);
    try {
      await writeFile(projects, "Deliberate write obstruction");
      await call("edit", "Retained after failed save");
      await currentIs(project.id, "Retained after failed save");
      await call("save");
      await until("visible save error", async () => (await call("snapshot")).saveState === "error");
      const handles = await active.client.request("DELETE", `/session/${active.client.session}/window`);
      assert.ok(handles.includes("main"), "a native close with a failed save must keep the window open");
      await call("close");
      await currentIs(project.id, "Retained after failed save");
    } finally {
      await rm(projects, { force: true });
      await rename(held, projects);
    }
    await call("save");
    assert.equal(JSON.parse(await readFile(projectPath(project.id), "utf8")).data.description, "Retained after failed save");
  });
  await check("Trash round trip preserves analysis and restored edits persist", async () => {
    const before = (await call("snapshot")).current;
    assert.equal(await call("archive", project.id), true);
    const listing = await call("trash");
    assert.equal(listing.entries.length, 1);
    assert.equal(listing.warnings.length, 0);
    const entry = listing.entries[0];
    assert.equal(entry.projectId, project.id);
    assert.equal(await call("restore", entry.entryId), true);
    assert.deepEqual((await native("load_project", { id: project.id })).data, before);
    await call("open", project.id);
    await currentIs(project.id);
    await call("edit", "Restored and saved");
    await currentIs(project.id, "Restored and saved");
    await call("save");
  });
  await check("closing the native window flushes a partial feasibility rating", async () => {
    // Use the normal import path to seed one unfinished record in this isolated assessment.
    const fixture = (await call("snapshot")).current;
    fixture.items[0].assets[0].threatScenarios[0].attackPaths.push({
      id: "desktop-partial", title: "Workshop review", description: "", vector: "physical",
      feasibility: { elapsedTime: 2, specialistExpertise: 3, knowledge: 1, windowOfOpportunity: null, equipment: null },
    });
    await writeFile(path.join(root, "export.json"), JSON.stringify(fixture));
    assert.equal(await call("importExport", true), "replaced");
    await call("close");
    assert.deepEqual(await openIncompleteFromHome(), ["2", "3", "1", "", ""]);
    const savedPath = async () => JSON.parse(await readFile(projectPath(project.id), "utf8")).data.items[0].assets[0]
      .threatScenarios[0].attackPaths.find(p => p.id === "desktop-partial");
    assert.equal((await savedPath()).feasibility.windowOfOpportunity, null);
    await active.client.execute(`
      window.addEventListener("unhandledrejection", e => { window.closeError = String(e.reason); }, { once: true });
      const field = document.querySelector('.path-row.is-selected select[aria-label^="Window of opportunity"]');
      field.value = "4";
      field.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    `);
    assert.equal((await savedPath()).feasibility.windowOfOpportunity, null, "the final edit must still be pending when closing");
    await closeNativeWindow();
    assert.equal((await savedPath()).feasibility.windowOfOpportunity, 4);
  });
  await stop();
  await launch("restarted-session", pickerBinary);
  await check("Home reopens the partial assessment in a new process and focuses its next unrated factor", async () => {
    assert.deepEqual(await openIncompleteFromHome(), ["2", "3", "1", "4", ""]);
    await currentIs(project.id, "Restored and saved");
    await call("save");
  });
  if (reviewPicker) {
    await check("select a returned file, inspect its source, adopt one decision and reopen", async () => {
      const source = (await call("snapshot")).current;
      const paths = assessment => assessment.items[0].assets[0].threatScenarios[0].attackPaths;
      const returned = structuredClone(source);
      const chosen = paths(returned).find(entry => entry.id === "desktop-partial");
      const other = paths(returned).find(entry => entry.id !== chosen.id);
      chosen.treatment = { option: "reduce", rationale: "Track the agreed verification action.", residualFeasibility: { ...other.treatment.residualFeasibility } };
      chosen.feasibility.equipment = 3;
      delete other.treatment.residualFeasibility;
      const filename = path.join(root, "review-response.json");
      await writeFile(filename, JSON.stringify(returned));

      const row = id => `[data-response-path="${id}"]`;
      const checkbox = id => `${row(id)} input[type=checkbox]`;
      await button("Risk register");
      await button("Review response", ".register-view-switch");
      console.log("Select this returned file in the desktop file picker:", filename);
      await button("Load review response…", ".review-response");
      await until("operator selects returned file", () => active.client.execute(`
        const error = document.querySelector(".review-response [role=alert]");
        if (error) throw new Error(error.textContent);
        return document.querySelectorAll("[data-response-path]").length === 2;
      `), 180_000);
      assert.deepEqual(await active.client.execute(`
        return Array.from(arguments).map(selector => document.querySelector(selector).checked);
      `, [checkbox(chosen.id), checkbox(other.id)]), [false, false]);
      const summaries = await active.client.execute(`
        return Array.from(arguments).map(selector => document.querySelector(selector).textContent);
      `, [row(chosen.id), row(other.id)]);
      assert.match(summaries[0], /If adopted Needs assessment/);
      assert.match(summaries[1], /Clears recorded residual ratings/);
      assert.match(summaries[1], /Current Low \(2\) · If adopted Not rated/);
      await active.client.execute("document.querySelector(arguments[0]).click(); return true;", [checkbox(chosen.id)]);
      await button("Open record", row(chosen.id));
      await button("Back to review response");
      await until("selected decision and keyboard focus restored", () => active.client.execute(`
        return document.querySelector(arguments[0])?.checked && !document.querySelector(arguments[1])?.checked
          && document.activeElement === document.querySelector(arguments[2] + " button");
      `, [checkbox(chosen.id), checkbox(other.id), row(chosen.id)]));
      assert.deepEqual(paths((await call("snapshot")).current), paths(source));
      await button("Adopt 1 decision", ".review-response");
      await until("remaining response available for later", () => active.client.execute(`
        return !document.querySelector(arguments[0]) && !!document.querySelector(arguments[1]);
      `, [row(chosen.id), row(other.id)]));
      await closeNativeWindow();
      const expected = structuredClone(paths(source));
      expected.find(entry => entry.id === chosen.id).treatment = chosen.treatment;
      assert.deepEqual(paths(JSON.parse(await readFile(projectPath(project.id), "utf8")).data), expected);
      await stop();
      await launch("review-reopened", registerPicker ? pickerBinary : binary);
      assert.deepEqual(await openIncompleteFromHome(), ["2", "3", "1", "4", ""]);
      assert.deepEqual(paths(await currentIs(project.id)), expected);
    });
  }
  if (registerPicker) {
    await check("cancel and retry a filtered risk register CSV export with keyboard focus restored", async () => {
      const before = (await call("snapshot")).current;
      const filename = before.name.replace(/[^a-z0-9]+/gi, "-") + "-risk-register.csv";
      const destination = path.join(root, filename);
      await button("Risk register");
      await active.client.execute(`
        const input = document.querySelector('input[aria-label="Search risk register"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "desktop-partial");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      `);
      await until("single filtered assessment", () => active.client.execute(`
        const rows = document.querySelectorAll("tr[data-review-row]");
        return rows.length === 1 && rows[0].textContent.includes("Workshop review");
      `));
      async function exportCsv(instruction) {
        console.log(instruction);
        await button("CSV", ".risk-register-heading");
        await until("CSV export settled after picker", () => active.client.execute(`
          const b = [...document.querySelectorAll(".risk-register-heading button")].find(el => el.textContent === "CSV");
          return !!b && !b.disabled;
        `), 180_000);
        assert.equal(await active.client.execute("return document.activeElement?.textContent.trim()"), "CSV");
        assert.equal(await active.client.execute(`return document.querySelector('input[aria-label="Search risk register"]').value`), "desktop-partial");
        assert.deepEqual((await call("snapshot")).current, before);
      }
      await exportCsv("Cancel this first risk register Save dialog.");
      await assert.rejects(readFile(destination), { code: "ENOENT" });
      await exportCsv(`Save the CSV using its suggested filename in this folder: ${root}`);
      const content = await readFile(destination, "utf8");
      assert.ok(content.startsWith("\uFEFF"));
      assert.ok(content.includes('"desktop-partial"') && content.includes('"Workshop review"'));
      for (const path of before.items[0].assets[0].threatScenarios[0].attackPaths) {
        if (path.id !== "desktop-partial") assert.ok(!content.includes(`"${path.id}"`));
      }
    });
  }
  await stop();
  await launch("recovery-session");
  await check("Home recovers damaged and backup-only analyses and preserves newer storage versions", async () => {
    await until("portfolio loaded after restart", async () => (await call("snapshot")).projects.some(p => p.id === project.id));
    // Establish known valid primary/backup before corruption, with no active
    // provider save remaining. Both writes pass through the real native command.
    const saved = JSON.parse(await readFile(projectPath(project.id), "utf8"));
    await native("save_project", { id: project.id, meta: saved.meta, data: saved.data });
    await native("save_project", { id: project.id, meta: saved.meta, data: saved.data });
    await stop();
    await writeFile(projectPath(project.id), "{broken primary");
    const unreadable = projectPath("desktop-unreadable");
    await writeFile(unreadable, "{unreadable project");
    const id = "desktop-version-check";
    const versionedPath = projectPath(id);
    const older = { ...saved, data: { ...saved.data, id, name: "Earlier revision" } };
    const future = JSON.stringify({ ...older, schemaVersion: saved.schemaVersion + 1, revisionNotes: "Newer evidence" });
    await writeFile(versionedPath, future);
    await writeFile(versionedPath + ".bak", JSON.stringify(older));
    await launch("recovery-on-home");
    await until("Home identifies the recovered assessment", () => active.client.execute(
      "return document.querySelector('[aria-labelledby=recovery-heading] details')?.textContent.includes(arguments[0])", [project.name]));
    await until("Home lists the unreadable file", () => active.client.execute(
      "return document.querySelector('[aria-labelledby=list-issue-heading] details')?.textContent.includes('desktop-unreadable.tara.json')"));
    assert.equal(await readFile(unreadable, "utf8"), "{unreadable project");
    assert.equal(JSON.parse(await readFile(projectPath(project.id), "utf8")).data.description, "Restored and saved");
    await until("Home explains which analysis requires an update", () => active.client.execute(
      "return [...document.querySelectorAll('[aria-labelledby=list-issue-heading] li')].some(li => li.textContent.includes(arguments[0]) && li.textContent.includes('newer version of oxTARA'))", [id]));
    assert.equal(await native("stored_project_exists", { id }), true);
    assert.ok(!(await call("snapshot")).projects.some(p => p.id === id));
    await assert.rejects(native("save_project", { id, meta: older.meta, data: older.data }), /newer version of oxTARA/);
    await assert.rejects(native("trash_project", { id, entryId: "trash-version-check", deletedAt: 1 }), /newer version of oxTARA/);
    assert.equal(await readFile(versionedPath, "utf8"), future);
    assert.equal(await readFile(versionedPath + ".bak", "utf8"), JSON.stringify(older));
    // Remove only the synthetic newer primary. Retry must now discover and
    // recover the backup-only analysis, without needing to know its ID.
    await rm(versionedPath);
    assert.equal(await native("stored_project_exists", { id }), true);
    await rm(unreadable);
    await button("Retry loading analyses");
    await until("retry clears the read error", () => active.client.execute("return !document.getElementById('list-issue-heading')"));
    await until("backup-only analysis listed after retry", async () => (await call("snapshot")).projects.some(p => p.id === id));
    await until("Home identifies the backup-only recovery", () => active.client.execute(
      "return document.querySelector('[aria-labelledby=recovery-heading] details')?.textContent.includes(arguments[0])", [older.data.name]));
    assert.deepEqual(JSON.parse(await readFile(versionedPath, "utf8")), older);
    await button("Mark recovery reviewed");
    await until("reviewed recovery returns focus to Home", () => active.client.execute(
      "return !document.getElementById('recovery-heading') && document.activeElement === document.querySelector('.dashboard-page h1')"));
    await call("open", project.id);
    await currentIs(project.id, "Restored and saved");
    await call("save");
  });
  await check("reopen a working copy with missing HARA damage evidence through native storage", async () => {
    await call("exportFiles");
    const exchangeFile = path.join(root, "export.json");
    const bundle = JSON.parse(await readFile(exchangeFile, "utf8"));
    const event = bundle.project.functionalSafety.hazardousEvents[0];
    const damageId = event.linkedDamageScenarioIds[0];
    const item = bundle.project.items.find(entry => entry.id === event.itemId);
    const asset = item.assets.find(entry => entry.id === event.assetId);
    assert.ok(asset.damageScenarios.some(entry => entry.id === damageId));
    asset.damageScenarios = asset.damageScenarios.filter(entry => entry.id !== damageId);
    await writeFile(exchangeFile, JSON.stringify(bundle));
    assert.equal(await call("importExport", true), "replaced");
    await until("working copy loaded with deleted damage", async () => {
      const current = (await call("snapshot")).current;
      return current?.items.find(entry => entry.id === item.id)?.assets.find(entry => entry.id === asset.id)?.damageScenarios.length === asset.damageScenarios.length;
    });
    await call("save");
    const stored = JSON.parse(await readFile(projectPath(project.id), "utf8")).data;
    assert.deepEqual(stored.functionalSafety.hazardousEvents, bundle.project.functionalSafety.hazardousEvents);
    await closeNativeWindow();
    await stop();
    await launch("missing-damage-reopened");
    await call("open", project.id);
    const reopened = await currentIs(project.id);
    assert.deepEqual(reopened.functionalSafety.hazardousEvents, stored.functionalSafety.hazardousEvents);
    assert.deepEqual(reopened.items.find(entry => entry.id === item.id).assets.find(entry => entry.id === asset.id).damageScenarios, asset.damageScenarios);
  });
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.error = String(error?.stack ?? error);
  process.exitCode = 1;
  console.error(report.error);
} finally {
  try { await stop(); }
  catch (error) { report.passed = false; report.cleanupError = String(error); process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(artifacts, "results.json"), JSON.stringify(report, null, 2));
  if (!active) await rm(root, { recursive: true, force: true });
}
