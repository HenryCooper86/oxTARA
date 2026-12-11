import type { Platform } from "../lib/shortcuts";
import { IconCommand, IconKeyboard, IconSearch } from "./icons";

export function WorkbenchTools({ hasProject, platform, onOpen }: {
  hasProject: boolean;
  platform: Platform;
  onOpen: (overlay: "palette" | "search" | "shortcuts") => void;
}) {
  const modifier = platform === "mac" ? "Meta" : "Control";
  const keyLabel = platform === "mac" ? "⌘" : "Ctrl";
  return (
    <div className="workbench-tools" role="group" aria-label="Workbench tools">
      <button type="button" className="workspace-command" aria-label={`Search commands ${keyLabel} K`} aria-haspopup="dialog"
        aria-keyshortcuts={`${modifier}+k`} title={`Search commands (${keyLabel} K)`} onClick={() => onOpen("palette")}>
        <IconCommand size={15} aria-hidden="true" /><span>Search commands</span>{" "}<kbd aria-hidden="true">{keyLabel} K</kbd>
      </button>
      <button type="button" className="icon-btn" aria-label="Search this project" aria-haspopup="dialog"
        aria-keyshortcuts={`${modifier}+f`} title={hasProject ? `Search this project (${keyLabel} F)` : "Open a project to search"}
        disabled={!hasProject} onClick={() => onOpen("search")}>
        <IconSearch size={16} aria-hidden="true" />
      </button>
      <button type="button" className="icon-btn" aria-label="Keyboard shortcuts" aria-haspopup="dialog"
        aria-keyshortcuts="?" title="Keyboard shortcuts (?)" onClick={() => onOpen("shortcuts")}>
        <IconKeyboard size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
