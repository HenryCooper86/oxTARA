import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { githubIdentity } from "./github.mjs";

const random = () => randomBytes(32).toString("base64url");
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const equal = (a, b) => typeof a === "string" && typeof b === "string" && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const escape = value => String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

function readCookie(req, name) {
  const values = (req.headers.cookie ?? "").split(";").map(value => value.trim()).filter(value => value.startsWith(`${name}=`));
  if (values.length !== 1) return "";
  const value = values[0].slice(name.length + 1);
  return tokenPattern.test(value) ? value : "";
}

async function readJson(req) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") throw Object.assign(new Error("Send JSON content"), { status: 415 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 21 * 1024 * 1024) { req.resume(); throw Object.assign(new Error("Submission exceeds 21 MiB"), { status: 413 }); }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Invalid JSON content"), { status: 400 }); }
}

export function createHandler({ config, store, reviews, portal, now = Date.now, identify = githubIdentity }) {
  const prefix = config.secureCookies ? "__Host-" : "";
  const sessionName = `${prefix}oxtara-session`, bindingName = `${prefix}oxtara-login`;
  const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${config.secureCookies ? "; Secure" : ""}`;
  const attempts = new Map();
  const send = (res, status, message) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(message)); };
  const authenticated = req => {
    const token = readCookie(req, sessionName);
    const session = token && store.session(token, now());
    const roles = session && config.members.get(session.githubId);
    if (!session || !roles?.length) { if (token) store.removeSession(token); return null; }
    return { token, csrfToken: session.csrf, identity: { id: session.githubId, login: session.login, roles } };
  };
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      if (req.headers.host !== new URL(config.origin).host || !req.url?.startsWith("/") || req.url.startsWith("//")) return send(res, 400, { error: "Invalid request origin" });
      const url = new URL(req.url, config.origin);
      if (req.method === "GET" && portal?.has(url.pathname)) {
        const asset = portal.get(url.pathname);
        res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
        res.writeHead(200, { "Content-Type": asset.type }); res.end(asset.body); return;
      }
      if (req.method === "GET" && url.pathname === "/auth/start") {
        const reviewId = url.searchParams.get("review");
        if (reviewId !== null && !/^[a-f0-9-]{36}$/.test(reviewId)) return send(res, 400, { error: "Invalid review link" });
        const time = now(), address = req.socket.remoteAddress;
        for (const [ip, value] of attempts) if (value.until <= time) attempts.delete(ip);
        const attempt = attempts.get(address) ?? { count: 0, until: time + 60000 };
        if (attempts.size >= 4096 || attempt.count >= 30) return send(res, 429, { error: "Too many sign-in attempts; try again later" });
        attempt.count++; attempts.set(address, attempt);
        const state = random(), binding = random(), verifier = random();
        store.addAttempt(state, binding, verifier, time + 600000, time, reviewId);
        const target = new URL("https://github.com/login/oauth/authorize");
        target.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: `${config.origin}/auth/callback`, scope: "", state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", allow_signup: "false" }).toString();
        res.writeHead(302, { Location: target.href, "Set-Cookie": cookie(bindingName, binding, 600) }); res.end(); return;
      }
      if (req.method === "GET" && url.pathname === "/auth/callback") {
        res.setHeader("Set-Cookie", cookie(bindingName, "", 0));
        const state = url.searchParams.get("state") ?? "", binding = readCookie(req, bindingName);
        if (!tokenPattern.test(state) || !binding) return send(res, 400, { error: "Sign-in expired or could not be verified. Start again." });
        const attempt = store.consumeAttempt(state, binding, now());
        const code = url.searchParams.get("code");
        if (!attempt || url.searchParams.has("error") || !code || code.length > 1024) return send(res, 400, { error: "Sign-in expired or could not be verified. Start again." });
        let identity;
        try { identity = await identify({ config, code, verifier: attempt.verifier }); }
        catch { return send(res, 502, { error: "GitHub sign-in could not complete. Start again." }); }
        if (!config.members.has(identity.id)) return send(res, 403, { error: "This GitHub account is not enabled for team reviews. Contact your service administrator." });
        const token = random(), csrf = random(), time = now();
        store.addSession(token, identity, csrf, time + 8 * 60 * 60 * 1000, time);
        const previous = readCookie(req, sessionName);
        if (previous) store.removeSession(previous);
        res.writeHead(303, { Location: attempt.reviewId ? `/?review=${encodeURIComponent(attempt.reviewId)}` : "/", "Set-Cookie": [cookie(bindingName, "", 0), cookie(sessionName, token, 28800)] }); res.end(); return;
      }
      if (req.method === "GET" && url.pathname === "/api/session") {
        const session = authenticated(req);
        return session ? send(res, 200, { identity: session.identity, csrfToken: session.csrfToken }) : send(res, 401, { error: "Sign in with GitHub" });
      }
      if (reviews && (url.pathname === "/api/reviews" || url.pathname.startsWith("/api/reviews/") || ["/api/members", "/api/signing-key"].includes(url.pathname))) {
        const session = authenticated(req);
        if (!session) return send(res, 401, { error: "Sign in with GitHub" });
        if (req.method === "POST" && (req.headers.origin !== config.origin || !equal(req.headers["x-csrf-token"], session.csrfToken))) return send(res, 403, { error: "Request could not be verified" });
        if (req.method === "GET" && url.pathname === "/api/members") return send(res, 200, Array.from(config.members, ([id, roles]) => ({ id, roles, login: store.knownLogin(id) })));
        if (req.method === "GET" && url.pathname === "/api/signing-key") return send(res, 200, { issuer: config.origin, algorithm: "Ed25519", publicKey: reviews.publicKey.export({ type: "spki", format: "pem" }) });
        if (url.pathname === "/api/reviews") {
          if (req.method === "GET") return send(res, 200, reviews.list(session.identity));
          if (req.method === "POST") return send(res, 201, reviews.create(session.identity, await readJson(req), req.headers["idempotency-key"]));
        }
        const match = /^\/api\/reviews\/([a-f0-9-]{36})(?:\/(snapshot|decisions|receipt))?$/.exec(url.pathname);
        if (match) {
          const [, id, action] = match;
          if (req.method === "GET" && !action) return send(res, 200, reviews.get(session.identity, id));
          if (req.method === "GET" && action === "snapshot") {
            const snapshot = reviews.snapshot(session.identity, id);
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="review-${id}.json"` }); res.end(snapshot.text); return;
          }
          if (req.method === "GET" && action === "receipt") return send(res, 200, reviews.receipt(session.identity, id));
          if (req.method === "POST" && action === "decisions") return send(res, 200, reviews.decide(session.identity, id, await readJson(req)));
        }
        return send(res, 404, { error: "Not found" });
      }
      if (req.method === "POST" && ["/api/logout", "/auth/logout"].includes(url.pathname)) {
        const session = authenticated(req);
        if (!session) return send(res, 401, { error: "Sign in with GitHub" });
        if (req.headers.origin !== config.origin) return send(res, 403, { error: "Request could not be verified" });
        let csrfToken = req.headers["x-csrf-token"];
        if (url.pathname === "/auth/logout") {
          if (req.headers["content-type"] !== "application/x-www-form-urlencoded") return send(res, 415, { error: "Unsupported form" });
          let body = "";
          for await (const chunk of req) {
            body += chunk.toString("utf8");
            if (body.length > 256) return send(res, 413, { error: "Form is too large" });
          }
          csrfToken = new URLSearchParams(body).get("csrf");
        }
        if (!equal(csrfToken, session.csrfToken)) return send(res, 403, { error: "Request could not be verified" });
        store.removeSession(session.token);
        res.setHeader("Set-Cookie", cookie(sessionName, "", 0));
        if (url.pathname === "/auth/logout") res.writeHead(303, { Location: "/" });
        else res.writeHead(204);
        res.end(); return;
      }
      if (req.method === "GET" && url.pathname === "/") {
        const session = authenticated(req);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>oxTARA team sign-in</title><main><h1>oxTARA team sign-in</h1>${session ? `<p>Signed in as <strong>${escape(session.identity.login)}</strong> (GitHub account ${escape(session.identity.id)}).</p><p>Assigned permissions: ${escape(session.identity.roles.join(", "))}.</p><form method="post" action="/auth/logout"><input type="hidden" name="csrf" value="${escape(session.csrfToken)}"><button type="submit">Sign out</button></form>` : '<p>Use your team’s registered GitHub account.</p><a href="/auth/start">Sign in with GitHub</a>'}<p>${reviews ? "The authenticated review API is enabled. The review portal and desktop integration are under development." : "This service currently provides sign-in only. Shared review decisions are not yet enabled."}</p></main></html>`);
        return;
      }
      send(res, 404, { error: "Not found" });
    } catch (error) {
      if (!res.headersSent) {
        const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 503;
        if (status === 413) res.setHeader("Connection", "close");
        send(res, status, { error: status === 503 ? "Team review service is temporarily unavailable" : error.message.slice(0, 500) });
      }
      else res.destroy();
    }
  };
}
