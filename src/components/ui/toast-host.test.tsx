// ToastHost's live region (Task 8, Spec §4.5).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ToastHost } from "./toast-host";
import toastHostSource from "./toast-host.tsx?raw";

describe("ToastHost", () => {
  it("is aria-live=\"polite\" even with no toasts -- the region must exist before content ever appears in it", () => {
    const markup = renderToStaticMarkup(<ToastHost toasts={[]} />);
    expect(markup).toBe('<div class="toast-host" aria-live="polite" aria-atomic="false"></div>');
  });

  it("keeps the same live region as toasts are added, rather than replacing it", () => {
    const markup = renderToStaticMarkup(
      <ToastHost toasts={[{ id: 1, kind: "success", msg: "Settings saved" }]} />,
    );
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("Settings saved");
  });

  it("renders a toast action as a real <button> inside the live region", () => {
    const markup = renderToStaticMarkup(
      <ToastHost toasts={[{ id: 2, kind: "info", msg: "Deleted TS-001", action: { label: "Undo", run: () => {} } }]} />,
    );
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toMatch(/<button type="button" class="toast-action">Undo<\/button>/);
    expect(markup).toContain("Deleted TS-001");
  });

  it("renders plain toasts without a button", () => {
    expect(renderToStaticMarkup(<ToastHost toasts={[{ id: 3, kind: "info", msg: "Saved" }]} />)).not.toContain("<button");
  });

  // Effects and events cannot run under this node environment, so the timing and
  // click wiring are pinned against the source text (same technique as modal.test.tsx).
  it("runs the action then dismisses that toast on click, and pauses its timer while hovered or focused", () => {
    expect(toastHostSource).toMatch(/toast\.action\.run\(\);\s*onDismiss\?\.\(toast\.id\)/);
    expect(toastHostSource).toContain("ACTION_TOAST_MS = 10_000");
    expect(toastHostSource).toMatch(/const paused = hovered \|\| focused;[\s\S]*if \(paused\) return;/);
    expect(toastHostSource).toContain("onMouseEnter");
    expect(toastHostSource).toContain("onFocus");
  });
});
