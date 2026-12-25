import React from 'react';
import { DRESS_UPLOADER_SESSION_KEY } from '../utils/dressUploaderTypes';

interface DressUploadErrorBoundaryProps {
  children: React.ReactNode;
}

interface DressUploadErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  retryKey: number;
  retryAttempts: number;
}

function formatReadableError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'An unexpected runtime error occurred in Dress Upload Studio.';
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string') {
      return `${parsed.error} (${parsed.operationType || 'read/write'} on ${parsed.path || 'database'})`;
    }
  } catch {
    // Plain error string
  }
  return raw || 'An unexpected runtime error occurred in Dress Upload Studio.';
}

export default class DressUploadErrorBoundary extends React.Component<
  DressUploadErrorBoundaryProps,
  DressUploadErrorBoundaryState
> {
  constructor(props: DressUploadErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      retryKey: 0,
      retryAttempts: 0,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<DressUploadErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: formatReadableError(error),
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('DressUploadErrorBoundary caught error:', error, errorInfo);
  }

  private handleReloadOrRetry = () => {
    if (this.state.retryAttempts >= 1) {
      window.location.reload();
      return;
    }
    this.setState(prev => ({
      hasError: false,
      errorMessage: '',
      retryKey: prev.retryKey + 1,
      retryAttempts: prev.retryAttempts + 1,
    }));
  };

  private handleBackToLogin = () => {
    try {
      localStorage.removeItem(DRESS_UPLOADER_SESSION_KEY);
    } catch {
      // ignore storage access issues
    }
    try {
      if (window.location.pathname !== '/dress-upload') {
        window.history.replaceState({}, '', '/dress-upload');
      }
    } catch {
      // ignore history API errors
    }
    this.setState(prev => ({
      hasError: false,
      errorMessage: '',
      retryKey: prev.retryKey + 1,
      retryAttempts: 0,
    }));
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#fff8f9] text-slate-900 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-lg border border-rose-200 max-w-md w-full p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 text-2xl flex items-center justify-center mx-auto">
              ⚠️
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-600">
                Dress Upload Studio
              </p>
              <h2 className="text-lg font-black text-slate-900">
                Unable to load this screen
              </h2>
              <div
                role="alert"
                className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-800 leading-relaxed break-words text-left"
              >
                {this.state.errorMessage}
              </div>
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={this.handleReloadOrRetry}
                className="w-full h-11 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer transition shadow-sm"
              >
                ↻ Reload / Retry
              </button>
              <button
                type="button"
                onClick={this.handleBackToLogin}
                className="w-full h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer transition"
              >
                ← Back to Registration / Login
              </button>
            </div>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}
