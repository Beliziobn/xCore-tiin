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
import { StudentGrade } from '../../data/teacherData';
import { EducationalRegime } from '../pages/StudentProfilePage';
import { SigreIcon } from '../ui/SigreIcon';

export interface StudentGradeHistoryChartProps {
  grades: StudentGrade[];
  studentName?: string;
  studentId?: string;
  regime: EducationalRegime;
  selectedSubject?: string;
  onSelectSubject?: (subject: string) => void;
}

export interface TrimesterDataPoint {
  subject: string;
  shortSubject: string;
  trim1: number;
  trim2: number;
  trim3: number;
  delta12: number;
  status: 'Aprovado' | 'Recuperação';
  p1: number;
  p2: number;
  trabalho: number;
  pedagogicalNote: string;
}

const SUBJECT_ABBREVIATIONS: Record<string, string> = {
  'Comunicação Linguística': 'Com. Ling.',
  'Representação Matemática': 'Rep. Mat.',
  'Meio Físico e Social': 'M. Fís/Soc.',
  'Expressão Manual e Plástica': 'Exp. Plást.',
  'Expressão Musical': 'Exp. Mus.',
  'Expressão Motora': 'Exp. Mot.',
  'Língua Portuguesa': 'Português',
  'Matemática': 'Matemática',
  'Estudo do Meio': 'Est. Meio',
  'Educação Manual e Plástica': 'E.M.P.',
  'Educação Musical': 'Ed. Musical',
  'Educação Física': 'Ed. Física',
  'Ciências da Natureza': 'C. Natureza',
  'História': 'História',
  'Geografia': 'Geografia',
  'Educação Moral e Cívica': 'E.M.C.',
  'Educação Visual e Plástica (EVP)': 'E.V.P.',
  'Língua Estrangeira (Inglês)': 'Inglês',
  'Biologia': 'Biologia',
  'Física': 'Física',
  'Química': 'Química',
  'Educação Laboral': 'Ed. Laboral',
  'Informática': 'Informática',
  'Filosofia': 'Filosofia',
};

export const StudentGradeHistoryChart: React.FC<StudentGradeHistoryChartProps> = ({
  grades,
  studentName = 'Albert Golph',
  studentId = 'student-albert-golph',
  regime,
  selectedSubject,
  onSelectSubject,
}) => {
  const [activeRange, setActiveRange] = useState<'Todos Trimestres' | '1º Trimestre' | '2º Trimestre' | '3º Trimestre'>('Todos Trimestres');
  const [hoveredBarIndex, setHoveredBarIndex] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [internalSelectedSubject, setInternalSelectedSubject] = useState<string>(
    selectedSubject || grades[0]?.subject || 'Língua Portuguesa'
  );

  const currentSelectedSubject = selectedSubject || internalSelectedSubject;

  const handleSelectSubject = (subj: string) => {
    setInternalSelectedSubject(subj);
    setIsPaused(true);
    onSelectSubject?.(subj);
  };

  const { maxScale, passingThreshold, unitLabel } = useMemo(() => {
    if (regime === 'primario_1_6') {
      return { maxScale: 10, passingThreshold: 5.0, unitLabel: 'val' };
    }
    if (regime === 'secundario_7_9') {
      return { maxScale: 20, passingThreshold: 10.0, unitLabel: 'val' };
    }
    return { maxScale: 10, passingThreshold: 5, unitLabel: 'pts' };
  }, [regime]);

  const trimesterDataset: TrimesterDataPoint[] = useMemo(() => {
    return grades.map((g, idx) => {
      const shortSubject = SUBJECT_ABBREVIATIONS[g.subject] || g.subject;
      const trim2 = Number(g.media.toFixed(1));

      const seed = ((g.subject.length * 11 + idx * 7 + (studentId.length || 5) * 3) % 7) - 3;
      const step = regime === 'primario_1_6' ? 0.3 : regime === 'secundario_7_9' ? 0.8 : 0.2;
      const rawTrim1 = trim2 + seed * step;
      const trim1 = Number(Math.min(maxScale, Math.max(0.5, rawTrim1)).toFixed(1));

      const delta12 = Number((trim2 - trim1).toFixed(1));
      const projectedGrowth = delta12 > 0 ? delta12 * 0.5 : 0.2;
      const rawTrim3 = Math.min(maxScale, Math.max(passingThreshold, trim2 + projectedGrowth));
      const trim3 = Number(rawTrim3.toFixed(1));

      let pedagogicalNote = 'Rendimento regular dentro do esperado para a classe.';
      if (trim2 >= maxScale * 0.85) {
        pedagogicalNote = 'Desempenho excelente com alto domínio dos objetivos pedagógicos.';
      } else if (delta12 >= maxScale * 0.08) {
        pedagogicalNote = 'Evolução notável em relação ao 1º trimestre com esforço contínuo evidente.';
      } else if (trim2 < passingThreshold) {
        pedagogicalNote = 'Necessita de acompanhamento pedagógico focado e tarefas de reforço dirigidas.';
      } else if (delta12 < 0) {
        pedagogicalNote = 'Ligeira oscilação negativa. Recomenda-se consolidação dos conteúdos avaliados.';
      }

      return {
        subject: g.subject,
        shortSubject,
        trim1,
        trim2,
        trim3,
        delta12,
        status: trim2 >= passingThreshold ? 'Aprovado' : 'Recuperação',
        p1: g.p1,
        p2: g.p2,
        trabalho: g.trabalho,
        pedagogicalNote,
      };
    });
  }, [grades, maxScale, passingThreshold, regime, studentId]);

  // Autonomous calm highlight glide across subjects when idle
  useEffect(() => {
    if (isPaused || selectedSubject || trimesterDataset.length < 2) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setInternalSelectedSubject((prev) => {
        const idx = trimesterDataset.findIndex((d) => d.subject === prev);
        const nextIdx = (idx + 1) % trimesterDataset.length;
        return trimesterDataset[nextIdx].subject;
      });
    }, 3600);
    return () => window.clearInterval(timer);
  }, [isPaused, selectedSubject, trimesterDataset]);

  const summaryStats = useMemo(() => {
    if (!trimesterDataset.length) {
      return { avgTrim1: 0, avgTrim2: 0, avgTrim3: 0, delta: 0, bestSubject: null, bestEvolution: null };
    }
    const total = trimesterDataset.length;
    const avgTrim1 = Number((trimesterDataset.reduce((acc, d) => acc + d.trim1, 0) / total).toFixed(1));
    const avgTrim2 = Number((trimesterDataset.reduce((acc, d) => acc + d.trim2, 0) / total).toFixed(1));
    const avgTrim3 = Number((trimesterDataset.reduce((acc, d) => acc + d.trim3, 0) / total).toFixed(1));
    const delta = Number((avgTrim2 - avgTrim1).toFixed(1));

    const sortedByGrade = [...trimesterDataset].sort((a, b) => b.trim2 - a.trim2);
    const bestSubject = sortedByGrade[0];

    const sortedByEvolution = [...trimesterDataset].sort((a, b) => b.delta12 - a.delta12);
    const bestEvolution = sortedByEvolution[0];

    return { avgTrim1, avgTrim2, avgTrim3, delta, bestSubject, bestEvolution };
  }, [trimesterDataset]);

  const inspectedItem = useMemo(() => {
    return (
      trimesterDataset.find((d) => d.subject === currentSelectedSubject) ||
      trimesterDataset[0]
    );
  }, [trimesterDataset, currentSelectedSubject]);

  const renderFloatingPill = (props: any) => {
    const { x, y, width, value, index } = props;
    const isTarget =
      hoveredBarIndex === index ||
      (hoveredBarIndex === null && inspectedItem?.subject === trimesterDataset[index]?.subject);
    if (!isTarget || activeRange !== 'Todos Trimestres') return null;

    const pillWidth = 44;
    const pillHeight = 20;
    const pillX = x + width / 2 - pillWidth / 2;
    const pillY = Math.max(4, y - pillHeight - 6);

    return (
      <g className="pointer-events-none">
        <rect
          x={pillX}
          y={pillY}
          width={pillWidth}
          height={pillHeight}
          rx={10}
          fill="#232529"
        />
        <text
          x={pillX + pillWidth / 2}
          y={pillY + 13.5}
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize={10}
          fontWeight={600}
          fontFamily="'Google Sans', ui-sans-serif, system-ui, sans-serif"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {value}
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
      id="student-grade-history-chart"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <ChartHeader
        title="Histórico de Notas por Trimestre"
        badgeText="Trimestral"
        subtitle={`Evolução das notas de ${studentName}`}
        highlightMetric={{
          value: `${summaryStats.avgTrim2.toFixed(1).replace('.', ',')} ${unitLabel}`,
          status: summaryStats.delta >= 0 ? `+${summaryStats.delta} ${unitLabel}` : `${summaryStats.delta} ${unitLabel}`,
          trend: summaryStats.delta >= 0 ? 'good' : 'down',
        }}
        segmentedControl={{
          options: ['Todos Trimestres', '1º Trimestre', '2º Trimestre', '3º Trimestre'],
          selected: activeRange,
          onChange: (val) => setActiveRange(val as typeof activeRange),
        }}
      />

      {/* Mini Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <button
          type="button"
          onClick={() => setActiveRange('1º Trimestre')}
          className={`p-3 rounded-[18px] text-left border-0 transition-colors cursor-pointer ${
            activeRange === '1º Trimestre' ? 'bg-[#F2F2F7] ring-1 ring-[#232529]/15' : 'bg-[#FBFBFD] hover:bg-[#F2F2F7]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6E6E73]">1º Trimestre</span>
            <span className="w-2 h-2 rounded-full bg-[#232529]" />
          </div>
          <div className="text-lg font-semibold text-[#232529] mt-1 tabular-nums">
            {summaryStats.avgTrim1.toFixed(1).replace('.', ',')}
            <span className="text-[11px] font-normal text-[#6E6E73] ml-1">{unitLabel}</span>
          </div>
          <span className="text-[11px] text-[#6E6E73] block mt-0.5">Concluído</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveRange('2º Trimestre')}
          className={`p-3 rounded-[18px] text-left border-0 transition-colors cursor-pointer ${
            activeRange === '2º Trimestre' ? 'bg-[#f75142]/[0.08] ring-1 ring-[#f75142]/25' : 'bg-[#FBFBFD] hover:bg-[#F2F2F7]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#f75142]">2º Trimestre</span>
            <span className="w-2 h-2 rounded-full bg-[#f75142]" />
          </div>
          <div className="text-lg font-semibold text-[#232529] mt-1 tabular-nums">
            {summaryStats.avgTrim2.toFixed(1).replace('.', ',')}
            <span className="text-[11px] font-normal text-[#6E6E73] ml-1">{unitLabel}</span>
          </div>
          <span className={`text-[11px] font-medium block mt-0.5 tabular-nums ${summaryStats.delta >= 0 ? 'text-[#232529]' : 'text-[#f75142]'}`}>
            {summaryStats.delta >= 0 ? `+${summaryStats.delta}` : summaryStats.delta} {unitLabel} vs 1º
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveRange('3º Trimestre')}
          className={`p-3 rounded-[18px] text-left border-0 transition-colors cursor-pointer ${
            activeRange === '3º Trimestre' ? 'bg-[#F2F2F7] ring-1 ring-[#232529]/15' : 'bg-[#FBFBFD] hover:bg-[#F2F2F7]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6E6E73]">3º Trimestre</span>
            <span className="w-2 h-2 rounded-full bg-[#6E6E73]" />
          </div>
          <div className="text-lg font-semibold text-[#232529] mt-1 tabular-nums">
            {summaryStats.avgTrim3.toFixed(1).replace('.', ',')}
            <span className="text-[11px] font-normal text-[#6E6E73] ml-1">{unitLabel}</span>
          </div>
          <span className="text-[11px] text-[#6E6E73] block mt-0.5">Meta projectada</span>
        </button>

        <div className="p-3 rounded-[18px] bg-[#FBFBFD]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6E6E73]">Destaque</span>
            <SigreIcon name="workspace_premium" size={16} className="text-[#f75142]" />
          </div>
          <div className="text-sm font-semibold text-[#232529] mt-1 truncate" title={summaryStats.bestSubject?.subject}>
            {summaryStats.bestSubject?.shortSubject || '—'}
          </div>
          <span className="text-[11px] font-medium text-[#f75142] block mt-0.5 tabular-nums">
            {summaryStats.bestSubject && Number.isFinite(Number(summaryStats.bestSubject.trim2))
              ? `${Number(summaryStats.bestSubject.trim2).toFixed(1).replace('.', ',')} ${unitLabel}`
              : '—'}
          </span>
        </div>
      </div>

      {/* Subject Focus Selector */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-2 text-xs">
        <span className="text-[11px] font-medium text-[#6E6E73] shrink-0 mr-1">Foco:</span>
        {trimesterDataset.map((item) => {
          const isSelected = item.subject === currentSelectedSubject;
          return (
            <button
              key={item.subject}
              type="button"
              onClick={() => handleSelectSubject(item.subject)}
              className={`px-3 py-1 rounded-full text-xs font-medium border-0 transition-colors cursor-pointer shrink-0 tabular-nums ${
                isSelected
                  ? 'bg-[#f75142] text-white'
                  : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42]'
              }`}
            >
              <span>{item.shortSubject}</span>
              <span className={`ml-1.5 text-[10px] ${isSelected ? 'text-white/85' : 'text-[#6E6E73]'}`}>
                {item.trim2.toFixed(1).replace('.', ',')}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bar Chart */}
      <div className="relative h-72 w-full flex items-center justify-center my-2">
        <ResponsiveContainer key={activeRange} width="100%" height="100%">
          <BarChart
            data={trimesterDataset}
            margin={{ top: 32, right: 16, left: -20, bottom: 8 }}
            barGap={4}
            onClick={(state) => {
              if (state && typeof state.activeTooltipIndex === 'number') {
                const clickedItem = trimesterDataset[state.activeTooltipIndex];
                if (clickedItem) handleSelectSubject(clickedItem.subject);
              }
            }}
            onMouseLeave={() => setHoveredBarIndex(null)}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8E8ED" />

            <XAxis
              dataKey="shortSubject"
              tick={({ x, y, payload, index }) => {
                const isSelected = trimesterDataset[index]?.subject === currentSelectedSubject;
                return (
                  <text
                    x={x}
                    y={y + 12}
                    textAnchor="middle"
                    fill={isSelected ? '#f75142' : '#6E6E73'}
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
              domain={[0, maxScale]}
              ticks={
                maxScale === 10
                  ? [0, 2.5, 5, 7.5, 10]
                  : maxScale === 20
                    ? [0, 5, 10, 15, 20]
                    : [0, 1, 2, 3, 4, 5]
              }
              tick={{
                fontSize: 10,
                fill: '#6E6E73',
                fontWeight: 400,
                fontFamily: "'Google Sans', ui-sans-serif, system-ui, sans-serif",
              }}
              axisLine={false}
              tickLine={false}
              unit={` ${unitLabel}`}
            />

            <ReferenceLine
              y={passingThreshold}
              stroke="#6E6E73"
              strokeDasharray="4 4"
              strokeWidth={1.25}
              strokeOpacity={0.8}
              label={{
                value: `Mínimo ${passingThreshold.toFixed(1)}`,
                position: 'insideTopRight',
                fill: '#383B42',
                fontSize: 10,
                fontWeight: 500,
              }}
            />

            <Tooltip
              cursor={{ fill: 'rgba(242, 242, 247, 0.7)', radius: 12 }}
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const data = payload[0]?.payload as TrimesterDataPoint;
                  if (!data) return null;
                  const isPositive = data.delta12 >= 0;

                  return (
                    <div className="bg-[#232529] text-white p-3 rounded-[16px] shadow-[var(--shadow-soft-hover)] text-xs min-w-[200px]">
                      <div className="flex items-center justify-between gap-3 mb-2 pb-1.5 border-b border-white/10">
                        <span className="font-semibold text-white">{data.subject}</span>
                        <span className="text-[10px] font-medium text-[#E8E8ED]">{data.status}</span>
                      </div>
                      <div className="space-y-1.5 tabular-nums">
                        <div className="flex items-center justify-between">
                          <span className="text-[#E8E8ED]">1º Trimestre</span>
                          <span className="font-semibold">{data.trim1.toFixed(1).replace('.', ',')} {unitLabel}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#f75142] font-medium">2º Trimestre</span>
                          <span className="font-semibold text-white">{data.trim2.toFixed(1).replace('.', ',')} {unitLabel}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#E8E8ED]">3º Trimestre</span>
                          <span className="font-semibold">{data.trim3.toFixed(1).replace('.', ',')} {unitLabel}</span>
                        </div>
                        <div className="pt-1.5 mt-1 border-t border-white/10 flex items-center justify-between text-[11px]">
                          <span className="text-[#E8E8ED]">Evolução</span>
                          <span className={`font-semibold inline-flex items-center gap-1 ${isPositive ? 'text-white' : 'text-[#f75142]'}`}>
                            <SigreIcon name={isPositive ? 'trending_up' : 'trending_down'} size={14} />
                            <span>{isPositive ? `+${data.delta12}` : data.delta12} {unitLabel}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />

            {(activeRange === 'Todos Trimestres' || activeRange === '1º Trimestre') && (
              <Bar
                name="1º Trimestre"
                dataKey="trim1"
                fill="#232529"
                radius={[8, 8, 3, 3]}
                maxBarSize={activeRange === 'Todos Trimestres' ? 22 : 36}
                isAnimationActive={true}
                animationDuration={800}
                animationEasing="ease-out"
                onMouseEnter={(_, idx) => setHoveredBarIndex(idx)}
                onClick={(_, idx) => handleSelectSubject(trimesterDataset[idx].subject)}
              />
            )}

            {(activeRange === 'Todos Trimestres' || activeRange === '2º Trimestre') && (
              <Bar
                name="2º Trimestre"
                dataKey="trim2"
                radius={[8, 8, 3, 3]}
                maxBarSize={activeRange === 'Todos Trimestres' ? 26 : 40}
                isAnimationActive={true}
                animationDuration={900}
                animationEasing="ease-out"
                onMouseEnter={(_, idx) => setHoveredBarIndex(idx)}
                onClick={(_, idx) => handleSelectSubject(trimesterDataset[idx].subject)}
              >
                <LabelList dataKey="trim2" content={renderFloatingPill} />
                {trimesterDataset.map((item, idx) => {
                  const isSelected = item.subject === currentSelectedSubject;
                  return (
                    <Cell
                      key={`trim2-cell-${idx}`}
                      fill="#f75142"
                      className="cursor-pointer transition-opacity duration-300"
                      style={{ opacity: isSelected ? 1 : 0.72 }}
                    />
                  );
                })}
              </Bar>
            )}

            {(activeRange === 'Todos Trimestres' || activeRange === '3º Trimestre') && (
              <Bar
                name="3º Trimestre"
                dataKey="trim3"
                fill="#6E6E73"
                radius={[8, 8, 3, 3]}
                maxBarSize={activeRange === 'Todos Trimestres' ? 22 : 36}
                isAnimationActive={true}
                animationDuration={1000}
                animationEasing="ease-out"
                onMouseEnter={(_, idx) => setHoveredBarIndex(idx)}
                onClick={(_, idx) => handleSelectSubject(trimesterDataset[idx].subject)}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Focused Subject Inspector */}
      {inspectedItem && (
        <AnimatePresence mode="wait">
          <motion.div
            key={inspectedItem.subject}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.22 }}
            className="my-3 p-4 rounded-[20px] bg-[#FBFBFD] text-xs"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E8E8ED]">
              <div className="flex items-center gap-2 min-w-0">
                <SigreIcon name="menu_book" size={16} className="text-[#f75142]" />
                <span className="font-semibold text-[#232529] text-sm truncate">{inspectedItem.subject}</span>
                <span className={`text-[11px] font-medium ${inspectedItem.status === 'Aprovado' ? 'text-[#6E6E73]' : 'text-[#f75142]'}`}>
                  · {inspectedItem.status}
                </span>
              </div>

              <span className={`inline-flex items-center gap-1 font-medium text-[11px] tabular-nums ${inspectedItem.delta12 >= 0 ? 'text-[#232529]' : 'text-[#f75142]'}`}>
                <SigreIcon name={inspectedItem.delta12 >= 0 ? 'trending_up' : 'trending_down'} size={15} />
                <span>{inspectedItem.delta12 >= 0 ? `+${inspectedItem.delta12}` : inspectedItem.delta12} {unitLabel} vs 1º</span>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 tabular-nums">
              <div>
                <div className="text-[11px] text-[#6E6E73]">1º Trimestre</div>
                <div className="text-sm font-semibold text-[#232529] mt-0.5">
                  {inspectedItem.trim1.toFixed(1).replace('.', ',')} {unitLabel}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#f75142]">2º Trimestre</div>
                <div className="text-sm font-semibold text-[#232529] mt-0.5">
                  {inspectedItem.trim2.toFixed(1).replace('.', ',')} {unitLabel}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6E6E73]">3º Trimestre</div>
                <div className="text-sm font-semibold text-[#383B42] mt-0.5">
                  {inspectedItem.trim3.toFixed(1).replace('.', ',')} {unitLabel}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6E6E73]">Composição</div>
                <div className="text-xs font-medium text-[#383B42] mt-0.5 truncate">
                  MAC {inspectedItem.p1} · NPT {inspectedItem.trabalho}
                </div>
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-[#E8E8ED] flex items-start gap-2 text-[#383B42] text-xs">
              <SigreIcon name="info" size={15} className="text-[#6E6E73] shrink-0 mt-0.5" />
              <span>{inspectedItem.pedagogicalNote}</span>
            </div>
          </motion.div>
        </AnimatePresence>
      )}

      {/* Legend Footer */}
      <div className="pt-3 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-1.5 font-medium text-[#383B42]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#232529] shrink-0" />
            <span>1º Trimestre</span>
          </div>
          <div className="flex items-center gap-1.5 font-medium text-[#232529]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#f75142] shrink-0" />
            <span>2º Trimestre</span>
          </div>
          <div className="flex items-center gap-1.5 font-medium text-[#383B42]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#6E6E73] shrink-0" />
            <span>3º Trimestre</span>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#383B42] tabular-nums">
          <SigreIcon name="target" size={15} className="text-[#f75142]" />
          <span>Aprovação ≥ <strong className="text-[#232529] font-semibold">{passingThreshold.toFixed(1)} {unitLabel}</strong></span>
        </div>
      </div>
    </motion.div>
  );
};
