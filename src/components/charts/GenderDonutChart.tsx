import React, { useMemo, useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { ChartHeader } from './ChartHeader';
import { SigreIcon } from '../ui/SigreIcon';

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
  female: '#f75142',
  male: '#232529',
};

const RADIUS = 81;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const GenderDonutChart: React.FC<GenderDonutChartProps> = ({
  femaleCount = 0,
  maleCount = 0,
  totalCount,
  title = 'Distribuição por Género',
  badgeText = 'Alunos',
  subtitle = 'Composição do corpo discente por género',
  onSelectGender,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [autoIndex, setAutoIndex] = useState<number | null>(null);
  const [selectedGender, setSelectedGender] = useState<'Feminino' | 'Masculino' | null>(null);
  const [displayUnit, setDisplayUnit] = useState<'percent' | 'count'>('percent');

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

  // Calm autonomous focus cycle when idle
  useEffect(() => {
    if (hoveredIndex !== null || selectedGender !== null || sumCounts <= 0) {
      if (hoveredIndex !== null || selectedGender !== null) setAutoIndex(null);
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setAutoIndex((prev) => (prev === null ? 0 : (prev + 1) % 2));
    }, 3600);
    return () => window.clearInterval(timer);
  }, [hoveredIndex, selectedGender, sumCounts]);

  const activeIdx =
    hoveredIndex !== null
      ? hoveredIndex
      : selectedGender
        ? data.findIndex((d) => d.name === selectedGender)
        : autoIndex;
  const activeItem = activeIdx !== null && activeIdx >= 0 ? data[activeIdx] : null;
  const hoveredItem = hoveredIndex !== null ? data[hoveredIndex] : null;

  const handleGenderClick = (gender: 'Feminino' | 'Masculino') => {
    setSelectedGender(selectedGender === gender ? null : gender);
    onSelectGender?.(gender);
  };

  // Compute native SVG ring arc geometry (safe for 0%, 100%, and split ratios)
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

    const gapPx = 12;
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
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between relative"
    >
      <ChartHeader
        title={title}
        badgeText={badgeText}
        subtitle={subtitle}
        icon={<SigreIcon name="group" size={16} className="text-[#232529]" />}
        highlightMetric={{
          value: calculatedTotal.toLocaleString('pt-AO'),
          status: `${femalePercent}% F · ${malePercent}% M`,
          trend: 'neutral',
        }}
        segmentedControl={{
          options: ['% Taxa', 'N.º Alunos'],
          selected: displayUnit === 'percent' ? '% Taxa' : 'N.º Alunos',
          onChange: (val) => setDisplayUnit(val === '% Taxa' ? 'percent' : 'count'),
        }}
      />

      {/* Native SVG Donut with animated dashed track & breathing halo */}
      <div className="relative h-60 w-full flex items-center justify-center my-2">
        {hoveredItem && (
          <div className="absolute top-1 left-1/2 -translate-x-1/2 z-10 bg-[#232529] text-white px-3.5 py-2 rounded-[16px] shadow-[var(--shadow-soft-hover)] text-xs pointer-events-none whitespace-nowrap">
            <div className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: hoveredItem.color }}
              />
              <span className="font-semibold text-white">{hoveredItem.name}:</span>
              <span className="font-semibold text-white tabular-nums">
                {hoveredItem.value.toLocaleString('pt-AO')} ({hoveredItem.percent}%)
              </span>
            </div>
          </div>
        )}

        <svg
          className="w-full h-full max-w-[240px] max-h-[240px] overflow-visible"
          viewBox="0 0 240 240"
          role="img"
          aria-label={`${title}: ${femalePercent}% Feminino, ${malePercent}% Masculino`}
        >
          {/* Outer dashed guide track */}
          <circle
            cx="120"
            cy="120"
            r="102"
            fill="none"
            stroke="#E8E8ED"
            strokeWidth="1.25"
            strokeDasharray="4 5"
            className="sigre-dash-alive pointer-events-none"
          />
          {/* Inner breathing halo */}
          <circle
            cx="120"
            cy="120"
            r="60"
            fill="none"
            stroke="#F2F2F7"
            strokeWidth="2"
            className="sigre-center-halo pointer-events-none"
            style={{ transformOrigin: '120px 120px' }}
          />
          {/* Base neutral track when total is zero */}
          <circle
            cx="120"
            cy="120"
            r={RADIUS}
            fill="none"
            stroke="#F2F2F7"
            strokeWidth="22"
          />

          {/* Interactive Donut Arcs */}
          {segments.map((seg) => {
            const isSelected = selectedGender === seg.name;
            const isHighlighted = activeIdx === seg.idx;
            return (
              <circle
                key={seg.name}
                cx="120"
                cy="120"
                r={RADIUS}
                fill="none"
                stroke={seg.color}
                strokeWidth={isSelected || isHighlighted ? 25 : 22}
                strokeLinecap={segments.length === 1 ? 'butt' : 'round'}
                strokeDasharray={`${seg.dashLength} ${CIRCUMFERENCE}`}
                transform={`rotate(${seg.startAngleDeg} 120 120)`}
                className="transition-all duration-300 cursor-pointer"
                style={{
                  opacity: selectedGender && !isSelected ? 0.35 : 1,
                }}
                onMouseEnter={() => setHoveredIndex(seg.idx)}
                onMouseLeave={() => setHoveredIndex(null)}
                onClick={() => handleGenderClick(seg.name)}
              />
            );
          })}
        </svg>

        {/* Center Readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[11px] font-medium text-[#6E6E73]">
            {activeItem ? activeItem.name : 'Total alunos'}
          </span>
          <span className="text-[28px] font-semibold text-[#232529] tracking-[-0.03em] tabular-nums leading-tight mt-0.5 transition-all duration-300">
            {activeItem
              ? displayUnit === 'percent'
                ? `${activeItem.percent}%`
                : activeItem.value.toLocaleString('pt-AO')
              : calculatedTotal.toLocaleString('pt-AO')}
          </span>
          <span className="text-[11px] font-medium text-[#6E6E73] flex items-center gap-1.5 mt-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#f75142] sigre-line-alive" />
            {selectedGender ? 'Clique p/ limpar' : 'Activos no ano'}
          </span>
        </div>
      </div>

      {/* Structured Legend */}
      <div className="pt-3 border-t border-[#E8E8ED] grid grid-cols-2 gap-3">
        {data.map((item, idx) => {
          const isSelected = selectedGender === item.name;
          const isHighlighted = activeIdx === idx;
          return (
            <button
              key={item.name}
              type="button"
              className={`p-3 rounded-[18px] text-left border-0 transition-all duration-200 cursor-pointer ${
                isSelected
                  ? 'bg-[#F2F2F7] ring-1 ring-[#232529]/15'
                  : isHighlighted
                    ? 'bg-[#F2F2F7]'
                    : 'bg-[#FBFBFD] hover:bg-[#F2F2F7]'
              }`}
              onClick={() => handleGenderClick(item.name)}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-xs font-semibold text-[#232529] truncate">
                    {item.shortLabel}
                  </span>
                </span>
                <span className="text-xs font-semibold text-[#232529] tabular-nums">
                  {displayUnit === 'percent' ? `${item.percent}%` : item.value.toLocaleString('pt-AO')}
                </span>
              </div>

              <div className="text-[11px] text-[#6E6E73] mb-2 tabular-nums">
                {item.value.toLocaleString('pt-AO')} inscritos
              </div>

              <div className="w-full bg-[#E8E8ED] h-1.5 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${item.percent}%` }}
                  transition={{ duration: 0.85, delay: 0.15 + idx * 0.1, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full rounded-full sigre-progress-sheen"
                  style={{ backgroundColor: item.color }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
};
