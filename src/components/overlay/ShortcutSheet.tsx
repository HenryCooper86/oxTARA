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
import { groupItems } from "./listbox";

type ShortcutEntry = (typeof SHORTCUTS)[number];

export interface ShortcutGroup { name: string; shortcuts: ShortcutEntry[] }

/**
 * Buckets `shortcuts` by `group`, preserving both the given order and each
 * entry's position within its group -- a group's position in the output is
 * its first entry's position.
 *
 * Task 7 review (I2): this used to be a third, hand-copied implementation of
 * exactly the same bucketing algorithm as CommandPalette.tsx's own grouping
 * and listbox.tsx's `groupItems` (same `Map`-keyed reuse, same
 * order-preservation contract, differing only in field names) -- including a
 * duplicate of `groupItems`' own "reuses the same group for a repeated key"
 * test. It now delegates to `groupItems` directly and only renames the
 * result's fields (`key`/`label`/`items` -> `name`/`shortcuts`) for this
 * file's own vocabulary, so the group-reuse guarantee is inherited from
 * `groupItems`' own tested behavior (listbox.test.tsx) rather than
 * reasserted a second time. The static-list-not-a-combobox reasoning in this
 * file's header comment is unaffected: reusing this one pure helper is not
 * the same decision as reusing `OverlayListbox` itself, which this sheet
 * still deliberately does not do.
 */
export function groupShortcuts(shortcuts: ShortcutEntry[]): ShortcutGroup[] {
  return groupItems(shortcuts, (shortcut) => ({ key: shortcut.group, label: shortcut.group })).map(
    (group) => ({ name: group.label, shortcuts: group.items }),
  );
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
    // tabIndex={0} (Task 7 review, I1): OverlayHost's useFocusTrap pins
    // entry focus to .overlay-panel (tabIndex={-1}, overflow: hidden) --
    // this div is the REAL scroll container (.shortcut-sheet is
    // overflow-y: auto in overlay.css), a descendant of the focused panel,
    // so with no focusable content of its own, arrows/PageDown previously
    // had no scrollable ancestor to act on and did nothing. The sheet
    // genuinely overflows .overlay-panel's max-height: 70vh (~695px of
    // content), so at the app's configured minHeight (tauri.conf.json) part
    // of the Workspace group was unreachable by keyboard entirely.
    // FOCUSABLE_SELECTOR (modal.tsx) matches `[tabindex]:not([tabindex="-1"])`,
    // so this becomes useFocusTrap's entry-focus target instead of the
    // panel, and arrows now scroll the element that actually owns the
    // scrollport. There is nothing else to Tab to inside the sheet, so Tab
    // cycling degenerates to "stay put" cleanly (see useFocusTrap's own
    // single-focusable handling).
    <div className="shortcut-sheet" tabIndex={0}>
      <div className="shortcut-sheet-head">
        {/* The dialog's own accessible name already comes from OverlayHost's
            aria-label="Keyboard shortcuts" on the wrapping role="dialog" --
            this heading is the sighted-user visual title, not a second
            accessible-name source. */}
        <h2 className="overlay-panel-title">Keyboard shortcuts</h2>
        <p className="overlay-panel-hint">Esc closes this, or any other overlay. Left/Right focuses a section or Canvas mode tab; Up/Down focuses a Canvas tool tab. Enter/Space opens the focused tab.</p>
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
