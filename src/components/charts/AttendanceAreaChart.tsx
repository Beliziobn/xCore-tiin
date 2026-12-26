import React, { useState, useMemo, useEffect } from 'react';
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

const SVG_W = 460;
const SVG_H = 186;
const PAD_L = 38;
const PAD_R = 18;
const PAD_T = 20;
const PAD_B = 28;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function buildSmoothLinePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    const p = pts[0];
    return `M ${p.x - 42} ${p.y} L ${p.x + 42} ${p.y}`;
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
  subtitle,
  averageRate: initialAvg,
  onOpenDrillDown,
}) => {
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
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const effectiveRange = availableRanges.includes(activeRange) ? activeRange : availableRanges[0];

  const currentData = useMemo(() => {
    if (effectiveRange === 'Semanal' && weeklyData?.length) return weeklyData;
    if (effectiveRange === 'Mensal' && monthlyData?.length) return monthlyData;
    if (externalData && externalData.length > 0) return externalData;
    return [];
  }, [effectiveRange, externalData, weeklyData, monthlyData]);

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

  const statusLabel =
    calculatedRate === 0
      ? 'Sem registos'
      : calculatedRate >= 95
        ? 'Excelente'
        : calculatedRate >= 85
          ? 'Bom'
          : 'Atenção';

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
      return `M ${p.x - 42} ${baseY} L ${p.x - 42} ${p.y} L ${p.x + 42} ${p.y} L ${p.x + 42} ${baseY} Z`;
    }
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`;
  }, [points, linePath]);

  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] : null;

  return (
    <div
      className="bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between h-full"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false);
        setHoveredIndex(null);
      }}
    >
      <ChartHeader
        title={title}
        subtitle={subtitle}
        highlightMetric={{
          value: `${calculatedRate}%`,
          status: statusLabel,
          trend: calculatedRate > 0 && calculatedRate < 85 ? 'down' : 'neutral',
        }}
        segmentedControl={
          availableRanges.length > 1
            ? {
                options: availableRanges,
                selected: effectiveRange,
                onChange: (val) => {
                  setActiveRange(val as 'Semanal' | 'Mensal' | 'Anual');
                  setSelectedIndex(0);
                },
              }
            : undefined
        }
      />

      <div className="relative h-44 w-full flex items-center justify-center my-1">
        {!hasRecords ? (
          <div className="flex flex-col items-center justify-center rounded-[20px] bg-[#FBFBFD] px-4 text-center w-full h-full">
            <SigreIcon name="event_available" size={24} className="text-[#6E6E73] mb-1.5" />
            <span className="text-[13px] font-medium text-[#6E6E73]">
              Sem registos de assiduidade neste período
            </span>
          </div>
        ) : (
          <div className="relative w-full h-full">
            {hoveredPoint && (
              <div
                className="absolute top-0 z-10 bg-[#232529] text-white px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 shadow-[var(--shadow-soft-card)] tabular-nums pointer-events-none whitespace-nowrap -translate-x-1/2"
                style={{
                  left: `${Math.min(82, Math.max(18, (hoveredPoint.x / SVG_W) * 100))}%`,
                }}
              >
                <span>{hoveredPoint.year}</span>
                <span className="font-semibold">{hoveredPoint.val}%</span>
              </div>
            )}

            <svg
              className="w-full h-full overflow-visible"
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`${title}: ${calculatedRate}%`}
            >
              <defs>
                <linearGradient id="sigreAttendanceAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#232529" stopOpacity={0.14} />
                  <stop offset="100%" stopColor="#232529" stopOpacity={0.0} />
                </linearGradient>
              </defs>

              {/* Horizontal Gridlines & Y Labels */}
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

              {/* Area Fill */}
              {areaPath && <path d={areaPath} fill="url(#sigreAttendanceAreaFill)" />}

              {/* Curve Line */}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#232529"
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Active Vertical Guide */}
              {points[activeIdx] && (
                <line
                  x1={points[activeIdx].x}
                  y1={PAD_T}
                  x2={points[activeIdx].x}
                  y2={PAD_T + PLOT_H}
                  stroke="#E8E8ED"
                  strokeWidth={1}
                />
              )}

              {/* Data Points + Hit Zones + X-axis Labels */}
              {points.map((pt) => {
                const isSelected = activeIdx === pt.idx;
                return (
                  <g
                    key={`${pt.year}-${pt.idx}`}
                    className="cursor-pointer"
                    onMouseEnter={() => {
                      setHoveredIndex(pt.idx);
                      setIsPaused(true);
                    }}
                    onClick={() => {
                      setSelectedIndex(pt.idx);
                      setIsPaused(true);
                    }}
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
                        r={8}
                        fill="rgba(247, 81, 66, 0.22)"
                        className="sigre-dot-halo"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 5 : 3.25}
                      fill="#FFFFFF"
                      stroke={isSelected ? '#f75142' : '#232529'}
                      strokeWidth={isSelected ? 2.5 : 1.75}
                      className="transition-all duration-200"
                    />
                    <text
                      x={pt.x}
                      y={SVG_H - 6}
                      textAnchor="middle"
                      fill={isSelected ? '#232529' : '#6E6E73'}
                      fontSize={11}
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

      <div className="pt-3 mt-1 border-t border-[#E8E8ED] flex items-center justify-between gap-3 text-xs">
        <span className="text-[#6E6E73] truncate tabular-nums">
          {hasRecords && selectedItem
            ? `${selectedItem.year} · ${selectedItem.presencial}% · Meta 95%${
                effectiveRange === 'Anual' && currentData.length === 1 ? ' · Período actual' : ''
              }`
            : 'Meta 95% · Aguardar registos de frequência'}
        </span>
        {onOpenDrillDown && selectedItem && hasRecords && (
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
