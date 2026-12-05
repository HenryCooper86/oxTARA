// Pure helpers for CommandPalette
import type { Command } from "../../lib/commands";
import { fuzzyRank } from "../../lib/fuzzy";
import { activeItem, groupItems, nextActiveId as listboxNextActiveId, selectItem } from "./listbox-helpers";

export const optionId = (command: Command) => `command-palette-option-${command.id}`;
export const isDisabled = (command: Command) => command.enabled ? !command.enabled() : false;

export interface Group { name: string; commands: Command[] }

export const commandSearchText = (command: Command) => `${command.label} ${command.searchTerms ?? ""}`;

export function rankedGroups(query: string, commands: Command[]): Group[] {
  const ranked = fuzzyRank(query, commands, commandSearchText);
  return groupItems(ranked, (c) => ({ key: c.group, label: c.group }))
    .map((group) => ({ name: group.label, commands: group.items }));
}

export function nextActiveId(navigable: Command[], activeId: string | null, delta: 1 | -1): string | null {
  return listboxNextActiveId(navigable, activeId, delta, optionId);
}

export function activeCommand(navigable: Command[], activeId: string | null): Command | undefined {
  return activeItem(navigable, activeId, optionId);
}

export function runIfEnabled(command: Command, onClose: () => void): void {
  selectItem(command, (c) => c.run(), onClose, isDisabled);
}
