import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";
import { assertCoreBudget } from "./performance-budgets.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporary = await mkdtemp(path.join(repo, ".tara-performance-"));
try {
  await build({ configFile: false, logLevel: "error", build: { ssr: path.join(repo, "scripts/fixtures/performance.ts"), outDir: temporary, minify: false, rollupOptions: { output: { entryFileNames: "performance.mjs" } } } });
  const { PERFORMANCE_SIZES, measureCore } = await import(pathToFileURL(path.join(temporary, "performance.mjs")).href);
  const report = { at: new Date().toISOString(), runtime: process.version, platform: process.platform, release: os.release(), arch: process.arch, cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, memoryGiB: Math.round(os.totalmem() / 2 ** 30), scope: "Node core operations; excludes browser rendering and native IPC/disk persistence", results: [] };
  for (const size of PERFORMANCE_SIZES) {
    const result = measureCore(size);
    report.results.push(result);
    console.log(`${size} threats, ${(result.utf8Bytes / 2 ** 20).toFixed(2)} MiB`);
    for (const [name, value] of Object.entries(result.measurements)) console.log(`  ${name}: median ${value.medianMs.toFixed(1)}ms; p95 ${value.p95Ms.toFixed(1)}ms`);
  }
  const artifacts = path.join(repo, "artifacts/performance");
  await mkdir(artifacts, { recursive: true });
  await writeFile(path.join(artifacts, "core.json"), JSON.stringify(report, null, 2));
  if (process.argv.includes("--check")) assertCoreBudget(report);
} finally { await rm(temporary, { recursive: true, force: true }); }
