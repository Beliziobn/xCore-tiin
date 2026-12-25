import React, { useState, useMemo } from 'react';
import { SigreIcon } from '../ui/SigreIcon';

/* ============================================================================
 * 1. RadialPetalChart — Pétalas em gota arredondada dispostas radialmente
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
  { fill: '#f75142', icon: '#FFFFFF' },
  { fill: '#232529', icon: '#FFFFFF' },
  { fill: '#383B42', icon: '#FFFFFF' },
  { fill: '#6E6E73', icon: '#FFFFFF' },
  { fill: 'rgba(247, 81, 66, 0.78)', icon: '#FFFFFF' },
  { fill: 'rgba(35, 37, 41, 0.72)', icon: '#FFFFFF' },
];

export const RadialPetalChart: React.FC<RadialPetalChartProps> = ({
  data,
  size = 260,
  centerLabel = 'Média geral',
  centerValue,
  onSelect,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const items = useMemo(() => (data || []).slice(0, 8), [data]);
  const count = Math.max(items.length, 1);

  const avg = useMemo(() => {
    if (!items.length) return 0;
    return Math.round(items.reduce((acc, i) => acc + Math.max(0, Math.min(100, i.value)), 0) / items.length);
  }, [items]);

  const activeItem = hoveredIdx !== null ? items[hoveredIdx] : null;
  const cx = 140;
  const cy = 140;
  const innerR = 46;
  const maxPetalLen = 78;

  // Rounded teardrop path pointing UP from (cx, cy - innerR)
  const buildTeardrop = (len: number, halfWidth: number) => {
    const startY = -innerR;
    const tipY = -(innerR + len);
    const bulgeY = startY - len * 0.62;
    return [
      `M 0 ${startY}`,
      `C ${halfWidth} ${startY - len * 0.15}, ${halfWidth * 1.18} ${bulgeY + len * 0.12}, ${halfWidth * 0.85} ${tipY + len * 0.18}`,
      `C ${halfWidth * 0.48} ${tipY - len * 0.04}, ${-halfWidth * 0.48} ${tipY - len * 0.04}, ${-halfWidth * 0.85} ${tipY + len * 0.18}`,
      `C ${-halfWidth * 1.18} ${bulgeY + len * 0.12}, ${-halfWidth} ${startY - len * 0.15}, 0 ${startY}`,
      'Z',
    ].join(' ');
  };

  const trackPath = buildTeardrop(maxPetalLen, count >= 7 ? 20 : 25);

  return (
    <div className="flex flex-col items-center justify-center w-full">
      <div className="relative" style={{ width: size, height: size, maxWidth: '100%' }}>
        <svg viewBox="0 0 280 280" className="w-full h-full overflow-visible">
          {items.map((item, idx) => {
            const angle = (360 / count) * idx;
            const pct = Math.max(0, Math.min(100, Number(item.value) || 0));
            const palette = PETAL_PALETTE[idx % PETAL_PALETTE.length];
            const fillColor = item.color || palette.fill;
            const iconColor = palette.icon;
            const isHovered = hoveredIdx === idx;
            const isDimmed = hoveredIdx !== null && !isHovered;
            const fillLen = Math.max(20, (pct / 100) * maxPetalLen);
            const fillHalfW = (count >= 7 ? 20 : 25) * (0.48 + 0.52 * Math.max(0.25, pct / 100));
            const fillPath = buildTeardrop(fillLen, fillHalfW);
            const iconDist = innerR + Math.max(14, fillLen * 0.58);

            return (
              <g
                key={`${item.label}-${idx}`}
                transform={`translate(${cx}, ${cy}) rotate(${angle})`}
                className="cursor-pointer transition-all duration-200 ease-out"
                style={{
                  opacity: isDimmed ? 0.35 : 1,
                }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => onSelect?.(item)}
              >
                <g
                  style={{
                    transform: isHovered ? 'scale(1.04)' : 'scale(1)',
                    transformOrigin: '0px 0px',
                    transition: 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  {/* Trilho da pétala */}
                  <path
                    d={trackPath}
                    fill="#F2F2F7"
                    stroke="rgba(110, 110, 115, 0.25)"
                    strokeWidth={1}
                  />
                  {/* Preenchimento proporcional */}
                  {pct > 0 && (
                    <path
                      d={fillPath}
                      fill={fillColor}
                      style={{ transition: 'all 320ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                    />
                  )}
                  {/* Ícone centrado na pétala, sempre vertical */}
                  <foreignObject
                    x={-11}
                    y={-iconDist - 11}
                    width={22}
                    height={22}
                    className="pointer-events-none"
                  >
                    <div
                      className="w-[22px] h-[22px] flex items-center justify-center"
                      style={{ transform: `rotate(${-angle}deg)` }}
                    >
                      <span
                        className="material-symbols-rounded"
                        style={{
                          fontSize: '14px',
                          color: pct > 0 ? iconColor : '#6E6E73',
                          fontVariationSettings: "'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 20",
                        }}
                      >
                        {item.icon}
                      </span>
                    </div>
                  </foreignObject>
                </g>
              </g>
            );
          })}

          {/* Centro oco */}
          <circle cx={cx} cy={cy} r={innerR - 4} fill="#FFFFFF" />
        </svg>

        {/* Leitura central */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="text-[28px] font-semibold tracking-[-0.03em] text-[#232529] tabular-nums leading-none">
            {activeItem ? `${Math.round(activeItem.value)}%` : centerValue ?? `${avg}%`}
          </span>
          <span className="mt-1.5 text-[11px] font-medium text-[#6E6E73] max-w-[82px] leading-tight truncate">
            {activeItem ? activeItem.label : centerLabel}
          </span>
        </div>
      </div>

      {/* Legenda compacta */}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
        {items.map((item, idx) => {
          const palette = PETAL_PALETTE[idx % PETAL_PALETTE.length];
          const isHovered = hoveredIdx === idx;
          return (
            <button
              key={`leg-${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onSelect?.(item)}
              className={`inline-flex items-center gap-1.5 text-[12px] font-medium transition-opacity cursor-pointer ${
                hoveredIdx !== null && !isHovered ? 'opacity-40' : 'opacity-100'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: item.color || palette.fill }}
              />
              <span className="text-[#383B42]">{item.label}</span>
              <span className="text-[#6E6E73] tabular-nums">{Math.round(item.value)}%</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. CapsulePillBarChart — Barras verticais em cápsula total dentro de trilhos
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

const CAPSULE_SERIES = ['#f75142', '#232529', '#383B42', '#6E6E73'];

export const CapsulePillBarChart: React.FC<CapsulePillBarChartProps> = ({
  data,
  height = 190,
  onSelect,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const items = data || [];

  if (!items.length) {
    return (
      <div className="flex items-center justify-center rounded-[20px] bg-[#FBFBFD] text-[13px] font-medium text-[#6E6E73]" style={{ height }}>
        Sem dados disponíveis
      </div>
    );
  }

  return (
    <div className="w-full relative">
      <div
        className="flex items-end justify-between gap-3 sm:gap-5 px-1 pt-6"
        style={{ height }}
      >
        {items.map((item, idx) => {
          const pct = Math.max(0, Math.min(100, Number(item.value) || 0));
          const barColor = item.color || CAPSULE_SERIES[idx % CAPSULE_SERIES.length];
          const textInside = pct >= 18;
          const display = item.displayValue ?? `${Math.round(pct)}%`;
          const isHovered = hoveredIdx === idx;
          const isDimmed = hoveredIdx !== null && !isHovered;

          return (
            <button
              key={`${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onSelect?.(item)}
              className="group relative flex-1 flex flex-col items-center h-full justify-end min-w-0 cursor-pointer focus:outline-none"
              style={{
                opacity: isDimmed ? 0.45 : 1,
                transition: 'opacity 180ms ease-out',
              }}
            >
              {/* Tooltip discreto */}
              {isHovered && (
                <div className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 -translate-y-full z-20 whitespace-nowrap rounded-[14px] bg-white px-3 py-2 text-left shadow-[var(--shadow-soft-hover)] ring-1 ring-[#232529]/[0.04]">
                  <div className="text-[12px] font-semibold text-[#232529]">{item.label}</div>
                  <div className="text-[11px] font-medium text-[#6E6E73] tabular-nums">
                    {display}{item.sublabel ? `, ${item.sublabel}` : ''}
                  </div>
                </div>
              )}

              {/* Trilho em cápsula */}
              <div className="relative w-full max-w-[54px] flex-1 min-h-[100px] rounded-full bg-[#F2F2F7] overflow-hidden flex items-end">
                {/* Barra em cápsula */}
                <div
                  className="relative w-full rounded-full flex items-end justify-center pb-2.5"
                  style={{
                    height: `${pct > 0 ? Math.max(pct, 10) : 0}%`,
                    backgroundColor: barColor,
                    transition: 'height 520ms cubic-bezier(0.22, 1, 0.36, 1), transform 180ms ease-out',
                    transform: isHovered ? 'scaleX(1.04)' : 'scaleX(1)',
                  }}
                >
                  {textInside && (
                    <span className="text-[11px] font-semibold text-white tabular-nums leading-none px-1 truncate max-w-full">
                      {display}
                    </span>
                  )}
                </div>

                {/* Valor acima da tampa quando barra é baixa (< 18%) ou 0% */}
                {!textInside && (
                  <span
                    className="absolute left-1/2 -translate-x-1/2 text-[11px] font-semibold text-[#232529] tabular-nums leading-none whitespace-nowrap"
                    style={{
                      bottom: `calc(${pct > 0 ? Math.max(pct, 10) : 0}% + 10px)`,
                    }}
                  >
                    {display}
                  </span>
                )}
              </div>

              {/* Rótulo curto abaixo */}
              <span className="mt-2.5 text-[12px] font-medium text-[#6E6E73] group-hover:text-[#232529] transition-colors truncate max-w-full">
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
 * 3. ConcentricRingsChart — 3 anéis concêntricos espessos sobre trilhos claros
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

const RING_DEFAULTS = ['#f75142', '#232529', '#6E6E73'];

export const ConcentricRingsChart: React.FC<ConcentricRingsChartProps> = ({
  rings,
  size = 216,
  centerValue,
  centerLabel = 'Saúde da rede',
  showLegend = true,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const items = useMemo(() => (rings || []).slice(0, 3), [rings]);

  const avg = useMemo(() => {
    if (!items.length) return 0;
    return Math.round(items.reduce((s, r) => s + Math.max(0, Math.min(100, r.value)), 0) / items.length);
  }, [items]);

  const activeRing = hoveredIdx !== null ? items[hoveredIdx] : null;
  const vb = 220;
  const c = vb / 2;
  const strokeWidth = 17;
  const gap = 5;
  const radii = [92, 92 - (strokeWidth + gap), 92 - (strokeWidth + gap) * 2];

  return (
    <div className="flex flex-col sm:flex-row items-center justify-center gap-5 w-full">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${vb} ${vb}`} className="w-full h-full">
          {items.map((ring, idx) => {
            const r = radii[idx] || 48;
            const circ = 2 * Math.PI * r;
            const pct = Math.max(0, Math.min(100, Number(ring.value) || 0));
            const offset = circ * (1 - pct / 100);
            const color = ring.color || RING_DEFAULTS[idx] || '#6E6E73';
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;

            return (
              <g
                key={`${ring.label}-${idx}`}
                className="cursor-pointer transition-opacity duration-200 ease-out"
                style={{ opacity: isDimmed ? 0.3 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {/* Trilho claro #F2F2F7 */}
                <circle
                  cx={c}
                  cy={c}
                  r={r}
                  fill="none"
                  stroke="#F2F2F7"
                  strokeWidth={strokeWidth}
                />
                {/* Arco de progresso */}
                {pct > 0 && (
                  <circle
                    cx={c}
                    cy={c}
                    r={r}
                    fill="none"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    transform={`rotate(-90 ${c} ${c})`}
                    style={{
                      transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  />
                )}
                {/* Ícone branco perfeitamente centrado às 12h */}
                <foreignObject
                  x={c - 8}
                  y={c - r - 8}
                  width={16}
                  height={16}
                  className="pointer-events-none"
                >
                  <div className="w-[16px] h-[16px] flex items-center justify-center leading-none">
                    <span
                      className="material-symbols-rounded block"
                      style={{
                        fontSize: '12px',
                        width: '12px',
                        height: '12px',
                        lineHeight: '12px',
                        textAlign: 'center',
                        color: pct > 0 ? '#FFFFFF' : '#6E6E73',
                        fontVariationSettings: "'FILL' 1, 'wght' 600, 'GRAD' 0, 'opsz' 20",
                      }}
                    >
                      {ring.icon}
                    </span>
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </svg>

        {/* Leitura central */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          <span className="text-[28px] font-semibold tracking-[-0.03em] text-[#232529] tabular-nums leading-none">
            {activeRing ? `${Math.round(activeRing.value)}%` : centerValue ?? `${avg}%`}
          </span>
          <span className="mt-1 text-[11px] font-medium text-[#6E6E73] leading-tight">
            {activeRing ? activeRing.label : centerLabel}
          </span>
        </div>
      </div>

      {showLegend && (
        <div className="flex flex-col gap-2.5 w-full sm:w-auto min-w-[140px]">
          {items.map((ring, idx) => {
            const color = ring.color || RING_DEFAULTS[idx] || '#6E6E73';
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
            return (
              <div
                key={`rl-${ring.label}-${idx}`}
                className="flex items-center justify-between gap-4 rounded-[14px] bg-[#FBFBFD] px-3 py-2 cursor-pointer transition-opacity duration-150"
                style={{ opacity: isDimmed ? 0.35 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                    style={{ backgroundColor: color }}
                  >
                    <SigreIcon name={ring.icon} size={13} filled className="text-white" />
                  </span>
                  <span className="text-[12px] font-medium text-[#383B42] truncate">
                    {ring.label}
                  </span>
                </div>
                <span className="text-[13px] font-semibold text-[#232529] tabular-nums shrink-0">
                  {Math.round(ring.value)}%
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. VariableRadiusSemiDonut — Semicírculo 180° com raio proporcional por quota
 * ============================================================================ */
export interface VariableRadiusSegment {
  label: string;
  value: number; // share or raw count
  count?: number;
  color?: string;
}

export interface VariableRadiusSemiDonutProps {
  segments: VariableRadiusSegment[];
  height?: number;
}

const SEMI_COLORS = ['#f75142', '#232529', 'rgba(110, 110, 115, 0.35)', '#E8E8ED'];

export const VariableRadiusSemiDonut: React.FC<VariableRadiusSemiDonutProps> = ({
  segments,
  height = 195,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const normalized = useMemo(() => {
    const clean = (segments || []).filter((s) => s.value >= 0);
    const total = clean.reduce((acc, s) => acc + s.value, 0);
    const maxVal = Math.max(...clean.map((s) => s.value), 1);
    return {
      total,
      maxVal,
      items: clean.map((s, idx) => ({
        ...s,
        pct: total > 0 ? (s.value / total) * 100 : 0,
        color: s.color || SEMI_COLORS[idx % SEMI_COLORS.length],
      })),
    };
  }, [segments]);

  if (normalized.items.length === 0 || normalized.total === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[20px] bg-[#FBFBFD] px-4 text-center" style={{ height }}>
        <SigreIcon name="pie_chart" size={24} className="text-[#6E6E73] mb-1.5" />
        <span className="text-[13px] font-medium text-[#6E6E73]">Sem dados registados</span>
      </div>
    );
  }

  const cx = 170;
  const cy = 148;
  const innerR = 44;
  const minOuterR = 72;
  const maxOuterR = 112;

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
    const span = Math.max(0.5, (item.pct / 100) * 180);
    const startA = cursor;
    const endA = idx === normalized.items.length - 1 ? 360 : Math.min(360, cursor + span);
    cursor = endA;
    const rOut = minOuterR + (item.value / normalized.maxVal) * (maxOuterR - minOuterR);
    const midA = (startA + endA) / 2;
    const midRad = (midA * Math.PI) / 180;
    const lx1 = cx + (rOut + 2) * Math.cos(midRad);
    const ly1 = cy + (rOut + 2) * Math.sin(midRad);
    const lx2 = cx + (maxOuterR + 12) * Math.cos(midRad);
    const ly2 = cy + (maxOuterR + 12) * Math.sin(midRad);
    const isRight = Math.cos(midRad) >= 0;
    const lx3 = isRight ? lx2 + 20 : lx2 - 20;

    return { item, idx, startA, endA, rOut, lx1, ly1, lx2, ly2, lx3, isRight };
  });

  const activeSlice = hoveredIdx !== null ? slices[hoveredIdx] : null;

  return (
    <div className="flex flex-col items-center w-full relative">
      <div className="w-full max-w-[360px] relative" style={{ minHeight: height }}>
        <svg viewBox="0 0 340 170" className="w-full h-auto overflow-visible">
          {slices.map(({ item, idx, startA, endA, rOut, lx1, ly1, lx2, ly2, lx3, isRight }) => {
            const isHovered = hoveredIdx === idx;
            const isDimmed = hoveredIdx !== null && !isHovered;

            return (
              <g
                key={`${item.label}-${idx}`}
                className="cursor-pointer transition-opacity duration-200"
                style={{ opacity: isDimmed ? 0.35 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <path
                  d={arcPath(startA, endA, innerR, rOut)}
                  fill={item.color}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                  style={{
                    transform: isHovered ? 'translateY(-3px)' : 'translateY(0)',
                    transition: 'transform 180ms ease-out',
                  }}
                />
                {item.pct >= 6 && (
                  <>
                    <polyline
                      points={`${lx1.toFixed(1)},${ly1.toFixed(1)} ${lx2.toFixed(1)},${ly2.toFixed(1)} ${lx3.toFixed(1)},${ly2.toFixed(1)}`}
                      fill="none"
                      stroke="rgba(56, 59, 66, 0.35)"
                      strokeWidth={1}
                    />
                    <circle cx={lx1} cy={ly1} r={2} fill="#383B42" />
                    <text
                      x={isRight ? lx3 + 4 : lx3 - 4}
                      y={ly2 + 4}
                      textAnchor={isRight ? 'start' : 'end'}
                      fontSize="12"
                      fontWeight="600"
                      fill="#232529"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {Math.round(item.pct)}%
                    </text>
                  </>
                )}
              </g>
            );
          })}

          {/* Base central com leitura */}
          <text
            x={cx}
            y={cy - 10}
            textAnchor="middle"
            fontSize="20"
            fontWeight="600"
            fill="#232529"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {activeSlice ? `${Math.round(activeSlice.item.pct)}%` : `${normalized.total.toLocaleString('pt-AO')}`}
          </text>
          <text
            x={cx}
            y={cy + 6}
            textAnchor="middle"
            fontSize="10"
            fontWeight="500"
            fill="#6E6E73"
          >
            {activeSlice ? activeSlice.item.label : 'Total'}
          </text>
        </svg>

        {activeSlice && (
          <div className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 z-20 rounded-[14px] bg-white px-3 py-1.5 shadow-[var(--shadow-soft-hover)] ring-1 ring-[#232529]/[0.04] whitespace-nowrap">
            <span className="text-[12px] font-semibold text-[#232529]">{activeSlice.item.label}</span>
            <span className="ml-2 text-[11px] font-medium text-[#6E6E73] tabular-nums">
              {(activeSlice.item.count ?? activeSlice.item.value).toLocaleString('pt-AO')} ({Math.round(activeSlice.item.pct)}%)
            </span>
          </div>
        )}
      </div>

      {/* Legenda */}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
        {normalized.items.map((item, idx) => (
          <button
            key={`sd-leg-${item.label}-${idx}`}
            type="button"
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer"
          >
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
            <span className="text-[#383B42]">{item.label}</span>
            <span className="text-[#6E6E73] tabular-nums">
              {(item.count ?? item.value).toLocaleString('pt-AO')}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
