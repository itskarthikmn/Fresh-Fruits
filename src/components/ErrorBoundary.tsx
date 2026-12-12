import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  firestoreErrorDetails: Record<string, unknown> | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      firestoreErrorDetails: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let firestoreErrorDetails: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.operationType) {
        firestoreErrorDetails = parsed;
      }
    } catch {
      // Standard error
    }
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
      firestoreErrorDetails,
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-stone-200 rounded-2xl p-8 shadow-sm">
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-[#14281D] mb-2">
              Something went wrong while loading FreshFruits
            </h1>
            <p className="text-sm text-stone-600 mb-4">
              {this.state.firestoreErrorDetails
                ? `Database permission check failed during ${String(this.state.firestoreErrorDetails.operationType)} on path "${String(this.state.firestoreErrorDetails.path)}".`
                : this.state.errorMessage}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1B4332] text-white text-sm font-medium rounded-lg hover:bg-[#143325] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
