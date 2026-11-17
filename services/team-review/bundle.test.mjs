import assert from "node:assert/strict";
import { test } from "node:test";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

test("server snapshot bundle runs outside the repository without node_modules", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "oxtara-snapshot-bundle-"));
  try {
    const destination = path.join(directory, "snapshot.mjs");
    await copyFile(new URL("./generated/snapshot.mjs", import.meta.url), destination);
    const { parseReviewSnapshot } = await import(pathToFileURL(destination).href);
    assert.equal(typeof parseReviewSnapshot, "function");
    assert.throws(() => parseReviewSnapshot("{}"), /snapshot/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
