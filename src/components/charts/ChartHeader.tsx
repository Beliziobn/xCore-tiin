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

export const ChartHeader: React.FC<ChartHeaderProps> = ({
  title,
  subtitle,
  extraAction,
  icon,
  highlightMetric,
  segmentedControl,
}) => {
  return (
    <div className="flex flex-col gap-3 mb-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            {icon && <span className="text-[#6E6E73] shrink-0">{icon}</span>}
            <h3 className="text-[15px] font-semibold text-[#232529] tracking-[-0.015em] truncate m-0">
              {title}
            </h3>
          </div>
          {subtitle && (
            <p className="text-xs text-[#6E6E73] leading-relaxed truncate m-0 mt-0.5">
              {subtitle}
            </p>
          )}

          {highlightMetric && (
            <div className="flex items-baseline gap-2 mt-2">
              <span className="text-2xl font-semibold text-[#232529] tracking-[-0.02em] tabular-nums">
                {highlightMetric.value}
              </span>
              {highlightMetric.status && (
                <span
                  className={`text-xs font-medium ${
                    highlightMetric.trend === 'down' ? 'text-[#f75142]' : 'text-[#6E6E73]'
                  }`}
                >
                  {highlightMetric.status}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start">
          {segmentedControl && (
            <div className="inline-flex items-center p-0.5 bg-[#F2F2F7] rounded-full text-xs">
              {segmentedControl.options.map((opt) => {
                const isActive = segmentedControl.selected === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => segmentedControl.onChange(opt)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer border-0 whitespace-nowrap ${
                      isActive
                        ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                        : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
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
    </div>
  );
};
