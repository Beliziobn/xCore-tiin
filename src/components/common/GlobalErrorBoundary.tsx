import React, { ErrorInfo, ReactNode } from 'react';
import {
  isChunkOrModuleLoadError,
  performHardCacheResetAndReload,
  triggerControlledCacheBustingReload,
} from '../../utils/runtimeRecovery';
import { SigreIcon } from '../ui/SigreIcon';

interface GlobalErrorBoundaryProps {
  children: ReactNode;
  onResetToHome?: () => void;
}

interface GlobalErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  isCleaning: boolean;
}

export class GlobalErrorBoundary extends React.Component<
  GlobalErrorBoundaryProps,
  GlobalErrorBoundaryState
> {
  declare props: Readonly<GlobalErrorBoundaryProps>;
  declare setState: React.Component<GlobalErrorBoundaryProps, GlobalErrorBoundaryState>['setState'];
  state: GlobalErrorBoundaryState = {
    hasError: false,
    error: null,
    isCleaning: false,
  };

  constructor(props: GlobalErrorBoundaryProps) {
    super(props);
  }

  static getDerivedStateFromError(error: Error): Partial<GlobalErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    const recoverableChunk = isChunkOrModuleLoadError(error);
    if (recoverableChunk) {
      console.warn('[SIGRE GlobalErrorBoundary] Módulo desatualizado detectado, a recarregar:', error.message);
      triggerControlledCacheBustingReload(error.message || 'ErrorBoundary ChunkLoadError');
    } else {
      console.error('[SIGRE GlobalErrorBoundary] Exceção capturada:', error, errorInfo);
    }
  }

  handleHardReset = async (): Promise<void> => {
    this.setState({ isCleaning: true });
    await performHardCacheResetAndReload();
  };

  handleReload = (): void => {
    const isChunkError = isChunkOrModuleLoadError(this.state.error);
    if (isChunkError) {
      void this.handleHardReset();
      return;
    }
    try {
      sessionStorage.removeItem('ucore_session_view');
    } catch {}
    this.setState({
      hasError: false,
      error: null,
      isCleaning: false,
    });
    if (this.props.onResetToHome) {
      this.props.onResetToHome();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full bg-[#F3F5F8] text-[#1E2024] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-[400px] bg-[#FFFFFF] border border-[#E8E8ED] rounded-[24px] p-8 text-center shadow-[var(--shadow-soft-card)]">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center">
            <SigreIcon name="error" size={24} filled />
          </div>

          <h1 className="mt-5 text-[19px] font-semibold tracking-[-0.02em] text-[#1E2024] leading-snug">
            Ocorreu um erro inesperado
          </h1>

          <p className="mt-2 text-[13.5px] text-[#6E6E73]">
            Os seus dados estão seguros.
          </p>

          <div className="mt-7 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              disabled={this.state.isCleaning}
              className="w-full h-11 px-5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] active:scale-[0.98] text-[#FFFFFF] text-[13.5px] font-semibold transition-all cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              <span>{this.state.isCleaning ? 'A recarregar...' : 'Recarregar'}</span>
            </button>

            <button
              type="button"
              onClick={this.handleHardReset}
              disabled={this.state.isCleaning}
              className="text-[12.5px] font-medium text-[#6E6E73] hover:text-[#1E2024] transition-colors cursor-pointer disabled:opacity-60 py-1"
            >
              Limpar cache
            </button>
          </div>
        </div>
      </div>
    );
  }
}
