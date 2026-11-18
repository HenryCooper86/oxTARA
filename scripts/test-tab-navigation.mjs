import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const journey = process.argv[2] === "--journey";
if (process.argv.length > 3 || (process.argv[2] && !journey)) throw new Error("Expected no arguments or --journey");
let chrome;
for (const candidate of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean)) {
  try { await access(candidate, constants.X_OK); chrome = candidate; break; } catch { /* next */ }
}
if (!chrome) throw new Error("Chrome is required for keyboard checks");
const temporary = await mkdtemp(path.join(repo, ".tara-keyboard-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "oxtara-keyboard-"));
const downloads = path.join(profile, "downloads");
const dialogs = [];
let expectedDialog;
let server, child, socket, timeout;
const pending = new Map();
let sequence = 0;
function call(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 10000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
}
try {
  await writeFile(path.join(temporary, "index.html"), '<!doctype html><html lang="en"><head><title>oxTARA keyboard checks</title></head><body><div id="root"></div><script type="module" src="/harness.tsx"></script></body></html>');
  await writeFile(path.join(temporary, "harness.tsx"), `import ${JSON.stringify(path.join(repo, journey ? "scripts/fixtures/keyboard-journey-dom.tsx" : "scripts/fixtures/tab-navigation-dom.tsx"))};`);
  await build({ root: temporary, configFile: false, plugins: [react()], publicDir: path.join(repo, "public"), logLevel: "error", build: { outDir: path.join(temporary, "dist"), emptyOutDir: true } });
  const output = path.join(temporary, "dist");
  let resolveResult, rejectResult;
  const resultPromise = new Promise((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
  // Attach a handler immediately so early process failures are not unhandled.
  resultPromise.catch(() => {});
  const keys = { Tab: 9, Enter: 13, Escape: 27, " ": 32, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, a: 65, z: 90, "5": 53 };
  server = createServer(async (req, res) => {
    try {
      if (journey && req.method === "GET" && req.url === "/__downloads") {
        const files = [];
        for (const entry of await readdir(downloads, { withFileTypes: true })) {
          if (!entry.isFile() || !/\.(json|md)$/.test(entry.name)) continue;
          const bytes = await readFile(path.join(downloads, entry.name));
          if (bytes.length > 2000000 || files.length >= 8) throw new Error("Unexpected journey download size/count");
          files.push({ name: entry.name, text: bytes.toString("utf8") });
        }
        res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(files)); return;
      }
      if (req.method === "POST" && ["/__key", "/__result", ...(journey ? ["/__text", "/__dialog"] : [])].includes(req.url)) {
        let text = ""; for await (const chunk of req) { text += chunk; if (text.length > 1000000) throw new Error("Oversized test request"); }
        const body = JSON.parse(text);
        if (req.url === "/__result") { resolveResult(body); res.end("ok"); return; }
        if (req.url === "/__text") {
          if (typeof body.text !== "string" || !body.text.length || body.text.length > 2000) throw new Error("Invalid journey text");
          await call("Input.insertText", { text: body.text }); res.end("ok"); return;
        }
        if (req.url === "/__dialog") {
          if (expectedDialog || typeof body.message !== "string" || body.message.length > 1000 || typeof body.accept !== "boolean") throw new Error("Invalid dialog expectation");
          expectedDialog = body; res.end("ok"); return;
        }
        if (!Object.hasOwn(keys, body.key) || ![0, 1, 2, 4, 8, 10, 12].includes(body.modifiers ?? 0)) throw new Error("Unsupported test key");
        const code = { " ": "Space", a: "KeyA", z: "KeyZ", "5": "Digit5" }[body.key] ?? body.key;
        const params = { key: body.key, code, windowsVirtualKeyCode: keys[body.key], modifiers: body.modifiers ?? 0 };
        // Chromium requires an explicit editing command for some platform
        // shortcuts (notably Command+A); keep it attached to the key event.
        await call("Input.dispatchKeyEvent", { type: "keyDown", ...params, ...(body.key === "a" && [2, 4].includes(params.modifiers) ? { commands: ["selectAll"] } : {}), ...(body.key === " " ? { text: " " } : body.key === "Enter" ? { text: "\r" } : body.key === "5" ? { text: "5" } : {}) });
        await call("Input.dispatchKeyEvent", { type: "keyUp", ...params });
        res.end("ok"); return;
      }
      const requested = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const file = path.resolve(output, `.${requested === "/" ? "/index.html" : requested}`);
      if (!file.startsWith(`${output}${path.sep}`)) { res.writeHead(403).end(); return; }
      res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".woff2") ? "font/woff2" : "text/html");
      res.end(await readFile(file));
    } catch (error) { res.writeHead(500).end(String(error)); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${profile}`, "--window-size=1366,900", "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
  child.once("error", rejectResult);
  child.once("exit", code => rejectResult(new Error(`Keyboard browser exited (${code})`)));
  timeout = setTimeout(() => rejectResult(new Error("Keyboard checks timed out")), journey ? 120000 : 60000);
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; } catch { await new Promise(resolve => setTimeout(resolve, 50)); }
  }
  if (!port) throw new Error("Disposable browser did not expose its test endpoint");
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  const page = pages.find(item => item.type === "page" && item.url === "about:blank");
  if (!page) throw new Error("Disposable blank test page missing");
  socket = new WebSocket(page.webSocketDebuggerUrl);
  socket.addEventListener("message", event => {
    const data = JSON.parse(event.data);
    if (data.method === "Page.javascriptDialogOpening") {
      const expected = expectedDialog; expectedDialog = undefined;
      const matched = journey && expected && data.params.type === "confirm" && data.params.message === expected.message;
      dialogs.push({ type: data.params.type, message: data.params.message, accepted: matched ? expected.accept : false });
      call("Page.handleJavaScriptDialog", { accept: matched ? expected.accept : false }).catch(rejectResult);
      if (!matched) rejectResult(new Error(`Unexpected browser dialog: ${data.params.message}`));
      return;
    }
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id); clearTimeout(request.timer);
    data.error ? request.reject(new Error(JSON.stringify(data.error))) : request.resolve(data.result);
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Keyboard debug connection timed out")), 10000);
    socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Keyboard debug connection failed")); }, { once: true });
    socket.addEventListener("close", () => { clearTimeout(timer); reject(new Error("Keyboard debug connection closed")); }, { once: true });
  });
  await call("Page.enable", {});
  if (journey) {
    await mkdir(downloads);
    await call("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  }
  await call("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  const result = await resultPromise;
  await mkdir(path.join(repo, "artifacts/keyboard"), { recursive: true });
  await writeFile(path.join(repo, journey ? "artifacts/keyboard/journey.json" : "artifacts/keyboard/results.json"), JSON.stringify({ ...result, ...(journey ? { dialogs } : {}) }, null, 2));
  if (result.error) throw new Error(result.error);
  if (journey) {
    const expected = ["setup-dialog", "create-assessment", "define-boundary", "edit-boundary", "add-asset", "markdown-export", "package-export", "cancel-trash", "restore-trash", "reopen-assessment", "practice-records", "feasibility-rating", "treatment-draft", "treatment-save", "register-review-return", "practice-complete", "practice-focus-recovery", "narrative-evidence-return"];
    if (!result.trustedEvents || !result.trustedInputs || result.untrustedEvents || result.untrustedInputs || expectedDialog || dialogs.length !== 2 || dialogs[0].accepted || !dialogs[1].accepted || JSON.stringify(result.checks) !== JSON.stringify(expected)) throw new Error("Keyboard journey coverage incomplete");
    console.log(`Keyboard journey passed ${expected.length} checkpoints; ${result.trustedEvents} trusted key events and ${result.trustedInputs} trusted text inputs. Browser confirmations were handled separately through the protocol.`);
  } else {
  const expected = new Map([["Report sections", 5], ["Engineering library sections", 4], ["Functional safety sections", 3], ["Assurance sections", 3], ["Local governance sections", 4], ["Assurance operation sections", 4], ["Product assurance sections", 6], ["TARA Canvas lenses", 5], ["System lens mode", 2], ["Canvas tool panels", 4]]);
  if (!result.trustedEvents || result.untrustedEvents || result.groups.length !== expected.size || new Set(result.groups.map(group => group.label)).size !== expected.size || result.groups.some(group => expected.get(group.label) !== group.count)) throw new Error("Keyboard coverage incomplete");
  console.log(`Keyboard checks passed for ${result.groups.length} application tab groups; ${result.trustedEvents} trusted browser key events.`);
  }
} finally {
  clearTimeout(timeout);
  for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error("Keyboard test closed")); }
  pending.clear(); socket?.close();
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise(resolve => child.once("exit", resolve));
    child.kill("SIGTERM");
    const kill = setTimeout(() => child.kill("SIGKILL"), 2000);
    await exited; clearTimeout(kill);
  }
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await rm(temporary, { recursive: true, force: true }); await rm(profile, { recursive: true, force: true });
}
