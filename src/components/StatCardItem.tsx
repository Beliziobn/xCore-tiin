import React from 'react';
import { SigreIcon } from './ui/SigreIcon';
import { prefetchRoute } from '../utils/routePrefetch';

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
  compact?: boolean;
}

/**
 * StatCardItem — Clean clickable Bento KPI surface with neutral zero handling.
 */
export const StatCardItem: React.FC<StatCardItemProps> = ({
  card,
  onSelect,
  id,
  className = '',
  size = 'md',
  featured = false,
  compact = false,
}) => {
  const isClickable = card.isClickable !== false;
  const elementId = id || `stat-card-${card.id}`;
  const isSmall = size === 'sm' || compact;
  const isLarge = size === 'lg';

  const rawText = String(card.value ?? '').trim();
  const isZeroValue = /^0([.,]0+)?%?$/.test(rawText);

  const getValueFontSize = (val: string | number) => {
    const text = String(val).trim();
    if (isSmall) {
      if (text.length >= 7) return 'text-xl sm:text-2xl';
      return 'text-2xl sm:text-[28px]';
    }
    if (isLarge) {
      if (text.length >= 7) return 'text-2xl sm:text-4xl';
      return 'text-3xl sm:text-4xl';
    }
    if (text.length >= 7) return 'text-2xl sm:text-3xl';
    return 'text-3xl sm:text-[34px]';
  };

  const handleCardPrefetch = () => {
    if (!isClickable) return;
    const hint = `${card.id || ''} ${card.title || ''}`.toLowerCase();
    if (hint.includes('escola')) prefetchRoute('admin-escolas');
    else if (hint.includes('director') || hint.includes('diretor')) prefetchRoute('admin-directores');
    else if (hint.includes('prof') || hint.includes('docent')) {
      prefetchRoute('admin-professores');
      prefetchRoute('diretor-professores');
    } else if (hint.includes('alun') || hint.includes('estud')) {
      prefetchRoute('admin-alunos');
      prefetchRoute('diretor-alunos');
    } else if (hint.includes('turma') || hint.includes('classe')) {
      prefetchRoute('diretor-classes');
      prefetchRoute('professor-turma');
    } else if (hint.includes('sala')) prefetchRoute('diretor-salas');
    else if (hint.includes('pauta') || hint.includes('nota')) prefetchRoute('diretor-pautas');
    else if (hint.includes('presen') || hint.includes('chamada') || hint.includes('ponto')) {
      prefetchRoute('diretor-presenca');
      prefetchRoute('professor-presenca');
    } else if (hint.includes('homolog') || hint.includes('aprov') || hint.includes('pendent')) {
      prefetchRoute('admin-aprovacoes');
      prefetchRoute('diretor-aprovacoes');
    } else if (hint.includes('estat') || hint.includes('taxa') || hint.includes('aproveit')) {
      prefetchRoute('admin-estatisticas');
      prefetchRoute('diretor-estatisticas');
    }
  };

  const handleCardClick = () => {
    onSelect?.(card);
  };

  return (
    <div
      id={elementId}
      role={isClickable ? 'button' : 'article'}
      tabIndex={isClickable ? 0 : undefined}
      onMouseEnter={isClickable ? handleCardPrefetch : undefined}
      onTouchStart={isClickable ? handleCardPrefetch : undefined}
      onClick={isClickable ? handleCardClick : undefined}
      onKeyDown={(e) => {
        if (isClickable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          handleCardClick();
        }
      }}
      aria-label={`${card.title}: ${card.value}`}
      className={`group select-none w-full h-full min-w-0 overflow-hidden flex flex-col justify-between rounded-[20px] border ${
        compact ? 'px-4 py-3.5' : 'p-4 sm:p-5'
      } transition-colors duration-150 ${
        featured && !isZeroValue
          ? 'bg-[#FDECEB] border-[#E05A4F]/25'
          : 'bg-[#F3F5F8] border-[#E1E3E8]'
      } ${
        isClickable
          ? featured && !isZeroValue
            ? 'cursor-pointer hover:bg-[#FADFD9] active:scale-[0.99]'
            : 'cursor-pointer hover:bg-[#EAECEF] active:scale-[0.99]'
          : ''
      } ${
        compact
          ? 'min-h-[92px]'
          : isSmall
          ? 'min-h-[118px]'
          : isLarge
          ? 'min-h-[152px]'
          : 'min-h-[128px]'
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-2 min-w-0">
        <span
          className={`text-[13px] font-medium leading-snug line-clamp-2 ${
            featured && !isZeroValue ? 'text-[#8E2B23]' : 'text-[#5F6368]'
          }`}
          title={card.title}
        >
          {card.title}
        </span>

        {isClickable && (
          <span
            className={`shrink-0 w-11 h-11 -mr-1.5 -mt-1.5 rounded-full flex items-center justify-center transition-colors duration-150 ${
              featured && !isZeroValue
                ? 'bg-[#FFFFFF]/80 text-[#C94237] group-hover:bg-[#FFFFFF]'
                : 'bg-[#FFFFFF] text-[#5F6368] group-hover:text-[#1F1F1F]'
            }`}
          >
            <SigreIcon name="arrow_outward" size={18} hoverEffect="nudge" />
          </span>
        )}
      </div>

      <div className={compact ? 'mt-2 min-w-0' : 'mt-3 min-w-0'}>
        <span
          className={`tabular-nums font-semibold tracking-[-0.03em] leading-[1.08] block break-words ${
            isZeroValue
              ? 'text-[#5F6368]'
              : featured
              ? 'text-[#1F1F1F]'
              : 'text-[#1F1F1F]'
          } ${getValueFontSize(card.value)}`}
        >
          {card.value}
        </span>
        {card.subtitle && (
          <span className="mt-1.5 block text-[12px] font-medium text-[#5F6368] truncate">
            {card.subtitle}
          </span>
        )}
      </div>
    </div>
  );
};
