import { describe, expect, it } from "vitest";
import { normalizeAiSettings, settingsWithoutPersistedSecrets } from "./providers";

describe("provider credential persistence", () => {
  it("preserves the secure-storage marker while normalizing a sanitized provider", () => {
    const settings = normalizeAiSettings({
      activeProviderId: "cloud-1",
      providers: [{
        id: "cloud-1",
        name: "Cloud",
        protocol: "openai-compatible",
        baseUrl: "https://example.test/v1",
        apiKey: "",
        credentialStored: true,
        model: "model",
        enabled: true,
        priority: 1,
        tags: ["cloud"],
      }],
    });

    expect(settings.providers.find((provider) => provider.id === "cloud-1")).toMatchObject({
      apiKey: "",
      credentialStored: true,
    });
  });

  it("gives legacy single-provider settings the same deterministic keychain identity as Rust", () => {
    const settings = normalizeAiSettings({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "",
      credentialStored: true,
    });

    expect(settings.providers.find((provider) => provider.protocol !== "offline")).toMatchObject({
      id: "legacy:openai",
      credentialStored: true,
    });
  });

  it("strips both plaintext keys and desktop-only markers from browser persistence", () => {
    const settings = normalizeAiSettings({
      activeProviderId: "cloud-1",
      providers: [{
        id: "cloud-1",
        name: "Cloud",
        protocol: "openai-compatible",
        baseUrl: "https://example.test/v1",
        apiKey: "do-not-persist",
        credentialStored: true,
        model: "model",
        enabled: true,
        priority: 1,
        tags: [],
      }],
    });

    const persisted = settingsWithoutPersistedSecrets(settings);
    expect(persisted.providers.find((provider) => provider.id === "cloud-1")).toMatchObject({
      apiKey: "",
      credentialStored: false,
    });
    expect(JSON.stringify(persisted)).not.toContain("do-not-persist");
  });

  // The Settings "Run due assurance monitors automatically" toggle writes
  // monitorScheduling: false; normalizeAiSettings is the load path for BOTH
  // storage backends, so dropping the field here turned the toggle back on
  // after every restart.
  it("survives a monitorScheduling=false round-trip through normalize", () => {
    const off = normalizeAiSettings({ monitorScheduling: false });
    expect(off.monitorScheduling).toBe(false);
    expect(normalizeAiSettings(JSON.parse(JSON.stringify(off))).monitorScheduling).toBe(false);

    // Absent (and any non-false) means on — the toggle's default.
    expect(normalizeAiSettings({}).monitorScheduling).toBeUndefined();
    expect(normalizeAiSettings({ monitorScheduling: true }).monitorScheduling).toBeUndefined();
  });
});
