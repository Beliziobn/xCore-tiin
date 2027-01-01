import React, { useEffect, useRef, useState } from 'react';
import { isAnyModalStackOpen } from '../../utils/modalStack';

export interface PullToRefreshProps {
  onRefresh: () => void | Promise<unknown>;
  isRefreshing?: boolean;
  disabled?: boolean;
  allowDesktopDrag?: boolean;
  children: React.ReactNode;
}

const TRIGGER_THRESHOLD_PX = 68;
const MAX_PULL_PX = 108;

function isScrollableAncestorScrolled(target: EventTarget | null): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.scrollTop > 2 && node.scrollHeight > node.clientHeight + 2) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Isolated indicator component so touch/mouse move state updates NEVER re-render
 * the entire active page subtree passed as PullToRefresh children.
 */
const PullToRefreshIndicator: React.FC<{
  onRefresh: () => void | Promise<unknown>;
  isRefreshing: boolean;
  disabled: boolean;
  allowDesktopDrag: boolean;
}> = ({ onRefresh, isRefreshing, disabled, allowDesktopDrag }) => {
  const [pullDistance, setPullDistance] = useState(0);
  const [isTriggering, setIsTriggering] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const eligibleRef = useRef(false);
  const dragModeRef = useRef<'touch' | 'mouse' | null>(null);
  const pullRef = useRef(0);
  const onRefreshRef = useRef(onRefresh);
  const refreshingRef = useRef(isRefreshing);
  const disabledRef = useRef(disabled);
  const allowDesktopDragRef = useRef(allowDesktopDrag);

  onRefreshRef.current = onRefresh;
  refreshingRef.current = isRefreshing;
  disabledRef.current = disabled;
  allowDesktopDragRef.current = allowDesktopDrag;

  useEffect(() => {
    if (!isRefreshing && isTriggering) {
      const timer = window.setTimeout(() => {
        setIsTriggering(false);
        setPullDistance(0);
        pullRef.current = 0;
      }, 220);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isRefreshing, isTriggering]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const canStartPull = (target: EventTarget | null, isMouse: boolean): boolean => {
      if (disabledRef.current || refreshingRef.current) return false;
      if (!allowDesktopDragRef.current && window.innerWidth >= 768) return false;
      if (isMouse && !allowDesktopDragRef.current) return false;
      if (window.scrollY > 2) return false;
      // Short-circuit interactive controls BEFORE getComputedStyle (isScrollableAncestorScrolled) or querySelector
      if (target instanceof Element) {
        const blockedSelector = isMouse
          ? '[data-native-sheet="true"], [data-no-pull-refresh="true"], input, textarea, select, button, a, label, [contenteditable="true"], [role="button"], [role="link"]'
          : '[data-native-sheet="true"], [data-no-pull-refresh="true"], input, textarea, select, button, a, [contenteditable="true"]';
        if (target.closest(blockedSelector)) {
          return false;
        }
      }
      if (isAnyModalStackOpen()) return false;
      if (isScrollableAncestorScrolled(target)) return false;
      if (document.querySelector('[role="dialog"], [data-modal-loading="true"]')) return false;
      return true;
    };

    let mouseListenersActive = false;
    const detachMouseDragListeners = () => {
      if (!mouseListenersActive) return;
      mouseListenersActive = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mouseleave', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
    };

    const resetDrag = () => {
      eligibleRef.current = false;
      dragModeRef.current = null;
      startYRef.current = null;
      startXRef.current = null;
      detachMouseDragListeners();
    };

    const updatePull = (clientX: number, clientY: number, preventDefault?: () => void) => {
      if (!eligibleRef.current || startYRef.current === null || startXRef.current === null) return;
      if (window.scrollY > 2 || refreshingRef.current) {
        resetDrag();
        if (pullRef.current !== 0) {
          pullRef.current = 0;
          setPullDistance(0);
        }
        return;
      }
      const dy = clientY - startYRef.current;
      const dx = Math.abs(clientX - startXRef.current);

      if (dx > Math.abs(dy) && pullRef.current === 0) {
        resetDrag();
        return;
      }

      if (dy > 8) {
        if (preventDefault) preventDefault();
        const damped = Math.min(MAX_PULL_PX, Math.round((dy - 8) * 0.52));
        if (damped !== pullRef.current) {
          pullRef.current = damped;
          setPullDistance(damped);
        }
      } else if (pullRef.current !== 0) {
        pullRef.current = 0;
        setPullDistance(0);
      }
    };

    const finishPull = () => {
      if (!eligibleRef.current) {
        resetDrag();
        return;
      }
      resetDrag();

      if (pullRef.current >= TRIGGER_THRESHOLD_PX && !refreshingRef.current) {
        setIsTriggering(true);
        pullRef.current = 56;
        setPullDistance(56);
        try {
          const result = onRefreshRef.current();
          if (result && typeof (result as Promise<unknown>).finally === 'function') {
            void (result as Promise<unknown>).finally(() => {
              window.setTimeout(() => {
                setIsTriggering(false);
                setPullDistance(0);
                pullRef.current = 0;
              }, 200);
            });
          } else {
            window.setTimeout(() => {
              setIsTriggering(false);
              setPullDistance(0);
              pullRef.current = 0;
            }, 700);
          }
        } catch {
          setIsTriggering(false);
          setPullDistance(0);
          pullRef.current = 0;
        }
      } else if (pullRef.current !== 0) {
        pullRef.current = 0;
        setPullDistance(0);
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !canStartPull(e.target, false)) {
        resetDrag();
        return;
      }
      eligibleRef.current = true;
      dragModeRef.current = 'touch';
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (dragModeRef.current !== 'touch' || e.touches.length !== 1) return;
      updatePull(e.touches[0].clientX, e.touches[0].clientY);
    };

    const handleTouchEnd = () => {
      if (dragModeRef.current !== 'touch') return;
      finishPull();
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (dragModeRef.current !== 'mouse') return;
      if ((e.buttons & 1) === 0) {
        finishPull();
        return;
      }
      updatePull(e.clientX, e.clientY, () => {
        e.preventDefault();
        window.getSelection()?.removeAllRanges();
      });
    };

    const handleMouseUp = () => {
      if (dragModeRef.current !== 'mouse') return;
      finishPull();
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || !canStartPull(e.target, true)) {
        if (dragModeRef.current === 'mouse') resetDrag();
        return;
      }
      eligibleRef.current = true;
      dragModeRef.current = 'mouse';
      startYRef.current = e.clientY;
      startXRef.current = e.clientX;
      if (!mouseListenersActive) {
        mouseListenersActive = true;
        window.addEventListener('mousemove', handleMouseMove, { passive: false });
        window.addEventListener('mouseup', handleMouseUp, { passive: true });
        window.addEventListener('mouseleave', handleMouseUp, { passive: true });
        window.addEventListener('blur', handleMouseUp);
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    window.addEventListener('mousedown', handleMouseDown, { passive: true });

    return () => {
      detachMouseDragListeners();
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, []);

  const showIndicator = pullDistance > 6 || isTriggering;
  if (!showIndicator) return null;

  const progress = Math.min(1, pullDistance / TRIGGER_THRESHOLD_PX);
  const spinning = isTriggering || isRefreshing;

  return (
    <div
      aria-hidden="true"
      className={`${allowDesktopDrag ? '' : 'md:hidden '}print:hidden fixed left-1/2 top-0 z-40 pointer-events-none flex items-center justify-center transition-transform duration-150 ease-out`}
      style={{
        transform: `translate(-50%, calc(env(safe-area-inset-top, 0px) + ${Math.max(12, pullDistance)}px)) scale(${0.75 + progress * 0.25})`,
        opacity: spinning ? 1 : Math.min(1, progress * 1.15),
      }}
    >
      <div className="w-10 h-10 rounded-full bg-white shadow-[0_6px_20px_rgba(31,31,31,0.16)] border border-[#E5E5EA] flex items-center justify-center">
        <svg
          className={`w-5 h-5 text-[#E05A4F] ${spinning ? 'animate-spin' : ''}`}
          viewBox="0 0 24 24"
          fill="none"
          style={
            !spinning
              ? { transform: `rotate(${Math.round(progress * 270 - 90)}deg)` }
              : undefined
          }
        >
          <circle cx="12" cy="12" r="8.5" stroke="#FDECEB" strokeWidth="2.6" />
          <circle
            cx="12"
            cy="12"
            r="8.5"
            stroke="#E05A4F"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeDasharray="53.4"
            strokeDashoffset={
              spinning ? 16 : Math.max(10, Math.round(53.4 * (1 - progress * 0.82)))
            }
          />
        </svg>
      </div>
    </div>
  );
};

/**
 * Native APK & EXE Pull-to-Refresh wrapper.
 * Supports touch pulls on mobile and mouse drag pulls on desktop EXE shells.
 * Gesture state is isolated inside PullToRefreshIndicator so children never re-render during pulls.
 */
export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  onRefresh,
  isRefreshing = false,
  disabled = false,
  allowDesktopDrag = false,
  children,
}) => (
  <>
    <PullToRefreshIndicator
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
      disabled={disabled}
      allowDesktopDrag={allowDesktopDrag}
    />
    {children}
  </>
);

export default PullToRefresh;
