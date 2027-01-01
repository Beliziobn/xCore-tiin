import React from 'react';
import { BrandFlameIcon } from '../ui/BrandFlameIcon';
import { SigreIcon } from '../ui/SigreIcon';
import { triggerHaptic } from '../../utils/haptics';

interface PublicLandingPageProps {
  onAcessarPlataforma?: () => void;
  onNavigateAuth?: (mode: 'login' | 'register') => void;
  onNavigateMaps?: () => void;
  onOpenQuickServices?: () => void;
}

export const PublicLandingPage: React.FC<PublicLandingPageProps> = ({
  onAcessarPlataforma,
  onNavigateAuth,
  onNavigateMaps,
  onOpenQuickServices,
}) => {
  const handleLogin = () => {
    triggerHaptic('selection');
    if (onNavigateAuth) {
      onNavigateAuth('login');
    } else {
      onAcessarPlataforma?.();
    }
  };

  const handleRegister = () => {
    triggerHaptic('selection');
    if (onNavigateAuth) {
      onNavigateAuth('register');
    } else {
      onAcessarPlataforma?.();
    }
  };

  return (
    <div
      id="public-landing-root"
      className="min-h-[100dvh] w-full bg-[#F3F5F8] text-[#1E2024] flex flex-col justify-center items-center px-4 sm:px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] selection:bg-[#E05A4F] selection:text-white"
    >
      <main id="hero-public-landing" className="w-full max-w-[420px] sigre-step-enter">
        <div className="bg-[#FFFFFF] rounded-[24px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] px-6 py-8 sm:px-8 sm:py-9 flex flex-col items-center text-center">
          {/* Brand Emblem */}
          <div className="w-16 h-16 rounded-[18px] bg-[#FDECEB] flex items-center justify-center mb-5">
            <BrandFlameIcon size={38} flameColor="#E05A4F" />
          </div>

          {/* Institutional Title */}
          <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-[#1E2024] leading-tight">
            SIGRE
          </h1>
          <p className="mt-2 text-[14.5px] leading-[1.45] text-[#6E6E73] max-w-[290px]">
            Sistema Integrado de Gestão Escolar da Direcção Municipal da Educação.
          </p>

          {/* Primary Actions */}
          <div className="w-full mt-8 space-y-3">
            <button
              type="button"
              id="landing-login-btn"
              onClick={handleLogin}
              className="w-full min-h-[50px] rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-[15px] font-semibold shadow-[0_10px_24px_-6px_rgba(224,90,79,0.38)] transition-all duration-150 active:scale-[0.98] cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <span>Entrar</span>
              <SigreIcon name="arrow_forward" size={18} className="text-white" />
            </button>

            <button
              type="button"
              id="landing-register-btn"
              onClick={handleRegister}
              className="w-full min-h-[48px] rounded-full bg-[#FFFFFF] border border-[#E8E8ED] hover:bg-[#F3F5F8] text-[#1E2024] text-[14.5px] font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer"
            >
              Criar conta
            </button>
          </div>

          {/* Public Services */}
          {(onOpenQuickServices || onNavigateMaps) && (
            <div className="w-full mt-6 pt-5 border-t border-[#E8E8ED] flex flex-col gap-2">
              {onOpenQuickServices && (
                <button
                  type="button"
                  id="landing-quick-services-btn"
                  onClick={() => {
                    triggerHaptic('selection');
                    onOpenQuickServices();
                  }}
                  className="w-full min-h-[44px] px-4 rounded-[14px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-[13.5px] font-medium inline-flex items-center justify-between transition-all duration-150 active:scale-[0.98] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <SigreIcon name="assignment" size={17} className="text-[#E05A4F]" />
                    <span>Serviços Rápidos</span>
                  </span>
                  <SigreIcon name="chevron_right" size={17} className="text-[#6E6E73]" />
                </button>
              )}

              {onNavigateMaps && (
                <button
                  type="button"
                  id="landing-maps-btn"
                  onClick={() => {
                    triggerHaptic('selection');
                    onNavigateMaps();
                  }}
                  className="w-full min-h-[44px] px-4 rounded-[14px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-[13.5px] font-medium inline-flex items-center justify-between transition-all duration-150 active:scale-[0.98] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <SigreIcon name="location_on" size={17} className="text-[#E05A4F]" />
                    <span>Mapa de Escolas</span>
                  </span>
                  <SigreIcon name="chevron_right" size={17} className="text-[#6E6E73]" />
                </button>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
