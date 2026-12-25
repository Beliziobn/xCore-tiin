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
      className={`group select-none w-full h-full min-w-0 overflow-hidden flex flex-col justify-between bg-white rounded-[28px] ${
        compact ? 'px-5 py-4' : 'p-5 sm:p-6'
      } border-0 transition-all duration-200 ${
        isClickable
          ? 'cursor-pointer hover:-translate-y-0.5 active:scale-[0.99] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:shadow-[var(--shadow-soft-hover)]'
          : 'shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]'
      } ${
        featured && !isZeroValue ? 'ring-1 ring-[#f75142]/20' : ''
      } ${
        compact
          ? 'min-h-[92px]'
          : isSmall
          ? 'min-h-[124px]'
          : isLarge
          ? 'min-h-[156px]'
          : 'min-h-[136px]'
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-3 min-w-0">
        <span
          className="text-[13px] font-medium leading-snug text-[#6E6E73] truncate"
          title={card.title}
        >
          {card.title}
        </span>

        {isClickable && (
          <span
            className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center transition-colors duration-200 ${
              featured && !isZeroValue
                ? 'bg-[#f75142]/10 text-[#f75142] group-hover:bg-[#f75142] group-hover:text-white'
                : 'bg-[#F2F2F7] text-[#383B42] group-hover:bg-[#E8E8ED] group-hover:text-[#232529]'
            }`}
          >
            <SigreIcon name="arrow_outward" size={16} hoverEffect="nudge" />
          </span>
        )}
      </div>

      <div className={compact ? 'mt-2 min-w-0' : 'mt-4 min-w-0'}>
        <span
          className={`tabular-nums font-semibold tracking-[-0.03em] leading-[1.08] block break-words ${
            isZeroValue ? 'text-[#6E6E73]' : 'text-[#232529]'
          } ${getValueFontSize(card.value)}`}
        >
          {card.value}
        </span>
        {card.subtitle && (
          <span className="mt-1.5 block text-[12px] font-medium text-[#6E6E73] truncate">
            {card.subtitle}
          </span>
        )}
      </div>
    </div>
  );
};
