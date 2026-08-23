// ToastHost's live region (Task 8, Spec §4.5).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ToastHost } from "./toast-host";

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
});
