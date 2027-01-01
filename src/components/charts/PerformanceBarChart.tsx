import React, { useMemo, useState } from 'react';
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

const SVG_W = 460;
const SVG_H = 210;
const PAD_L = 36;
const PAD_R = 16;
const PAD_T = 24;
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
  title = 'Desempenho',
  targetRate = 80,
  onOpenDrillDown,
}) => {
  const availableRanges = useMemo(() => {
    const ranges: Array<'Actual' | 'Anual' | 'Disciplinas'> = [];
    if (externalData && externalData.length > 0) ranges.push('Actual');
    if (annualData && annualData.length > 0) ranges.push('Anual');
    if (subjectsData && subjectsData.length > 0) ranges.push('Disciplinas');
    if (ranges.length === 0) ranges.push('Actual');
    return ranges;
  }, [externalData, annualData, subjectsData]);

  const [activeRange, setActiveRange] = useState<'Actual' | 'Anual' | 'Disciplinas'>('Actual');
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const effectiveRange = availableRanges.includes(activeRange) ? activeRange : availableRanges[0];

  const currentData = useMemo(() => {
    if (effectiveRange === 'Disciplinas' && subjectsData?.length) return subjectsData;
    if (effectiveRange === 'Anual' && annualData?.length) return annualData;
    if (externalData && externalData.length > 0) return externalData;
    return [];
  }, [effectiveRange, externalData, annualData, subjectsData]);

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
  const selectedItem = currentData[focusIdx] || currentData[currentData.length - 1];

  const groups = useMemo(() => {
    if (!currentData.length) return [];
    const n = currentData.length;
    const step = PLOT_W / n;
    const apW = Math.min(32, Math.max(14, step * 0.24));
    const repW = Math.min(24, Math.max(12, step * 0.18));
    const barGap = 6;
    const pairW = apW + barGap + repW;
    const baseY = PAD_T + PLOT_H;

    return currentData.map((d, idx) => {
      const cx = PAD_L + step * (idx + 0.5);
      const apVal = Math.max(0, Math.min(100, Number(d.aprovacao) || 0));
      const repVal = Math.max(0, Math.min(100, Number(d.reprovacao) || 0));
      const apH = apVal > 0 ? Math.max(6, (apVal / 100) * PLOT_H) : 0;
      const repH = repVal > 0 ? Math.max(6, (repVal / 100) * PLOT_H) : 0;
      const apX = cx - pairW / 2;
      const repX = apX + apW + barGap;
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

  const targetY = PAD_T + ((100 - targetRate) / 100) * PLOT_H;

  return (
    <div
      className="bg-white rounded-[24px] p-5 sm:p-6 border border-[#E8E8ED] flex flex-col justify-between h-full"
      onMouseLeave={() => setHoveredIndex(null)}
    >
      <ChartHeader
        title={title}
        highlightMetric={{ value: `${averageApproval}%` }}
        segmentedControl={
          availableRanges.length > 1
            ? {
                options: availableRanges,
                selected: effectiveRange,
                onChange: (val) => {
                  setActiveRange(val as 'Actual' | 'Anual' | 'Disciplinas');
                  setSelectedIndex(0);
                  setHoveredIndex(null);
                },
              }
            : undefined
        }
      />

      <div className="relative w-full flex items-center justify-center my-1">
        {!hasEvaluations ? (
          <div className="flex flex-col items-center justify-center rounded-[18px] bg-[#F3F5F8] px-4 py-10 text-center w-full">
            <SigreIcon name="bar_chart" size={22} className="text-[#6E6E73] mb-1.5" />
            <span className="text-[12px] font-medium text-[#6E6E73]">Sem avaliações</span>
          </div>
        ) : (
          <svg
            key={`${effectiveRange}-${currentData.length}`}
            className="w-full h-auto block overflow-visible"
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`${title}: ${averageApproval}%`}
          >
            {/* Grelha minimalista */}
            {[0, 50, 100].map((tick) => {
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
                    y={y + 3.5}
                    textAnchor="end"
                    fill="#6E6E73"
                    fontSize={10.5}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {tick}%
                  </text>
                </g>
              );
            })}

            {/* Linha horizontal de meta deslizando da esquerda para a direita */}
            <g className="sigre-target-alive">
              <line
                x1={PAD_L}
                y1={targetY}
                x2={SVG_W - PAD_R}
                y2={targetY}
                stroke="#6E6E73"
                strokeDasharray="4 4"
                strokeWidth={1}
                strokeOpacity={0.65}
              />
              <text
                x={SVG_W - PAD_R}
                y={targetY - 5}
                textAnchor="end"
                fill="#6E6E73"
                fontSize={10}
                fontWeight={500}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                Meta {targetRate}%
              </text>
            </g>

            {/* Barras em onda (scaleY 0 -> 1 via GPU) */}
            {groups.map((g) => {
              const isFocused = focusIdx === g.idx;
              const isDimmed = hoveredIndex !== null && hoveredIndex !== g.idx;
              const apPath = roundedTopRectPath(g.apX, g.apY, g.apW, g.apH, 7);
              const repPath = roundedTopRectPath(g.repX, g.repY, g.repW, g.repH, 7);

              return (
                <g
                  key={`${g.period}-${g.idx}`}
                  className="cursor-pointer transition-opacity duration-200"
                  style={{ opacity: isDimmed ? 0.38 : 1 }}
                  onMouseEnter={() => setHoveredIndex(g.idx)}
                  onClick={() => setSelectedIndex(g.idx)}
                >
                  <rect
                    x={g.cx - g.step * 0.42}
                    y={PAD_T}
                    width={g.step * 0.84}
                    height={PLOT_H}
                    fill="transparent"
                  />

                  {apPath && (
                    <path
                      d={apPath}
                      fill="#1E2024"
                      className="sigre-bar-wave"
                      style={{
                        transformBox: 'fill-box',
                        transformOrigin: 'center bottom',
                        animationDelay: `${g.idx * 60}ms`,
                      }}
                    />
                  )}
                  {repPath && (
                    <path
                      d={repPath}
                      fill="#E05A4F"
                      className="sigre-bar-wave"
                      style={{
                        transformBox: 'fill-box',
                        transformOrigin: 'center bottom',
                        animationDelay: `${g.idx * 60 + 45}ms`,
                      }}
                    />
                  )}

                  {isFocused && g.apVal > 0 && (
                    <text
                      x={g.apX + g.apW / 2}
                      y={Math.max(12, g.apY - 6)}
                      textAnchor="middle"
                      fill="#1E2024"
                      fontSize={10.5}
                      fontWeight={600}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {g.apVal}%
                    </text>
                  )}

                  <text
                    x={g.cx}
                    y={SVG_H - 6}
                    textAnchor="middle"
                    fill={isFocused ? '#1E2024' : '#6E6E73'}
                    fontSize={10.5}
                    fontWeight={isFocused ? 600 : 400}
                  >
                    {g.period}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Legenda plana de uma linha */}
      <div className="pt-3 mt-2 border-t border-[#E8E8ED] flex items-center justify-between gap-3 text-[11px]">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#6E6E73]">
            <span className="w-2 h-2 rounded-full bg-[#1E2024] shrink-0" />
            <span>Aprovação</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-[#6E6E73]">
            <span className="w-2 h-2 rounded-full bg-[#E05A4F] shrink-0" />
            <span>Reprovação</span>
          </span>
        </div>

        {onOpenDrillDown && selectedItem && hasEvaluations && (
          <button
            type="button"
            onClick={() => onOpenDrillDown(selectedItem.period)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E2024] hover:text-[#E05A4F] transition-colors cursor-pointer whitespace-nowrap shrink-0 bg-transparent border-0 p-0"
          >
            <span>Detalhes</span>
            <SigreIcon name="arrow_forward" size={14} />
          </button>
        )}
      </div>
    </div>
  );
};
