import { describe, expect, it } from "vitest";
import { checkForUpdates } from "./updater";

describe("checkForUpdates", () => {
  it("degrades with a plain sentence in the dev browser (no updater plugin)", async () => {
    const result = await checkForUpdates();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("Update checks run in the desktop app.");
    else throw new Error("browser run must not find an update");
  });
});
