// CommandPalette -- the ⌘K body OverlayHost mounts when `overlay === "palette"`.
// Deliberately takes `commands` as a plain prop rather than calling `useApp()`
// itself: every other component test in this repo avoids mounting AppProvider
// entirely (see store.test.ts's header comment -- there is no DOM under
// vitest's "node" environment to mount a real React tree against), so keeping
// this presentational lets commands.test.ts render it with `renderToStaticMarkup`
// against a plain `Command[]` fixture, no context provider required.
//
// Renders via `OverlayListbox` (listbox.tsx) -- the ARIA "editable combobox
// with list autocomplete" shell, keyboard navigation and selection guard are
// all shared with GlobalSearch.tsx there now, generic over the option's item
// type. This file keeps only what's genuinely Command-specific: `optionId`'s
// format, the disabled check, and the query -> ranked-items pipeline
// (`fuzzyRank` against `command.label`, unchanged).
//
// `rankedGroups`/`nextActiveId`/`activeCommand`/`runIfEnabled` below are kept
// as this file's own exported, Command-typed wrappers around listbox.tsx's
// generic versions -- commands.test.ts calls all four with these exact
// signatures (3 or 2 args, `Group` shaped `{ name, commands }`), and
// commands.test.ts is outside this fix round's file list, so those call
// shapes can't change.
import { useMemo, useState } from "react";
import type { Command } from "../../lib/commands";
import { fuzzyRank } from "../../lib/fuzzy";
import { activeItem, groupItems, nextActiveId as listboxNextActiveId, OverlayListbox, selectItem } from "./listbox";

export const optionId = (command: Command) => `command-palette-option-${command.id}`;
const isDisabled = (command: Command) => command.enabled ? !command.enabled() : false;

export interface Group { name: string; commands: Command[] }

const commandSearchText = (command: Command) => `${command.label} ${command.searchTerms ?? ""}`;

/** The palette's query -> visible-groups pipeline as a standalone,
 *  directly-testable composition: filter+rank by `query` via `fuzzyRank`,
 *  then bucket the survivors by group via listbox.tsx's `groupItems`. A
 *  query that matches nothing in a group must make that group (and its
 *  options) disappear from the result entirely, not just fail to reorder
 *  it -- mutation testing found a version of this composition that
 *  silently ignored `query` and returned every command, ranked or not.
 *
 *  NOT the live path the component below actually renders through --
 *  `CommandPalette` calls `fuzzyRank` itself and hands the ranked, flat
 *  list to `OverlayListbox`, which groups internally (via this same
 *  `groupItems`, so the composition and its coverage are still real, just
 *  reached one step indirectly). This export exists so `commands.test.ts`
 *  (outside this round's file list) can keep pinning the ranking+grouping
 *  composition by its original name and shape; a later reader should not
 *  assume calling `rankedGroups` is what renders the palette. */
export function rankedGroups(query: string, commands: Command[]): Group[] {
  const ranked = fuzzyRank(query, commands, commandSearchText);
  return groupItems(ranked, (c) => ({ key: c.group, label: c.group }))
    .map((group) => ({ name: group.label, commands: group.items }));
}

export function nextActiveId(navigable: Command[], activeId: string | null, delta: 1 | -1): string | null {
  return listboxNextActiveId(navigable, activeId, delta, optionId);
}

/** The command `activeId` currently points at, or undefined. Deliberately
 *  searches only `navigable` (not the full, unfiltered group list) -- a
 *  disabled command can never be "found" here even if something upstream
 *  handed this function a stale id that happens to match one, which is what
 *  keeps Enter from ever running a disabled command no matter how it's
 *  reached. */
export function activeCommand(navigable: Command[], activeId: string | null): Command | undefined {
  return activeItem(navigable, activeId, optionId);
}

/** Runs `command` and closes the palette, unless `command` is disabled --
 *  the one guard standing between "the user pressed Enter or clicked" and
 *  actually calling `command.run()`. Delegates to listbox.tsx's generic
 *  `selectItem`, which is what's actually mutation-tested now (see its own
 *  docstring); kept here under its original name and 2-arg shape since
 *  commands.test.ts calls it that way. */
export function runIfEnabled(command: Command, onClose: () => void): void {
  selectItem(command, (c) => c.run(), onClose, isDisabled);
}

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const ranked = useMemo(() => fuzzyRank(query, commands, commandSearchText), [query, commands]);

  return (
    <OverlayListbox
      items={ranked}
      query={query}
      onQueryChange={setQuery}
      placeholder="Type a command…"
      listboxId="command-palette-listbox"
      listboxLabel="Commands"
      emptyMessage="No matching commands"
      idOf={optionId}
      groupOf={(command) => ({ key: command.group, label: command.group })}
      isDisabled={isDisabled}
      onSelect={(command) => command.run()}
      onClose={onClose}
      optionClassName={() => "cmdpal-option"}
      renderOption={(command) => <span className="cmdpal-option-label">{command.label}</span>}
    />
  );
}
