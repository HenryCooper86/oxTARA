// Proves NAV and VIEWS cover each other 1:1 -- the property the compile-time
// guard in nav.ts can rule out one direction of (a missing View) but not the
// other (a duplicate entry masking a missing one). A ninth View added to
// VIEWS and forgotten here must fail loudly, at runtime, not silently pass
// with the palette or sidebar quietly missing an entry.
import { describe, expect, it } from "vitest";
import * as navRegistry from "./nav";
import { NAV, type NavDescriptor } from "./nav";
import { VIEWS } from "./store-context";

describe("NAV", () => {
  it("has exactly one descriptor per view in VIEWS, with no extras on either side", () => {
    const navIds = NAV.map((item) => item.id);
    expect(navIds).toHaveLength(VIEWS.length);
    expect(new Set(navIds).size).toBe(navIds.length); // no duplicate ids in NAV
    for (const view of VIEWS) expect(navIds).toContain(view);
    const viewSet = new Set<string>(VIEWS);
    for (const id of navIds) expect(viewSet.has(id)).toBe(true);
  });

  it("gives every descriptor a non-empty label", () => {
    for (const item of NAV) expect(item.label.trim().length).toBeGreaterThan(0);
  });

  it("keeps the architecture route stable while presenting the approved TARA Canvas identity", () => {
    const canvas = NAV.find((item) => item.id === "architecture");
    expect(canvas).toMatchObject({
      label: "TARA Canvas",
      projectRequired: true,
      group: "advanced",
    });
    expect(canvas?.searchTerms).toContain("architecture");
    expect(canvas?.searchTerms).toContain("data flows");
  });

  it("groups the approachable destinations in the approved sidebar order", () => {
    const descriptors = NAV as readonly (NavDescriptor & { group?: "primary" | "advanced" | "utility" })[];
    expect(descriptors.filter((item) => item.group === "primary").map(({ id, label }) => [id, label])).toEqual([
      ["dashboard", "Home"],
      ["tara", "Analysis"],
      ["library", "Guidance"],
      ["reports", "Reports"],
    ]);
    expect(descriptors.filter((item) => item.group === "advanced").map((item) => item.id)).toEqual([
      "architecture",
      "safety",
      "assurance",
      "governance",
      "continuousAssurance",
    ]);
    expect(descriptors.filter((item) => item.group === "utility").map((item) => item.id)).toEqual(["settings"]);
  });

  it("exposes one stable filter for sidebar groups", () => {
    const filter = (navRegistry as typeof navRegistry & {
      navItemsByGroup?: (group: "primary" | "advanced" | "utility") => readonly NavDescriptor[];
    }).navItemsByGroup;
    expect(filter).toBeTypeOf("function");
    expect(filter?.("advanced").map((item) => item.id)).toEqual([
      "architecture",
      "safety",
      "assurance",
      "governance",
      "continuousAssurance",
    ]);
  });
});
