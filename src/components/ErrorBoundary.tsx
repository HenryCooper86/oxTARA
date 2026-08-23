// ErrorBoundary — contains a render error to the wrapped subtree instead of letting it
// unmount the whole app. React has no hook equivalent for getDerivedStateFromError /
// componentDidCatch, so this has to be a class component.
import React from "react";
import { IconWarning } from "./icons";
import { Button } from "./ui";

interface ErrorBoundaryProps {
  fallbackLabel: string;
  /**
   * "inline" (default): the fallback renders in normal document flow,
   * exactly where the crashed subtree's own output would have been -- true
   * for every *routed* boundary (App.tsx's Router, wrapping each view inside
   * `<main class="view-content">`, which is `flex: 1; overflow: auto`).
   *
   * "overlay" is for a boundary wrapping a subtree that itself renders
   * nothing in flow -- App.tsx's OverlayShell, wrapping OverlayHost, which
   * is `null` while closed and a `position: fixed` backdrop while open, so
   * it never occupies in-flow layout height. An "inline" fallback there
   * would still render into the document's flow with no in-flow ancestor to
   * anchor it visually: `#root`'s in-flow children become exactly `.shell`
   * (100vh) followed by the fallback, which lands at `top: 100vh` and is
   * clipped in full by `body { overflow: hidden }` (base.css) -- a crash
   * the user cannot see at all, only a dead ⌘K.
   *
   * The variant lives here, not on the caller, because only this component
   * knows *when* the fallback is actually showing -- a caller-side wrapper
   * would either have to stay mounted (and position: fixed) unconditionally,
   * permanently swallowing pointer events across the whole app, or the
   * failure state would have to be plumbed back out of
   * getDerivedStateFromError. A two-value prop is simpler than either.
   *
   * "overlay" deliberately renders NO full-viewport backdrop layer of its
   * own (unlike .overlay-backdrop in overlay.css): that backdrop's
   * mousedown-to-dismiss lives in OverlayHost -- the very component that
   * just crashed -- so reusing its inset:0 blocker here would leave a modal
   * shape with no way to click through it. The wrapper is pointer-events:
   * none (re-enabled on the card itself in primitives.css's `.empty-overlay
   * .empty`), so the rest of the app stays clickable, and Shell.tsx's
   * Escape safety net (which calls the same idempotent closeOverlay()
   * regardless of what's on screen) remains the dismiss path.
   */
  presentation?: "inline" | "overlay";
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  failed: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(_error: unknown): ErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    // No telemetry pipeline exists yet -- this is the only record of the failure, so it
    // goes to the console rather than being swallowed.
    console.error(`ErrorBoundary [${this.props.fallbackLabel}] caught a render error`, error, info);
  }

  private reset = () => { this.setState({ failed: false }); };

  render() {
    if (this.state.failed) {
      const body = (
        <div className="empty" role="alert">
          <div className="empty-icon"><IconWarning size={24} /></div>
          <div className="empty-title">{this.props.fallbackLabel} hit an error</div>
          <div className="empty-hint">
            Something went wrong while rendering this area. Your unsaved work may still be
            in memory -- try again, or switch views, before closing the app.
          </div>
          <div className="empty-action">
            <Button variant="primary" onClick={this.reset}>Try again</Button>
          </div>
        </div>
      );
      // See the `presentation` doc comment above for why this branches here
      // rather than in the caller.
      return this.props.presentation === "overlay" ? <div className="empty-overlay">{body}</div> : body;
    }
    return this.props.children;
  }
}
