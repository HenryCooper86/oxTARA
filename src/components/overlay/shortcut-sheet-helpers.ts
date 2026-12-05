// Pure grouping and platform key-display helpers for ShortcutSheet
import type { Platform, SHORTCUTS } from "../../lib/shortcuts";
import { groupItems } from "./listbox-helpers";

type ShortcutEntry = (typeof SHORTCUTS)[number];

export interface ShortcutGroup { name: string; shortcuts: ShortcutEntry[] }

export function groupShortcuts(shortcuts: ShortcutEntry[]): ShortcutGroup[] {
  return groupItems(shortcuts, (shortcut) => ({ key: shortcut.group, label: shortcut.group })).map(
    (group) => ({ name: group.label, shortcuts: group.items }),
  );
}

export function displayKeys(keys: string, platform: Platform): string {
  if (platform === "mac" || !keys.startsWith("⌘")) return keys;
  const rest = keys.slice(1);
  return rest.startsWith("⇧") ? `Ctrl+Shift+${rest.slice(1)}` : `Ctrl+${rest}`;
}
