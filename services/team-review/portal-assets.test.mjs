import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadPortal } from "./portal-assets.mjs";

test("portal assets are explicit, self-contained and exclude tests and server code", () => {
  const assets = loadPortal(fileURLToPath(new URL("./generated/portal", import.meta.url)));
  assert.match(assets.get("/").body.toString(), /<title>Team reviews/);
  assert.ok(Array.from(assets.values()).some(asset => asset.type === "font/woff2"));
  for (const forbidden of ["/../config.mjs", "/config.mjs", "/generated/snapshot.mjs", "/__test/session/101"]) assert.equal(assets.has(forbidden), false);
  for (const [name, asset] of assets) if (name.endsWith(".js")) assert.doesNotMatch(asset.body.toString(), /__test\/|unused-test-secret|fake-provider/);
});
