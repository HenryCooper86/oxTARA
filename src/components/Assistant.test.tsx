// AssistantMessageLog -- the assistant's streaming transcript region (Task 8,
// Spec §4.5). `Assistant` itself reads `useApp()`, and this repo's
// node-environment vitest config can't mount AppProvider through a real DOM
// (see store.test.ts's harness() comment), so this exercises the exported
// live-region wrapper directly instead.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantMessageLog } from "./Assistant";

describe("AssistantMessageLog", () => {
  it("is aria-live=\"polite\"", () => {
    const markup = renderToStaticMarkup(<AssistantMessageLog>hello</AssistantMessageLog>);
    expect(markup).toContain('aria-live="polite"');
  });

  // The regression this pins: a live region only announces changes to
  // content already in the DOM. If the assistant-msgs div itself were only
  // mounted once the first message existed (e.g. `messages.length > 0 &&
  // <div aria-live...>`), the region and its first announcement would land
  // in the same commit, and many screen readers announce nothing for that
  // first message. Rendering with no children at all must still produce the
  // aria-live div.
  it("renders the aria-live div even with no messages", () => {
    const markup = renderToStaticMarkup(<AssistantMessageLog />);
    expect(markup).toBe('<div class="assistant-msgs" aria-live="polite"></div>');
  });
});
