import React, { useMemo, useState } from 'react';
import { ChartHeader } from './ChartHeader';
import { useCountUp } from './useCountUp';

interface GenderDonutChartProps {
  femaleCount: number;
  maleCount: number;
  totalCount?: number;
  title?: string;
  badgeText?: string;
  subtitle?: string;
  onSelectGender?: (gender: 'Feminino' | 'Masculino') => void;
}

const GENDER_COLORS = {
  female: '#E05A4F',
  male: '#1E2024',
};

const RADIUS = 76;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const GenderDonutChart: React.FC<GenderDonutChartProps> = ({
  femaleCount = 0,
  maleCount = 0,
  totalCount,
  title = 'Género',
  onSelectGender,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [selectedGender, setSelectedGender] = useState<'Feminino' | 'Masculino' | null>(null);

  const safeFemaleCount = Math.max(0, Number(femaleCount ?? 0));
  const safeMaleCount = Math.max(0, Number(maleCount ?? 0));
  const sumCounts = safeFemaleCount + safeMaleCount;
  const calculatedTotal = totalCount != null ? Math.max(0, Number(totalCount)) : sumCounts;

  const femalePercent = sumCounts > 0 ? Math.round((safeFemaleCount / sumCounts) * 100) : 0;
  const malePercent = sumCounts > 0 ? 100 - femalePercent : 0;

  const data = useMemo(
    () => [
      {
        name: 'Feminino' as const,
        shortLabel: 'Meninas',
        value: safeFemaleCount,
        percent: femalePercent,
        color: GENDER_COLORS.female,
      },
      {
        name: 'Masculino' as const,
        shortLabel: 'Meninos',
        value: safeMaleCount,
        percent: malePercent,
        color: GENDER_COLORS.male,
      },
    ],
    [safeFemaleCount, safeMaleCount, femalePercent, malePercent]
  );

  const activeIdx =
    hoveredIndex !== null
      ? hoveredIndex
      : selectedGender
        ? data.findIndex((d) => d.name === selectedGender)
        : null;
  const activeItem = activeIdx !== null && activeIdx >= 0 ? data[activeIdx] : null;

  const centerTarget = activeItem ? activeItem.percent : calculatedTotal;
  const animatedCenter = useCountUp(centerTarget, 650);

  const handleGenderClick = (gender: 'Feminino' | 'Masculino') => {
    setSelectedGender((prev) => (prev === gender ? null : gender));
    onSelectGender?.(gender);
  };

  const segments = useMemo(() => {
    if (sumCounts <= 0) return [];
    const nonZero = data.filter((d) => d.value > 0);
    if (nonZero.length === 1) {
      const idx = data.findIndex((d) => d.name === nonZero[0].name);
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
    return data.map((item, idx) => {
      const ratio = item.value / sumCounts;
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
  }, [data, sumCounts]);

  return (
    <div className="bg-white rounded-[24px] p-5 sm:p-6 border border-[#E8E8ED] flex flex-col justify-between h-full">
      <ChartHeader
        title={title}
        highlightMetric={{ value: calculatedTotal.toLocaleString('pt-AO') }}
      />

      {/* Donut fino monocromático com arco animado (780ms) */}
      <div className="relative h-48 w-full flex items-center justify-center my-1">
        <svg
          className="w-full h-full max-w-[196px] max-h-[196px] overflow-visible"
          viewBox="0 0 200 200"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`${title}: ${femalePercent}% Feminino, ${malePercent}% Masculino`}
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
            const isSelected = selectedGender === seg.name;
            const isHighlighted = activeIdx === seg.idx;
            const isDimmed = activeIdx !== null && activeIdx !== seg.idx;
            const arcOffset = CIRCUMFERENCE - seg.dashLength;

            return (
              <circle
                key={seg.name}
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
                onClick={() => handleGenderClick(seg.name)}
              />
            );
          })}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
          <span className="text-[26px] font-semibold text-[#1E2024] tracking-[-0.03em] tabular-nums leading-none">
            {activeItem
              ? `${Math.round(animatedCenter)}%`
              : Math.round(animatedCenter).toLocaleString('pt-AO')}
          </span>
          <span className="text-[11px] font-medium text-[#6E6E73] mt-1">
            {activeItem ? activeItem.shortLabel : 'Total'}
          </span>
        </div>
      </div>

      {/* Legenda plana de uma linha */}
      <div className="pt-3 mt-2 border-t border-[#E8E8ED] flex items-center justify-between gap-3">
        {data.map((item, idx) => {
          const isHighlighted = activeIdx === idx;
          const isDimmed = activeIdx !== null && !isHighlighted;
          return (
            <button
              key={item.name}
              type="button"
              onClick={() => handleGenderClick(item.name)}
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
                {item.shortLabel}
              </span>
              <span className="font-semibold text-[#1E2024]">
                {item.percent}%
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
