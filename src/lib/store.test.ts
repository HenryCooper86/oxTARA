import { describe, expect, it } from "vitest";
import { mergeAppearance } from "./store";
import { DEFAULT_AI_SETTINGS } from "./providers";

// setTheme/setDensity must not flush staged (unsaved) settings edits to disk.
// The topbar's compact AppearanceControls is visible on every view, including
// Settings, so a user mid-edit on a provider's API key who clicks the theme
// toggle must have that edit survive in memory (so it isn't lost) without it
// being written to disk (so there's no silent, Save-button-less persistence of
// an in-progress edit). See mergeAppearance in store.tsx for the mechanism.
describe("mergeAppearance", () => {
  it("keeps a staged, unsaved edit out of what gets written to disk", () => {
    const persisted = { ...DEFAULT_AI_SETTINGS };
    // `memory` stands in for settingsRef.current: the last-persisted baseline
    // plus a staged edit (an in-progress systemPrompt rewrite) the user has not
    // saved yet.
    const memory = { ...persisted, systemPrompt: "DRAFT — do not persist yet" };

    const { memory: nextMemory, disk } = mergeAppearance(persisted, memory, "theme", "light");

    // The staged edit must not appear in what would be persisted...
    expect(disk.systemPrompt).toBe(persisted.systemPrompt);
    expect(disk.systemPrompt).not.toBe("DRAFT — do not persist yet");
    // ...disk should be exactly the last-persisted baseline plus only the
    // appearance change, nothing else...
    expect(disk).toEqual({ ...persisted, theme: "light" });
    // ...while memory must keep the staged edit, so it isn't lost.
    expect(nextMemory.systemPrompt).toBe("DRAFT — do not persist yet");
    expect(nextMemory).toEqual({ ...memory, theme: "light" });
  });

  it("does the same for density", () => {
    const persisted = { ...DEFAULT_AI_SETTINGS };
    const memory = { ...persisted, activeProviderId: "staged-provider-not-saved" };

    const { memory: nextMemory, disk } = mergeAppearance(persisted, memory, "density", "compact");

    expect(disk.activeProviderId).toBe(persisted.activeProviderId);
    expect(disk).toEqual({ ...persisted, density: "compact" });
    expect(nextMemory.activeProviderId).toBe("staged-provider-not-saved");
    expect(nextMemory).toEqual({ ...memory, density: "compact" });
  });

  it("still applies the appearance change to disk when nothing is staged", () => {
    const persisted = { ...DEFAULT_AI_SETTINGS };
    const { memory, disk } = mergeAppearance(persisted, persisted, "theme", "dark");
    expect(disk).toEqual(memory);
    expect(disk.theme).toBe("dark");
  });
});
