import React from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { safeArray } from '../../utils/gradeDataSanitizer';

export interface GroupedActionItem {
  id: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: string | React.ReactNode;
  badge?: number | string;
  showChevron?: boolean;
  rightSlot?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  tone?: 'default' | 'accent' | 'danger';
  ariaLabel?: string;
}

export interface GroupedActionListProps {
  items: ReadonlyArray<GroupedActionItem> | null | undefined;
  heading?: React.ReactNode;
  className?: string;
}

function getItemRadiusClass(index: number, total: number): string {
  if (total <= 1) return 'rounded-[16px]';
  if (index === 0) return 'rounded-t-[16px] rounded-b-[4px]';
  if (index === total - 1) return 'rounded-t-[4px] rounded-b-[16px]';
  return 'rounded-[4px]';
}

export const GroupedActionList: React.FC<GroupedActionListProps> = ({
  items,
  heading,
  className = '',
}) => {
  const safeItems = safeArray<GroupedActionItem>(items);
  if (safeItems.length === 0) return null;

  return (
    <div className={`w-full ${className}`.trim()}>
      {heading && (
        <div className="px-1.5 pb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--md-ink-secondary,#5F6368)]">
          {heading}
        </div>
      )}

      <div className="flex flex-col gap-[3px]" role="list">
        {safeItems.map((item, idx) => {
          const radiusClass = getItemRadiusClass(idx, safeItems.length);
          const isInteractive = Boolean(item.onClick) && !item.disabled;
          const isDanger = item.tone === 'danger';
          const isAccent = item.tone === 'accent';

          const iconColorClass = isDanger
            ? 'text-[#DC2626]'
            : isAccent
            ? 'text-[var(--md-accent-primary,#E05A4F)]'
            : 'text-[var(--md-ink-secondary,#5F6368)]';

          const titleColorClass = isDanger
            ? 'text-[#DC2626]'
            : isAccent
            ? 'text-[var(--md-pill-ink,#C94237)]'
            : 'text-[var(--md-ink-primary,#1F1F1F)]';

          const showChevron = item.showChevron ?? Boolean(item.onClick);
          const hasNumericBadge =
            item.badge !== undefined && item.badge !== null && item.badge !== '' && item.badge !== 0;

          const content = (
            <>
              {item.icon && (
                <span className={`shrink-0 flex items-center justify-center ${iconColorClass}`}>
                  {typeof item.icon === 'string' ? (
                    <SigreIcon name={item.icon} size={20} hoverEffect="none" />
                  ) : (
                    item.icon
                  )}
                </span>
              )}

              <span className="min-w-0 flex-1 text-left">
                <span className={`block text-[15px] font-medium leading-snug truncate ${titleColorClass}`}>
                  {item.title}
                </span>
                {item.subtitle && (
                  <span className="block text-[12.5px] text-[var(--md-ink-secondary,#5F6368)] leading-snug mt-0.5 truncate">
                    {item.subtitle}
                  </span>
                )}
              </span>

              {(hasNumericBadge || item.rightSlot || showChevron) && (
                <span className="shrink-0 flex items-center gap-2">
                  {hasNumericBadge && (
                    <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-[var(--md-pill-active,#FDECEB)] text-[var(--md-pill-ink,#C94237)] text-[12px] font-semibold tabular-nums">
                      {item.badge}
                    </span>
                  )}
                  {item.rightSlot}
                  {showChevron && (
                    <SigreIcon
                      name="chevron_right"
                      size={20}
                      hoverEffect="none"
                      className="text-[var(--md-ink-secondary,#5F6368)]"
                    />
                  )}
                </span>
              )}
            </>
          );

          const baseClass = `w-full min-h-[52px] px-4 py-3 bg-[var(--md-surface-1,#F3F5F8)] flex items-center gap-3.5 transition-colors ${radiusClass} ${
            item.disabled ? 'opacity-50 cursor-not-allowed' : ''
          } ${
            isInteractive
              ? 'hover:bg-[var(--md-outline-variant,#E1E3E8)]/70 active:bg-[var(--md-outline-variant,#E1E3E8)] cursor-pointer'
              : ''
          }`.trim();

          if (item.onClick) {
            return (
              <button
                key={item.id}
                type="button"
                role="listitem"
                disabled={item.disabled}
                onClick={item.onClick}
                aria-label={item.ariaLabel}
                className={baseClass}
              >
                {content}
              </button>
            );
          }

          return (
            <div key={item.id} role="listitem" className={baseClass}>
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default GroupedActionList;
