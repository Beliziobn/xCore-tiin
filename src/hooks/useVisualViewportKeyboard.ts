import { useEffect, useRef, useState } from 'react';

export interface VisualViewportKeyboardState {
  isKeyboardOpen: boolean;
  keyboardInset: number;
  viewportHeight: number;
}

const KEYBOARD_MIN_INSET_PX = 140;

export function isTextInputElement(el: EventTarget | Element | null): boolean {
  if (!el || typeof el !== 'object') {
    return false;
  }
  const maybeEl = el as { tagName?: unknown; type?: unknown; isContentEditable?: unknown };
  const tag = typeof maybeEl.tagName === 'string' ? maybeEl.tagName.toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = typeof maybeEl.type === 'string' ? maybeEl.type.toLowerCase() : 'text';
    const nonKeyboardTypes = new Set([
      'checkbox',
      'radio',
      'button',
      'submit',
      'reset',
      'range',
      'file',
      'color',
      'hidden',
    ]);
    return !nonKeyboardTypes.has(type);
  }
  return Boolean(maybeEl.isContentEditable);
}

export function readViewportMetrics(hasFocusedInput: boolean): VisualViewportKeyboardState {
  if (typeof window === 'undefined') {
    return { isKeyboardOpen: false, keyboardInset: 0, viewportHeight: 0 };
  }
  const vv = window.visualViewport;
  const innerHeight = window.innerHeight || 0;
  const viewportHeight = Math.round(vv ? vv.height : innerHeight);
  const rawInset = vv
    ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))
    : 0;
  const insetIndicatesKeyboard = rawInset >= KEYBOARD_MIN_INSET_PX;
  const isCompactViewport = window.innerWidth < 1024;
  const isKeyboardOpen = insetIndicatesKeyboard || (hasFocusedInput && isCompactViewport && rawInset >= 60);

  return {
    isKeyboardOpen,
    keyboardInset: isKeyboardOpen ? rawInset : 0,
    viewportHeight,
  };
}

/**
 * Monitoriza `window.visualViewport` (resize/scroll) + foco em campos de texto
 * para adaptar UI móvel ao teclado virtual e sincronizar `--sigre-vv-height`.
 */
export function useVisualViewportKeyboard(): VisualViewportKeyboardState {
  const focusedInputRef = useRef<boolean>(false);
  const [state, setState] = useState<VisualViewportKeyboardState>(() =>
    readViewportMetrics(false)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;
    let blurTimer: number | null = null;

    const sync = () => {
      const next = readViewportMetrics(focusedInputRef.current);
      if (next.viewportHeight > 0) {
        root.style.setProperty('--sigre-vv-height', `${next.viewportHeight}px`);
      }
      setState((prev) =>
        prev.isKeyboardOpen === next.isKeyboardOpen &&
        prev.keyboardInset === next.keyboardInset &&
        prev.viewportHeight === next.viewportHeight
          ? prev
          : next
      );
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (isTextInputElement(e.target)) {
        focusedInputRef.current = true;
        sync();
      }
    };

    const handleFocusOut = () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      blurTimer = window.setTimeout(() => {
        focusedInputRef.current = isTextInputElement(document.activeElement);
        sync();
      }, 80);
    };

    focusedInputRef.current = isTextInputElement(document.activeElement);
    sync();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync, { passive: true });
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);

    return () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
    };
  }, []);

  return state;
}

export default useVisualViewportKeyboard;
