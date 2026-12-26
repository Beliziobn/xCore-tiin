import React, { useState, useMemo, useEffect } from 'react';
import { SigreIcon } from '../ui/SigreIcon';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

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

function isLightFillColor(fill?: string): boolean {
  if (!fill) return false;
  const f = fill.trim().toLowerCase();
  if (f === '#e8e8ed' || f === '#f2f2f7' || f === '#fbfbfd' || f === '#ffffff' || f === '#fff') {
    return true;
  }
  const rgbaMatch = f.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\s*\)/);
  if (rgbaMatch) {
    const alpha = Number(rgbaMatch[1]);
    if (Number.isFinite(alpha) && alpha < 0.55) return true;
  }
  return false;
}

export const RadialPetalChart: React.FC<RadialPetalChartProps> = ({
  data,
  size = 240,
  centerLabel = 'Média geral',
  centerValue,
  onSelect,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [autoIdx, setAutoIdx] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const items = useMemo(() => (data || []).slice(0, 8), [data]);
  const count = Math.max(items.length, 1);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Gentle autonomous petal focus cycle (pauses instantly while user hovers)
  useEffect(() => {
    if (reducedMotion || hoveredIdx !== null || items.length < 2) {
      if (hoveredIdx !== null) setAutoIdx(null);
      return;
    }
    const timer = window.setInterval(() => {
      setAutoIdx((prev) => (prev === null ? 0 : (prev + 1) % items.length));
    }, 3200);
    return () => window.clearInterval(timer);
  }, [reducedMotion, hoveredIdx, items.length]);

  const avg = useMemo(() => {
    if (!items.length) return 0;
    return Math.round(items.reduce((acc, i) => acc + Math.max(0, Math.min(100, i.value)), 0) / items.length);
  }, [items]);

  const effectiveIdx = hoveredIdx !== null ? hoveredIdx : autoIdx;
  const activeItem = effectiveIdx !== null ? items[effectiveIdx] : null;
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
          <g className="sigre-flower-alive">
            {items.map((item, idx) => {
              const angle = (360 / count) * idx;
              const pct = Math.max(0, Math.min(100, Number(item.value) || 0));
              const animatedPct = mounted ? pct : 0;
              const palette = PETAL_PALETTE[idx % PETAL_PALETTE.length];
              const fillColor = item.color || palette.fill;
              const iconColor = isLightFillColor(fillColor) ? '#232529' : palette.icon;
              const isHighlighted = effectiveIdx === idx;
              const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
              const fillLen = Math.max(20, (animatedPct / 100) * maxPetalLen);
              const fillHalfW = (count >= 7 ? 20 : 25) * (0.48 + 0.52 * Math.max(0.25, animatedPct / 100));
              const fillPath = buildTeardrop(fillLen, fillHalfW);
              const iconDist = pct > 0
                ? innerR + Math.max(18, fillLen * 0.58)
                : innerR + maxPetalLen * 0.54;

              return (
                <g
                  key={`${item.label}-${idx}`}
                  transform={`translate(${cx}, ${cy}) rotate(${angle})`}
                  className="cursor-pointer transition-opacity duration-300 ease-out"
                  style={{
                    opacity: isDimmed ? 0.36 : 1,
                  }}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onSelect?.(item)}
                >
                  <g
                    className="sigre-petal-alive"
                    style={{
                      animationDelay: `${idx * 70}ms, ${idx * 420}ms`,
                    }}
                  >
                    <g
                      style={{
                        transform: isHighlighted ? 'scale(1.05)' : 'scale(1)',
                        transformOrigin: '0px 0px',
                        transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    >
                      {/* Trilho da pétala */}
                      <path
                        d={trackPath}
                        fill="#F2F2F7"
                        stroke="rgba(110, 110, 115, 0.16)"
                        strokeWidth={1}
                      />
                      {/* Preenchimento proporcional */}
                      {pct > 0 && (
                        <path
                          d={fillPath}
                          fill={fillColor}
                          style={{
                            opacity: effectiveIdx !== null && !isHighlighted ? 0.72 : 1,
                            transition: 'all 560ms cubic-bezier(0.22, 1, 0.36, 1)',
                          }}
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
                          <SigreIcon
                            name={item.icon}
                            size={12}
                            filled
                            hoverEffect="none"
                            color={pct > 0 ? iconColor : '#6E6E73'}
                          />
                        </div>
                      </foreignObject>
                    </g>
                  </g>
                </g>
              );
            })}
          </g>

          {/* Subtle breathing halo inside center */}
          <circle
            cx={cx}
            cy={cy}
            r={innerR - 6}
            fill="none"
            stroke="#E8E8ED"
            strokeWidth={1.5}
            className="sigre-center-halo"
            style={{ transformOrigin: `${cx}px ${cy}px` }}
          />
          {/* Centro oco */}
          <circle cx={cx} cy={cy} r={innerR - 8} fill="#FFFFFF" />
        </svg>

        {/* Leitura central */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="text-[26px] font-semibold tracking-[-0.03em] text-[#232529] tabular-nums leading-none transition-all duration-300">
            {activeItem ? `${Math.round(activeItem.value)}%` : centerValue ?? `${avg}%`}
          </span>
          <span className="mt-1.5 text-[11px] font-medium text-[#6E6E73] max-w-[84px] leading-tight truncate">
            {activeItem ? activeItem.label : centerLabel}
          </span>
        </div>
      </div>

      {/* Legenda limpa e alinhada em grelha */}
      <div className="mt-4 w-full grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 pt-3 border-t border-[#E8E8ED]">
        {items.map((item, idx) => {
          const palette = PETAL_PALETTE[idx % PETAL_PALETTE.length];
          const isHighlighted = effectiveIdx === idx;
          return (
            <button
              key={`leg-${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onSelect?.(item)}
              className={`flex items-center justify-between gap-1.5 text-left text-[11px] bg-transparent border-0 p-1 rounded-lg transition-all cursor-pointer min-w-0 ${
                hoveredIdx !== null && !isHighlighted
                  ? 'opacity-40'
                  : isHighlighted
                    ? 'opacity-100 bg-[#FBFBFD]'
                    : 'opacity-85 hover:opacity-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0 transition-transform duration-200"
                  style={{
                    backgroundColor: item.color || palette.fill,
                    transform: isHighlighted ? 'scale(1.3)' : 'scale(1)',
                  }}
                />
                <span className={`truncate ${isHighlighted ? 'font-semibold text-[#232529]' : 'font-medium text-[#383B42]'}`}>
                  {item.label}
                </span>
              </span>
              <span className="text-[#6E6E73] font-medium tabular-nums shrink-0">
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
  const [autoIdx, setAutoIdx] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const items = data || [];

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (reducedMotion || hoveredIdx !== null || items.length < 2) {
      if (hoveredIdx !== null) setAutoIdx(null);
      return;
    }
    const timer = window.setInterval(() => {
      setAutoIdx((prev) => (prev === null ? 0 : (prev + 1) % items.length));
    }, 3400);
    return () => window.clearInterval(timer);
  }, [reducedMotion, hoveredIdx, items.length]);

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
          const displayPct = mounted ? pct : 0;
          const barColor = item.color || CAPSULE_SERIES[idx % CAPSULE_SERIES.length];
          const textInside = pct >= 18;
          const display = item.displayValue ?? `${Math.round(pct)}%`;
          const isHovered = hoveredIdx === idx;
          const isAutoActive = hoveredIdx === null && autoIdx === idx;
          const isDimmed = hoveredIdx !== null && !isHovered;

          return (
            <button
              key={`${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onSelect?.(item)}
              className="group relative flex-1 flex flex-col items-center h-full justify-end min-w-0 cursor-pointer focus:outline-none bg-transparent border-0 p-0"
              style={{
                opacity: isDimmed ? 0.45 : 1,
                transition: 'opacity 200ms ease-out',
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
                  className={`relative w-full rounded-full flex items-end justify-center pb-2.5 overflow-hidden sigre-capsule-alive ${
                    pct > 0 ? 'sigre-bar-sheen' : ''
                  }`}
                  style={{
                    height: `${displayPct > 0 ? Math.max(displayPct, 10) : 0}%`,
                    backgroundColor: barColor,
                    animationDelay: `${idx * 90}ms`,
                    transition: 'height 680ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                    transform: isHovered || isAutoActive ? 'scaleX(1.06)' : 'scaleX(1)',
                  }}
                >
                  {textInside && (
                    <span className="relative z-10 text-[11px] font-semibold text-white tabular-nums leading-none px-1 truncate max-w-full">
                      {display}
                    </span>
                  )}
                </div>

                {/* Valor acima da tampa quando barra é baixa (< 18%) ou 0% */}
                {!textInside && (
                  <span
                    className="absolute left-1/2 -translate-x-1/2 text-[11px] font-semibold text-[#232529] tabular-nums leading-none whitespace-nowrap transition-all duration-500"
                    style={{
                      bottom: `calc(${displayPct > 0 ? Math.max(displayPct, 10) : 0}% + 10px)`,
                    }}
                  >
                    {display}
                  </span>
                )}
              </div>

              {/* Rótulo curto abaixo */}
              <span
                className={`mt-2.5 text-[12px] font-medium transition-colors truncate max-w-full ${
                  isHovered || isAutoActive ? 'text-[#232529]' : 'text-[#6E6E73]'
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
  const [autoIdx, setAutoIdx] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const items = useMemo(() => (rings || []).slice(0, 3), [rings]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (reducedMotion || hoveredIdx !== null || items.length < 2) {
      if (hoveredIdx !== null) setAutoIdx(null);
      return;
    }
    const timer = window.setInterval(() => {
      setAutoIdx((prev) => (prev === null ? 0 : (prev + 1) % items.length));
    }, 3400);
    return () => window.clearInterval(timer);
  }, [reducedMotion, hoveredIdx, items.length]);

  const avg = useMemo(() => {
    if (!items.length) return 0;
    return Math.round(items.reduce((s, r) => s + Math.max(0, Math.min(100, r.value)), 0) / items.length);
  }, [items]);

  const effectiveIdx = hoveredIdx !== null ? hoveredIdx : autoIdx;
  const activeRing = effectiveIdx !== null ? items[effectiveIdx] : null;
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
            const targetOffset = mounted ? circ * (1 - pct / 100) : circ;
            const color = ring.color || RING_DEFAULTS[idx] || '#6E6E73';
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
            const isHighlighted = effectiveIdx === idx;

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
                    strokeWidth={isHighlighted ? strokeWidth + 1.5 : strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={targetOffset}
                    transform={`rotate(-90 ${c} ${c})`}
                    className="sigre-ring-alive"
                    style={{
                      animationDelay: `${idx * 650}ms`,
                      transition: `stroke-dashoffset ${900 + idx * 140}ms cubic-bezier(0.22, 1, 0.36, 1), stroke-width 220ms ease-out`,
                    }}
                  />
                )}
                {/* Ícone centrado às 12h */}
                <foreignObject
                  x={c - 9}
                  y={c - r - 9}
                  width={18}
                  height={18}
                  className="pointer-events-none"
                >
                  <div className="w-[18px] h-[18px] flex items-center justify-center leading-none">
                    <SigreIcon
                      name={ring.icon}
                      size={12}
                      filled
                      hoverEffect="none"
                      color={pct > 0 ? (isLightFillColor(color) ? '#232529' : '#FFFFFF') : '#6E6E73'}
                    />
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </svg>

        {/* Leitura central */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          <span className="text-[28px] font-semibold tracking-[-0.03em] text-[#232529] tabular-nums leading-none transition-all duration-300">
            {activeRing ? `${Math.round(activeRing.value)}%` : centerValue ?? `${avg}%`}
          </span>
          <span className="mt-1 text-[11px] font-medium text-[#6E6E73] leading-tight">
            {activeRing ? activeRing.label : centerLabel}
          </span>
        </div>
      </div>

      {showLegend && (
        <div className="flex flex-col gap-2 w-full sm:w-auto min-w-[144px]">
          {items.map((ring, idx) => {
            const color = ring.color || RING_DEFAULTS[idx] || '#6E6E73';
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
            const isHighlighted = effectiveIdx === idx;
            return (
              <div
                key={`rl-${ring.label}-${idx}`}
                className={`flex items-center justify-between gap-4 rounded-[14px] px-3 py-2 cursor-pointer transition-all duration-200 ${
                  isHighlighted ? 'bg-[#F2F2F7]' : 'bg-[#FBFBFD]'
                }`}
                style={{ opacity: isDimmed ? 0.35 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200"
                    style={{
                      backgroundColor: color,
                      transform: isHighlighted ? 'scale(1.08)' : 'scale(1)',
                    }}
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
  centerValue?: string | number;
  centerLabel?: string;
}

const SEMI_COLORS = ['#f75142', '#232529', '#383B42', '#6E6E73'];

export const VariableRadiusSemiDonut: React.FC<VariableRadiusSemiDonutProps> = ({
  segments,
  height = 195,
  centerValue,
  centerLabel = 'Total',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [autoIdx, setAutoIdx] = useState<number | null>(null);
  const reducedMotion = usePrefersReducedMotion();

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
        color: s.color || SEMI_COLORS[idx % SEMI_COLORS.length],
      })),
    };
  }, [segments]);

  useEffect(() => {
    if (reducedMotion || hoveredIdx !== null || normalized.items.length < 2) {
      if (hoveredIdx !== null || normalized.items.length < 2) setAutoIdx(null);
      return;
    }
    const timer = window.setInterval(() => {
      setAutoIdx((prev) => {
        if (prev === null) return 0;
        if (prev + 1 >= normalized.items.length) return null; // pause back on total between cycles
        return prev + 1;
      });
    }, 3600);
    return () => window.clearInterval(timer);
  }, [reducedMotion, hoveredIdx, normalized.items.length]);

  if (normalized.items.length === 0 || normalized.total === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[20px] bg-[#FBFBFD] px-4 text-center w-full" style={{ height }}>
        <SigreIcon name="pie_chart" size={24} className="text-[#6E6E73] mb-1.5" />
        <span className="text-[13px] font-medium text-[#6E6E73]">Sem dados registados</span>
      </div>
    );
  }

  const cx = 195;
  const cy = 148;
  const innerR = 46;
  const minOuterR = 72;
  const maxOuterR = 108;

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
  const rawSlices = normalized.items.map((item, idx) => {
    const span = Math.max(0.5, (item.pct / 100) * 180);
    const startA = cursor;
    const endA = idx === normalized.items.length - 1 ? 360 : Math.min(360, cursor + span);
    cursor = endA;
    const rOut = minOuterR + (item.value / normalized.maxVal) * (maxOuterR - minOuterR);
    const midA = (startA + endA) / 2;
    const midRad = (midA * Math.PI) / 180;
    const lx1 = cx + (rOut + 2) * Math.cos(midRad);
    const ly1 = cy + (rOut + 2) * Math.sin(midRad);
    const lx2 = cx + (maxOuterR + 10) * Math.cos(midRad);
    const ly2 = Math.max(20, Math.min(cy - 8, cy + (maxOuterR + 10) * Math.sin(midRad)));
    const isRight = Math.cos(midRad) >= 0;
    const lx3 = isRight ? Math.min(346, lx2 + 16) : Math.max(44, lx2 - 16);

    return { item, idx, startA, endA, rOut, lx1, ly1, lx2, ly2, lx3, labelY: ly2, isRight };
  });

  // Passagem anti-colisão vertical separada por lado (esquerdo e direito)
  const resolveSideCollisions = (sideItems: typeof rawSlices) => {
    const sorted = [...sideItems].sort((a, b) => a.labelY - b.labelY);
    const MIN_GAP = 15;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].labelY - sorted[i - 1].labelY < MIN_GAP) {
        sorted[i].labelY = sorted[i - 1].labelY + MIN_GAP;
      }
    }
    const maxY = cy - 6;
    if (sorted.length > 0 && sorted[sorted.length - 1].labelY > maxY) {
      sorted[sorted.length - 1].labelY = maxY;
      for (let i = sorted.length - 2; i >= 0; i--) {
        if (sorted[i + 1].labelY - sorted[i].labelY < MIN_GAP) {
          sorted[i].labelY = sorted[i + 1].labelY - MIN_GAP;
        }
      }
    }
    sorted.forEach((s) => {
      s.labelY = Math.max(16, Math.min(maxY, s.labelY));
    });
  };
  resolveSideCollisions(rawSlices.filter((s) => s.isRight));
  resolveSideCollisions(rawSlices.filter((s) => !s.isRight));
  const slices = rawSlices;

  const effectiveIdx = hoveredIdx !== null ? hoveredIdx : autoIdx;
  const activeSlice = effectiveIdx !== null ? slices[effectiveIdx] : null;
  const showHoveredOnly = hoveredIdx !== null && activeSlice !== null;

  return (
    <div className="flex flex-col items-center w-full relative">
      <div className="w-full max-w-[390px] px-1 relative" style={{ minHeight: height }}>
        <svg viewBox="0 0 390 176" preserveAspectRatio="xMidYMid meet" className="w-full h-auto overflow-visible">
          {slices.map(({ item, idx, startA, endA, rOut, lx1, ly1, lx2, lx3, labelY, isRight }) => {
            const isHighlighted = effectiveIdx === idx;
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;

            return (
              <g
                key={`${item.label}-${idx}`}
                className="cursor-pointer transition-opacity duration-300"
                style={{ opacity: isDimmed ? 0.35 : 1 }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <g
                  className="sigre-slice-alive"
                  style={{
                    animationDelay: `${idx * 100}ms, ${idx * 700}ms`,
                  }}
                >
                  <path
                    d={arcPath(startA, endA, innerR, rOut)}
                    fill={item.color}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    style={{
                      transform: isHighlighted ? 'scale(1.035)' : 'scale(1)',
                      transformOrigin: `${cx}px ${cy}px`,
                      transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  />
                  {item.pct > 0 && (
                    <>
                      <polyline
                        points={`${lx1.toFixed(1)},${ly1.toFixed(1)} ${lx2.toFixed(1)},${labelY.toFixed(1)} ${lx3.toFixed(1)},${labelY.toFixed(1)}`}
                        fill="none"
                        stroke="rgba(56, 59, 66, 0.38)"
                        strokeWidth={1}
                      />
                      <circle cx={lx1} cy={ly1} r={2} fill="#383B42" />
                      <text
                        x={isRight ? lx3 + 4 : lx3 - 4}
                        y={labelY + 4}
                        textAnchor={isRight ? 'start' : 'end'}
                        fontSize="11.5"
                        fontWeight="600"
                        fill="#232529"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {item.pct > 0 && item.pct < 1 ? '<1%' : `${Math.round(item.pct)}%`}
                      </text>
                    </>
                  )}
                </g>
              </g>
            );
          })}

          {/* Base central com leitura (sem duplicar % quando não há hover explícito) */}
          <text
            x={cx}
            y={cy - 10}
            textAnchor="middle"
            fontSize="20"
            fontWeight="600"
            fill="#232529"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {showHoveredOnly
              ? `${Math.round(activeSlice.item.pct)}%`
              : centerValue !== undefined
              ? String(centerValue)
              : `${normalized.total.toLocaleString('pt-AO')}`}
          </text>
          <text
            x={cx}
            y={cy + 6}
            textAnchor="middle"
            fontSize="11"
            fontWeight="500"
            fill="#6E6E73"
          >
            {showHoveredOnly ? activeSlice.item.label : centerLabel}
          </text>
        </svg>

        {showHoveredOnly && (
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
        {normalized.items.map((item, idx) => {
          const isHighlighted = effectiveIdx === idx;
          return (
            <button
              key={`sd-leg-${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer bg-transparent border-0 p-0.5 transition-opacity ${
                hoveredIdx !== null && !isHighlighted ? 'opacity-40' : 'opacity-100'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 transition-transform duration-200"
                style={{
                  backgroundColor: item.color,
                  transform: isHighlighted ? 'scale(1.25)' : 'scale(1)',
                }}
              />
              <span className={isHighlighted ? 'text-[#232529] font-semibold' : 'text-[#383B42]'}>
                {item.label}
              </span>
              <span className="text-[#6E6E73] tabular-nums">
                {(item.count ?? item.value).toLocaleString('pt-AO')}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
