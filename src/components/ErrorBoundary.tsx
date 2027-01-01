import React from 'react';
import { RefreshCw } from 'lucide-react';
import { VegifyLogo } from './VegifyLogo';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error('VEGIFY runtime error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-[#FCFCFA] px-5 py-12 text-center">
          <div className="max-w-sm w-full rounded-2xl bg-white border border-[#E6E1D3] p-6 space-y-4">
            <div className="flex justify-center">
              <VegifyLogo />
            </div>
            <h1 className="font-display text-[20px] font-bold text-[#132219]">
              Something went wrong
            </h1>
            <p className="text-[13px] text-[#526058] leading-relaxed">
              Your cart and saved orders are safe. Tap below to reload the fresh storefront.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full h-11 rounded-xl bg-[#157A45] hover:bg-[#0F5C33] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              Reload VEGIFY
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
