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
});
