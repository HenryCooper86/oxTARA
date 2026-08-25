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
});
