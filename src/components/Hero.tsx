import React, { useEffect, useRef } from 'react';
import { Box, GraduationCap } from 'lucide-react';
import heroImg from '../assets/images/biblioteca_escolar.svg';
import { SectionShader } from './SectionShader';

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

const SERVICE_TAGS = [
  ['Gestão', 'Turmas', 'Relatórios'],
  ['Horários', 'Avaliações'],
];

export const Hero: React.FC<HeroProps> = React.memo(({
  onOpenGetStarted,
  greeting,
  isLoggedIn,
  customTitle,
  customSubtitle,
  breadcrumbs,
  badge,
  compact,
  cargoBadge,
  cargoUnit,
}) => {
  const floatCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Inner pages with customTitle do not use parallax — skip attaching any scroll listener
    if (customTitle) return;
    let ticking = false;
    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        if (floatCardRef.current) {
          const offset = Math.min(7, window.scrollY * 0.015);
          floatCardRef.current.style.transform = `translate3d(0, ${offset}px, 0)`;
        }
        ticking = false;
      });
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [customTitle]);

  /* ---------------------------------------------------------------------
   * Inner-page banner (coral). Kept for every page that passes customTitle.
   * ------------------------------------------------------------------- */
  if (customTitle) {
    return (
      <section
        id="ucore-hero-section"
        className={`relative w-full bg-[#f75142] border-b border-[#e04436] px-4 sm:px-8 lg:px-16 overflow-hidden ${
          compact === 'ultra'
            ? 'pt-3 sm:pt-4 pb-3.5 sm:pb-5 min-h-[88px] sm:min-h-[108px]'
            : compact
            ? 'pt-4 sm:pt-6 pb-4 sm:pb-8 min-h-[108px] sm:min-h-[140px]'
            : 'pt-5 sm:pt-10 pb-6 sm:pb-12'
        }`}
      >
        <div className="max-w-6xl mx-auto relative z-10 text-white">
          {(badge || (breadcrumbs && breadcrumbs.length > 0)) && (
            <div className={`flex flex-wrap items-center gap-3 ${compact ? 'mb-2' : 'mb-3'}`}>
              {badge && (
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white/90">
                  {badge}
                </span>
              )}
              {badge && breadcrumbs && breadcrumbs.length > 0 && (
                <span className="text-white/40 text-xs">•</span>
              )}
              {breadcrumbs && breadcrumbs.length > 0 && (
                <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-medium text-white/80 flex-wrap">
                  {breadcrumbs.map((crumb, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <span className="opacity-50">/</span>}
                      {crumb.onClick ? (
                        <button
                          type="button"
                          onClick={crumb.onClick}
                          className="hover:text-white transition-colors cursor-pointer hover:underline text-white/85"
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

          <h1 className={`font-bold tracking-tight leading-tight text-white break-words ${
            compact ? 'text-xl sm:text-3xl' : 'text-2xl sm:text-4xl'
          }`}>
            {customTitle}
          </h1>
          {customSubtitle && (
            <p className={`font-normal text-white/85 leading-relaxed max-w-2xl break-words ${
              compact ? 'mt-1 text-xs sm:text-sm' : 'mt-2 text-sm sm:text-base'
            }`}>
              {customSubtitle}
            </p>
          )}
        </div>
      </section>
    );
  }

  const renderHoverWords = (text: string) => {
    let charOffset = 0;
    const words = text.split(/\s+/).filter(Boolean);
    return words.map((word, wordIdx) => {
      const wordNode = (
        <span key={wordIdx} className="inline-block whitespace-nowrap">
          {word.split('').map((char, charIdx) => {
            const idx = charOffset++;
            return (
              <span
                key={charIdx}
                className="hover-char"
                style={{ '--i': idx } as React.CSSProperties}
              >
                {char}
              </span>
            );
          })}
        </span>
      );
      charOffset += 1;
      return (
        <React.Fragment key={wordIdx}>
          {wordIdx > 0 && ' '}
          {wordNode}
        </React.Fragment>
      );
    });
  };

  /* ---------------------------------------------------------------------
   * Homepage hero (white) — matches the Sigre reference composition.
   * ------------------------------------------------------------------- */
  return (
    <section
      id="sigre-hero-section"
      className="relative w-full bg-background overflow-hidden px-4 sm:px-6 lg:px-8 pt-8 sm:pt-16 pb-12 sm:pb-20"
    >
      <SectionShader variant="subtle" className="opacity-70" />
      <div className="max-w-5xl mx-auto flex flex-col items-center relative z-10">
        {/* Heading */}
        <div className="text-center reveal-up w-full px-1">
          <h1
            className="hero-heading font-extrabold tracking-[-0.02em] leading-[1.12] text-balance break-words"
            style={{
              fontFamily: "'Manrope', 'Inter', sans-serif",
              fontWeight: 800,
              fontSize: 'clamp(1.75rem, 6.8vw, 4.5rem)',
              letterSpacing: '-0.02em',
              color: 'var(--navy)',
              margin: 0,
            }}
          >
            <span className="hover-text">
              {renderHoverWords(greeting || 'Sigre')}
            </span>
          </h1>
          <p
            className="hero-subtitle text-pretty px-2"
            style={{
              margin: '0.65rem 0 0',
              fontSize: 'clamp(0.95rem, 2.2vw, 1.3rem)',
              color: 'rgba(14, 27, 44, 0.55)',
            }}
          >
            Gestão escolar simples e integrada
          </p>
          {isLoggedIn && (cargoBadge || cargoUnit) && (
            <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2 px-4 py-1.5 rounded-full bg-[#F5F5F7] border border-[#E5E5EA] text-xs font-semibold text-[#1D1D1F] max-w-full">
              {cargoBadge && <span className="font-bold">{cargoBadge}</span>}
              {cargoBadge && cargoUnit && <span className="text-[#86868B]">•</span>}
              {cargoUnit && <span className="text-[#6E6E73] break-words">{cargoUnit}</span>}
            </div>
          )}
        </div>

        {/* Hero Image Showcase with White Contour and Attached Centered Stat Cards */}
        <div className="mt-8 sm:mt-16 w-full max-w-4xl px-0 sm:px-8 reveal-up" data-reveal-delay="0.15">
          <div
            ref={floatCardRef}
            className="relative w-full will-change-transform"
          >
            {/* ---- Central photo with clean Dieter Rams 1px border and 14px radius ---- */}
            <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] rounded-[14px] overflow-hidden border border-[#E5E5EA] bg-[#F5F5F7]">
              <img
                src={heroImg}
                alt="Biblioteca escolar e centro de documentação pedagógica"
                title="Biblioteca escolar e centro de documentação pedagógica"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
            </div>

            {/* ---- Attached Stat Cards: responsive grid below image on mobile (< sm), floating overlays on >= sm ---- */}
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:mt-0 sm:contents">
              {/* Dark Anchor Stat Card — Top-Left */}
              <div
                className="sm:absolute sm:z-20 sm:-top-6 sm:-left-6 bg-[#1D1D1F] text-white rounded-[14px] p-3.5 sm:p-5 flex flex-col items-center justify-center text-center sm:min-w-[136px] border border-[#1D1D1F]"
              >
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-white/10 flex items-center justify-center mb-1.5 sm:mb-2 mx-auto">
                  <Box className="w-4 h-4 text-white" strokeWidth={2} />
                </div>
                <div className="text-lg sm:text-2xl font-bold text-white leading-none tracking-tight text-center tabular-nums">
                  +2.5k
                </div>
                <div className="mt-1 text-[11px] sm:text-xs font-medium text-white/70 text-center">
                  Alunos ativos
                </div>
              </div>

              {/* White Stat Card — Bottom-Left (.rams-card) */}
              <div
                className="rams-card sm:absolute sm:z-20 sm:-bottom-6 sm:-left-6 flex flex-col items-center justify-center text-center sm:min-w-[130px]"
              >
                <GraduationCap className="w-5 h-5 sm:w-6 sm:h-6 text-[#1D1D1F] mb-1.5 mx-auto" strokeWidth={2} />
                <div className="text-lg sm:text-2xl font-bold text-[#1D1D1F] leading-none tracking-tight text-center tabular-nums">
                  98%
                </div>
                <div className="mt-1 text-[11px] sm:text-xs font-medium text-[#6E6E73] text-center">
                  Satisfação
                </div>
              </div>

              {/* Service Tags Card — Bottom-Right (desktop overlay only to keep mobile Hero clean) */}
              <div
                className="hidden sm:flex rams-card sm:absolute sm:z-20 sm:-bottom-6 sm:-right-6 flex-col items-center justify-center text-center sm:w-auto sm:max-w-xs"
              >
                <div className="flex flex-col items-center gap-1.5 w-full">
                  {SERVICE_TAGS.map((row, i) => (
                    <div key={i} className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                      {row.map((tag) => (
                        <span
                          key={tag}
                          className="rams-badge-clean"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* CTA */}
        {!isLoggedIn && (
          <button
            id="hero-comecar-btn"
            onClick={onOpenGetStarted}
            className="mt-8 sm:mt-14 w-full sm:w-auto bg-[#1D1D1F] hover:bg-black text-white font-semibold text-base px-8 sm:px-12 py-3.5 min-h-[48px] rounded-[14px] border border-[#1D1D1F] transition-colors duration-200 cursor-pointer active:scale-[0.98]"
          >
            Começar
          </button>
        )}
      </div>
    </section>
  );
});

Hero.displayName = 'Hero';
