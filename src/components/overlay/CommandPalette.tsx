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
const optionId = (command: Command) => `command-palette-option-${command.id}`;
const isDisabled = (command: Command) => command.enabled ? !command.enabled() : false;

interface Group { name: string; commands: Command[] }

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

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [rawActiveId, setRawActiveId] = useState<string | null>(null);

  const groups = useMemo(() => groupRanked(fuzzyRank(query, commands, (c) => c.label)), [query, commands]);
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

  const runCommand = (command: Command) => {
    if (isDisabled(command)) return;
    command.run();
    onClose();
  };

  const moveActive = (delta: 1 | -1) => {
    if (navigable.length === 0) return;
    const currentIndex = navigable.findIndex((c) => optionId(c) === activeId);
    const nextIndex = (currentIndex + delta + navigable.length) % navigable.length;
    setRawActiveId(optionId(navigable[nextIndex]));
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
      const active = navigable.find((c) => optionId(c) === activeId);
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
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          autoFocus
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="cmdpal-list" id={LISTBOX_ID} role="listbox" aria-label="Commands">
        {groups.length === 0 && <div className="cmdpal-empty">No matching commands</div>}
        {groups.map((group) => (
          <div className="cmdpal-group" key={group.name}>
            <div className="cmdpal-group-label">{group.name}</div>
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
    </div>
  );
}
