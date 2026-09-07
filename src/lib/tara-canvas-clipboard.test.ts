import { describe, expect, it } from "vitest";
import type { ArchElement, CanvasObjectRef, DataFlow, Project } from "./types";
import {
  CANVAS_CLIPBOARD_MIME,
  CANVAS_CLIPBOARD_VERSION,
  copySystemSelection,
  createCanvasClipboardSession,
  encodeCanvasClipboard,
  materializeCanvasPaste,
  parseCanvasClipboard,
  type CanvasClipboardPayloadV1,
} from "./tara-canvas-clipboard";

function element(over: Partial<ArchElement>): ArchElement {
  return {
    id: "a",
    name: "A",
    kind: "process",
    description: "Element A",
    boundaries: ["Vehicle"],
    position: { x: 100, y: 120 },
    security: { secureBoot: true },
    ...over,
  };
}

function flow(over: Partial<DataFlow>): DataFlow {
  return {
    id: "a-to-b",
    name: "A to B",
    sourceId: "a",
    targetId: "b",
    protocol: "CAN FD",
    crossesBoundary: false,
    authenticated: true,
    description: "Internal flow",
    security: { integrityProtected: true },
    ...over,
  };
}

function clipboardProject(): Project {
  return {
    id: "source-project",
    name: "Clipboard source",
    description: "",
    vehicleType: "Connected vehicle",
    version: "1.0",
    standard: "ISO/SAE 21434",
    createdAt: "2026-08-26T00:00:00.000Z",
    updatedAt: "2026-08-26T00:00:00.000Z",
    items: [],
    controls: [],
    architecture: {
      elements: [
        element({}),
        element({ id: "b", name: "B", position: { x: 300, y: 220 } }),
        element({ id: "external", name: "External", position: { x: 700, y: 220 } }),
      ],
      flows: [
        flow({}),
        flow({ id: "a-to-external", name: "A to external", targetId: "external" }),
      ],
    },
    canvasWorkspace: {
      schemaVersion: 1,
      layouts: { system: { "architectureElement:a": { x: 140, y: 160 } } },
      groups: [],
      collapsedGroupIds: [],
      lockedObjectKeys: [],
      savedViews: [],
    },
  };
}

function elementRef(id: string): CanvasObjectRef {
  return { kind: "architectureElement", id };
}

function flowRef(id: string): CanvasObjectRef {
  return { kind: "dataFlow", id };
}

function payloadFixture(over: Partial<CanvasClipboardPayloadV1> = {}): CanvasClipboardPayloadV1 {
  return {
    type: "oxtara-system-canvas",
    version: 1,
    sourceProjectId: "source-project",
    elements: [element({}), element({ id: "b", name: "B", position: { x: 300, y: 220 } })],
    flows: [flow({})],
    origin: { x: 100, y: 120 },
    ...over,
  };
}

describe("System canvas clipboard", () => {
  it("retains an in-memory canvas payload when native clipboard write and read are denied", async () => {
    const access = {
      write: async () => { throw new Error("denied"); },
      read: async () => { throw new Error("denied"); },
    };
    const session = createCanvasClipboardSession(access);
    const payload = payloadFixture();

    await expect(session.copy(payload)).resolves.toEqual({ native: false });
    await expect(session.read()).resolves.toEqual({ kind: "canvas", payload });
  });

  it("prefers a valid native canvas MIME payload and classifies external native JSON for preview", async () => {
    const writes: Array<Record<string, string>> = [];
    const payload = payloadFixture();
    let read = { mime: CANVAS_CLIPBOARD_MIME, text: encodeCanvasClipboard(payload) };
    const session = createCanvasClipboardSession({
      write: async (entries) => { writes.push(entries); },
      read: async () => read,
    });

    await expect(session.copy(payload)).resolves.toEqual({ native: true });
    expect(writes).toEqual([{
      [CANVAS_CLIPBOARD_MIME]: encodeCanvasClipboard(payload),
      "text/plain": encodeCanvasClipboard(payload),
    }]);
    await expect(session.read()).resolves.toEqual({ kind: "canvas", payload });
    read = { mime: "text/plain", text: '{"name":"external"}' };
    await expect(session.read()).resolves.toEqual({
      kind: "external",
      format: "json",
      text: '{"name":"external"}',
    });
  });

  it("copies only inferred flows whose two endpoints are copied", () => {
    const project = clipboardProject();
    const payload = copySystemSelection(project, [elementRef("a"), elementRef("b")]);

    expect(payload.elements.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(payload.flows.map(({ id }) => id)).toEqual(["a-to-b"]);
    expect(payload.origin).toEqual({ x: 140, y: 160 });
    expect(project).toEqual(clipboardProject());
  });

  it("copies an explicitly selected flow so its external endpoints can resolve on paste", () => {
    const payload = copySystemSelection(clipboardProject(), [elementRef("a"), flowRef("a-to-external")]);

    expect(payload.elements.map(({ id }) => id)).toEqual(["a"]);
    expect(payload.flows.map(({ id }) => id)).toEqual(["a-to-external"]);
  });

  it("encodes the exact versioned clipboard shape without browser clipboard access", () => {
    const payload = payloadFixture();
    const encoded = encodeCanvasClipboard(payload);

    expect(CANVAS_CLIPBOARD_MIME).toBe("application/x-oxtara-canvas+json");
    expect(CANVAS_CLIPBOARD_VERSION).toBe(1);
    expect(JSON.parse(encoded)).toEqual(payload);
  });

  it("parses a structurally valid canvas payload", () => {
    expect(parseCanvasClipboard(JSON.stringify(payloadFixture()))).toEqual({
      kind: "canvas",
      payload: payloadFixture(),
    });
  });

  it("classifies arbitrary JSON as external without creating a command", () => {
    expect(parseCanvasClipboard('{"name":"not a canvas payload"}')).toEqual({
      kind: "external",
      text: '{"name":"not a canvas payload"}',
      format: "json",
    });
  });

  it("classifies non-JSON clipboard text as external preview material", () => {
    expect(parseCanvasClipboard("gateway -> cloud")).toEqual({
      kind: "external",
      text: "gateway -> cloud",
      format: "text",
    });
  });

  it("rejects unsupported canvas payload versions", () => {
    const unsupported = { ...payloadFixture(), version: 2 };

    expect(parseCanvasClipboard(JSON.stringify(unsupported))).toEqual({
      kind: "invalid",
      reason: "Unsupported canvas clipboard version.",
    });
  });

  it.each([
    ["missing element field", () => {
      const value = payloadFixture();
      return { ...value, elements: [{ ...value.elements[0], description: undefined }] };
    }],
    ["invalid nested security field", () => {
      const value = payloadFixture();
      return { ...value, elements: [{ ...value.elements[0], security: { secureBoot: "yes" } }] };
    }],
    ["non-finite geometry", () => ({ ...payloadFixture(), origin: { x: 0, y: "NaN" } })],
    ["duplicate authored id", () => {
      const value = payloadFixture();
      return { ...value, elements: [value.elements[0], { ...value.elements[1], id: value.elements[0].id }] };
    }],
    ["unknown payload field", () => ({ ...payloadFixture(), importedMapping: {} })],
  ])("rejects a canvas-shaped payload with %s", (_label, makeValue) => {
    expect(parseCanvasClipboard(JSON.stringify(makeValue()))).toEqual(expect.objectContaining({ kind: "invalid" }));
  });

  it("rejects prototype-bearing keys anywhere in a canvas record", () => {
    const encoded = encodeCanvasClipboard(payloadFixture());
    const polluted = encoded.replace('"name":"A"', '"name":"A","__proto__":{"polluted":true}');

    expect(parseCanvasClipboard(polluted)).toEqual(expect.objectContaining({ kind: "invalid" }));
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("rejects a prototype-bearing key on the canvas payload itself", () => {
    const encoded = encodeCanvasClipboard(payloadFixture());
    const polluted = encoded.replace(
      '"type":"oxtara-system-canvas"',
      '"type":"oxtara-system-canvas","constructor":{"prototype":{"polluted":true}}',
    );

    expect(parseCanvasClipboard(polluted)).toEqual(expect.objectContaining({ kind: "invalid" }));
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("materializes stable new ids and remaps both endpoints", () => {
    const ids = ["copy-a", "copy-b", "copy-flow"];
    const command = materializeCanvasPaste(
      clipboardProject(),
      payloadFixture(),
      { x: 400, y: 300 },
      () => ids.shift()!,
    );

    expect(command.payload.elements.map(({ id }) => id)).toEqual(["copy-a", "copy-b"]);
    expect(command.payload.flows[0]).toEqual(expect.objectContaining({
      sourceId: "copy-a",
      targetId: "copy-b",
      id: "copy-flow",
    }));
    expect(command.payload.positions).toEqual({
      "copy-a": { x: 432, y: 332 },
      "copy-b": { x: 632, y: 432 },
    });
  });

  it("reserves collision-free ids once and preserves only resolved external endpoints", () => {
    const project = clipboardProject();
    const payload = payloadFixture({
      elements: [element({})],
      flows: [
        flow({ id: "kept", targetId: "external" }),
        flow({ id: "dropped", targetId: "missing" }),
      ],
    });
    const ids = ["a", "external", "copy-a", "a-to-b", "copy-flow"];

    const command = materializeCanvasPaste(project, payload, payload.origin, () => ids.shift()!);

    expect(command.payload.elements.map(({ id }) => id)).toEqual(["copy-a"]);
    expect(command.payload.flows).toEqual([
      expect.objectContaining({ id: "copy-flow", sourceId: "copy-a", targetId: "external" }),
    ]);
    expect(ids).toEqual([]);
  });

  it("offsets every generation predictably and clamps it to the existing world", () => {
    const payload = payloadFixture({
      elements: [
        element({ position: undefined }),
        element({ id: "b", name: "B", position: { x: 20_000, y: -20_000 } }),
      ],
      flows: [],
    });
    const source = structuredClone(payload);
    const destination = clipboardProject();
    const before = structuredClone(destination);
    const ids = ["copy-a", "copy-b"];

    const command = materializeCanvasPaste(destination, payload, { x: 100, y: 100 }, () => ids.shift()!);

    expect(command.payload.positions).toEqual({
      "copy-a": { x: 132, y: 132 },
      "copy-b": { x: 11_828, y: 24 },
    });
    expect(payload).toEqual(source);
    expect(destination).toEqual(before);
  });
});
