import React, { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home, ShieldAlert } from 'lucide-react';
import {
  isChunkOrModuleLoadError,
  performHardCacheResetAndReload,
  triggerControlledCacheBustingReload,
} from '../../utils/runtimeRecovery';

interface GlobalErrorBoundaryProps {
  children: ReactNode;
  onResetToHome?: () => void;
}

interface GlobalErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: string;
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
    errorInfo: '',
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
    } else {
      console.error('[SIGRE GlobalErrorBoundary] Exceção capturada:', error, errorInfo);
    }
    this.setState({
      errorInfo: errorInfo?.componentStack ? errorInfo.componentStack.slice(0, 500) : '',
    });

    // Se for erro de chunk desatualizado após deploy (Cloudflare Workers / browser cache), tenta recarregar automaticamente 1 vez
    if (recoverableChunk) {
      triggerControlledCacheBustingReload(error.message || 'ErrorBoundary ChunkLoadError');
    }
  }

  handleHardReset = async (): Promise<void> => {
    this.setState({ isCleaning: true });
    await performHardCacheResetAndReload();
  };

  handleTryRecoverInPlace = (): void => {
    try {
      sessionStorage.removeItem('ucore_session_view');
    } catch {}
    this.setState({
      hasError: false,
      error: null,
      errorInfo: '',
      isCleaning: false,
    });
    if (this.props.onResetToHome) {
      this.props.onResetToHome();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const rawMessage = this.state.error?.message || 'Erro inesperado durante a renderização do módulo.';
    const isChunkError = isChunkOrModuleLoadError(this.state.error || rawMessage);

    return (
      <div className="min-h-screen w-full bg-[#FFFFFF] text-[#232529] flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-lg w-full bg-[#FFFFFF] border border-[#E8E8ED] rounded-[28px] p-6 sm:p-8 shadow-[var(--shadow-soft-card)]">
          <div className="flex items-center gap-3.5 mb-5">
            <div className="w-12 h-12 rounded-full bg-[#E05A4F]/10 flex items-center justify-center text-[#E05A4F] shrink-0">
              {isChunkError ? (
                <RefreshCw className="w-6 h-6" />
              ) : (
                <AlertTriangle className="w-6 h-6" />
              )}
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6E6E73] bg-[#F3F5F8] px-2.5 py-0.5 rounded-full">
                <ShieldAlert className="w-3.5 h-3.5 text-[#E05A4F]" />
                Protecção de Carregamento SIGRE
              </span>
              <h1 className="text-lg sm:text-xl font-bold text-[#232529] mt-1">
                {isChunkError
                  ? 'Nova Actualização do Sistema Detectada'
                  : 'Recuperação Automática da Interface'}
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#383B42] leading-relaxed mb-5">
            {isChunkError
              ? 'Foi publicada uma nova versão do portal SIGRE, mas o navegador ou o cache da rede tentou carregar ficheiros de uma versão anterior. Clique abaixo para limpar o cache antigo e abrir a versão actualizada.'
              : 'Ocorreu uma interrupção inesperada ao carregar este módulo no seu navegador. Os seus dados institucionais estão seguros — limpe o cache temporário para restaurar o carregamento normal.'}
          </p>

          <div className="bg-[#F8F9FA] border border-[#E8E8ED] rounded-[20px] p-3.5 mb-6">
            <div className="text-[11px] font-semibold text-[#6E6E73] mb-1">
              Diagnóstico técnico resumido
            </div>
            <code className="block text-xs text-[#383B42] font-mono break-words leading-relaxed">
              {rawMessage.slice(0, 280)}
            </code>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              type="button"
              onClick={this.handleHardReset}
              disabled={this.state.isCleaning}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#E05A4F] hover:brightness-95 active:scale-[0.97] text-white font-semibold text-sm transition-all cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${this.state.isCleaning ? 'animate-spin' : ''}`} />
              <span>
                {this.state.isCleaning
                  ? 'A limpar cache e recarregar...'
                  : 'Limpar Cache e Recarregar'}
              </span>
            </button>

            <button
              type="button"
              onClick={this.handleTryRecoverInPlace}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-sm transition-colors cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>Voltar ao Início</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
