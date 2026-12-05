import React, { useMemo, useState } from 'react';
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
import { Award, Target, ArrowRight, CheckCircle2, AlertTriangle, Filter } from 'lucide-react';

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
  subtitle = 'Evolução e aproveitamento por período letivo',
  targetRate: initialTarget = 80,
  onOpenDrillDown,
}) => {
  const [activeRange, setActiveRange] = useState<'Semestres' | 'Anual' | 'Disciplinas'>('Semestres');
  const [targetRate, setTargetRate] = useState<number>(initialTarget);
  const [selectedIndex, setSelectedIndex] = useState<number>(4); // Seleciona o 5º período como foco inicial
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  // Computa o dataset dinâmico baseado na seleção do usuário
  const currentData = useMemo(() => {
    if (activeRange === 'Disciplinas') return DATA_DISCIPLINAS;
    if (activeRange === 'Anual') return DATA_ANUAL;
    if (externalData && externalData.length > 0 && activeRange === 'Semestres') return externalData;
    return DATA_SEMESTRES;
  }, [activeRange, externalData]);

  const averageApproval = useMemo(() => {
    if (!currentData.length) return 0;
    const sum = currentData.reduce((acc, curr) => acc + curr.aprovacao, 0);
    return Math.round(sum / currentData.length);
  }, [currentData]);

  const selectedItem = currentData[selectedIndex] || currentData[currentData.length - 1];

  // Renderizador de balão flutuante estilizado (Pill Bubble como em Screenshot 3)
  const renderFloatingPill = (props: any) => {
    const { x, y, width, value, index } = props;
    const isTarget = hoveredIndex !== null ? hoveredIndex === index : index === selectedIndex;
    if (!isTarget) return null;

    const pillWidth = 54;
    const pillHeight = 24;
    const pillX = x + width / 2 - pillWidth / 2;
    const pillY = Math.max(2, y - pillHeight - 8);

    return (
      <g className="transition-all duration-200 pointer-events-none">
        <rect
          x={pillX}
          y={pillY}
          width={pillWidth}
          height={pillHeight}
          rx={12}
          fill="#ffffff"
          stroke="#e2e8f0"
          strokeWidth={1}
          style={{ filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.12))' }}
        />
        <text
          x={pillX + pillWidth / 2}
          y={pillY + 16}
          textAnchor="middle"
          fill="#0f172a"
          fontSize={11}
          fontWeight={800}
          fontFamily="inherit"
        >
          {value}%
        </text>
      </g>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: 0.05 }}
      className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-100/90 shadow-[0_10px_30px_rgba(3,31,48,0.04)] hover:shadow-[0_16px_40px_rgba(3,31,48,0.08)] flex flex-col justify-between transition-all duration-300 relative"
    >
      <ChartHeader
        title={title}
        badgeText={badgeText}
        subtitle={subtitle}
        highlightMetric={{
          value: `${averageApproval}%`,
          status: averageApproval >= targetRate ? 'Meta Superada' : 'Abaixo da Meta',
          trend: averageApproval >= targetRate ? 'good' : 'down',
        }}
        segmentedControl={{
          options: ['Semestres', 'Anual', 'Disciplinas'],
          selected: activeRange,
          onChange: (val) => {
            setActiveRange(val as any);
            setSelectedIndex(0);
          },
        }}
      />

      {/* Target Adjuster Toolbar */}
      <div className="flex items-center justify-between gap-2 px-1 mb-1 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400 font-medium">Meta:</span>
          {[75, 80, 85, 90].map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => setTargetRate(rate)}
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                targetRate === rate
                  ? 'bg-[#002133] text-white shadow-2xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
              }`}
            >
              {rate}%
            </button>
          ))}
        </div>

        <span className="text-slate-400 text-[11px] font-medium hidden sm:inline-block">
          Clique nas barras para detalhar os estudantes
        </span>
      </div>

      {/* Capsule Bar Chart */}
      <div className="relative h-60 w-full flex items-center justify-center my-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={currentData}
            margin={{ top: 32, right: 14, left: -24, bottom: 0 }}
            barGap={6}
            onClick={(state) => {
              if (state && state.activeTooltipIndex !== undefined) {
                setSelectedIndex(state.activeTooltipIndex);
              }
            }}
            onMouseLeave={() => setHoveredIndex(null)}
          >
            <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#f1f5f9" />

            <XAxis
              dataKey="period"
              tick={({ x, y, payload, index }) => {
                const isSelected = selectedIndex === index;
                return (
                  <text
                    x={x}
                    y={y + 12}
                    textAnchor="middle"
                    fill={isSelected ? '#002133' : '#64748b'}
                    fontSize={11}
                    fontWeight={isSelected ? 800 : 500}
                    fontFamily="inherit"
                    className="cursor-pointer"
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
              tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 500 }}
              axisLine={false}
              tickLine={false}
              unit="%"
            />

            <Tooltip
              cursor={{ fill: 'rgba(241, 245, 249, 0.5)', radius: 12 }}
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  const ap = payload.find((p) => p.dataKey === 'aprovacao')?.value;
                  const rep = payload.find((p) => p.dataKey === 'reprovacao')?.value;

                  return (
                    <div className="bg-[#002133] text-white p-3 rounded-xl shadow-xl text-xs border border-slate-700">
                      <div className="flex items-center justify-between gap-4 mb-2 pb-1.5 border-b border-slate-700">
                        <span className="font-bold text-slate-200">{label}</span>
                        <span className="text-[10px] bg-slate-800 text-slate-200 font-bold px-2 py-0.5 rounded-md border border-slate-600">
                          Meta: {targetRate}%
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-4 font-bold text-slate-100">
                          <span>Aprovação:</span>
                          <span className="font-mono text-sm text-white">{ap}%</span>
                        </div>
                        <div className="flex items-center justify-between gap-4 text-slate-300 font-medium">
                          <span>Reprovação:</span>
                          <span className="font-mono text-sm">{rep}%</span>
                        </div>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />

            {/* Target line for educational goal */}
            <ReferenceLine
              y={targetRate}
              stroke="#475569"
              strokeDasharray="4 4"
              strokeWidth={1.5}
              strokeOpacity={0.8}
            />

            {/* Primary Bars (Aprovação) */}
            <Bar
              name="% Aprovação"
              dataKey="aprovacao"
              radius={[10, 10, 4, 4]}
              maxBarSize={32}
              isAnimationActive={true}
              animationDuration={900}
              animationEasing="ease-out"
              onMouseEnter={(_, idx) => setHoveredIndex(idx)}
              onClick={(_, idx) => setSelectedIndex(idx)}
            >
              <LabelList dataKey="aprovacao" content={renderFloatingPill} />
              {currentData.map((_, idx) => {
                const isSelected = selectedIndex === idx;
                return (
                  <Cell
                    key={`approval-cell-${idx}`}
                    fill={isSelected ? '#002133' : '#334155'}
                    className="transition-all duration-200 cursor-pointer"
                  />
                );
              })}
            </Bar>

            {/* Secondary Bars (Reprovação) */}
            <Bar
              name="% Reprovação"
              dataKey="reprovacao"
              fill="#f75142"
              radius={[10, 10, 4, 4]}
              maxBarSize={24}
              isAnimationActive={true}
              animationDuration={900}
              animationEasing="ease-out"
              onMouseEnter={(_, idx) => setHoveredIndex(idx)}
              onClick={(_, idx) => setSelectedIndex(idx)}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Interactive Selected Bar Inspector Panel */}
      {selectedItem && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeRange}-${selectedItem.period}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="my-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
          >
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900">{selectedItem.period}</span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                    selectedItem.aprovacao >= targetRate
                      ? 'bg-[#002133] text-white'
                      : 'bg-slate-200 text-slate-800'
                  }`}
                >
                  {selectedItem.aprovacao}% Aproveitamento ({selectedItem.aprovacao >= targetRate ? 'Acima da Meta' : 'Abaixo da Meta'})
                </span>
              </div>
              <p className="text-slate-500 text-[11px] mt-1 flex items-center gap-3">
                <span>Distinção: <strong className="text-[#002133]">{selectedItem.distincao || 20}</strong></span>
                <span>•</span>
                <span>Regular: <strong className="text-slate-700">{selectedItem.regular || 21}</strong></span>
                <span>•</span>
                <span>Recuperação: <strong className="text-rose-600">{selectedItem.recuperacao || 5}</strong></span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => onOpenDrillDown?.(selectedItem.period)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-[#002133] font-bold rounded-xl border border-slate-300 transition-colors shadow-2xs self-start sm:self-center cursor-pointer shrink-0"
            >
              <span>Filtrar Alunos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        </AnimatePresence>
      )}

      {/* Structured Legend & Status Footer */}
      <div className="pt-3 border-t border-slate-100/90 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#002133] shrink-0" />
            <span>Aprovação</span>
          </div>

          <div className="flex items-center gap-1.5 font-medium text-slate-600">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#f75142] shrink-0" />
            <span>Reprovação</span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600 bg-slate-50 px-3 py-1 rounded-md border border-slate-200">
          <Target className="w-3.5 h-3.5 text-[#002133]" />
          <span>Meta: <strong className="text-[#002133] font-mono">{targetRate}%</strong></span>
        </div>
      </div>
    </motion.div>
  );
};


