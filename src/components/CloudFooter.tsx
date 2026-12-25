import React from 'react';
import { ArrowUp, GraduationCap, HelpCircle, Cookie } from 'lucide-react';

interface CloudFooterProps {
  onOpenAbout: () => void;
  onOpenTerms: () => void;
  onOpenPrivacy?: () => void;
  onOpenSecurity?: () => void;
  onOpenCookieSettings?: () => void;
  onOpenCases?: () => void;
  onOpenFAQ?: () => void;
  onOpenMaps?: () => void;
  onOpenQuickServices?: () => void;
  onOpenSupport: () => void;
  onSupport?: () => void;
}

export const CloudFooter: React.FC<CloudFooterProps> = React.memo(({
  onOpenAbout,
  onOpenTerms,
  onOpenPrivacy,
  onOpenSecurity,
  onOpenCookieSettings,
  onOpenFAQ,
  onOpenMaps,
  onOpenQuickServices,
  onSupport,
  onOpenSupport,
}) => {
  const handleSupport = onOpenSupport || onSupport;
  const handlePrivacy = onOpenPrivacy || onOpenTerms;
  const handleSecurity = onOpenSecurity || onOpenAbout;
  const handleFAQ = onOpenFAQ || handleSupport;
  const handleMaps = onOpenMaps || onOpenAbout;
  const handleQuickServices = onOpenQuickServices || onOpenAbout;
  const handleCookies = () => {
    if (onOpenCookieSettings) {
      onOpenCookieSettings();
    } else {
      window.dispatchEvent(new CustomEvent('open-sigre-cookie-preferences'));
    }
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer
      id="sigre-footer"
      className="relative w-full mt-14 sm:mt-20 bg-transparent no-print print:hidden"
    >
      {/* Curved top transition in brand coral with light floating back-to-top button */}
      <div className="relative w-full leading-none select-none -mb-1">
        <button
          id="footer-back-to-top"
          type="button"
          onClick={scrollToTop}
          aria-label="Voltar ao início da página"
          title="Voltar ao topo"
          className="absolute z-20 right-6 sm:right-auto sm:left-[77%] md:left-[78%] top-0 sm:top-1 md:top-2 sm:-translate-x-1/2 -translate-y-1/2 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white hover:bg-[#FBFBFD] border border-[#E8E8ED] text-[#232529] shadow-[0_8px_20px_rgba(35,37,41,0.16)] active:scale-95 transition-all duration-200 flex items-center justify-center cursor-pointer group"
        >
          <ArrowUp className="w-4 h-4 text-[#232529] group-hover:-translate-y-0.5 transition-transform stroke-[2.2]" />
        </button>

        <svg
          id="sigre-footer-curve-svg"
          viewBox="0 0 1440 90"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-9 sm:h-12 md:h-14 block"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M 0,90 L 0,68 C 0,38 32,18 78,16 L 1080,4 C 1115,3 1360,10 1400,28 C 1426,38 1440,54 1440,78 L 1440,90 Z"
            fill="#f75142"
          />
        </svg>
      </div>

      {/* Main Footer Container in brand coral with high-contrast white text (>= 90% opacity) */}
      <div className="bg-[#f75142] text-white border-t border-[#f75142]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-10 border-b border-white/20">
            {/* Brand column */}
            <div className="md:col-span-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-white/20 text-white flex items-center justify-center shrink-0">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-lg font-semibold tracking-[-0.02em] text-white leading-tight">
                    SIGRE
                  </div>
                  <span className="text-xs font-medium text-white/95 block mt-0.5">
                    Sistema Integrado de Gestão Escolar
                  </span>
                </div>
              </div>
            </div>

            {/* Plataforma column */}
            <div className="md:col-span-4 space-y-3">
              <h4 className="text-xs font-semibold tracking-wide text-white">
                Plataforma
              </h4>
              <ul className="space-y-2.5 text-sm">
                <li>
                  <button
                    id="footer-link-sobre"
                    type="button"
                    onClick={onOpenAbout}
                    className="text-white/95 hover:text-white transition-colors cursor-pointer text-left font-medium"
                  >
                    Sobre o Sistema
                  </button>
                </li>
                <li>
                  <button
                    id="footer-link-mapas-escolas"
                    type="button"
                    onClick={handleMaps}
                    className="text-white/95 hover:text-white transition-colors cursor-pointer text-left font-medium"
                  >
                    Mapa de Escolas e Rotas
                  </button>
                </li>
                <li>
                  <button
                    id="footer-link-servicos-rapidos"
                    type="button"
                    onClick={handleQuickServices}
                    className="text-white/95 hover:text-white transition-colors cursor-pointer text-left font-medium"
                  >
                    Serviços Rápidos
                  </button>
                </li>
              </ul>
            </div>

            {/* Suporte column */}
            <div className="md:col-span-3 space-y-3">
              <h4 className="text-xs font-semibold tracking-wide text-white">
                Suporte
              </h4>
              <ul className="space-y-3 text-sm">
                <li>
                  <button
                    id="footer-link-faq"
                    type="button"
                    onClick={handleFAQ}
                    className="text-white/95 hover:text-white transition-colors cursor-pointer text-left font-medium"
                  >
                    Perguntas Frequentes
                  </button>
                </li>
                <li>
                  <button
                    id="footer-link-contact"
                    type="button"
                    onClick={handleSupport}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/18 hover:bg-white/28 border border-white/30 text-xs font-medium text-white transition-colors cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-white" />
                    <span>Central de Apoio</span>
                  </button>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom legal bar */}
          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-white/95">
            <p className="text-center sm:text-left font-medium">
              © 2026 SIGRE. Todos os direitos reservados.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-5 font-medium">
              <button
                type="button"
                onClick={onOpenTerms}
                className="text-white/95 hover:text-white transition-colors cursor-pointer"
              >
                Termos
              </button>
              <button
                type="button"
                onClick={handlePrivacy}
                className="text-white/95 hover:text-white transition-colors cursor-pointer"
              >
                Privacidade
              </button>
              <button
                type="button"
                onClick={handleSecurity}
                className="text-white/95 hover:text-white transition-colors cursor-pointer"
              >
                Segurança
              </button>
              <button
                type="button"
                onClick={handleCookies}
                className="text-white/95 hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <Cookie className="w-3.5 h-3.5 text-white" />
                <span>Cookies</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
});
CloudFooter.displayName = 'CloudFooter';
