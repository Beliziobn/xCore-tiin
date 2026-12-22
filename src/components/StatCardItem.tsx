import React from 'react';
import { ArrowUpRight } from 'lucide-react';

export interface StatCardData {
  id: string;
  title: string;
  value: string | number;
  icon?: string;
  isClickable?: boolean;
  actionText?: string;
  subtitle?: string;
}

export interface StatCardItemProps {
  card: StatCardData;
  onSelect?: (card: StatCardData) => void;
  id?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  showPercentages?: boolean;
  featured?: boolean;
}

/**
 * StatCardItem — Title + Value + Action only (no redundant subtitle/description under titles).
 */
export const StatCardItem: React.FC<StatCardItemProps> = ({
  card,
  onSelect,
  id,
  className = '',
  size = 'md',
  featured = false,
}) => {
  const isClickable = card.isClickable !== false;
  const elementId = id || `stat-card-${card.id}`;
  const isSmall = size === 'sm';
  const isLarge = size === 'lg';

  const getValueFontSize = (val: string | number) => {
    const text = String(val).trim();
    if (isSmall) {
      if (text.length >= 7) return 'text-xl sm:text-2xl';
      return 'text-2xl sm:text-3xl';
    }
    if (isLarge) {
      if (text.length >= 7) return 'text-2xl sm:text-4xl';
      return 'text-3xl sm:text-5xl';
    }
    if (text.length >= 7) return 'text-2xl sm:text-3xl';
    return 'text-3xl sm:text-4xl';
  };

  const handleCardClick = () => {
    onSelect?.(card);
  };

  return (
    <div
      id={elementId}
      role="article"
      tabIndex={isClickable ? 0 : undefined}
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
      aria-label={`${card.title}: ${card.value}`}
      className={`kpi ${featured ? 'kpi--featured' : 'rams-card'} sigre-icon-btn group select-none w-full min-w-0 overflow-hidden cursor-pointer flex flex-col justify-between ${
        isSmall
          ? 'min-h-[116px] sm:min-h-[144px]'
          : isLarge
          ? 'min-h-[144px] sm:min-h-[184px]'
          : 'min-h-[128px] sm:min-h-[164px]'
      } ${className}`}
    >
      {/* Linha 1: Título */}
      <div className="flex items-start justify-between gap-2 min-w-0">
        <span
          className={`kpi__label text-xs sm:text-[13px] font-medium leading-snug truncate ${
            featured ? 'text-[#9fb3c8]' : 'text-[#6E6E73]'
          }`}
          title={card.title}
        >
          {card.title}
        </span>
      </div>

      {/* Linha 2: Valor */}
      <div className="my-2 min-w-0">
        <span
          className={`kpi__value numeric font-bold tracking-[-0.03em] leading-[1.1] block break-words ${
            featured ? 'text-white' : 'text-[#1D1D1F]'
          } ${getValueFontSize(card.value)}`}
        >
          {card.value}
        </span>
      </div>

      {/* Linha 3: Acção direta apenas para módulos clicáveis */}
      {isClickable && (
        <div
          className={`pt-2.5 border-t flex items-center justify-end gap-2 ${
            featured ? 'border-white/15' : 'border-[#E5E5EA]'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCardClick();
            }}
            className={`sigre-icon-btn shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-[10px] border cursor-pointer ${
              featured
                ? 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                : 'bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border-[#E5E5EA]'
            }`}
          >
            <span>{card.actionText || 'Ver mais'}</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      )}
    </div>
  );
};
