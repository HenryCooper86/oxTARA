// ErrorBoundary — contains a render error to the wrapped subtree instead of letting it
// unmount the whole app. React has no hook equivalent for getDerivedStateFromError /
// componentDidCatch, so this has to be a class component.
import React from "react";
import { IconWarning } from "./icons";
import { Button } from "./ui";

interface ErrorBoundaryProps {
  fallbackLabel: string;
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
      return (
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
    }
    return this.props.children;
  }
}
