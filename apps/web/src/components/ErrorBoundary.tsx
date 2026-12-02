import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Brand } from "@/components/Brand";
import posthog, { posthogEnabled } from "@/lib/posthog";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (!posthogEnabled) return;
    posthog.captureException(error, {
      source: "react_error_boundary",
      page: window.location.pathname,
      component_stack: info.componentStack,
    });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-screen place-items-center bg-[#f5f4ef] px-6 py-16 text-[#141613] dark:bg-[#0f1110] dark:text-[#f5f4ef]">
        <div className="w-full max-w-sm text-center">
          <div className="flex justify-center">
            <Brand />
          </div>
          <h1 className="mt-8 text-2xl font-semibold tracking-tight">This screen hit a problem</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[#5a5f59] dark:text-white/60">
            Your recordings and notes are still saved on this device. Reload to pick up where you left
            off.
          </p>
          <div className="mt-8 flex flex-col items-center gap-3">
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={() => window.location.reload()}
            >
              Reload JotBox
            </button>
            <Link
              to="/app"
              className="tap-link text-sm font-medium text-[#3c4a41] underline-offset-4 hover:underline dark:text-white/70"
            >
              Go to your notes
            </Link>
          </div>
        </div>
      </div>
    );
  }
}
