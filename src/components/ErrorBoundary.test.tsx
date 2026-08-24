import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";
import { Button } from "./ui";

describe("ErrorBoundary", () => {
  it("moves into the error state when a child throws", () => {
    expect(ErrorBoundary.getDerivedStateFromError(new Error("boom"))).toEqual({ failed: true });
  });

  it("renders its children while nothing has thrown", () => {
    const markup = renderToStaticMarkup(
      <ErrorBoundary fallbackLabel="Workspace"><p>fine</p></ErrorBoundary>,
    );
    expect(markup).toContain("fine");
    expect(markup).not.toContain("role=\"alert\"");
  });

  it("names the failed region in the fallback so the user knows what broke", () => {
    const boundary = new ErrorBoundary({ fallbackLabel: "Assurance workspace", children: null });
    boundary.state = { failed: true };
    const markup = renderToStaticMarkup(boundary.render() as React.ReactElement);
    expect(markup).toContain("role=\"alert\"");
    expect(markup).toContain("Assurance workspace");
  });

  // The fallback must not imply the work is gone -- it is still in memory, unsaved.
  it("tells the user their unsaved work may still be recoverable", () => {
    const boundary = new ErrorBoundary({ fallbackLabel: "Workspace", children: null });
    boundary.state = { failed: true };
    expect(renderToStaticMarkup(boundary.render() as React.ReactElement)).toContain("unsaved");
  });

  // C1 (Task 7 review): App.tsx's OverlayShell boundary wraps a subtree
  // that renders nothing in normal document flow, so its fallback needs a
  // fixed, self-positioning wrapper -- every *routed* boundary (App.tsx's
  // Router) sits inside an in-flow, scrollable <main> and must NOT get one,
  // or it would double up with its own ancestor's layout. These two tests
  // pin that branch directly against markup, not against a real layout
  // (there is no DOM/CSS engine under vitest to measure a bounding rect
  // with), the same way the rest of this file already pins markup shape.
  describe("presentation", () => {
    it("renders the alert body with no positioning wrapper when presentation is omitted (the default)", () => {
      const boundary = new ErrorBoundary({ fallbackLabel: "Workspace", children: null });
      boundary.state = { failed: true };
      const markup = renderToStaticMarkup(boundary.render() as React.ReactElement);
      expect(markup).not.toContain("empty-overlay");
    });

    it("renders the alert body with no positioning wrapper for presentation=\"inline\" too", () => {
      const boundary = new ErrorBoundary({ fallbackLabel: "Workspace", children: null, presentation: "inline" });
      boundary.state = { failed: true };
      const markup = renderToStaticMarkup(boundary.render() as React.ReactElement);
      expect(markup).not.toContain("empty-overlay");
    });

    it("wraps the same role=\"alert\" body in .empty-overlay for presentation=\"overlay\"", () => {
      const boundary = new ErrorBoundary({ fallbackLabel: "Command palette", children: null, presentation: "overlay" });
      boundary.state = { failed: true };
      const markup = renderToStaticMarkup(boundary.render() as React.ReactElement);
      // Not just "contains somewhere" -- the alert has to be a descendant of
      // the overlay wrapper, not a sibling that merely also rendered.
      const wrapperStart = markup.indexOf('<div class="empty-overlay">');
      expect(wrapperStart).toBeGreaterThan(-1);
      const alertStart = markup.indexOf('role="alert"');
      expect(alertStart).toBeGreaterThan(wrapperStart);
      expect(markup).toContain("Command palette hit an error");
    });
  });

  // I5 (Phase 4 whole-branch review): the fallback's ONLY affordance provably
  // could not work for the overlay boundary. "Try again" calls reset(), which
  // clears `failed` and re-renders the same children from the same unchanged
  // `app.overlay` -- the same deterministic throw, the same card, forever. ⌘K
  // was dead too (setOverlay with the identical value bails out, so the
  // boundary's key never changes), leaving Escape, which the card never
  // mentioned, as the only real way out. Both pieces of on-screen advice were
  // wrong: trying again looped, and switching views left `app.overlay`
  // untouched.
  describe("dismiss affordance", () => {
    /** The Button element inside the rendered fallback tree -- inspected as a
     *  React element rather than as markup, because what has to be pinned is
     *  which handler the button is wired to, and `renderToStaticMarkup` throws
     *  every handler away. */
    function fallbackButton(boundary: ErrorBoundary): ReactElement {
      boundary.state = { failed: true };
      const found = findButton(boundary.render());
      expect(found).not.toBeNull();
      return found!;
    }

    function findButton(node: ReactNode): ReactElement | null {
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = findButton(child);
          if (found) return found;
        }
        return null;
      }
      if (!isValidElement(node)) return null;
      if (node.type === Button) return node;
      return findButton((node.props as { children?: ReactNode }).children);
    }

    function buttonProps(element: ReactElement): { children?: ReactNode; onClick?: () => void } {
      return element.props as { children?: ReactNode; onClick?: () => void };
    }

    it("offers Try again, wired to its own reset, when no dismiss action is supplied", () => {
      const boundary = new ErrorBoundary({ fallbackLabel: "Assurance workspace", children: null });
      const props = buttonProps(fallbackButton(boundary));
      expect(props.children).toBe("Try again");
      // `reset` is TypeScript-private, which is compile-time only -- at runtime
      // it is an own instance property, so this pins the exact wiring.
      expect(props.onClick).toBe((boundary as unknown as { reset: () => void }).reset);
    });

    // The fix: the button calls the CALLER's dismiss (OverlayShell's
    // closeOverlay), which changes `app.overlay`, which changes the boundary's
    // key, which remounts it clean. That is the one action that reliably clears
    // this failure -- reset() cannot.
    it("offers Close, wired to the supplied dismiss action, when one is given", () => {
      const onDismiss = vi.fn();
      const boundary = new ErrorBoundary({ fallbackLabel: "Search this project", children: null, presentation: "overlay", onDismiss });
      const props = buttonProps(fallbackButton(boundary));
      expect(props.children).toBe("Close");
      expect(props.onClick).toBe(onDismiss);
      expect(props.onClick).not.toBe((boundary as unknown as { reset: () => void }).reset);
    });

    function hint(props: Partial<ConstructorParameters<typeof ErrorBoundary>[0]>): string {
      const boundary = new ErrorBoundary({ fallbackLabel: "Command palette", children: null, ...props });
      boundary.state = { failed: true };
      const markup = renderToStaticMarkup(boundary.render() as ReactElement);
      const start = markup.indexOf('<div class="empty-hint">');
      expect(start).toBeGreaterThan(-1);
      return markup.slice(start, markup.indexOf("</div>", start));
    }

    // The advice on screen has to match the button in front of it. "Try again,
    // or switch views" is right for a routed view (its boundary is keyed on
    // app.view, so navigating away really does remount it) and was flatly wrong
    // for the overlay boundary.
    it("keeps the try-again advice for the boundary that offers Try again", () => {
      const text = hint({});
      expect(text).toContain("try again");
      expect(text).toContain("switch views");
      expect(text).toContain("unsaved");
      expect(text).not.toContain("close this");
    });

    it("advises closing -- not trying again or switching views -- for the boundary that offers Close", () => {
      const text = hint({ onDismiss: () => {}, presentation: "overlay" });
      expect(text).toContain("close this");
      expect(text).toContain("unsaved");
      expect(text).not.toContain("try again");
      expect(text).not.toContain("switch views");
    });
  });

  // I5: componentDidCatch's console.error is, per its own comment, the only
  // record of the failure that exists anywhere -- so it has to name the region
  // that actually broke. App.tsx used to hand this boundary a hardcoded
  // "Command palette" for all three overlays, mislabelling a GlobalSearch or
  // ShortcutSheet crash in the log as well as on screen.
  it("logs the failed region's own name, so the only failure record names the right region", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const boundary = new ErrorBoundary({ fallbackLabel: "Search this project", children: null });
      const error = new Error("boom");
      boundary.componentDidCatch(error, { componentStack: "" } as React.ErrorInfo);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(String(spy.mock.calls[0][0])).toContain("Search this project");
      expect(spy.mock.calls[0][1]).toBe(error);
    } finally {
      spy.mockRestore();
    }
  });
});
