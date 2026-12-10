// oxTARA — the generator-payload → project-record path.
//
// `applyGeneratedItems` is where untyped generator output (`GenResult.items: unknown[]`)
// becomes real TARA records. Nothing between a producer and this file is typed, so a shape
// mismatch surfaces as silently wrong content in a signed report rather than as an error --
// which is exactly how the built-in "Draft item" action started writing "[object Object]"
// into every mitigation the moment mitigations became records.
import { describe, expect, it, vi } from "vitest";
import { applyGeneratedItems } from "./generation";
import { createEvidenceEntityRef, evidenceReviewStatus } from "./evidence";
import { resolvePendingControls } from "./controls";
import type { AiEvidenceRecord, Project } from "./types";
import { generateStructured, type GenContext } from "./ai";
import { DEFAULT_AI_SETTINGS } from "./providers";
import { makeAsset, makeControl, makeControlLink, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { ASSET_TEMPLATES } from "./catalog";

/** The offline path `generateStructured` takes when no LLM provider is configured. */
async function builtInDraft(assetName: string): Promise<unknown[]> {
  const ctx: GenContext = { kind: "draft", assetName, assetDescription: "" };
  vi.useFakeTimers();
  try {
    const pending = generateStructured(DEFAULT_AI_SETTINGS, ctx, "signal-1");
    await vi.advanceTimersByTimeAsync(400); // the deliberate offline delay in ai.ts
    const result = await pending;
    expect(result.source).toBe("built-in");
    return result.items;
  } finally {
    vi.useRealTimers();
  }
}

it("inserts a suggested damage scenario with only its supplied ratings", () => {
  const asset = makeAsset({ id: "ast-1" });
  const project = makeProject({ items: [makeItem({ id: "itm-1", assets: [asset] })] });
  applyGeneratedItems(project, "damage", [{ title: "Display unavailable", impact: { safety: 0, operational: 2, privacy: null } }],
    { itemId: "itm-1", assetId: "ast-1" });
  expect(asset.damageScenarios[0].impact).toEqual({ safety: 0, financial: null, operational: 2, privacy: null });
});

describe("applyGeneratedItems — the built-in draft payload", () => {
  // Regression: ai.ts's "draft" branch forwards `draftAsset(...)`'s threat scenarios
  // straight into `items`, and `toThreat` used to run `String(...)` over each mitigation.
  // Once a mitigation became a record that produced the literal text "[object Object]" as
  // the mitigation title -- accepted, referenced and reported like any other content.
  it("stages real mitigation titles rather than stringified records", async () => {
    const items = await builtInDraft(ASSET_TEMPLATES[0].name);
    const project = makeProject({ items: [makeItem({ id: "itm-1" })] });

    const applied = applyGeneratedItems(project, "draft", items, { itemId: "itm-1" });

    expect(applied.count).toBeGreaterThan(0);
    const titles = linkedControlTitles(project);
    expect(titles.length).toBeGreaterThan(0);
    for (const title of titles) {
      expect(title).not.toBe("[object Object]");
      expect(title.trim().length).toBeGreaterThan(0);
    }
  });

  // The normalizer is the last line of defence: `items` is `unknown[]`, so an LLM (or a
  // future producer) can hand it either shape. Neither may stringify into a title.
  it("normalises both a bare title string and a record-shaped mitigation, dropping the rest", () => {
    const project = makeProject({ items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1" })] })] });
    applyGeneratedItems(project, "threats", [{
      title: "Firmware tampering",
      mitigations: ["Secure boot", { title: "Signed updates" }, { id: "x" }, null, 7],
    }], { itemId: "itm-1", assetId: "ast-1" });

    expect(linkedControlTitles(project)).toEqual(["Secure boot", "Signed updates"]);
  });
});

/** Titles of the registry controls the project's threats link to, in link order. */
function linkedControlTitles(project: Project): string[] {
  return project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.flatMap((threat) =>
    (threat.controlLinks ?? []).map((link) => project.controls?.find((control) => control.id === link.controlId)?.title ?? "?"))));
}

describe("applyGeneratedItems — evidence fingerprints", () => {
  // Regression (2026-12-10 audit): mitigations used to stay staged as
  // `pendingControlTitles` until the store's next `resolvePendingControls`, so the
  // ref was fingerprinted before that and every inserted threat -- and every asset
  // carrying one -- read as "Edited after acceptance" with nothing edited.
  it.each(["threats", "draft"] as const)("keeps freshly inserted %s accepted once the store resolves controls", (kind) => {
    const project = makeProject({ items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1" })] })] });
    const items = kind === "threats"
      ? [{ title: "Firmware tampering", mitigations: ["Secure boot"] }]
      : [{ name: "Gateway", threatScenarios: [{ title: "Firmware tampering", mitigations: ["Secure boot"] }] }];
    const applied = applyGeneratedItems(project, kind, items, { itemId: "itm-1", assetId: "ast-1" });
    const record = { decision: { status: "accepted" }, linkedEntities: applied.linkedEntities } as unknown as AiEvidenceRecord;

    const stored = resolvePendingControls(project);

    expect(evidenceReviewStatus(stored, record)).toBe("accepted");
  });

  it("still reports a real edit after acceptance", () => {
    const threat = makeThreat({ id: "thr-1", title: "Original" });
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const record = { decision: { status: "accepted" }, linkedEntities: [createEvidenceEntityRef("threat", threat, threat.title, threat.id)] } as unknown as AiEvidenceRecord;
    threat.title = "Changed";
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });
});

describe("applyGeneratedItems — mitigations", () => {
  it("links registry controls, reusing an existing title, and links evidence by id", () => {
    const control = makeControl({ id: "ctl-1", title: "Secure boot" });
    const threat = makeThreat({ id: "thr-1", controlLinks: [makeControlLink({ controlId: "ctl-1" })] });
    const project = makeProject({ controls: [control], items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1", threatScenarios: [threat] })] })] });
    const result = applyGeneratedItems(project, "mitigations", ["secure boot", "Audit logging"], { itemId: "itm-1", assetId: "ast-1", threatId: "thr-1" });
    expect(result.count).toBe(1);
    expect(project.controls!.map((c) => c.title)).toEqual(["Secure boot", "Audit logging"]);
    expect(threat.controlLinks!.map((l) => l.controlId)).toEqual(["ctl-1", project.controls![1].id]);
    expect(result.linkedEntities).toHaveLength(1);
    expect(result.linkedEntities[0]).toMatchObject({ kind: "mitigation", id: project.controls![1].id, parentId: "thr-1", label: "Audit logging" });
  });
});
