import { useId, useLayoutEffect, useRef, useState } from 'react';

interface StackEntry {
  id: string;
  closeOnEscape: boolean;
  zIndex: number;
  onClose: () => void;
}

const modalStack: StackEntry[] = [];
let globalKeydownAttached = false;
let ghostClickSuppressUntil = 0;
let ghostClickCaptureAttached = false;

function handleGlobalStackKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (modalStack.length === 0) return;

  const topEntry = modalStack[modalStack.length - 1];
  if (!topEntry) return;

  // Stop lower modal/window listeners from also dismissing background overlays
  e.preventDefault();
  e.stopImmediatePropagation();

  if (topEntry.closeOnEscape) {
    topEntry.onClose();
  }
}

function handleGhostClickCapture(e: MouseEvent) {
  if (Date.now() <= ghostClickSuppressUntil) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

function ensureGlobalStackListeners() {
  if (typeof window === 'undefined') return;
  if (!globalKeydownAttached) {
    window.addEventListener('keydown', handleGlobalStackKeyDown, true);
    globalKeydownAttached = true;
  }
  if (!ghostClickCaptureAttached) {
    window.addEventListener('click', handleGhostClickCapture, true);
    ghostClickCaptureAttached = true;
  }
}

/**
 * Prevents trailing synthetic clicks (~300ms after touch end) from triggering
 * buttons beneath a sheet closed via swipe-to-dismiss.
 */
export function suppressGhostClickAfterTouchDismiss(durationMs = 360): void {
  if (typeof window === 'undefined') return;
  ensureGlobalStackListeners();
  ghostClickSuppressUntil = Date.now() + durationMs;
}

export function resolveNumericZIndex(zIndexClass?: string, fallback = 100): number {
  if (!zIndexClass) return fallback;
  switch (zIndexClass.trim()) {
    case 'z-50':
      return 100;
    case 'z-60':
    case 'z-[60]':
      return 110;
    case 'z-[70]':
      return 120;
    case 'z-[80]':
      return 130;
    default: {
      const bracketMatch = zIndexClass.match(/z-\[(\d+)\]/);
      if (bracketMatch) {
        const parsed = Number.parseInt(bracketMatch[1], 10);
        if (Number.isFinite(parsed)) return parsed;
      }
      const simpleMatch = zIndexClass.match(/^z-(\d+)$/);
      if (simpleMatch) {
        const parsed = Number.parseInt(simpleMatch[1], 10);
        if (Number.isFinite(parsed)) return parsed;
      }
      return fallback;
    }
  }
}

function peekNextZIndex(baseZIndex: number): number {
  const topZ = modalStack.length > 0 ? modalStack[modalStack.length - 1].zIndex : 0;
  if (topZ > 0) {
    return Math.min(950, Math.max(baseZIndex, topZ + 10));
  }
  return Math.min(950, baseZIndex);
}

function pushOrUpdateStackEntry(entry: Omit<StackEntry, 'zIndex'>, baseZIndex: number): number {
  ensureGlobalStackListeners();
  const existing = modalStack.find((item) => item.id === entry.id);
  if (existing) {
    existing.onClose = entry.onClose;
    existing.closeOnEscape = entry.closeOnEscape;
    return existing.zIndex;
  }
  const assignedZ = peekNextZIndex(baseZIndex);
  modalStack.push({
    ...entry,
    zIndex: assignedZ,
  });
  return assignedZ;
}

function removeStackEntry(id: string): void {
  const idx = modalStack.findIndex((item) => item.id === id);
  if (idx >= 0) {
    modalStack.splice(idx, 1);
  }
}

/**
 * Registers an overlay in the global LIFO stack:
 * - Guarantees strictly increasing monotonic zIndex (< 950, below SaveFeedbackProvider 1110/1200)
 * - Guarantees Escape only closes the topmost overlay
 */
export function useModalStackEntry({
  isOpen,
  onClose,
  closeOnEscape = true,
  baseZIndex = 100,
}: {
  isOpen: boolean;
  onClose: () => void;
  closeOnEscape?: boolean;
  baseZIndex?: number;
}): { stackId: string; zIndex: number } {
  const stackId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closeOnEscapeRef = useRef(closeOnEscape);
  closeOnEscapeRef.current = closeOnEscape;

  const [assignedZIndex, setAssignedZIndex] = useState<number>(() => Math.min(950, baseZIndex));

  useLayoutEffect(() => {
    if (!isOpen) return;

    const z = pushOrUpdateStackEntry(
      {
        id: stackId,
        get closeOnEscape() {
          return closeOnEscapeRef.current;
        },
        onClose: () => onCloseRef.current(),
      },
      baseZIndex
    );
    setAssignedZIndex(z);

    return () => {
      removeStackEntry(stackId);
    };
  }, [isOpen, stackId, baseZIndex]);

  // Keep live callback flags synced even if baseZIndex doesn't change
  useLayoutEffect(() => {
    if (!isOpen) return;
    const existing = modalStack.find((item) => item.id === stackId);
    if (existing) {
      existing.closeOnEscape = closeOnEscape;
      existing.onClose = () => onCloseRef.current();
    }
  }, [isOpen, stackId, closeOnEscape]);

  return {
    stackId,
    zIndex: assignedZIndex,
  };
}

export const CLOSE_ALL_OVERLAYS_EVENT = 'sigre-close-all-overlays';

/**
 * Returns true if at least one overlay is currently registered in the global LIFO stack.
 */
export function isAnyModalStackOpen(): boolean {
  return modalStack.length > 0;
}

/**
 * Global exclusive modal lock: closes every registered overlay (top-to-bottom)
 * and broadcasts `sigre-close-all-overlays` so top-level app state / drawers reset cleanly.
 */
export function closeAllOverlays(exceptStackId?: string): void {
  const snapshot = [...modalStack].reverse();
  for (const entry of snapshot) {
    if (exceptStackId && entry.id === exceptStackId) continue;
    try {
      entry.onClose();
    } catch {
      // Continue closing remaining overlays even if one callback throws
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CLOSE_ALL_OVERLAYS_EVENT, {
        detail: { exceptStackId },
      })
    );
  }
}
