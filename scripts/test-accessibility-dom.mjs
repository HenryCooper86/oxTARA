import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const dimension = (name, fallback) => {
  const flag = process.argv.find(value => value.startsWith(`--${name}=`));
  const value = flag ? Number(flag.split("=")[1]) : fallback;
  if (!Number.isInteger(value) || value < 320 || value > 3000) throw new Error(`Invalid ${name}`);
  return value;
};
const width = dimension("width", 1366), height = dimension("height", 900);
const reflow = process.argv.includes("--check-reflow");
const preview = process.argv.find(value => value.startsWith("--preview="))?.slice("--preview=".length);
if (preview && reflow) throw new Error("Preview captures are not complete reflow checks; run these modes separately");
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google/Chrome/Application/chrome.exe")].filter(Boolean);
let chrome;
for (const candidate of candidates) {
  try { await access(candidate, constants.X_OK); chrome = candidate; break; } catch { /* next platform */ }
}
if (!chrome) throw new Error("Chrome is required for accessibility checks");
const temporary = await mkdtemp(path.join(repo, ".tara-accessibility-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "oxtara-accessibility-"));
const artifacts = path.join(repo, "artifacts/accessibility");
await mkdir(artifacts, { recursive: true });
let server;
try {
  await writeFile(path.join(temporary, "index.html"), '<!doctype html><html lang="en"><head><title>oxTARA accessibility checks</title></head><body><div id="root"></div><pre id="result" hidden>pending</pre><script type="module" src="/harness.tsx"></script></body></html>');
  await writeFile(path.join(temporary, "harness.tsx"), `import ${JSON.stringify(path.join(repo, "scripts/fixtures/accessibility-dom.tsx"))};`);
  await build({ root: temporary, configFile: false, plugins: [react()], publicDir: path.join(repo, "public"), logLevel: "error", build: { outDir: path.join(temporary, "dist"), emptyOutDir: true } });
  const output = path.join(temporary, "dist");
  server = createServer(async (req, res) => {
    try {
      const requested = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const file = path.resolve(output, `.${requested === "/" ? "/index.html" : requested}`);
      if (!file.startsWith(`${output}${path.sep}`)) { res.writeHead(403).end(); return; }
      res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".woff2") ? "font/woff2" : "text/html");
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const html = await new Promise((resolve, reject) => {
    const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "--virtual-time-budget=60000", "--dump-dom", ...(preview ? [`--screenshot=${path.join(artifacts, `preview-${width}-${preview.replace(/[^a-z0-9-]/gi, "-")}.png`)}`] : []), `http://127.0.0.1:${server.address().port}/?${new URLSearchParams(preview ? { preview } : {})}`]);
    let stdout = "", stderr = "", timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, 60_000);
    child.stdout.on("data", data => { stdout += data; });
    child.stderr.on("data", data => { stderr += data; });
    child.on("error", error => { clearTimeout(timeout); reject(error); });
    child.on("close", code => { clearTimeout(timeout); code === 0 && !timedOut ? resolve(stdout) : reject(new Error(`Accessibility browser failed (${code}, timeout=${timedOut}): ${stderr}`)); });
  });
  const serialized = html.match(/<pre id="result" hidden="">([^<]+)<\/pre>/)?.[1];
  if (!serialized || serialized === "pending") throw new Error(`Accessibility harness did not finish: ${html.slice(-2500)}`);
  const result = JSON.parse(serialized.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
  const artifactPath = path.join(artifacts, preview ? `preview-${width}-${preview.replace(/[^a-z0-9-]/gi, "-")}.json` : reflow ? `reflow-${width}x${height}.json` : "results.json");
  await writeFile(artifactPath, JSON.stringify(result, null, 2));
  if (result.error) throw new Error(result.error);
  if (preview) {
    if (!result.preview) throw new Error("Requested preview screen was not reached");
    console.log(`Captured ${preview} at ${result.viewport.width} CSS pixels. This preview is not a completed accessibility or reflow check. Evidence: ${artifactPath}`);
  } else {
    if (result.preview) throw new Error("Unexpected partial preview in full check");
    const screens = ["empty-home", "empty-trash-dialog", "palette", "shortcuts", "settings", "empty-reports", "training-assessment", "draft-reports", "expanded-report-checks", "canvas-design", "canvas-analyze", "canvas-collapsed-tools", "portfolio", "populated-trash-dialog", "paginated-search"];
    if (result.results.length !== screens.length * 2 || screens.some(screen => ["light", "dark"].some(theme => result.results.filter(scan => scan.screen === screen && scan.theme === theme).length !== 1))) throw new Error("Full accessibility check did not cover every required screen/theme pair");
    if (reflow) {
      if (result.viewport.width !== width) throw new Error(`Requested ${width} CSS pixels but browser used ${result.viewport.width}`);
      const overflow = result.results.filter(scan => scan.layout.some(box => box.scrollWidth > box.width + 1));
      if (overflow.length) throw new Error(`Reflow overflow: ${JSON.stringify(overflow.map(scan => ({screen:scan.screen, theme:scan.theme, layout:scan.layout, wide:scan.wide})))}`);
    }
    const focusFailures = result.results.flatMap(scan => (scan.focusChecks ?? []).filter(check => !check.visible).map(check => ({ screen: scan.screen, theme: scan.theme, ...check })));
    if (focusFailures.length) throw new Error(`Focused controls escaped the workspace: ${JSON.stringify(focusFailures)}`);
    const contrastFailures = (result.contrastReviews ?? []).filter(review => review.status === "fail");
    if (contrastFailures.length) throw new Error(`Targeted contrast failed: ${JSON.stringify(contrastFailures)}`);
    const canvasScans = result.results.filter(scan => scan.screen.startsWith("canvas-"));
    const boundaryNames = ["Connectivity domain", "Vehicle perimeter", "Safety domain"];
    if (canvasScans.some(scan => !Array.isArray(scan.boundaryPalettes) || scan.boundaryPalettes.length !== boundaryNames.length || boundaryNames.some(name => scan.boundaryPalettes.filter(check => check.label === name).length !== 1))) throw new Error("Canvas boundary palette evidence is missing");
    const paletteFailures = canvasScans.flatMap(scan => scan.boundaryPalettes.filter(check => !Number.isFinite(check.contrastRatio) || check.requiredRatio !== 4.5 || check.contrastRatio < 4.5).map(check => ({ screen: scan.screen, theme: scan.theme, ...check })));
    if (paletteFailures.length) throw new Error(`Boundary text palette contrast failed: ${JSON.stringify(paletteFailures)}`);
    const violations = result.results.flatMap(scan => scan.violations.map(violation => ({ screen: scan.screen, theme: scan.theme, ...violation })));
    for (const violation of violations) console.error(`${violation.theme} ${violation.screen}: ${violation.id} (${violation.nodes.length} nodes)\n${violation.nodes.map(node => `${node.target}: ${node.failureSummary}`).join("\n")}`);
    if (violations.length) throw new Error(`${violations.length} accessibility violations across ${result.results.length} scans; see ${artifactPath}`);
    console.log(`${reflow ? "Reflow and accessibility" : "Accessibility"} checks passed: ${result.results.length} screen/theme scans at ${result.viewport.width} CSS pixels. Evidence: ${artifactPath}. Manual review items remain.`);
  }
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(temporary, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
