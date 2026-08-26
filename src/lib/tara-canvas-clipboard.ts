import { NODE_HEIGHT, NODE_WIDTH } from "./canvas-geometry";
import { systemCanvasArchitecture } from "./tara-canvas-workspace";
import type { SystemCanvasCommand } from "./tara-canvas-commands";
import type {
  ArchElement,
  CanvasObjectRef,
  CanvasPosition,
  DataFlow,
  ElementSecurityProfile,
  FlowSecurityProfile,
  Project,
} from "./types";

export const CANVAS_CLIPBOARD_MIME = "application/x-oxtara-canvas+json";
export const CANVAS_CLIPBOARD_VERSION = 1;

export interface CanvasClipboardPayloadV1 {
  type: "oxtara-system-canvas";
  version: 1;
  sourceProjectId: string;
  elements: ArchElement[];
  flows: DataFlow[];
  origin: CanvasPosition;
}

export type CanvasClipboardRead =
  | { kind: "canvas"; payload: CanvasClipboardPayloadV1 }
  | { kind: "external"; text: string; format: "json" | "text" }
  | { kind: "invalid"; reason: string };

export interface CanvasClipboardAccess {
  write: (entries: Record<string, string>) => Promise<void>;
  read: () => Promise<{ mime: string; text: string } | null>;
}

export interface CanvasClipboardSession {
  copy: (payload: CanvasClipboardPayloadV1) => Promise<{ native: boolean }>;
  read: () => Promise<CanvasClipboardRead>;
  current: () => CanvasClipboardPayloadV1 | undefined;
}

type PlainRecord = Record<string, unknown>;

const ELEMENT_KINDS = new Set(["process", "dataStore", "externalInteractor", "trustBoundary"]);
const ELEMENT_SECURITY_KEYS = [
  "outOfScope",
  "outOfScopeReason",
  "safetyCritical",
  "authenticated",
  "authorization",
  "secureBoot",
  "encryptedAtRest",
  "auditLogging",
] as const satisfies readonly (keyof ElementSecurityProfile)[];
const FLOW_SECURITY_KEYS = [
  "sourceAuthenticated",
  "destinationAuthenticated",
  "confidentialityProtected",
  "integrityProtected",
  "replayProtected",
  "rateLimited",
  "auditLogged",
] as const satisfies readonly (keyof FlowSecurityProfile)[];
const DANGEROUS_RECORD_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const WORLD_MAX = 12_000;
const COPY_OFFSET = 32;

function isPlainRecord(value: unknown): value is PlainRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null)
    && !Object.keys(value).some((key) => DANGEROUS_RECORD_KEYS.has(key));
}

function hasExactKeys(value: PlainRecord, required: readonly string[], optional: readonly string[] = []): boolean {
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && Object.keys(value).every((key) => allowed.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isFinitePosition(value: unknown): value is CanvasPosition {
  return isPlainRecord(value)
    && hasExactKeys(value, ["x", "y"])
    && typeof value.x === "number"
    && Number.isFinite(value.x)
    && typeof value.y === "number"
    && Number.isFinite(value.y);
}

function isElementSecurity(value: unknown): value is ElementSecurityProfile {
  if (!isPlainRecord(value) || !hasExactKeys(value, [], ELEMENT_SECURITY_KEYS)) return false;
  return Object.entries(value).every(([key, entry]) => (
    key === "outOfScopeReason" ? typeof entry === "string" : typeof entry === "boolean"
  ));
}

function isFlowSecurity(value: unknown): value is FlowSecurityProfile {
  return isPlainRecord(value)
    && hasExactKeys(value, [], FLOW_SECURITY_KEYS)
    && Object.values(value).every((entry) => typeof entry === "boolean");
}

function isArchElement(value: unknown): value is ArchElement {
  if (!isPlainRecord(value)
    || !hasExactKeys(
      value,
      ["id", "name", "kind", "description", "boundaries"],
      ["assetId", "position", "security"],
    )
    || !isNonEmptyString(value.id)
    || typeof value.name !== "string"
    || typeof value.kind !== "string"
    || !ELEMENT_KINDS.has(value.kind)
    || typeof value.description !== "string"
    || !Array.isArray(value.boundaries)
    || !value.boundaries.every((entry) => typeof entry === "string")) return false;
  if (value.assetId !== undefined && typeof value.assetId !== "string") return false;
  if (value.position !== undefined && !isFinitePosition(value.position)) return false;
  return value.security === undefined || isElementSecurity(value.security);
}

function isDataFlow(value: unknown): value is DataFlow {
  if (!isPlainRecord(value)
    || !hasExactKeys(
      value,
      ["id", "name", "sourceId", "targetId", "protocol", "crossesBoundary", "authenticated", "description"],
      ["security"],
    )
    || !isNonEmptyString(value.id)
    || typeof value.name !== "string"
    || !isNonEmptyString(value.sourceId)
    || !isNonEmptyString(value.targetId)
    || typeof value.protocol !== "string"
    || typeof value.crossesBoundary !== "boolean"
    || typeof value.authenticated !== "boolean"
    || typeof value.description !== "string") return false;
  return value.security === undefined || isFlowSecurity(value.security);
}

function isCanvasPayload(value: unknown): value is CanvasClipboardPayloadV1 {
  if (!isPlainRecord(value)
    || !hasExactKeys(value, ["type", "version", "sourceProjectId", "elements", "flows", "origin"])
    || value.type !== "oxtara-system-canvas"
    || value.version !== CANVAS_CLIPBOARD_VERSION
    || !isNonEmptyString(value.sourceProjectId)
    || !Array.isArray(value.elements)
    || !value.elements.every(isArchElement)
    || !Array.isArray(value.flows)
    || !value.flows.every(isDataFlow)
    || !isFinitePosition(value.origin)) return false;

  const ids = [...value.elements, ...value.flows].map(({ id }) => id);
  return new Set(ids).size === ids.length;
}

export function encodeCanvasClipboard(payload: CanvasClipboardPayloadV1): string {
  return JSON.stringify(payload);
}

export function parseCanvasClipboard(text: string): CanvasClipboardRead {
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return { kind: "external", text, format: "text" };
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)
    || (value as PlainRecord).type !== "oxtara-system-canvas") {
    return { kind: "external", text, format: "json" };
  }
  if (!isPlainRecord(value)) {
    return { kind: "invalid", reason: "Malformed canvas clipboard payload." };
  }
  if (value.version !== CANVAS_CLIPBOARD_VERSION) {
    return { kind: "invalid", reason: "Unsupported canvas clipboard version." };
  }
  if (!isCanvasPayload(value)) {
    return { kind: "invalid", reason: "Malformed canvas clipboard payload." };
  }
  return { kind: "canvas", payload: value };
}

export function createCanvasClipboardSession(access?: CanvasClipboardAccess): CanvasClipboardSession {
  let memory: CanvasClipboardPayloadV1 | undefined;
  return {
    async copy(payload) {
      memory = structuredClone(payload);
      if (!access) return { native: false };
      const encoded = encodeCanvasClipboard(payload);
      try {
        await access.write({ [CANVAS_CLIPBOARD_MIME]: encoded, "text/plain": encoded });
        return { native: true };
      } catch {
        return { native: false };
      }
    },
    async read() {
      if (access) {
        try {
          const value = await access.read();
          if (value) return parseCanvasClipboard(value.text);
        } catch {
          // Native clipboard access is optional; the session copy remains usable.
        }
      }
      return memory
        ? { kind: "canvas", payload: structuredClone(memory) }
        : { kind: "invalid", reason: "Clipboard content is unavailable." };
    },
    current: () => memory ? structuredClone(memory) : undefined,
  };
}

export function copySystemSelection(project: Project, refs: CanvasObjectRef[]): CanvasClipboardPayloadV1 {
  const architecture = systemCanvasArchitecture(project);
  const elementIds = new Set(refs.flatMap((ref) => ref.kind === "architectureElement" ? [ref.id] : []));
  const explicitFlowIds = new Set(refs.flatMap((ref) => ref.kind === "dataFlow" ? [ref.id] : []));
  const elements = architecture.elements.filter(({ id }) => elementIds.has(id));
  const flows = architecture.flows.filter((entry) => explicitFlowIds.has(entry.id)
    || (elementIds.has(entry.sourceId) && elementIds.has(entry.targetId)));
  const positioned = elements.flatMap(({ position }) => position ? [position] : []);
  const origin = positioned.length === 0 ? { x: 0, y: 0 } : {
    x: Math.min(...positioned.map(({ x }) => x)),
    y: Math.min(...positioned.map(({ y }) => y)),
  };

  return {
    type: "oxtara-system-canvas",
    version: CANVAS_CLIPBOARD_VERSION,
    sourceProjectId: project.id,
    elements,
    flows,
    origin,
  };
}

function constrainCanvasPosition(position: CanvasPosition): CanvasPosition {
  return {
    x: Math.max(18, Math.min(WORLD_MAX - NODE_WIDTH, Math.round(position.x))),
    y: Math.max(24, Math.min(WORLD_MAX - NODE_HEIGHT, Math.round(position.y))),
  };
}

function reserveId(
  prefix: "elm" | "flow",
  newId: (prefix: string) => string,
  reservedIds: Set<string>,
): string {
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const candidate = newId(prefix);
    if (candidate && !reservedIds.has(candidate)) {
      reservedIds.add(candidate);
      return candidate;
    }
  }
  throw new Error(`Unable to generate a collision-free ${prefix} id.`);
}

export function materializeCanvasPaste(
  destination: Project,
  payload: CanvasClipboardPayloadV1,
  anchor: CanvasPosition,
  newId: (prefix: string) => string,
): Extract<SystemCanvasCommand, { kind: "selection.paste" }> {
  const reservedIds = new Set([
    ...(destination.architecture?.elements ?? []).map(({ id }) => id),
    ...(destination.architecture?.flows ?? []).map(({ id }) => id),
    ...(destination.architecture?.boundaries ?? []).map(({ id }) => id),
  ]);
  const idBySource = new Map(payload.elements.map((entry) => [
    entry.id,
    reserveId("elm", newId, reservedIds),
  ]));
  const positions: Record<string, CanvasPosition> = {};
  const elements = payload.elements.map((entry) => {
    const id = idBySource.get(entry.id)!;
    const sourcePosition = entry.position ?? payload.origin;
    const position = constrainCanvasPosition({
      x: sourcePosition.x - payload.origin.x + anchor.x + COPY_OFFSET,
      y: sourcePosition.y - payload.origin.y + anchor.y + COPY_OFFSET,
    });
    positions[id] = position;
    return { ...structuredClone(entry), id, position };
  });

  const destinationIds = new Set((destination.architecture?.elements ?? []).map(({ id }) => id));
  const flows = payload.flows.flatMap((entry) => {
    const sourceId = idBySource.get(entry.sourceId)
      ?? (destinationIds.has(entry.sourceId) ? entry.sourceId : undefined);
    const targetId = idBySource.get(entry.targetId)
      ?? (destinationIds.has(entry.targetId) ? entry.targetId : undefined);
    if (!sourceId || !targetId) return [];
    return [{
      ...structuredClone(entry),
      id: reserveId("flow", newId, reservedIds),
      sourceId,
      targetId,
    }];
  });

  return { kind: "selection.paste", payload: { elements, flows, positions } };
}
