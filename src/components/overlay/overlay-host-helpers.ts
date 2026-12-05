// Constants and escape handler for OverlayHost
import type { OverlayId } from "../../lib/store-context";

export const OVERLAY_TITLES: Record<OverlayId, string> = {
  palette: "Command palette",
  search: "Search this project",
  shortcuts: "Keyboard shortcuts",
};

export function overlayEscape(
  event: { key: string; preventDefault(): void; stopImmediatePropagation(): void },
  overlay: OverlayId | null,
  closeOverlay: () => void,
): void {
  if (event.key !== "Escape" || !overlay) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  closeOverlay();
}
