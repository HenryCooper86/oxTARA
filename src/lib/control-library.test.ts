import { describe, expect, it } from "vitest";
import {
  dedupeLibraryControls, libraryControlFromControl, removeLibraryControl, sanitizeLibraryControl, upsertLibraryControl,
} from "./control-library";
import { makeControl } from "./__fixtures__/project";

describe("the device-local control library", () => {
  it("captures title and description only — never status or owner, per-project evidence stays per-project", () => {
    const control = makeControl({ title: "Signed firmware updates", description: "  Signed images verified at boot.  ", status: "verified", owner: "Ava" });
    const entry = libraryControlFromControl(control, "Reference TARA", "2026-09-25T10:00:00.000Z");
    expect(entry).toEqual({
      title: "Signed firmware updates",
      description: "Signed images verified at boot.",
      savedAt: "2026-09-25T10:00:00.000Z",
      savedFrom: "Reference TARA",
    });
    expect(Object.keys(entry).sort()).toEqual(["description", "savedAt", "savedFrom", "title"]);
  });

  it("drops stored entries without a real title instead of repairing them", () => {
    expect(sanitizeLibraryControl({ title: "   " })).toBeNull();
    expect(sanitizeLibraryControl("Signed updates")).toBeNull();
    expect(sanitizeLibraryControl(null)).toBeNull();
    expect(sanitizeLibraryControl({ title: "Segmentation" })?.title).toBe("Segmentation");
  });

  it("upserts on the registry's normalized title", () => {
    const first = upsertLibraryControl([], libraryControlFromControl({ title: "Signed firmware updates" }, "A", "T0"));
    expect(first.updated).toBe(false);
    expect(first.list).toHaveLength(1);
    const again = upsertLibraryControl(first.list, libraryControlFromControl({ title: "SIGNED FIRMWARE UPDATES", description: "Refreshed." }, "B", "T1"));
    expect(again.updated).toBe(true);
    expect(again.list).toHaveLength(1);
    expect(again.list[0].description).toBe("Refreshed.");
    expect(again.list[0].savedFrom).toBe("B");
    const other = upsertLibraryControl(again.list, libraryControlFromControl({ title: "Network segmentation" }, "B", "T2"));
    expect(other.updated).toBe(false);
    expect(other.list).toHaveLength(2);
  });

  it("dedupes and removes by normalized title", () => {
    const list = dedupeLibraryControls([
      libraryControlFromControl({ title: "Signed firmware updates" }, "A", "T0"),
      libraryControlFromControl({ title: "signed firmware updates" }, "B", "T1"),
      libraryControlFromControl({ title: "Network segmentation" }, "B", "T2"),
    ]);
    expect(list.map((entry) => entry.title)).toEqual(["Signed firmware updates", "Network segmentation"]);
    expect(removeLibraryControl(list, "SIGNED FIRMWARE UPDATES")).toHaveLength(1);
  });
});
