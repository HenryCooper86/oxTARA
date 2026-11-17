import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, get } from "node:http";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseConfig } from "./config.mjs";
import { SessionStore } from "./session-store.mjs";
import { createHandler } from "./http.mjs";
import { githubIdentity } from "./github.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");
const env = (origin = "http://127.0.0.1:3040") => ({ REVIEW_PUBLIC_URL: origin, REVIEW_ALLOW_HTTP_LOOPBACK: "true", GITHUB_CLIENT_ID: "test-client", GITHUB_CLIENT_SECRET: "test-secret", REVIEW_DATABASE: ":memory:", REVIEW_MEMBERS: JSON.stringify({ "101": ["submitter"], "202": ["reviewer"], "303": ["approver"] }) });
const cookie = response => response.headers.getSetCookie().map(value => value.split(";")[0]).filter(value => !value.endsWith("=")).join("; ");

async function fixture(t) {
  let handler;
  const server = createServer((req, res) => handler(req, res));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const config = parseConfig(env(origin));
  const store = new SessionStore(":memory:");
  let clock = Date.now(), account = { id: "101", login: "alice" }, upstreamCalls = 0, exchange;
  handler = createHandler({ config, store, now: () => clock, identify: async args => { upstreamCalls++; exchange = args; if (account instanceof Error) throw account; return account; } });
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); store.close(); });
  const request = (route, options = {}) => fetch(`${origin}${route}`, { redirect: "manual", ...options });
  const start = async () => {
    const response = await request("/auth/start");
    assert.equal(response.status, 302);
    return { response, location: new URL(response.headers.get("location")), cookie: cookie(response) };
  };
  const callback = (flow, overrides = {}) => request(`/auth/callback?code=code-1&state=${flow.location.searchParams.get("state")}`, { headers: { Cookie: flow.cookie }, ...overrides });
  const login = async () => { const response = await callback(await start()); assert.equal(response.status, 303); return cookie(response); };
  return { config, store, request, start, callback, login, origin, advance: ms => { clock += ms; }, account: value => { account = value; }, calls: () => upstreamCalls, exchange: () => exchange };
}

test("configuration requires a fixed safe origin, credentials and numeric account policy", () => {
  assert.equal(parseConfig(env("https://reviews.example.com")).secureCookies, true);
  for (const invalid of ["http://reviews.example.com", "https://reviews.example.com/path", "https://user:pass@reviews.example.com", "https://reviews.example.com/?q=x", "ftp://reviews.example.com"]) assert.throws(() => parseConfig(env(invalid)));
  for (const patch of [{ GITHUB_CLIENT_SECRET: "" }, { REVIEW_MEMBERS: '{}' }, { REVIEW_MEMBERS: '{"alice":["approver"]}' }, { REVIEW_MEMBERS: '{"101":["admin"]}' }, { REVIEW_ALLOW_HTTP_LOOPBACK: "false" }]) assert.throws(() => parseConfig({ ...env(), ...patch }));
});

test("GitHub sign-in uses browser-bound state, PKCE, stable IDs and opaque session cookies", async t => {
  const f = await fixture(t), flow = await f.start();
  assert.equal(flow.location.origin, "https://github.com");
  assert.equal(flow.location.searchParams.get("scope"), "");
  assert.equal(flow.location.searchParams.get("code_challenge_method"), "S256");
  assert.equal(flow.location.searchParams.get("redirect_uri"), `${f.origin}/auth/callback`);
  const response = await f.callback(flow);
  assert.equal(response.status, 303);
  const challenge = createHash("sha256").update(f.exchange().verifier).digest("base64url");
  assert.equal(flow.location.searchParams.get("code_challenge"), challenge);
  const sessionCookie = cookie(response);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  assert.match(response.headers.get("set-cookie"), /SameSite=Lax/);
  const session = await f.request("/api/session", { headers: { Cookie: sessionCookie } });
  assert.deepEqual((await session.json()).identity, { id: "101", login: "alice", roles: ["submitter"] });
  assert.equal(session.headers.get("cache-control"), "no-store");
  assert.equal((await f.callback(flow)).status, 400);
  assert.equal(f.calls(), 1);
});

test("state mismatch, missing binding, expiry and unknown accounts fail closed", async t => {
  const f = await fixture(t), flow = await f.start();
  assert.equal((await f.callback(flow, { headers: {} })).status, 400);
  assert.equal((await f.request("/auth/callback?code=x&state=wrong", { headers: { Cookie: flow.cookie } })).status, 400);
  assert.equal(f.calls(), 0);
  f.advance(600_001);
  assert.equal((await f.callback(flow)).status, 400);
  f.account({ id: "999", login: "alice" });
  const rejected = await f.callback(await f.start());
  assert.equal(rejected.status, 403);
  assert.equal(cookie(rejected), "");
  assert.equal((await f.request("/api/session")).status, 401);
});

test("logout requires matching Origin and CSRF, destroys session and rejects duplicate cookies", async t => {
  const f = await fixture(t), signedIn = await f.login();
  const session = await (await f.request("/api/session", { headers: { Cookie: signedIn } })).json();
  for (const headers of [{}, { Origin: "https://attacker.example", "X-CSRF-Token": session.csrfToken }, { Origin: f.origin, "X-CSRF-Token": "wrong" }]) {
    assert.equal((await f.request("/api/logout", { method: "POST", headers: { Cookie: signedIn, ...headers } })).status, 403);
  }
  assert.equal((await f.request("/api/session", { headers: { Cookie: `${signedIn}; ${signedIn}` } })).status, 401);
  assert.equal((await f.request("/api/logout", { method: "POST", headers: { Cookie: signedIn, Origin: f.origin, "X-CSRF-Token": session.csrfToken } })).status, 204);
  assert.equal((await f.request("/api/session", { headers: { Cookie: signedIn } })).status, 401);
});

test("sessions expire, removed accounts lose access, reauthentication invalidates the old session", async t => {
  const f = await fixture(t), old = await f.login();
  const flow = await f.start();
  const response = await f.callback(flow, { headers: { Cookie: `${flow.cookie}; ${old}` } });
  assert.equal(response.status, 303);
  assert.equal((await f.request("/api/session", { headers: { Cookie: old } })).status, 401);
  const current = cookie(response);
  f.config.members.delete("101");
  assert.equal((await f.request("/api/session", { headers: { Cookie: current } })).status, 401);
  f.config.members.set("101", ["submitter"]);
  const expiring = await f.login();
  f.advance(8 * 60 * 60 * 1000 + 1);
  assert.equal((await f.request("/api/session", { headers: { Cookie: expiring } })).status, 401);
});

test("provider failure exposes no secrets and consumes the login attempt", async t => {
  const f = await fixture(t), flow = await f.start();
  f.account(new Error("private-token secret"));
  const response = await f.callback(flow);
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /private-token|secret/);
  assert.equal((await f.callback(flow)).status, 400);
});

test("saved review links survive sign-in without permitting arbitrary redirects", async t => {
  const f = await fixture(t), review = "12345678-1234-1234-1234-123456789abc";
  const response = await f.request(`/auth/start?review=${review}`);
  const flow = { location: new URL(response.headers.get("location")), cookie: cookie(response) };
  assert.equal((await f.callback(flow)).headers.get("location"), `/?review=${review}`);
  for (const value of ["https://attacker.example", "//attacker.example", "../config.mjs"]) assert.equal((await f.request(`/auth/start?review=${encodeURIComponent(value)}`)).status, 400);
});

test("only one concurrent callback succeeds and the HTML logout form uses CSRF", async t => {
  const f = await fixture(t), flow = await f.start();
  const responses = await Promise.all([f.callback(flow), f.callback(flow)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [303, 400]);
  assert.equal(f.calls(), 1);
  const sessionCookie = cookie(responses.find(r => r.status === 303));
  const page = await f.request("/", { headers: { Cookie: sessionCookie } });
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const markup = await page.text(), csrf = markup.match(/name="csrf" value="([^"]+)"/)[1];
  const response = await f.request("/auth/logout", { method: "POST", headers: { Cookie: sessionCookie, Origin: f.origin, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf }) });
  assert.equal(response.status, 303);
  assert.equal((await f.request("/api/session", { headers: { Cookie: sessionCookie } })).status, 401);
});

test("sign-in rate limit and host validation reject abusive requests", async t => {
  const f = await fixture(t);
  for (let n = 0; n < 30; n++) await f.start();
  assert.equal((await f.request("/auth/start")).status, 429);
  f.advance(60001);
  await f.start();
  const status = await new Promise((resolve, reject) => get(f.origin, { headers: { Host: "attacker.example" } }, response => { response.resume(); resolve(response.statusCode); }).on("error", reject));
  assert.equal(status, 400);
});

test("SQLite stores hashed session credentials, survives restart and prunes expiry", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "oxtara-auth-test-"));
  try {
    const file = path.join(root, "sessions.sqlite");
    let store = new SessionStore(file);
    store.addSession("opaque-token", { id: "101", login: "alice" }, "csrf-value", 1000, 0);
    store.db.exec("DROP TABLE oauth_attempts; CREATE TABLE oauth_attempts (state_hash TEXT PRIMARY KEY, binding_hash TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL)");
    store.db.prepare("INSERT INTO oauth_attempts VALUES (?, ?, ?, ?)").run(hash("old-state"), hash("old-binding"), "old-verifier", 2000);
    store.close(); store = new SessionStore(file);
    try {
      assert.equal(store.consumeAttempt("old-state", "old-binding", 1).verifier, "old-verifier");
      assert.equal(store.session("opaque-token", 1).githubId, "101");
      assert.equal(store.db.prepare("SELECT token_hash FROM sessions").get().token_hash, hash("opaque-token"));
      assert.equal(store.session("opaque-token", 1000), undefined);
      assert.equal(store.db.prepare("SELECT count(*) AS n FROM sessions").get().n, 0);
      assert.equal(store.knownLogin("101"), "alice");
    } finally { store.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("GitHub adapter validates both responses, requests no repository data and follows no redirects", async () => {
  const calls = [];
  const transport = async (url, options) => { calls.push({ url, options }); return new Response(JSON.stringify(calls.length === 1 ? { access_token: "github-token", token_type: "bearer" } : { id: 101, login: "alice" })); };
  assert.deepEqual(await githubIdentity({ config: parseConfig(env()), code: "code", verifier: "verifier", fetchImpl: transport }), { id: "101", login: "alice" });
  assert.deepEqual(calls.map(call => call.url), ["https://github.com/login/oauth/access_token", "https://api.github.com/user"]);
  assert.ok(calls.every(call => call.options.redirect === "error"));
  assert.equal(calls[1].options.headers.Authorization, "Bearer github-token");
  for (const result of [{ error: "bad_verification_code" }, { access_token: "x", token_type: "basic" }]) {
    await assert.rejects(githubIdentity({ config: parseConfig(env()), code: "code", verifier: "verifier", fetchImpl: async () => new Response(JSON.stringify(result)) }));
  }
});

test("HTTPS deployments use host-only Secure cookies and never expose credentials", async () => {
  const config = parseConfig(env("https://review.example.com")), store = new SessionStore(":memory:");
  try {
    const headers = {};
    const res = { setHeader: (name, value) => { headers[name] = value; }, writeHead: (status, values) => Object.assign(headers, values), end: () => {} };
    await createHandler({ config, store })({ method: "GET", url: "/auth/start", headers: { host: "review.example.com" }, socket: { remoteAddress: "127.0.0.1" } }, res);
    assert.match(headers["Set-Cookie"], /^__Host-oxtara-login=/);
    assert.match(headers["Set-Cookie"], /; Secure$/);
    assert.doesNotMatch(headers["Set-Cookie"], /Domain=/);
    assert.doesNotMatch(JSON.stringify(headers), /test-secret/);
  } finally { store.close(); }
});

test("GitHub identity rejects malformed users, failed HTTP and oversized responses", async () => {
  for (const user of [{ id: "101", login: "alice" }, { id: -1, login: "alice" }, { id: 101, login: "<script>" }, { id: 2 ** 54, login: "alice" }]) {
    let call = 0;
    await assert.rejects(githubIdentity({ config: parseConfig(env()), code: "code", verifier: "verifier", fetchImpl: async () => new Response(JSON.stringify(++call === 1 ? { access_token: "gho_test", token_type: "bearer" } : user)) }));
  }
  for (const response of [new Response("private details", { status: 503 }), new Response("x".repeat(65537)), new Response("not-json")]) {
    await assert.rejects(githubIdentity({ config: parseConfig(env()), code: "code", verifier: "verifier", fetchImpl: async () => response }));
  }
});
