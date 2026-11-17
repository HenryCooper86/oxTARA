import { describe, expect, it } from "vitest";
import html from "../../index.html?raw";

const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!script) throw new Error("Appearance bootstrap script missing");

function bootstrap(cache: string | null, prefersLight: boolean, legacy = {}) {
  const attrs = new Map<string, string>();
  const data = new Map<string, string>([["tara-agent.settings.v1", JSON.stringify(legacy)]]);
  if (cache !== null) data.set("oxtara.appearance.v1", cache);
  const meta = new Map<string, string>();
  // Execute the actual inline bootstrap with isolated browser dependencies.
  const runBootstrap = new Function("localStorage", "document", "window", script!);
  runBootstrap(
    { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) },
    {
      documentElement: { setAttribute: (key: string, value: string) => attrs.set(key, value) },
      querySelector: () => ({ setAttribute: (key: string, value: string) => meta.set(key, value) }),
    },
    { matchMedia: () => ({ matches: prefersLight }) },
  );
  return { attrs, data, meta };
}

describe("Appearance before first paint", () => {
  it("uses cached desktop appearance over stale legacy settings while scrubbing credentials", () => {
    const { attrs, data, meta } = bootstrap(JSON.stringify({ theme: "light", density: "compact" }), false, {
      theme: "dark", apiKey: "legacy-secret", providers: [{ apiKey: "legacy-provider-secret", credentialStored: true }],
    });
    expect(attrs.get("data-theme")).toBe("light");
    expect(attrs.get("data-density")).toBe("compact");
    expect(meta.get("content")).toBe("#ffffff");
    expect(data.get("tara-agent.settings.v1")).not.toContain("legacy-secret");
    expect(data.get("tara-agent.settings.v1")).not.toContain("legacy-provider-secret");
  });

  it("lets CSS follow the system and updates browser chrome for both OS modes", () => {
    for (const prefersLight of [true, false]) {
      const { attrs, meta } = bootstrap(JSON.stringify({ theme: "system", density: "comfortable" }), prefersLight);
      expect(attrs.has("data-theme")).toBe(false);
      expect(meta.get("content")).toBe(prefersLight ? "#ffffff" : "#0f0f0f");
    }
  });

  it("falls back to legacy appearance when the new cache is malformed", () => {
    const { attrs } = bootstrap("invalid-json", true, { theme: "dark", density: "compact" });
    expect(attrs.get("data-theme")).toBe("dark");
    expect(attrs.get("data-density")).toBe("compact");
  });
});
