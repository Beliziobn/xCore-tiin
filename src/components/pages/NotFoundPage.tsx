import React from 'react';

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

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onNavigateHome }) => {
  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
    } else {
      onNavigateHome();
    }
  };

  return (
    <div
      id="sigre-not-found-page"
      className="min-h-[82vh] w-full bg-[#F3F5F8] text-[#1E2024] flex items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-[400px] bg-[#FFFFFF] border border-[#E8E8ED] rounded-[24px] p-8 text-center shadow-[var(--shadow-soft-card)]">
        <p className="text-[13px] font-semibold tabular-nums text-[#6E6E73]">
          404
        </p>

        <h1 className="mt-3 text-[20px] font-semibold tracking-[-0.02em] text-[#1E2024] leading-snug">
          Página não encontrada
        </h1>

        <div className="mt-7 flex flex-col items-center gap-3">
          <button
            type="button"
            id="not-found-btn-home"
            onClick={onNavigateHome}
            className="w-full h-11 px-5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] active:scale-[0.98] text-[#FFFFFF] text-[13.5px] font-semibold transition-all cursor-pointer inline-flex items-center justify-center"
          >
            Voltar ao início
          </button>

          <button
            type="button"
            id="not-found-btn-back"
            onClick={handleBack}
            className="text-[12.5px] font-medium text-[#6E6E73] hover:text-[#1E2024] transition-colors cursor-pointer py-1"
          >
            Página anterior
          </button>
        </div>
      </div>
    </div>
  );
};
