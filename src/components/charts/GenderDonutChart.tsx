import React, { useMemo, useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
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

  const safeFemaleCount = Number(femaleCount ?? 0);
  const safeMaleCount = Number(maleCount ?? 0);
  const calculatedTotal = totalCount != null ? Number(totalCount) : safeFemaleCount + safeMaleCount;

  const femalePercent = calculatedTotal > 0 ? Math.round((safeFemaleCount / calculatedTotal) * 100) : 0;
  const malePercent = calculatedTotal > 0 ? 100 - femalePercent : 0;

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
    if (hoveredIndex !== null || selectedGender !== null || calculatedTotal <= 0) {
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
  }, [hoveredIndex, selectedGender, calculatedTotal]);

  const activeIdx =
    hoveredIndex !== null
      ? hoveredIndex
      : selectedGender
        ? data.findIndex((d) => d.name === selectedGender)
        : autoIndex;
  const activeItem = activeIdx !== null && activeIdx >= 0 ? data[activeIdx] : null;

  const handleGenderClick = (gender: 'Feminino' | 'Masculino') => {
    setSelectedGender(selectedGender === gender ? null : gender);
    onSelectGender?.(gender);
  };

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

      {/* Donut with animated dashed track & breathing halo */}
      <div className="relative h-60 w-full flex items-center justify-center my-2">
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 240 240">
          <circle
            cx="120"
            cy="120"
            r="102"
            fill="none"
            stroke="#E8E8ED"
            strokeWidth="1.25"
            strokeDasharray="4 5"
            className="sigre-dash-alive"
          />
          <circle
            cx="120"
            cy="120"
            r="60"
            fill="none"
            stroke="#F2F2F7"
            strokeWidth="2"
            className="sigre-center-halo"
            style={{ transformOrigin: '120px 120px' }}
          />
        </svg>

        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const item = payload[0].payload;
                  return (
                    <div className="bg-[#232529] text-white px-3.5 py-2 rounded-[16px] shadow-[var(--shadow-soft-hover)] text-xs pointer-events-none">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="font-semibold text-white">{item.name}</span>
                      </div>
                      <div className="text-sm font-semibold text-white tabular-nums">
                        {item.value.toLocaleString('pt-AO')}{' '}
                        <span className="text-[#E8E8ED] text-xs font-normal">alunos</span>
                      </div>
                      <div className="text-[11px] text-[#E8E8ED] mt-0.5 tabular-nums">
                        Proporção: <strong className="text-white">{item.percent}%</strong>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={68}
              outerRadius={94}
              paddingAngle={4}
              cornerRadius={10}
              dataKey="value"
              isAnimationActive={true}
              animationDuration={900}
              animationEasing="ease-out"
              onClick={(entry) => handleGenderClick(entry.name as 'Feminino' | 'Masculino')}
              onMouseEnter={(_, index) => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {data.map((entry, index) => {
                const isSelected = selectedGender === entry.name;
                const isHighlighted = activeIdx === index;
                return (
                  <Cell
                    key={`gender-cell-${index}`}
                    fill={entry.color}
                    stroke="#FFFFFF"
                    strokeWidth={isSelected ? 3 : 1.5}
                    className="transition-all duration-300 cursor-pointer"
                    style={{
                      opacity: selectedGender && !isSelected ? 0.4 : 1,
                      transform: isHighlighted ? 'scale(1.04)' : 'scale(1)',
                      transformOrigin: 'center center',
                    }}
                  />
                );
              })}
            </Pie>
          </PieChart>
        </ResponsiveContainer>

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

