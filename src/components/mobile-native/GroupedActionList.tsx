import React from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { safeArray } from '../../utils/gradeDataSanitizer';
import { useAppEnvironment } from '../../utils/appEnvironment';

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
  const { isNativeAppShell } = useAppEnvironment();
  const safeItems = safeArray<GroupedActionItem>(items);
  if (safeItems.length === 0) return null;

  const listWrapperClass = isNativeAppShell
    ? 'flex flex-col gap-[3px]'
    : 'bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] border border-black/[0.04] divide-y divide-[#E8E8ED] overflow-hidden';

  return (
    <div className={`w-full ${className}`.trim()}>
      {heading && (
        <div
          className={`px-1.5 pb-2 text-[12px] font-semibold uppercase tracking-wide ${
            isNativeAppShell ? 'text-[var(--md-ink-secondary,#5F6368)]' : 'text-[#6E6E73]'
          }`}
        >
          {heading}
        </div>
      )}

      <div className={listWrapperClass} role="list">
        {safeItems.map((item, idx) => {
          const radiusClass = isNativeAppShell ? getItemRadiusClass(idx, safeItems.length) : '';
          const isInteractive = Boolean(item.onClick) && !item.disabled;
          const isDanger = item.tone === 'danger';
          const isAccent = item.tone === 'accent';

          const iconColorClass = isDanger
            ? 'text-[#DC2626]'
            : isAccent
            ? isNativeAppShell
              ? 'text-[var(--md-accent-primary,#E05A4F)]'
              : 'text-[#f75142]'
            : isNativeAppShell
            ? 'text-[var(--md-ink-secondary,#5F6368)]'
            : 'text-[#6E6E73]';

          const titleColorClass = isDanger
            ? 'text-[#DC2626]'
            : isAccent
            ? isNativeAppShell
              ? 'text-[var(--md-pill-ink,#C94237)]'
              : 'text-[#f75142]'
            : isNativeAppShell
            ? 'text-[var(--md-ink-primary,#1F1F1F)]'
            : 'text-[#232529]';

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
                  <span
                    className={`block text-[12.5px] leading-snug mt-0.5 truncate ${
                      isNativeAppShell ? 'text-[var(--md-ink-secondary,#5F6368)]' : 'text-[#6E6E73]'
                    }`}
                  >
                    {item.subtitle}
                  </span>
                )}
              </span>

              {(hasNumericBadge || item.rightSlot || showChevron) && (
                <span className="shrink-0 flex items-center gap-2">
                  {hasNumericBadge && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full text-[12px] font-semibold tabular-nums ${
                        isNativeAppShell
                          ? 'bg-[var(--md-pill-active,#FDECEB)] text-[var(--md-pill-ink,#C94237)]'
                          : 'bg-[#f75142]/10 text-[#f75142]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  {item.rightSlot}
                  {showChevron && (
                    <SigreIcon
                      name="chevron_right"
                      size={20}
                      hoverEffect="none"
                      className={isNativeAppShell ? 'text-[var(--md-ink-secondary,#5F6368)]' : 'text-[#6E6E73]'}
                    />
                  )}
                </span>
              )}
            </>
          );

          const baseClass = isNativeAppShell
            ? `w-full min-h-[52px] px-4 py-3 bg-[var(--md-surface-1,#F3F5F8)] flex items-center gap-3.5 transition-colors ${radiusClass} ${
                item.disabled ? 'opacity-50 cursor-not-allowed' : ''
              } ${
                isInteractive
                  ? 'hover:bg-[var(--md-outline-variant,#E1E3E8)]/70 active:bg-[var(--md-outline-variant,#E1E3E8)] cursor-pointer'
                  : ''
              }`.trim()
            : `w-full min-h-[50px] px-4 py-3 bg-white flex items-center gap-3.5 transition-colors ${
                item.disabled ? 'opacity-50 cursor-not-allowed' : ''
              } ${isInteractive ? 'hover:bg-[#F8F9FA] active:bg-[#F2F2F7] cursor-pointer' : ''}`.trim();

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
