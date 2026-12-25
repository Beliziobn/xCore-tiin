import React, { useMemo, useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
  LabelList,
} from 'recharts';
import { motion, AnimatePresence } from 'motion/react';
import { ChartHeader } from './ChartHeader';
import { SigreIcon } from '../ui/SigreIcon';

export interface PerformanceDataItem {
  period: string;
  aprovacao: number;
  reprovacao: number;
  distincao?: number;
  regular?: number;
  recuperacao?: number;
  totalAvaliados?: number;
}

interface PerformanceBarChartProps {
  data?: PerformanceDataItem[];
  title?: string;
  badgeText?: string;
  subtitle?: string;
  targetRate?: number;
  onOpenDrillDown?: (period: string) => void;
}

const DATA_SEMESTRES: PerformanceDataItem[] = [
  { period: '1º Sem 24', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2º Sem 24', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '1º Sem 25', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2º Sem 25', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '1º Sem 26', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2º Sem 26', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
];

const DATA_ANUAL: PerformanceDataItem[] = [
  { period: '2021', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2022', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2023', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2024', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2025', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: '2026', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
];

const DATA_DISCIPLINAS: PerformanceDataItem[] = [
  { period: 'Português', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: 'Matemática', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: 'Ciências', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: 'História', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: 'Geografia', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
  { period: 'E. Visual', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
];

export const PerformanceBarChart: React.FC<PerformanceBarChartProps> = ({
  data: externalData,
  title = 'Relatório de Desempenho',
  badgeText = 'Desempenho',
  subtitle = 'Evolução e aproveitamento por período lectivo',
  targetRate: initialTarget = 80,
  onOpenDrillDown,
}) => {
  const [activeRange, setActiveRange] = useState<'Semestres' | 'Anual' | 'Disciplinas'>('Semestres');
  const [targetRate, setTargetRate] = useState<number>(initialTarget);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const currentData = useMemo(() => {
    if (activeRange === 'Disciplinas') return DATA_DISCIPLINAS;
    if (activeRange === 'Anual') return DATA_ANUAL;
    if (externalData && externalData.length > 0 && activeRange === 'Semestres') return externalData;
    return DATA_SEMESTRES;
  }, [activeRange, externalData]);

  // Autonomous calm bar highlight cycle (pauses on hover/click)
  useEffect(() => {
    if (isPaused || currentData.length < 2) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setSelectedIndex((prev) => (prev + 1) % currentData.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [isPaused, currentData.length]);

  const averageApproval = useMemo(() => {
    if (!currentData.length) return 0;
    const sum = currentData.reduce((acc, curr) => acc + curr.aprovacao, 0);
    return Math.round(sum / currentData.length);
  }, [currentData]);

  const safeIndex = Math.min(selectedIndex, Math.max(0, currentData.length - 1));
  const selectedItem = currentData[safeIndex] || currentData[currentData.length - 1];

  const renderFloatingPill = (props: any) => {
    const { x, y, width, value, index } = props;
    const isTarget = hoveredIndex !== null ? hoveredIndex === index : index === safeIndex;
    if (!isTarget) return null;

    const pillWidth = 48;
    const pillHeight = 22;
    const pillX = x + width / 2 - pillWidth / 2;
    const pillY = Math.max(2, y - pillHeight - 8);

    return (
      <g className="pointer-events-none">
        <rect
          x={pillX}
          y={pillY}
          width={pillWidth}
          height={pillHeight}
          rx={11}
          fill="#232529"
        />
        <text
          x={pillX + pillWidth / 2}
          y={pillY + 14.5}
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize={10.5}
          fontWeight={600}
          fontFamily="'Google Sans', ui-sans-serif, system-ui, sans-serif"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {value}%
        </text>
      </g>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
      className="bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between relative"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <ChartHeader
        title={title}
        badgeText={badgeText}
        subtitle={subtitle}
        highlightMetric={{
          value: `${averageApproval}%`,
          status: averageApproval >= targetRate ? 'Meta superada' : 'Abaixo da meta',
          trend: averageApproval >= targetRate ? 'good' : 'down',
        }}
        segmentedControl={{
          options: ['Semestres', 'Anual', 'Disciplinas'],
          selected: activeRange,
          onChange: (val) => {
            setActiveRange(val as 'Semestres' | 'Anual' | 'Disciplinas');
            setSelectedIndex(0);
          },
        }}
      />

      {/* Target Adjuster */}
      <div className="flex items-center justify-between gap-2 px-1 mb-1 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="text-[#6E6E73] font-medium">Meta:</span>
          {[75, 80, 85, 90].map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => setTargetRate(rate)}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border-0 transition-colors cursor-pointer tabular-nums ${
                targetRate === rate
                  ? 'bg-[#f75142] text-white'
                  : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42]'
              }`}
            >
              {rate}%
            </button>
          ))}
        </div>
      </div>

      {/* Bar Chart */}
      <div className="relative h-60 w-full flex items-center justify-center my-2">
        <ResponsiveContainer key={activeRange} width="100%" height="100%">
          <BarChart
            data={currentData}
            margin={{ top: 32, right: 12, left: -24, bottom: 0 }}
            barGap={6}
            onClick={(state) => {
              if (state && typeof state.activeTooltipIndex === 'number') {
                setSelectedIndex(state.activeTooltipIndex);
                setIsPaused(true);
              }
            }}
            onMouseLeave={() => setHoveredIndex(null)}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8E8ED" />

            <XAxis
              dataKey="period"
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
              ticks={[0, 25, 50, 75, 100]}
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
              cursor={{ fill: 'rgba(242, 242, 247, 0.7)', radius: 12 }}
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  const ap = payload.find((p) => p.dataKey === 'aprovacao')?.value;
                  const rep = payload.find((p) => p.dataKey === 'reprovacao')?.value;
                  return (
                    <div className="bg-[#232529] text-white p-3 rounded-[16px] shadow-[var(--shadow-soft-hover)] text-xs min-w-[160px]">
                      <div className="flex items-center justify-between gap-3 mb-2 pb-1.5 border-b border-white/10">
                        <span className="font-semibold text-white">{label}</span>
                        <span className="text-[10px] text-[#E8E8ED] tabular-nums">
                          Meta {targetRate}%
                        </span>
                      </div>
                      <div className="space-y-1 tabular-nums">
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-[#E8E8ED]">Aprovação</span>
                          <span className="font-semibold text-white">{ap}%</span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-[#E8E8ED]">Reprovação</span>
                          <span className="font-semibold text-[#f75142]">{rep}%</span>
                        </div>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />

            <ReferenceLine
              y={targetRate}
              stroke="#6E6E73"
              strokeDasharray="4 4"
              strokeWidth={1.25}
              strokeOpacity={0.75}
            />

            <Bar
              name="% Aprovação"
              dataKey="aprovacao"
              radius={[10, 10, 4, 4]}
              maxBarSize={32}
              isAnimationActive={true}
              animationDuration={850}
              animationEasing="ease-out"
              onMouseEnter={(_, idx) => setHoveredIndex(idx)}
              onClick={(_, idx) => {
                setSelectedIndex(idx);
                setIsPaused(true);
              }}
            >
              <LabelList dataKey="aprovacao" content={renderFloatingPill} />
              {currentData.map((_, idx) => {
                const isSelected = safeIndex === idx;
                return (
                  <Cell
                    key={`approval-cell-${idx}`}
                    fill={isSelected ? '#232529' : '#383B42'}
                    className="transition-all duration-300 cursor-pointer"
                    style={{ opacity: isSelected ? 1 : 0.72 }}
                  />
                );
              })}
            </Bar>

            <Bar
              name="% Reprovação"
              dataKey="reprovacao"
              fill="#f75142"
              radius={[10, 10, 4, 4]}
              maxBarSize={24}
              isAnimationActive={true}
              animationDuration={950}
              animationEasing="ease-out"
              onMouseEnter={(_, idx) => setHoveredIndex(idx)}
              onClick={(_, idx) => {
                setSelectedIndex(idx);
                setIsPaused(true);
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Selected Period Summary */}
      {selectedItem && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeRange}-${selectedItem.period}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.22 }}
            className="my-3 p-3.5 rounded-[18px] bg-[#FBFBFD] flex flex-col gap-2 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold text-[#232529]">{selectedItem.period}</span>
                <span className="text-[11px] font-medium text-[#6E6E73] tabular-nums">
                  {selectedItem.aprovacao}% · {selectedItem.aprovacao >= targetRate ? 'Acima da meta' : 'Abaixo da meta'}
                </span>
              </div>

              {onOpenDrillDown && (
                <button
                  type="button"
                  onClick={() => onOpenDrillDown(selectedItem.period)}
                  className="inline-flex items-center gap-1 h-7 px-3 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-[11px] font-medium rounded-full border-0 transition-colors cursor-pointer shrink-0"
                >
                  <span>Filtrar alunos</span>
                  <SigreIcon name="arrow_forward" size={14} />
                </button>
              )}
            </div>
            <div className="text-[#6E6E73] text-[11px] flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
              <span>Distinção: <strong className="text-[#232529] font-medium">{selectedItem.distincao ?? 0}</strong></span>
              <span>Regular: <strong className="text-[#383B42] font-medium">{selectedItem.regular ?? 0}</strong></span>
              <span>Recuperação: <strong className="text-[#f75142] font-medium">{selectedItem.recuperacao ?? 0}</strong></span>
            </div>
          </motion.div>
        </AnimatePresence>
      )}

      {/* Legend Footer */}
      <div className="pt-3 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 font-medium text-[#232529]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#232529] shrink-0" />
            <span>Aprovação</span>
          </div>
          <div className="flex items-center gap-1.5 font-medium text-[#383B42]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#f75142] shrink-0" />
            <span>Reprovação</span>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#383B42] tabular-nums">
          <SigreIcon name="target" size={15} className="text-[#f75142]" />
          <span>Meta <strong className="text-[#232529] font-semibold">{targetRate}%</strong></span>
        </div>
      </div>
    </motion.div>
  );
};


