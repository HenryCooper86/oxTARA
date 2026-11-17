import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google/Chrome/Application/chrome.exe")].filter(Boolean);
let chrome;
for (const candidate of candidates) {
  try { await access(candidate, constants.X_OK); chrome = candidate; break; } catch { /* next platform */ }
}
if (!chrome) throw new Error("Chrome is required for team-approval checks");
const temporary = await mkdtemp(path.join(repo, ".tara-team-approval-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "oxtara-team-approval-"));
const artifacts = path.join(repo, "artifacts/team-approval");
await mkdir(artifacts, { recursive: true });
let server;
try {
  await writeFile(path.join(temporary, "index.html"), '<!doctype html><html lang="en"><head><title>oxTARA team-approval checks</title></head><body><div id="root"></div><pre id="result" hidden>pending</pre><script type="module" src="/harness.tsx"></script></body></html>');
  await writeFile(path.join(temporary, "harness.tsx"), `import ${JSON.stringify(path.join(repo, "scripts/fixtures/team-approval-dom.tsx"))};`);
  await build({ root: temporary, configFile: false, plugins: [react()], publicDir: path.join(repo, "public"), logLevel: "error", build: { outDir: path.join(temporary, "dist"), emptyOutDir: true } });
  const output = path.join(temporary, "dist");
  server = createServer(async (req, res) => {
    try {
      if (req.url === "/__clock") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ now: Number(process.hrtime.bigint()) / 1e6 })); return; }
      const requested = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const file = path.resolve(output, `.${requested === "/" ? "/index.html" : requested}`);
      if (!file.startsWith(`${output}${path.sep}`)) { res.writeHead(403).end(); return; }
      res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".woff2") ? "font/woff2" : "text/html");
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const html = await new Promise((resolve, reject) => {
    const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${profile}`, "--window-size=1366,900", "--virtual-time-budget=60000", "--dump-dom", `http://127.0.0.1:${server.address().port}/`]);
    let stdout = "", stderr = "", timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, 60_000);
    child.stdout.on("data", data => { stdout += data; });
    child.stderr.on("data", data => { stderr += data; });
    child.on("error", error => { clearTimeout(timeout); reject(error); });
    child.on("close", code => { clearTimeout(timeout); code === 0 && !timedOut ? resolve(stdout) : reject(new Error(`Team approval browser failed (${code}, timeout=${timedOut}): ${stderr}`)); });
  });
  const serialized = html.match(/<pre id="result" hidden="">([^<]+)<\/pre>/)?.[1];
  if (!serialized || serialized === "pending") throw new Error(`Team approval harness did not finish: ${html.slice(-2500)}`);
  const result = JSON.parse(serialized.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
  await writeFile(path.join(artifacts, "results.json"), JSON.stringify(result, null, 2));
  if (result.error) throw new Error(result.error);
  const contrastFailures = (result.contrastReviews ?? []).filter(review => review.status === "fail");
  if (contrastFailures.length) throw new Error(`Targeted contrast failed: ${JSON.stringify(contrastFailures)}`);
  const violations = result.results.flatMap(scan => scan.violations.map(violation => ({ screen: scan.screen, theme: scan.theme, ...violation })));
  for (const violation of violations) console.error(`${violation.theme} ${violation.screen}: ${violation.id} (${violation.nodes.length} nodes)\n${violation.nodes.map(node => `${node.target}: ${node.failureSummary}`).join("\n")}`);
  if (violations.length) throw new Error(`${violations.length} team-approval violations across ${result.results.length} scans; see artifacts/team-approval/results.json`);
  console.log(`Team approval checks passed: ${result.results.length} screen/theme scans. Manual review items remain in the artifact.`);
  if (process.argv.includes("--screenshots")) for (const theme of ["light", "dark"]) {
    const screenshotProfile = await mkdtemp(path.join(os.tmpdir(), "oxtara-approval-preview-"));
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${screenshotProfile}`, "--window-size=1366,1200", "--virtual-time-budget=15000", `--screenshot=${path.join(artifacts, `approval-${theme}.png`)}`, `http://127.0.0.1:${server.address().port}/?preview=${theme}`], { stdio: "ignore" });
        const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Screenshot timed out")); }, 60000);
        child.once("error", error => { clearTimeout(timeout); reject(error); });
        child.once("exit", code => { clearTimeout(timeout); code === 0 ? resolve() : reject(new Error(`Screenshot failed: ${code}`)); });
      });
    } finally { await rm(screenshotProfile, { recursive: true, force: true }); }
  }

} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(temporary, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
