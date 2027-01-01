import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SigreIcon, type SigreIconHoverEffect } from './SigreIcon';
export { SigreIcon, type SigreIconHoverEffect };
import { beginGuardedAction, buildSubmitFingerprint } from '../../utils/submitGuard';
import {
  resolveNumericZIndex,
  suppressGhostClickAfterTouchDismiss,
  useModalStackEntry,
} from '../../utils/modalStack';
import { useAppEnvironment } from '../../utils/appEnvironment';
import { triggerHaptic } from '../../utils/haptics';

let openModalScrollLockCount = 0;
let savedBodyOverflow = '';

export function acquireModalBodyScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (openModalScrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  openModalScrollLockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openModalScrollLockCount = Math.max(0, openModalScrollLockCount - 1);
    if (openModalScrollLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow;
    }
  };
}

function resolveModalZIndex(zIndexClass: string): string {
  switch (zIndexClass) {
    case 'z-50':
      return 'z-[100]';
    case 'z-60':
    case 'z-[60]':
      return 'z-[110]';
    case 'z-[70]':
      return 'z-[120]';
    case 'z-[80]':
      return 'z-[130]';
    default:
      return zIndexClass || 'z-[100]';
  }
}

/* ==========================================================================
   SIGRE SHARED UI PRIMITIVES (Closed Monochrome + Official Coral Palette)
   Tokens:
     Canvas / Card:   #FFFFFF
     Background/Pill: #F3F5F8
     Hairline Border: #E8E8ED
     Ink Primary:     #1E2024
     Ink Secondary:   #383B42
     Ink Muted:       #6E6E73
     Brand Coral:     #E05A4F / #C94237 / #FDECEB
   ========================================================================== */

/* --------------------------------------------------------------------------
   1. ModalShell — Light header (#FFFFFF), #232529 title, #6E6E73 subtitle,
      coral-tinted SigreIcon badge, circular #F3F5F8 close button.
      NEVER solid coral header, NEVER white text on white, NEVER dark footer.
   -------------------------------------------------------------------------- */
export type ModalShellSize = 'sm' | 'md' | 'lg' | 'xl';

const MODAL_SIZE_MAP: Record<ModalShellSize, string> = {
  sm: 'max-w-[560px]',
  md: 'max-w-[860px]',
  lg: 'max-w-[960px]',
  xl: 'max-w-[1120px]',
};

export interface ModalShellProps {
  id?: string;
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: string | React.ReactNode;
  size?: ModalShellSize;
  maxWidthClass?: string;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  bodyClassName?: string;
  zIndexClass?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  printClean?: boolean;
  mobileFullScreen?: boolean;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  id,
  isOpen,
  onClose,
  title,
  subtitle,
  icon = 'apps',
  size = 'md',
  maxWidthClass,
  headerRight,
  footer,
  children,
  bodyClassName = 'p-5 sm:p-7 overflow-y-auto flex-1',
  zIndexClass = 'z-50',
  closeOnBackdrop = true,
  closeOnEscape = true,
  printClean = false,
  mobileFullScreen = false,
}) => {
  const { isNativeAppShell } = useAppEnvironment();
  const effectiveMobileFullScreen = isNativeAppShell ? mobileFullScreen : false;
  const resolvedWidth = maxWidthClass || MODAL_SIZE_MAP[size] || MODAL_SIZE_MAP.md;
  const resolvedZIndex = resolveModalZIndex(zIndexClass);
  const { zIndex: stackZIndex } = useModalStackEntry({
    isOpen,
    onClose,
    closeOnEscape,
    baseZIndex: resolveNumericZIndex(zIndexClass, 100),
  });
  const hasExplicitOverflow = /\boverflow-(y-)?(auto|scroll|hidden|visible|clip)\b/.test(bodyClassName);
  const hasFlexSize = /\bflex-1\b/.test(bodyClassName);
  const isLockedHiddenBody = /\boverflow-hidden\b/.test(bodyClassName);
  const resolvedBodyClassName = `${bodyClassName}${hasFlexSize ? '' : ' flex-1'}${
    hasExplicitOverflow ? '' : ' overflow-y-auto'
  } min-h-0${isLockedHiddenBody ? '' : ' overscroll-contain touch-pan-y'}${
    isNativeAppShell && !footer ? ' max-md:pb-[calc(16px+env(safe-area-inset-bottom,0px))]' : ''
  }${printClean ? ' print:overflow-visible print:p-0' : ''}`.trim();

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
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
      setViewportMaxHeight(
        effectiveMobileFullScreen
          ? Math.max(260, Math.round(visibleHeight))
          : Math.max(260, Math.round(visibleHeight * 0.92))
      );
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
  }, [isOpen, effectiveMobileFullScreen]);

  const handleModalFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || typeof target.scrollIntoView !== 'function') return;
    const tag = target.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
    window.setTimeout(() => {
      try {
        target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch {
        // Fallback silencioso em ambientes de teste (jsdom)
      }
    }, 120);
  };

  const isMobileViewport = () =>
    typeof window !== 'undefined' && window.innerWidth < 768;

  const startDrag = (clientY: number) => {
    if (!isNativeAppShell || !isMobileViewport() || effectiveMobileFullScreen) return;
    dragStateRef.current = {
      eligible: true,
      active: true,
      startY: clientY,
      startTime: Date.now(),
      lastY: clientY,
    };
    setIsDragging(true);
  };

  const moveDrag = (clientY: number) => {
    if (!dragStateRef.current.active) return;
    const delta = Math.max(0, clientY - dragStateRef.current.startY);
    dragStateRef.current.lastY = clientY;
    setDragOffsetY(delta);
  };

  const endDrag = () => {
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

    if (delta >= 96 || (delta > 36 && velocity >= 0.55)) {
      setDragOffsetY(0);
      suppressGhostClickAfterTouchDismiss();
      onClose();
      return;
    }
    setDragOffsetY(0);
  };

  const handleHeaderTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeAppShell || e.touches.length !== 1) return;
    startDrag(e.touches[0].clientY);
  };

  const handleHeaderTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeAppShell || !dragStateRef.current.active || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - dragStateRef.current.startY;
    if (delta > 0 && e.cancelable) e.preventDefault();
    moveDrag(e.touches[0].clientY);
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
    if (!isNativeAppShell || !isMobileViewport() || effectiveMobileFullScreen || e.touches.length !== 1) {
      dragStateRef.current.eligible = false;
      return;
    }
    const bodyEl = scrollBodyRef.current;
    const touchY = e.touches[0].clientY;
    // If body content scrolls or user touched an interactive form control, preserve 100% native touch scroll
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
    if (!isNativeAppShell || !isMobileViewport() || effectiveMobileFullScreen || e.touches.length !== 1) return;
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
      if (delta > 0 && e.cancelable) e.preventDefault();
      moveDrag(currentY);
    }
  };

  const handleBodyTouchEnd = () => {
    dragStateRef.current.eligible = false;
    if (dragStateRef.current.active) endDrag();
  };

  if (!isOpen) return null;

  const modalNode = isNativeAppShell ? (
    <div
      id={id}
      data-modal-shell="true"
      data-native-sheet="true"
      data-no-sheet="true"
      className={`fixed inset-0 ${resolvedZIndex} flex ${
        effectiveMobileFullScreen
          ? 'items-stretch md:items-center bg-[#FFFFFF] md:bg-[#1E2024]/50'
          : 'items-end md:items-center bg-black/45 md:bg-[#1E2024]/50'
      } justify-center md:p-5 overflow-hidden sigre-modal-backdrop-in${
        printClean ? ' print:static print:inset-auto print:p-0 print:bg-white print:overflow-visible print:block' : ''
      }`}
      style={{
        zIndex: stackZIndex,
        paddingBottom: !effectiveMobileFullScreen && keyboardInset > 0 ? `${keyboardInset}px` : undefined,
      }}
      role="dialog"
      aria-modal="true"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        data-native-sheet={effectiveMobileFullScreen ? undefined : 'true'}
        onFocusCapture={handleModalFocusCapture}
        className={`relative w-full md:w-[94vw] ${resolvedWidth} ${
          effectiveMobileFullScreen
            ? 'max-md:h-[var(--modal-sheet-max-h,100dvh)] max-md:max-h-[var(--modal-sheet-max-h,100dvh)] max-md:rounded-none max-md:shadow-none max-md:ring-0 md:max-h-[90dvh] md:rounded-[28px] md:shadow-[var(--shadow-soft-modal)] md:ring-1 md:ring-[var(--sigre-border)]'
            : 'max-md:max-h-[var(--modal-sheet-max-h,92dvh)] md:max-h-[90dvh] rounded-t-[28px] md:rounded-[28px] shadow-[var(--shadow-soft-modal)] ring-1 ring-[var(--sigre-border)]'
        } bg-[var(--sigre-surface)] text-[var(--sigre-ink)] flex flex-col overflow-hidden ${
          isDragging ? '' : 'sigre-modal-panel-in transition-transform duration-200 ease-out'
        }${
          printClean
            ? ' print:w-full print:max-w-none print:!max-h-none print:rounded-none print:ring-0 print:shadow-none print:bg-white print:overflow-visible print:!transform-none'
            : ''
        }`}
        style={
          {
            '--modal-sheet-max-h': viewportMaxHeight
              ? `${viewportMaxHeight}px`
              : effectiveMobileFullScreen
                ? '100dvh'
                : '92dvh',
            transform: dragOffsetY > 0 ? `translate3d(0, ${dragOffsetY}px, 0)` : undefined,
          } as React.CSSProperties
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Drag Handle (or fixed top drill-down bar) + Clean Pinned Light Header */}
        <div
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={endDrag}
          onTouchCancel={endDrag}
          className={`shrink-0 select-none touch-pan-x${printClean ? ' no-print print:hidden' : ''}`}
        >
          {!effectiveMobileFullScreen && (
            <div className="md:hidden flex justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing">
              <span
                aria-hidden="true"
                className="w-8 h-1 rounded-full bg-[var(--sigre-border)]"
              />
            </div>
          )}

          <div
            className={`${
              effectiveMobileFullScreen
                ? 'px-3 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-2.5 md:px-7 md:py-5 md:pt-5'
                : 'px-5 pt-2 pb-3.5 md:px-7 md:py-5'
            } bg-[var(--sigre-surface)] border-b border-[var(--sigre-border)] flex items-center justify-between gap-2.5 md:gap-4`}
          >
            <div className="flex items-center gap-2 md:gap-3.5 min-w-0">
              {effectiveMobileFullScreen && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    onClose();
                  }}
                  aria-label="Voltar"
                  className="md:hidden w-11 h-11 rounded-full hover:bg-[var(--sigre-bg)] text-[var(--sigre-ink)] flex items-center justify-center transition-all duration-150 active:scale-[0.97] cursor-pointer shrink-0 -ml-1"
                >
                  <SigreIcon name="arrow_back" size={22} />
                </button>
              )}
              <div className={`${effectiveMobileFullScreen ? 'hidden md:flex' : 'flex'} w-10 h-10 md:w-11 md:h-11 rounded-full bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] items-center justify-center shrink-0`}>
                {typeof icon === 'string' ? <SigreIcon name={icon} size={22} filled /> : icon}
              </div>
              <div className="min-w-0">
                <h2 className="text-[17px] md:text-[18px] font-semibold md:font-bold text-[var(--sigre-ink)] leading-snug tracking-tight truncate">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[12px] md:text-[12.5px] text-[var(--sigre-muted)] leading-snug mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {headerRight}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onClose();
                }}
                aria-label="Fechar janela"
                className={`${effectiveMobileFullScreen ? 'hidden md:flex' : 'flex'} w-10 h-10 md:w-9 md:h-9 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] hover:bg-[var(--sigre-border)] hover:text-[var(--sigre-ink)] items-center justify-center transition-all duration-150 active:scale-[0.97] cursor-pointer shrink-0`}
              >
                <SigreIcon name="close" size={18} />
              </button>
            </div>
          </div>
        </div>

        {/* Single Smooth Scrollable Body */}
        <div
          ref={scrollBodyRef}
          onTouchStart={handleBodyTouchStart}
          onTouchMove={handleBodyTouchMove}
          onTouchEnd={handleBodyTouchEnd}
          onTouchCancel={handleBodyTouchEnd}
          style={isLockedHiddenBody ? undefined : { WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
          className={resolvedBodyClassName}
        >
          {children}
        </div>

        {/* Optional Clean Pinned Light Footer */}
        {footer && (
          <div
            className={`px-5 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:px-7 md:py-4 md:pb-4 bg-[var(--sigre-surface)] border-t border-[var(--sigre-border)] flex flex-wrap items-center justify-between gap-3 shrink-0${
              printClean ? ' no-print print:hidden' : ''
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  ) : (
    <div
      id={id}
      data-modal-shell="true"
      data-no-sheet="true"
      className={`fixed inset-0 ${resolvedZIndex} flex max-md:items-end items-center justify-center bg-[#1E2024]/55 max-md:p-2 p-4 sm:p-5 overflow-hidden sigre-modal-backdrop-in${
        printClean ? ' print:static print:inset-auto print:p-0 print:bg-white print:overflow-visible print:block' : ''
      }`}
      style={{
        zIndex: stackZIndex,
        paddingBottom: keyboardInset > 0 ? `${keyboardInset}px` : undefined,
      }}
      role="dialog"
      aria-modal="true"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        onFocusCapture={handleModalFocusCapture}
        className={`relative w-full sm:w-[94vw] ${resolvedWidth} max-h-[var(--modal-sheet-max-h,92dvh)] rounded-[24px] md:rounded-[28px] bg-[var(--sigre-surface)] text-[var(--sigre-ink)] shadow-[var(--shadow-soft-modal)] ring-1 ring-[var(--sigre-border)] flex flex-col overflow-hidden sigre-modal-panel-in${
          printClean
            ? ' print:w-full print:max-w-none print:!max-h-none print:rounded-none print:ring-0 print:shadow-none print:bg-white print:overflow-visible print:!transform-none'
            : ''
        }`}
        style={
          viewportMaxHeight
            ? ({ '--modal-sheet-max-h': `${viewportMaxHeight}px` } as React.CSSProperties)
            : undefined
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Classic Centered Site Dialog Header */}
        <div
          className={`px-5 py-4 sm:px-7 sm:py-5 bg-[var(--sigre-surface)] border-b border-[var(--sigre-border)] flex items-center justify-between gap-3 shrink-0${
            printClean ? ' no-print print:hidden' : ''
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] flex items-center justify-center shrink-0">
              {typeof icon === 'string' ? <SigreIcon name={icon} size={22} filled /> : icon}
            </div>
            <div className="min-w-0">
              <h2 className="text-[17px] sm:text-[18px] font-bold text-[var(--sigre-ink)] leading-snug tracking-tight truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="text-[12.5px] text-[var(--sigre-muted)] leading-snug mt-0.5 truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerRight}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onClose();
              }}
              aria-label="Fechar janela"
              className="w-9 h-9 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] hover:bg-[var(--sigre-border)] hover:text-[var(--sigre-ink)] flex items-center justify-center transition-all duration-150 active:scale-[0.97] cursor-pointer shrink-0"
            >
              <SigreIcon name="close" size={18} />
            </button>
          </div>
        </div>

        {/* Classic Scrollable Body */}
        <div
          ref={scrollBodyRef}
          style={isLockedHiddenBody ? undefined : { WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
          className={resolvedBodyClassName}
        >
          {children}
        </div>

        {/* Classic Light Footer */}
        {footer && (
          <div
            className={`px-5 py-4 sm:px-7 sm:py-4 bg-[var(--sigre-bg)]/60 border-t border-[var(--sigre-border)] flex flex-wrap items-center justify-between gap-3 shrink-0${
              printClean ? ' no-print print:hidden' : ''
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};

/* --------------------------------------------------------------------------
   2. SoftCard & BentoPanel — Unified rounded-[28px] cards & rounded-[20px] sub-blocks
   -------------------------------------------------------------------------- */
export interface SoftCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'card' | 'inset';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export const SoftCard: React.FC<SoftCardProps> = ({
  variant = 'card',
  padding = 'md',
  className = '',
  children,
  ...rest
}) => {
  const padClass =
    padding === 'none'
      ? ''
      : padding === 'sm'
      ? 'p-4'
      : padding === 'lg'
      ? 'p-6 sm:p-7'
      : 'p-5 sm:p-6';

  const surfaceClass =
    variant === 'inset'
      ? 'bg-[var(--sigre-bg)] rounded-[20px] border border-[var(--sigre-border)]'
      : 'bg-[var(--sigre-surface)] rounded-[24px] shadow-[var(--shadow-soft-card)] border border-[var(--sigre-border)]';

  return (
    <div className={`${surfaceClass} ${padClass} ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
};

export const BentoPanel = SoftCard;

/* --------------------------------------------------------------------------
   3. SoftTabs — Segmented control (track #F3F5F8, active pill #FFFFFF)
      Zero solid black, zero legacy underlines inside modals.
   -------------------------------------------------------------------------- */
export interface SoftTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: string | React.ReactNode;
  badge?: number;
}

export interface SoftTabsProps<T extends string = string> {
  items: ReadonlyArray<SoftTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  className?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

export function SoftTabs<T extends string = string>({
  items,
  activeId,
  onChange,
  className = '',
  size = 'md',
  fullWidth = false,
}: SoftTabsProps<T>) {
  return (
    <div
      role="tablist"
      className={`inline-flex items-center gap-1 p-1 rounded-full bg-[var(--sigre-bg)] border border-[var(--sigre-border)] overflow-x-auto max-w-full ${
        fullWidth ? 'w-full' : ''
      } ${className}`.trim()}
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => {
              if (!isActive) triggerHaptic('selection');
              onChange(item.id);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer ${
              fullWidth ? 'flex-1' : ''
            } ${size === 'sm' ? 'px-3.5 py-1.5 text-[12px]' : 'px-4 py-2 text-[13px]'} ${
              isActive
                ? 'bg-[var(--sigre-surface)] text-[var(--sigre-ink)] shadow-[var(--shadow-soft-pill)]'
                : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
            }`}
          >
            {item.icon &&
              (typeof item.icon === 'string' ? (
                <SigreIcon
                  name={item.icon}
                  size={16}
                  filled={isActive}
                  className={isActive ? 'text-[var(--sigre-accent)]' : 'text-[var(--sigre-muted)]'}
                />
              ) : (
                item.icon
              ))}
            <span>{item.label}</span>
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span
                className={`ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[11px] font-bold tabular-nums ${
                  isActive
                    ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)]'
                    : 'bg-[var(--sigre-surface)] text-[var(--sigre-ink-secondary)]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* --------------------------------------------------------------------------
   4. FilterToolbar — Guaranteed non-overlapping search (pl-11) + single chevron selects
   -------------------------------------------------------------------------- */
export interface FilterSelectConfig {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  ariaLabel?: string;
  className?: string;
}

export interface FilterToolbarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  selects?: ReadonlyArray<FilterSelectConfig>;
  rightSlot?: React.ReactNode;
  className?: string;
}

export const FilterToolbar: React.FC<FilterToolbarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Pesquisar...',
  selects = [],
  rightSlot,
  className = '',
}) => {
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`.trim()}>
      {onSearchChange !== undefined && (
        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[220px] min-w-0">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--sigre-muted)] flex items-center">
            <SigreIcon name="search" size={18} />
          </span>
          <input
            type="text"
            value={searchValue ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full h-10 pl-11 pr-9 rounded-full bg-[var(--sigre-bg)] border border-transparent text-[13.5px] font-medium text-[var(--sigre-ink)] placeholder:text-[var(--sigre-muted)] focus:outline-none focus:bg-[var(--sigre-surface)] focus:border-[var(--sigre-accent)]/40 focus:ring-2 focus:ring-[var(--sigre-accent)]/20 transition"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpar pesquisa"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full text-[var(--sigre-muted)] hover:bg-[var(--sigre-border)] hover:text-[var(--sigre-ink)] flex items-center justify-center cursor-pointer"
            >
              <SigreIcon name="close" size={14} />
            </button>
          )}
        </div>
      )}

      {selects.map((sel) => (
        <div key={sel.id} className={`relative shrink-0 max-w-full min-w-0 ${sel.className || ''}`.trim()}>
          <select
            value={sel.value}
            onChange={(e) => sel.onChange(e.target.value)}
            aria-label={sel.ariaLabel || sel.id}
            className="no-soft-select appearance-none max-w-full h-10 pl-4 pr-9 rounded-full bg-[var(--sigre-bg)] border border-transparent text-[13px] font-medium text-[var(--sigre-ink)] focus:outline-none focus:bg-[var(--sigre-surface)] focus:border-[var(--sigre-accent)]/40 focus:ring-2 focus:ring-[var(--sigre-accent)]/20 transition cursor-pointer"
          >
            {sel.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--sigre-muted)] flex items-center">
            <SigreIcon name="expand_more" size={18} />
          </span>
        </div>
      ))}

      {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
    </div>
  );
};

/* --------------------------------------------------------------------------
   5. StatusPill — Strict semantics mapped to official SIGRE tokens
   -------------------------------------------------------------------------- */
export type StatusPillTone = 'neutral' | 'success' | 'warning' | 'alert' | 'alert-soft';

export interface StatusPillProps {
  tone?: StatusPillTone;
  variant?: StatusPillTone | 'coral';
  icon?: string | React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const STATUS_PILL_TONE_CLASSES: Record<StatusPillTone, string> = {
  neutral: 'bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] border border-[var(--sigre-border)]',
  success: 'bg-[var(--sigre-ink)] text-white',
  warning: 'bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] border border-[var(--sigre-border)]',
  alert: 'bg-[var(--sigre-accent)] text-white',
  'alert-soft': 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)] border border-[var(--sigre-accent)]/25',
};

export const StatusPill: React.FC<StatusPillProps> = ({
  tone,
  variant,
  icon,
  children,
  className = '',
}) => {
  const resolvedTone: StatusPillTone =
    tone ?? (variant === 'coral' ? 'alert-soft' : variant) ?? 'neutral';

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap shrink-0 tabular-nums ${STATUS_PILL_TONE_CLASSES[resolvedTone]} ${className}`.trim()}
    >
      {icon && (typeof icon === 'string' ? <SigreIcon name={icon} size={14} /> : icon)}
      <span>{children}</span>
    </span>
  );
};

/* --------------------------------------------------------------------------
   6. SoftTableShell — rounded-[28px] container, overflow-x-auto, rounded thead
   -------------------------------------------------------------------------- */
export interface SoftTableShellProps {
  header?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const SoftTableShell: React.FC<SoftTableShellProps> = ({
  header,
  footer,
  children,
  className = '',
}) => {
  return (
    <div
      className={`bg-[var(--sigre-surface)] rounded-[28px] shadow-[var(--shadow-soft-card)] border border-[var(--sigre-border)] overflow-hidden ${className}`.trim()}
    >
      {header && (
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--sigre-border)]">{header}</div>
      )}
      <div className="overflow-x-auto">{children}</div>
      {footer && (
        <div className="px-5 sm:px-6 py-3.5 bg-[var(--sigre-bg)]/60 border-t border-[var(--sigre-border)]">
          {footer}
        </div>
      )}
    </div>
  );
};

/* --------------------------------------------------------------------------
   7. ActionProgressButton — Rounded-full CTA with built-in progress fill,
      short status text ("A preparar...", "A emitir...", "A guardar..."),
      and synchronous double-click lock via submitGuard.
   -------------------------------------------------------------------------- */
export interface ActionProgressButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<void>;
  actionKey?: string;
  fingerprintParts?: ReadonlyArray<unknown>;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: string | React.ReactNode;
  iconHoverEffect?: SigreIconHoverEffect;
  busy?: boolean;
  isLoading?: boolean;
  progress?: number; // 0..100 optional externally controlled progress
  busyLabel?: string;
  loadingLabel?: string;
  label?: React.ReactNode;
  children?: React.ReactNode;
}

export const ActionProgressButton: React.FC<ActionProgressButtonProps> = ({
  onClick,
  actionKey,
  fingerprintParts,
  variant = 'primary',
  size = 'md',
  icon,
  iconHoverEffect = 'nudge',
  busy: externalBusy = false,
  isLoading: externalIsLoading = false,
  progress: externalProgress,
  busyLabel,
  loadingLabel,
  label,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}) => {
  const [internalBusy, setInternalBusy] = useState(false);
  const [internalProgress, setInternalProgress] = useState(0);
  const lockRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const resolvedLabel = children ?? label;
  const resolvedBusyLabel = busyLabel || loadingLabel || 'A processar...';
  const isBusy = externalBusy || externalIsLoading || internalBusy;
  const pct =
    typeof externalProgress === 'number'
      ? Math.max(0, Math.min(100, externalProgress))
      : internalBusy
      ? internalProgress
      : 0;

  const variantClasses: Record<NonNullable<ActionProgressButtonProps['variant']>, string> = {
    primary:
      'bg-[var(--sigre-accent)] text-white hover:bg-[var(--sigre-accent-hover)] active:scale-[0.97] shadow-[var(--shadow-soft-cta)]',
    secondary:
      'bg-[var(--sigre-bg)] text-[var(--sigre-ink)] hover:bg-[var(--sigre-border)] active:scale-[0.97]',
    ghost:
      'bg-[var(--sigre-surface)] text-[var(--sigre-ink-secondary)] border border-[var(--sigre-border)] hover:bg-[var(--sigre-bg)] active:scale-[0.97]',
    danger:
      'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)] border border-[var(--sigre-accent)]/25 hover:bg-[var(--sigre-accent)] hover:text-white active:scale-[0.97]',
  };

  const sizeClasses: Record<NonNullable<ActionProgressButtonProps['size']>, string> = {
    sm: 'h-9 px-4 text-[12.5px] gap-1.5',
    md: 'h-10 px-5 text-[13.5px] gap-2',
    lg: 'h-11 px-6 text-[14px] gap-2',
  };

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!onClick || disabled || isBusy || lockRef.current) return;

    const guardKey = actionKey || `btn::${typeof resolvedLabel === 'string' ? resolvedLabel : 'action'}`;
    const fp = fingerprintParts ? buildSubmitFingerprint(guardKey, fingerprintParts) : undefined;
    const guard = beginGuardedAction(guardKey, fp, 1500);
    if (!guard.allowed) return;

    triggerHaptic(variant === 'danger' ? 'warning' : 'selection');
    lockRef.current = true;
    setInternalBusy(true);
    setInternalProgress(18);

    timerRef.current = window.setInterval(() => {
      setInternalProgress((prev) => (prev < 88 ? prev + 12 : prev));
    }, 180);

    try {
      await onClick(e);
      setInternalProgress(100);
      guard.release(Boolean(fp));
    } catch (err) {
      guard.release(false);
      throw err;
    } finally {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      lockRef.current = false;
      setInternalBusy(false);
      setInternalProgress(0);
    }
  };

  return (
    <button
      type={type}
      onClick={onClick ? handleClick : undefined}
      disabled={disabled || isBusy}
      className={`relative overflow-hidden inline-flex items-center justify-center rounded-full font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${className}`.trim()}
      {...rest}
    >
      {/* Integrated Progress Fill */}
      {isBusy && pct > 0 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-150 ease-out ${
            variant === 'primary' ? 'bg-white/20' : 'bg-[var(--sigre-accent)]/15'
          }`}
          style={{ width: `${pct}%` }}
        />
      )}

      <span className="relative z-10 inline-flex items-center gap-1.5">
        {isBusy ? (
          <SigreIcon name="progress_activity" size={16} spinning />
        ) : (
          icon &&
          (typeof icon === 'string' ? (
            <SigreIcon name={icon} size={17} hoverEffect={iconHoverEffect} />
          ) : (
            icon
          ))
        )}
        <span>{isBusy ? resolvedBusyLabel : resolvedLabel}</span>
      </span>
    </button>
  );
};

/* --------------------------------------------------------------------------
   8. ConfirmDestructiveAction — Explicit safety confirmation modal for
      Apagar, Apagar Todos, Apagar Homologados, Zerar Pedidos, etc.
   -------------------------------------------------------------------------- */
export interface ConfirmDestructiveActionProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  confirmIcon?: string;
  requireKeyword?: string;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  minReasonLength?: number;
  zIndexClass?: string;
}

export const ConfirmDestructiveAction: React.FC<ConfirmDestructiveActionProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirmar eliminação',
  cancelLabel = 'Cancelar',
  busyLabel = 'A eliminar...',
  confirmIcon = 'delete_forever',
  requireKeyword,
  requireReason = false,
  reasonLabel = 'Motivo oficial obrigatório',
  reasonPlaceholder = 'Indique o motivo desta acção para o registo de auditoria...',
  minReasonLength = 6,
  zIndexClass = 'z-[70]',
}) => {
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (isOpen) {
      triggerHaptic('warning');
    } else {
      setTyped('');
      setReason('');
    }
  }, [isOpen]);

  const keywordMatched =
    !requireKeyword || typed.trim().toUpperCase() === requireKeyword.trim().toUpperCase();
  const reasonMatched = !requireReason || reason.trim().length >= minReasonLength;
  const canConfirm = keywordMatched && reasonMatched;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      icon="warning"
      maxWidthClass="max-w-md"
      zIndexClass={zIndexClass}
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              onClose();
            }}
            className="h-10 px-5 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink)] text-[13.5px] font-semibold hover:bg-[var(--sigre-border)] active:scale-[0.97] transition-all duration-150 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <ActionProgressButton
            variant="primary"
            icon={confirmIcon}
            busyLabel={busyLabel}
            disabled={!canConfirm}
            onClick={async () => {
              await onConfirm(requireReason ? reason.trim() : undefined);
              onClose();
            }}
          >
            {confirmLabel}
          </ActionProgressButton>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[14px] text-[var(--sigre-ink-secondary)] leading-relaxed">{description}</p>
        {requireReason && (
          <div className="space-y-1.5">
            <label className="block text-[12px] font-semibold text-[var(--sigre-ink)]">
              {reasonLabel} <span className="text-[var(--sigre-accent)]">*</span>
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-[14px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] text-[13.5px] text-[var(--sigre-ink)] placeholder:text-[var(--sigre-muted)] focus:outline-none focus:bg-[var(--sigre-surface)] focus:border-[var(--sigre-accent)]/40 focus:ring-2 focus:ring-[var(--sigre-accent)]/20 resize-none"
            />
            <p className="text-[11px] text-[var(--sigre-muted)] tabular-nums">
              {reason.trim().length < minReasonLength
                ? `Mín. ${minReasonLength} caracteres`
                : 'Válido'}
            </p>
          </div>
        )}
        {requireKeyword && (
          <div className="space-y-1.5">
            <label className="block text-[12px] font-semibold text-[var(--sigre-muted)]">
              Escreva <span className="font-mono text-[var(--sigre-ink)]">{requireKeyword}</span> para confirmar
            </label>
            <input
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={requireKeyword}
              className="w-full h-10 px-4 rounded-[14px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] text-[13.5px] font-mono text-[var(--sigre-ink)] focus:outline-none focus:bg-[var(--sigre-surface)] focus:border-[var(--sigre-accent)]/40 focus:ring-2 focus:ring-[var(--sigre-accent)]/20"
            />
          </div>
        )}
      </div>
    </ModalShell>
  );
};
