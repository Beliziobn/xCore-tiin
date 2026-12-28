import React from 'react';
import { SigreIcon } from './ui/SigreIcon';
import { useAppEnvironment } from '../utils/appEnvironment';

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

interface HeroProps {
  onOpenGetStarted: () => void;
  greeting?: string;
  roleLabel?: string;
  unitLabel?: string;
  isLoggedIn?: boolean;
  customTitle?: string;
  customSubtitle?: string;
  breadcrumbs?: BreadcrumbItem[];
  badge?: string;
  compact?: boolean | 'ultra';
  onBack?: () => void;
  isNativeAppShell?: boolean;
}

export const Hero: React.FC<HeroProps> = React.memo(({
  onOpenGetStarted,
  greeting,
  roleLabel,
  unitLabel,
  isLoggedIn,
  customTitle,
  customSubtitle,
  breadcrumbs,
  badge,
  onBack,
  isNativeAppShell,
}) => {
  const appEnv = useAppEnvironment();
  const isNative = isNativeAppShell ?? appEnv.isNativeAppShell;

  /* ---------------------------------------------------------------------
   * Shared inner-page title header strip:
   * - Native App (`isNative === true`): pure white flat MD3 surface
   * - Web Site (`isNative === false`): original #F2F2F7 / #f75142 surface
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
        className={
          isNative
            ? 'relative w-full bg-[#FFFFFF] text-[#1F1F1F] border-b border-[#E1E3E8] py-4 sm:py-5'
            : 'relative w-full bg-[#F2F2F7] text-[#232529] border-b border-[#E5E5EA] py-5 sm:py-6'
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {!isLoggedIn && (badge || (breadcrumbs && breadcrumbs.length > 0)) && (
            <div className={`flex flex-wrap items-center gap-2 mb-1 text-xs font-medium ${isNative ? 'text-[#5F6368]' : 'text-[#6E6E73]'}`}>
              {badge && <span>{badge}</span>}
              {badge && breadcrumbs && breadcrumbs.length > 0 && (
                <span aria-hidden="true" className="text-[#C4C7C5]">/</span>
              )}
              {breadcrumbs && breadcrumbs.length > 0 && (
                <nav aria-label="Breadcrumb" className="flex items-center gap-2 flex-wrap">
                  {breadcrumbs.map((crumb, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <span aria-hidden="true" className="text-[#C4C7C5]">/</span>}
                      {crumb.onClick ? (
                        <button
                          type="button"
                          onClick={crumb.onClick}
                          className={
                            isNative
                              ? 'text-[#5F6368] hover:text-[#E05A4F] transition-colors cursor-pointer font-medium'
                              : 'text-[#6E6E73] hover:text-[#f75142] transition-colors cursor-pointer font-medium'
                          }
                        >
                          {crumb.label}
                        </button>
                      ) : (
                        <span className={isNative ? 'text-[#1F1F1F] font-semibold' : 'text-[#232529] font-semibold'}>
                          {crumb.label}
                        </span>
                      )}
                    </React.Fragment>
                  ))}
                </nav>
              )}
            </div>
          )}

          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Voltar"
                className={
                  isNative
                    ? 'w-11 h-11 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1F1F1F] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer -ml-1'
                    : 'w-10 h-10 rounded-full bg-white hover:bg-[#E8E8ED] text-[#232529] shadow-[var(--shadow-soft-card)] border border-black/[0.04] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer -ml-1'
                }
              >
                <SigreIcon name="arrow_back" size={20} />
              </button>
            )}
            <div className="min-w-0">
              <h1 className={`text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] leading-snug break-words m-0 ${isNative ? 'text-[#1F1F1F]' : 'text-[#232529]'}`}>
                {displayTitle}
              </h1>
              {customSubtitle && (
                <p className={`mt-1 text-sm font-normal leading-relaxed max-w-2xl break-words ${isNative ? 'text-[#5F6368]' : 'text-[#6E6E73]'}`}>
                  {customSubtitle}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  /* ---------------------------------------------------------------------
   * Compact Dashboard Greeting Header:
   * - Native App (`isNative === true`): pure white flat MD3 surface
   * - Web Site (`isNative === false`): original #F2F2F7 / #f75142 surface
   * ------------------------------------------------------------------- */
  const pillParts = [roleLabel, unitLabel].filter(Boolean).join(' · ');

  return (
    <section
      id="sigre-hero-section"
      className={
        isNative
          ? 'relative w-full bg-[#FFFFFF] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-3 sm:pb-4'
          : 'relative w-full bg-[#F2F2F7] px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-3 sm:pb-4'
      }
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="text-left space-y-2 min-w-0">
          <h1 className={`text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em] leading-[1.2] text-balance break-words m-0 ${isNative ? 'text-[#1F1F1F]' : 'text-[#232529]'}`}>
            {greeting || 'SIGRE'}
          </h1>
          {pillParts && (
            <span
              className={
                isNative
                  ? 'inline-flex items-center gap-1.5 rounded-full bg-[#F3F5F8] border border-[#E1E3E8] px-3 py-1 text-[13px] font-medium text-[#5F6368] max-w-full'
                  : 'inline-flex items-center gap-1.5 rounded-full bg-white shadow-[var(--shadow-soft-pill)] border border-black/[0.04] px-3.5 py-1 text-[13px] font-medium text-[#383B42] max-w-full'
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${isNative ? 'bg-[#E05A4F]' : 'bg-[#f75142]'}`}
                aria-hidden="true"
              />
              <span className="truncate">{pillParts}</span>
            </span>
          )}
        </div>

        {!isLoggedIn && (
          <div className="shrink-0">
            <button
              id="hero-comecar-btn"
              type="button"
              onClick={onOpenGetStarted}
              className={
                isNative
                  ? 'w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-sm px-7 py-2.5 min-h-[44px] rounded-full transition-colors duration-200 cursor-pointer active:scale-[0.97]'
                  : 'w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#f75142] hover:brightness-95 text-white font-semibold text-sm px-7 py-2.5 min-h-[44px] rounded-full shadow-[var(--shadow-soft-cta)] transition-all duration-200 cursor-pointer active:scale-[0.97]'
              }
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
