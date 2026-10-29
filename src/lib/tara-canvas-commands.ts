import type {
  ArchElement,
  CanvasObjectRef,
  CanvasPosition,
  CanvasVisualGroup,
  DataFlow,
  Project,
  TrustBoundaryRegion,
} from "./types";
import {
  applySafeRemoval,
  impactKey,
  removalImpact,
  type CanvasRemovalImpact,
} from "./tara-canvas-impact";
import {
  ensureCanvasWorkspace,
  readCanvasWorkspace,
  systemCanvasArchitecture,
  systemGeometryKeys,
  synchronizeSystemTrustMembership,
  writeSystemLayout,
} from "./tara-canvas-workspace";
import { lockedSystemKeys } from "./tara-canvas-groups";
import { materializeRegions, MIN_BOUNDARY_SIZE, resolveRegions } from "./canvas-boundaries";
import { NODE_HEIGHT, NODE_WIDTH, positionsFor } from "./canvas-geometry";

export type SystemCanvasCommand =
  | { kind: "element.upsert"; element: ArchElement }
  | { kind: "flow.upsert"; flow: DataFlow }
  | { kind: "boundary.add"; boundary: TrustBoundaryRegion }
  | { kind: "boundary.rename"; id: string; name: string }
  | { kind: "boundary.replace-all"; boundaries: TrustBoundaryRegion[] }
  | { kind: "elements.move"; positions: Record<string, CanvasPosition> }
  | { kind: "selection.remove"; refs: CanvasObjectRef[] }
  | { kind: "selection.paste"; payload: CanvasPasteMaterialization }
  | { kind: "group.create"; group: CanvasVisualGroup }
  | { kind: "group.rename"; id: string; name: string }
  | { kind: "group.remove"; id: string }
  | { kind: "group.collapse"; id: string; collapsed: boolean }
  | { kind: "position.lock"; keys: string[]; locked: boolean };

export interface CanvasPasteMaterialization {
  elements: ArchElement[];
  flows: DataFlow[];
  positions: Record<string, CanvasPosition>;
}

export type CanvasCommandSelection =
  | { kind: "element" | "flow" | "boundary" | "group"; id: string }
  | { kind: "elements"; ids: string[] }
  | null;

interface PreparedFields {
  command: SystemCanvasCommand;
  affectedRefs: CanvasObjectRef[];
  warnings: string[];
}

export type CanvasCommandPlan =
  | (PreparedFields & { status: "ready"; label: string; nextSelection: CanvasCommandSelection })
  | (PreparedFields & {
    status: "confirmation";
    label: string;
    nextSelection: CanvasCommandSelection;
    impact: CanvasRemovalImpact;
    impactKey: string;
  })
  | (PreparedFields & { status: "rejected"; reason: string });

export type CanvasCommandExecution =
  | Extract<CanvasCommandPlan, { status: "confirmation" | "rejected" }>
  | {
    status: "applied";
    project: Project;
    label: string;
    nextSelection: CanvasCommandSelection;
    announcement: string;
  };

function assertNever(value: never): never {
  throw new Error(`Unhandled System canvas command: ${JSON.stringify(value)}`);
}

export function systemCommandSynchronizesTrust(command: SystemCanvasCommand): boolean {
  switch (command.kind) {
    case "element.upsert":
    case "flow.upsert":
    case "boundary.add":
    case "boundary.rename":
    case "boundary.replace-all":
    case "elements.move":
    case "selection.paste":
      return true;
    case "selection.remove":
    case "group.create":
    case "group.rename":
    case "group.remove":
    case "group.collapse":
    case "position.lock":
      return false;
    default:
      return assertNever(command);
  }
}

function isFinitePosition(position: CanvasPosition): boolean {
  return Number.isFinite(position.x) && Number.isFinite(position.y);
}

function isFiniteBoundary(boundary: TrustBoundaryRegion): boolean {
  return Number.isFinite(boundary.x)
    && Number.isFinite(boundary.y)
    && Number.isFinite(boundary.width)
    && Number.isFinite(boundary.height);
}

function hasMinimumBoundarySize(boundary: TrustBoundaryRegion): boolean {
  return boundary.width >= MIN_BOUNDARY_SIZE && boundary.height >= MIN_BOUNDARY_SIZE;
}

function sameBoundary(left: TrustBoundaryRegion, right: TrustBoundaryRegion): boolean {
  return left.id === right.id
    && left.name === right.name
    && left.x === right.x
    && left.y === right.y
    && left.width === right.width
    && left.height === right.height;
}

function strictlyAppendedBoundary(
  current: readonly TrustBoundaryRegion[],
  next: readonly TrustBoundaryRegion[],
): TrustBoundaryRegion | undefined {
  if (next.length !== current.length + 1) return undefined;
  if (!current.every((boundary, index) => sameBoundary(boundary, next[index]))) return undefined;
  const appended = next[next.length - 1];
  return current.some(({ id }) => id === appended.id) ? undefined : appended;
}

function effectiveSystemBoundaries(project: Project): TrustBoundaryRegion[] {
  const architecture = systemCanvasArchitecture(project);
  return materializeRegions(resolveRegions(
    architecture.boundaries,
    architecture.elements,
    positionsFor(architecture),
    NODE_WIDTH,
    NODE_HEIGHT,
  ));
}

function changedBoundaryLockKeys(
  current: readonly TrustBoundaryRegion[],
  next: readonly TrustBoundaryRegion[],
): string[] {
  const currentById = new Map(current.map((boundary) => [boundary.id, boundary]));
  const nextById = new Map(next.map((boundary) => [boundary.id, boundary]));
  const changed = new Set<string>();
  for (const boundary of current) {
    const replacement = nextById.get(boundary.id);
    if (!replacement || boundary.x !== replacement.x || boundary.y !== replacement.y
      || boundary.width !== replacement.width || boundary.height !== replacement.height) {
      changed.add(`trustBoundary:${boundary.id}`);
    }
  }
  for (const boundary of next) {
    if (!currentById.has(boundary.id)) changed.add(`trustBoundary:${boundary.id}`);
  }
  return [...changed];
}

function cloneElement(element: ArchElement): ArchElement {
  return {
    ...element,
    boundaries: [...element.boundaries],
    ...(element.position ? { position: { ...element.position } } : {}),
    ...(element.security ? { security: { ...element.security } } : {}),
  };
}

function cloneFlow(flow: DataFlow): DataFlow {
  return {
    ...flow,
    ...(flow.security ? { security: { ...flow.security } } : {}),
  };
}

function normalizeCommand(command: SystemCanvasCommand): { command: SystemCanvasCommand; warnings: string[] } {
  switch (command.kind) {
    case "element.upsert":
      return { command: { kind: command.kind, element: cloneElement(command.element) }, warnings: [] };
    case "flow.upsert":
      return { command: { kind: command.kind, flow: cloneFlow(command.flow) }, warnings: [] };
    case "boundary.add":
      return { command: { kind: command.kind, boundary: { ...command.boundary } }, warnings: [] };
    case "boundary.rename": {
      const name = command.name.trim();
      return {
        command: { kind: command.kind, id: command.id, name },
        warnings: name === command.name ? [] : ["Trust boundary name was trimmed."],
      };
    }
    case "boundary.replace-all":
      return { command: { kind: command.kind, boundaries: command.boundaries.map((entry) => ({ ...entry })) }, warnings: [] };
    case "elements.move":
      return {
        command: {
          kind: command.kind,
          positions: Object.fromEntries(Object.entries(command.positions).map(([id, position]) => [id, { ...position }])),
        },
        warnings: [],
      };
    case "selection.remove":
      return {
        command: {
          kind: command.kind,
          refs: sortedRefs(command.refs.map((ref) => ({
            ...ref,
            ...(ref.parentIds ? { parentIds: [...ref.parentIds] } : {}),
          }))),
        },
        warnings: [],
      };
    case "selection.paste":
      return {
        command: {
          kind: command.kind,
          payload: {
            elements: command.payload.elements.map(cloneElement),
            flows: command.payload.flows.map(cloneFlow),
            positions: Object.fromEntries(Object.entries(command.payload.positions).map(([key, position]) => [key, { ...position }])),
          },
        },
        warnings: [],
      };
    case "group.create": {
      const name = command.group.name.trim();
      return {
        command: {
          kind: command.kind,
          group: { ...command.group, name, memberKeys: [...new Set(command.group.memberKeys)].sort() },
        },
        warnings: name === command.group.name ? [] : ["Visual group name was trimmed."],
      };
    }
    case "group.rename": {
      const name = command.name.trim();
      return {
        command: { ...command, name },
        warnings: name === command.name ? [] : ["Visual group name was trimmed."],
      };
    }
    case "group.remove":
      return { command: { ...command }, warnings: [] };
    case "group.collapse":
      return { command: { ...command }, warnings: [] };
    case "position.lock":
      return { command: { ...command, keys: [...new Set(command.keys)].sort() }, warnings: [] };
    default:
      return assertNever(command);
  }
}

function sortedRefs(refs: CanvasObjectRef[]): CanvasObjectRef[] {
  const byKey = new Map<string, CanvasObjectRef>();
  refs.forEach((ref) => byKey.set(JSON.stringify([ref.kind, ref.id, ref.parentIds ?? []]), ref));
  return [...byKey.values()].sort((a, b) => a.kind.localeCompare(b.kind)
    || a.id.localeCompare(b.id)
    || JSON.stringify(a.parentIds ?? []).localeCompare(JSON.stringify(b.parentIds ?? [])));
}

function systemVisualGroup(project: Project, id: string): CanvasVisualGroup | undefined {
  return readCanvasWorkspace(project).groups.find((group) => group.id === id && group.lens === "system");
}

function affectedRefs(project: Project, command: SystemCanvasCommand): CanvasObjectRef[] {
  switch (command.kind) {
    case "element.upsert":
      return [{ kind: "architectureElement", id: command.element.id }];
    case "flow.upsert":
      return [{ kind: "dataFlow", id: command.flow.id }];
    case "boundary.add":
      return [{ kind: "trustBoundary", id: command.boundary.id }];
    case "boundary.rename":
      return [{ kind: "trustBoundary", id: command.id }];
    case "boundary.replace-all":
      return sortedRefs([
        ...(project.architecture?.boundaries ?? []).map(({ id }) => ({ kind: "trustBoundary" as const, id })),
        ...command.boundaries.map(({ id }) => ({ kind: "trustBoundary" as const, id })),
      ]);
    case "elements.move":
      return sortedRefs(Object.keys(command.positions).map((id) => ({ kind: "architectureElement", id })));
    case "selection.remove":
      return sortedRefs(command.refs);
    case "selection.paste":
      return sortedRefs([
        ...command.payload.elements.map(({ id }) => ({ kind: "architectureElement" as const, id })),
        ...command.payload.flows.map(({ id }) => ({ kind: "dataFlow" as const, id })),
      ]);
    case "group.create":
      return sortedRefs(command.group.memberKeys.flatMap((key) => key.startsWith("architectureElement:")
        ? [{ kind: "architectureElement" as const, id: key.slice("architectureElement:".length) }]
        : []));
    case "group.remove": {
      const group = systemVisualGroup(project, command.id);
      return sortedRefs((group?.memberKeys ?? []).map((key) => ({
        kind: "architectureElement" as const,
        id: key.slice("architectureElement:".length),
      })));
    }
    case "position.lock":
      return sortedRefs(command.keys.reduce<CanvasObjectRef[]>((refs, key) => {
        if (key.startsWith("architectureElement:")) refs.push({ kind: "architectureElement", id: key.slice("architectureElement:".length) });
        if (key.startsWith("trustBoundary:")) refs.push({ kind: "trustBoundary", id: key.slice("trustBoundary:".length) });
        return refs;
      }, []));
    case "group.rename":
    case "group.collapse":
      return [];
    default:
      return assertNever(command);
  }
}

function rejected(fields: PreparedFields, reason: string): CanvasCommandPlan {
  return { status: "rejected", ...fields, reason };
}

function ready(
  fields: PreparedFields,
  label: string,
  nextSelection: CanvasCommandSelection,
): CanvasCommandPlan {
  return { status: "ready", ...fields, label, nextSelection };
}

function confirmation(
  fields: PreparedFields,
  label: string,
  nextSelection: CanvasCommandSelection,
  impact: CanvasRemovalImpact,
): CanvasCommandPlan {
  return { status: "confirmation", ...fields, label, nextSelection, impact, impactKey: impactKey(impact) };
}

function isSystemRemovalRef(ref: CanvasObjectRef): boolean {
  return ref.kind === "architectureElement" || ref.kind === "dataFlow" || ref.kind === "trustBoundary";
}

function systemRemovalRefExists(project: Project, ref: CanvasObjectRef): boolean {
  if (ref.kind === "architectureElement") return project.architecture?.elements.some(({ id }) => id === ref.id) ?? false;
  if (ref.kind === "dataFlow") return project.architecture?.flows.some(({ id }) => id === ref.id) ?? false;
  if (ref.kind === "trustBoundary") return project.architecture?.boundaries?.some(({ id }) => id === ref.id) ?? false;
  return false;
}

function isCanvasObjectImpactRef(ref: CanvasRemovalImpact["items"][number]["ref"]): ref is CanvasObjectRef {
  return ref.kind !== "savedView" && ref.kind !== "baseline";
}

function impactAffectedRefs(impact: CanvasRemovalImpact): CanvasObjectRef[] {
  const refs: CanvasObjectRef[] = [];
  for (const item of impact.items) {
    if (isCanvasObjectImpactRef(item.ref)) refs.push(item.ref);
  }
  return sortedRefs(refs);
}

function lockCount(project: Project, keys: Iterable<string>): number {
  const locked = lockedSystemKeys(project);
  return [...new Set(keys)].filter((key) => locked.has(key)).length;
}

function unlockReason(count: number, action: string): string {
  return `Unlock ${count} position${count === 1 ? "" : "s"} before ${action}.`;
}

export function prepareSystemCanvasCommand(project: Project, input: SystemCanvasCommand): CanvasCommandPlan {
  const normalized = normalizeCommand(input);
  const command = normalized.command;
  const fields: PreparedFields = {
    command,
    affectedRefs: affectedRefs(project, command),
    warnings: normalized.warnings,
  };
  const architecture = project.architecture;

  switch (command.kind) {
    case "element.upsert": {
      if (!command.element.id) return rejected(fields, "Architecture element id is required.");
      if (command.element.position && !isFinitePosition(command.element.position)) {
        return rejected(fields, "Architecture element position must use finite coordinates.");
      }
      const exists = architecture?.elements.some(({ id }) => id === command.element.id) ?? false;
      const preferredCurrent = exists
        ? systemCanvasArchitecture(project).elements.find(({ id }) => id === command.element.id)
        : undefined;
      if (exists && command.element.position
        && (!preferredCurrent?.position
          || command.element.position.x !== preferredCurrent.position.x
          || command.element.position.y !== preferredCurrent.position.y)
        && lockCount(project, [`architectureElement:${command.element.id}`]) > 0) {
        return rejected(fields, unlockReason(1, "changing architecture-element geometry"));
      }
      return ready(fields, exists ? "Edit architecture element" : "Add architecture element", { kind: "element", id: command.element.id });
    }
    case "flow.upsert": {
      if (!command.flow.id) return rejected(fields, "Data flow id is required.");
      const source = architecture?.elements.find(({ id }) => id === command.flow.sourceId);
      if (!source) return rejected(fields, "Source element no longer exists.");
      const target = architecture?.elements.find(({ id }) => id === command.flow.targetId);
      if (!target) return rejected(fields, "Target element no longer exists.");
      if (source.id === target.id) return rejected(fields, "A data flow cannot connect an architecture element to itself.");
      if (source.kind === "trustBoundary" || target.kind === "trustBoundary") {
        return rejected(fields, "Trust boundaries cannot be data-flow endpoints.");
      }
      const exists = architecture?.flows.some(({ id }) => id === command.flow.id) ?? false;
      return ready(fields, exists ? "Edit data flow" : "Add data flow", { kind: "flow", id: command.flow.id });
    }
    case "boundary.add":
      if (!command.boundary.id) return rejected(fields, "Trust boundary id is required.");
      if (!command.boundary.name.trim()) return rejected(fields, "Trust boundary name is required.");
      if (!isFiniteBoundary(command.boundary)) return rejected(fields, "Trust boundary geometry must use finite values.");
      if (!hasMinimumBoundarySize(command.boundary)) {
        return rejected(fields, `Trust boundaries must be at least ${MIN_BOUNDARY_SIZE} by ${MIN_BOUNDARY_SIZE}.`);
      }
      if (architecture?.boundaries?.some(({ id }) => id === command.boundary.id)) return rejected(fields, "Trust boundary already exists.");
      return ready(fields, "Add trust boundary", { kind: "boundary", id: command.boundary.id });
    case "boundary.rename":
      if (!architecture?.boundaries?.some(({ id }) => id === command.id)) return rejected(fields, "Trust boundary no longer exists.");
      if (!command.name) return rejected(fields, "Trust boundary name is required.");
      return ready(fields, "Rename trust boundary", { kind: "boundary", id: command.id });
    case "boundary.replace-all": {
      if (command.boundaries.some((boundary) => !isFiniteBoundary(boundary))) {
        return rejected(fields, "Trust boundary geometry must use finite values.");
      }
      if (command.boundaries.some((boundary) => !hasMinimumBoundarySize(boundary))) {
        return rejected(fields, `Trust boundaries must be at least ${MIN_BOUNDARY_SIZE} by ${MIN_BOUNDARY_SIZE}.`);
      }
      if (command.boundaries.some((boundary) => !boundary.id)) return rejected(fields, "Trust boundary id is required.");
      if (command.boundaries.some((boundary) => !boundary.name.trim())) return rejected(fields, "Trust boundary name is required.");
      if (new Set(command.boundaries.map(({ id }) => id)).size !== command.boundaries.length) {
        return rejected(fields, "Trust boundary ids must be unique.");
      }
      const currentBoundaries = effectiveSystemBoundaries(project);
      const lockedCount = lockCount(project, changedBoundaryLockKeys(currentBoundaries, command.boundaries));
      if (lockedCount > 0) return rejected(fields, unlockReason(lockedCount, "replacing trust boundaries"));
      const appended = strictlyAppendedBoundary(currentBoundaries, command.boundaries);
      return ready(
        fields,
        appended ? "Add trust boundary" : "Edit trust boundary",
        appended ? { kind: "boundary", id: appended.id } : null,
      );
    }
    case "elements.move": {
      const ids = Object.keys(command.positions).sort();
      if (ids.length === 0) return rejected(fields, "Select at least one architecture element to move.");
      if (ids.some((id) => !architecture?.elements.some((element) => element.id === id))) {
        return rejected(fields, "Architecture element no longer exists.");
      }
      if (Object.values(command.positions).some((position) => !isFinitePosition(position))) {
        return rejected(fields, "Architecture element position must use finite coordinates.");
      }
      const lockedCount = lockCount(project, ids.map((id) => `architectureElement:${id}`));
      if (lockedCount > 0) return rejected(fields, unlockReason(lockedCount, "moving this selection"));
      return ready(
        fields,
        ids.length === 1 ? "Move architecture element" : "Move architecture elements",
        ids.length === 1 ? { kind: "element", id: ids[0] } : { kind: "elements", ids },
      );
    }
    case "selection.remove": {
      if (command.refs.length === 0) return rejected(fields, "Select at least one canvas object to remove.");
      if (command.refs.some((ref) => !isSystemRemovalRef(ref))) {
        return rejected(fields, "Only System architecture objects can be removed.");
      }
      if (command.refs.some((ref) => !systemRemovalRefExists(project, ref))) {
        return rejected(fields, "Canvas object no longer exists.");
      }
      const impact = removalImpact(project, command.refs);
      const removalFields = { ...fields, affectedRefs: impactAffectedRefs(impact) };
      const label = impact.roots.length === 1 ? "Remove canvas object" : "Remove canvas objects";
      const onlyRoots = impact.items.length === impact.roots.length
        && impact.items.every((item) => item.category === "architecture"
          && item.consequence === "remove"
          && impact.roots.some((root) => root.kind === item.ref.kind && root.id === item.ref.id));
      return impact.roots.length === 1 && onlyRoots
        ? ready(removalFields, label, null)
        : confirmation(removalFields, label, null, impact);
    }
    case "selection.paste": {
      const { elements, flows, positions } = command.payload;
      if (elements.length === 0 && flows.length === 0) {
        return rejected(fields, "Paste contains no insertable canvas objects.");
      }
      const incomingIds = [...elements, ...flows].map(({ id }) => id);
      if (incomingIds.some((id) => !id) || new Set(incomingIds).size !== incomingIds.length) {
        return rejected(fields, "Pasted canvas object ids must be unique.");
      }
      const existingIds = new Set([
        ...(architecture?.elements ?? []).map(({ id }) => id),
        ...(architecture?.flows ?? []).map(({ id }) => id),
        ...(architecture?.boundaries ?? []).map(({ id }) => id),
      ]);
      const lockedOverwriteCount = lockCount(project, elements
        .filter(({ id }) => existingIds.has(id))
        .map(({ id }) => `architectureElement:${id}`));
      if (lockedOverwriteCount > 0) {
        return rejected(fields, unlockReason(lockedOverwriteCount, "overwriting pasted geometry"));
      }
      if (incomingIds.some((id) => existingIds.has(id))) {
        return rejected(fields, "Pasted canvas object id already exists.");
      }
      const elementIds = new Set(elements.map(({ id }) => id));
      const positionIds = Object.keys(positions);
      if (positionIds.length !== elementIds.size || positionIds.some((id) => !elementIds.has(id))) {
        return rejected(fields, "Pasted element geometry is incomplete.");
      }
      if (Object.values(positions).some((position) => !isFinitePosition(position))) {
        return rejected(fields, "Pasted element geometry must use finite coordinates.");
      }
      const endpointElements = new Map([
        ...(architecture?.elements ?? []).map((element) => [element.id, element] as const),
        ...elements.map((element) => [element.id, element] as const),
      ]);
      if (flows.some((flow) => !endpointElements.has(flow.sourceId) || !endpointElements.has(flow.targetId))) {
        return rejected(fields, "Pasted data flow endpoint no longer exists.");
      }
      if (flows.some((flow) => flow.sourceId === flow.targetId)) {
        return rejected(fields, "A pasted data flow cannot connect an architecture element to itself.");
      }
      if (flows.some((flow) => endpointElements.get(flow.sourceId)?.kind === "trustBoundary"
        || endpointElements.get(flow.targetId)?.kind === "trustBoundary")) {
        return rejected(fields, "Trust boundaries cannot be pasted data-flow endpoints.");
      }
      return ready(
        fields,
        "Paste canvas objects",
        elements.length > 0
          ? { kind: "elements", ids: elements.map(({ id }) => id) }
          : { kind: "flow", id: flows[0].id },
      );
    }
    case "group.create": {
      const { group } = command;
      if (!group.id) return rejected(fields, "Visual group id is required.");
      if (group.lens !== "system") return rejected(fields, "System canvas groups must use the System lens.");
      if (!group.name) return rejected(fields, "Visual group name is required.");
      if (readCanvasWorkspace(project).groups.some(({ id }) => id === group.id)) {
        return rejected(fields, "Visual group already exists.");
      }
      if (group.memberKeys.some((key) => !key.startsWith("architectureElement:"))) {
        return rejected(fields, "Visual groups can contain architecture elements only.");
      }
      if (group.memberKeys.length < 2) {
        return rejected(fields, "Select at least two architecture elements to create a group.");
      }
      const memberIds = group.memberKeys.map((key) => key.slice("architectureElement:".length));
      if (memberIds.some((id) => !architecture?.elements.some((element) => element.id === id))) {
        return rejected(fields, "Architecture element no longer exists.");
      }
      const assigned = new Set(readCanvasWorkspace(project).groups
        .filter(({ lens }) => lens === "system")
        .flatMap(({ memberKeys }) => memberKeys));
      const assignedCount = group.memberKeys.filter((key) => assigned.has(key)).length;
      if (assignedCount > 0) {
        return rejected(fields, `${assignedCount} architecture element${assignedCount === 1 ? "" : "s"} already belong${assignedCount === 1 ? "s" : ""} to another visual group.`);
      }
      const lockedCount = lockCount(project, group.memberKeys);
      if (lockedCount > 0) return rejected(fields, unlockReason(lockedCount, "changing visual-group membership"));
      return ready(fields, "Create visual group", { kind: "group", id: group.id });
    }
    case "group.rename":
      if (!systemVisualGroup(project, command.id)) return rejected(fields, "System visual group no longer exists.");
      if (!command.name) return rejected(fields, "Visual group name is required.");
      return ready(fields, "Rename visual group", { kind: "group", id: command.id });
    case "group.remove": {
      const group = systemVisualGroup(project, command.id);
      if (!group) return rejected(fields, "System visual group no longer exists.");
      const lockedCount = lockCount(project, group.memberKeys);
      if (lockedCount > 0) return rejected(fields, unlockReason(lockedCount, "changing visual-group membership"));
      return ready(fields, "Remove visual group", null);
    }
    case "group.collapse":
      if (!systemVisualGroup(project, command.id)) return rejected(fields, "System visual group no longer exists.");
      return ready(fields, command.collapsed ? "Collapse visual group" : "Expand visual group", { kind: "group", id: command.id });
    case "position.lock": {
      if (command.keys.length === 0) return rejected(fields, "Select at least one canvas object to change position locks.");
      const lockableKeys = systemGeometryKeys(project);
      readCanvasWorkspace(project).groups
        .filter((group) => group.lens === "system")
        .forEach((group) => group.memberKeys.forEach((key) => lockableKeys.add(key)));
      if (command.keys.some((key) => !lockableKeys.has(key))) {
        return rejected(fields, "Lock target no longer exists or has no System geometry.");
      }
      return ready(fields, command.locked ? "Lock positions" : "Unlock positions", null);
    }
    default:
      return assertNever(command);
  }
}

function upsertById<T extends { id: string }>(entries: T[], value: T): void {
  const index = entries.findIndex(({ id }) => id === value.id);
  if (index < 0) entries.push(value);
  else entries[index] = value;
}

function geometryEntries(command: Extract<SystemCanvasCommand,
  { kind: "element.upsert" | "boundary.add" | "boundary.replace-all" | "elements.move" }>): Record<string, CanvasPosition | TrustBoundaryRegion> {
  switch (command.kind) {
    case "element.upsert":
      return command.element.position ? { [`architectureElement:${command.element.id}`]: command.element.position } : {};
    case "boundary.add":
      return { [`trustBoundary:${command.boundary.id}`]: command.boundary };
    case "boundary.replace-all":
      return Object.fromEntries(command.boundaries.map((boundary) => [`trustBoundary:${boundary.id}`, boundary]));
    case "elements.move":
      return Object.fromEntries(Object.entries(command.positions).map(([id, position]) => [`architectureElement:${id}`, position]));
    default:
      return assertNever(command);
  }
}

function announcement(command: SystemCanvasCommand, label: string): string {
  switch (command.kind) {
    case "element.upsert":
      return label.startsWith("Add") ? "Architecture element added" : "Architecture element updated";
    case "flow.upsert":
      return label.startsWith("Add") ? "Data flow added" : "Data flow updated";
    case "boundary.add":
      return "Trust boundary added";
    case "boundary.rename":
      return "Trust boundary renamed";
    case "boundary.replace-all":
      return label.startsWith("Add") ? "Trust boundary added" : "Trust boundary geometry updated";
    case "elements.move":
      return Object.keys(command.positions).length === 1 ? "Architecture element moved" : "Architecture elements moved";
    case "selection.remove":
    case "selection.paste":
      throw new Error(`Staged System canvas command was prepared: ${command.kind}`);
    case "group.create":
      return "Visual group created";
    case "group.rename":
      return "Visual group renamed";
    case "group.remove":
      return "Visual group removed";
    case "group.collapse":
      return command.collapsed ? "Visual group collapsed" : "Visual group expanded";
    case "position.lock":
      return command.locked ? "Positions locked" : "Positions unlocked";
    default:
      return assertNever(command);
  }
}

export function executeSystemCanvasCommand(
  project: Project,
  input: SystemCanvasCommand,
  acceptedImpactKey?: string,
): CanvasCommandExecution {
  const plan = prepareSystemCanvasCommand(project, input);
  if (plan.status === "rejected") return plan;
  if (plan.command.kind === "selection.remove") {
    if (plan.status === "confirmation" && acceptedImpactKey !== plan.impactKey) return plan;
    if (plan.status === "ready" && acceptedImpactKey !== undefined) {
      const currentImpact = removalImpact(project, plan.command.refs);
      const currentImpactKey = impactKey(currentImpact);
      if (acceptedImpactKey !== currentImpactKey) {
        return {
          ...plan,
          status: "confirmation",
          impact: currentImpact,
          impactKey: currentImpactKey,
        };
      }
    }
  } else if (plan.status !== "ready") {
    return plan;
  }

  const next = structuredClone(project);
  const command = plan.command;

  switch (command.kind) {
    case "element.upsert":
      next.architecture ??= { elements: [], flows: [] };
      upsertById(next.architecture.elements, command.element);
      writeSystemLayout(next, geometryEntries(command));
      break;
    case "flow.upsert":
      next.architecture ??= { elements: [], flows: [] };
      upsertById(next.architecture.flows, command.flow);
      break;
    case "boundary.add":
      next.architecture ??= { elements: [], flows: [] };
      next.architecture.boundaries ??= [];
      next.architecture.boundaries.push(command.boundary);
      writeSystemLayout(next, geometryEntries(command));
      break;
    case "boundary.rename": {
      next.architecture ??= { elements: [], flows: [] };
      const boundary = next.architecture.boundaries?.find(({ id }) => id === command.id);
      if (boundary) boundary.name = command.name;
      break;
    }
    case "boundary.replace-all":
      next.architecture ??= { elements: [], flows: [] };
      next.architecture.boundaries = command.boundaries;
      writeSystemLayout(next, geometryEntries(command));
      break;
    case "elements.move":
      next.architecture ??= { elements: [], flows: [] };
      writeSystemLayout(next, geometryEntries(command));
      break;
    case "selection.remove":
      applySafeRemoval(next, command.refs);
      return {
        status: "applied",
        project: next,
        label: plan.label,
        nextSelection: plan.nextSelection,
        announcement: `${command.refs.length} canvas object${command.refs.length === 1 ? "" : "s"} removed`,
      };
    case "selection.paste": {
      next.architecture ??= { elements: [], flows: [] };
      next.architecture.elements.push(...command.payload.elements);
      next.architecture.flows.push(...command.payload.flows);
      writeSystemLayout(next, Object.fromEntries(Object.entries(command.payload.positions)
        .map(([id, position]) => [`architectureElement:${id}`, position])));
      synchronizeSystemTrustMembership(next);
      const pastedCount = command.payload.elements.length + command.payload.flows.length;
      return {
        status: "applied",
        project: next,
        label: "Paste canvas objects",
        nextSelection: plan.nextSelection,
        announcement: `${pastedCount} canvas object${pastedCount === 1 ? "" : "s"} pasted`,
      };
    }
    case "group.create":
      ensureCanvasWorkspace(next).groups.push({ ...command.group, memberKeys: [...command.group.memberKeys] });
      break;
    case "group.rename": {
      const group = ensureCanvasWorkspace(next).groups.find(({ id, lens }) => id === command.id && lens === "system");
      if (group) group.name = command.name;
      break;
    }
    case "group.remove": {
      const workspace = ensureCanvasWorkspace(next);
      workspace.groups = workspace.groups.filter(({ id, lens }) => id !== command.id || lens !== "system");
      workspace.collapsedGroupIds = workspace.collapsedGroupIds.filter((id) => id !== command.id);
      break;
    }
    case "group.collapse": {
      const workspace = ensureCanvasWorkspace(next);
      workspace.collapsedGroupIds = command.collapsed
        ? [...new Set([...workspace.collapsedGroupIds, command.id])]
        : workspace.collapsedGroupIds.filter((id) => id !== command.id);
      break;
    }
    case "position.lock": {
      const workspace = ensureCanvasWorkspace(next);
      const keys = new Set(workspace.lockedObjectKeys);
      command.keys.forEach((key) => command.locked ? keys.add(key) : keys.delete(key));
      workspace.lockedObjectKeys = [...keys].sort();
      break;
    }
    default:
      return assertNever(command);
  }

  if (systemCommandSynchronizesTrust(command)) {
    synchronizeSystemTrustMembership(next);
  }
  return {
    status: "applied",
    project: next,
    label: plan.label,
    nextSelection: plan.nextSelection,
    announcement: announcement(command, plan.label),
  };
}
