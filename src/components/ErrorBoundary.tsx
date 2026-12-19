import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('SIKKA ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-dvh w-full items-center justify-center bg-[#080808] p-4 text-[#F5F5F5]">
          <div className="w-full max-w-md rounded-2xl border border-[#EF4444]/40 bg-[#121212] p-6 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-heading text-base font-bold text-[#F5F5F5]">
                  SIKKA Encountered an Error
                </h1>
                <p className="text-xs text-[#9A9A9A]">Runtime recovery screen</p>
              </div>
            </div>

            <div className="mb-5 overflow-x-auto rounded-xl border border-[#262626] bg-[#080808] p-3 text-xs font-mono text-[#FCA5A5]">
              {this.state.error.message || 'Unknown runtime error'}
            </div>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-gold flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reload</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
