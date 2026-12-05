import { createServer } from "node:http";
import { parseConfig } from "./config.mjs";
import { SessionStore } from "./session-store.mjs";
import { createHandler } from "./http.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadPortal } from "./portal-assets.mjs";

const config = parseConfig(process.env);
if (config.database === ":memory:") throw new Error("The service requires a persistent database; memory storage is test-only");
process.umask(0o077);
const store = new SessionStore(config.database);
let reviews;
if (process.env.REVIEW_SIGNING_KEY_FILE) {
  const { ReviewStore, parsePublicKeyBundle } = await import("./reviews.mjs");
  const previousPublicKeys = process.env.REVIEW_PREVIOUS_PUBLIC_KEYS_FILE
    ? parsePublicKeyBundle(readFileSync(process.env.REVIEW_PREVIOUS_PUBLIC_KEYS_FILE, "utf8"))
    : [];
  reviews = new ReviewStore({
    db: store.db,
    members: config.members,
    origin: config.origin,
    privateKey: readFileSync(process.env.REVIEW_SIGNING_KEY_FILE),
    previousPublicKeys,
  });
}

const pruneArg = process.argv.find(arg => arg.startsWith("--prune-closed-days="));
if (pruneArg) {
  if (!reviews) throw new Error("REVIEW_SIGNING_KEY_FILE is required to verify and prune closed reviews");
  const days = Number(pruneArg.slice("--prune-closed-days=".length));
  if (!Number.isFinite(days) || days < 1) throw new Error("--prune-closed-days must be a positive number of days");
  const archiveOut = process.argv.find(arg => arg.startsWith("--archive-out="))?.slice("--archive-out=".length);
  const dryRun = process.argv.includes("--dry-run");
  const olderThanIso = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const result = reviews.pruneClosedReviews({ olderThanIso, dryRun });
  if (archiveOut) writeFileSync(archiveOut, JSON.stringify(result.archive, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ dryRun, olderThanIso, prunedCount: result.prunedIds.length, skippedActive: result.skippedActive, skippedRecent: result.skippedRecent, archiveOut: archiveOut ?? null }));
  store.close();
  process.exit(0);
}

const portal = loadPortal(fileURLToPath(new URL("./generated/portal", import.meta.url)));
const server = createServer({ maxHeaderSize: 16384, requestTimeout: 15000, headersTimeout: 10000, keepAliveTimeout: 5000 }, createHandler({ config, store, reviews, portal }));
const port = Number(process.env.REVIEW_PORT ?? "3040");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("REVIEW_PORT must be a valid port");
// A TLS proxy must preserve the configured public Host. Forwarded headers are
// deliberately ignored for origin decisions and client-address rate limiting.
server.listen(port, "127.0.0.1", () => console.log(`Team sign-in listening on loopback port ${port}`));
const stop = () => { server.close(() => { store.close(); }); server.closeIdleConnections(); };
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
