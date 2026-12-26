import React, { useMemo, useState, useEffect } from 'react';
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
  annualData?: PerformanceDataItem[];
  subjectsData?: PerformanceDataItem[];
  title?: string;
  badgeText?: string;
  subtitle?: string;
  targetRate?: number;
  onOpenDrillDown?: (period: string) => void;
}

const SVG_W = 480;
const SVG_H = 228;
const PAD_L = 40;
const PAD_R = 16;
const PAD_T = 32;
const PAD_B = 28;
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

export const PerformanceBarChart: React.FC<PerformanceBarChartProps> = ({
  data: externalData,
  annualData,
  subjectsData,
  title = 'Relatório de Desempenho',
  badgeText = 'Desempenho',
  subtitle = 'Evolução e aproveitamento por período lectivo',
  targetRate: initialTarget = 80,
  onOpenDrillDown,
}) => {
  const availableRanges = useMemo(() => {
    const ranges: Array<'Período Actual' | 'Anual' | 'Disciplinas'> = [];
    if (externalData && externalData.length > 0) ranges.push('Período Actual');
    if (annualData && annualData.length > 0) ranges.push('Anual');
    if (subjectsData && subjectsData.length > 0) ranges.push('Disciplinas');
    if (ranges.length === 0) ranges.push('Período Actual');
    return ranges;
  }, [externalData, annualData, subjectsData]);

  const [activeRange, setActiveRange] = useState<'Período Actual' | 'Anual' | 'Disciplinas'>('Período Actual');
  const [targetRate, setTargetRate] = useState<number>(initialTarget);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const effectiveRange = availableRanges.includes(activeRange) ? activeRange : availableRanges[0];

  const currentData = useMemo(() => {
    if (effectiveRange === 'Disciplinas' && subjectsData?.length) return subjectsData;
    if (effectiveRange === 'Anual' && annualData?.length) return annualData;
    if (externalData && externalData.length > 0) return externalData;
    return [];
  }, [effectiveRange, externalData, annualData, subjectsData]);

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
    const sum = currentData.reduce((acc, curr) => acc + (Number(curr.aprovacao) || 0), 0);
    return Math.round(sum / currentData.length);
  }, [currentData]);

  const hasEvaluations = useMemo(() => {
    if (!currentData.length) return false;
    return currentData.some(
      (d) =>
        (Number(d.aprovacao) || 0) > 0 ||
        (Number(d.reprovacao) || 0) > 0 ||
        (Number(d.totalAvaliados) || 0) > 0
    );
  }, [currentData]);

  const safeIndex = Math.min(selectedIndex, Math.max(0, currentData.length - 1));
  const focusIdx = hoveredIndex !== null ? hoveredIndex : safeIndex;
  const selectedItem = currentData[safeIndex] || currentData[currentData.length - 1];

  const groups = useMemo(() => {
    if (!currentData.length) return [];
    const n = currentData.length;
    const step = PLOT_W / n;
    const apW = Math.min(34, Math.max(16, step * 0.24));
    const repW = Math.min(26, Math.max(14, step * 0.19));
    const barGap = 6;
    const pairW = apW + barGap + repW;

    return currentData.map((d, idx) => {
      const cx = PAD_L + step * (idx + 0.5);
      const apVal = Math.max(0, Math.min(100, Number(d.aprovacao) || 0));
      const repVal = Math.max(0, Math.min(100, Number(d.reprovacao) || 0));
      const apH = apVal > 0 ? Math.max(6, (apVal / 100) * PLOT_H) : 0;
      const repH = repVal > 0 ? Math.max(6, (repVal / 100) * PLOT_H) : 0;
      const apX = cx - pairW / 2;
      const repX = apX + apW + barGap;
      const baseY = PAD_T + PLOT_H;
      return {
        ...d,
        idx,
        cx,
        step,
        apVal,
        repVal,
        apX,
        apY: baseY - apH,
        apW,
        apH,
        repX,
        repY: baseY - repH,
        repW,
        repH,
      };
    });
  }, [currentData]);

  const hoveredGroup = hoveredIndex !== null ? groups[hoveredIndex] : null;
  const targetY = PAD_T + ((100 - targetRate) / 100) * PLOT_H;

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
      className="bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between relative"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false);
        setHoveredIndex(null);
      }}
    >
      <ChartHeader
        title={title}
        badgeText={badgeText}
        subtitle={subtitle}
        highlightMetric={{
          value: `${averageApproval}%`,
          status: !hasEvaluations ? 'Sem avaliações' : averageApproval >= targetRate ? 'Meta superada' : 'Abaixo da meta',
          trend: !hasEvaluations ? 'neutral' : averageApproval >= targetRate ? 'good' : 'down',
        }}
        segmentedControl={
          availableRanges.length > 1
            ? {
                options: availableRanges,
                selected: effectiveRange,
                onChange: (val) => {
                  setActiveRange(val as 'Período Actual' | 'Anual' | 'Disciplinas');
                  setSelectedIndex(0);
                },
              }
            : undefined
        }
      />

      {/* Target Adjuster */}
      <div className="flex items-center justify-between gap-2 px-1 mb-1 text-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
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

      {/* Native SVG Bar Chart */}
      <div className="relative h-60 w-full flex items-center justify-center my-2">
        {!hasEvaluations ? (
          <div className="flex flex-col items-center justify-center rounded-[20px] bg-[#FBFBFD] px-4 text-center w-full h-full">
            <SigreIcon name="bar_chart" size={24} className="text-[#6E6E73] mb-1.5" />
            <span className="text-[13px] font-medium text-[#6E6E73]">
              Sem avaliações lançadas para este período
            </span>
          </div>
        ) : (
          <div className="relative w-full h-full">
            {hoveredGroup && (
              <div
                className="absolute top-0 z-10 bg-[#232529] text-white p-2.5 rounded-[16px] shadow-[var(--shadow-soft-hover)] text-xs min-w-[148px] max-w-[190px] pointer-events-none -translate-x-1/2"
                style={{
                  left: `${Math.min(76, Math.max(24, (hoveredGroup.cx / SVG_W) * 100))}%`,
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5 pb-1 border-b border-white/10">
                  <span className="font-semibold text-white truncate">{hoveredGroup.period}</span>
                  <span className="text-[11px] text-[#E8E8ED] tabular-nums shrink-0">
                    Meta {targetRate}%
                  </span>
                </div>
                <div className="space-y-0.5 tabular-nums">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#E8E8ED]">Aprovação</span>
                    <span className="font-semibold text-white">{hoveredGroup.apVal}%</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#E8E8ED]">Reprovação</span>
                    <span className="font-semibold text-[#f75142]">{hoveredGroup.repVal}%</span>
                  </div>
                </div>
              </div>
            )}

            <svg
              className="w-full h-full overflow-visible"
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              role="img"
              aria-label={`${title}: ${averageApproval}% média de aprovação`}
            >
              {/* Horizontal Gridlines & Y Ticks */}
              {[0, 25, 50, 75, 100].map((tick) => {
                const y = PAD_T + ((100 - tick) / 100) * PLOT_H;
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
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {/* Target Reference Line */}
              <line
                x1={PAD_L}
                y1={targetY}
                x2={SVG_W - PAD_R}
                y2={targetY}
                stroke="#6E6E73"
                strokeDasharray="4 4"
                strokeWidth={1.25}
                strokeOpacity={0.8}
              />

              {/* Grouped Bars */}
              {groups.map((g) => {
                const isSelected = safeIndex === g.idx;
                const isFocused = focusIdx === g.idx;
                const apPath = roundedTopRectPath(g.apX, g.apY, g.apW, g.apH, 8);
                const repPath = roundedTopRectPath(g.repX, g.repY, g.repW, g.repH, 8);
                const pillW = 46;
                const pillH = 21;
                const pillX = Math.max(PAD_L, Math.min(SVG_W - PAD_R - pillW, g.apX + g.apW / 2 - pillW / 2));
                const pillY = Math.max(2, g.apY - pillH - 6);

                return (
                  <g
                    key={`${g.period}-${g.idx}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIndex(g.idx)}
                    onClick={() => {
                      setSelectedIndex(g.idx);
                      setIsPaused(true);
                    }}
                  >
                    {/* Subtle hover band */}
                    <rect
                      x={g.cx - g.step * 0.42}
                      y={PAD_T}
                      width={g.step * 0.84}
                      height={PLOT_H}
                      rx={12}
                      fill={isFocused ? 'rgba(242, 242, 247, 0.7)' : 'transparent'}
                      className="transition-colors duration-200"
                    />

                    {apPath && (
                      <path
                        d={apPath}
                        fill={isSelected ? '#232529' : '#383B42'}
                        style={{ opacity: isFocused || isSelected ? 1 : 0.75 }}
                        className="transition-all duration-300"
                      />
                    )}
                    {repPath && (
                      <path
                        d={repPath}
                        fill="#f75142"
                        style={{ opacity: isFocused || isSelected ? 1 : 0.85 }}
                        className="transition-all duration-300"
                      />
                    )}

                    {/* Floating Pill above focused Approval Bar */}
                    {isFocused && (
                      <g className="pointer-events-none">
                        <rect
                          x={pillX}
                          y={pillY}
                          width={pillW}
                          height={pillH}
                          rx={10.5}
                          fill="#232529"
                        />
                        <text
                          x={pillX + pillW / 2}
                          y={pillY + 14}
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize={11}
                          fontWeight={600}
                        >
                          {g.apVal}%
                        </text>
                      </g>
                    )}

                    {/* X Axis Period Label */}
                    <text
                      x={g.cx}
                      y={SVG_H - 6}
                      textAnchor="middle"
                      fill={isSelected ? '#232529' : '#6E6E73'}
                      fontSize={11}
                      fontWeight={isSelected ? 600 : 400}
                    >
                      {g.period}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Selected Period Summary */}
      {selectedItem && hasEvaluations && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${effectiveRange}-${selectedItem.period}`}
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
