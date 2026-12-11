// oxTARA — AI client: streaming chat + structured generation with built-in fallback
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  AiEvidenceAssurance, AiEvidenceProviderTrace, AiProviderConfig, AiSettings, ChatMsg,
  GenKind, SecProp, StrideCat,
} from "./types";
import { OFFLINE_PROVIDER, activeProvider, providerCandidates } from "./providers";
import { isRecord } from "./json";
import { draftImpact } from "./engine";
import {
  draftAsset, offlineAnswer, suggestAssetDrafts,
  suggestAttackPaths, suggestDamage, suggestFeasibility, suggestMitigations, suggestThreats,
} from "./catalog";

export interface StreamHandlers {
  onToken?: (delta: string) => void;
  onStatus?: (status: string, message?: string) => void;
  signal?: AbortSignal;
}

export interface StreamResult {
  ok: boolean;
  text: string;
  providerId?: string;
  providerName?: string;
  notConfigured?: boolean;
  cancelled?: boolean;
  error?: string;
  attemptedProviders?: string[];
}

/** Ask the Rust backend to abort an active AI stream by signalId. Safe outside Tauri. */
export async function cancelStream(signalId: string): Promise<boolean> {
  try {
    return await invoke<boolean>("ai_cancel_stream", { signalId });
  } catch {
    return false;
  }
}

const DEFAULT_SYSTEM_PROMPT =
  "You are oxTARA, an expert automotive cybersecurity analyst specialising in ISO/SAE 21434 " +
  "Threat Analysis and Risk Assessment. Answer precisely, using automotive domain terminology " +
  "(ECU, CAN, Ethernet, OTA, HSM, secure boot, etc.). When asked for structured data, reply with valid JSON only.";

const STREAM_TIMEOUT_MS = 600_000;

/**
 * Stream a chat completion from the configured provider.
 * All signalling happens through Tauri events keyed by signalId.
 */
async function streamProvider(
  provider: AiProviderConfig,
  settings: AiSettings,
  messages: ChatMsg[],
  signalId: string,
  handlers: StreamHandlers = {},
): Promise<StreamResult> {
  if (handlers.signal?.aborted) {
    return { ok: false, text: "", cancelled: true, error: "Generation cancelled." };
  }

  let text = "";
  let settled = false;
  let unToken: (() => void) | undefined;
  let unStatus: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    return await new Promise<StreamResult>((resolve, reject) => {
      const finish = (result: StreamResult) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        if (onAbort && handlers.signal) handlers.signal.removeEventListener("abort", onAbort);
        resolve(result);
      };

      onAbort = () => {
        void cancelStream(signalId);
        handlers.onStatus?.("cancelled", "Generation cancelled.");
        finish({ ok: false, text, cancelled: true, error: "Generation cancelled." });
      };
      handlers.signal?.addEventListener("abort", onAbort, { once: true });

      timer = setTimeout(() => {
        void cancelStream(signalId);
        finish({ ok: false, text, error: "Timed out waiting for the model." });
      }, STREAM_TIMEOUT_MS);

      (async () => {
        try {
          unToken = await listen<{ signalId: string; delta: string }>("ai:token", (e) => {
            if (e.payload.signalId !== signalId || settled) return;
            text += e.payload.delta;
            handlers.onToken?.(e.payload.delta);
          });
          unStatus = await listen<{ signalId: string; status: string; message?: string }>("ai:status", (e) => {
            if (e.payload.signalId !== signalId || settled) return;
            handlers.onStatus?.(e.payload.status, e.payload.message);
            if (e.payload.status === "done") {
              finish({ ok: true, text, providerId: provider.id, providerName: provider.name });
            } else if (e.payload.status === "cancelled") {
              finish({ ok: false, text, cancelled: true, error: e.payload.message ?? "Generation cancelled." });
            } else if (e.payload.status === "error") {
              const message = e.payload.message ?? "unknown error";
              finish({
                ok: false,
                text,
                error: message,
                notConfigured: message.includes("AI_NOT_CONFIGURED"),
              });
            }
          });

          if (handlers.signal?.aborted) {
            onAbort?.();
            return;
          }

          await invoke("ai_stream_chat", {
            req: {
              signalId,
              provider,
              temperature: settings.temperature,
              systemPrompt: settings.systemPrompt,
              messages,
              maxTokens: 4096,
            },
          });
        } catch (err) {
          if (!settled) {
            settled = true;
            if (timer !== undefined) clearTimeout(timer);
            if (onAbort && handlers.signal) handlers.signal.removeEventListener("abort", onAbort);
            reject(err);
          }
        }
      })();
    });
  } catch (e) {
    return { ok: false, text, error: String(e), notConfigured: String(e).includes("AI_NOT_CONFIGURED") };
  } finally {
    unToken?.();
    unStatus?.();
  }
}

/**
 * Stream using the active provider. In priority mode, oxTARA tries the remaining
 * enabled providers when a connection fails before any content is emitted.
 */
export async function streamChat(
  settings: AiSettings,
  messages: ChatMsg[],
  signalId: string,
  handlers: StreamHandlers = {},
): Promise<StreamResult> {
  if (handlers.signal?.aborted) {
    return { ok: false, text: "", cancelled: true, error: "Generation cancelled." };
  }
  const candidates = providerCandidates(settings);
  if (candidates.length === 0) {
    return { ok: false, text: "", error: "AI_NOT_CONFIGURED", notConfigured: true };
  }

  const failures: string[] = [];
  const attemptedProviders: string[] = [];
  for (let index = 0; index < candidates.length; index++) {
    if (handlers.signal?.aborted) {
      return { ok: false, text: "", cancelled: true, error: "Generation cancelled.", attemptedProviders };
    }
    const provider = candidates[index];
    attemptedProviders.push(provider.name);
    if (!provider.baseUrl.trim() || !provider.model.trim()) {
      failures.push(`${provider.name}: endpoint or model is missing`);
      continue;
    }
    if (index > 0) handlers.onStatus?.("connecting", `Trying fallback provider ${provider.name}`);
    const result = await streamProvider(provider, settings, messages, `${signalId}:${provider.id}`, handlers);
    if (result.ok || result.cancelled || result.text) return { ...result, attemptedProviders };
    failures.push(`${provider.name}: ${result.error ?? "connection failed"}`);
    if (settings.routingMode === "manual") break;
  }

  return {
    ok: false,
    text: "",
    error: failures.join(" · ") || "No enabled provider is ready.",
    notConfigured: false,
    attemptedProviders,
  };
}

// ------------------------------------------------------------------ structured generation

export interface GenContext {
  kind: GenKind;
  itemId?: string;
  assetName: string;
  assetDescription: string;
  assetId?: string;
  threatId?: string;
  threatTitle?: string;
  itemName?: string;
  itemDescription?: string;
  stride?: StrideCat;
}

export interface GenResult {
  ok: boolean;
  cancelled?: boolean;
  source: "llm" | "built-in";
  note?: string;
  items: unknown[];
  rawText?: string;
  assurance: AiEvidenceAssurance;
  trace: AiEvidenceProviderTrace;
}

// Suggested feasibility uses the rounded midpoint when the provider omits a factor.
export function clampNum(v: unknown, lo: number, hi: number): number {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  if (Number.isNaN(n)) return Math.round((lo + hi) / 2);
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function sanitize<T>(items: unknown[], valid: (x: unknown) => boolean): T[] {
  const out: T[] = [];
  for (const it of items ?? []) {
    if (it && typeof it === "object" && valid(it)) out.push(it as T);
  }
  return out;
}

const isSecProp = (x: unknown): x is SecProp =>
  typeof x === "string" &&
  ["confidentiality", "integrity", "availability", "authenticity", "authorization", "nonRepudiation"].includes(x);

const isStride = (x: unknown): x is StrideCat =>
  typeof x === "string" &&
  ["spoofing", "tampering", "repudiation", "informationDisclosure", "denialOfService", "elevationOfPrivilege"].includes(x);

const isFeas = (x: unknown): x is { elapsedTime: number; specialistExpertise: number; knowledge: number; windowOfOpportunity: number; equipment: number } =>
  isRecord(x) &&
  ["elapsedTime", "specialistExpertise", "knowledge", "windowOfOpportunity", "equipment"].every((k) => typeof x[k] === "number");

// These three normalizers intentionally do NOT fall back to `{}` for a
// null/undefined *item itself* — `d as Record<string, unknown>` has zero runtime
// effect, so `rec.title` on a null/undefined item throws the same TypeError the
// original `any`-typed `d.title` did. Only fields *within* an already-real object
// (e.g. `impact`, `feasibility`) get the graceful isRecord-narrowed default, which
// mirrors the original code's own use of `?.` at that level.
function normDamage(d: unknown) {
  const rec = d as Record<string, unknown>;
  return {
    title: String(rec.title ?? "Damage scenario"),
    description: String(rec.description ?? ""),
    impact: draftImpact(rec.impact),
  };
}

function normPath(ap: unknown) {
  const rec = ap as Record<string, unknown>;
  const feasibility: Record<string, unknown> = isRecord(rec.feasibility) ? rec.feasibility : {};
  return {
    title: String(rec.title ?? "Attack path"),
    description: String(rec.description ?? ""),
    vector: String(rec.vector ?? "remote"),
    feasibility: {
      elapsedTime: clampNum(feasibility.elapsedTime, 1, 5),
      specialistExpertise: clampNum(feasibility.specialistExpertise, 1, 5),
      knowledge: clampNum(feasibility.knowledge, 1, 5),
      windowOfOpportunity: clampNum(feasibility.windowOfOpportunity, 1, 5),
      equipment: clampNum(feasibility.equipment, 1, 5),
    },
  };
}

function normThreat(t: unknown) {
  const rec = t as Record<string, unknown>;
  return {
    title: String(rec.title ?? "Threat scenario"),
    description: String(rec.description ?? ""),
    stride: isStride(rec.stride) ? rec.stride : "tampering",
    attackPaths: Array.isArray(rec.attackPaths) ? rec.attackPaths.map(normPath) : [],
    mitigations: Array.isArray(rec.mitigations) ? rec.mitigations.map(String) : [],
  };
}

/**
 * The feasibility-direction paragraph, exported so ai.test.ts can pin it whole.
 *
 * It is load-bearing. The five metric names all read as attacker effort, so a model given a bare
 * "1-5" range will happily apply the Common Criteria attack-potential convention and return
 * inverted ratings, which land in the project via `parseGenerated` and flow straight into
 * `attackPathRisk`, the treatment gates and the report.
 *
 * Every sentence here carries direction, and none of it is decoration:
 *   - the two parenthesised halves say which end is hard and which is easy;
 *   - "how much it HELPS an attacker, not by how much work it represents" names the trap;
 *   - the list of hard cases says which way THEY score, because that is where a model slips;
 *   - "the opposite of an attack-potential scale" names the convention being rejected;
 *   - "Higher feasibility means higher risk" states the consequence, which is the one claim the
 *     engine actually implements (RISK_MATRIX's rows ascend in feasibility).
 *
 * Pin these clauses whole in the test, never as isolated fragments. Fragments like
 * "1 = very low feasibility" or "easy to mount" survive a complete semantic inversion of this
 * paragraph, so a test built from them proves nothing about direction.
 */
export const FEASIBILITY_SCALE_PROMPT =
  "Feasibility scale — read this before rating anything. Each of the five feasibility metrics runs 1 = very low feasibility (the attack is hard to mount) to 5 = very high feasibility (the attack is easy to mount). Rate each metric by how much it HELPS an attacker, not by how much work it represents: a long elapsed time, rare specialist expertise, deep insider knowledge, a narrow window or specialised equipment all make an attack harder, so they score LOW. This is the opposite of an attack-potential scale — do not invert it. Higher feasibility means higher risk.";

/** Build the JSON-only prompt for a structured generation request. */
export function buildStructuredPrompt(kind: GenKind, ctx: GenContext): string {
  const asset = ctx.assetName ? `Asset: ${ctx.assetName} — ${ctx.assetDescription}` : "";
  const item = ctx.itemName ? `Item: ${ctx.itemName} — ${ctx.itemDescription}` : "";
  const threat = ctx.threatTitle ? `Threat scenario: ${ctx.threatTitle}` : "";
  const stride = ctx.stride ? `STRIDE category: ${ctx.stride}` : "";
  const base = [item, asset, threat, stride].filter(Boolean).join("\n");

  const schemas: Record<GenKind, string> = {
    assets: `JSON array of up to 6 assets, each: {"name": string, "description": string, "securityProperties": ["confidentiality"|"integrity"|"availability"|"authenticity"|"authorization"|"nonRepudiation"]}`,
    damage: `JSON array of up to 5 damage scenarios, each: {"title": string, "description": string, "impact": {"safety": 0-4, "financial": 0-4, "operational": 0-4, "privacy": 0-4}}`,
    threats: `JSON array of up to 5 threat scenarios, each: {"title": string, "description": string, "stride": "spoofing"|"tampering"|"repudiation"|"informationDisclosure"|"denialOfService"|"elevationOfPrivilege", "attackPaths": [{"title": string, "description": string, "vector": string, "feasibility": {"elapsedTime": 1-5, "specialistExpertise": 1-5, "knowledge": 1-5, "windowOfOpportunity": 1-5, "equipment": 1-5}}], "mitigations": [string]}`,
    attackPaths: `JSON array of up to 4 attack paths, each: {"title": string, "description": string, "vector": string, "feasibility": {"elapsedTime": 1-5, "specialistExpertise": 1-5, "knowledge": 1-5, "windowOfOpportunity": 1-5, "equipment": 1-5}}`,
    mitigations: `JSON array of up to 6 mitigation strings`,
    feasibility: `JSON object: {"elapsedTime": 1-5, "specialistExpertise": 1-5, "knowledge": 1-5, "windowOfOpportunity": 1-5, "equipment": 1-5}`,
    draft: `JSON object: {"assets": [{"name": string, "description": string, "securityProperties": [string], "damageScenarios": [{"title": string, "description": string, "impact": {"safety": 0-4, "financial": 0-4, "operational": 0-4, "privacy": 0-4}}], "threatScenarios": [{"title": string, "description": string, "stride": string, "attackPaths": [{"title": string, "description": string, "vector": string, "feasibility": {"elapsedTime": 1-5, "specialistExpertise": 1-5, "knowledge": 1-5, "windowOfOpportunity": 1-5, "equipment": 1-5}}], "mitigations": [string]}]}]}`,
  };

  return `You are an ISO/SAE 21434 automotive TARA analyst. Produce structured data only.
Context:
${base}

Task: generate ${kind === "draft" ? "a full asset draft" : kind === "assets" ? "assets for this item" : kind === "damage" ? "damage scenarios for this asset" : kind === "threats" ? "threat scenarios with attack paths for this asset" : kind === "attackPaths" ? "attack paths for this threat scenario" : kind === "mitigations" ? "mitigations for this threat scenario" : "attack feasibility metrics for this asset"}.

Reply with one JSON object using this envelope:
{
  "items": <${schemas[kind]}>,
  "assurance": {
    "confidence": "low" | "medium" | "high",
    "assumptions": [string],
    "notChecked": [string],
    "evidence": [string]
  }
}
${FEASIBILITY_SCALE_PROMPT}
Evidence may reference only the supplied context or general automotive engineering knowledge. Do not invent document names, standards clauses, test results, or implementation facts. Always name at least one item in notChecked.
Reply with ONLY that JSON. No markdown, no commentary.`;
}

function parseJsonStrict(text: string): unknown {
  const t = text.trim();
  try {
    return JSON.parse(t);
  } catch {
    const fenced = t.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (fenced) {
      try { return JSON.parse(fenced[1]); } catch { /* fallthrough */ }
    }
    const start = t.search(/[[{]/);
    if (start >= 0) {
      try { return JSON.parse(t.slice(start)); } catch { /* fallthrough */ }
    }
    return null;
  }
}

function normalizeResult(kind: GenKind, raw: unknown): unknown[] {
  if (kind === "feasibility") {
    if (raw && typeof raw === "object" && isFeas(raw)) {
      return [{
        elapsedTime: clampNum(raw.elapsedTime, 1, 5),
        specialistExpertise: clampNum(raw.specialistExpertise, 1, 5),
        knowledge: clampNum(raw.knowledge, 1, 5),
        windowOfOpportunity: clampNum(raw.windowOfOpportunity, 1, 5),
        equipment: clampNum(raw.equipment, 1, 5),
      }];
    }
    return [];
  }
  let arr: unknown[] = Array.isArray(raw) ? raw : [];
  if (kind === "draft" && raw && typeof raw === "object") {
    arr = [raw];
  }
  switch (kind) {
    case "assets":
      return sanitize<unknown>(arr, (x) => isRecord(x) && typeof x.name === "string" && Array.isArray(x.securityProperties))
        .map((x) => {
          const rec: Record<string, unknown> = isRecord(x) ? x : {};
          return {
            name: String(rec.name),
            description: String(rec.description ?? ""),
            securityProperties: (rec.securityProperties as unknown[]).filter(isSecProp),
          };
        });
    case "damage":
      return sanitize<unknown>(arr, (x) => isRecord(x) && typeof x.title === "string").map(normDamage);
    case "threats":
      return sanitize<unknown>(arr, (x) => isRecord(x) && typeof x.title === "string").map(normThreat);
    case "attackPaths":
      return sanitize<unknown>(arr, (x) => isRecord(x) && typeof x.title === "string").map(normPath);
    case "mitigations":
      return sanitize(arr, (x) => typeof x === "string" && x.length > 0).map(String);
    case "draft": {
      const assets = sanitize<unknown>(arr, (x) => isRecord(x) && Array.isArray(x.assets))
        .flatMap((x) => (isRecord(x) && Array.isArray(x.assets) ? x.assets : []));
      return sanitize<unknown>(assets, (x) => isRecord(x) && typeof x.name === "string").map((x) => {
        const rec: Record<string, unknown> = isRecord(x) ? x : {};
        return {
          name: String(rec.name),
          description: String(rec.description ?? ""),
          securityProperties: Array.isArray(rec.securityProperties) ? (rec.securityProperties as unknown[]).filter(isSecProp) : [],
          damageScenarios: Array.isArray(rec.damageScenarios) ? rec.damageScenarios.map(normDamage) : [],
          threatScenarios: Array.isArray(rec.threatScenarios) ? rec.threatScenarios.map(normThreat) : [],
        };
      });
    }
    default:
      return [];
  }
}

function builtInAssurance(ctx: GenContext): AiEvidenceAssurance {
  const supplied = [ctx.itemName, ctx.assetName, ctx.threatTitle].filter(Boolean).join(" / ");
  return {
    confidence: "medium",
    assumptions: ["The supplied item and asset descriptions accurately represent the intended analysis scope."],
    notChecked: [
      "Vehicle-specific implementation and interface evidence",
      "Current vulnerability and exploit intelligence",
      "Independent cybersecurity engineer validation",
    ],
    evidence: ["oxTARA curated automotive threat catalogue", supplied ? `User-supplied analysis context: ${supplied}` : "User-supplied project context"],
  };
}

function builtInTrace(settings: AiSettings, attemptedProviders: string[] = [], fallbackUsed = false): AiEvidenceProviderTrace {
  return {
    providerId: OFFLINE_PROVIDER.id,
    providerName: OFFLINE_PROVIDER.name,
    model: OFFLINE_PROVIDER.model,
    protocol: OFFLINE_PROVIDER.protocol,
    routingMode: settings.routingMode,
    attemptedProviders: attemptedProviders.length ? attemptedProviders : [OFFLINE_PROVIDER.name],
    fallbackUsed,
  };
}

function modelTrace(settings: AiSettings, result: StreamResult): AiEvidenceProviderTrace {
  const provider = settings.providers.find((item) => item.id === result.providerId) ?? activeProvider(settings);
  const attemptedProviders = result.attemptedProviders ?? [provider.name];
  return {
    providerId: provider.id,
    providerName: provider.name,
    model: provider.model,
    protocol: provider.protocol,
    routingMode: settings.routingMode,
    attemptedProviders,
    fallbackUsed: attemptedProviders.length > 1 || provider.id !== settings.activeProviderId,
  };
}

function normalizeAssurance(raw: unknown): AiEvidenceAssurance {
  const envelope: Record<string, unknown> = isRecord(raw) ? raw : {};
  const value: Record<string, unknown> = isRecord(envelope.assurance) ? envelope.assurance : {};
  const list = (item: unknown) => Array.isArray(item) ? item.filter((entry) => typeof entry === "string" && entry.trim()).map(String).slice(0, 8) : [];
  const notChecked = list(value.notChecked);
  return {
    confidence: typeof value.confidence === "string" && ["low", "medium", "high"].includes(value.confidence)
      ? (value.confidence as "low" | "medium" | "high")
      : "low",
    assumptions: list(value.assumptions),
    notChecked: notChecked.length ? notChecked : ["Independent verification of the generated analysis"],
    evidence: list(value.evidence),
  };
}

function builtInFallback(kind: GenKind, ctx: GenContext, trace: AiEvidenceProviderTrace): GenResult {
  const note = "Generated from the built-in automotive knowledge base (offline mode).";
  const meta = { assurance: builtInAssurance(ctx), trace };
  switch (kind) {
    case "assets":
      return { ok: true, source: "built-in", note, items: suggestAssetDrafts(ctx.itemName ?? "", ctx.itemDescription ?? ""), ...meta };
    case "damage":
      return { ok: true, source: "built-in", note, items: suggestDamage(ctx.assetName), ...meta };
    case "threats":
      return { ok: true, source: "built-in", note, items: suggestThreats(ctx.assetName, ctx.assetDescription), ...meta };
    case "attackPaths":
      return { ok: true, source: "built-in", note, items: suggestAttackPaths(ctx.assetName, ctx.threatTitle ?? ""), ...meta };
    case "mitigations":
      return { ok: true, source: "built-in", note, items: suggestMitigations(ctx.stride ?? "tampering"), ...meta };
    case "feasibility":
      return { ok: true, source: "built-in", note, items: [suggestFeasibility(ctx.assetName)], ...meta };
    case "draft": {
      // "Draft item" runs with only an item selected, so ctx.assetName is "" and the offline
      // template used to produce an asset with an empty name. Name it after the item instead.
      const draftName = ctx.assetName.trim() || (ctx.itemName?.trim() ? `${ctx.itemName.trim()} asset` : "New asset");
      const a = draftAsset(draftName, ctx.assetDescription.trim() || ctx.itemDescription || "");
      return {
        ok: true,
        source: "built-in",
        note,
        items: [{
          name: a.name,
          description: a.description,
          securityProperties: a.securityProperties,
          damageScenarios: a.damageScenarios.map((d) => ({ title: d.title, description: d.description, impact: d.impact })),
          threatScenarios: a.threatScenarios.map((t) => ({
            title: t.title, description: t.description, stride: t.stride,
            // Titles, not records: this payload lands in `GenResult.items` (`unknown[]`) and
            // is re-normalised by generation.ts's `toThreat`, which builds fresh records.
            attackPaths: t.attackPaths, mitigations: t.pendingControlTitles ?? [],
          })),
        }],
        ...meta,
      };
    }
  }
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Generate structured suggestions; falls back to the built-in knowledge base. */
export async function generateStructured(
  settings: AiSettings,
  ctx: GenContext,
  signalId: string,
  handlers: StreamHandlers = {},
): Promise<GenResult> {
  const offline = providerCandidates(settings).length === 0;
  if (offline) {
    const completed = await sleepAbortable(400, handlers.signal);
    if (!completed) {
      return {
        ok: false,
        cancelled: true,
        source: "built-in",
        note: "Generation cancelled.",
        items: [],
        assurance: normalizeAssurance(null),
        trace: builtInTrace(settings),
      };
    }
    return builtInFallback(ctx.kind, ctx, builtInTrace(settings));
  }

  const prompt = buildStructuredPrompt(ctx.kind, ctx);
  const sys = settings.systemPrompt.trim() ? settings.systemPrompt : DEFAULT_SYSTEM_PROMPT;
  const res = await streamChat(
    settings,
    [
      { role: "system", content: sys + "\n\nWhen asked for structured data you ALWAYS reply with ONLY the JSON, no prose." },
      { role: "user", content: prompt },
    ],
    signalId,
    handlers,
  );

  if (!res.ok) {
    if (res.cancelled) {
      return {
        ok: false,
        cancelled: true,
        source: "llm",
        note: "Generation cancelled.",
        items: [],
        assurance: normalizeAssurance(null),
        trace: modelTrace(settings, res),
      };
    }
    if (res.notConfigured) return builtInFallback(ctx.kind, ctx, builtInTrace(settings, res.attemptedProviders, true));
    // LLM error → heuristic fallback with note
    return { ...builtInFallback(ctx.kind, ctx, builtInTrace(settings, res.attemptedProviders, true)), note: `Built-in knowledge base used (LLM error: ${res.error})` };
  }

  const parsed = parseJsonStrict(res.text);
  const envelope = parsed && typeof parsed === "object" && !Array.isArray(parsed) && "items" in parsed
    ? parsed as { items: unknown }
    : null;
  const items = normalizeResult(ctx.kind, envelope ? envelope.items : parsed);
  if (items.length === 0) {
    return { ...builtInFallback(ctx.kind, ctx, builtInTrace(settings, res.attemptedProviders, true)), note: "Built-in knowledge base used (LLM output was not parseable).", rawText: res.text };
  }
  return { ok: true, source: "llm", items, rawText: res.text, assurance: normalizeAssurance(parsed), trace: modelTrace(settings, res) };
}

/** Free-form chat; falls back to offline Q&A knowledge base. */
export async function askAssistant(
  settings: AiSettings,
  messages: ChatMsg[],
  signalId: string,
  handlers: StreamHandlers = {},
): Promise<StreamResult> {
  const offline = providerCandidates(settings).length === 0;
  if (offline) {
    const completed = await sleepAbortable(250, handlers.signal);
    if (!completed) {
      handlers.onStatus?.("cancelled", "Generation cancelled.");
      return { ok: false, text: "", cancelled: true, notConfigured: true, error: "Generation cancelled." };
    }
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const answer = offlineAnswer(lastUser?.content ?? "");
    handlers.onStatus?.("streaming");
    // simulate token streaming for a natural feel
    const full = answer ?? "I'm running on the built-in knowledge base right now. Ask me about attack feasibility, risk values, damage scenarios, STRIDE, mitigations, or ISO/SAE 21434 methodology — or configure an LLM provider in Settings for free-form answers.";
    let emitted = "";
    for (let i = 0; i < full.length; i += 24) {
      if (handlers.signal?.aborted) {
        handlers.onStatus?.("cancelled", "Generation cancelled.");
        return { ok: false, text: emitted, cancelled: true, notConfigured: true, error: "Generation cancelled." };
      }
      const chunk = full.slice(i, i + 24);
      emitted += chunk;
      handlers.onToken?.(chunk);
      const ok = await sleepAbortable(4, handlers.signal);
      if (!ok) {
        handlers.onStatus?.("cancelled", "Generation cancelled.");
        return { ok: false, text: emitted, cancelled: true, notConfigured: true, error: "Generation cancelled." };
      }
    }
    handlers.onStatus?.("done");
    // `notConfigured` is what Assistant.tsx keys the "built-in" source label on — without
    // it this offline answer is attributed to an LLM that never ran.
    return { ok: true, text: full, notConfigured: true };
  }

  const sys = settings.systemPrompt.trim() ? settings.systemPrompt : DEFAULT_SYSTEM_PROMPT;
  const msgs = messages[0]?.role === "system" ? messages : [{ role: "system", content: sys } as ChatMsg, ...messages];
  return streamChat(settings, msgs, signalId, handlers);
}

/** Test provider connectivity from Settings. */
export async function testProvider(provider: AiProviderConfig): Promise<{ ok: boolean; detail: string; models?: string[]; latencyMs?: number }> {
  if (provider.protocol === "offline") {
    return { ok: true, detail: "Built-in intelligence is ready — no network or key required.", models: [provider.model], latencyMs: 0 };
  }
  try {
    const r = await invoke<{ ok: boolean; detail: string; models?: string[]; latencyMs?: number }>("test_provider", { provider });
    return r;
  } catch (e) {
    const msg = String(e);
    return { ok: false, detail: msg.includes("AI_NOT_CONFIGURED") ? "Configure a provider first." : msg };
  }
}
