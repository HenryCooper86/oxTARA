import { createServer } from "node:http";
import { parseConfig } from "./config.mjs";
import { SessionStore } from "./session-store.mjs";
import { createHandler } from "./http.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadPortal } from "./portal-assets.mjs";

const config = parseConfig(process.env);
if (config.database === ":memory:") throw new Error("The service requires a persistent database; memory storage is test-only");
process.umask(0o077);
const store = new SessionStore(config.database);
let reviews;
if (process.env.REVIEW_SIGNING_KEY_FILE) {
  const { ReviewStore } = await import("./reviews.mjs");
  reviews = new ReviewStore({ db: store.db, members: config.members, origin: config.origin, privateKey: readFileSync(process.env.REVIEW_SIGNING_KEY_FILE) });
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
