import React, { useState, useMemo } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { useCountUp } from './useCountUp';

/* ============================================================================
 * 1. RadialPetalChart — Pétalas monocromáticas com desabrochar radial suave
 * ============================================================================ */
export interface RadialPetalItem {
  label: string;
  value: number; // 0..100
  icon: string;
  color?: string;
  detail?: string;
}

export interface RadialPetalChartProps {
  data: RadialPetalItem[];
  size?: number;
  centerLabel?: string;
  centerValue?: string;
  onSelect?: (item: RadialPetalItem) => void;
}

const PETAL_PALETTE = [
  '#E05A4F',
  '#1E2024',
  '#383B42',
  '#6E6E73',
  '#B0B5BE',
  '#E8E8ED',
];

function isLightHex(color: string): boolean {
  const c = color.trim().toLowerCase();
  return c === '#e8e8ed' || c === '#f3f5f8' || c === '#ffffff' || c === '#b0b5be';
}

export const RadialPetalChart: React.FC<RadialPetalChartProps> = ({
  data,
  size = 236,
  centerLabel = 'Média',
  centerValue,
  onSelect,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const items = useMemo(() => (data || []).slice(0, 8), [data]);
  const count = Math.max(items.length, 1);

  const avg = useMemo(() => {
    if (!items.length) return 0;
    return Math.round(
      items.reduce((acc, i) => acc + Math.max(0, Math.min(100, Number(i.value) || 0)), 0) / items.length
    );
  }, [items]);

  const activeIdx = hoveredIdx !== null ? hoveredIdx : selectedIdx;
  const activeItem = activeIdx !== null ? items[activeIdx] : null;

  const parsedCenter = useMemo(() => {
    if (centerValue === undefined) return null;
    const match = String(centerValue).trim().match(/^(-?\d+(?:[.,]\d+)?)(.*)$/);
    if (!match) return null;
    const num = Number(match[1].replace(',', '.'));
    return Number.isFinite(num) ? { num, suffix: match[2] || '' } : null;
  }, [centerValue]);

  const targetNumeric = activeItem
    ? Math.round(Math.max(0, Math.min(100, Number(activeItem.value) || 0)))
    : parsedCenter
      ? parsedCenter.num
      : avg;
  const animatedNumeric = useCountUp(targetNumeric, 650);

  const cx = 140;
  const cy = 140;
  const innerR = 46;
  const maxPetalLen = 76;

  const buildTeardrop = (len: number, halfWidth: number) => {
    const startY = -innerR;
    const tipY = -(innerR + len);
    const bulgeY = startY - len * 0.62;
    return [
      `M 0 ${startY}`,
      `C ${halfWidth} ${startY - len * 0.15}, ${halfWidth * 1.15} ${bulgeY + len * 0.12}, ${halfWidth * 0.82} ${tipY + len * 0.18}`,
      `C ${halfWidth * 0.45} ${tipY - len * 0.04}, ${-halfWidth * 0.45} ${tipY - len * 0.04}, ${-halfWidth * 0.82} ${tipY + len * 0.18}`,
      `C ${-halfWidth * 1.15} ${bulgeY + len * 0.12}, ${-halfWidth} ${startY - len * 0.15}, 0 ${startY}`,
      'Z',
    ].join(' ');
  };

  const halfW = count >= 7 ? 19 : 23;
  const trackPath = buildTeardrop(maxPetalLen, halfW);

  const handleInteract = (idx: number, item: RadialPetalItem) => {
    setSelectedIdx((prev) => (prev === idx ? null : idx));
    onSelect?.(item);
  };

  return (
    <div className="flex flex-col items-center justify-center w-full">
      <div className="relative" style={{ width: size, height: size, maxWidth: '100%' }}>
        <svg viewBox="0 0 280 280" className="w-full h-full overflow-visible" role="img" aria-label={`${centerLabel}: ${avg}%`}>
          <g className="sigre-flower-alive">
            {items.map((item, idx) => {
              const angle = (360 / count) * idx;
              const pct = Math.max(0, Math.min(100, Number(item.value) || 0));
              const fillColor = PETAL_PALETTE[idx % PETAL_PALETTE.length];
              const isHighlighted = activeIdx === idx;
              const isDimmed = activeIdx !== null && activeIdx !== idx;
              const fillLen = Math.max(18, (pct / 100) * maxPetalLen);
              const fillHalfW = halfW * (0.48 + 0.52 * Math.max(0.25, pct / 100));
              const fillPath = buildTeardrop(fillLen, fillHalfW);
              const markerY = -(innerR + Math.max(16, fillLen * 0.64));
              const dotFill = isLightHex(fillColor) ? '#1E2024' : '#FFFFFF';

              return (
                <g
                  key={`${item.label}-${idx}`}
                  transform={`translate(${cx}, ${cy}) rotate(${angle})`}
                  className="cursor-pointer transition-opacity duration-200 ease-out"
                  style={{ opacity: isDimmed ? 0.32 : 1 }}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => handleInteract(idx, item)}
                >
                  <g
                    className="sigre-petal-alive"
                    style={{ animationDelay: `${idx * 55}ms` }}
                  >
                    <g
                      style={{
                        transform: isHighlighted ? 'scale(1.06)' : 'scale(1)',
                        transformOrigin: '0px 0px',
                        transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    >
                      <path
                        d={trackPath}
                        fill="#F3F5F8"
                        stroke="#E8E8ED"
                        strokeWidth={1}
                      />
                      {pct > 0 && (
                        <path
                          d={fillPath}
                          fill={fillColor}
                        />
                      )}
                      {/* Marcador geométrico nativo em SVG (zero foreignObject) */}
                      <circle
                        cx={0}
                        cy={pct > 0 ? markerY : -(innerR + maxPetalLen * 0.54)}
                        r={isHighlighted ? 3.5 : 2.5}
                        fill={pct > 0 ? dotFill : '#B0B5BE'}
                        fillOpacity={pct > 0 ? 0.85 : 0.7}
                      />
                    </g>
                  </g>
                </g>
              );
            })}
          </g>

          <circle
            cx={cx}
            cy={cy}
            r={innerR - 6}
            fill="none"
            stroke="#E8E8ED"
            strokeWidth={1}
            className="sigre-center-halo"
          />
          <circle cx={cx} cy={cy} r={innerR - 8} fill="#FFFFFF" />
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="text-[24px] font-semibold tracking-[-0.03em] text-[#1E2024] tabular-nums leading-none">
            {activeItem
              ? `${Math.round(animatedNumeric)}%`
              : parsedCenter
                ? `${Math.round(animatedNumeric)}${parsedCenter.suffix}`
                : centerValue ?? `${Math.round(animatedNumeric)}%`}
          </span>
          <span className="mt-1 text-[11px] font-medium text-[#6E6E73] max-w-[82px] leading-tight truncate">
            {activeItem ? activeItem.label : centerLabel}
          </span>
        </div>
      </div>

      {/* Legenda plana e silenciosa */}
      <div className="mt-3 w-full flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 pt-3 border-t border-[#E8E8ED]">
        {items.map((item, idx) => {
          const dotColor = PETAL_PALETTE[idx % PETAL_PALETTE.length];
          const isHighlighted = activeIdx === idx;
          const isDimmed = activeIdx !== null && !isHighlighted;
          return (
            <button
              key={`leg-${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => handleInteract(idx, item)}
              className="inline-flex items-center gap-1.5 text-[11px] bg-transparent border-0 p-0 cursor-pointer transition-opacity duration-200"
              style={{ opacity: isDimmed ? 0.35 : 1 }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: dotColor }}
              />
              <span className={isHighlighted ? 'font-semibold text-[#1E2024]' : 'font-medium text-[#6E6E73]'}>
                {item.label}
              </span>
              <span className="text-[#1E2024] font-medium tabular-nums">
                {Math.round(item.value)}%
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. CapsulePillBarChart — Cápsulas em cascata elástica (GPU scaleY)
 * ============================================================================ */
export interface CapsulePillBarItem {
  label: string;
  value: number; // 0..100
  color?: string;
  displayValue?: string;
  sublabel?: string;
}

export interface CapsulePillBarChartProps {
  data: CapsulePillBarItem[];
  height?: number;
  onSelect?: (item: CapsulePillBarItem) => void;
}

const CAPSULE_SERIES = ['#E05A4F', '#1E2024', '#383B42', '#6E6E73', '#B0B5BE'];

export const CapsulePillBarChart: React.FC<CapsulePillBarChartProps> = ({
  data,
  height = 190,
  onSelect,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const items = data || [];

  const activeIdx = hoveredIdx !== null ? hoveredIdx : selectedIdx;

  if (!items.length) {
    return (
      <div
        className="flex items-center justify-center rounded-[20px] bg-[#F3F5F8] text-[13px] font-medium text-[#6E6E73]"
        style={{ height }}
      >
        Sem dados
      </div>
    );
  }

  return (
    <div className="w-full relative">
      <div
        className="flex items-end justify-between gap-2.5 sm:gap-4 px-1 pt-2"
        style={{ height }}
      >
        {items.map((item, idx) => {
          const pct = Math.max(0, Math.min(100, Number(item.value) || 0));
          const barColor = CAPSULE_SERIES[idx % CAPSULE_SERIES.length];
          const display = item.displayValue ?? `${Math.round(pct)}%`;
          const isActive = activeIdx === idx;
          const isDimmed = activeIdx !== null && !isActive;

          return (
            <button
              key={`${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => {
                setSelectedIdx((prev) => (prev === idx ? null : idx));
                onSelect?.(item);
              }}
              className="group relative flex-1 flex flex-col items-center h-full justify-end min-w-0 cursor-pointer focus:outline-none bg-transparent border-0 p-0 transition-opacity duration-200"
              style={{ opacity: isDimmed ? 0.38 : 1 }}
            >
              {/* Valor tabular limpo no topo */}
              <span
                className={`mb-1.5 text-[11px] font-semibold tabular-nums leading-none whitespace-nowrap transition-colors duration-200 ${
                  isActive ? 'text-[#1E2024]' : 'text-[#6E6E73]'
                }`}
              >
                {display}
              </span>

              {/* Trilho em cápsula */}
              <div
                className={`relative w-full max-w-[44px] flex-1 min-h-[84px] rounded-full bg-[#F3F5F8] overflow-hidden flex items-end transition-transform duration-200 ${
                  isActive ? '-translate-y-0.5' : 'translate-y-0'
                }`}
              >
                {pct > 0 && (
                  <div
                    className="w-full rounded-full sigre-capsule-alive"
                    style={{
                      height: `${Math.max(pct, 8)}%`,
                      backgroundColor: barColor,
                      animationDelay: `${idx * 65}ms`,
                    }}
                  />
                )}
              </div>

              {/* Rótulo curto */}
              <span
                className={`mt-2 text-[11px] font-medium transition-colors truncate max-w-full ${
                  isActive ? 'text-[#1E2024]' : 'text-[#6E6E73]'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. ConcentricRingsChart — 3 anéis refinados com varredura orbital sincronizada
 * ============================================================================ */
export interface ConcentricRingItem {
  label: string;
  value: number; // 0..100
  icon: string;
  color?: string;
}

export interface ConcentricRingsChartProps {
  rings: ConcentricRingItem[];
  size?: number;
  centerValue?: string;
  centerLabel?: string;
  showLegend?: boolean;
}

const RING_DEFAULTS = ['#E05A4F', '#1E2024', '#6E6E73'];

export const ConcentricRingsChart: React.FC<ConcentricRingsChartProps> = ({
  rings,
  size = 200,
  centerValue,
  centerLabel = 'Geral',
  showLegend = true,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const items = useMemo(() => (rings || []).slice(0, 3), [rings]);

  const avg = useMemo(() => {
    if (!items.length) return 0;
    return Math.round(
      items.reduce((s, r) => s + Math.max(0, Math.min(100, Number(r.value) || 0)), 0) / items.length
    );
  }, [items]);

  const activeIdx = hoveredIdx !== null ? hoveredIdx : selectedIdx;
  const activeRing = activeIdx !== null ? items[activeIdx] : null;
  const parsedCenter = useMemo(() => {
    if (centerValue === undefined) return null;
    const match = String(centerValue).trim().match(/^(-?\d+(?:[.,]\d+)?)(.*)$/);
    if (!match) return null;
    const num = Number(match[1].replace(',', '.'));
    return Number.isFinite(num) ? { num, suffix: match[2] || '' } : null;
  }, [centerValue]);
  const targetVal = activeRing
    ? Math.round(Math.max(0, Math.min(100, Number(activeRing.value) || 0)))
    : parsedCenter
      ? parsedCenter.num
      : avg;
  const animatedVal = useCountUp(targetVal, 750);

  const vb = 220;
  const c = vb / 2;
  const strokeWidth = 11;
  const gap = 8;
  const radii = [90, 90 - (strokeWidth + gap), 90 - (strokeWidth + gap) * 2];

  return (
    <div className="flex flex-col items-center justify-center gap-4 w-full">
      <div className="relative shrink-0" style={{ width: size, height: size, maxWidth: '100%' }}>
        <svg viewBox={`0 0 ${vb} ${vb}`} className="w-full h-full" role="img" aria-label={`${centerLabel}: ${avg}%`}>
          {items.map((ring, idx) => {
            const r = radii[idx] || 52;
            const circ = 2 * Math.PI * r;
            const pct = Math.max(0, Math.min(100, Number(ring.value) || 0));
            const targetOffset = circ * (1 - pct / 100);
            const color = RING_DEFAULTS[idx] || '#6E6E73';
            const isHighlighted = activeIdx === idx;
            const isDimmed = activeIdx !== null && activeIdx !== idx;

            return (
              <g
                key={`${ring.label}-${idx}`}
                className="cursor-pointer transition-opacity duration-200 ease-out"
                style={{ opacity: isDimmed ? 0.3 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
              >
                <circle
                  cx={c}
                  cy={c}
                  r={r}
                  fill="none"
                  stroke="#F3F5F8"
                  strokeWidth={strokeWidth}
                />
                {pct > 0 && (
                  <circle
                    cx={c}
                    cy={c}
                    r={r}
                    fill="none"
                    stroke={color}
                    strokeWidth={isHighlighted ? strokeWidth + 2 : strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={targetOffset}
                    transform={`rotate(-90 ${c} ${c})`}
                    className="sigre-ring-alive"
                    style={
                      {
                        '--sigre-ring-circumference': circ,
                        '--sigre-ring-offset': targetOffset,
                        animationDelay: `${idx * 90}ms`,
                        transition: 'stroke-width 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                      } as React.CSSProperties
                    }
                  />
                )}
              </g>
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          <span className="text-[24px] font-semibold tracking-[-0.03em] text-[#1E2024] tabular-nums leading-none">
            {activeRing
              ? `${Math.round(animatedVal)}%`
              : parsedCenter
                ? `${Math.round(animatedVal)}${parsedCenter.suffix}`
                : centerValue ?? `${Math.round(animatedVal)}%`}
          </span>
          <span className="mt-1 text-[11px] font-medium text-[#6E6E73] leading-tight truncate max-w-[92px]">
            {activeRing ? activeRing.label : centerLabel}
          </span>
        </div>
      </div>

      {showLegend && (
        <div className="w-full flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-3 border-t border-[#E8E8ED]">
          {items.map((ring, idx) => {
            const color = RING_DEFAULTS[idx] || '#6E6E73';
            const isHighlighted = activeIdx === idx;
            const isDimmed = activeIdx !== null && !isHighlighted;
            return (
              <button
                key={`rl-${ring.label}-${idx}`}
                type="button"
                className="inline-flex items-center gap-1.5 text-[11px] bg-transparent border-0 p-0 cursor-pointer transition-opacity duration-200"
                style={{ opacity: isDimmed ? 0.35 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className={isHighlighted ? 'font-semibold text-[#1E2024]' : 'font-medium text-[#6E6E73]'}>
                  {ring.label}
                </span>
                <span className="font-semibold text-[#1E2024] tabular-nums">
                  {Math.round(ring.value)}%
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. VariableRadiusSemiDonut — Semicírculo 180° limpo (sem teia lateral)
 * ============================================================================ */
export interface VariableRadiusSegment {
  label: string;
  value: number;
  count?: number;
  color?: string;
}

export interface VariableRadiusSemiDonutProps {
  segments: VariableRadiusSegment[];
  height?: number;
  centerValue?: string | number;
  centerLabel?: string;
}

const SEMI_COLORS = ['#E05A4F', '#1E2024', '#6E6E73', '#B0B5BE', '#E8E8ED'];

export const VariableRadiusSemiDonut: React.FC<VariableRadiusSemiDonutProps> = ({
  segments,
  height = 172,
  centerValue,
  centerLabel = 'Total',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const normalized = useMemo(() => {
    const clean = (segments || []).filter((s) => s.value > 0);
    const total = clean.reduce((acc, s) => acc + s.value, 0);
    const maxVal = Math.max(...clean.map((s) => s.value), 1);
    return {
      total,
      maxVal,
      items: clean.map((s, idx) => ({
        ...s,
        pct: total > 0 ? (s.value / total) * 100 : 0,
        color: SEMI_COLORS[idx % SEMI_COLORS.length],
      })),
    };
  }, [segments]);

  if (normalized.items.length === 0 || normalized.total === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-[20px] bg-[#F3F5F8] px-4 text-center w-full"
        style={{ height }}
      >
        <SigreIcon name="pie_chart" size={22} className="text-[#6E6E73] mb-1.5" />
        <span className="text-[12px] font-medium text-[#6E6E73]">Sem dados</span>
      </div>
    );
  }

  const cx = 160;
  const cy = 148;
  const innerR = 54;
  const minOuterR = 88;
  const maxOuterR = 114;

  const arcPath = (startAngle: number, endAngle: number, rIn: number, rOut: number) => {
    const rad = (deg: number) => (deg * Math.PI) / 180;
    const x1 = cx + rOut * Math.cos(rad(startAngle));
    const y1 = cy + rOut * Math.sin(rad(startAngle));
    const x2 = cx + rOut * Math.cos(rad(endAngle));
    const y2 = cy + rOut * Math.sin(rad(endAngle));
    const x3 = cx + rIn * Math.cos(rad(endAngle));
    const y3 = cy + rIn * Math.sin(rad(endAngle));
    const x4 = cx + rIn * Math.cos(rad(startAngle));
    const y4 = cy + rIn * Math.sin(rad(startAngle));
    const largeArc = endAngle - startAngle > 180 ? 1 : 0;

    return [
      `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      `A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
      `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
      `A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
      'Z',
    ].join(' ');
  };

  let cursor = 180;
  const slices = normalized.items.map((item, idx) => {
    const span = Math.max(1, (item.pct / 100) * 180);
    const startA = cursor;
    const endA = idx === normalized.items.length - 1 ? 360 : Math.min(360, cursor + span);
    cursor = endA;
    const rOut = minOuterR + (item.value / normalized.maxVal) * (maxOuterR - minOuterR);
    const midA = (startA + endA) / 2;
    const midRad = (midA * Math.PI) / 180;
    const offsetX = Math.cos(midRad) * 4;
    const offsetY = Math.sin(midRad) * 4;

    return { item, idx, startA, endA, rOut, offsetX, offsetY };
  });

  const activeIdx = hoveredIdx !== null ? hoveredIdx : selectedIdx;
  const activeSlice = activeIdx !== null ? slices[activeIdx] : null;

  return (
    <div className="flex flex-col items-center w-full">
      <div className="w-full max-w-[300px] relative" style={{ minHeight: Math.min(height, 158) }}>
        <svg
          viewBox="0 0 320 166"
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label={`${centerLabel}: ${normalized.total}`}
        >
          {/* Base track */}
          <path
            d={arcPath(180, 360, innerR, minOuterR)}
            fill="#F3F5F8"
          />

          {slices.map(({ item, idx, startA, endA, rOut, offsetX, offsetY }) => {
            const isHighlighted = activeIdx === idx;
            const isDimmed = activeIdx !== null && activeIdx !== idx;

            return (
              <g
                key={`${item.label}-${idx}`}
                className="cursor-pointer transition-opacity duration-200"
                style={{ opacity: isDimmed ? 0.34 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
              >
                <g
                  className="sigre-slice-alive"
                  style={{ animationDelay: `${idx * 80}ms` }}
                >
                  <path
                    d={arcPath(startA, endA, innerR, rOut)}
                    fill={item.color}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    style={{
                      transform: isHighlighted
                        ? `translate(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px)`
                        : 'translate(0px, 0px)',
                      transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  />
                </g>
              </g>
            );
          })}

          {/* Leitura central */}
          <text
            x={cx}
            y={cy - 12}
            textAnchor="middle"
            fontSize="22"
            fontWeight="600"
            fill="#1E2024"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {activeSlice
              ? `${Math.round(activeSlice.item.pct)}%`
              : centerValue !== undefined
              ? String(centerValue)
              : normalized.total.toLocaleString('pt-AO')}
          </text>
          <text
            x={cx}
            y={cy + 6}
            textAnchor="middle"
            fontSize="11"
            fontWeight="500"
            fill="#6E6E73"
          >
            {activeSlice ? activeSlice.item.label : centerLabel}
          </text>
        </svg>
      </div>

      {/* Legenda minimalista abaixo */}
      <div className="mt-2 pt-3 border-t border-[#E8E8ED] w-full flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
        {normalized.items.map((item, idx) => {
          const isHighlighted = activeIdx === idx;
          const isDimmed = activeIdx !== null && !isHighlighted;
          return (
            <button
              key={`sd-leg-${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
              className="inline-flex items-center gap-1.5 text-[11px] bg-transparent border-0 p-0 cursor-pointer transition-opacity duration-200"
              style={{ opacity: isDimmed ? 0.35 : 1 }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.color }}
              />
              <span className={isHighlighted ? 'text-[#1E2024] font-semibold' : 'text-[#6E6E73] font-medium'}>
                {item.label}
              </span>
              <span className="text-[#1E2024] font-semibold tabular-nums">
                {Math.round(item.pct)}%
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
