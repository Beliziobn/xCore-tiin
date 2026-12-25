import React from 'react';

interface InlineProgressBarProps {
  active: boolean;
  progress: number; // 0..100
  label?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Compact inline progress bar meant to sit directly inside or below action toolbars/buttons
 * so the user sees immediate, unambiguous progress while emitting, downloading, exporting, or saving.
 */
export const InlineProgressBar: React.FC<InlineProgressBarProps> = ({
  active,
  progress,
  label,
  compact = false,
  className = '',
}) => {
  if (!active) return null;
  const pct = Math.max(4, Math.min(100, Math.round(progress)));

  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || 'A processar operação'}
      className={`w-full rounded-[16px] bg-[#FBFBFD] ring-1 ring-[#E8E8ED] ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[11.5px] font-medium text-[#383B42] truncate">
          {label || 'A processar...'}
        </span>
        <span className="text-[11.5px] font-semibold tabular-nums text-[#232529] shrink-0">
          {pct}%
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-[#F2F2F7] overflow-hidden">
        <div
          className="h-full rounded-full bg-[#f75142] transition-all duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
