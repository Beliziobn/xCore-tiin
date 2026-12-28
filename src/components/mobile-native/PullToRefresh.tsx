import React, { useEffect, useRef, useState } from 'react';
import { isAnyModalStackOpen } from '../../utils/modalStack';

export interface PullToRefreshProps {
  onRefresh: () => void | Promise<unknown>;
  isRefreshing?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}

const TRIGGER_THRESHOLD_PX = 68;
const MAX_PULL_PX = 108;

/**
 * Isolated indicator component so touchmove state updates NEVER re-render
 * the entire active page subtree passed as PullToRefresh children.
 */
const PullToRefreshIndicator: React.FC<{
  onRefresh: () => void | Promise<unknown>;
  isRefreshing: boolean;
  disabled: boolean;
}> = ({ onRefresh, isRefreshing, disabled }) => {
  const [pullDistance, setPullDistance] = useState(0);
  const [isTriggering, setIsTriggering] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const eligibleRef = useRef(false);
  const pullRef = useRef(0);
  const onRefreshRef = useRef(onRefresh);
  const refreshingRef = useRef(isRefreshing);
  const disabledRef = useRef(disabled);

  onRefreshRef.current = onRefresh;
  refreshingRef.current = isRefreshing;
  disabledRef.current = disabled;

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

    const canStartPull = (target: EventTarget | null): boolean => {
      if (disabledRef.current || refreshingRef.current) return false;
      if (window.innerWidth >= 768) return false;
      if (window.scrollY > 2) return false;
      if (isAnyModalStackOpen()) return false;
      if (document.querySelector('[role="dialog"], [data-modal-loading="true"]')) return false;
      if (target instanceof Element) {
        if (target.closest('[data-native-sheet="true"], [data-no-pull-refresh="true"], input, textarea, select')) {
          return false;
        }
      }
      return true;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !canStartPull(e.target)) {
        eligibleRef.current = false;
        startYRef.current = null;
        startXRef.current = null;
        return;
      }
      eligibleRef.current = true;
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!eligibleRef.current || startYRef.current === null || startXRef.current === null) return;
      if (window.scrollY > 2 || refreshingRef.current) {
        eligibleRef.current = false;
        if (pullRef.current !== 0) {
          pullRef.current = 0;
          setPullDistance(0);
        }
        return;
      }
      const dy = e.touches[0].clientY - startYRef.current;
      const dx = Math.abs(e.touches[0].clientX - startXRef.current);

      if (dx > Math.abs(dy) && pullRef.current === 0) {
        eligibleRef.current = false;
        return;
      }

      if (dy > 8) {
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

    const handleTouchEnd = () => {
      if (!eligibleRef.current) {
        startYRef.current = null;
        startXRef.current = null;
        return;
      }
      eligibleRef.current = false;
      startYRef.current = null;
      startXRef.current = null;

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

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, []);

  const showIndicator = pullDistance > 6 || isTriggering;
  if (!showIndicator) return null;

  const progress = Math.min(1, pullDistance / TRIGGER_THRESHOLD_PX);
  const spinning = isTriggering || isRefreshing;

  return (
    <div
      aria-hidden="true"
      className="md:hidden print:hidden fixed left-1/2 top-0 z-40 pointer-events-none flex items-center justify-center transition-transform duration-150 ease-out"
      style={{
        transform: `translate(-50%, calc(env(safe-area-inset-top, 0px) + ${Math.max(12, pullDistance)}px)) scale(${0.75 + progress * 0.25})`,
        opacity: spinning ? 1 : Math.min(1, progress * 1.15),
      }}
    >
      <div className="w-10 h-10 rounded-full bg-white shadow-[0_6px_20px_rgba(31,31,31,0.16)] border border-[#E1E3E8] flex items-center justify-center">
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
 * Mobile Material Design 3 Pull-to-Refresh wrapper.
 * Gesture state is isolated inside PullToRefreshIndicator so children never re-render during pulls.
 */
export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  onRefresh,
  isRefreshing = false,
  disabled = false,
  children,
}) => (
  <>
    <PullToRefreshIndicator
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
      disabled={disabled}
    />
    {children}
  </>
);

export default PullToRefresh;
