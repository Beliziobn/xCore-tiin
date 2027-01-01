import React, { useMemo, useState } from 'react';
import { ChartHeader } from './ChartHeader';
import { useCountUp } from './useCountUp';

interface DocumentStatusChartProps {
  totalWithDocs: number;
  totalWithoutDocs: number;
  femaleWithDocs?: number;
  maleWithDocs?: number;
  femaleWithoutDocs?: number;
  maleWithoutDocs?: number;
  title?: string;
  badgeText?: string;
  subtitle?: string;
  isFocusWithoutDocs?: boolean;
  onSelectDocStatus?: (status: 'com_docs' | 'sem_docs') => void;
}

const DOC_COLORS = {
  regularized: '#1E2024',
  pending: '#E05A4F',
};

const RADIUS = 76;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const DocumentStatusChart: React.FC<DocumentStatusChartProps> = ({
  totalWithDocs,
  totalWithoutDocs,
  title = 'Documentos',
  isFocusWithoutDocs = false,
  onSelectDocStatus,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<'com_docs' | 'sem_docs' | null>(null);

  const safeWithDocs = Math.max(0, Number(totalWithDocs || 0));
  const safeWithoutDocs = Math.max(0, Number(totalWithoutDocs || 0));
  const grandTotal = safeWithDocs + safeWithoutDocs;
  const docRate = grandTotal > 0 ? Math.round((safeWithDocs / grandTotal) * 100) : 0;
  const pendingRate = grandTotal > 0 ? 100 - docRate : 0;

  const pieData = useMemo(
    () => [
      {
        id: 'com_docs' as const,
        label: 'Regularizados',
        value: safeWithDocs,
        percent: docRate,
        color: DOC_COLORS.regularized,
      },
      {
        id: 'sem_docs' as const,
        label: 'Pendentes',
        value: safeWithoutDocs,
        percent: pendingRate,
        color: DOC_COLORS.pending,
      },
    ],
    [safeWithDocs, safeWithoutDocs, docRate, pendingRate]
  );

  const focusedData = useMemo(
    () => (isFocusWithoutDocs ? [pieData[1], pieData[0]] : pieData),
    [isFocusWithoutDocs, pieData]
  );

  const activeIdx =
    hoveredIndex !== null
      ? hoveredIndex
      : selectedStatus
        ? focusedData.findIndex((d) => d.id === selectedStatus)
        : null;
  const activeItem = activeIdx !== null && activeIdx >= 0 ? focusedData[activeIdx] : null;

  const displayRate = isFocusWithoutDocs ? pendingRate : docRate;
  const displayLabel = isFocusWithoutDocs ? 'Pendentes' : 'Regularizados';
  const centerTarget = activeItem ? activeItem.percent : displayRate;
  const animatedCenter = useCountUp(centerTarget, 650);

  const handleStatusClick = (status: 'com_docs' | 'sem_docs') => {
    setSelectedStatus((prev) => (prev === status ? null : status));
    onSelectDocStatus?.(status);
  };

  const segments = useMemo(() => {
    if (grandTotal <= 0) return [];
    const nonZero = focusedData.filter((d) => d.value > 0);
    if (nonZero.length === 1) {
      const idx = focusedData.findIndex((d) => d.id === nonZero[0].id);
      return [
        {
          ...nonZero[0],
          idx,
          dashLength: CIRCUMFERENCE,
          startAngleDeg: -90,
        },
      ];
    }

    const gapPx = 10;
    let currentAngleDeg = -90;
    return focusedData.map((item, idx) => {
      const ratio = item.value / grandTotal;
      const rawLength = ratio * CIRCUMFERENCE;
      const dashLength = Math.max(4, rawLength - gapPx);
      const seg = {
        ...item,
        idx,
        dashLength,
        startAngleDeg: currentAngleDeg + (gapPx / 2 / CIRCUMFERENCE) * 360,
      };
      currentAngleDeg += ratio * 360;
      return seg;
    });
  }, [focusedData, grandTotal]);

  return (
    <div className="bg-white rounded-[24px] p-5 sm:p-6 border border-[#E8E8ED] flex flex-col justify-between h-full">
      <ChartHeader
        title={title}
        highlightMetric={{ value: `${displayRate}%` }}
      />

      {/* Donut fino monocromático unificado */}
      <div className="relative h-48 w-full flex items-center justify-center my-1">
        <svg
          className="w-full h-full max-w-[196px] max-h-[196px] overflow-visible"
          viewBox="0 0 200 200"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`${title}: ${docRate}% regularizados, ${pendingRate}% pendentes`}
        >
          <circle
            cx="100"
            cy="100"
            r={RADIUS}
            fill="none"
            stroke="#F3F5F8"
            strokeWidth="14"
          />

          {segments.map((seg) => {
            const isSelected = selectedStatus === seg.id;
            const isHighlighted = activeIdx === seg.idx;
            const isDimmed = activeIdx !== null && activeIdx !== seg.idx;
            const arcOffset = CIRCUMFERENCE - seg.dashLength;

            return (
              <circle
                key={seg.id}
                cx="100"
                cy="100"
                r={RADIUS}
                fill="none"
                stroke={seg.color}
                strokeWidth={isSelected || isHighlighted ? 16 : 14}
                strokeLinecap={segments.length === 1 ? 'butt' : 'round'}
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={arcOffset}
                transform={`rotate(${seg.startAngleDeg} 100 100)`}
                className="sigre-donut-alive cursor-pointer"
                style={
                  {
                    '--sigre-arc-total': CIRCUMFERENCE,
                    '--sigre-arc-target': arcOffset,
                    animationDelay: `${seg.idx * 90}ms`,
                    opacity: isDimmed ? 0.34 : 1,
                    transition: 'stroke-width 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out',
                  } as React.CSSProperties
                }
                onMouseEnter={() => setHoveredIndex(seg.idx)}
                onMouseLeave={() => setHoveredIndex(null)}
                onClick={() => handleStatusClick(seg.id)}
              />
            );
          })}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
          <span className="text-[26px] font-semibold text-[#1E2024] tracking-[-0.03em] tabular-nums leading-none">
            {Math.round(animatedCenter)}%
          </span>
          <span className="text-[11px] font-medium text-[#6E6E73] mt-1">
            {activeItem ? activeItem.label : displayLabel}
          </span>
        </div>
      </div>

      {/* Legenda plana de uma linha */}
      <div className="pt-3 mt-2 border-t border-[#E8E8ED] flex items-center justify-between gap-3">
        {focusedData.map((item, idx) => {
          const isHighlighted = activeIdx === idx;
          const isDimmed = activeIdx !== null && !isHighlighted;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleStatusClick(item.id)}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className="inline-flex items-center gap-1.5 text-[11px] bg-transparent border-0 p-0 cursor-pointer transition-opacity duration-200 tabular-nums"
              style={{ opacity: isDimmed ? 0.35 : 1 }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.color }}
              />
              <span className={isHighlighted ? 'font-semibold text-[#1E2024]' : 'font-medium text-[#6E6E73]'}>
                {item.label}
              </span>
              <span className="font-semibold text-[#1E2024]">
                {item.value.toLocaleString('pt-AO')} ({item.percent}%)
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
