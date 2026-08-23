import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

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
});
