import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { BROWSER_SAMPLING, assertBrowserBudget, summarizeBrowserReport } from "./performance-budgets.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let chrome;
for (const candidate of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean)) {
  try { await access(candidate, constants.X_OK); chrome = candidate; break; } catch { /* next candidate */ }
}
if (!chrome) throw new Error("Chrome is required for browser performance measurements");
const temporary = await mkdtemp(path.join(repo, ".tara-performance-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "oxtara-performance-"));
const resultPath = `/results-${randomUUID()}`;
let server, child, timeout;
try {
  await writeFile(path.join(temporary, "index.html"), `<!doctype html><html lang="en"><head><title>oxTARA performance fixture</title></head><body data-result-path="${resultPath}" data-warmup-runs="${BROWSER_SAMPLING.warmupRuns}" data-measured-runs="${BROWSER_SAMPLING.measuredRuns}"><div id="root"></div><script type="module" src="/harness.tsx"></script></body></html>`);
  await writeFile(path.join(temporary, "harness.tsx"), `import ${JSON.stringify(path.join(repo, "scripts/fixtures/performance-dom.tsx"))};`);
  await build({ root: temporary, configFile: false, plugins: [react()], publicDir: path.join(repo, "public"), logLevel: "error", build: { outDir: path.join(temporary, "dist"), emptyOutDir: true } });
  const result = await new Promise((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error("Browser performance fixture timed out")), 180_000);
    server = createServer(async (req, res) => {
      try {
        if (req.method === "POST" && req.url === resultPath) {
          let body = "";
          for await (const chunk of req) { body += chunk; if (body.length > 1_000_000) throw new Error("Oversized benchmark report"); }
          const report = JSON.parse(body);
          res.end("ok");
          resolve(report);
          return;
        }
        const output = path.join(temporary, "dist");
        const requested = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
        const file = path.resolve(output, `.${requested === "/" ? "/index.html" : requested}`);
        if (!file.startsWith(`${output}${path.sep}`)) { res.writeHead(403).end(); return; }
        res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".woff2") ? "font/woff2" : "text/html");
        res.end(await readFile(file));
      } catch (error) { res.writeHead(500).end(); if (req.url === resultPath) reject(error); }
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      // No virtual-time budget: measurements must use a real clock.
      child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${profile}`, "--window-size=1366,900", `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore" });
      child.once("error", reject);
      child.once("exit", code => reject(new Error(`Benchmark browser exited before results (${code})`)));
    });
  });
  if (result.error) throw new Error(result.error);
  const report = summarizeBrowserReport({ at: new Date().toISOString(), platform: process.platform, release: os.release(), arch: process.arch, cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, memoryGiB: Math.round(os.totalmem() / 2 ** 30), ...result });
  await mkdir(path.join(repo, "artifacts/performance"), { recursive: true });
  await writeFile(path.join(repo, "artifacts/performance/browser.json"), JSON.stringify(report, null, 2));
  console.log(`Browser: one warm-up and ${BROWSER_SAMPLING.measuredRuns} measured trials per workload (raw trials in artifacts/performance/browser.json)`);
  for (const group of ["provider", "search"]) for (const row of report[group]) {
    console.log(`${row.threats} threats / ${group}`);
    for (const [operation, value] of Object.entries(row.measurements)) {
      console.log(`  ${operation}: median ${value.medianMs.toFixed(1)}ms; p95 ${value.p95Ms.toFixed(1)}ms; max ${value.maxMs.toFixed(1)}ms (${value.samples} samples)`);
    }
  }
  if (process.argv.includes("--check")) assertBrowserBudget(report);
} finally {
  clearTimeout(timeout);
  if (child && child.exitCode === null && child.signalCode === null) {
    const closed = new Promise(resolve => child.once("close", resolve));
    child.kill("SIGKILL");
    await closed;
  }
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await rm(temporary, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
