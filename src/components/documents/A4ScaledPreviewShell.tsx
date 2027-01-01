import React, { useEffect, useRef, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { triggerHaptic } from '../../utils/haptics';

export const A4_PORTRAIT_WIDTH_PX = 794;
export const A4_LANDSCAPE_WIDTH_PX = 1123;

export function computeA4FitScale(
  availableWidth: number,
  baseWidthPx: number = A4_PORTRAIT_WIDTH_PX,
  minScale = 0.28
): number {
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return 1;
  if (!Number.isFinite(baseWidthPx) || baseWidthPx <= 0) return 1;
  const raw = availableWidth / baseWidthPx;
  const clamped = Math.min(1, Math.max(minScale, raw));
  return Number(clamped.toFixed(3));
}

export interface A4ScaledPreviewShellProps {
  /** 'portrait' = 794px, 'landscape' = 1123px (for Pauta Geral/Final). */
  orientation?: 'portrait' | 'landscape';
  /** Custom base width in px (overrides orientation default). */
  baseWidthPx?: number;
  /** Optional print handler. When provided, shows a print button on the control bar. */
  onPrint?: () => void;
  /** Label shown beside the zoom controls. */
  title?: string;
  /** Optional extra controls rendered on the right side of the bar. */
  toolbarRight?: React.ReactNode;
  /** Container class name (screen only; print stays unpadded). */
  className?: string;
  /** Background area class name. */
  viewportClassName?: string;
  /** Hide the compact zoom toolbar when parent already provides its own. */
  hideToolbar?: boolean;
  /** Optional controlled initial zoom (null = auto fit). */
  initialManualZoom?: number | null;
  /** Content representing the A4 sheet(s). */
  children: React.ReactNode;
}

/**
 * Responsive A4 preview shell that measures available container width with
 * ResizeObserver and scales the A4 canvas cleanly down to fit 360px mobile
 * screens while printing strictly at 1:1 native scale.
 */
export const A4ScaledPreviewShell: React.FC<A4ScaledPreviewShellProps> = ({
  orientation = 'portrait',
  baseWidthPx,
  onPrint,
  title,
  toolbarRight,
  className = '',
  viewportClassName = '',
  hideToolbar = false,
  initialManualZoom = null,
  children,
}) => {
  const resolvedBaseWidth =
    baseWidthPx ?? (orientation === 'landscape' ? A4_LANDSCAPE_WIDTH_PX : A4_PORTRAIT_WIDTH_PX);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [fitScale, setFitScale] = useState<number>(1);
  const [manualZoom, setManualZoom] = useState<number | null>(initialManualZoom);
  const [contentHeight, setContentHeight] = useState<number>(0);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const measure = () => {
      const style = typeof window !== 'undefined' ? window.getComputedStyle(vp) : null;
      const padX = style
        ? (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
        : 0;
      const avail = Math.max(240, vp.clientWidth - padX);
      setFitScale(computeA4FitScale(avail, resolvedBaseWidth));

      const inner = contentRef.current;
      if (inner) {
        const h = Math.ceil(inner.scrollHeight || inner.offsetHeight || 0);
        if (h > 0) setContentHeight(h);
      }
    };

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }

    const ro = new ResizeObserver(measure);
    ro.observe(vp);
    if (contentRef.current) {
      ro.observe(contentRef.current);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [resolvedBaseWidth]);

  const activeScale = manualZoom ?? fitScale;
  const isFitMode = manualZoom === null;
  const scaledWidth = Math.round(resolvedBaseWidth * activeScale);
  const scaledHeight = contentHeight > 0 ? Math.round(contentHeight * activeScale) : undefined;

  const handleZoomOut = () => {
    triggerHaptic('selection');
    const next = Math.max(0.28, Number((activeScale - 0.1).toFixed(2)));
    setManualZoom(next);
  };

  const handleZoomIn = () => {
    triggerHaptic('selection');
    const next = Math.min(1.5, Number((activeScale + 0.1).toFixed(2)));
    setManualZoom(next);
  };

  const handleFit = () => {
    triggerHaptic('selection');
    setManualZoom(null);
  };

  const handlePrint = () => {
    triggerHaptic('selection');
    if (onPrint) {
      onPrint();
    } else if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <div
      className={`w-full min-w-0 flex flex-col print:block print:w-full print:m-0 print:p-0 ${className}`.trim()}
    >
      {!hideToolbar && (
        <div className="no-print print:hidden flex flex-wrap items-center justify-between gap-2 px-3 py-2 mb-2.5 rounded-[16px] bg-white border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]">
          <div className="flex items-center gap-2 min-w-0">
            {title && (
              <span className="text-[12px] font-semibold text-[#1E2024] truncate">
                {title}
              </span>
            )}
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-[#F3F5F8] text-[10.5px] font-semibold text-[#6E6E73] tabular-nums shrink-0">
              {orientation === 'landscape' ? 'A4 Paisagem' : 'A4 Retrato'} · {Math.round(activeScale * 100)}%
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap ml-auto">
            <div
              role="group"
              aria-label="Controlos de zoom da folha A4"
              className="inline-flex items-center gap-0.5 bg-[#F3F5F8] border border-[#E8E8ED] rounded-full p-0.5"
            >
              <button
                type="button"
                onClick={handleZoomOut}
                aria-label="Reduzir zoom"
                title="Reduzir zoom"
                className="min-w-[34px] h-[34px] sm:min-w-[30px] sm:h-[30px] rounded-full hover:bg-white text-[#1E2024] flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="remove" size={16} hoverEffect="none" />
              </button>

              <button
                type="button"
                onClick={handleFit}
                title="Ajustar à largura do ecrã"
                className={`h-[34px] sm:h-[30px] px-2.5 rounded-full text-[11px] font-semibold tabular-nums transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                  isFitMode
                    ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[#6E6E73] hover:text-[#1E2024]'
                }`}
              >
                Ajustar ({Math.round(activeScale * 100)}%)
              </button>

              <button
                type="button"
                onClick={handleZoomIn}
                aria-label="Ampliar zoom"
                title="Ampliar zoom"
                className="min-w-[34px] h-[34px] sm:min-w-[30px] sm:h-[30px] rounded-full hover:bg-white text-[#1E2024] flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="add" size={16} hoverEffect="none" />
              </button>
            </div>

            {onPrint && (
              <button
                type="button"
                onClick={handlePrint}
                title="Imprimir folha A4"
                className="h-[36px] sm:h-[32px] px-3 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] border border-[#E8E8ED] text-[#1E2024] text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap"
              >
                <SigreIcon name="print" size={15} hoverEffect="none" />
                <span className="hidden xs:inline sm:inline">Imprimir</span>
              </button>
            )}

            {toolbarRight}
          </div>
        </div>
      )}

      <div
        ref={viewportRef}
        className={`w-full overflow-x-auto overflow-y-visible bg-[#F3F5F8] rounded-[20px] border border-[#E8E8ED] p-2.5 sm:p-5 flex justify-center items-start print:block print:w-full print:overflow-visible print:bg-white print:border-0 print:rounded-none print:p-0 print:m-0 ${viewportClassName}`.trim()}
      >
        <div
          className="relative shrink-0 print:static print:w-full print:h-auto"
          style={{
            width: `${scaledWidth}px`,
            height: scaledHeight ? `${scaledHeight}px` : undefined,
            minHeight: scaledHeight ? undefined : undefined,
          }}
        >
          <div
            ref={contentRef}
            className="origin-top-left print:transform-none print:w-full"
            style={{
              width: `${resolvedBaseWidth}px`,
              transform: `scale(${activeScale})`,
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};

export default A4ScaledPreviewShell;
