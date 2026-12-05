// Assistant's free-chat error handling and source attribution, exercised through the
// direct-call harness this repo uses for interaction tests in the node environment (see
// components/canvas/CanvasMinimap.interaction.test.tsx): react is mocked down to hook
// slots, `Assistant` is invoked as a plain function, and the Send Button element's
// `onClick` prop is exactly what a real click invokes. `askAssistant` stays REAL — the
// tests route through ai.ts's actual offline branch and its actual Tauri listener path
// (which rejects in node, where `window` is undefined), so they pin the ai.ts side of
// the fixes, not a mock's opinion of it.
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AI_SETTINGS, OFFLINE_PROVIDER } from "../lib/providers";
import type { StreamHandlers, StreamResult } from "../lib/ai";
import type { AiSettings, ChatMsg } from "../lib/types";

type AskAssistant = (settings: AiSettings, messages: ChatMsg[], signalId: string, handlers?: StreamHandlers) => Promise<StreamResult>;

interface AiModule {
  askAssistant: AskAssistant;
}

interface RawElement {
  type?: unknown;
  // React JSX output always carries a props object (possibly empty), so non-optional.
  props: Record<string, unknown>;
}

/** Elements the walker descends into; React JSX output always carries a props object. */
function asElement(node: unknown): RawElement | null {
  return node !== null && typeof node === "object" && "props" in node ? node as RawElement : null;
}

const harness = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  settings: undefined as unknown,
  askAssistant: undefined as AskAssistant | undefined,
  realAskAssistant: undefined as AskAssistant | undefined,
}));

vi.mock("react", () => ({
  useState: <T,>(initial: T | (() => T)) => {
    const slot = harness.cursor++;
    if (harness.slots.length <= slot) harness.slots.push(typeof initial === "function" ? (initial as () => T)() : initial);
    return [
      harness.slots[slot] as T,
      (next: T | ((current: T) => T)) => {
        harness.slots[slot] = typeof next === "function" ? (next as (current: T) => T)(harness.slots[slot] as T) : next;
      },
    ];
  },
  useRef: <T,>(initial: T) => {
    const slot = harness.cursor++;
    if (harness.slots.length <= slot) harness.slots.push({ current: initial });
    return harness.slots[slot] as { current: T };
  },
  useEffect: () => {},
}));

vi.mock("../lib/store-context", () => ({
  useApp: () => ({
    current: null,
    settings: harness.settings,
    mutateProject: () => {},
    toast: () => {},
  }),
}));

vi.mock("../lib/ai", async (importOriginal) => {
  const actual: AiModule = await importOriginal() as AiModule;
  harness.realAskAssistant = actual.askAssistant;
  return { ...actual, askAssistant: (...args: Parameters<AskAssistant>) => harness.askAssistant!(...args) };
});

import { Assistant } from "./Assistant";
import { Button } from "./ui";

function collect(node: unknown, out: RawElement[] = []): RawElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out);
    return out;
  }
  const element = asElement(node);
  if (!element) return out;
  out.push(element);
  collect(element.props?.children, out);
  return out;
}

/** All user-visible text in a rendered tree: host children, plus Md's `text` prop. */
function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const element = asElement(node);
  if (!element) return "";
  const text = element.props?.text;
  return textOf(element.props?.children) + (typeof text === "string" ? text : "");
}

/** One render pass: the hook-slot cursor resets, the slots (state and refs) persist. */
function renderAssistant(): ReactElement {
  harness.cursor = 0;
  return Assistant({ ctx: {} }) as ReactElement;
}

function findSend(tree: ReactElement): RawElement {
  const send = collect(tree).find((element) => element.type === Button && element.props?.children === "Send");
  if (!send) throw new Error("Send button not found");
  return send;
}

function typeQuestion(question: string): void {
  const input = collect(renderAssistant()).find((element) => element.props?.placeholder === "Ask TARA Copilot…");
  if (!input) throw new Error("assistant input not found");
  const onChange = input.props.onChange as (event: { target: { value: string } }) => void;
  onChange({ target: { value: question } });
}

const llmSettings: AiSettings = {
  ...DEFAULT_AI_SETTINGS,
  activeProviderId: "llm-1",
  routingMode: "manual",
  providers: [{ ...OFFLINE_PROVIDER, id: "llm-1", name: "Test LLM", protocol: "openai-compatible", baseUrl: "http://localhost:9/v1", model: "test-model", enabled: true, priority: 1 }],
};

beforeEach(() => {
  harness.slots = [];
  harness.cursor = 0;
  harness.settings = DEFAULT_AI_SETTINGS;
  // Restore the real implementation captured by the module mock above.
  harness.askAssistant = harness.realAskAssistant;
});

describe("Assistant free chat", () => {
  it("labels an offline built-in answer as built-in, not LLM", async () => {
    typeQuestion("What is STRIDE?");
    const send = findSend(renderAssistant());
    (send.props.onClick as () => void)();
    await vi.waitFor(() => expect(textOf(renderAssistant())).toContain("source: "), { timeout: 5000 });
    const transcript = textOf(renderAssistant());
    expect(transcript).toContain("source: built-in library");
    expect(transcript).not.toContain("source: LLM");
  });

  it("surfaces a provider failure's error text and re-enables Send, instead of an eternal thinking… bubble", async () => {
    // The real ai.ts, with a configured provider, in node: the Tauri event bridge is
    // absent, so `listen` rejects. That failure must travel streamProvider's error path
    // and land in the transcript — before the fix it escaped as an unhandled rejection
    // and left the assistant busy forever.
    harness.settings = llmSettings;
    typeQuestion("hello");
    (findSend(renderAssistant()).props.onClick as () => void)();
    await vi.waitFor(() => expect(textOf(renderAssistant())).toContain("source: error"), { timeout: 5000 });
    const transcript = textOf(renderAssistant());
    expect(transcript).toContain("window is not defined");
    expect(transcript).not.toContain("(no response)");
    expect(transcript).not.toContain("thinking…");
    // busy is back to false: with fresh input the Send button is enabled again.
    typeQuestion("another question");
    expect(Boolean(findSend(renderAssistant()).props.disabled)).toBe(false);
  });

  it("turns a rejecting askAssistant into a transcript error and a not-busy panel", async () => {
    const rejecting: AskAssistant = async () => {
      throw new Error("stream exploded");
    };
    harness.askAssistant = rejecting;
    typeQuestion("hello");
    (findSend(renderAssistant()).props.onClick as () => void)();
    await vi.waitFor(() => expect(textOf(renderAssistant())).toContain("Error: Error: stream exploded"), { timeout: 5000 });
    expect(textOf(renderAssistant())).not.toContain("thinking…");
    typeQuestion("another question");
    expect(Boolean(findSend(renderAssistant()).props.disabled)).toBe(false);
  });
});
