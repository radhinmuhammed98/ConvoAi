'use client';

import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export default class AppErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-dvh w-full items-center justify-center bg-[#141413] p-6 text-[#F5F5F7]">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#1C1B1A] p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#F28B82]" />
              <div>
                <h2 className="text-sm font-semibold text-[#F5F5F7]">
                  Something went wrong
                </h2>
                <p className="mt-1.5 break-words text-xs leading-relaxed text-[#A1A1A6]">
                  {this.state.error.message}
                </p>
                <button
                  type="button"
                  onClick={() => this.setState({ error: null })}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#262523] px-3.5 py-2 text-xs font-medium text-[#F5F5F7] transition-colors hover:bg-[#302E2B]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Try again</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
