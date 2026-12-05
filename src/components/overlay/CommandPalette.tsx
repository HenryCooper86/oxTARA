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
import { OverlayListbox } from "./listbox";
import { commandSearchText, isDisabled, optionId } from "./command-palette-helpers";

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
