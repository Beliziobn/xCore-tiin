import React from 'react';
import { SigreIcon } from './ui/SigreIcon';
import { prefetchRoute } from '../utils/routePrefetch';
import { useAppEnvironment } from '../utils/appEnvironment';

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
  isNativeAppShell?: boolean;
}

export const StatCardItem: React.FC<StatCardItemProps> = ({
  card,
  onSelect,
  id,
  className = '',
  size = 'md',
  featured = false,
  compact = false,
  isNativeAppShell,
}) => {
  const appEnv = useAppEnvironment();
  const isNative = isNativeAppShell ?? appEnv.isNativeAppShell;

  const isClickable = card.isClickable !== false;
  const elementId = id || `stat-card-${card.id}`;
  const isSmall = size === 'sm' || compact;
  const isLarge = size === 'lg';

  const rawText = String(card.value ?? '').trim();
  const isZeroValue = /^0([.,]0+)?%?$/.test(rawText);
  const isHighlighted = featured && !isZeroValue;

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

  const sizeClass = compact
    ? 'min-h-[92px]'
    : isSmall
    ? 'min-h-[118px]'
    : isLarge
    ? 'min-h-[152px]'
    : 'min-h-[128px]';

  return (
    <div
      id={elementId}
      data-ui-mode={isNative ? 'native-md3' : 'classic-web'}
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
      className={`group select-none w-full h-full min-w-0 overflow-hidden flex flex-col justify-between rounded-[24px] bg-[var(--sigre-surface)] border shadow-[var(--shadow-soft-card)] transition-all duration-150 ${
        compact ? 'px-4 py-3.5' : 'p-4 sm:p-5'
      } ${
        isHighlighted
          ? 'border-[var(--sigre-accent)]/30'
          : 'border-[var(--sigre-border)]'
      } ${
        isClickable
          ? isHighlighted
            ? 'cursor-pointer hover:shadow-[var(--shadow-soft-hover)] hover:border-[var(--sigre-accent)]/50 active:scale-[0.99]'
            : 'cursor-pointer hover:shadow-[var(--shadow-soft-hover)] active:scale-[0.99]'
          : ''
      } ${sizeClass} ${className}`}
    >
      <div className="flex items-start justify-between gap-2 min-w-0">
        <span
          className={`text-[13px] leading-snug line-clamp-2 ${
            isHighlighted
              ? 'text-[var(--sigre-accent)] font-semibold'
              : 'text-[var(--sigre-muted)] font-medium'
          }`}
          title={card.title}
        >
          {card.title}
        </span>
        {isClickable && (
          <span
            className={`shrink-0 w-10 h-10 -mr-1 -mt-1 rounded-full flex items-center justify-center transition-colors duration-150 ${
              isHighlighted
                ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] group-hover:bg-[var(--sigre-accent)] group-hover:text-white'
                : 'bg-[var(--sigre-bg)] text-[var(--sigre-muted)] group-hover:text-[var(--sigre-accent)]'
            }`}
          >
            <SigreIcon name="arrow_outward" size={18} hoverEffect="nudge" />
          </span>
        )}
      </div>
      <div className={compact ? 'mt-2 min-w-0' : 'mt-3 min-w-0'}>
        <span
          className={`tabular-nums font-semibold tracking-[-0.03em] leading-[1.08] block break-words ${
            isZeroValue ? 'text-[#6E6E73]' : 'text-[#1E2024]'
          } ${getValueFontSize(card.value)}`}
        >
          {card.value}
        </span>
      </div>
    </div>
  );
};
