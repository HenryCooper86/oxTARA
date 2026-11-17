import { normalizeTeamReviewTrust } from "./team-approval";
import type { AiProviderConfig, AiProviderProtocol, AiSettings } from "./types";
import { isRecord, strProp } from "./json";

export const OFFLINE_PROVIDER_ID = "tara-offline";

export interface ProviderPreset {
  id: string;
  name: string;
  protocol: AiProviderProtocol;
  baseUrl: string;
  model: string;
  tags: string[];
  keyHint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: "openai", name: "OpenAI", protocol: "openai-compatible", baseUrl: "https://api.openai.com/v1", model: "", tags: ["cloud", "general"], keyHint: "OpenAI API key" },
  { id: "anthropic", name: "Anthropic", protocol: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "", tags: ["cloud", "reasoning"], keyHint: "Anthropic API key" },
  { id: "gemini", name: "Google Gemini", protocol: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "", tags: ["cloud", "general"], keyHint: "Gemini API key" },
  { id: "deepseek", name: "DeepSeek", protocol: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", tags: ["cloud", "reasoning"], keyHint: "DeepSeek API key" },
  { id: "openrouter", name: "OpenRouter", protocol: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", model: "", tags: ["cloud", "model-catalog"], keyHint: "OpenRouter API key" },
  { id: "groq", name: "Groq", protocol: "openai-compatible", baseUrl: "https://api.groq.com/openai/v1", model: "", tags: ["cloud", "fast"], keyHint: "Groq API key" },
  { id: "ollama", name: "Ollama", protocol: "ollama", baseUrl: "http://localhost:11434", model: "", tags: ["local", "private"], keyHint: "No key required" },
  { id: "lmstudio", name: "LM Studio", protocol: "openai-compatible", baseUrl: "http://localhost:1234/v1", model: "", tags: ["local", "private"], keyHint: "No key required" },
  { id: "custom", name: "Custom endpoint", protocol: "openai-compatible", baseUrl: "", model: "", tags: ["custom"], keyHint: "Optional for local endpoints" },
];

export const OFFLINE_PROVIDER: AiProviderConfig = {
  id: OFFLINE_PROVIDER_ID,
  name: "oxTARA built-in intelligence",
  protocol: "offline",
  baseUrl: "",
  apiKey: "",
  credentialStored: false,
  model: "Automotive threat knowledge base",
  enabled: true,
  priority: 999,
  tags: ["offline", "private", "automotive"],
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
  activeProviderId: OFFLINE_PROVIDER_ID,
  routingMode: "manual",
  providers: [OFFLINE_PROVIDER],
  temperature: 0.4,
  systemPrompt: "",
};

function providerId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createProviderFromPreset(presetId: string): AiProviderConfig {
  const preset = PROVIDER_PRESETS.find((item) => item.id === presetId) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];
  return {
    id: providerId(preset.id),
    name: preset.name,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    apiKey: "",
    credentialStored: false,
    model: preset.model,
    enabled: true,
    priority: 10,
    tags: [...preset.tags],
  };
}

export function activeProvider(settings: AiSettings): AiProviderConfig {
  return settings.providers.find((provider) => provider.id === settings.activeProviderId && provider.enabled)
    ?? settings.providers.find((provider) => provider.enabled)
    ?? OFFLINE_PROVIDER;
}

export function providerCandidates(settings: AiSettings): AiProviderConfig[] {
  const active = activeProvider(settings);
  if (active.protocol === "offline") return [];
  if (settings.routingMode === "manual") return [active];
  const others = settings.providers
    .filter((provider) => provider.enabled && provider.protocol !== "offline" && provider.id !== active.id)
    .sort((a, b) => a.priority - b.priority);
  return [active, ...others];
}

export function providerLabel(protocol: AiProviderProtocol): string {
  const labels: Record<AiProviderProtocol, string> = {
    offline: "Built-in",
    "openai-compatible": "OpenAI-compatible",
    anthropic: "Anthropic Messages",
    gemini: "Gemini",
    ollama: "Ollama",
  };
  return labels[protocol];
}

export function normalizeAiSettings(raw: unknown): AiSettings {
  const value: Record<string, unknown> = isRecord(raw) ? raw : {};
  let providers: AiProviderConfig[] = [];

  if (Array.isArray(value.providers)) {
    providers = value.providers
      .filter((provider: unknown) => strProp(provider, "id") !== undefined)
      .map((provider: unknown, index: number) => {
        const rec: Record<string, unknown> = isRecord(provider) ? provider : {};
        return {
          id: String(rec.id),
          name: String(rec.name || `Provider ${index + 1}`),
          protocol: (typeof rec.protocol === "string" &&
            ["offline", "openai-compatible", "anthropic", "gemini", "ollama"].includes(rec.protocol)
            ? rec.protocol : "openai-compatible") as AiProviderProtocol,
          baseUrl: String(rec.baseUrl ?? ""),
          apiKey: String(rec.apiKey ?? ""),
          credentialStored: rec.credentialStored === true,
          model: String(rec.model ?? ""),
          enabled: rec.enabled !== false,
          priority: typeof rec.priority === "number" && Number.isFinite(rec.priority) ? rec.priority : (index + 1) * 10,
          tags: Array.isArray(rec.tags) ? rec.tags.map(String) : [],
        };
      });
  }

  // Migrate the original single-provider settings shape without losing a saved key.
  if (providers.length === 0 && value.provider && value.provider !== "offline") {
    const protocol: AiProviderProtocol = value.provider === "ollama" ? "ollama" : "openai-compatible";
    providers.push({
      id: `legacy:${String(value.provider)}`,
      name: value.provider === "ollama" ? "Ollama" : value.provider === "openai" ? "OpenAI" : "Custom endpoint",
      protocol,
      baseUrl: String(value.baseUrl ?? ""),
      apiKey: String(value.apiKey ?? ""),
      credentialStored: value.credentialStored === true,
      model: String(value.model ?? ""),
      enabled: true,
      priority: 10,
      tags: protocol === "ollama" ? ["local", "private"] : ["cloud"],
    });
  }

  const withoutOffline = providers.filter((provider) => provider.protocol !== "offline");
  providers = [OFFLINE_PROVIDER, ...withoutOffline];
  const requestedActive = String(value.activeProviderId ?? "");
  const activeProviderId = providers.some((provider) => provider.id === requestedActive)
    ? requestedActive
    : withoutOffline[0]?.id ?? OFFLINE_PROVIDER_ID;

  // Unknown or absent values come back undefined so the ?? DEFAULT_* fallbacks
  // in store.tsx still apply — these are appearance preferences, not required state.
  const theme = value.theme === "dark" || value.theme === "light" || value.theme === "system"
    ? value.theme
    : undefined;
  const density = value.density === "comfortable" || value.density === "compact"
    ? value.density
    : undefined;

  return {
    activeProviderId,
    teamReview: normalizeTeamReviewTrust(value.teamReview),
    routingMode: value.routingMode === "priority" ? "priority" : "manual",
    providers,
    temperature: typeof value.temperature === "number" ? value.temperature : 0.4,
    systemPrompt: String(value.systemPrompt ?? ""),
    theme,
    density,
    // Absent = on (types.ts); only an explicit false must survive the round-trip.
    monitorScheduling: value.monitorScheduling === false ? false : undefined,
  };
}

/** Browser preview has no OS credential boundary. Persist provider metadata but
 * keep any API keys in memory for the current tab only, and scrub legacy keys
 * the next time old localStorage settings are loaded or saved. */
export function settingsWithoutPersistedSecrets(settings: AiSettings): AiSettings {
  return {
    ...settings,
    providers: settings.providers.map((provider) => ({
      ...provider,
      apiKey: "",
      credentialStored: false,
    })),
  };
}
