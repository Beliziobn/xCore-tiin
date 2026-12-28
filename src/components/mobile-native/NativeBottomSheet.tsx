import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SigreIcon } from '../ui/SigreIcon';
import { acquireModalBodyScrollLock } from '../ui/SigrePrimitives';
import {
  resolveNumericZIndex,
  suppressGhostClickAfterTouchDismiss,
  useModalStackEntry,
} from '../../utils/modalStack';
import { useAppEnvironment } from '../../utils/appEnvironment';

export interface NativeBottomSheetProps {
  id?: string;
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  /** Tailwind max-width class applied on desktop (>= 768px). Defaults to 'md:max-w-lg'. */
  desktopMaxWidth?: string;
  /** Custom z-index class. Defaults to 'z-[140]'. */
  zIndexClass?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  showDragHandle?: boolean;
  enableSwipeToDismiss?: boolean;
  bodyClassName?: string;
  contentClassName?: string;
  ariaLabel?: string;
  /** When true, strips dialog chrome/scroll-clipping during @media print so A4 documents print cleanly */
  printClean?: boolean;
}

const DISMISS_DISTANCE_PX = 96;
const DISMISS_VELOCITY_PX_MS = 0.55;

export function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return isMobile;
}

export const NativeBottomSheet: React.FC<NativeBottomSheetProps> = ({
  id,
  isOpen,
  onClose,
  title,
  subtitle,
  headerRight,
  footer,
  children,
  desktopMaxWidth = 'md:max-w-lg',
  zIndexClass = 'z-[140]',
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  showDragHandle = true,
  enableSwipeToDismiss = true,
  bodyClassName = 'px-5 py-4 md:px-6 md:py-5 overflow-y-auto flex-1 min-h-0 overscroll-contain',
  contentClassName = '',
  ariaLabel,
  printClean = false,
}) => {
  const { isNativeAppShell } = useAppEnvironment();
  const titleId = useId();
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const { zIndex: stackZIndex } = useModalStackEntry({
    isOpen,
    onClose,
    closeOnEscape,
    baseZIndex: resolveNumericZIndex(zIndexClass, 140),
  });

  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [viewportMaxHeight, setViewportMaxHeight] = useState<number | null>(null);

  const dragStateRef = useRef<{
    eligible: boolean;
    active: boolean;
    startY: number;
    startTime: number;
    lastY: number;
  }>({
    eligible: false,
    active: false,
    startY: 0,
    startTime: 0,
    lastY: 0,
  });

  useEffect(() => {
    if (!isOpen) {
      setDragOffsetY(0);
      setIsDragging(false);
      dragStateRef.current.eligible = false;
      dragStateRef.current.active = false;
      return;
    }

    const releaseLock = acquireModalBodyScrollLock();
    return () => {
      releaseLock();
    };
  }, [isOpen]);

  // Adjust sheet height & bottom padding when virtual keyboard opens on mobile
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      setKeyboardInset(0);
      setViewportMaxHeight(null);
      return;
    }

    const vv = window.visualViewport;
    if (!vv) return;

    const updateViewportMetrics = () => {
      if (window.innerWidth >= 768) {
        setKeyboardInset(0);
        setViewportMaxHeight(null);
        return;
      }
      const layoutHeight = window.innerHeight || document.documentElement.clientHeight;
      const visibleHeight = vv.height;
      const inset = Math.max(0, Math.round(layoutHeight - (visibleHeight + vv.offsetTop)));
      setKeyboardInset(inset > 60 ? inset : 0);
      setViewportMaxHeight(Math.max(260, Math.round(visibleHeight * 0.92)));
    };

    updateViewportMetrics();
    vv.addEventListener('resize', updateViewportMetrics);
    vv.addEventListener('scroll', updateViewportMetrics);
    window.addEventListener('resize', updateViewportMetrics);
    return () => {
      vv.removeEventListener('resize', updateViewportMetrics);
      vv.removeEventListener('scroll', updateViewportMetrics);
      window.removeEventListener('resize', updateViewportMetrics);
    };
  }, [isOpen]);

  const isMobileViewport = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  }, []);

  const startDrag = useCallback(
    (clientY: number) => {
      if (!isNativeAppShell || !enableSwipeToDismiss || !isMobileViewport()) return;
      dragStateRef.current = {
        eligible: true,
        active: true,
        startY: clientY,
        startTime: Date.now(),
        lastY: clientY,
      };
      setIsDragging(true);
    },
    [isNativeAppShell, enableSwipeToDismiss, isMobileViewport]
  );

  const moveDrag = useCallback((clientY: number) => {
    if (!dragStateRef.current.active) return;
    const delta = Math.max(0, clientY - dragStateRef.current.startY);
    dragStateRef.current.lastY = clientY;
    setDragOffsetY(delta);
  }, []);

  const endDrag = useCallback(() => {
    if (!dragStateRef.current.active) {
      dragStateRef.current.eligible = false;
      return;
    }
    const { startY, startTime, lastY } = dragStateRef.current;
    dragStateRef.current.active = false;
    dragStateRef.current.eligible = false;
    setIsDragging(false);

    const delta = Math.max(0, lastY - startY);
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = delta / elapsed;

    if (delta >= DISMISS_DISTANCE_PX || (delta > 36 && velocity >= DISMISS_VELOCITY_PX_MS)) {
      setDragOffsetY(0);
      suppressGhostClickAfterTouchDismiss();
      onClose();
      return;
    }
    setDragOffsetY(0);
  }, [onClose]);

  const handleHeaderTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeAppShell || e.touches.length !== 1) return;
    startDrag(e.touches[0].clientY);
  };

  const handleHeaderTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeAppShell || !dragStateRef.current.active || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - dragStateRef.current.startY;
    if (delta > 0 && e.cancelable) {
      e.preventDefault();
    }
    moveDrag(e.touches[0].clientY);
  };

  const handleHeaderTouchEnd = () => {
    endDrag();
  };

  const isInteractiveOrNestedScrollTarget = (target: EventTarget | null, bodyEl: HTMLDivElement | null): boolean => {
    if (!(target instanceof Element)) return false;
    if (
      target.closest(
        'input, textarea, select, option, button, a, label, [role="button"], [role="listbox"], [data-no-sheet-drag]'
      )
    ) {
      return true;
    }
    let cur: HTMLElement | null = target as HTMLElement;
    while (cur && cur !== bodyEl) {
      const style = window.getComputedStyle(cur);
      const oy = style.overflowY;
      if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2 && cur.scrollTop > 0) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  const handleBodyTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeAppShell || !enableSwipeToDismiss || !isMobileViewport() || e.touches.length !== 1) {
      dragStateRef.current.eligible = false;
      return;
    }
    const bodyEl = scrollBodyRef.current;
    const touchY = e.touches[0].clientY;
    const hasScrollableOverflow = Boolean(bodyEl && bodyEl.scrollHeight > bodyEl.clientHeight + 4);
    if (
      bodyEl &&
      bodyEl.scrollTop <= 0 &&
      !hasScrollableOverflow &&
      !isInteractiveOrNestedScrollTarget(e.target, bodyEl)
    ) {
      dragStateRef.current = {
        eligible: true,
        active: false,
        startY: touchY,
        startTime: Date.now(),
        lastY: touchY,
      };
    } else {
      dragStateRef.current = {
        eligible: false,
        active: false,
        startY: touchY,
        startTime: Date.now(),
        lastY: touchY,
      };
    }
  };

  const handleBodyTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeAppShell || !enableSwipeToDismiss || !isMobileViewport() || e.touches.length !== 1) return;
    const bodyEl = scrollBodyRef.current;
    if (!bodyEl) return;
    const currentY = e.touches[0].clientY;

    if (!dragStateRef.current.active) {
      if (!dragStateRef.current.eligible) return;
      const delta = currentY - dragStateRef.current.startY;
      if (bodyEl.scrollTop <= 0 && delta > 8) {
        dragStateRef.current.active = true;
        dragStateRef.current.startY = currentY;
        dragStateRef.current.startTime = Date.now();
        setIsDragging(true);
      } else {
        return;
      }
    }

    if (dragStateRef.current.active) {
      const delta = currentY - dragStateRef.current.startY;
      if (delta > 0 && e.cancelable) {
        e.preventDefault();
      }
      moveDrag(currentY);
    }
  };

  const handleBodyTouchEnd = () => {
    dragStateRef.current.eligible = false;
    if (dragStateRef.current.active) {
      endDrag();
    }
  };

  if (!isOpen) return null;

  const hasExplicitOverflow = /\boverflow-(y-)?(auto|scroll|hidden|visible|clip)\b/.test(bodyClassName);
  const hasFlexSize = /\bflex-1\b/.test(bodyClassName);
  const isLockedHiddenBody = /\boverflow-hidden\b/.test(bodyClassName);
  const resolvedBodyClassName = `${bodyClassName}${hasFlexSize ? '' : ' flex-1'}${
    hasExplicitOverflow ? '' : ' overflow-y-auto'
  } min-h-0${isLockedHiddenBody ? '' : ' overscroll-contain touch-pan-y'}`.trim();

  const hasHeaderContent = Boolean(title || subtitle || headerRight || showCloseButton);
  const resolvedDesktopWidth = desktopMaxWidth.startsWith('md:')
    ? desktopMaxWidth
    : `md:${desktopMaxWidth}`;

  const sheetNode = isNativeAppShell ? (
    <div
      id={id}
      data-native-sheet="true"
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-label={!title ? ariaLabel || 'Painel' : undefined}
      className={`fixed inset-0 ${zIndexClass} flex items-end md:items-center justify-center bg-black/45 md:p-6 overflow-hidden transition-opacity duration-200 ${
        printClean
          ? 'print:static print:inset-auto print:block print:p-0 print:bg-white print:overflow-visible print:!pb-0'
          : 'print:hidden no-print'
      }`.trim()}
      style={{
        zIndex: stackZIndex,
        paddingBottom: keyboardInset > 0 ? `${keyboardInset}px` : undefined,
      }}
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        ref={sheetRef}
        data-native-sheet="true"
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full ${resolvedDesktopWidth} max-h-[var(--native-sheet-max-h,92dvh)] flex flex-col overflow-hidden bg-[var(--md-bg-base,#FFFFFF)] text-[var(--md-ink-primary,#1F1F1F)] rounded-t-[28px] md:rounded-[28px] shadow-[0_-8px_32px_rgba(31,31,31,0.16)] md:shadow-[0_24px_64px_rgba(31,31,31,0.22)] ring-1 ring-[var(--md-outline-variant,#E1E3E8)] ${
          isDragging ? '' : 'transition-transform duration-200 ease-out'
        } ${
          printClean
            ? 'print:w-full print:max-w-none print:!max-h-none print:rounded-none print:ring-0 print:shadow-none print:bg-white print:overflow-visible print:!transform-none print:block'
            : ''
        } ${contentClassName}`.trim()}
        style={
          {
            '--native-sheet-max-h': viewportMaxHeight ? `${viewportMaxHeight}px` : '92dvh',
            transform: dragOffsetY > 0 ? `translate3d(0, ${dragOffsetY}px, 0)` : undefined,
          } as React.CSSProperties
        }
      >
        {/* Top drag handle + header (swipe-to-dismiss zone on mobile) */}
        {(showDragHandle || hasHeaderContent) && (
          <div
            onTouchStart={handleHeaderTouchStart}
            onTouchMove={handleHeaderTouchMove}
            onTouchEnd={handleHeaderTouchEnd}
            onTouchCancel={handleHeaderTouchEnd}
            className={`shrink-0 select-none touch-pan-x ${printClean ? 'print:hidden no-print' : ''}`.trim()}
          >
            {showDragHandle && (
              <div className="md:hidden flex justify-center pt-3 pb-1.5 cursor-grab active:cursor-grabbing">
                <span
                  aria-hidden="true"
                  className="w-8 h-1 rounded-full bg-[var(--md-outline,#C4C7C5)]"
                />
              </div>
            )}

            {hasHeaderContent && (
              <div className="px-5 pt-2 pb-3.5 md:px-6 md:py-4 border-b border-[var(--md-outline-variant,#E1E3E8)] flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {title && (
                    <h2
                      id={titleId}
                      className="text-[18px] font-semibold text-[var(--md-ink-primary,#1F1F1F)] leading-snug tracking-tight truncate"
                    >
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p className="text-[13px] text-[var(--md-ink-secondary,#5F6368)] leading-snug mt-0.5 truncate">
                      {subtitle}
                    </p>
                  )}
                </div>

                {(headerRight || showCloseButton) && (
                  <div className="flex items-center gap-2 shrink-0">
                    {headerRight}
                    {showCloseButton && (
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label="Fechar"
                        className="w-10 h-10 rounded-full bg-[var(--md-surface-1,#F3F5F8)] text-[var(--md-ink-primary,#1F1F1F)] hover:bg-[var(--md-outline-variant,#E1E3E8)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      >
                        <SigreIcon name="close" size={20} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Scrollable body */}
        <div
          ref={scrollBodyRef}
          onTouchStart={handleBodyTouchStart}
          onTouchMove={handleBodyTouchMove}
          onTouchEnd={handleBodyTouchEnd}
          onTouchCancel={handleBodyTouchEnd}
          style={isLockedHiddenBody ? undefined : { WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
          className={`${resolvedBodyClassName} ${
            !footer ? 'pb-[calc(16px+env(safe-area-inset-bottom,0px))] md:pb-5' : ''
          } ${printClean ? 'print:overflow-visible print:p-0 print:block' : ''}`.trim()}
        >
          {children}
        </div>

        {/* Safe-area padded footer */}
        {footer && (
          <div
            className={`px-5 pt-3.5 pb-[calc(16px+env(safe-area-inset-bottom,0px))] md:px-6 md:py-4 bg-[var(--md-bg-base,#FFFFFF)] border-t border-[var(--md-outline-variant,#E1E3E8)] shrink-0 ${
              printClean ? 'print:hidden no-print' : ''
            }`.trim()}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  ) : (
    <div
      id={id}
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-label={!title ? ariaLabel || 'Painel' : undefined}
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-[#232529]/50 backdrop-blur-[2px] p-4 md:p-6 overflow-hidden transition-opacity duration-200 ${
        printClean
          ? 'print:static print:inset-auto print:block print:p-0 print:bg-white print:overflow-visible print:!pb-0'
          : 'print:hidden no-print'
      }`.trim()}
      style={{
        zIndex: stackZIndex,
        paddingBottom: keyboardInset > 0 ? `${keyboardInset}px` : undefined,
      }}
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        ref={sheetRef}
        onClick={(e) => e.stopPropagation()}
        style={
          viewportMaxHeight
            ? ({ '--native-sheet-max-h': `${viewportMaxHeight}px` } as React.CSSProperties)
            : undefined
        }
        className={`relative w-full ${resolvedDesktopWidth} max-h-[var(--native-sheet-max-h,90dvh)] flex flex-col overflow-hidden bg-white text-[#232529] rounded-[24px] md:rounded-[28px] shadow-[var(--shadow-soft-modal,0_24px_64px_rgba(35,37,41,0.20))] ring-1 ring-[#232529]/[0.08] ${
          printClean
            ? 'print:w-full print:max-w-none print:!max-h-none print:rounded-none print:ring-0 print:shadow-none print:bg-white print:overflow-visible print:!transform-none print:block'
            : ''
        } ${contentClassName}`.trim()}
      >
        {hasHeaderContent && (
          <div
            className={`px-5 py-4 md:px-6 md:py-4 bg-white border-b border-[#E8E8ED] flex items-center justify-between gap-3 shrink-0 ${
              printClean ? 'print:hidden no-print' : ''
            }`.trim()}
          >
            <div className="min-w-0 flex-1">
              {title && (
                <h2
                  id={titleId}
                  className="text-[18px] font-bold text-[#232529] leading-snug tracking-tight truncate"
                >
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-[13px] text-[#6E6E73] leading-snug mt-0.5 truncate">
                  {subtitle}
                </p>
              )}
            </div>

            {(headerRight || showCloseButton) && (
              <div className="flex items-center gap-2 shrink-0">
                {headerRight}
                {showCloseButton && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar"
                    className="w-9 h-9 rounded-full bg-[#F2F2F7] text-[#383B42] hover:bg-[#E5E5EA] hover:text-[#232529] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <SigreIcon name="close" size={18} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div
          ref={scrollBodyRef}
          style={isLockedHiddenBody ? undefined : { WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
          className={`${resolvedBodyClassName} ${printClean ? 'print:overflow-visible print:p-0 print:block' : ''}`.trim()}
        >
          {children}
        </div>

        {footer && (
          <div
            className={`px-5 py-4 md:px-6 md:py-4 bg-[#F8F9FA] border-t border-[#E8E8ED] shrink-0 ${
              printClean ? 'print:hidden no-print' : ''
            }`.trim()}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(sheetNode, document.body);
  }
  return sheetNode;
};

export default NativeBottomSheet;
