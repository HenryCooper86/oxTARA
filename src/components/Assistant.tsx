// AI Assistant panel: free chat + structured suggestions with one-click insertion
import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store-context";
import { activeProvider } from "../lib/providers";
import { askAssistant, generateStructured, type GenResult } from "../lib/ai";
import { createAiEvidenceRecord, updateEvidenceDecision } from "../lib/evidence";
import { applyGeneratedItems, generationTargetError } from "../lib/generation";
import { uid } from "../lib/engine";
import { strProp } from "../lib/json";
import type { GenKind, StrideCat } from "../lib/types";
import { Md } from "../lib/markdown";
import { Button, Pill } from "./ui";
import { IconCheck, IconPlus, IconSend, IconSparkle, IconX } from "./icons";

export interface AssistantContext {
  itemId?: string;
  itemName?: string;
  itemDescription?: string;
  assetId?: string;
  assetName?: string;
  assetDescription?: string;
  threatId?: string;
  threatTitle?: string;
  stride?: StrideCat;
}

interface Msg {
  id: string;
  role: "user" | "bot";
  text?: string;
  source?: string;
  gen?: GenResult;
  genKind?: GenKind;
  busy?: boolean;
  evidenceId?: string;
  decision?: "pending" | "accepted" | "rejected";
}

// The assistant's streaming transcript region (Spec §4.5): `aria-live="polite"`
// so a screen reader picks up both new messages and in-place token-by-token
// growth of the current bot reply (sendFree's onToken callback mutates one
// message's `text` in place, not the whole list). Pulled out as its own
// component -- rather than an inline div inside Assistant() -- for two
// reasons: it makes the "present and empty from the start" requirement
// visible directly (this always renders the div, regardless of whether
// `children` is anything), and it's renderable under `renderToStaticMarkup`
// without `useApp()`'s AppProvider context, which this repo's node-environment
// vitest config can't mount through a real DOM (see store.test.ts's
// harness() comment) -- Assistant() itself can't be rendered standalone for
// that reason, so this is what Assistant.test.tsx actually exercises.
export function AssistantMessageLog({ listRef, children }: { listRef?: React.Ref<HTMLDivElement>; children?: React.ReactNode }) {
  return <div className="assistant-msgs" aria-live="polite" ref={listRef}>{children}</div>;
}

export function Assistant({ ctx }: { ctx: AssistantContext }) {
  const app = useApp();
  const selectedProvider = activeProvider(app.settings);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => { abortRef.current?.abort(); }, []);

  const stopGeneration = () => {
    abortRef.current?.abort();
  };

  const scrollDown = () => {
    setTimeout(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, 30);
  };

  const runStructured = async (kind: GenKind, label: string) => {
    if (busy) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setMessages((m) => [...m, { id: uid("m"), role: "user", text: label }]);
    scrollDown();
    const signalId = uid("sig") + (seq.current++);
    const startedAt = performance.now();
    // Capture the analysis the generation is FOR before any await: reading it
    // after the await would attach evidence built from one project's context to
    // whichever project is current when the response lands. mutateProject's
    // identity guard below then discards the result on a mid-generation switch,
    // the same policy as report-narrative generation.
    const projectId = app.current?.id;
    try {
      const generationContext = {
        kind,
        itemId: ctx.itemId,
        itemName: ctx.itemName,
        itemDescription: ctx.itemDescription,
        assetId: ctx.assetId,
        assetName: ctx.assetName ?? "",
        assetDescription: ctx.assetDescription ?? "",
        threatId: ctx.threatId,
        threatTitle: ctx.threatTitle,
        stride: ctx.stride,
      };
      const res = await generateStructured(app.settings, generationContext, signalId, { signal: controller.signal });
      if (res.cancelled) {
        setMessages((m) => [...m, { id: uid("m"), role: "bot", text: "Generation cancelled." }]);
        return;
      }
      const evidence = projectId ? createAiEvidenceRecord({
        projectId,
        actionLabel: label,
        context: generationContext,
        result: res,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      }) : null;
      if (evidence) {
        app.mutateProject((project) => {
          if (project.id !== projectId) return;
          project.aiEvidence ??= [];
          project.aiEvidence.unshift(evidence);
          // Not a user gesture -- past tense, unlike every other label in this file: this
          // fires automatically the instant a generation completes, before the engineer
          // has accepted or rejected anything. "Record AI evidence" would read as
          // something the user did; they didn't do this one.
        }, "AI evidence recorded");
      }
      setMessages((m) => [...m, {
        id: uid("m"), role: "bot", gen: res, genKind: kind,
        evidenceId: evidence?.id, decision: evidence ? "pending" : undefined,
      }]);
    } catch (e) {
      setMessages((m) => [...m, { id: uid("m"), role: "bot", text: `Error: ${String(e)}` }]);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      scrollDown();
    }
  };

  const sendFree = async () => {
    const q = input.trim();
    if (!q || busy) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setInput("");
    const botId = uid("m");
    setMessages((m) => [...m, { id: uid("m"), role: "user", text: q }, { id: botId, role: "bot", text: "", busy: true }]);
    setBusy(true);
    scrollDown();
    const signalId = uid("sig") + (seq.current++);
    const hist = messages.filter((m) => m.text && !m.busy).map((m) => ({
      role: m.role === "user" ? "user" as const : "assistant" as const,
      content: m.text!,
    }));
    // Same try/catch/finally discipline as runStructured: without it a rejecting
    // askAssistant (listener bridge down, provider error) escaped as an unhandled
    // rejection and left both the message's busy flag and the panel's `busy` state set
    // forever — an eternal "thinking…" bubble and a permanently disabled Send button.
    try {
      const res = await askAssistant(
        app.settings,
        [...hist, { role: "user" as const, content: q }],
        signalId,
        {
          signal: controller.signal,
          onToken: (delta) => setMessages((m) => m.map((x) => x.id === botId ? { ...x, text: (x.text ?? "") + delta } : x)),
        },
      );
      setMessages((m) => m.map((x) => x.id === botId ? { ...x, text: res.text || x.text || res.error || "(no response)", busy: false, source: res.cancelled ? "cancelled" : res.notConfigured ? "built-in" : res.ok ? "llm" : "error" } : x));
    } catch (e) {
      // Flip the placeholder out of its busy state and append the same error-message
      // shape runStructured uses, so the failure is visible in the transcript.
      setMessages((m) => [
        ...m.map((x) => x.id === botId ? { ...x, busy: false } : x),
        { id: uid("m"), role: "bot" as const, text: `Error: ${String(e)}` },
      ]);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      scrollDown();
    }
  };

  const insertAll = (msg: Msg) => {
    const kind = msg.genKind;
    const items = msg.gen?.items ?? [];
    if (!kind || !items.length || !app.current) { app.toast("Nothing to insert", "info"); return; }
    const targetError = generationTargetError(app.current, kind, ctx);
    if (targetError) { app.toast(targetError, "error"); return; }
    app.mutateProject((project) => {
      const applied = applyGeneratedItems(project, kind, items, ctx);
      updateEvidenceDecision(project, msg.evidenceId, "accepted", applied.linkedEntities, "Accepted and inserted from TARA Copilot.");
    }, "Insert Copilot results");
    setMessages((current) => current.map((item) => item.id === msg.id ? { ...item, decision: "accepted" } : item));
    app.toast(`Inserted ${items.length} generated result${items.length === 1 ? "" : "s"}`, "success");
  };

  const rejectSuggestion = (msg: Msg) => {
    app.mutateProject((project) => updateEvidenceDecision(project, msg.evidenceId, "rejected", [], "Rejected by the engineer in TARA Copilot."), "Reject Copilot suggestion");
    setMessages((current) => current.map((item) => item.id === msg.id ? { ...item, decision: "rejected" } : item));
    app.toast("Suggestion rejected and retained in the evidence ledger", "info");
  };

  const itemOnly = ctx.itemId && !ctx.assetId;
  const assetSel = !!ctx.assetId;
  // Gates the three quick actions that write *into a specific threat scenario*
  // (generation.ts: applyGeneratedItems pushes attack paths / mitigations /
  // an AI-estimated feasibility path into findThreat(project, threatId), and
  // stamps an aiEvidence record naming it). Requiring the resolved *title*,
  // not just the id, is deliberate on both counts: a threat the panel cannot
  // name is one `findThreat` would not locate either, so every one of those
  // three actions would fail with generationTargetError's "The source threat
  // scenario no longer exists" -- and a target that cannot be named cannot be
  // shown, which would put the buttons back in the state this fix removes,
  // writing into a threat the engineer can't see.
  const threatSel = !!ctx.threatId && !!ctx.threatTitle;

  return (
    <div className="assistant">
      <div className="assistant-head">
        {/* previously an inline style setting color to var(--accent) on an Icon* wrapper,
            which icons.tsx documents as a dead prop (Icon never forwards inline styles) —
            this className is the first time the accent tint actually renders */}
        <IconSparkle size={17} className="text-accent" />
        <div className="assistant-head-text">
          <div className="assistant-title">TARA Copilot</div>
          <div className="assistant-subtitle">
            {ctx.assetName ?? ctx.itemName ?? "No selection"} · {selectedProvider.protocol === "offline" ? "built-in knowledge base" : selectedProvider.model || selectedProvider.name}
          </div>
          {/* The head showed the asset alone, so the three threat-scoped quick
              actions below had no visible target at all -- an insert could land
              in a threat the engineer had scrolled away from and never see it. */}
          {threatSel && (
            <div className="assistant-target" title={ctx.threatTitle}>
              Writes into: <b>{ctx.threatTitle}</b>
            </div>
          )}
        </div>
      </div>

      <AssistantMessageLog listRef={listRef}>
        {messages.length === 0 && (
          <div className="assistant-empty">
            I can draft assets, damage scenarios, threat scenarios, attack paths and mitigations for the current
            selection — and insert them into your TARA model. Use the quick actions below, or ask me anything.
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role === "user" ? "msg-user" : "msg-bot"}`}>
            {m.gen ? (
              <div>
                {m.gen.items.length === 0 ? (
                  <div className="muted small">No structured result produced.</div>
                ) : (
                  <>
                    {m.gen.items.slice(0, 4).map((it: unknown, i: number) => {
                      if (it === null || it === undefined) {
                        // `strProp` is deliberately graceful (see the deferred fallback-chain
                        // note), but the original `it.title` on a null/undefined item threw a
                        // TypeError — reproduce that instead of silently rendering a placeholder.
                        throw new TypeError(`Cannot read properties of ${it} (reading 'title')`);
                      }
                      const title = strProp(it, "title") ?? strProp(it, "name") ?? String(it).slice(0, 60);
                      const description = strProp(it, "description") ?? "";
                      const stride = strProp(it, "stride");
                      return (
                        <div className="suggestion mb-6" key={i}>
                          <div className="suggestion-head">
                            <div>
                              <div className="suggestion-title">{title}</div>
                              <div className="suggestion-desc">{description.slice(0, 140) || <em>no description</em>}</div>
                              {stride && <span className={`pill stride stride-${stride} mt-5`}>{stride}</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div className="assurance-brief">
                      <span>Confidence: <b>{m.gen.assurance.confidence}</b></span>
                      <span>{m.gen.assurance.notChecked.length} gap{m.gen.assurance.notChecked.length === 1 ? "" : "s"} declared</span>
                    </div>
                    {m.decision === "pending" ? (
                      <div className="row mt-8">
                        <Button size="sm" variant="primary" icon={<IconPlus size={14} />} onClick={() => insertAll(m)}>Insert all</Button>
                        <Button size="sm" variant="ghost" icon={<IconX size={14} />} onClick={() => rejectSuggestion(m)}>Reject</Button>
                      </div>
                    ) : m.decision ? (
                      <div className="mt-8">
                        <Pill tone={m.decision === "accepted" ? "success" : "default"}>
                          {m.decision === "accepted" ? <IconCheck size={11} /> : <IconX size={11} />}
                          {m.decision === "accepted" ? "Accepted into analysis" : "Rejected — retained for audit"}
                        </Pill>
                      </div>
                    ) : null}
                  </>
                )}
                <span className="src">source: {m.gen.trace.providerName} · {m.gen.trace.model}{m.gen.note ? " · " + m.gen.note : ""}</span>
              </div>
            ) : (
              <>
                {m.busy && !m.text ? (
                  <span className="muted">thinking…</span>
                ) : (
                  <Md text={m.text ?? ""} />
                )}
                {m.source && <span className="src">source: {m.source === "llm" ? "LLM" : m.source === "built-in" ? "built-in library" : m.source}</span>}
              </>
            )}
          </div>
        ))}
      </AssistantMessageLog>

      <div className="quick-grid">
        {itemOnly && (
          <>
            <button className="quick-btn" onClick={() => runStructured("assets", "Suggest assets for this item")}><IconPlus size={14} /> Assets</button>
            <button className="quick-btn" onClick={() => runStructured("draft", "Draft a full asset for this item")}><IconSparkle size={14} /> Draft item</button>
          </>
        )}
        {assetSel && (
          <>
            <button className="quick-btn" onClick={() => runStructured("damage", "Suggest damage scenarios")}><IconPlus size={14} /> Damage scenarios</button>
            <button className="quick-btn" onClick={() => runStructured("threats", "Suggest threat scenarios")}><IconPlus size={14} /> Threats</button>
          </>
        )}
        {threatSel && (
          <>
            <button className="quick-btn" onClick={() => runStructured("attackPaths", "Suggest attack paths")}><IconPlus size={14} /> Attack paths</button>
            <button className="quick-btn" onClick={() => runStructured("mitigations", "Suggest mitigations")}><IconCheck size={14} /> Mitigations</button>
            {/* Moved out of the asset-only group above, where it had always been
                unreachable in practice: both generationTargetError and
                applyGeneratedItems key "feasibility" off context.threatId, so
                every insert from here failed with "The source threat scenario
                no longer exists" for as long as ctx.threatId was never set. */}
            <button className="quick-btn" onClick={() => runStructured("feasibility", "Assess attack feasibility")}><IconSparkle size={14} /> Feasibility</button>
          </>
        )}
      </div>

      <div className="assistant-input">
        <input
          className="input"
          value={input}
          placeholder="Ask TARA Copilot…"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void sendFree(); }}
        />
        {busy ? (
          <Button variant="ghost" icon={<IconX size={15} />} onClick={stopGeneration}>Stop</Button>
        ) : (
          <Button variant="primary" icon={<IconSend size={15} />} onClick={() => void sendFree()} disabled={!input.trim()}>Send</Button>
        )}
      </div>
    </div>
  );
}
