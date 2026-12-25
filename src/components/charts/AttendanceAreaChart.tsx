import React, { useState, useMemo, useEffect } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { ChartHeader } from './ChartHeader';
import { SigreIcon } from '../ui/SigreIcon';

export interface AttendanceTrendItem {
  year: string;
  presencial: number;
  ead: number;
  totalPresentes?: number;
  totalFaltas?: number;
  detalhe?: string;
}

interface AttendanceAreaChartProps {
  data?: AttendanceTrendItem[];
  title?: string;
  badgeText?: string;
  subtitle?: string;
  averageRate?: number;
  onOpenDrillDown?: (period: string) => void;
}

const DATA_SEMANAL: AttendanceTrendItem[] = [
  { year: 'Seg', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Ter', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Qua', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Qui', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Sex', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
];

const DATA_MENSAL: AttendanceTrendItem[] = [
  { year: 'Jan', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Fev', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Mar', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Abr', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Mai', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: 'Jun', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
];

const DATA_ANUAL: AttendanceTrendItem[] = [
  { year: '2021', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: '2022', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: '2023', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: '2024', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: '2025', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
  { year: '2026', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: 'Sem registos de presença' },
];

export const AttendanceAreaChart: React.FC<AttendanceAreaChartProps> = ({
  data: externalData,
  title = 'Assiduidade',
  subtitle,
  averageRate: initialAvg,
  onOpenDrillDown,
}) => {
  const [activeRange, setActiveRange] = useState<'Semanal' | 'Mensal' | 'Anual'>('Semanal');
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const currentData = useMemo(() => {
    if (activeRange === 'Semanal') return DATA_SEMANAL;
    if (activeRange === 'Mensal') return DATA_MENSAL;
    if (externalData && externalData.length > 0) return externalData;
    return DATA_ANUAL;
  }, [activeRange, externalData]);

  // Autonomous calm highlight glide across points (pauses on hover/interaction)
  useEffect(() => {
    if (isPaused || currentData.length < 2) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setSelectedIndex((prev) => (prev + 1) % currentData.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isPaused, currentData.length]);

  const calculatedRate = useMemo(() => {
    if (!currentData.length) return initialAvg || 0;
    const sum = currentData.reduce((acc, curr) => acc + curr.presencial, 0);
    const avg = sum / currentData.length;
    if (avg === 0 && typeof initialAvg === 'number' && initialAvg > 0) {
      return Number(initialAvg.toFixed(1));
    }
    return Number(avg.toFixed(1));
  }, [currentData, initialAvg]);

  const safeIndex = Math.min(selectedIndex, Math.max(0, currentData.length - 1));
  const selectedItem = currentData[safeIndex] || currentData[currentData.length - 1];
  const statusLabel =
    calculatedRate === 0
      ? 'Sem registos'
      : calculatedRate >= 95
        ? 'Excelente'
        : calculatedRate >= 85
          ? 'Bom'
          : 'Atenção';

  return (
    <div
      className="bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between h-full"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <ChartHeader
        title={title}
        subtitle={subtitle}
        highlightMetric={{
          value: `${calculatedRate}%`,
          status: statusLabel,
          trend: calculatedRate > 0 && calculatedRate < 85 ? 'down' : 'neutral',
        }}
        segmentedControl={{
          options: ['Semanal', 'Mensal', 'Anual'],
          selected: activeRange,
          onChange: (val) => {
            setActiveRange(val as 'Semanal' | 'Mensal' | 'Anual');
            setSelectedIndex(0);
          },
        }}
      />

      <div className="relative h-44 w-full flex items-center justify-center my-1">
        <ResponsiveContainer key={activeRange} width="100%" height="100%">
          <AreaChart
            data={currentData}
            margin={{ top: 14, right: 12, left: -26, bottom: 0 }}
            onClick={(state) => {
              if (state && typeof state.activeTooltipIndex === 'number') {
                setSelectedIndex(state.activeTooltipIndex);
                setIsPaused(true);
              }
            }}
          >
            <defs>
              <linearGradient id="attendanceAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#232529" stopOpacity={0.14} />
                <stop offset="100%" stopColor="#232529" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8E8ED" />

            <XAxis
              dataKey="year"
              tick={({ x, y, payload, index }) => {
                const isSelected = safeIndex === index;
                return (
                  <text
                    x={x}
                    y={y + 12}
                    textAnchor="middle"
                    fill={isSelected ? '#232529' : '#6E6E73'}
                    fontSize={11}
                    fontWeight={isSelected ? 600 : 400}
                    fontFamily="'Google Sans', ui-sans-serif, system-ui, sans-serif"
                    className="cursor-pointer transition-colors"
                  >
                    {payload.value}
                  </text>
                );
              }}
              axisLine={false}
              tickLine={false}
            />

            <YAxis
              domain={[0, 100]}
              ticks={[0, 50, 100]}
              tick={{
                fontSize: 10,
                fill: '#6E6E73',
                fontWeight: 400,
                fontFamily: "'Google Sans', ui-sans-serif, system-ui, sans-serif",
              }}
              axisLine={false}
              tickLine={false}
              unit="%"
            />

            <Tooltip
              cursor={{ stroke: '#E8E8ED', strokeWidth: 1 }}
              content={({ active, payload, label }) => {
                if (!active || !payload || !payload.length) return null;
                const pres = payload.find((p) => p.dataKey === 'presencial')?.value;
                return (
                  <div className="bg-[#232529] text-white px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 shadow-[var(--shadow-soft-card)] tabular-nums">
                    <span>{label}</span>
                    <span className="text-[#E8E8ED]">·</span>
                    <span className="font-semibold">{pres}%</span>
                  </div>
                );
              }}
            />

            <Area
              type="monotone"
              dataKey="presencial"
              name="Assiduidade"
              stroke="#232529"
              strokeWidth={2}
              strokeLinecap="round"
              fillOpacity={1}
              fill="url(#attendanceAreaFill)"
              dot={({ cx, cy, index }) => {
                if (typeof cx !== 'number' || typeof cy !== 'number') return <g key={`dot-e-${index}`} />;
                const isSelected = safeIndex === index;
                return (
                  <g
                    key={`dot-p-${index}`}
                    className="cursor-pointer"
                    onClick={() => {
                      setSelectedIndex(index);
                      setIsPaused(true);
                    }}
                  >
                    {isSelected && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={5}
                        fill="rgba(247, 81, 66, 0.25)"
                        stroke="none"
                        className="sigre-dot-halo"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSelected ? 5 : 3}
                      fill="#FFFFFF"
                      stroke={isSelected ? '#f75142' : '#232529'}
                      strokeWidth={isSelected ? 2.5 : 1.75}
                      style={{ transition: 'all 280ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                    />
                  </g>
                );
              }}
              activeDot={{
                r: 6,
                fill: '#FFFFFF',
                stroke: '#f75142',
                strokeWidth: 2.5,
                className: 'cursor-pointer',
              }}
              isAnimationActive={true}
              animationDuration={850}
              animationEasing="ease-out"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="pt-3 mt-1 border-t border-[#E8E8ED] flex items-center justify-between gap-3 text-xs">
        <span className="text-[#6E6E73] truncate tabular-nums">
          {selectedItem ? `${selectedItem.year} · ${selectedItem.presencial}% · Meta 95%` : 'Meta 95%'}
        </span>
        {onOpenDrillDown && selectedItem && (
          <button
            type="button"
            onClick={() => onOpenDrillDown(selectedItem.year)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#232529] hover:text-[#f75142] transition-colors cursor-pointer whitespace-nowrap shrink-0 bg-transparent border-0 p-0"
          >
            <span>Detalhes</span>
            <SigreIcon name="arrow_forward" size={15} />
          </button>
        )}
      </div>
    </div>
  );
};
