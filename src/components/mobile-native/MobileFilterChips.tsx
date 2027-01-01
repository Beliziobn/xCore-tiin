import React from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { safeArray } from '../../utils/gradeDataSanitizer';
import { useAppEnvironment } from '../../utils/appEnvironment';

export interface MobileFilterChipItem {
  id: string;
  label: React.ReactNode;
  icon?: string | React.ReactNode;
  count?: number;
  disabled?: boolean;
}

export interface MobileFilterChipsProps {
  chips: ReadonlyArray<MobileFilterChipItem> | null | undefined;
  activeId: string;
  onChange: (id: string) => void;
  /** Optional fixed "Filtros" trigger button to open an advanced filter sheet/drawer */
  onOpenFilters?: () => void;
  filtersLabel?: string;
  activeFilterCount?: number;
  filtersButtonPosition?: 'left' | 'right';
  className?: string;
}

export const MobileFilterChips: React.FC<MobileFilterChipsProps> = ({
  chips,
  activeId,
  onChange,
  onOpenFilters,
  filtersLabel = 'Filtros',
  activeFilterCount = 0,
  filtersButtonPosition = 'left',
  className = '',
}) => {
  const { isNativeAppShell } = useAppEnvironment();
  const safeChips = safeArray<MobileFilterChipItem>(chips);
  if (safeChips.length === 0 && !onOpenFilters) return null;

  const hasFiltersActive = activeFilterCount > 0;

  const filtersButton = onOpenFilters ? (
    <button
      type="button"
      onClick={onOpenFilters}
      aria-label={
        hasFiltersActive ? `${filtersLabel} (${activeFilterCount} ativos)` : filtersLabel
      }
      className={`shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 rounded-full border text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
        isNativeAppShell
          ? hasFiltersActive
            ? 'bg-[var(--md-pill-active,#FDECEB)] border-[var(--md-accent-primary,#E05A4F)] text-[var(--md-pill-ink,#C94237)]'
            : 'bg-[var(--md-bg-base,#FFFFFF)] border-[var(--md-outline,#C4C7C5)] text-[var(--md-ink-primary,#1F1F1F)] hover:bg-[var(--md-surface-2,#F8F9FA)]'
          : hasFiltersActive
          ? 'bg-[#E05A4F] border-[#E05A4F] text-white shadow-[0_4px_12px_rgba(224, 90, 79,0.24)]'
          : 'bg-white border-black/[0.06] text-[#383B42] shadow-[var(--shadow-soft-pill)] hover:bg-[#F8F9FA]'
      }`}
    >
      <SigreIcon name="tune" size={16} hoverEffect="none" />
      <span>{filtersLabel}</span>
      {hasFiltersActive && (
        <span
          className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold tabular-nums leading-none ${
            isNativeAppShell
              ? 'bg-[var(--md-accent-primary,#E05A4F)] text-white'
              : 'bg-white/25 text-white'
          }`}
        >
          {activeFilterCount}
        </span>
      )}
    </button>
  ) : null;

  return (
    <div className={`w-full flex items-center gap-2 ${className}`.trim()}>
      {filtersButtonPosition === 'left' && filtersButton}

      <div
        role="tablist"
        aria-label="Filtros rápidos"
        className="flex-1 min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden py-0.5"
      >
        {safeChips.map((chip) => {
          const isActive = chip.id === activeId;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              disabled={chip.disabled}
              onClick={() => onChange(chip.id)}
              className={`shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 rounded-full border text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                isNativeAppShell
                  ? isActive
                    ? 'bg-[var(--md-pill-active,#FDECEB)] border-[var(--md-accent-primary,#E05A4F)] text-[var(--md-pill-ink,#C94237)] font-semibold'
                    : 'bg-[var(--md-bg-base,#FFFFFF)] border-[var(--md-outline,#C4C7C5)] text-[var(--md-ink-primary,#1F1F1F)] hover:bg-[var(--md-surface-2,#F8F9FA)]'
                  : isActive
                  ? 'bg-[#E05A4F] border-[#E05A4F] text-white shadow-[0_4px_12px_rgba(224, 90, 79,0.22)] font-semibold'
                  : 'bg-white border-black/[0.06] text-[#383B42] shadow-[var(--shadow-soft-pill)] hover:bg-[#F8F9FA]'
              }`}
            >
              {chip.icon && (
                <span className="flex items-center shrink-0">
                  {typeof chip.icon === 'string' ? (
                    <SigreIcon name={chip.icon} size={16} hoverEffect="none" />
                  ) : (
                    chip.icon
                  )}
                </span>
              )}
              <span>{chip.label}</span>
              {typeof chip.count === 'number' && (
                <span
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[11px] font-semibold tabular-nums leading-none ${
                    isNativeAppShell
                      ? isActive
                        ? 'bg-[var(--md-accent-primary,#E05A4F)]/15 text-[var(--md-pill-ink,#C94237)]'
                        : 'bg-[var(--md-surface-1,#F3F5F8)] text-[var(--md-ink-secondary,#5F6368)]'
                      : isActive
                      ? 'bg-white/25 text-white'
                      : 'bg-[#F2F2F7] text-[#6E6E73]'
                  }`}
                >
                  {chip.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {filtersButtonPosition === 'right' && filtersButton}
    </div>
  );
};

export default MobileFilterChips;
