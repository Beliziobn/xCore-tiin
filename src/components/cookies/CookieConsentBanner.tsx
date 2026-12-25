import React, { useState, useEffect } from 'react';
import { Cookie, ShieldCheck, Check, X, SlidersHorizontal, ChevronRight, Lock, Eye, BarChart3 } from 'lucide-react';

export interface CookiePreferences {
  necessary: boolean; // always true
  functional: boolean;
  analytics: boolean;
  timestamp: string;
}

const STORAGE_KEY = 'ucore_cookie_consent_v1';

interface CookieConsentBannerProps {
  onNavigateToPrivacy?: () => void;
  onNavigateToTerms?: () => void;
  onNavigateToSecurity?: () => void;
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({
  onNavigateToPrivacy,
  onNavigateToTerms,
  onNavigateToSecurity,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [preferences, setPreferences] = useState<CookiePreferences>({
    necessary: true,
    functional: true,
    analytics: false,
    timestamp: '',
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setPreferences(parsed);
      } else {
        // Small delay for smooth entry on initial visit
        const timer = setTimeout(() => {
          setIsVisible(true);
        }, 1200);
        return () => clearTimeout(timer);
      }
    } catch {
      setIsVisible(true);
    }
  }, []);

  // Listen for custom trigger to reopen cookie preferences anytime (e.g. from footer)
  useEffect(() => {
    const handleOpenTrigger = () => {
      setIsPreferencesOpen(true);
      setIsVisible(false);
    };
    window.addEventListener('open-sigre-cookie-preferences', handleOpenTrigger);
    return () => {
      window.removeEventListener('open-sigre-cookie-preferences', handleOpenTrigger);
    };
  }, []);

  const saveConsent = (prefs: CookiePreferences) => {
    const finalPrefs: CookiePreferences = {
      ...prefs,
      necessary: true,
      timestamp: new Date().toISOString(),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(finalPrefs));
    } catch {
      // ignore
    }
    setPreferences(finalPrefs);
    setIsVisible(false);
    setIsPreferencesOpen(false);
  };

  const handleAcceptAll = () => {
    saveConsent({
      necessary: true,
      functional: true,
      analytics: true,
      timestamp: new Date().toISOString(),
    });
  };

  const handleRejectNonEssential = () => {
    saveConsent({
      necessary: true,
      functional: false,
      analytics: false,
      timestamp: new Date().toISOString(),
    });
  };

  const handleSaveCustomPreferences = () => {
    saveConsent(preferences);
  };

  return (
    <>
      {/* 1. Floating Bottom Cookie Consent Banner */}
      {isVisible && !isPreferencesOpen && (
        <aside
          id="sigre-cookie-banner"
          aria-label="Consentimento de Cookies"
          className="fixed bottom-[88px] sm:bottom-6 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-xl z-50 bg-white/98 text-[#232529] backdrop-blur-md rounded-[24px] p-5 sm:p-6 shadow-[0_16px_40px_rgba(35,37,41,0.14)] border border-[#E8E8ED] animate-in fade-in slide-in-from-bottom-5 duration-300"
        >
          <div className="flex items-start gap-3.5 sm:gap-4">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
              <Cookie className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h3 className="text-sm sm:text-base font-semibold text-[#232529] tracking-tight flex items-center gap-2">
                  <span>Gestão de Cookies e Privacidade</span>
                  <span className="text-[11px] font-medium bg-[#F2F2F7] text-[#383B42] px-2.5 py-0.5 rounded-full border border-[#E8E8ED]">
                    APD Angola
                  </span>
                </h3>
              </div>

              <p className="text-xs text-[#383B42] leading-relaxed">
                A plataforma escolar <strong className="text-[#232529]">Sigre</strong> utiliza cookies essenciais para garantir a segurança da sessão, a escrituração de presenças e a integridade de dados institucionais. Não comercializamos dados de menores ou docentes.
              </p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6E6E73] mt-2 mb-4">
                {onNavigateToPrivacy && (
                  <button
                    onClick={onNavigateToPrivacy}
                    className="text-[#f75142] hover:text-[#f75142] underline font-semibold transition-colors cursor-pointer"
                  >
                    Política de Privacidade
                  </button>
                )}
                {onNavigateToSecurity && (
                  <button
                    onClick={onNavigateToSecurity}
                    className="text-[#383B42] hover:text-[#232529] underline transition-colors cursor-pointer"
                  >
                    Protecção de Dados
                  </button>
                )}
                {onNavigateToTerms && (
                  <button
                    onClick={onNavigateToTerms}
                    className="text-[#383B42] hover:text-[#232529] underline transition-colors cursor-pointer"
                  >
                    Termos
                  </button>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5">
                <button
                  id="btn-cookie-accept-all"
                  onClick={handleAcceptAll}
                  className="px-4 py-2.5 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold transition-all shadow-xs active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Aceitar Todos</span>
                </button>

                <button
                  id="btn-cookie-reject"
                  onClick={handleRejectNonEssential}
                  className="px-4 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-medium transition-all border border-[#E8E8ED] active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Apenas Essenciais</span>
                </button>

                <button
                  id="btn-cookie-preferences"
                  onClick={() => setIsPreferencesOpen(true)}
                  className="px-3.5 py-2.5 rounded-full text-[#383B42] hover:text-[#232529] hover:bg-[#F2F2F7] text-xs font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Configurar</span>
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* 2. Detailed Cookie Preferences Modal */}
      {isPreferencesOpen && (
        <div
          id="sigre-cookie-preferences-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#232529]/45 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div className="bg-white text-[#232529] rounded-[24px] max-w-xl w-full shadow-[0_24px_64px_rgba(35,37,41,0.18)] border border-[#E8E8ED] overflow-hidden flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="bg-white px-6 py-5 border-b border-[#E8E8ED] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[14px] bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/15 flex items-center justify-center">
                  <Cookie className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="cookie-modal-title" className="text-lg font-bold text-[#232529] tracking-tight">
                    Preferências de Cookies
                  </h3>
                  <p className="text-xs text-[#6E6E73] font-medium">
                    Personalize as categorias de armazenamento e privacidade escolar
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsPreferencesOpen(false)}
                className="p-2 rounded-full text-[#6E6E73] hover:text-[#232529] hover:bg-[#F2F2F7] transition-colors cursor-pointer"
                aria-label="Fechar configurações de cookies"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body with Cookie Categories */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs sm:text-sm">
              <p className="text-[#383B42] leading-relaxed">
                Em conformidade com a <strong>Lei n.º 22/11 (Protecção de Dados Pessoais de Angola)</strong>, garantimos transparência total no processamento de dados nas instituições escolares geridas pela plataforma Sigre.
              </p>

              {/* Category 1: Strictly Necessary (Always Active) */}
              <div className="p-4 rounded-[18px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#232529] shrink-0" />
                    <span className="font-semibold text-[#232529] text-sm">Cookies Estritamente Necessários</span>
                  </div>
                  <span className="text-[11px] font-semibold bg-[#F2F2F7] text-[#383B42] px-2.5 py-0.5 rounded-full border border-[#E8E8ED]">
                    Sempre Activos
                  </span>
                </div>
                <p className="text-xs text-[#6E6E73] leading-relaxed">
                  Indispensáveis para a autenticação segura de directores e professores, protecção contra falsificação de pedidos (CSRF) e manutenção da sessão. Não podem ser desactivados.
                </p>
              </div>

              {/* Category 2: Functional & School Preferences */}
              <div className="p-4 rounded-[18px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[#232529] shrink-0" />
                    <span className="font-semibold text-[#232529] text-sm">Preferências e Funcionalidades</span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preferences.functional}
                      onChange={(e) =>
                        setPreferences((prev) => ({ ...prev, functional: e.target.checked }))
                      }
                      className="sr-only peer"
                    />
                    <div className="w-10 h-6 bg-[#E8E8ED] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-[#E8E8ED] after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f75142]"></div>
                  </label>
                </div>
                <p className="text-xs text-[#6E6E73] leading-relaxed">
                  Memorizam filtros de salas de aula, turma activa seleccionada, estado do menu lateral e preferências de visualização de pautas pedagógicas para agilizar o trabalho docente.
                </p>
              </div>

              {/* Category 3: Analytics & Pedagogical Quality */}
              <div className="p-4 rounded-[18px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-[#f75142] shrink-0" />
                    <span className="font-semibold text-[#232529] text-sm">Métricas de Qualidade e Estabilidade</span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preferences.analytics}
                      onChange={(e) =>
                        setPreferences((prev) => ({ ...prev, analytics: e.target.checked }))
                      }
                      className="sr-only peer"
                    />
                    <div className="w-10 h-6 bg-[#E8E8ED] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-[#E8E8ED] after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f75142]"></div>
                  </label>
                </div>
                <p className="text-xs text-[#6E6E73] leading-relaxed">
                  Recolhem métricas agregadas e anónimas sobre a estabilidade da ligação nas escolas do município e tempos de resposta do sistema para apoiar manutenções técnicas.
                </p>
              </div>

              <div className="p-3.5 bg-[#F2F2F7] border border-[#E8E8ED] rounded-[16px] text-xs text-[#383B42] flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#f75142] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#232529]">Compromisso de Protecção à Infância:</strong> Nenhum dado de registo de menores de idade ou histórico disciplinar é monitorizado ou fornecido a redes de anunciantes.
                </span>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-[#F2F2F7] px-6 py-4 border-t border-[#E8E8ED] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <div className="text-[11px] text-[#6E6E73] text-center sm:text-left">
                Última actualização de consentimento:{' '}
                <span className="font-semibold text-[#232529]">
                  {preferences.timestamp
                    ? new Date(preferences.timestamp).toLocaleDateString('pt-AO')
                    : 'Pendente'}
                </span>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handleRejectNonEssential}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-full border border-[#E8E8ED] bg-white text-[#383B42] hover:bg-[#F2F2F7] text-xs font-medium transition-colors cursor-pointer"
                >
                  Recusar Opcionais
                </button>
                <button
                  type="button"
                  onClick={handleSaveCustomPreferences}
                  className="flex-1 sm:flex-none px-5 py-2.5 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold transition-all shadow-xs cursor-pointer"
                >
                  Guardar Preferências
                </button>
              </div>
            </div>

          </div>
        </div>
      )}
    </>
  );
};
