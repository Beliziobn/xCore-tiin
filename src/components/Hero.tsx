import React from 'react';
import { SigreIcon } from './ui/SigreIcon';

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

interface HeroProps {
  onOpenGetStarted: () => void;
  greeting?: string;
  isLoggedIn?: boolean;
  customTitle?: string;
  customSubtitle?: string;
  breadcrumbs?: BreadcrumbItem[];
  badge?: string;
  compact?: boolean | 'ultra';
  cargoBadge?: string;
  cargoUnit?: string;
}

export const Hero: React.FC<HeroProps> = React.memo(({
  onOpenGetStarted,
  greeting,
  isLoggedIn,
  customTitle,
  customSubtitle,
  breadcrumbs,
  badge,
  cargoBadge,
  cargoUnit,
}) => {
  /* ---------------------------------------------------------------------
   * Shared inner-page title header strip (brand coral #f75142 with seamless edge).
   * ------------------------------------------------------------------- */
  if (customTitle) {
    const normalizedTitleMap: Record<string, string> = {
      'Analisa as suas estatísticas': 'Estatísticas da Rede',
      'Meus alunos': 'Meus Alunos',
      'Serviços Rápidos — Pedidos dos Utilizadores': 'Serviços Rápidos e Pedidos',
      'Registo e Declarações Oficiais': 'Declarações e Registo Oficial',
    };
    const displayTitle = normalizedTitleMap[customTitle] ?? customTitle;

    return (
      <section
        id="sigre-page-header"
        className="relative -mt-px w-full bg-[#f75142] text-white border-b border-white/15 py-6"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {(badge || (breadcrumbs && breadcrumbs.length > 0)) && (
            <div className="flex flex-wrap items-center gap-2 mb-1.5 text-xs font-medium text-white/95">
              {badge && <span>{badge}</span>}
              {badge && breadcrumbs && breadcrumbs.length > 0 && (
                <span aria-hidden="true" className="text-white/60">/</span>
              )}
              {breadcrumbs && breadcrumbs.length > 0 && (
                <nav aria-label="Breadcrumb" className="flex items-center gap-2 flex-wrap">
                  {breadcrumbs.map((crumb, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <span aria-hidden="true" className="text-white/60">/</span>}
                      {crumb.onClick ? (
                        <button
                          type="button"
                          onClick={crumb.onClick}
                          className="text-white/90 hover:text-white transition-colors cursor-pointer font-medium"
                        >
                          {crumb.label}
                        </button>
                      ) : (
                        <span className="text-white font-semibold">{crumb.label}</span>
                      )}
                    </React.Fragment>
                  ))}
                </nav>
              )}
            </div>
          )}

          <h1 className="text-[24px] font-semibold tracking-[-0.02em] leading-snug text-white break-words">
            {displayTitle}
          </h1>
          {customSubtitle && (
            <p className="mt-1 text-sm font-medium text-white/95 leading-relaxed max-w-2xl break-words">
              {customSubtitle}
            </p>
          )}
        </div>
      </section>
    );
  }

  /* ---------------------------------------------------------------------
   * Compact Dashboard Greeting Header (clean surface, zero giant illustration).
   * ------------------------------------------------------------------- */
  return (
    <section
      id="sigre-hero-section"
      className="relative w-full bg-[#F2F2F7] px-4 sm:px-6 lg:px-8 pt-7 sm:pt-9 pb-3 sm:pb-4"
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="text-left space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] text-xs font-medium text-[#232529]">
              <SigreIcon name="location_on" size={14} filled className="text-[#f75142]" />
              <span>Quêssua</span>
            </span>
            {isLoggedIn && cargoBadge && (
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-white shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] text-xs font-medium text-[#383B42]">
                {cargoBadge}
              </span>
            )}
            {isLoggedIn && cargoUnit && cargoUnit.trim() !== cargoBadge?.trim() && (
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#E8E8ED]/70 text-xs font-medium text-[#6E6E73] break-words max-w-full">
                {cargoUnit}
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.15] text-[#232529] text-balance break-words m-0">
            {greeting || 'SIGRE'}
          </h1>
        </div>

        {!isLoggedIn && (
          <div className="shrink-0">
            <button
              id="hero-comecar-btn"
              type="button"
              onClick={onOpenGetStarted}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#f75142] hover:brightness-95 text-white font-semibold text-sm px-7 py-2.5 min-h-[44px] rounded-full shadow-[var(--shadow-soft-cta)] transition-all duration-200 cursor-pointer active:scale-[0.97]"
            >
              <span>Entrar no Portal</span>
              <SigreIcon name="arrow_forward" size={16} className="text-white" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
});

Hero.displayName = 'Hero';
