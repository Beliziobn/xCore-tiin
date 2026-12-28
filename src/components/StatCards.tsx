import React from 'react';
import type { SessionCard, SessionProfile } from '../types';
import { StatCardItem } from './StatCardItem';
import { SigreIcon } from './ui/SigreIcon';
import { useAppEnvironment } from '../utils/appEnvironment';

export interface QuickAccessTile {
  view: string;
  label: string;
  icon: string;
  primary?: boolean;
}

interface StatCardsProps {
  session: SessionProfile;
  onSelectCard: (card: SessionCard) => void;
  quickTiles?: QuickAccessTile[];
  onNavigateTile?: (view: string) => void;
  isNativeAppShell?: boolean;
}

export const StatCards: React.FC<StatCardsProps> = ({
  session,
  onSelectCard,
  quickTiles = [],
  onNavigateTile,
  isNativeAppShell,
}) => {
  const appEnv = useAppEnvironment();
  const isNative = isNativeAppShell ?? appEnv.isNativeAppShell;

  const handleCardClick = (card: SessionCard) => {
    onSelectCard(card);
  };

  const primaryCards = session.cards.slice(0, 4);
  const overflowCards = session.cards.slice(4);
  const hasQuickTiles = quickTiles.length > 0 && Boolean(onNavigateTile);

  /* =====================================================================
   * 1. VERSÃO APP NATIVO (Material Design 3 Light plano)
   * ===================================================================== */
  if (isNative) {
    return (
      <section
        id="stats-section"
        data-ui-mode="native-md3"
        className="reveal-up relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 sm:pt-3 pb-6 sm:pb-8"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className={`${hasQuickTiles ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col gap-3 sm:gap-4`}>
            <div className={`grid grid-cols-2 ${hasQuickTiles ? '' : 'lg:grid-cols-4'} gap-3 sm:gap-4 flex-1`}>
              {primaryCards.map((card, index) => (
                <StatCardItem
                  key={card.id}
                  card={card}
                  featured={index === 0}
                  onSelect={handleCardClick}
                  showPercentages={session.settings?.showPercentages !== false}
                  isNativeAppShell={true}
                />
              ))}
            </div>

            {overflowCards.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                {overflowCards.map((card) => (
                  <StatCardItem
                    key={card.id}
                    card={card}
                    compact
                    onSelect={handleCardClick}
                    showPercentages={session.settings?.showPercentages !== false}
                    isNativeAppShell={true}
                  />
                ))}
              </div>
            )}
          </div>

          {hasQuickTiles && onNavigateTile && (
            <div className="lg:col-span-5 bg-[#FFFFFF] rounded-none md:rounded-[24px] md:border md:border-[#E1E3E8] p-0 md:p-6 text-left flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3 md:mb-4">
                <h2 className="text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[#1F1F1F] m-0">
                  Acesso Rápido
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-2.5 flex-1">
                {quickTiles.map((tile) => (
                  <button
                    key={tile.view}
                    type="button"
                    onClick={() => onNavigateTile(tile.view)}
                    className={`group min-h-[56px] md:min-h-[72px] rounded-[16px] px-3.5 py-3 md:p-4 text-left transition-colors cursor-pointer border flex items-center justify-between gap-2.5 active:scale-[0.98] ${
                      tile.primary
                        ? 'bg-[#FDECEB] border-[#E05A4F]/25 text-[#1F1F1F] hover:bg-[#FADFD9]'
                        : 'bg-[#F3F5F8] border-[#E1E3E8] text-[#1F1F1F] hover:bg-[#EAECEF]'
                    }`}
                  >
                    <span
                      className={`text-[13.5px] md:text-[14px] font-semibold leading-tight line-clamp-2 min-w-0 ${
                        tile.primary ? 'text-[#8E2B23]' : 'text-[#1F1F1F]'
                      }`}
                    >
                      {tile.label}
                    </span>
                    <span
                      className={`w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors bg-[#FFFFFF] ${
                        tile.primary ? 'text-[#C94237]' : 'text-[#E05A4F]'
                      }`}
                    >
                      <SigreIcon name={tile.icon} size={20} hoverEffect="pop" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }

  /* =====================================================================
   * 2. VERSÃO SITE WEB CLÁSSICO (#F2F2F7 / cartões brancos elevados / #f75142)
   * ===================================================================== */
  return (
    <section
      id="stats-section"
      data-ui-mode="classic-web"
      className="reveal-up relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 sm:pt-3 pb-6 sm:pb-8"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className={`${hasQuickTiles ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col gap-3 sm:gap-4`}>
          <div className={`grid grid-cols-2 ${hasQuickTiles ? '' : 'lg:grid-cols-4'} gap-3 sm:gap-4 flex-1`}>
            {primaryCards.map((card, index) => (
              <StatCardItem
                key={card.id}
                card={card}
                featured={index === 0}
                onSelect={handleCardClick}
                showPercentages={session.settings?.showPercentages !== false}
                isNativeAppShell={false}
              />
            ))}
          </div>

          {overflowCards.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
              {overflowCards.map((card) => (
                <StatCardItem
                  key={card.id}
                  card={card}
                  compact
                  onSelect={handleCardClick}
                  showPercentages={session.settings?.showPercentages !== false}
                  isNativeAppShell={false}
                />
              ))}
            </div>
          )}
        </div>

        {hasQuickTiles && onNavigateTile && (
          <div className="lg:col-span-5 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] border border-black/[0.04] p-5 md:p-6 text-left flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-3 md:mb-4">
              <h2 className="text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[#232529] m-0">
                Acesso Rápido
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5 flex-1">
              {quickTiles.map((tile) => (
                <button
                  key={tile.view}
                  type="button"
                  onClick={() => onNavigateTile(tile.view)}
                  className={`group min-h-[56px] md:min-h-[72px] rounded-[18px] px-3.5 py-3 md:p-4 text-left transition-all cursor-pointer border flex items-center justify-between gap-2.5 active:scale-[0.98] ${
                    tile.primary
                      ? 'bg-[#f75142]/10 border-[#f75142]/20 text-[#232529] hover:bg-[#f75142]/15'
                      : 'bg-[#F2F2F7] border-black/[0.04] text-[#232529] hover:bg-[#E8E8ED]'
                  }`}
                >
                  <span
                    className={`text-[13.5px] md:text-[14px] font-semibold leading-tight line-clamp-2 min-w-0 ${
                      tile.primary ? 'text-[#f75142]' : 'text-[#232529]'
                    }`}
                  >
                    {tile.label}
                  </span>
                  <span
                    className={`w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors shadow-[0_2px_6px_rgba(35,37,41,0.06)] ${
                      tile.primary
                        ? 'bg-[#f75142] text-white'
                        : 'bg-white text-[#f75142]'
                    }`}
                  >
                    <SigreIcon name={tile.icon} size={20} hoverEffect="pop" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
