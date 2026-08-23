// ShortcutSheet -- the `?` body OverlayHost mounts when `overlay ===
// "shortcuts"` (spec §4.4: "A shortcuts sheet is reachable from the palette
// and Settings"). Unlike CommandPalette.tsx/GlobalSearch.tsx, this is a
// static reference list, not a searchable/selectable combobox -- there is
// nothing to type, filter or navigate with arrow keys, so it deliberately
// does NOT reuse listbox.tsx's OverlayListbox (that shell exists for the
// ARIA "editable combobox with list autocomplete" pattern specifically;
// forcing a plain list into it would add a query input and
// aria-activedescendant machinery this content has no use for). A heading
// per group plus a definition-style list is the whole of it.
//
// Takes `platform` as a plain prop rather than calling detectPlatform()
// itself, the same reason CommandPalette/GlobalSearch take their data as
// props: it keeps this presentational, so commands.test.ts-style tests can
// render it with `renderToStaticMarkup` and pin the result for both
// platforms without depending on a real `navigator` global (there isn't one
// under vitest's "node" environment).
import { SHORTCUTS } from "../../lib/shortcuts";
import type { Platform } from "../../lib/shortcuts";

type ShortcutEntry = (typeof SHORTCUTS)[number];

export interface ShortcutGroup { name: string; shortcuts: ShortcutEntry[] }

/**
 * Buckets `shortcuts` by `group`, preserving both the given order and each
 * entry's position within its group -- a group's position in the output is
 * its first entry's position, mirroring CommandPalette.tsx's `groupRanked`/
 * listbox.tsx's `groupItems`. `SHORTCUTS` itself already lists every group's
 * entries contiguously (see shortcuts.ts's `DEFS`), so in practice this
 * never needs to merge two separated runs of the same group back together
 * -- but a naive "new group object per differently-adjacent run" version
 * would still pass every test built only from that already-contiguous
 * input, which is exactly why the "same key reuses the same group" case is
 * pinned directly in ShortcutSheet.test.tsx rather than left implicit.
 */
export function groupShortcuts(shortcuts: ShortcutEntry[]): ShortcutGroup[] {
  const groups: ShortcutGroup[] = [];
  const byName = new Map<string, ShortcutGroup>();
  for (const shortcut of shortcuts) {
    let group = byName.get(shortcut.group);
    if (!group) {
      group = { name: shortcut.group, shortcuts: [] };
      byName.set(shortcut.group, group);
      groups.push(group);
    }
    group.shortcuts.push(shortcut);
  }
  return groups;
}

/**
 * `SHORTCUTS`' `keys` field is always written mac-style ("⌘K", "⌘⇧Z") --
 * see shortcuts.ts's own header comment: "consuming UI (the shortcut sheet,
 * Task 7) substitutes per-platform for display." This is that substitution:
 * unchanged on mac, and "⌘" -> "Ctrl+"/"⌘⇧" -> "Ctrl+Shift+" elsewhere. Every
 * entry that isn't bare "?" starts with "⌘" (see DEFS), so the two branches
 * below cover every case matchShortcut itself recognizes; a key string this
 * can't translate is returned unchanged rather than mangled.
 */
export function displayKeys(keys: string, platform: Platform): string {
  if (platform === "mac" || !keys.startsWith("⌘")) return keys;
  const rest = keys.slice(1);
  return rest.startsWith("⇧") ? `Ctrl+Shift+${rest.slice(1)}` : `Ctrl+${rest}`;
}

export function ShortcutSheet({ platform }: { platform: Platform }) {
  const groups = groupShortcuts(SHORTCUTS);
  return (
    <div className="shortcut-sheet">
      <div className="shortcut-sheet-head">
        {/* The dialog's own accessible name already comes from OverlayHost's
            aria-label="Keyboard shortcuts" on the wrapping role="dialog" --
            this heading is the sighted-user visual title, not a second
            accessible-name source. */}
        <h2 className="overlay-panel-title">Keyboard shortcuts</h2>
        <p className="overlay-panel-hint">Esc closes this, or any other overlay.</p>
      </div>
      <div className="shortcut-sheet-body">
        {groups.map((group) => (
          <section className="shortcut-sheet-group" key={group.name}>
            <h3 className="shortcut-sheet-group-label">{group.name}</h3>
            <ul className="shortcut-sheet-list">
              {group.shortcuts.map((shortcut) => (
                <li className="shortcut-sheet-row" key={shortcut.id}>
                  <span className="shortcut-sheet-label">{shortcut.label}</span>
                  <kbd className="shortcut-sheet-keys">{displayKeys(shortcut.keys, platform)}</kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
