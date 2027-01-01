import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Interpolates a numeric value smoothly via requestAnimationFrame (default 650ms,
 * cubic ease-out) starting cleanly from 0 on mount without a 1-frame flash,
 * and snaps immediately when prefers-reduced-motion is enabled.
 */
export function useCountUp(target: number, durationMs = 650): number {
  const safeInitial = Number.isFinite(target) ? target : 0;
  const [displayValue, setDisplayValue] = useState<number>(() =>
    typeof window === 'undefined' || prefersReducedMotion() ? safeInitial : 0
  );
  const previousRef = useRef<number>(
    typeof window === 'undefined' || prefersReducedMotion() ? safeInitial : 0
  );

  useEffect(() => {
    const safeTarget = Number.isFinite(target) ? target : 0;

    if (
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function' ||
      prefersReducedMotion()
    ) {
      previousRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const startValue = previousRef.current;
    const delta = safeTarget - startValue;

    if (Math.abs(delta) < 0.001 || durationMs <= 0) {
      previousRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    let frameId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = startValue + delta * eased;
      setDisplayValue(next);

      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      } else {
        previousRef.current = safeTarget;
        setDisplayValue(safeTarget);
      }
    };

    frameId = window.requestAnimationFrame(step);

    return () => {
      if (frameId) {
        window.cancelAnimationFrame(frameId);
      }
      previousRef.current = safeTarget;
    };
  }, [target, durationMs]);

  return displayValue;
}
