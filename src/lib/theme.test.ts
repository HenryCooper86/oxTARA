import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAppearance, resolveTheme, nextTheme, readCachedAppearance, cacheAppearance } from "./theme";
import { DEFAULT_AI_SETTINGS, normalizeAiSettings } from "./providers";

describe("appearance startup cache", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cycles in the same order as the sibling workbenches", () => {
    expect([nextTheme("dark"), nextTheme("light"), nextTheme("system")]).toEqual(["light", "system", "dark"]);
  });

  it("caches only appearance and ignores extra stored fields", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
    cacheAppearance("light", "compact");
    expect([...data.values()].map((value) => JSON.parse(value))).toEqual([{ theme: "light", density: "compact" }]);
    data.set("oxtara.appearance.v1", JSON.stringify({ theme: "dark", density: "compact", apiKey: "not-an-appearance-field" }));
    expect(readCachedAppearance()).toEqual({ theme: "dark", density: "compact" });
  });

  it("falls back to legacy appearance when the dedicated cache is absent or corrupt", () => {
    for (const cached of [null, "broken-json", "null"]) {
      vi.stubGlobal("localStorage", { getItem: (key: string) => key === "oxtara.appearance.v1" ? cached : JSON.stringify({ theme: "light", density: "compact" }) });
      expect(readCachedAppearance()).toEqual({ theme: "light", density: "compact" });
    }
  });

  it("uses safe defaults when storage is unavailable or preferences are invalid", () => {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ theme: "invalid", density: "wide" }) });
    expect(readCachedAppearance()).toEqual({ theme: "system", density: "comfortable" });
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(readCachedAppearance()).toEqual({ theme: "system", density: "comfortable" });
    expect(() => cacheAppearance("dark", "compact")).not.toThrow();
  });
});

describe("resolveTheme", () => {
  it("returns dark for an explicit dark preference regardless of the OS", () => {
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("returns light for an explicit light preference regardless of the OS", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("light", false)).toBe("light");
  });

  it("follows the OS when the preference is system", () => {
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
  });

  it("defaults an unknown preference to dark, the product default, regardless of the OS", () => {
    expect(resolveTheme(undefined, false)).toBe("dark");
    expect(resolveTheme(undefined, true)).toBe("dark");
  });
});

// applyAppearance carries the entire data-theme/data-density contract that the
// token CSS selects on. The suite runs with environment: "node", so `document`
// is undefined by default — stub just enough of it with plain objects (no jsdom,
// no new dependency) to observe which attribute calls it makes.
function stubDocument() {
  const attrs = new Map<string, string>();
  const documentElement = {
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    removeAttribute(name: string) {
      attrs.delete(name);
    },
  };
  const meta = { setAttribute() { /* theme-color is not under test here */ } };
  const doc = {
    documentElement,
    querySelector: () => meta,
  };
  return { doc, attrs };
}

describe("applyAppearance", () => {
  const globalWithDocument = globalThis as { document?: unknown };
  const originalDocument = globalWithDocument.document;

  afterEach(() => {
    if (originalDocument === undefined) delete globalWithDocument.document;
    else globalWithDocument.document = originalDocument;
  });

  it("removes data-theme for system rather than setting it to the string", () => {
    const { doc, attrs } = stubDocument();
    globalWithDocument.document = doc;
    attrs.set("data-theme", "dark"); // a stale attribute left behind by a prior render
    applyAppearance("system", "comfortable");
    expect(attrs.has("data-theme")).toBe(false);
  });

  it("sets data-theme to the explicit dark or light preference", () => {
    const { doc, attrs } = stubDocument();
    globalWithDocument.document = doc;
    applyAppearance("dark", "comfortable");
    expect(attrs.get("data-theme")).toBe("dark");
    applyAppearance("light", "comfortable");
    expect(attrs.get("data-theme")).toBe("light");
  });

  it("removes data-density for comfortable rather than setting it to the string", () => {
    const { doc, attrs } = stubDocument();
    globalWithDocument.document = doc;
    attrs.set("data-density", "compact"); // a stale attribute left behind by a prior render
    applyAppearance("dark", "comfortable");
    expect(attrs.has("data-density")).toBe(false);
  });

  it("sets data-density to compact", () => {
    const { doc, attrs } = stubDocument();
    globalWithDocument.document = doc;
    applyAppearance("dark", "compact");
    expect(attrs.get("data-density")).toBe("compact");
  });
});

// store.tsx's setTheme/setDensity persist by merging { theme } / { density } onto
// the current AiSettings object and writing it out (localStorage, and the Tauri
// `save_settings` command); on load that same object is round-tripped through
// normalizeAiSettings before it reaches the store. If normalizeAiSettings ever
// stopped passing theme/density through — as it silently did before a Phase 1
// fix — a set would still "succeed" but the preference would vanish on the next
// load. This locks the passthrough without needing to mount AppProvider's React
// state at all: it exercises the exact merge-then-normalize shape setTheme/
// setDensity produce.
describe("theme and density round-trip through AiSettings normalization", () => {
  it("preserves an explicit theme after a set-then-normalize round trip", () => {
    for (const preference of ["dark", "light", "system"] as const) {
      const saved = { ...DEFAULT_AI_SETTINGS, theme: preference };
      expect(normalizeAiSettings(saved).theme).toBe(preference);
    }
  });

  it("preserves an explicit density after a set-then-normalize round trip", () => {
    for (const preference of ["comfortable", "compact"] as const) {
      const saved = { ...DEFAULT_AI_SETTINGS, density: preference };
      expect(normalizeAiSettings(saved).density).toBe(preference);
    }
  });

  it("preserves both together, as a real setTheme call would merge them", () => {
    const saved = { ...DEFAULT_AI_SETTINGS, theme: "light" as const, density: "compact" as const };
    const normalized = normalizeAiSettings(saved);
    expect(normalized.theme).toBe("light");
    expect(normalized.density).toBe("compact");
  });
});
