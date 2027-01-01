export type SigreHapticPattern = 'selection' | 'success' | 'warning' | 'seal';

const HAPTIC_PATTERNS: Record<SigreHapticPattern, number | number[]> = {
  selection: 8,
  success: [12, 30, 18],
  warning: [20, 40, 20],
  seal: [15, 25, 30],
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Dispara um micro-pulso háptico calibrado via Web Vibration API.
 * Seguro em iOS/desktop (no-op silencioso) e respeita `prefers-reduced-motion`.
 */
export function triggerHaptic(pattern: SigreHapticPattern): boolean {
  if (prefersReducedMotion()) return false;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(HAPTIC_PATTERNS[pattern]));
  } catch {
    return false;
  }
}

export { HAPTIC_PATTERNS };
