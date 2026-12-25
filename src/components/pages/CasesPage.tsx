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
      <section className="relative -mt-px bg-[#f75142] text-white border-b border-white/15 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-3 text-left">
          <span className="inline-flex items-center px-3.5 py-1 rounded-full bg-white/18 text-white text-xs font-medium">
            Rede Municipal da Educação de Quêssua
          </span>

          <h1 className="text-2xl sm:text-4xl font-bold tracking-[-0.02em] text-white max-w-3xl">
            Implementação Digital nas Escolas de Quêssua
          </h1>

          <p className="text-sm sm:text-base text-white/95 leading-relaxed max-w-2xl font-medium">
            Os estudos de caso institucionais com indicadores auditados do ano lectivo de 2026 encontram-se em recolha pela Direcção Municipal da Educação de Quêssua, Malanje.
          </p>

          <div className="pt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              id="cases-btn-return-home"
              onClick={onNavigateHome}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-white/90 text-[#f75142] text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar ao Início</span>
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
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8 text-left">
        {/* Honest Status Card */}
        <div className="bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-8 space-y-3">
          <span className="text-xs font-semibold text-[#f75142]">
            Estado da Publicação
          </span>
          <h2 className="text-xl font-bold text-[#232529]">
            Relatórios institucionais em consolidação
          </h2>
          <p className="text-sm text-[#383B42] leading-relaxed max-w-3xl">
            Para assegurar rigor estatístico, o SIGRE publica apenas resultados verificados nos ciclos trimestrais oficiais da rede escolar de Quêssua. Assim que o balanço homologado do primeiro ciclo for concluído pela Direcção Municipal da Educação, os casos detalhados ficarão disponíveis nesta secção.
          </p>
        </div>

        {/* Comparison of Digital Processes */}
        <div className="bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-8 space-y-6">
          <div>
            <span className="text-xs font-semibold text-[#f75142]">
              Metodologia Operacional
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-[#232529] tracking-[-0.02em] mt-1">
              O que muda no dia a dia das escolas
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="p-5 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-3">
              <h3 className="font-semibold text-[#232529] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#f75142]" />
                <span>Lançamento de Notas e Pautas</span>
              </h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Registo digital das avaliações trimestrais com cálculo automático das médias conforme o regulamento do Ministério da Educação e exportação estruturada para conferência.
              </p>
            </div>

            <div className="p-5 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-3">
              <h3 className="font-semibold text-[#232529] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#f75142]" />
                <span>Livro de Ponto Digital</span>
              </h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Registo nominal diário de assiduidade docente pela direcção escolar, com histórico organizado para emissão de declarações de efectividade e guias de serviço.
              </p>
            </div>

            <div className="p-5 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-3">
              <h3 className="font-semibold text-[#232529] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#f75142]" />
                <span>Atendimento aos Encarregados</span>
              </h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Balcão de Serviços Rápidos para pedidos de matrícula, transferências e consulta de boletins escolares sem deslocações desnecessárias.
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Support Bar */}
        {onNavigateMeetings && (
          <div className="bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-[#232529]">
                Coordenação de Reuniões Escolares
              </h3>
              <p className="text-xs sm:text-sm text-[#6E6E73]">
                Aceda às salas de videoconferência institucionais para reuniões pedagógicas e administrativas.
              </p>
            </div>

            <button
              type="button"
              id="cases-cta-join-meeting"
              onClick={onNavigateMeetings}
              className="px-5 py-2.5 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2 cursor-pointer shrink-0"
            >
              <Video className="w-4 h-4" />
              <span>Abrir Salas de Reunião</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
