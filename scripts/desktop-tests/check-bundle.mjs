import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const [directory = "dist", mode = "production"] = process.argv.slice(2);
assert.ok(["production", "desktop-tests"].includes(mode), "Expected production or desktop-tests mode");
let found = false;
async function inspect(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) await inspect(file);
    else if (entry.name.endsWith(".js")) {
      const text = await readFile(file, "utf8");
      if (text.includes("__oxtaraDesktop") || text.includes("desktop_test_info")) found = true;
    }
  }
}
await inspect(directory);
assert.equal(found, mode === "desktop-tests", `${mode} bundle has incorrect test instrumentation`);
console.log(`${mode} bundle instrumentation check passed`);
