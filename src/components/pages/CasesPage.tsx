import React from 'react';
import { School, Calendar, ShieldCheck, Users, ArrowLeft, Video } from 'lucide-react';

interface CasesPageProps {
  onNavigateHome: () => void;
  onNavigateThankYou?: (schoolName?: string) => void;
  onNavigateMeetings?: () => void;
  onOpenGetStarted?: () => void;
}

export const CasesPage: React.FC<CasesPageProps> = ({
  onNavigateHome,
  onNavigateMeetings,
  onOpenGetStarted,
}) => {
  return (
    <div id="sigre-cases-page" className="min-h-screen bg-[#F2F2F7] text-[#232529]">
      {/* Brand Coral Banner */}
      <section className="relative -mt-px bg-[#f75142] text-white border-b border-white/15 py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-3 text-left">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white max-w-3xl">
            Escolas de Quêssua
          </h1>

          <p className="text-sm text-white/95 max-w-2xl">
            Relatórios do ano lectivo de 2026 em consolidação pela DME de Quêssua.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              id="cases-btn-return-home"
              onClick={onNavigateHome}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-white/90 text-[#f75142] text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar</span>
            </button>

            {onOpenGetStarted && (
              <button
                type="button"
                id="cases-btn-open-portal"
                onClick={onOpenGetStarted}
                className="px-5 py-2.5 rounded-full bg-white/18 hover:bg-white/28 text-white border border-white/30 text-xs sm:text-sm font-medium transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <School className="w-4 h-4" />
                <span>Aceder ao Portal</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 text-left">
        <div className="bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#232529]">
            Processos digitais activos
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-1.5">
              <h3 className="font-semibold text-[#232529] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#f75142]" />
                <span>Notas e Pautas</span>
              </h3>
              <p className="text-xs text-[#6E6E73]">
                Avaliações trimestrais, médias automáticas e exportação oficial.
              </p>
            </div>

            <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-1.5">
              <h3 className="font-semibold text-[#232529] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#f75142]" />
                <span>Livro de Ponto</span>
              </h3>
              <p className="text-xs text-[#6E6E73]">
                Assiduidade docente diária e declarações de efectividade.
              </p>
            </div>

            <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-1.5">
              <h3 className="font-semibold text-[#232529] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#f75142]" />
                <span>Serviços Rápidos</span>
              </h3>
              <p className="text-xs text-[#6E6E73]">
                Pedidos de matrícula, transferências e consulta de boletins.
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Support Bar */}
        {onNavigateMeetings && (
          <div className="bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h3 className="text-base font-bold text-[#232529]">
              Salas de Reunião Escolar
            </h3>

            <button
              type="button"
              id="cases-cta-join-meeting"
              onClick={onNavigateMeetings}
              className="px-5 py-2.5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2 cursor-pointer shrink-0"
            >
              <Video className="w-4 h-4" />
              <span>Abrir Salas</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
