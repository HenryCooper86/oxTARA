import { NODE_HEIGHT, NODE_WIDTH, positionsFor } from "./canvas-geometry";
import type { CanvasLayoutRect, CanvasPosition, CanvasVisualGroup, DataFlow, Project } from "./types";
import { readCanvasWorkspace, systemCanvasArchitecture, systemGeometryKeys } from "./tara-canvas-workspace";

export interface ResolvedCanvasGroup extends CanvasVisualGroup {
  memberIds: string[];
  collapsed: boolean;
  expandedRect: CanvasLayoutRect;
  rect: CanvasLayoutRect;
}

export interface ResolvedCanvasGroups {
  groups: ResolvedCanvasGroup[];
  groupById: Map<string, ResolvedCanvasGroup>;
  groupByElementId: Map<string, ResolvedCanvasGroup>;
  hiddenElementIds: Set<string>;
  hiddenFlowIds: Set<string>;
}

export interface ProjectedGroupFlow extends DataFlow {
  sourceGroupId?: string;
  targetGroupId?: string;
  sourcePosition?: CanvasPosition;
  targetPosition?: CanvasPosition;
}

export interface CanvasGroupMoveCommand {
  kind: "elements.move";
  positions: Record<string, CanvasPosition>;
}

const GROUP_PADDING = 24;
const ELEMENT_KEY_PREFIX = "architectureElement:";

export function groupRect(
  memberIds: readonly string[],
  positions: ReadonlyMap<string, CanvasPosition>,
  collapsed = false,
): CanvasLayoutRect | undefined {
  const memberPositions = memberIds.flatMap((id) => {
    const position = positions.get(id);
    return position ? [position] : [];
  });
  if (memberPositions.length === 0) return undefined;

  const left = Math.min(...memberPositions.map(({ x }) => x));
  const top = Math.min(...memberPositions.map(({ y }) => y));
  const right = Math.max(...memberPositions.map(({ x }) => x + NODE_WIDTH));
  const bottom = Math.max(...memberPositions.map(({ y }) => y + NODE_HEIGHT));
  const padded = {
    x: left - GROUP_PADDING,
    y: top - GROUP_PADDING,
    width: right - left + GROUP_PADDING * 2,
    height: bottom - top + GROUP_PADDING * 2,
  };
  return collapsed
    ? { x: padded.x, y: padded.y, width: NODE_WIDTH, height: NODE_HEIGHT }
    : padded;
}

export function resolveCanvasGroups(project: Project): ResolvedCanvasGroups {
  const architecture = systemCanvasArchitecture(project);
  const workspace = readCanvasWorkspace(project);
  const positions = positionsFor(architecture);
  const existingIds = new Set(architecture.elements.map(({ id }) => id));
  const collapsedIds = new Set(workspace.collapsedGroupIds);
  const claimedIds = new Set<string>();
  const groups: ResolvedCanvasGroup[] = [];

  for (const group of workspace.groups) {
    if (group.lens !== "system") continue;
    const memberIds = group.memberKeys.flatMap((key) => {
      if (!key.startsWith(ELEMENT_KEY_PREFIX)) return [];
      const id = key.slice(ELEMENT_KEY_PREFIX.length);
      if (!existingIds.has(id) || claimedIds.has(id)) return [];
      claimedIds.add(id);
      return [id];
    });
    const expandedRect = groupRect(memberIds, positions, false);
    if (!expandedRect) continue;
    const collapsed = collapsedIds.has(group.id);
    const rect = collapsed
      ? { x: expandedRect.x, y: expandedRect.y, width: NODE_WIDTH, height: NODE_HEIGHT }
      : { ...expandedRect };
    groups.push({
      ...group,
      memberKeys: memberIds.map((id) => `${ELEMENT_KEY_PREFIX}${id}`),
      memberIds,
      collapsed,
      expandedRect,
      rect,
    });
  }

  const groupById = new Map(groups.map((group) => [group.id, group]));
  const groupByElementId = new Map<string, ResolvedCanvasGroup>();
  const hiddenElementIds = new Set<string>();
  for (const group of groups) {
    for (const id of group.memberIds) {
      groupByElementId.set(id, group);
      if (group.collapsed) hiddenElementIds.add(id);
    }
  }

  const hiddenFlowIds = new Set<string>();
  for (const flow of architecture.flows) {
    const sourceGroup = groupByElementId.get(flow.sourceId);
    const targetGroup = groupByElementId.get(flow.targetId);
    if (sourceGroup?.collapsed && sourceGroup === targetGroup) hiddenFlowIds.add(flow.id);
  }

  return { groups, groupById, groupByElementId, hiddenElementIds, hiddenFlowIds };
}

function center(rect: CanvasLayoutRect): CanvasPosition {
  return { x: rect.x + (rect.width ?? NODE_WIDTH) / 2, y: rect.y + (rect.height ?? NODE_HEIGHT) / 2 };
}

export function projectFlowThroughGroups(flow: DataFlow, resolved: ResolvedCanvasGroups): ProjectedGroupFlow {
  const sourceGroup = resolved.groupByElementId.get(flow.sourceId);
  const targetGroup = resolved.groupByElementId.get(flow.targetId);
  return {
    ...flow,
    ...(sourceGroup?.collapsed ? { sourceGroupId: sourceGroup.id, sourcePosition: center(sourceGroup.rect) } : {}),
    ...(targetGroup?.collapsed ? { targetGroupId: targetGroup.id, targetPosition: center(targetGroup.rect) } : {}),
  };
}

export function groupMoveCommand(
  project: Project,
  groupId: string,
  delta: CanvasPosition,
): CanvasGroupMoveCommand | undefined {
  const group = resolveCanvasGroups(project).groupById.get(groupId);
  if (!group) return undefined;
  const positions = positionsFor(systemCanvasArchitecture(project));
  return {
    kind: "elements.move",
    positions: Object.fromEntries(group.memberIds.map((id) => {
      const position = positions.get(id)!;
      return [id, { x: position.x + delta.x, y: position.y + delta.y }];
    })),
  };
}

export function lockedSystemKeys(project: Project): Set<string> {
  const existingKeys = systemGeometryKeys(project);
  return new Set(readCanvasWorkspace(project).lockedObjectKeys.filter((key) => existingKeys.has(key)).sort());
}
