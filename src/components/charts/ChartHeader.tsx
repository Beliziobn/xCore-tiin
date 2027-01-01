import React from 'react';

export type ChartViewType = 'pie' | 'bar' | 'line' | 'area';

interface HighlightMetric {
  value: string;
  status?: string;
  trend?: 'up' | 'down' | 'good' | 'neutral';
}

interface SegmentedControlProps {
  options: string[];
  selected: string;
  onChange: (value: string) => void;
}

interface ChartHeaderProps {
  title: string;
  badgeText?: string;
  subtitle?: string;
  extraAction?: React.ReactNode;
  icon?: React.ReactNode;
  highlightMetric?: HighlightMetric;
  segmentedControl?: SegmentedControlProps;
  currentType?: ChartViewType;
  availableTypes?: ChartViewType[];
  onTypeChange?: (type: ChartViewType) => void;
  isAutoPlaying?: boolean;
  onToggleAutoPlay?: () => void;
}

/**
 * Minimalist monochrome chart header:
 * Displays only the concise title (1-3 words) and, when provided,
 * the primary tabular-nums metric or segmented control aligned cleanly at top.
 */
export const ChartHeader: React.FC<ChartHeaderProps> = ({
  title,
  extraAction,
  highlightMetric,
  segmentedControl,
}) => {
  return (
    <div className="flex items-center justify-between gap-3 mb-4 min-h-[26px]">
      <h3 className="text-[14px] font-semibold text-[#1E2024] tracking-[-0.015em] truncate m-0">
        {title}
      </h3>

      <div className="flex items-center gap-2.5 shrink-0">
        {highlightMetric && (
          <span className="text-[17px] font-semibold text-[#1E2024] tracking-[-0.02em] tabular-nums leading-none">
            {highlightMetric.value}
          </span>
        )}

        {segmentedControl && (
          <div className="inline-flex items-center p-0.5 bg-[#F3F5F8] rounded-full text-xs">
            {segmentedControl.options.map((opt) => {
              const isActive = segmentedControl.selected === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => segmentedControl.onChange(opt)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer border-0 whitespace-nowrap ${
                    isActive
                      ? 'bg-white text-[#1E2024] shadow-[0_1px_2px_rgba(30,32,36,0.06)]'
                      : 'bg-transparent text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        {extraAction}
      </div>
    </div>
  );
};
