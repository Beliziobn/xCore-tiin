import React from 'react';
import { ShieldAlert, ArrowLeft, User, Lock, LogOut, CheckCircle2, LogIn } from 'lucide-react';
import type { UserAccount } from '../../types';
import { getOwnProfileViewForUser, getViewTitle } from '../../utils/authGuard';

interface AccessDeniedGuardProps {
  currentUser: UserAccount | null;
  attemptedView: string;
  reason?: string;
  onNavigateToOwnProfile: () => void;
  onBackToHome: () => void;
  onLogout: () => void;
  onNavigateToLogin?: () => void;
}

export const AccessDeniedGuard: React.FC<AccessDeniedGuardProps> = ({
  currentUser,
  attemptedView,
  reason,
  onNavigateToOwnProfile,
  onBackToHome,
  onLogout,
  onNavigateToLogin,
}) => {
  const attemptedTitle = getViewTitle(attemptedView);

  // Unauthenticated visitor attempting to access a protected area
  if (!currentUser) {
    return (
      <div
        id="access-denied-container"
        className="w-full min-h-[calc(100vh-160px)] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 bg-slate-50/70"
      >
        <div className="max-w-xl w-full bg-white rounded-3xl border border-slate-200 shadow-[0_20px_50px_rgba(0,33,51,0.08)] overflow-hidden">
          {/* Header Alert Strip */}
          <div className="bg-[#f75142] text-white p-6 sm:p-8 text-center flex flex-col items-center">
            <div className="w-12 h-12 rounded-2xl bg-white/15 text-white flex items-center justify-center mb-3">
              <Lock className="w-6 h-6" strokeWidth={2.2} />
            </div>

            <h2 className="text-xl font-bold text-white tracking-tight">
              Inicie Sessão para Continuar
            </h2>

            <p className="text-xs sm:text-sm text-white/90 mt-1.5 max-w-md">
              {reason || 'Esta área requer sessão iniciada.'}
            </p>
          </div>

          {/* Account Details Box */}
          <div className="p-6 sm:p-7 space-y-4">
            <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-500">Área solicitada</span>
              <span className="font-bold text-slate-800">{attemptedTitle}</span>
            </div>

            {/* Action Buttons */}
            <div className="pt-1 flex flex-col sm:flex-row gap-3">
              {onNavigateToLogin && (
                <button
                  id="btn-access-guard-login"
                  type="button"
                  onClick={onNavigateToLogin}
                  className="flex-1 bg-[#f75142] hover:brightness-95 text-white font-semibold text-xs py-3 px-4 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Iniciar Sessão</span>
                </button>
              )}

              <button
                id="btn-access-guard-home"
                type="button"
                onClick={onBackToHome}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs py-3 px-4 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Início</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const roleLabel =
    currentUser.role === 'admin'
      ? 'Administrador (DME)'
      : currentUser.role === 'diretor'
      ? 'Director(a) Escolar'
      : currentUser.role === 'professor'
      ? 'Professor(a)'
      : 'Aluno(a)';

  return (
    <div
      id="access-denied-container"
      className="w-full min-h-[calc(100vh-160px)] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 bg-slate-50/70"
    >
      <div className="max-w-xl w-full bg-white rounded-3xl border border-rose-200/80 shadow-[0_20px_50px_rgba(247,81,66,0.08)] overflow-hidden">
        {/* Header Alert Strip */}
        <div className="bg-rose-50 border-b border-rose-100 p-6 sm:p-7 text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center mb-3">
            <ShieldAlert className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>

          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            Acesso não autorizado
          </h2>

          <p className="text-xs sm:text-sm text-slate-600 mt-1.5 max-w-md">
            {reason || 'Esta área não pertence ao seu perfil.'}
          </p>
        </div>

        {/* Account Details Box */}
        <div className="p-6 sm:p-7 space-y-4">
          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <span className="font-semibold text-slate-500">Sessão</span>
              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-700" />
                {currentUser.firstName} {currentUser.lastName} ({roleLabel})
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="font-semibold text-slate-500">Área bloqueada</span>
              <span className="font-bold text-rose-700">{attemptedTitle}</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              id="btn-access-guard-own-profile"
              type="button"
              onClick={onNavigateToOwnProfile}
              className="flex-1 bg-[#f75142] hover:brightness-95 text-white font-semibold text-xs py-3.5 px-4 rounded-full shadow-[var(--shadow-soft-cta)] transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <User className="w-4 h-4" />
              <span>Ir para o Meu Perfil</span>
            </button>

            <button
              id="btn-access-guard-home"
              type="button"
              onClick={onBackToHome}
              className="flex-1 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs py-3.5 px-4 rounded-full transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Painel Principal</span>
            </button>
          </div>

          <div className="text-center pt-2">
            <button
              type="button"
              onClick={onLogout}
              className="text-xs font-semibold text-[#6E6E73] hover:text-[#f75142] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Terminar Sessão</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
