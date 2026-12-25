import React from 'react';
import type { SessionCard, SessionProfile } from '../types';
import { StatCardItem } from './StatCardItem';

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
}

export const StatCards: React.FC<StatCardsProps> = ({
  session,
  onSelectCard,
  quickTiles = [],
  onNavigateTile,
}) => {
  const handleCardClick = (card: SessionCard) => {
    onSelectCard(card);
  };

  const primaryCards = session.cards.slice(0, 4);
  const overflowCards = session.cards.slice(4);
  const hasQuickTiles = quickTiles.length > 0 && Boolean(onNavigateTile);

  return (
    <section
      id="stats-section"
      className="reveal-up relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-6 sm:pb-8"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        <div className={`${hasQuickTiles ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col gap-4 sm:gap-5`}>
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${hasQuickTiles ? '' : 'lg:grid-cols-4'} gap-4 sm:gap-5 flex-1`}>
            {primaryCards.map((card, index) => (
              <StatCardItem
                key={card.id}
                card={card}
                featured={index === 0}
                onSelect={handleCardClick}
                showPercentages={session.settings?.showPercentages !== false}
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
                />
              ))}
            </div>
          )}
        </div>

        {hasQuickTiles && onNavigateTile && (
          <div className="lg:col-span-5 bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-7 text-left flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-[18px] sm:text-xl font-semibold tracking-[-0.02em] text-[#232529] m-0">
                Acesso Rápido
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5 flex-1">
              {quickTiles.map((tile) => (
                <button
                  key={tile.view}
                  type="button"
                  onClick={() => onNavigateTile(tile.view)}
                  className={`group rounded-[20px] p-3.5 text-left transition-all cursor-pointer border-0 flex flex-col justify-between gap-3 active:scale-[0.97] ${
                    tile.primary
                      ? 'bg-[#f75142] text-white hover:brightness-95 shadow-[var(--shadow-soft-cta)]'
                      : 'bg-[#FBFBFD] hover:bg-[#F2F2F7] text-[#232529]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center ${
                        tile.primary
                          ? 'bg-white/20 text-white'
                          : 'bg-[#F2F2F7] group-hover:bg-white text-[#232529] group-hover:text-[#f75142] transition-colors'
                      }`}
                    >
                      <span
                        className="material-symbols-rounded ms-icon ms-icon-pop"
                        style={{ fontSize: 18 }}
                      >
                        {tile.icon}
                      </span>
                    </span>
                    <span
                      className={`material-symbols-rounded ms-icon ms-icon-nudge ${
                        tile.primary ? 'text-white/85' : 'text-[#6E6E73]'
                      }`}
                      style={{ fontSize: 15 }}
                    >
                      arrow_outward
                    </span>
                  </div>
                  <span className="text-[13px] font-semibold leading-tight truncate">
                    {tile.label}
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
