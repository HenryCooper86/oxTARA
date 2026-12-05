// Pure modal-props helper for ControlsRegister
import type { ControlsRow } from "../../lib/controls-register";

export function evidenceModalProps(row: ControlsRow): { title: string; initialControlIds: string[]; lockedControlIds: string[] } {
  return { title: `Record evidence for ${row.ref} ${row.title}`, initialControlIds: [row.id], lockedControlIds: [row.id] };
}
