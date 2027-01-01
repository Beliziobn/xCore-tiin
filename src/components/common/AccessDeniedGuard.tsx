import React from 'react';
import type { UserAccount } from '../../types';
import { SigreIcon } from '../ui/SigreIcon';

interface AccessDeniedGuardProps {
  currentUser: UserAccount | null;
  attemptedView: string;
  reason?: string;
  onNavigateToOwnProfile: () => void;
  onBackToHome: () => void;
  onLogout: () => void;
  onNavigateToLogin?: () => void;
}

function resolveRequiredRoleLine(attemptedView: string, hasUser: boolean): string {
  if (!hasUser) return 'Inicie sessão para aceder.';
  const view = String(attemptedView || '').toLowerCase();
  if (view.startsWith('admin-')) return 'Exclusivo para Direcção Municipal.';
  if (view.startsWith('diretor-')) return 'Exclusivo para Direcção Escolar.';
  if (view.startsWith('professor-')) return 'Exclusivo para Docentes.';
  return 'Exclusivo para Direcção Escolar.';
}

export const AccessDeniedGuard: React.FC<AccessDeniedGuardProps> = ({
  currentUser,
  attemptedView,
  onBackToHome,
  onLogout,
  onNavigateToLogin,
}) => {
  const subtitle = resolveRequiredRoleLine(attemptedView, Boolean(currentUser));

  return (
    <div
      id="access-denied-container"
      className="w-full min-h-[calc(100vh-160px)] flex items-center justify-center p-4 sm:p-6 bg-[#F3F5F8]"
    >
      <div className="w-full max-w-[400px] bg-[#FFFFFF] border border-[#E8E8ED] rounded-[24px] p-8 text-center shadow-[var(--shadow-soft-card)]">
        <div className="w-12 h-12 mx-auto rounded-full bg-[#F3F5F8] text-[#1E2024] flex items-center justify-center">
          <SigreIcon name="lock" size={22} />
        </div>

        <h1 className="mt-5 text-[19px] font-semibold tracking-[-0.02em] text-[#1E2024] leading-snug">
          Acesso restrito
        </h1>

        <p className="mt-2 text-[13.5px] text-[#6E6E73]">
          {subtitle}
        </p>

        <div className="mt-7 flex flex-col items-center gap-3">
          {!currentUser && onNavigateToLogin ? (
            <>
              <button
                id="btn-access-guard-login"
                type="button"
                onClick={onNavigateToLogin}
                className="w-full h-11 px-5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] active:scale-[0.98] text-[#FFFFFF] text-[13.5px] font-semibold transition-all cursor-pointer inline-flex items-center justify-center"
              >
                Iniciar sessão
              </button>
              <button
                id="btn-access-guard-home"
                type="button"
                onClick={onBackToHome}
                className="text-[12.5px] font-medium text-[#6E6E73] hover:text-[#1E2024] transition-colors cursor-pointer py-1"
              >
                Ir para o início
              </button>
            </>
          ) : (
            <>
              <button
                id="btn-access-guard-home"
                type="button"
                onClick={onBackToHome}
                className="w-full h-11 px-5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] active:scale-[0.98] text-[#FFFFFF] text-[13.5px] font-semibold transition-all cursor-pointer inline-flex items-center justify-center"
              >
                Ir para o início
              </button>
              {currentUser && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="text-[12.5px] font-medium text-[#6E6E73] hover:text-[#1E2024] transition-colors cursor-pointer py-1"
                >
                  Terminar sessão
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
