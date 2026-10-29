// Settings delete/test guards that no static render can express.
//
// This repo's vitest config runs in `environment: "node"` — no DOM — so button
// clicks can't be driven (see Assurance.test.tsx's header for the general
// limitation). The two behaviors pinned here live in handlers only a click
// reaches, so they're guarded at source level instead, the same technique
// Shell.test.tsx uses for its keydown listener: removing the `window.confirm`
// gate or the `if (testingId) return` / try-finally in `runTest` turns these
// red.
import { describe, expect, it } from "vitest";
import settingsSource from "./Settings.tsx?raw";

/** The body of an arrow-function const in Settings.tsx (non-greedy, stops at
 *  the next top-level const — Settings declares its handlers one per `const`). */
function handlerBody(source: string, name: string): string {
  const match = new RegExp(`const ${name} = [\\s\\S]*?\\n  \\};`).exec(source);
  if (!match) throw new Error(`handler ${name} not found in Settings.tsx`);
  return match[0];
}

describe("Settings.tsx source — destructive and async guards", () => {
  it("confirms before removing a provider, naming the credential loss", () => {
    const body = handlerBody(settingsSource, "removeProvider");
    const confirmAt = body.indexOf("window.confirm(");
    const mutateAt = body.indexOf("app.updateSettings(");
    expect(confirmAt).toBeGreaterThanOrEqual(0);
    expect(mutateAt).toBeGreaterThan(confirmAt);
    expect(body.slice(confirmAt, mutateAt)).toMatch(/Delete provider/);
    expect(body.slice(confirmAt, mutateAt)).toMatch(/credential reference/);
  });

  it("ignores a second provider test while one is in flight and always clears the spinner", () => {
    const body = handlerBody(settingsSource, "runTest");
    expect(body).toContain("if (testingId) return;");
    const tryAt = body.indexOf("try {");
    const finallyAt = body.indexOf("} finally {");
    expect(tryAt).toBeGreaterThanOrEqual(0);
    expect(finallyAt).toBeGreaterThan(tryAt);
    expect(body.slice(finallyAt)).toContain("setTestingId(null)");
  });
});

/** The full body of a top-level function component in Settings.tsx (its closing
 * brace is the first brace at column zero, so the non-greedy stop is safe). */
function componentBody(source: string, name: string): string {
  const match = new RegExp(`function ${name}\\(\\) \\{[\\s\\S]*?\\n\\}`).exec(source);
  if (!match) throw new Error(`component ${name} not found in Settings.tsx`);
  return match[0];
}

describe("Settings.tsx source — About card", () => {
  it("states the running version behind an isTauri gate and names the changelog and pilot guide", () => {
    expect(settingsSource).toContain(`import { getVersion } from "@tauri-apps/api/app";`);
    const body = componentBody(settingsSource, "AboutCard");
    const guardAt = body.indexOf("if (!isTauri()) return;");
    const callAt = body.indexOf("getVersion()");
    expect(guardAt).toBeGreaterThanOrEqual(0);
    expect(callAt).toBeGreaterThan(guardAt);
    expect(body).toContain(`version || (isTauri() ? "" : "Browser preview")`);
    expect(body).toContain("CHANGELOG.md");
    expect(body).toContain("docs/product/tata-engineer-pilot.md");
  });
});

