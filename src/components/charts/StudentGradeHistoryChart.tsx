import React, { useMemo, useState, useEffect } from 'react';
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
  trim1: number | null;
  trim2: number;
  trim3: number | null;
  delta12: number | null;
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
  'Ciências Integradas': 'C. Integ.',
  'Cidadania e Desenvolvimento': 'Cid. Des.',
  'Educação Física e Artística': 'Ed. Fís/Art.',
  'Língua Francesa': 'Francês',
  'Língua de Angola': 'L. Angola',
};

const SVG_W = 640;
const SVG_H = 264;
const PAD_L = 46;
const PAD_R = 16;
const PAD_T = 32;
const PAD_B = 34;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function roundedTopRectPath(x: number, y: number, w: number, h: number, rTop: number): string {
  if (h <= 0 || w <= 0) return '';
  const r = Math.min(rTop, w / 2, h);
  return [
    `M ${x} ${y + h}`,
    `L ${x} ${y + r}`,
    `Q ${x} ${y} ${x + r} ${y}`,
    `L ${x + w - r} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + r}`,
    `L ${x + w} ${y + h}`,
    'Z',
  ].join(' ');
}

export const StudentGradeHistoryChart: React.FC<StudentGradeHistoryChartProps> = ({
  grades,
  studentName = 'Estudante',
  regime,
  selectedSubject,
  onSelectSubject,
}) => {
  const [activeRange, setActiveRange] = useState<'Todos Trimestres' | '1º Trimestre' | 'Período Actual' | '3º Trimestre'>('Todos Trimestres');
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

  const { maxScale, passingThreshold, unitLabel, yTicks } = useMemo(() => {
    if (regime === 'primario_1_6') {
      return { maxScale: 10, passingThreshold: 5.0, unitLabel: 'val', yTicks: [0, 2.5, 5, 7.5, 10] };
    }
    if (regime === 'secundario_7_9') {
      return { maxScale: 20, passingThreshold: 10.0, unitLabel: 'val', yTicks: [0, 5, 10, 15, 20] };
    }
    return { maxScale: 10, passingThreshold: 5, unitLabel: 'pts', yTicks: [0, 2.5, 5, 7.5, 10] };
  }, [regime]);

  const trimesterDataset: TrimesterDataPoint[] = useMemo(() => {
    return grades.map((g) => {
      const shortSubject = SUBJECT_ABBREVIATIONS[g.subject] || g.subject;
      const trim2 = Number((Number(g.media) || 0).toFixed(1));
      const rawT1 = (g as any).trim1;
      const rawT3 = (g as any).trim3;
      const trim1 = typeof rawT1 === 'number' && Number.isFinite(rawT1) && rawT1 > 0 ? Number(rawT1.toFixed(1)) : null;
      const trim3 = typeof rawT3 === 'number' && Number.isFinite(rawT3) && rawT3 > 0 ? Number(rawT3.toFixed(1)) : null;
      const delta12 = trim1 !== null ? Number((trim2 - trim1).toFixed(1)) : null;

      let pedagogicalNote = 'Rendimento regular dentro do esperado para a classe.';
      if (trim2 === 0) {
        pedagogicalNote = 'Ainda sem lançamento de avaliações nesta disciplina.';
      } else if (trim2 >= maxScale * 0.85) {
        pedagogicalNote = 'Desempenho excelente com alto domínio dos objectivos pedagógicos.';
      } else if (delta12 !== null && delta12 >= maxScale * 0.08) {
        pedagogicalNote = 'Evolução positiva face ao 1º trimestre com esforço contínuo.';
      } else if (trim2 < passingThreshold) {
        pedagogicalNote = 'Necessita de acompanhamento pedagógico focado e tarefas de reforço.';
      } else if (delta12 !== null && delta12 < 0) {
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
  }, [grades, maxScale, passingThreshold]);

  const hasTrim1 = useMemo(() => trimesterDataset.some((d) => d.trim1 !== null), [trimesterDataset]);
  const hasTrim3 = useMemo(() => trimesterDataset.some((d) => d.trim3 !== null), [trimesterDataset]);

  const availableRanges = useMemo(() => {
    const opts: Array<'Todos Trimestres' | '1º Trimestre' | 'Período Actual' | '3º Trimestre'> = [];
    if (hasTrim1 || hasTrim3) {
      opts.push('Todos Trimestres');
      if (hasTrim1) opts.push('1º Trimestre');
      opts.push('Período Actual');
      if (hasTrim3) opts.push('3º Trimestre');
    } else {
      opts.push('Período Actual');
    }
    return opts;
  }, [hasTrim1, hasTrim3]);

  const effectiveRange = availableRanges.includes(activeRange) ? activeRange : availableRanges[0];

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
      return { avgTrim1: null, avgTrim2: 0, avgTrim3: null, delta: null, bestSubject: null };
    }
    const t1Items = trimesterDataset.filter((d) => d.trim1 !== null);
    const t3Items = trimesterDataset.filter((d) => d.trim3 !== null);
    const avgTrim1 = t1Items.length
      ? Number((t1Items.reduce((acc, d) => acc + (d.trim1 || 0), 0) / t1Items.length).toFixed(1))
      : null;
    const avgTrim2 = Number((trimesterDataset.reduce((acc, d) => acc + d.trim2, 0) / trimesterDataset.length).toFixed(1));
    const avgTrim3 = t3Items.length
      ? Number((t3Items.reduce((acc, d) => acc + (d.trim3 || 0), 0) / t3Items.length).toFixed(1))
      : null;
    const delta = avgTrim1 !== null ? Number((avgTrim2 - avgTrim1).toFixed(1)) : null;

    const sortedByGrade = [...trimesterDataset].sort((a, b) => b.trim2 - a.trim2);
    const bestSubject = sortedByGrade[0];

    return { avgTrim1, avgTrim2, avgTrim3, delta, bestSubject };
  }, [trimesterDataset]);

  const inspectedItem = useMemo(() => {
    return (
      trimesterDataset.find((d) => d.subject === currentSelectedSubject) ||
      trimesterDataset[0]
    );
  }, [trimesterDataset, currentSelectedSubject]);

  const showT1 = hasTrim1 && (effectiveRange === 'Todos Trimestres' || effectiveRange === '1º Trimestre');
  const showT2 = effectiveRange === 'Todos Trimestres' || effectiveRange === 'Período Actual';
  const showT3 = hasTrim3 && (effectiveRange === 'Todos Trimestres' || effectiveRange === '3º Trimestre');

  const barsGeometry = useMemo(() => {
    if (!trimesterDataset.length) return [];
    const n = trimesterDataset.length;
    const step = PLOT_W / n;
    const visibleSeriesCount = (showT1 ? 1 : 0) + (showT2 ? 1 : 0) + (showT3 ? 1 : 0);
    const barGap = visibleSeriesCount > 1 ? 4 : 0;
    const maxW = visibleSeriesCount > 1 ? 22 : 36;
    const barW = Math.min(maxW, Math.max(8, (step * 0.68 - barGap * Math.max(0, visibleSeriesCount - 1)) / Math.max(1, visibleSeriesCount)));
    const groupW = barW * visibleSeriesCount + barGap * Math.max(0, visibleSeriesCount - 1);
    const baseY = PAD_T + PLOT_H;

    return trimesterDataset.map((d, idx) => {
      const cx = PAD_L + step * (idx + 0.5);
      let cursorX = cx - groupW / 2;
      const items: Array<{ key: 'trim1' | 'trim2' | 'trim3'; val: number; x: number; y: number; w: number; h: number; fill: string }> = [];

      if (showT1) {
        const val = Math.max(0, Math.min(maxScale, d.trim1 ?? 0));
        const h = val > 0 ? Math.max(5, (val / maxScale) * PLOT_H) : 0;
        items.push({ key: 'trim1', val, x: cursorX, y: baseY - h, w: barW, h, fill: '#232529' });
        cursorX += barW + barGap;
      }
      if (showT2) {
        const val = Math.max(0, Math.min(maxScale, d.trim2 ?? 0));
        const h = val > 0 ? Math.max(5, (val / maxScale) * PLOT_H) : 0;
        items.push({ key: 'trim2', val, x: cursorX, y: baseY - h, w: barW, h, fill: '#f75142' });
        cursorX += barW + barGap;
      }
      if (showT3) {
        const val = Math.max(0, Math.min(maxScale, d.trim3 ?? 0));
        const h = val > 0 ? Math.max(5, (val / maxScale) * PLOT_H) : 0;
        items.push({ key: 'trim3', val, x: cursorX, y: baseY - h, w: barW, h, fill: '#6E6E73' });
      }

      const primaryBar = items.find((b) => b.key === 'trim2') || items[0];
      return {
        ...d,
        idx,
        cx,
        step,
        bars: items,
        primaryBar,
      };
    });
  }, [trimesterDataset, showT1, showT2, showT3, maxScale]);

  const hoveredGroup = hoveredBarIndex !== null ? barsGeometry[hoveredBarIndex] : null;
  const thresholdY = PAD_T + ((maxScale - passingThreshold) / maxScale) * PLOT_H;

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
      className="bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between relative"
      id="student-grade-history-chart"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false);
        setHoveredBarIndex(null);
      }}
    >
      <ChartHeader
        title="Histórico de Notas por Disciplina"
        badgeText="Pauta"
        subtitle={
          hasTrim1 || hasTrim3
            ? `Evolução das notas de ${studentName}`
            : `Registo do período actual de ${studentName}`
        }
        highlightMetric={{
          value: `${summaryStats.avgTrim2.toFixed(1).replace('.', ',')} ${unitLabel}`,
          status:
            summaryStats.delta !== null
              ? `${summaryStats.delta >= 0 ? `+${summaryStats.delta}` : summaryStats.delta} ${unitLabel}`
              : summaryStats.avgTrim2 >= passingThreshold
                ? 'Aprovado'
                : 'Em acompanhamento',
          trend: summaryStats.delta !== null
            ? summaryStats.delta >= 0 ? 'good' : 'down'
            : summaryStats.avgTrim2 >= passingThreshold ? 'good' : 'down',
        }}
        segmentedControl={
          availableRanges.length > 1
            ? {
                options: availableRanges,
                selected: effectiveRange,
                onChange: (val) => setActiveRange(val as typeof activeRange),
              }
            : undefined
        }
      />

      {/* Mini Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <div className="p-3 rounded-[18px] bg-[#FBFBFD] text-left">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6E6E73]">1º Trimestre</span>
            <span className={`w-2 h-2 rounded-full ${hasTrim1 ? 'bg-[#232529]' : 'bg-[#E8E8ED]'}`} />
          </div>
          <div className="text-lg font-semibold text-[#232529] mt-1 tabular-nums">
            {summaryStats.avgTrim1 !== null ? (
              <>
                {summaryStats.avgTrim1.toFixed(1).replace('.', ',')}
                <span className="text-[11px] font-normal text-[#6E6E73] ml-1">{unitLabel}</span>
              </>
            ) : (
              '—'
            )}
          </div>
          <span className="text-[11px] text-[#6E6E73] block mt-0.5">
            {hasTrim1 ? 'Concluído' : 'Sem lançamento'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setActiveRange('Período Actual')}
          className={`p-3 rounded-[18px] text-left border-0 transition-colors cursor-pointer ${
            effectiveRange === 'Período Actual' ? 'bg-[#f75142]/[0.08] ring-1 ring-[#f75142]/25' : 'bg-[#FBFBFD] hover:bg-[#F2F2F7]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#f75142]">Período Actual</span>
            <span className="w-2 h-2 rounded-full bg-[#f75142]" />
          </div>
          <div className="text-lg font-semibold text-[#232529] mt-1 tabular-nums">
            {summaryStats.avgTrim2.toFixed(1).replace('.', ',')}
            <span className="text-[11px] font-normal text-[#6E6E73] ml-1">{unitLabel}</span>
          </div>
          <span className="text-[11px] font-medium block mt-0.5 tabular-nums text-[#383B42]">
            {summaryStats.delta !== null
              ? `${summaryStats.delta >= 0 ? `+${summaryStats.delta}` : summaryStats.delta} ${unitLabel} vs 1º`
              : `${trimesterDataset.length} disciplina(s)`}
          </span>
        </button>

        <div className="p-3 rounded-[18px] bg-[#FBFBFD] text-left">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6E6E73]">3º Trimestre</span>
            <span className={`w-2 h-2 rounded-full ${hasTrim3 ? 'bg-[#6E6E73]' : 'bg-[#E8E8ED]'}`} />
          </div>
          <div className="text-lg font-semibold text-[#232529] mt-1 tabular-nums">
            {summaryStats.avgTrim3 !== null ? (
              <>
                {summaryStats.avgTrim3.toFixed(1).replace('.', ',')}
                <span className="text-[11px] font-normal text-[#6E6E73] ml-1">{unitLabel}</span>
              </>
            ) : (
              '—'
            )}
          </div>
          <span className="text-[11px] text-[#6E6E73] block mt-0.5">
            {hasTrim3 ? 'Concluído' : 'Sem lançamento'}
          </span>
        </div>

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
              <span className={`ml-1.5 text-[11px] ${isSelected ? 'text-white/90' : 'text-[#6E6E73]'}`}>
                {item.trim2.toFixed(1).replace('.', ',')}
              </span>
            </button>
          );
        })}
      </div>

      {/* Native SVG Bar Chart */}
      <div className="relative h-72 w-full flex items-center justify-center my-2">
        {!trimesterDataset.length ? (
          <div className="flex flex-col items-center justify-center rounded-[20px] bg-[#FBFBFD] px-4 text-center w-full h-full">
            <SigreIcon name="bar_chart" size={24} className="text-[#6E6E73] mb-1.5" />
            <span className="text-[13px] font-medium text-[#6E6E73]">
              Sem disciplinas registadas neste plano curricular
            </span>
          </div>
        ) : (
          <div className="relative w-full h-full">
            {hoveredGroup && (
              <div
                className="absolute top-0 z-10 bg-[#232529] text-white p-3 rounded-[16px] shadow-[var(--shadow-soft-hover)] text-xs min-w-[188px] max-w-[240px] pointer-events-none -translate-x-1/2"
                style={{
                  left: `${Math.min(76, Math.max(24, (hoveredGroup.cx / SVG_W) * 100))}%`,
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-white/10">
                  <span className="font-semibold text-white truncate">{hoveredGroup.subject}</span>
                  <span className="text-[11px] font-medium text-[#E8E8ED] shrink-0">{hoveredGroup.status}</span>
                </div>
                <div className="space-y-1 tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#E8E8ED]">1º Trimestre</span>
                    <span className="font-semibold">
                      {hoveredGroup.trim1 !== null ? `${hoveredGroup.trim1.toFixed(1).replace('.', ',')} ${unitLabel}` : 'Sem lançamento'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#f75142] font-medium">Período Actual</span>
                    <span className="font-semibold text-white">{hoveredGroup.trim2.toFixed(1).replace('.', ',')} {unitLabel}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#E8E8ED]">3º Trimestre</span>
                    <span className="font-semibold">
                      {hoveredGroup.trim3 !== null ? `${hoveredGroup.trim3.toFixed(1).replace('.', ',')} ${unitLabel}` : 'Sem lançamento'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <svg
              className="w-full h-full overflow-visible"
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              role="img"
              aria-label={`Histórico de notas de ${studentName}`}
            >
              {/* Horizontal Gridlines & Y Ticks */}
              {yTicks.map((tick) => {
                const y = PAD_T + ((maxScale - tick) / maxScale) * PLOT_H;
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_L}
                      y1={y}
                      x2={SVG_W - PAD_R}
                      y2={y}
                      stroke="#E8E8ED"
                      strokeWidth={1}
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={PAD_L - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#6E6E73"
                      fontSize={11}
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Passing Threshold Dashed Line */}
              <line
                x1={PAD_L}
                y1={thresholdY}
                x2={SVG_W - PAD_R}
                y2={thresholdY}
                stroke="#6E6E73"
                strokeDasharray="4 4"
                strokeWidth={1.25}
                strokeOpacity={0.8}
              />
              <text
                x={SVG_W - PAD_R - 4}
                y={thresholdY - 6}
                textAnchor="end"
                fill="#383B42"
                fontSize={11}
                fontWeight={500}
              >
                Mínimo {passingThreshold.toFixed(1)}
              </text>

              {/* Subject Bar Groups */}
              {barsGeometry.map((g) => {
                const isSelected = g.subject === currentSelectedSubject;
                const isTarget =
                  hoveredBarIndex === g.idx ||
                  (hoveredBarIndex === null && inspectedItem?.subject === g.subject);
                const pillW = 42;
                const pillH = 20;
                const pillCenter = g.primaryBar ? g.primaryBar.x + g.primaryBar.w / 2 : g.cx;
                const pillTop = g.primaryBar ? g.primaryBar.y : PAD_T + PLOT_H;
                const pillX = Math.max(PAD_L, Math.min(SVG_W - PAD_R - pillW, pillCenter - pillW / 2));
                const pillY = Math.max(4, pillTop - pillH - 6);

                return (
                  <g
                    key={g.subject}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredBarIndex(g.idx)}
                    onClick={() => handleSelectSubject(g.subject)}
                  >
                    <rect
                      x={g.cx - g.step * 0.44}
                      y={PAD_T}
                      width={g.step * 0.88}
                      height={PLOT_H}
                      rx={10}
                      fill={hoveredBarIndex === g.idx ? 'rgba(242, 242, 247, 0.7)' : 'transparent'}
                    />

                    {g.bars.map((bar) => {
                      const d = roundedTopRectPath(bar.x, bar.y, bar.w, bar.h, 7);
                      if (!d) return null;
                      return (
                        <path
                          key={bar.key}
                          d={d}
                          fill={bar.fill}
                          style={{
                            opacity: bar.key === 'trim2' ? (isSelected ? 1 : 0.72) : isSelected ? 0.95 : 0.8,
                          }}
                          className="transition-opacity duration-300"
                        />
                      );
                    })}

                    {isTarget && g.primaryBar && (
                      <g className="pointer-events-none">
                        <rect
                          x={pillX}
                          y={pillY}
                          width={pillW}
                          height={pillH}
                          rx={10}
                          fill="#232529"
                        />
                        <text
                          x={pillX + pillW / 2}
                          y={pillY + 13.5}
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize={11}
                          fontWeight={600}
                        >
                          {g.primaryBar.val.toFixed(1)}
                        </text>
                      </g>
                    )}

                    <text
                      x={g.cx}
                      y={SVG_H - 10}
                      textAnchor="middle"
                      fill={isSelected ? '#f75142' : '#6E6E73'}
                      fontSize={trimesterDataset.length > 9 ? 10.5 : 11}
                      fontWeight={isSelected ? 600 : 400}
                    >
                      {g.shortSubject}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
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

              {inspectedItem.delta12 !== null && (
                <span className={`inline-flex items-center gap-1 font-medium text-[11px] tabular-nums ${inspectedItem.delta12 >= 0 ? 'text-[#232529]' : 'text-[#f75142]'}`}>
                  <SigreIcon name={inspectedItem.delta12 >= 0 ? 'trending_up' : 'trending_down'} size={15} />
                  <span>{inspectedItem.delta12 >= 0 ? `+${inspectedItem.delta12}` : inspectedItem.delta12} {unitLabel} vs 1º</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 tabular-nums">
              <div>
                <div className="text-[11px] text-[#6E6E73]">1º Trimestre</div>
                <div className="text-sm font-semibold text-[#232529] mt-0.5">
                  {inspectedItem.trim1 !== null ? `${inspectedItem.trim1.toFixed(1).replace('.', ',')} ${unitLabel}` : 'Sem lançamento'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#f75142]">Período Actual</div>
                <div className="text-sm font-semibold text-[#232529] mt-0.5">
                  {inspectedItem.trim2.toFixed(1).replace('.', ',')} {unitLabel}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6E6E73]">3º Trimestre</div>
                <div className="text-sm font-semibold text-[#383B42] mt-0.5">
                  {inspectedItem.trim3 !== null ? `${inspectedItem.trim3.toFixed(1).replace('.', ',')} ${unitLabel}` : 'Sem lançamento'}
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
          {hasTrim1 && (
            <div className="flex items-center gap-1.5 font-medium text-[#383B42]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#232529] shrink-0" />
              <span>1º Trimestre</span>
            </div>
          )}
          <div className="flex items-center gap-1.5 font-medium text-[#232529]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#f75142] shrink-0" />
            <span>Período Actual</span>
          </div>
          {hasTrim3 && (
            <div className="flex items-center gap-1.5 font-medium text-[#383B42]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#6E6E73] shrink-0" />
              <span>3º Trimestre</span>
            </div>
          )}
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#383B42] tabular-nums">
          <SigreIcon name="target" size={15} className="text-[#f75142]" />
          <span>Aprovação ≥ <strong className="text-[#232529] font-semibold">{passingThreshold.toFixed(1)} {unitLabel}</strong></span>
        </div>
      </div>
    </motion.div>
  );
};
