import React from 'react';
import { ArrowRight, Zap } from 'lucide-react';

interface PublicLandingPageProps {
  onAcessarPlataforma: () => void;
  onOpenDemoModal: () => void;
  onDirectLogin: (role: 'admin' | 'diretor' | 'professor') => void;
  onOpenAbout?: () => void;
  onOpenSupport?: () => void;
  onOpenQuickServices?: () => void;
}

export const PublicLandingPage: React.FC<PublicLandingPageProps> = ({
  onAcessarPlataforma,
  onOpenQuickServices,
}) => {
  return (
    <div className="w-full min-h-[calc(100vh-70px)] flex flex-col items-center justify-center bg-[#fafbfc] text-[#232529] selection:bg-[#f75142] selection:text-white">
      <section
        id="hero-public-landing"
        className="w-full flex flex-col items-center justify-center px-4 sm:px-6 pt-16 sm:pt-24 pb-20 sm:pb-24"
      >
        <div className="max-w-4xl w-full mx-auto flex flex-col items-center text-center gap-8">
          {/* Título e Subtítulo Centrados */}
          <div className="space-y-4 w-full flex flex-col items-center">
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold text-[#232529] tracking-[-0.03em] leading-[1.1] max-w-3xl break-words m-0 pb-[31px]">
              Gestão escolar integrada no{' '}
              <span className="text-[#f75142]">Quêssua</span>
            </h1>

            <p className="text-base sm:text-lg text-[#6E6E73] max-w-2xl leading-relaxed font-normal m-0">
              Plataforma oficial da Direcção Municipal da Educação de Quêssua para matrículas, pautas trimestrais, livro de ponto e serviços escolares.
            </p>
          </div>

          {/* Acções Principais */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 sm:gap-4 w-full sm:w-auto">
            <button
              id="landing-btn-entrar-portal"
              type="button"
              onClick={onAcessarPlataforma}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 bg-[#f75142] hover:brightness-95 text-white font-semibold text-sm sm:text-base px-8 h-13 sm:h-14 rounded-2xl shadow-[0_10px_24px_-6px_rgba(247,81,66,0.38)] active:scale-[0.98] transition-all cursor-pointer border-0"
            >
              <span>Entrar no Portal</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              id="landing-btn-servicos-rapidos"
              type="button"
              onClick={onOpenQuickServices || onAcessarPlataforma}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 bg-white hover:bg-[#F2F2F7] text-[#232529] font-semibold text-sm sm:text-base px-8 h-13 sm:h-14 rounded-2xl border border-[#E8E8ED] shadow-[0_2px_10px_rgba(35,37,41,0.04)] active:scale-[0.98] transition-all cursor-pointer"
            >
              <Zap className="w-4 h-4 text-[#f75142] shrink-0" />
              <span>Serviços Rápidos</span>
            </button>
          </div>

          {/* Selos Institucionais */}
          <div className="pt-8 border-t border-slate-200/60 flex flex-wrap items-center justify-center gap-10 sm:gap-14 w-full max-w-xl">
            <div
              id="hero-quessua-logo-badge"
              className="flex flex-col items-center gap-2"
              title="Administração Municipal de Quêssua"
            >
              <img
                src="/assets/aistudio/administracao_quessua.webp"
                alt="Administração Municipal de Quêssua"
                width={96}
                height={96}
                decoding="async"
                fetchPriority="high"
                className="h-16 sm:h-20 w-auto object-contain"
              />
            </div>

            <div
              className="flex flex-col items-center gap-2"
              title="Governo Provincial de Malanje"
            >
              <img
                src="/assets/aistudio/governo_malanje.webp"
                alt="Governo Provincial de Malanje"
                width={96}
                height={96}
                decoding="async"
                fetchPriority="high"
                className="h-16 sm:h-20 w-auto object-contain"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
