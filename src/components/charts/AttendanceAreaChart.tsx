import React, { useState, useMemo, useId } from 'react';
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
  weeklyData?: AttendanceTrendItem[];
  monthlyData?: AttendanceTrendItem[];
  title?: string;
  badgeText?: string;
  subtitle?: string;
  averageRate?: number;
  onOpenDrillDown?: (period: string) => void;
}

const SVG_W = 440;
const SVG_H = 192;
const PAD_L = 36;
const PAD_R = 16;
const PAD_T = 20;
const PAD_B = 28;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function buildSmoothLinePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    const p = pts[0];
    return `M ${Math.max(PAD_L, p.x - 48).toFixed(1)} ${p.y.toFixed(1)} L ${Math.min(SVG_W - PAD_R, p.x + 48).toFixed(1)} ${p.y.toFixed(1)}`;
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export const AttendanceAreaChart: React.FC<AttendanceAreaChartProps> = ({
  data: externalData,
  weeklyData,
  monthlyData,
  title = 'Assiduidade',
  averageRate: initialAvg,
  onOpenDrillDown,
}) => {
  const gradId = useId();
  const availableRanges = useMemo(() => {
    const ranges: Array<'Semanal' | 'Mensal' | 'Anual'> = [];
    if (weeklyData && weeklyData.length > 0) ranges.push('Semanal');
    if (monthlyData && monthlyData.length > 0) ranges.push('Mensal');
    ranges.push('Anual');
    return ranges;
  }, [weeklyData, monthlyData]);

  const [activeRange, setActiveRange] = useState<'Semanal' | 'Mensal' | 'Anual'>('Anual');
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const effectiveRange = availableRanges.includes(activeRange) ? activeRange : availableRanges[0];

  const currentData = useMemo(() => {
    if (effectiveRange === 'Semanal' && weeklyData?.length) return weeklyData;
    if (effectiveRange === 'Mensal' && monthlyData?.length) return monthlyData;
    if (externalData && externalData.length > 0) return externalData;
    return [];
  }, [effectiveRange, externalData, weeklyData, monthlyData]);

  const calculatedRate = useMemo(() => {
    if (!currentData.length) return initialAvg || 0;
    const sum = currentData.reduce((acc, curr) => acc + (Number(curr.presencial) || 0), 0);
    const avg = sum / currentData.length;
    if (avg === 0 && typeof initialAvg === 'number' && initialAvg > 0) {
      return Number(initialAvg.toFixed(1));
    }
    return Number(avg.toFixed(1));
  }, [currentData, initialAvg]);

  const hasRecords = useMemo(() => {
    if (!currentData.length) return false;
    return currentData.some(
      (d) =>
        (Number(d.presencial) || 0) > 0 ||
        (Number(d.totalPresentes) || 0) > 0 ||
        (Number(d.totalFaltas) || 0) > 0
    );
  }, [currentData]);

  const safeIndex = Math.min(selectedIndex, Math.max(0, currentData.length - 1));
  const activeIdx = hoveredIndex !== null ? hoveredIndex : safeIndex;
  const selectedItem = currentData[activeIdx] || currentData[currentData.length - 1];

  const points = useMemo(() => {
    if (!currentData.length) return [];
    const n = currentData.length;
    return currentData.map((d, idx) => {
      const val = Math.max(0, Math.min(100, Number(d.presencial) || 0));
      const x = n === 1 ? PAD_L + PLOT_W / 2 : PAD_L + (idx / (n - 1)) * PLOT_W;
      const y = PAD_T + ((100 - val) / 100) * PLOT_H;
      return { ...d, val, x, y, idx };
    });
  }, [currentData]);

  const linePath = useMemo(() => buildSmoothLinePath(points), [points]);
  const areaPath = useMemo(() => {
    if (!points.length) return '';
    const baseY = PAD_T + PLOT_H;
    if (points.length === 1) {
      const p = points[0];
      const xL = Math.max(PAD_L, p.x - 48);
      const xR = Math.min(SVG_W - PAD_R, p.x + 48);
      return `M ${xL.toFixed(1)} ${baseY} L ${xL.toFixed(1)} ${p.y.toFixed(1)} L ${xR.toFixed(1)} ${p.y.toFixed(1)} L ${xR.toFixed(1)} ${baseY} Z`;
    }
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`;
  }, [points, linePath]);

  const activePoint = points[activeIdx] || null;
  const chartAnimKey = `${effectiveRange}-${currentData.length}`;

  return (
    <div
      className="bg-white rounded-[24px] p-5 sm:p-6 border border-[#E8E8ED] flex flex-col justify-between h-full"
      onMouseLeave={() => setHoveredIndex(null)}
    >
      <ChartHeader
        title={title}
        highlightMetric={{ value: `${calculatedRate}%` }}
        segmentedControl={
          availableRanges.length > 1
            ? {
                options: availableRanges,
                selected: effectiveRange,
                onChange: (val) => {
                  setActiveRange(val as 'Semanal' | 'Mensal' | 'Anual');
                  setSelectedIndex(0);
                  setHoveredIndex(null);
                },
              }
            : undefined
        }
      />

      <div className="relative w-full flex items-center justify-center my-1">
        {!hasRecords ? (
          <div className="flex flex-col items-center justify-center rounded-[18px] bg-[#F3F5F8] px-4 py-10 text-center w-full">
            <SigreIcon name="event_available" size={22} className="text-[#6E6E73] mb-1.5" />
            <span className="text-[12px] font-medium text-[#6E6E73]">Sem registos</span>
          </div>
        ) : (
          <div className="relative w-full">
            <svg
              key={chartAnimKey}
              className="w-full h-auto block overflow-visible"
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label={`${title}: ${calculatedRate}%`}
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#E05A4F" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="#E05A4F" stopOpacity={0.0} />
                </linearGradient>
              </defs>

              {/* Grelha ultra-leve */}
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

              {/* Área com fade suave após desenho da linha */}
              {areaPath && (
                <path
                  d={areaPath}
                  fill={`url(#${gradId})`}
                  className="sigre-area-alive"
                />
              )}

              {/* Curva coral contínua desenhada da esquerda para a direita */}
              {linePath && (
                <path
                  d={linePath}
                  pathLength={1}
                  fill="none"
                  stroke="#E05A4F"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="sigre-line-alive"
                />
              )}

              {/* Cursor vertical fino interactivo */}
              {activePoint && (
                <line
                  x1={activePoint.x}
                  y1={PAD_T}
                  x2={activePoint.x}
                  y2={PAD_T + PLOT_H}
                  stroke="#1E2024"
                  strokeOpacity={0.16}
                  strokeWidth={1}
                  strokeDasharray="2 3"
                  className="pointer-events-none"
                />
              )}

              {/* Pontos com entrada sequencial e zonas de toque/hover */}
              {points.map((pt) => {
                const isSelected = activeIdx === pt.idx;
                return (
                  <g
                    key={`${pt.year}-${pt.idx}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIndex(pt.idx)}
                    onClick={() => setSelectedIndex(pt.idx)}
                  >
                    <rect
                      x={pt.x - Math.max(18, PLOT_W / Math.max(2, points.length * 2))}
                      y={PAD_T}
                      width={Math.max(36, PLOT_W / Math.max(1, points.length))}
                      height={PLOT_H + PAD_B}
                      fill="transparent"
                    />
                    {isSelected && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={7.5}
                        fill="rgba(224, 90, 79, 0.2)"
                        className="sigre-dot-halo pointer-events-none"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 4.5 : 3}
                      fill="#FFFFFF"
                      stroke={isSelected ? '#E05A4F' : '#1E2024'}
                      strokeWidth={isSelected ? 2.25 : 1.75}
                      className="sigre-point-alive transition-all duration-200"
                      style={{ animationDelay: `${420 + pt.idx * 65}ms` }}
                    />
                    <text
                      x={pt.x}
                      y={SVG_H - 6}
                      textAnchor="middle"
                      fill={isSelected ? '#1E2024' : '#6E6E73'}
                      fontSize={10.5}
                      fontWeight={isSelected ? 600 : 400}
                    >
                      {pt.year}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Rodapé minimalista de uma linha */}
      <div className="pt-3 mt-2 border-t border-[#E8E8ED] flex items-center justify-between gap-3 text-[11px]">
        <span className="text-[#6E6E73] truncate tabular-nums">
          {hasRecords && selectedItem
            ? `${selectedItem.year} · ${selectedItem.presencial}%`
            : 'Meta 95%'}
        </span>
        {onOpenDrillDown && selectedItem && hasRecords && (
          <button
            type="button"
            onClick={() => onOpenDrillDown(selectedItem.year)}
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
