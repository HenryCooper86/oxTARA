import type {
  CanvasCommandExecution,
  CanvasCommandSelection,
  SystemCanvasCommand,
} from "./tara-canvas-commands";
import type { CanvasObjectRef, DataFlow } from "./types";

export type CanvasRouteObjectRef = {
  kind: "element" | "flow" | "boundary" | "group";
  id: string;
};

export interface CanvasRouteSelectionState {
  selection: CanvasRouteObjectRef | null;
  multi: string[];
  refs: CanvasRouteObjectRef[];
}

type ConfirmationExecution = Extract<CanvasCommandExecution, { status: "confirmation" }>;

export interface CanvasCommandRunnerPorts {
  executeCanvasCommand: (command: SystemCanvasCommand, acceptedImpactKey?: string) => CanvasCommandExecution;
  setPendingImpact: (plan: ConfirmationExecution | null) => void;
  setSelectionState: (state: CanvasRouteSelectionState) => void;
  toast: (message: string, kind: "success" | "error") => void;
}

export interface CanvasSelectionCapabilities {
  copy: boolean;
  remove: boolean;
  fit: boolean;
  group: boolean;
  lock: boolean;
}

export interface CanvasRouteTransientState {
  modal: boolean;
  placement: boolean;
  picker: boolean;
  menu: boolean;
  impact: boolean;
  paste: boolean;
  appOverlay: boolean;
}

export type CanvasRoutedSelectionCommand =
  | { status: "command"; command: SystemCanvasCommand }
  | { status: "rejected"; reason: string };

interface WarningGroup {
  id: string;
  memberIds: string[];
  lens?: string;
  name?: string;
  memberKeys?: string[];
  collapsed?: boolean;
  expandedRect?: unknown;
  rect?: unknown;
}

interface ValidationEntityMessage {
  id: string;
  severity: "error" | "warning" | "info";
  entity?: { kind: "element" | "flow"; id: string };
}

type IncidentFlow = Pick<DataFlow, "id" | "sourceId" | "targetId">;

function refKey(ref: CanvasRouteObjectRef): string {
  return `${ref.kind}:${ref.id}`;
}

export function selectedCanvasObjects(state: CanvasRouteSelectionState): CanvasRouteObjectRef[] {
  const selected = new Map<string, CanvasRouteObjectRef>();
  state.multi.forEach((id) => {
    const ref = { kind: "element" as const, id };
    selected.set(refKey(ref), ref);
  });
  if (state.selection) selected.set(refKey(state.selection), state.selection);
  state.refs.forEach((ref) => selected.set(refKey(ref), ref));
  return [...selected.values()];
}

export function routeObjectsToSystemRefs(refs: readonly CanvasRouteObjectRef[]): CanvasObjectRef[] {
  return refs.reduce<CanvasObjectRef[]>((result, ref) => {
    if (ref.kind === "element") result.push({ kind: "architectureElement", id: ref.id });
    else if (ref.kind === "flow") result.push({ kind: "dataFlow", id: ref.id });
    else if (ref.kind === "boundary") result.push({ kind: "trustBoundary", id: ref.id });
    return result;
  }, []);
}

export function canvasSelectionCapabilities(refs: readonly CanvasRouteObjectRef[]): CanvasSelectionCapabilities {
  const hasSelection = refs.length > 0;
  const every = (kinds: readonly CanvasRouteObjectRef["kind"][]) => refs.every((ref) => kinds.includes(ref.kind));
  return {
    copy: hasSelection && every(["element", "flow", "group"]),
    remove: hasSelection && (every(["element", "flow", "boundary"]) || (refs.length === 1 && refs[0].kind === "group")),
    fit: hasSelection,
    group: refs.length >= 2 && every(["element"]),
    lock: hasSelection && every(["element", "boundary", "group"]),
  };
}

export function canvasRouteShortcutsEnabled(state: CanvasRouteTransientState): boolean {
  return !Object.values(state).some(Boolean);
}

export function routeSelectionCommand(
  command: Extract<SystemCanvasCommand, { kind: "selection.remove" | "position.lock" }>,
  refs: readonly CanvasRouteObjectRef[],
  lockKeys: readonly string[],
  lockedObjectKeys: ReadonlySet<string>,
): CanvasRoutedSelectionCommand {
  const capabilities = canvasSelectionCapabilities(refs);
  if (command.kind === "selection.remove") {
    if (!capabilities.remove) {
      return { status: "rejected", reason: "Every selected object must support removal." };
    }
    if (refs.length === 1 && refs[0].kind === "group") {
      return { status: "command", command: { kind: "group.remove", id: refs[0].id } };
    }
    return {
      status: "command",
      command: { kind: "selection.remove", refs: routeObjectsToSystemRefs(refs) },
    };
  }
  if (!capabilities.lock) {
    return { status: "rejected", reason: "Position lock is unavailable while a data flow is selected." };
  }
  return {
    status: "command",
    command: {
      kind: "position.lock",
      keys: [...lockKeys],
      locked: !lockKeys.every((key) => lockedObjectKeys.has(key)),
    },
  };
}

export function deriveGroupWarningCounts(
  groups: readonly WarningGroup[],
  flows: readonly IncidentFlow[],
  messages: readonly ValidationEntityMessage[],
): ReadonlyMap<string, number> {
  const flowById = new Map(flows.map((flow) => [flow.id, flow]));
  const counts = new Map<string, number>();
  for (const group of groups) {
    const memberIds = new Set(group.memberIds);
    const warningIds = new Set(messages.flatMap((message) => {
      if (message.severity !== "warning" || !message.entity) return [];
      if (message.entity.kind === "element") return memberIds.has(message.entity.id) ? [message.id] : [];
      const flow = flowById.get(message.entity.id);
      return flow && (memberIds.has(flow.sourceId) || memberIds.has(flow.targetId)) ? [message.id] : [];
    }));
    counts.set(group.id, warningIds.size);
  }
  return counts;
}

export function shouldCancelCanvasPlacement(key: string, placementActive: boolean): boolean {
  return placementActive && key === "Escape";
}

export function selectionStateForCommandResult(next: CanvasCommandSelection): CanvasRouteSelectionState {
  if (!next) return { selection: null, multi: [], refs: [] };
  if (next.kind === "elements") {
    const ids = [...new Set(next.ids)];
    return {
      selection: ids[0] ? { kind: "element", id: ids[0] } : null,
      multi: ids,
      refs: [],
    };
  }
  return { selection: next, multi: [], refs: [] };
}

export function createCanvasCommandRunner(ports: CanvasCommandRunnerPorts) {
  return (command: SystemCanvasCommand, acceptedImpactKey?: string): CanvasCommandExecution => {
    const result = ports.executeCanvasCommand(command, acceptedImpactKey);
    if (result.status === "confirmation") {
      ports.setPendingImpact(result);
      return result;
    }
    if (result.status === "rejected") {
      ports.toast(result.reason, "error");
      return result;
    }
    ports.setSelectionState(selectionStateForCommandResult(result.nextSelection));
    ports.setPendingImpact(null);
    ports.toast(result.announcement, "success");
    return result;
  };
}
