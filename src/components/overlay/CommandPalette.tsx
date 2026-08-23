// CommandPalette -- the ⌘K body OverlayHost mounts when `overlay === "palette"`.
// Deliberately takes `commands` as a plain prop rather than calling `useApp()`
// itself: every other component test in this repo avoids mounting AppProvider
// entirely (see store.test.ts's header comment -- there is no DOM under
// vitest's "node" environment to mount a real React tree against), so keeping
// this presentational lets commands.test.ts render it with `renderToStaticMarkup`
// against a plain `Command[]` fixture, no context provider required.
//
// Accessibility pattern: an ARIA 1.2 "editable combobox with list autocomplete".
// Focus never leaves the input -- keyboard selection moves `aria-activedescendant`
// to point at the active option's id instead of moving DOM focus, which is what
// lets the user keep typing while navigating results. That means every option
// needs a real, stable, unique id for the input to point at (derived from the
// command's own `id`, which baseCommands already guarantees is unique) and the
// active one needs both `aria-selected` and to be scrolled into view by hand --
// nothing does that for free when focus itself never moves there.
import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Command } from "../../lib/commands";
import { fuzzyRank } from "../../lib/fuzzy";
import { IconSearch } from "../icons";

const LISTBOX_ID = "command-palette-listbox";
export const optionId = (command: Command) => `command-palette-option-${command.id}`;
const isDisabled = (command: Command) => command.enabled ? !command.enabled() : false;

export interface Group { name: string; commands: Command[] }

/** Buckets `ranked` by `group`, preserving both fuzzyRank's best-first order
 *  and each command's original position within its group. A group's position
 *  in the output is its best-ranked command's position -- so an empty query
 *  (fuzzyRank returns everything, unchanged, in order) reproduces baseCommands'
 *  own construction order exactly, and a query that matches only deep in one
 *  group still surfaces that group first. */
function groupRanked(ranked: Command[]): Group[] {
  const groups: Group[] = [];
  const byName = new Map<string, Group>();
  for (const command of ranked) {
    let group = byName.get(command.group);
    if (!group) {
      group = { name: command.group, commands: [] };
      byName.set(command.group, group);
      groups.push(group);
    }
    group.commands.push(command);
  }
  return groups;
}

/** The palette's full query -> visible-groups pipeline, in one place so it
 *  can be pinned by a direct test: filter+rank by `query` via `fuzzyRank`,
 *  then bucket the survivors by group via `groupRanked`. A query that
 *  matches nothing in a group must make that group (and its options)
 *  disappear from the result entirely, not just fail to reorder it --
 *  mutation testing found a version of this composition that silently
 *  ignored `query` and returned every command, ranked or not. */
export function rankedGroups(query: string, commands: Command[]): Group[] {
  return groupRanked(fuzzyRank(query, commands, (c) => c.label));
}

/** Steps `activeId` by `delta` within `navigable` (already filtered to
 *  enabled commands), wrapping around both ends. Returns null when
 *  `navigable` is empty. Pulled out of the `moveActive` closure so the
 *  wraparound arithmetic -- `(currentIndex + delta + navigable.length) %
 *  navigable.length` -- is directly testable; mutation testing found that
 *  dropping the `+ navigable.length` term (which keeps the left operand
 *  non-negative before `%`) passed the whole suite unnoticed, since nothing
 *  exercised `moveActive` itself (there's no DOM under vitest to dispatch a
 *  real ArrowUp/ArrowDown against). */
export function nextActiveId(navigable: Command[], activeId: string | null, delta: 1 | -1): string | null {
  if (navigable.length === 0) return null;
  const currentIndex = navigable.findIndex((c) => optionId(c) === activeId);
  const nextIndex = (currentIndex + delta + navigable.length) % navigable.length;
  return optionId(navigable[nextIndex]);
}

/** The command `activeId` currently points at, or undefined. Deliberately
 *  searches only `navigable` (not the full, unfiltered group list) -- a
 *  disabled command can never be "found" here even if something upstream
 *  handed this function a stale id that happens to match one, which is what
 *  keeps Enter from ever running a disabled command no matter how it's
 *  reached. */
export function activeCommand(navigable: Command[], activeId: string | null): Command | undefined {
  return navigable.find((c) => optionId(c) === activeId);
}

/** Runs `command` and closes the palette, unless `command` is disabled --
 *  the one guard standing between "the user pressed Enter or clicked" and
 *  actually calling `command.run()`. Extracted so this guard is directly
 *  testable: mutation testing found that deleting the `isDisabled` check
 *  here specifically (as opposed to `isDisabled` itself, which rendering
 *  tests already cover) passed the whole suite. */
export function runIfEnabled(command: Command, onClose: () => void): void {
  if (isDisabled(command)) return;
  command.run();
  onClose();
}

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [rawActiveId, setRawActiveId] = useState<string | null>(null);

  const groups = useMemo(() => rankedGroups(query, commands), [query, commands]);
  const navigable = useMemo(
    () => groups.flatMap((group) => group.commands).filter((c) => !isDisabled(c)),
    [groups],
  );

  // The option `rawActiveId` points at may have scrolled out of the filtered
  // or re-ranked list (a keystroke changed `query`, a mutation elsewhere
  // disabled it, ...); fall back to the first navigable option rather than
  // pointing `aria-activedescendant` at an id that no longer exists.
  const activeId = navigable.some((c) => optionId(c) === rawActiveId)
    ? rawActiveId
    : (navigable[0] ? optionId(navigable[0]) : null);

  useEffect(() => {
    if (!activeId || typeof document === "undefined") return;
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const runCommand = (command: Command) => runIfEnabled(command, onClose);

  const moveActive = (delta: 1 | -1) => {
    const next = nextActiveId(navigable, activeId, delta);
    if (next) setRawActiveId(next);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // Esc is handled by OverlayHost's single document-level listener --
    // deliberately not touched here, and this handler never stops it from
    // bubbling there.
    if (event.key === "ArrowDown") {
      event.preventDefault(); // must not also move the text caret
      moveActive(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const active = activeCommand(navigable, activeId);
      if (active) runCommand(active);
    }
  };

  return (
    <div className="cmdpal">
      <div className="cmdpal-input-row">
        <IconSearch size={16} className="cmdpal-input-icon" />
        <input
          className="cmdpal-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={LISTBOX_ID}
          aria-autocomplete="list"
          aria-activedescendant={activeId ?? undefined}
          placeholder="Type a command…"
          value={query}
          onChange={(event) => {
            // Reset to the top result on every keystroke, the way every
            // mainstream palette does -- without this, an option the user
            // arrowed down to before typing more stays "active" even after
            // it re-ranks far from the top (or scrolls out of view), so
            // Enter can run a command well below what's on screen.
            setQuery(event.target.value);
            setRawActiveId(null);
          }}
          onKeyDown={onKeyDown}
          autoFocus
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      {/* role="listbox" owns only role="group"/role="option" per WAI-ARIA
          1.2 -- a roleless div and a bare informational row both broke that
          previously. The empty-results message is a sibling of this element,
          not a child of it (see below): with zero groups, this listbox
          simply renders with zero owned elements, which is itself a valid,
          strictly conforming empty listbox -- there's no third role (like
          role="status") that's a permitted listbox child to smuggle it in
          as instead. */}
      <div className="cmdpal-list" id={LISTBOX_ID} role="listbox" aria-label="Commands">
        {groups.map((group) => (
          // role="group" + aria-label: WAI-ARIA 1.2 requires listbox's owned
          // elements to be option, or group-containing-option -- a roleless
          // div here broke that, and meant the category name was announced
          // as loose text rather than as these options' group name.
          <div className="cmdpal-group" role="group" aria-label={group.name} key={group.name}>
            {/* aria-hidden: the group's accessible name now comes from
                aria-label above; this stays as the sighted-user visual label
                only, so it isn't announced a second time as loose text. */}
            <div className="cmdpal-group-label" aria-hidden="true">{group.name}</div>
            {group.commands.map((command) => {
              const disabled = isDisabled(command);
              const id = optionId(command);
              return (
                <div
                  key={command.id}
                  id={id}
                  role="option"
                  aria-selected={id === activeId}
                  aria-disabled={disabled}
                  className={`cmdpal-option${id === activeId ? " active" : ""}${disabled ? " disabled" : ""}`}
                  onClick={() => runCommand(command)}
                  onMouseEnter={() => { if (!disabled) setRawActiveId(id); }}
                >
                  <span className="cmdpal-option-label">{command.label}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {/* role="status": a live region, so assistive tech announces the
          result count changing without the message needing focus -- and,
          being a sibling of the listbox rather than a child, it doesn't
          need to smuggle a third role into listbox's owned-element set. */}
      {groups.length === 0 && <div className="cmdpal-empty" role="status">No matching commands</div>}
    </div>
  );
}
