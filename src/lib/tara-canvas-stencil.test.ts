import { describe, expect, it } from "vitest";
import {
  SYSTEM_CANVAS_STENCIL_MIME,
  encodeSystemCanvasStencil,
  parseSystemCanvasStencil,
} from "./tara-canvas-stencil";

function transfer(entries: Record<string, string>) {
  return {
    types: Object.keys(entries),
    getData: (mime: string) => entries[mime] ?? "",
  };
}

describe("System canvas stencil drag payload", () => {
  it("round-trips a valid named System stencil through the custom MIME", () => {
    const stencil = { name: "Central Gateway", kind: "process" as const };
    expect(parseSystemCanvasStencil(transfer({
      [SYSTEM_CANVAS_STENCIL_MIME]: encodeSystemCanvasStencil(stencil),
    }))).toEqual(stencil);
  });

  it("ignores malformed, wrong-MIME, unsupported-kind, and unrelated external drops", () => {
    expect(parseSystemCanvasStencil(transfer({ [SYSTEM_CANVAS_STENCIL_MIME]: "{" }))).toBeUndefined();
    expect(parseSystemCanvasStencil(transfer({ "text/plain": '{"name":"Gateway","kind":"process"}' }))).toBeUndefined();
    expect(parseSystemCanvasStencil(transfer({
      [SYSTEM_CANVAS_STENCIL_MIME]: '{"name":"Zone","kind":"trustBoundary"}',
    }))).toBeUndefined();
    expect(parseSystemCanvasStencil(transfer({
      [SYSTEM_CANVAS_STENCIL_MIME]: '{"name":"Gateway","kind":"process","spoofed":true}',
    }))).toBeUndefined();
    expect(parseSystemCanvasStencil(transfer({ "text/uri-list": "https://example.com" }))).toBeUndefined();
  });
});
