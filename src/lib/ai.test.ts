import { beforeEach, describe, expect, it, vi } from "vitest";
import { askAssistant, buildStructuredPrompt, clampNum, FEASIBILITY_SCALE_PROMPT, generateStructured } from "./ai";
import type { GenContext } from "./ai";
import { DEFAULT_AI_SETTINGS, OFFLINE_PROVIDER } from "./providers";
import type { AiSettings, GenKind } from "./types";

// ai.ts's Tauri seam. The tests below run in node, where the real `@tauri-apps/api`
// `listen` rejects ("window is not defined") — the simulateLlmReply helper replaces both
// halves with a scripted provider reply instead.
const tauri = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: tauri.listen }));

function context(kind: GenKind): GenContext {
  return {
    kind,
    assetName: "Central gateway",
    assetDescription: "Routes CAN and Ethernet traffic between vehicle domains.",
    itemName: "Zonal E/E platform",
    itemDescription: "Zonal architecture with a central gateway.",
  };
}

/**
 * Every kind whose schema asks the model for feasibility metrics. If a new one is added, it
 * belongs here too -- a schema that requests a 1-5 feasibility rating without telling the model
 * which end is which is how inverted ratings get into a signed report.
 */
const KINDS_RATING_FEASIBILITY: GenKind[] = ["threats", "attackPaths", "feasibility", "draft"];

/**
 * The engine treats a higher metric as HIGHER feasibility: RISK_MATRIX's rows ascend in
 * feasibility and FEAS_LEVEL_LABELS[5] is "very high". The five metric names ("elapsed time",
 * "specialist expertise", "equipment") all read as attacker effort, which is the opposite
 * convention, so the prompt has to say which way round it is. Without that, a model applying the
 * Common Criteria attack-potential convention returns inverted ratings that flow straight into
 * attackPathRisk, the treatment gates and the report.
 *
 * These tests used to pin isolated fragments -- "1 = very low feasibility", "easy to mount",
 * "score LOW", "do not invert it". Every one of those survives rewriting the paragraph to say the
 * exact opposite ("1 = very low feasibility (the attack is EASY to mount) ... rate by how much
 * WORK it represents ... higher feasibility means LOWER risk"), so all 10 tests passed against a
 * completely inverted prompt. Pin the direction-bearing clauses WHOLE instead: the claim and the
 * direction have to travel together, or the assertion is about vocabulary rather than meaning.
 */
describe("FEASIBILITY_SCALE_PROMPT", () => {
  // Each of these fails the moment the clause is negated, reversed or split.
  const DIRECTION_BEARING_CLAUSES = [
    "1 = very low feasibility (the attack is hard to mount)",
    "5 = very high feasibility (the attack is easy to mount)",
    "Rate each metric by how much it HELPS an attacker, not by how much work it represents",
    "a long elapsed time, rare specialist expertise, deep insider knowledge, a narrow window or specialised equipment all make an attack harder, so they score LOW",
    "This is the opposite of an attack-potential scale — do not invert it.",
    "Higher feasibility means higher risk.",
  ];

  it.each(DIRECTION_BEARING_CLAUSES)("states, whole: %s", (clause) => {
    expect(FEASIBILITY_SCALE_PROMPT).toContain(clause);
  });

  // The inverted paragraph the reviewer wrote reuses every one of the old fragments while saying
  // the opposite. Reject its distinguishing phrases outright, so a rewrite in that direction
  // cannot land even if it happens to keep one of the clauses above intact.
  const INVERTED_PHRASINGS = [
    "the attack is easy to mount) to",
    "how much WORK it represents",
    "This is an attack-potential scale",
    "lower risk",
    "so they score HIGH",
  ];

  it.each(INVERTED_PHRASINGS)("does not say, on the effort convention: %s", (phrase) => {
    expect(FEASIBILITY_SCALE_PROMPT).not.toContain(phrase);
  });
});

describe("buildStructuredPrompt", () => {
  // The integration half: the paragraph above is only worth pinning if it reaches the model.
  it.each(KINDS_RATING_FEASIBILITY)("carries the whole feasibility scale paragraph into the prompt, for %s", (kind) => {
    expect(buildStructuredPrompt(kind, context(kind))).toContain(FEASIBILITY_SCALE_PROMPT);
  });

  it("still asks for the five feasibility metrics it is describing", () => {
    const prompt = buildStructuredPrompt("feasibility", context("feasibility"));
    for (const metric of ["elapsedTime", "specialistExpertise", "knowledge", "windowOfOpportunity", "equipment"]) {
      expect(prompt).toContain(metric);
    }
  });

  it("carries the supplied context into the prompt", () => {
    const prompt = buildStructuredPrompt("threats", context("threats"));
    expect(prompt).toContain("Central gateway");
    expect(prompt).toContain("Zonal E/E platform");
  });
});

describe("clampNum", () => {
  // The invariant: a rating the model never gave must surface as reviewable
  // middle-of-scale (2 on 0-4, 3 on 1-5), never silently as the safest value.
  // generation.ts's toPath defaults missing feasibility metrics to 3; clampNum has to
  // agree, or the same half-specified LLM output is neutral in one layer and minimal
  // risk in the other.
  it("normalizes missing or non-numeric ratings to the rounded range midpoint", () => {
    expect(clampNum(undefined, 0, 4)).toBe(2);
    expect(clampNum(null, 0, 4)).toBe(2);
    expect(clampNum(undefined, 1, 5)).toBe(3);
    expect(clampNum("not-a-number", 1, 5)).toBe(3);
    expect(clampNum(NaN, 0, 4)).toBe(2);
  });

  it("rounds fractional ratings before clamping them into range", () => {
    expect(clampNum(3.5, 0, 4)).toBe(4);
    expect(clampNum(1.4, 1, 5)).toBe(1);
    expect(clampNum(4.6, 0, 4)).toBe(4); // rounds to 5, clamps to 4
    expect(clampNum(0.4, 1, 5)).toBe(1); // rounds to 0, clamps to 1
  });

  it("keeps explicit scale extremes exactly as rated", () => {
    expect(clampNum(0, 0, 4)).toBe(0);
    expect(clampNum(1, 1, 5)).toBe(1);
    expect(clampNum(4, 0, 4)).toBe(4);
    expect(clampNum(5, 1, 5)).toBe(5);
  });
});

function llmSettings(): AiSettings {
  return {
    ...DEFAULT_AI_SETTINGS,
    activeProviderId: "llm-1",
    routingMode: "manual",
    providers: [{ ...OFFLINE_PROVIDER, id: "llm-1", name: "Test LLM", protocol: "openai-compatible", baseUrl: "http://localhost:9/v1", model: "test-model", enabled: true, priority: 1 }],
  };
}

/** Wires the mocked Tauri seam so `streamChat` sees one provider reply of `payload` as JSON. */
function simulateLlmReply(payload: unknown) {
  const listeners: Record<string, (event: { payload: Record<string, unknown> }) => void> = {};
  tauri.listen.mockImplementation(async (event: string, handler: (event: { payload: Record<string, unknown> }) => void) => {
    listeners[event] = handler;
    return () => {};
  });
  tauri.invoke.mockImplementation(async (_command: string, args: { req: { signalId: string } }) => {
    const { signalId } = args.req;
    listeners["ai:token"]?.({ payload: { signalId, delta: JSON.stringify(payload) } });
    listeners["ai:status"]?.({ payload: { signalId, status: "done" } });
  });
}

beforeEach(() => {
  tauri.invoke.mockReset();
  tauri.listen.mockReset();
});

describe("askAssistant", () => {
  it("flags the offline built-in answer as notConfigured, so the UI labels it built-in rather than LLM", async () => {
    // DEFAULT_AI_SETTINGS has only the offline provider, so this exercises the real
    // offline short-circuit — the answer no LLM ever produced must not be attributed to one.
    const res = await askAssistant(DEFAULT_AI_SETTINGS, [{ role: "user", content: "What is STRIDE?" }], "sig-offline");
    expect(res.ok).toBe(true);
    expect(res.notConfigured).toBe(true);
  }, 15000);

  it("turns a listener-registration failure into a StreamResult error instead of a rejection", async () => {
    // Before the listen calls moved inside streamProvider's try, this rejected out of
    // askAssistant entirely and left the caller's UI permanently busy.
    tauri.listen.mockRejectedValue(new Error("event bridge unavailable"));
    const res = await askAssistant(llmSettings(), [{ role: "user", content: "hello" }], "sig-listen-fail");
    expect(res.ok).toBe(false);
    expect(res.error).toContain("event bridge unavailable");
  });

  it("cancels an in-flight LLM stream via AbortSignal, invokes ai_cancel_stream, and skips fallback providers", async () => {
    const controller = new AbortController();
    const listeners: Record<string, (event: { payload: Record<string, unknown> }) => void> = {};
    tauri.listen.mockImplementation(async (event: string, handler: (event: { payload: Record<string, unknown> }) => void) => {
      listeners[event] = handler;
      return () => {};
    });
    const commands: string[] = [];
    tauri.invoke.mockImplementation(async (command: string, args: { req?: { signalId: string }; signalId?: string }) => {
      commands.push(command);
      if (command === "ai_stream_chat" && args.req) {
        listeners["ai:token"]?.({ payload: { signalId: args.req.signalId, delta: "partial " } });
        controller.abort();
      }
      return true;
    });
    const prioritySettings: AiSettings = {
      ...llmSettings(),
      routingMode: "priority",
      providers: [
        ...llmSettings().providers,
        { ...OFFLINE_PROVIDER, id: "llm-2", name: "Fallback LLM", protocol: "openai-compatible", baseUrl: "http://localhost:10/v1", model: "fallback", enabled: true, priority: 2 },
      ],
    };
    const res = await askAssistant(prioritySettings, [{ role: "user", content: "hello" }], "sig-abort", { signal: controller.signal });
    expect(res.ok).toBe(false);
    expect(res.cancelled).toBe(true);
    expect(res.text).toBe("partial ");
    expect(commands).toContain("ai_cancel_stream");
    expect(res.attemptedProviders).toEqual(["Test LLM"]);
  });

  it("cancels generateStructured without falling back to built-in suggestions", async () => {
    const controller = new AbortController();
    controller.abort();
    const res = await generateStructured(llmSettings(), context("damage"), "sig-pre-abort", { signal: controller.signal });
    expect(res.ok).toBe(false);
    expect(res.cancelled).toBe(true);
    expect(res.items).toEqual([]);
  });
});

describe("generateStructured normalization", () => {
  it("keeps missing categories unrated in a proposed damage scenario", async () => {
    simulateLlmReply({ items: [{ title: "Display unavailable", impact: { operational: 2, safety: 0 } }] });
    const result = await generateStructured(llmSettings(), context("damage"), "partial-impact");
    expect(result.source).toBe("llm");
    expect(result.items).toMatchObject([{ title: "Display unavailable", impact: { safety: 0, financial: null, operational: 2, privacy: null } }]);
  });

  it("rounds fractional LLM impact ratings and keeps explicit 0/1, through normDamage", async () => {
    simulateLlmReply({
      items: [{ title: "Brake control lost", description: "", impact: { safety: 3.5, financial: 0, operational: 4, privacy: 1 } }],
    });
    const res = await generateStructured(llmSettings(), context("damage"), "sig-damage");
    expect(res.ok).toBe(true);
    expect(res.source).toBe("llm");
    expect(res.items).toEqual([{
      title: "Brake control lost",
      description: "",
      impact: { safety: 4, financial: 0, operational: 4, privacy: 1 },
    }]);
  });

  it("normalizes missing LLM feasibility metrics to the midpoint of 1-5, through normPath", async () => {
    simulateLlmReply({
      items: [{ title: "Replayed key fob", feasibility: { elapsedTime: 1.6, equipment: 1 } }],
    });
    const res = await generateStructured(llmSettings(), context("attackPaths"), "sig-paths");
    expect(res.ok).toBe(true);
    expect(res.items).toEqual([{
      title: "Replayed key fob",
      description: "",
      vector: "remote",
      feasibility: {
        elapsedTime: 2, // 1.6 rounds before clamping
        specialistExpertise: 3, // missing → midpoint, never the 1 an unassessed floor would give
        knowledge: 3,
        windowOfOpportunity: 3,
        equipment: 1, // explicit low rating survives
      },
    }]);
  });
});

describe("offline draft at item level", () => {
  it("names the drafted asset when only an item is selected (no asset context)", async () => {
    const res = await generateStructured(
      DEFAULT_AI_SETTINGS,
      { kind: "draft", assetName: "", assetDescription: "", itemName: "Telematics unit", itemDescription: "Cellular gateway." },
      "sig-draft-item",
    );
    const asset = res.items[0] as { name: string };
    expect(asset.name.trim()).not.toBe("");
    expect(asset.name).toContain("Telematics unit");
  });
});
