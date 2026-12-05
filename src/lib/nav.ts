// Single source of truth for "what workspaces exist, what to call them in
// navigation UI, and which ones need an open project" -- consumed by both
// Shell.tsx (the sidebar) and commands.ts (the command palette's "Go to ..."
// commands). Before this file existed, each kept its own hand-written copy
// of this same data, and they silently diverged: the palette's copy briefly
// wasn't even a copy of Shell's labels at all, it was a copy of a completely
// different label set (App.tsx's error-boundary fallback text), and nobody
// noticed until "risk" stopped finding the Risk evidence workspace --
// fuzzyRank is a strict subsequence matcher, so a wrong label doesn't just
// look a little off, it can make a workspace unreachable by search entirely.
//
// Icons deliberately stay out of this file -- they're a rendering concern
// that belongs to Shell.tsx alone (keyed off `id` there), and src/lib/ must
// not import from src/components/ or src/views/, so this file has no reason
// to import anything React-icon-shaped. Only the data moves.
import type { View } from "./store-context";

export type NavGroup = "primary" | "advanced" | "utility";

export interface NavDescriptor {
  id: View;
  /** What the sidebar and the command palette both call this workspace. */
  label: string;
  /** Professional terms kept searchable when the visible label is shorter. */
  searchTerms: string;
  /** True if this workspace can't be shown/used with no project open. */
  projectRequired: boolean;
  /** Progressive-disclosure group used by the sidebar presentation. */
  group: NavGroup;
}

// `projectRequired` is written on every entry (not left to default via an
// optional field) so each element's inferred literal type carries the same
// shape -- with `NAV` left unannotated (see the comment below the array),
// leaving the field optional would mean only the entries that set it
// `true` actually have it in their own narrow type, and TypeScript would
// refuse `item.projectRequired` on the union for the entries that don't.
export const NAV = [
  { id: "dashboard", label: "Home", searchTerms: "command center", projectRequired: false, group: "primary" },
  { id: "tara", label: "Analysis", searchTerms: "TARA workspace", projectRequired: true, group: "primary" },
  { id: "architecture", label: "TARA Canvas", searchTerms: "architecture data flows system design DFD", projectRequired: true, group: "advanced" },
  { id: "safety", label: "Functional safety", searchTerms: "functional safety HARA", projectRequired: true, group: "advanced" },
  { id: "assurance", label: "Assurance case", searchTerms: "cybersecurity assurance case", projectRequired: true, group: "advanced" },
  { id: "governance", label: "Governance", searchTerms: "enterprise governance", projectRequired: true, group: "advanced" },
  { id: "continuousAssurance", label: "Product assurance", searchTerms: "continuous product assurance", projectRequired: true, group: "advanced" },
  { id: "library", label: "Guidance", searchTerms: "threat intelligence library", projectRequired: false, group: "primary" },
  { id: "reports", label: "Reports", searchTerms: "risk evidence", projectRequired: true, group: "primary" },
  { id: "settings", label: "Settings", searchTerms: "workspace settings", projectRequired: false, group: "utility" },
] as const satisfies readonly NavDescriptor[];

/** Sidebar grouping without disturbing NAV's shortcut-sensitive registry order. */
export function navItemsByGroup(group: NavGroup): readonly NavDescriptor[] {
  return NAV.filter((item) => item.group === group);
}

// A `View` member missing from NAV is a type error here, not a silent gap --
// the same "loud failure" contract as VIEWS's own guard in store.tsx. This
// depends on `NAV` staying unannotated above (`export const NAV = [...] as
// const satisfies ...`, no `: NavDescriptor[]`): an explicit annotation
// would widen `typeof NAV[number]["id"]` to the whole `View` union before
// this line ever runs, making `Exclude<View, View>` trivially `never` no
// matter what's actually in the array -- silently disarming the guard
// instead of tripping it. This check alone also doesn't rule out a
// *duplicate* entry for one view (adding a repeat can't make a real id
// vanish from the union), so nav.test.ts additionally checks NAV and VIEWS
// cover each other 1:1, and with no duplicates, at runtime.
type AllViewsInNav = Exclude<View, typeof NAV[number]["id"]> extends never ? true : never;
const _allViewsInNav: AllViewsInNav = true;
void _allViewsInNav;
