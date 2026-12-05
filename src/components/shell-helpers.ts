// Pure navigation icon, roving-index, and global shortcut helpers for Shell
import { runShortcut, shouldSkipForTextEntry, type AppContext } from "../lib/commands";
import { matchShortcut, type Platform, type ShortcutId } from "../lib/shortcuts";
import type { View } from "../lib/store-context";

export type NavIconId =
  | "home"
  | "analysis"
  | "canvas"
  | "safety"
  | "assurance"
  | "governance"
  | "product-assurance"
  | "guidance"
  | "reports"
  | "settings";

const NAV_ICON_ID: Record<View, NavIconId> = {
  dashboard: "home",
  tara: "analysis",
  architecture: "canvas",
  safety: "safety",
  assurance: "assurance",
  governance: "governance",
  continuousAssurance: "product-assurance",
  library: "guidance",
  reports: "reports",
  settings: "settings",
};

export function navIconId(view: View): NavIconId {
  return NAV_ICON_ID[view];
}

export function nextNavIndex(disabled: readonly boolean[], current: number, delta: 1 | -1): number {
  const n = disabled.length;
  if (n === 0) return current;
  let index = current;
  for (let step = 0; step < n; step++) {
    index = (index + delta + n) % n;
    if (!disabled[index]) return index;
  }
  return current;
}

/** The real global shortcut pipeline used by Shell's document listener. */
export function dispatchShellShortcut(
  event: KeyboardEvent,
  platform: Platform,
  app: AppContext,
): ShortcutId | undefined {
  const id = matchShortcut(event, platform);
  if (!id || shouldSkipForTextEntry(id, event.target)) return undefined;
  event.preventDefault();
  runShortcut(id, app);
  return id;
}
