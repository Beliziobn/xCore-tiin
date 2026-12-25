import React, { useState } from 'react';
import {
  Compass,
  Home,
  ArrowLeft,
  Search,
  BookOpen,
  Shield,
  HelpCircle,
  School,
  Video,
} from 'lucide-react';

interface NotFoundPageProps {
  onNavigateHome: () => void;
  onNavigateMeetings?: () => void;
  onNavigateAbout?: () => void;
  onNavigateSupport?: () => void;
  onNavigateCases?: () => void;
  onNavigateProfile?: () => void;
  requestedPath?: string;
  isLoggedIn?: boolean;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  onNavigateHome,
  onNavigateMeetings,
  onNavigateAbout,
  onNavigateSupport,
  requestedPath,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const quickLinks = [
    {
      title: 'Página Inicial e Painel',
      desc: 'Aceda ao resumo institucional, métricas e gestão da rede escolar do Quêssua.',
      icon: Home,
      action: onNavigateHome,
      badge: 'Principal',
    },
    {
      title: 'Perguntas Frequentes e Suporte',
      desc: 'Esclareça dúvidas sobre a plataforma, processos e avaliações escolares.',
      icon: HelpCircle,
      action: onNavigateSupport || onNavigateHome,
      badge: 'Suporte',
    },
    {
      title: 'Sobre a Plataforma Sigre',
      desc: 'Conheça a arquitectura institucional para a gestão escolar municipal.',
      icon: BookOpen,
      action: onNavigateAbout || onNavigateHome,
      badge: 'Institucional',
    },
    ...(onNavigateMeetings
      ? [
          {
            title: 'Salas de Reunião',
            desc: 'Aceda às salas virtuais de coordenação entre escolas e Direcção Municipal.',
            icon: Video,
            action: onNavigateMeetings,
            badge: 'Comunicação',
          },
        ]
      : []),
  ];

  const filteredLinks = quickLinks.filter(
    (l) =>
      l.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.desc.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div
      id="sigre-not-found-page"
      className="min-h-[82vh] bg-[#F2F2F7] text-[#232529] flex flex-col justify-between py-12 px-4 sm:px-6 lg:px-8"
    >
      <div className="max-w-5xl mx-auto w-full">
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-8 sm:p-10 shadow-xs text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F2F2F7] text-[#f75142] text-xs font-semibold border border-[#f75142]/20 mb-4">
            <Compass className="w-4 h-4" />
            <span>Erro 404</span>
          </div>

          <div className="flex items-center gap-4 mb-2">
            <h1 className="text-6xl sm:text-7xl font-bold tracking-tight text-[#232529] font-mono">
              4<span className="text-[#f75142]">0</span>4
            </h1>
            <School className="w-12 h-12 text-[#E8E8ED]" />
          </div>

          <h2 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight mb-3">
            Página Não Encontrada
          </h2>

          <p className="text-sm sm:text-base text-[#383B42] max-w-xl leading-relaxed">
            O endereço solicitado{' '}
            {requestedPath && (
              <code className="px-2 py-0.5 rounded-[8px] bg-[#F2F2F7] text-[#232529] text-xs font-mono font-semibold">
                {requestedPath}
              </code>
            )}{' '}
            pode ter sido alterado, removido ou não está disponível no portal Sigre.
          </p>

          {/* Search Suggestion Input */}
          <div className="mt-6 max-w-md relative">
            <Search className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              id="not-found-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Procurar secção (ex: painel, suporte, reuniões...)"
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-[#E8E8ED] rounded-[12px] text-xs sm:text-sm text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 focus:border-[#f75142] transition-all"
            />
          </div>

          {/* Primary Action Buttons */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              id="not-found-btn-home"
              onClick={onNavigateHome}
              className="px-5 py-2.5 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs sm:text-sm font-semibold shadow-xs transition-all flex items-center gap-2 cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>Ir para a Página Inicial</span>
            </button>

            <button
              type="button"
              id="not-found-btn-back"
              onClick={() => {
                if (window.history.length > 1) {
                  window.history.back();
                } else {
                  onNavigateHome();
                }
              }}
              className="px-5 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] border border-[#E8E8ED] text-[#232529] text-xs sm:text-sm font-semibold transition-all flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar Atrás</span>
            </button>

            {onNavigateSupport && (
              <button
                type="button"
                id="not-found-btn-support"
                onClick={onNavigateSupport}
                className="px-5 py-2.5 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-[#383B42] text-xs sm:text-sm font-semibold transition-all flex items-center gap-2 cursor-pointer"
              >
                <HelpCircle className="w-4 h-4 text-[#f75142]" />
                <span>Contactar Suporte</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick Links Navigation Grid */}
        <div className="mt-10">
          <div className="flex items-center justify-between mb-4 border-b border-[#E8E8ED] pb-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E73]">
              Destinos Sugeridos
            </h3>
            <span className="text-[11px] text-[#6E6E73]">
              {filteredLinks.length} opções disponíveis
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredLinks.map((item, index) => {
              const Icon = item.icon;
              return (
                <button
                  key={index}
                  type="button"
                  id={`not-found-link-${index}`}
                  onClick={item.action || onNavigateHome}
                  className="group p-5 bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:border-[#f75142]/40 shadow-xs transition-all text-left flex flex-col justify-between cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="w-9 h-9 rounded-[12px] bg-[#F2F2F7] text-[#f75142] group-hover:bg-[#f75142] group-hover:text-white flex items-center justify-center transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="px-2.5 py-0.5 text-[11px] font-medium rounded-full bg-[#F2F2F7] text-[#383B42]">
                        {item.badge}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-[#232529] group-hover:text-[#f75142] transition-colors mb-1">
                      {item.title}
                    </h4>
                    <p className="text-xs text-[#6E6E73] leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* System Info Footer Strip */}
        <div className="mt-10 pt-6 border-t border-[#E8E8ED] flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs text-[#6E6E73] gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-[#f75142]" />
            <span>Sistema Integrado de Gestão Escolar Sigre — Quêssua, Malanje</span>
          </div>
          <p className="text-[11px]">
            Se considera tratar-se de uma anomalia, informe a Direcção Municipal da Educação.
          </p>
        </div>
      </div>
    </div>
  );
};
