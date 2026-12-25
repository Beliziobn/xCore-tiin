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
import { motion, AnimatePresence } from 'motion/react';
import { ChartHeader } from './ChartHeader';
import { Calendar, TrendingUp, Play, Pause, CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';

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

// Conjuntos de dados iniciais zerados (folha em branco)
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

const THEME_COLORS = {
  primary: '#232529',
  secondary: '#475569',
  dotStroke: '#232529',
  dotFill: '#ffffff',
};

export const AttendanceAreaChart: React.FC<AttendanceAreaChartProps> = ({
  data: externalData,
  title = 'Progresso de Presença',
  badgeText = 'Presença',
  subtitle = 'Frequência escolar e assiduidade contínua',
  averageRate: initialAvg,
  onOpenDrillDown,
}) => {
  const [activeRange, setActiveRange] = useState<'Semanal' | 'Mensal' | 'Anual'>('Semanal');
  const [selectedIndex, setSelectedIndex] = useState<number>(3); // Qui ou pico selecionado inicialmente
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Computa o dataset de acordo com o período selecionado
  const currentData = useMemo(() => {
    if (activeRange === 'Semanal') return DATA_SEMANAL;
    if (activeRange === 'Mensal') return DATA_MENSAL;
    if (externalData && externalData.length > 0 && activeRange === 'Anual') return externalData;
    return DATA_ANUAL;
  }, [activeRange, externalData]);

  // Recalcula dinamicamente a taxa média do período selecionado
  const calculatedRate = useMemo(() => {
    if (!currentData.length) return initialAvg || 96.4;
    const sum = currentData.reduce((acc, curr) => acc + curr.presencial, 0);
    return Number((sum / currentData.length).toFixed(1));
  }, [currentData, initialAvg]);

  const selectedItem = currentData[selectedIndex] || currentData[currentData.length - 1];
  const statusLabel = calculatedRate >= 97 ? 'Excelente' : calculatedRate >= 85 ? 'Bom' : 'Atenção';

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-100/90 shadow-[0_10px_30px_rgba(3,31,48,0.04)] hover:shadow-[0_16px_40px_rgba(3,31,48,0.08)] flex flex-col justify-between transition-all duration-300 relative"
    >
      <ChartHeader
        title={title}
        badgeText={badgeText}
        subtitle={subtitle}
        highlightMetric={{
          value: `${calculatedRate}%`,
          status: statusLabel,
          trend: 'good',
        }}
        segmentedControl={{
          options: ['Semanal', 'Mensal', 'Anual'],
          selected: activeRange,
          onChange: (val) => {
            setActiveRange(val as any);
            setSelectedIndex(val === 'Semanal' ? 3 : 2);
          },
        }}
      />

      {/* Action Subheader: Play/Pause timeline animation + selected point indicator */}
      <div className="flex items-center justify-between gap-2 px-1 mb-1 text-xs">
        <button
          type="button"
          onClick={() => setIsPlaying(!isPlaying)}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            isPlaying
              ? 'bg-[#f75142] text-white shadow-xs'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
          }`}
          title="Animar linha do tempo ponto a ponto"
        >
          {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          <span>{isPlaying ? 'Pausar Animação' : 'Reproduzir Linha do Tempo'}</span>
        </button>

        <span className="text-slate-400 text-[11px] font-medium hidden sm:inline-block">
          Clique em qualquer ponto do gráfico para inspecionar
        </span>
      </div>

      {/* Spline Area Chart with Hollow Point Nodes */}
      <div className="relative h-60 w-full flex items-center justify-center my-2">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={currentData}
            margin={{ top: 24, right: 14, left: -24, bottom: 0 }}
            onClick={(state) => {
              if (state && state.activeTooltipIndex !== undefined) {
                setSelectedIndex(state.activeTooltipIndex);
                setIsPlaying(false);
              }
            }}
          >
            <defs>
              <linearGradient id="attendanceAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#232529" stopOpacity={0.22} />
                <stop offset="70%" stopColor="#334155" stopOpacity={0.07} />
                <stop offset="100%" stopColor="#94a3b8" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#f1f5f9" />

            <XAxis
              dataKey="year"
              tick={({ x, y, payload, index }) => {
                const isSelected = selectedIndex === index;
                return (
                  <text
                    x={x}
                    y={y + 12}
                    textAnchor="middle"
                    fill={isSelected ? '#232529' : '#64748b'}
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
              domain={[50, 100]}
              ticks={[50, 65, 80, 95, 100]}
              tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 500 }}
              axisLine={false}
              tickLine={false}
              unit="%"
            />

            {/* Custom Floating Tooltip */}
            <Tooltip
              cursor={{
                stroke: '#232529',
                strokeWidth: 1.5,
                strokeDasharray: '3 3',
                strokeOpacity: 0.5,
              }}
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  const pres = payload.find((p) => p.dataKey === 'presencial')?.value;

                  return (
                    <div className="relative pointer-events-none">
                      <div className="bg-[#f75142] text-white px-3.5 py-1.5 rounded-lg shadow-lg text-xs font-bold flex items-center gap-2 border border-slate-700 animate-in fade-in zoom-in-90 duration-150">
                        <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        <span>{label}:</span>
                        <span className="text-white font-bold font-mono">{pres}%</span>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />

            {/* Assiduidade Spline Wave Area */}
            <Area
              type="monotone"
              dataKey="presencial"
              name="Assiduidade"
              stroke={THEME_COLORS.primary}
              strokeWidth={3}
              strokeLinecap="round"
              fillOpacity={1}
              fill="url(#attendanceAreaFill)"
              dot={({ cx, cy, index }) => {
                const isSelected = selectedIndex === index;
                return (
                  <circle
                    key={`dot-p-${index}`}
                    cx={cx}
                    cy={cy}
                    r={isSelected ? 6.5 : 4.5}
                    fill={THEME_COLORS.dotFill}
                    stroke={isSelected ? '#f75142' : THEME_COLORS.primary}
                    strokeWidth={isSelected ? 3.5 : 2.5}
                    className="cursor-pointer transition-all duration-200 hover:scale-125"
                    onClick={() => {
                      setSelectedIndex(index);
                      setIsPlaying(false);
                    }}
                  />
                );
              }}
              activeDot={{
                r: 7.5,
                fill: THEME_COLORS.dotFill,
                stroke: THEME_COLORS.primary,
                strokeWidth: 3.5,
                className: 'drop-shadow-md cursor-pointer',
              }}
              isAnimationActive={true}
              animationDuration={900}
              animationEasing="ease-out"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Interactive Selected Point Inspector Panel (Dynamic Real Breakdown) */}
      {selectedItem && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeRange}-${selectedItem.year}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="my-3 p-3.5 rounded-[20px] bg-[#FBFBFD] ring-1 ring-[#E8E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs overflow-hidden"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-[12px] bg-[#f75142] text-white font-bold flex items-center justify-center shrink-0">
                {selectedItem.year}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-[#232529]">
                    Registo de {activeRange === 'Semanal' ? `Dia (${selectedItem.year})` : selectedItem.year}
                  </span>
                  <span className="text-[11px] font-semibold text-[#232529] bg-[#F2F2F7] px-2.5 py-0.5 rounded-full tabular-nums">
                    {selectedItem.presencial}% Assiduidade
                  </span>
                </div>
                <p className="text-[#6E6E73] text-[11px] mt-0.5 truncate">
                  {selectedItem.detalhe || `${selectedItem.totalPresentes || 45} alunos presentes nesta etapa.`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenDrillDown?.(selectedItem.year)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-[#F2F2F7] text-[#232529] font-semibold rounded-full ring-1 ring-[#E8E8ED] transition-colors self-start sm:self-center cursor-pointer shrink-0 whitespace-nowrap"
            >
              <span>Ver Detalhes da Turma</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        </AnimatePresence>
      )}

      {/* Modern Legend Footer */}
      <div className="pt-3 border-t border-slate-100/90 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-[#232529] border border-slate-200">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#f75142] shrink-0" />
            <span>Frequência Escolar</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 bg-slate-50 px-3 py-1 rounded-md border border-slate-200">
          <TrendingUp className="w-3.5 h-3.5 text-[#232529]" />
          <span>Meta: <strong className="text-slate-900 font-mono">95%</strong></span>
        </div>
      </div>
    </motion.div>
  );
};


