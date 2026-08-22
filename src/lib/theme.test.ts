import { afterEach, describe, expect, it } from "vitest";
import { applyAppearance, resolveTheme } from "./theme";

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
