import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { parseConfig } from "../services/team-review/config.mjs";
import { SessionStore } from "../services/team-review/session-store.mjs";
import { ReviewStore } from "../services/team-review/reviews.mjs";
import { createHandler } from "../services/team-review/http.mjs";
import { loadPortal } from "../services/team-review/portal-assets.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let chrome;
for (const candidate of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean)) {
  try { await access(candidate, constants.X_OK); chrome = candidate; break; } catch { /* next candidate */ }
}
if (!chrome) throw new Error("Chrome is required for portal checks");
const temporary = await mkdtemp(path.join(repo, ".tara-review-portal-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "oxtara-review-portal-"));
const store = new SessionStore(":memory:");
const layouts = [];
let server, child, timeout;
try {
  await writeFile(path.join(temporary, "index.html"), '<!doctype html><html lang="en"><head><title>Team review browser checks</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/harness.tsx"></script></body></html>');
  await writeFile(path.join(temporary, "harness.tsx"), `import ${JSON.stringify(path.join(repo, "scripts/fixtures/team-review-portal-dom.tsx"))};`);
  await build({ root: temporary, configFile: false, plugins: [react()], publicDir: path.join(repo, "public"), logLevel: "error", build: { outDir: path.join(temporary, "dist"), emptyOutDir: true } });
  const portal = loadPortal(path.join(temporary, "dist"));
  const shippedPortal = loadPortal(path.join(repo, "services/team-review/generated/portal"));
  for (const [url, asset] of shippedPortal) if (url !== "/") portal.set(url, asset);
  for (const theme of ["light", "dark"]) {
    const script = `/__preview-theme-${theme}.js`;
    portal.set(script, { type: "text/javascript", body: Buffer.from(`localStorage.setItem("oxtara.review-theme", "${theme}"); const check = setInterval(() => { if (document.querySelector("[data-review-status]")) { clearInterval(check); fetch("/__test/layout", { method: "POST", body: JSON.stringify({theme:"${theme}",width:innerWidth,scrollWidth:document.documentElement.scrollWidth}) }); } }, 50);`) });
    portal.set(`/__preview-${theme}`, { type: "text/html; charset=utf-8", body: Buffer.from(shippedPortal.get("/").body.toString().replace("<head>", `<head><script type="module" src="${script}"></script>`)) });
  }
  let handler, failDecision = false, failSnapshot = false, failSubmission = false, delayDecision = false, releaseDecision;
  const report = await new Promise((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error("Portal browser checks timed out")), 90000);
    server = createServer(async (req, res) => {
      if (req.method === "POST" && req.url === "/__test/layout") { let body = ""; for await (const chunk of req) body += chunk; layouts.push(JSON.parse(body)); res.end("ok"); return; }
      const preview = /^\/__test\/preview\/(light|dark)\/([a-f0-9-]{36})$/.exec(req.url);
      if (preview) {
        const token = randomBytes(32).toString("base64url");
        store.addSession(token, { id: "303", login: "user-303" }, randomBytes(32).toString("base64url"), Date.now() + 3600000, Date.now());
        res.writeHead(302, { "Set-Cookie": `oxtara-session=${token}; Path=/; HttpOnly; SameSite=Lax`, Location: `/__preview-${preview[1]}?review=${preview[2]}` }); res.end(); return;
      }
      if (req.url === "/__test/fail-next-decision") { failDecision = true; res.end("ok"); return; }
      if (req.url === "/__test/delay-next-decision") { delayDecision = true; res.end("ok"); return; }
      if (req.url === "/__test/decision-pending") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ pending: !!releaseDecision })); return; }
      if (req.url === "/__test/release-decision") { releaseDecision?.(); releaseDecision = undefined; res.end("ok"); return; }
      if (req.url === "/__test/fail-submission-response") { failSubmission = true; res.end("ok"); return; }
      if (req.url === "/__test/fail-next-snapshot") { failSnapshot = true; res.end("ok"); return; }
      if (req.url === "/__test/expire-session") { store.db.exec("DELETE FROM sessions"); res.end("ok"); return; }
      if (failDecision && req.method === "POST" && req.url.endsWith("/decisions")) { failDecision = false; res.writeHead(409, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "Injected stale decision failure. Reload before deciding." })); return; }
      if (failSnapshot && req.url.endsWith("/snapshot")) { failSnapshot = false; res.writeHead(503, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "Snapshot temporarily unavailable" })); return; }
      if (delayDecision && req.method === "POST" && req.url.endsWith("/decisions")) { delayDecision = false; const end = res.end.bind(res); res.end = body => { releaseDecision = () => end(body); return res; }; }
      if (failSubmission && req.method === "POST" && req.url === "/api/reviews") {
        failSubmission = false;
        const writeHead = res.writeHead.bind(res), end = res.end.bind(res);
        let committed = false;
        res.writeHead = (status, headers) => { committed = status === 201; return writeHead(committed ? 503 : status, headers); };
        res.end = body => end(committed ? JSON.stringify({ error: "Submission response was lost. Retry the same submission." }) : body);
      }
      if (/^\/__test\/session\/(101|202|303)$/.test(req.url)) {
        const id = req.url.split("/").pop(), token = randomBytes(32).toString("base64url");
        store.addSession(token, { id, login: `user-${id}` }, randomBytes(32).toString("base64url"), Date.now() + 3600000, Date.now());
        res.writeHead(204, { "Set-Cookie": `oxtara-session=${token}; Path=/; HttpOnly; SameSite=Lax` }); res.end(); return;
      }
      if (req.method === "POST" && req.url === "/__test/result") {
        try { let text = ""; for await (const chunk of req) { text += chunk; if (text.length > 5000000) throw new Error("Oversized test report"); } res.end("ok"); resolve(JSON.parse(text)); }
        catch (error) { reject(error); }
        return;
      }
      await handler(req, res);
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const config = parseConfig({ REVIEW_PUBLIC_URL: origin, REVIEW_ALLOW_HTTP_LOOPBACK: "true", REVIEW_DATABASE: ":memory:", GITHUB_CLIENT_ID: "unused-test-client", GITHUB_CLIENT_SECRET: "unused-test-secret", REVIEW_MEMBERS: '{"101":["submitter"],"202":["reviewer"],"303":["approver"]}' });
      const reviews = new ReviewStore({ db: store.db, members: config.members, privateKey: generateKeyPairSync("ed25519").privateKey, origin });
      handler = createHandler({ config, store, reviews, portal });
      child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${profile}`, "--window-size=1366,900", origin], { stdio: "ignore" });
      child.once("error", reject);
      child.once("exit", code => reject(new Error(`Portal browser exited before results (${code})`)));
    });
  });
  const artifacts = path.join(repo, "artifacts/team-review");
  await mkdir(artifacts, { recursive: true });
  await writeFile(path.join(artifacts, "portal.json"), JSON.stringify(report, null, 2));
  if (report.error) throw new Error(report.error);
  if (store.db.prepare("SELECT count(*) AS n FROM team_reviews").get().n !== 3) throw new Error("Submission retry created a duplicate review");
  console.log(`Portal submission/review/approval/logout passed; ${report.scans.length} theme/accessibility scans. Incomplete results are saved for manual review.`);
  if (child && child.exitCode === null && child.signalCode === null) { const closed = new Promise(resolve => child.once("close", resolve)); child.kill("SIGKILL"); await closed; }
  for (const [theme, width] of [["light", 1366], ["dark", 1366], ["light", 500]]) {
    await new Promise((resolve, reject) => {
      child = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${profile}`, `--window-size=${width},1000`, "--virtual-time-budget=10000", `--screenshot=${path.join(artifacts, `portal-${theme}${width === 500 ? "-narrow" : ""}.png`)}`, `http://127.0.0.1:${server.address().port}/__test/preview/${theme}/${report.reviewId}`], { stdio: "ignore" });
      const deadline = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Portal screenshot timed out")); }, 30000);
      child.once("error", error => { clearTimeout(deadline); reject(error); });
      child.once("close", code => { clearTimeout(deadline); code === 0 ? resolve() : reject(new Error(`Portal screenshot failed (${code})`)); });
    });
  }
  if (layouts.length !== 3 || !layouts.some(row => row.width <= 500) || layouts.some(row => row.scrollWidth > row.width)) throw new Error(`Portal layout overflow or missing render: ${JSON.stringify(layouts)}`);
  await writeFile(path.join(artifacts, "portal.json"), JSON.stringify({ ...report, layouts }, null, 2));
} finally {
  clearTimeout(timeout);
  if (child && child.exitCode === null && child.signalCode === null) { const closed = new Promise(resolve => child.once("close", resolve)); child.kill("SIGKILL"); await closed; }
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  store.close();
  await rm(temporary, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
