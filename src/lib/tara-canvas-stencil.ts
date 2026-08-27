import type { ElementKind } from "./types";

export const SYSTEM_CANVAS_STENCIL_MIME = "application/x-oxtara-system-stencil+json";

export interface SystemCanvasStencil {
  name: string;
  kind: Exclude<ElementKind, "trustBoundary">;
}

export interface CanvasStencilTransfer {
  types: readonly string[];
  getData: (mime: string) => string;
}

const STENCIL_KINDS = new Set<SystemCanvasStencil["kind"]>(["process", "dataStore", "externalInteractor"]);

export function encodeSystemCanvasStencil(stencil: SystemCanvasStencil): string {
  return JSON.stringify(stencil);
}

export function hasSystemCanvasStencilType(transfer: Pick<CanvasStencilTransfer, "types">): boolean {
  return Array.from(transfer.types).includes(SYSTEM_CANVAS_STENCIL_MIME);
}

export function parseSystemCanvasStencil(transfer: CanvasStencilTransfer): SystemCanvasStencil | undefined {
  if (!hasSystemCanvasStencilType(transfer)) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(transfer.getData(SYSTEM_CANVAS_STENCIL_MIME)) as unknown;
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 2
    || typeof record.name !== "string"
    || !record.name.trim()
    || typeof record.kind !== "string"
    || !STENCIL_KINDS.has(record.kind as SystemCanvasStencil["kind"])) return undefined;
  return { name: record.name.trim(), kind: record.kind as SystemCanvasStencil["kind"] };
}
