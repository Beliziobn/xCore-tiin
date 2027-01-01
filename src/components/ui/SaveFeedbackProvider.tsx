import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SigreIcon } from './SigreIcon';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { triggerHaptic } from '../../utils/haptics';

export type SaveToastVariant = 'success' | 'offline' | 'warning' | 'error' | 'info';

export interface SaveFeedbackPayload {
  title: string;
  description?: string;
  variant?: SaveToastVariant;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs?: number;
}

export interface SaveToastItem {
  id: number;
  variant: SaveToastVariant;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs: number;
}

const DEFAULT_LOADING_LABEL = 'A processar e proteger o registo...';
const DEFAULT_SUCCESS_TITLE = 'Alteração registada e protegida no SIGRE';
const DEFAULT_ERROR_TITLE =
  'Não foi possível concluir o envio agora — os seus dados locais permanecem seguros.';
const DEFAULT_DURATION_MS = 5000;
const UNDO_DURATION_MS = 8000;
const MAX_VISIBLE_TOASTS = 2;

export interface SaveFeedbackContextValue {
  isSaving: boolean;
  savingLabel: string;
  startSaving: (label?: string) => void;
  stopSaving: () => void;
  showFeedback: (payload: SaveFeedbackPayload) => void;
  showToast: (input: string | SaveFeedbackPayload, variant?: SaveToastVariant) => void;
  notifySuccess: (
    message?: string,
    options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
  ) => void;
  notifyError: (
    message?: string,
    options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
  ) => void;
  notifyWarning: (
    message: string,
    options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
  ) => void;
  notifyOffline: (
    message: string,
    options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
  ) => void;
  notifyInfo: (
    message: string,
    options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
  ) => void;
  runWithFeedback: <T>(
    task: () => Promise<T>,
    options?: {
      loadingLabel?: string;
      successMessage?: string | ((result: T) => string);
      errorPrefix?: string;
      isResultOk?: (result: T) => { ok: boolean; error?: string };
    }
  ) => Promise<{ ok: boolean; data?: T; error?: string }>;
}

const SaveFeedbackContext = createContext<SaveFeedbackContextValue | null>(null);

const EVENT_START = 'sigre-save-feedback-start';
const EVENT_STOP = 'sigre-save-feedback-stop';
const EVENT_TOAST = 'sigre-save-feedback-toast';

function isUndoActionLabel(label?: string): boolean {
  if (!label) return false;
  return label.trim().toLowerCase() === 'desfazer';
}

function resolveDurationMs(payload: SaveFeedbackPayload): number {
  if (isUndoActionLabel(payload.actionLabel)) {
    return typeof payload.durationMs === 'number' && payload.durationMs > UNDO_DURATION_MS
      ? payload.durationMs
      : UNDO_DURATION_MS;
  }
  if (typeof payload.durationMs === 'number' && payload.durationMs > 0) {
    return payload.durationMs;
  }
  if (payload.variant === 'error' || payload.variant === 'offline') {
    return 6500;
  }
  return DEFAULT_DURATION_MS;
}

/**
 * Imperative helpers usable outside React components (storage/sync layers & legacy callers).
 */
export function showGlobalSaveSpinner(label: string = DEFAULT_LOADING_LABEL): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT_START, { detail: { label } }));
}

export function hideGlobalSaveSpinner(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT_STOP));
}

export function showGlobalFeedback(payload: SaveFeedbackPayload): void {
  if (typeof window === 'undefined' || !payload?.title?.trim()) return;
  window.dispatchEvent(new CustomEvent(EVENT_TOAST, { detail: payload }));
}

export function showGlobalSaveToast(
  variant: SaveToastVariant,
  message: string,
  options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
): void {
  if (typeof window === 'undefined' || !message?.trim()) return;
  showGlobalFeedback({
    variant,
    title: message,
    ...options,
  });
}

const VARIANT_STYLES: Record<
  SaveToastVariant,
  {
    icon: string;
    cardClass: string;
    titleClass: string;
    descClass: string;
    closeClass: string;
    iconBg: string;
    iconColor: string;
    countdownTrack: string;
    countdownColor: string;
    filled: boolean;
    isDark: boolean;
  }
> = {
  success: {
    icon: 'check_circle',
    cardClass: 'bg-[#FFFFFF] border-[#E8E8ED] text-[#1E2024]',
    titleClass: 'text-[#1E2024]',
    descClass: 'text-[#6E6E73]',
    closeClass: 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]',
    iconBg: 'bg-[#F3F5F8]',
    iconColor: 'text-[#1E2024]',
    countdownTrack: 'bg-[#F3F5F8]',
    countdownColor: 'bg-[#1E2024]',
    filled: true,
    isDark: false,
  },
  offline: {
    icon: 'cloud_off',
    cardClass: 'bg-[#1E2024] border-[#383B42] text-[#FFFFFF]',
    titleClass: 'text-[#FFFFFF]',
    descClass: 'text-[#E8E8ED]/80',
    closeClass: 'text-[#E8E8ED]/75 hover:text-[#FFFFFF] hover:bg-white/10',
    iconBg: 'bg-[#E05A4F]/15',
    iconColor: 'text-[#E05A4F]',
    countdownTrack: 'bg-white/10',
    countdownColor: 'bg-[#E05A4F]',
    filled: false,
    isDark: true,
  },
  warning: {
    icon: 'warning',
    cardClass: 'bg-[#1E2024] border-[#383B42] text-[#FFFFFF]',
    titleClass: 'text-[#FFFFFF]',
    descClass: 'text-[#E8E8ED]/80',
    closeClass: 'text-[#E8E8ED]/75 hover:text-[#FFFFFF] hover:bg-white/10',
    iconBg: 'bg-[#E05A4F]/15',
    iconColor: 'text-[#E05A4F]',
    countdownTrack: 'bg-white/10',
    countdownColor: 'bg-[#E05A4F]',
    filled: true,
    isDark: true,
  },
  error: {
    icon: 'error',
    cardClass: 'bg-[#FFFFFF] border-[#E05A4F]/40 text-[#1E2024]',
    titleClass: 'text-[#1E2024]',
    descClass: 'text-[#6E6E73]',
    closeClass: 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]',
    iconBg: 'bg-[#FDECEB]',
    iconColor: 'text-[#E05A4F]',
    countdownTrack: 'bg-[#F3F5F8]',
    countdownColor: 'bg-[#E05A4F]',
    filled: true,
    isDark: false,
  },
  info: {
    icon: 'info',
    cardClass: 'bg-[#FFFFFF] border-[#E8E8ED] text-[#1E2024]',
    titleClass: 'text-[#1E2024]',
    descClass: 'text-[#6E6E73]',
    closeClass: 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]',
    iconBg: 'bg-[#F3F5F8]',
    iconColor: 'text-[#383B42]',
    countdownTrack: 'bg-[#F3F5F8]',
    countdownColor: 'bg-[#E05A4F]',
    filled: false,
    isDark: false,
  },
};

export const SaveFeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [savingCount, setSavingCount] = useState(0);
  const [savingLabel, setSavingLabel] = useState(DEFAULT_LOADING_LABEL);
  const [loaderMounted, setLoaderMounted] = useState(false);
  const [toasts, setToasts] = useState<SaveToastItem[]>([]);
  const [busyActionIds, setBusyActionIds] = useState<Record<number, boolean>>({});
  const { isKeyboardOpen } = useVisualViewportKeyboard();
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());
  const hideDelayTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);

  const clearLoaderTimers = useCallback(() => {
    if (hideDelayTimerRef.current !== null) {
      window.clearTimeout(hideDelayTimerRef.current);
      hideDelayTimerRef.current = null;
    }
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback((id: number) => {
    const t = timersRef.current.get(id);
    if (t) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
    setBusyActionIds((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const showFeedback = useCallback(
    (payload: SaveFeedbackPayload) => {
      const cleanTitle = String(payload?.title || '').trim();
      if (!cleanTitle) return;
      const cleanDesc = payload.description ? String(payload.description).trim() : undefined;
      const variant: SaveToastVariant = payload.variant || 'info';
      const durationMs = resolveDurationMs({ ...payload, variant });
      const id = nextIdRef.current++;

      setToasts((prev) => {
        const deduped = prev.filter(
          (item) => !(item.title === cleanTitle && item.description === cleanDesc)
        );
        // Clean stacking: at most 2 simultaneous notifications
        const kept = deduped.slice(-(MAX_VISIBLE_TOASTS - 1));
        const dropped = deduped.slice(0, Math.max(0, deduped.length - (MAX_VISIBLE_TOASTS - 1)));
        dropped.forEach((d) => {
          const dt = timersRef.current.get(d.id);
          if (dt) {
            window.clearTimeout(dt);
            timersRef.current.delete(d.id);
          }
        });
        return [
          ...kept,
          {
            id,
            variant,
            title: cleanTitle,
            description: cleanDesc,
            actionLabel: payload.actionLabel?.trim() || undefined,
            onAction: payload.onAction,
            durationMs,
          },
        ];
      });

      const timerId = window.setTimeout(() => dismissToast(id), durationMs);
      timersRef.current.set(id, timerId);
    },
    [dismissToast]
  );

  const showToast = useCallback(
    (input: string | SaveFeedbackPayload, variant: SaveToastVariant = 'info') => {
      if (typeof input === 'string') {
        const clean = input.trim();
        if (!clean) return;
        // Infer semantic variant gracefully for legacy string-only callers
        const lower = clean.toLowerCase();
        const inferredVariant: SaveToastVariant =
          variant !== 'info'
            ? variant
            : lower.includes('sem ligação') || lower.includes('sem internet') || lower.includes('offline')
            ? 'offline'
            : lower.includes('erro') || lower.includes('falha') || lower.includes('não foi possível')
            ? 'error'
            : lower.includes('sucesso') ||
              lower.includes('homologad') ||
              lower.includes('sincronizad') ||
              lower.includes('guardad') ||
              lower.includes('registad') ||
              lower.includes('selad') ||
              lower.includes('confirmad') ||
              lower.includes('emitid') ||
              lower.includes('gerada') ||
              lower.includes('submetid') ||
              lower.includes('copiad')
            ? 'success'
            : 'info';
        showFeedback({ title: clean, variant: inferredVariant });
      } else {
        showFeedback(input);
      }
    },
    [showFeedback]
  );

  const startSaving = useCallback(
    (label: string = DEFAULT_LOADING_LABEL) => {
      clearLoaderTimers();
      setSavingLabel(label && label.trim() ? label.trim() : DEFAULT_LOADING_LABEL);
      setSavingCount((c) => c + 1);
      setLoaderMounted(true);
    },
    [clearLoaderTimers]
  );

  const stopSaving = useCallback(() => {
    setSavingCount((c) => {
      const next = Math.max(0, c - 1);
      if (next === 0) {
        clearLoaderTimers();
        setLoaderMounted(false);
      }
      return next;
    });
  }, [clearLoaderTimers]);

  const notifySuccess = useCallback(
    (
      message: string = DEFAULT_SUCCESS_TITLE,
      options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
    ) => showFeedback({ title: message || DEFAULT_SUCCESS_TITLE, variant: 'success', ...options }),
    [showFeedback]
  );

  const notifyError = useCallback(
    (
      message: string = DEFAULT_ERROR_TITLE,
      options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>
    ) => showFeedback({ title: message || DEFAULT_ERROR_TITLE, variant: 'error', ...options }),
    [showFeedback]
  );

  const notifyWarning = useCallback(
    (message: string, options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>) =>
      showFeedback({ title: message, variant: 'warning', ...options }),
    [showFeedback]
  );

  const notifyOffline = useCallback(
    (message: string, options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>) =>
      showFeedback({ title: message, variant: 'offline', ...options }),
    [showFeedback]
  );

  const notifyInfo = useCallback(
    (message: string, options?: Omit<SaveFeedbackPayload, 'title' | 'variant'>) =>
      showFeedback({ title: message, variant: 'info', ...options }),
    [showFeedback]
  );

  const runWithFeedback = useCallback(
    async <T,>(
      task: () => Promise<T>,
      options?: {
        loadingLabel?: string;
        successMessage?: string | ((result: T) => string);
        errorPrefix?: string;
        isResultOk?: (result: T) => { ok: boolean; error?: string };
      }
    ): Promise<{ ok: boolean; data?: T; error?: string }> => {
      startSaving(options?.loadingLabel || DEFAULT_LOADING_LABEL);
      try {
        const result = await task();
        if (options?.isResultOk) {
          const check = options.isResultOk(result);
          if (!check.ok) {
            const errMsg = check.error || options?.errorPrefix || DEFAULT_ERROR_TITLE;
            notifyError(errMsg);
            return { ok: false, data: result, error: errMsg };
          }
        }
        const okMsg =
          typeof options?.successMessage === 'function'
            ? options.successMessage(result)
            : options?.successMessage || DEFAULT_SUCCESS_TITLE;
        notifySuccess(okMsg);
        return { ok: true, data: result };
      } catch (err: any) {
        const raw = err?.message || String(err || DEFAULT_ERROR_TITLE);
        const errMsg = options?.errorPrefix ? `${options.errorPrefix}: ${raw}` : raw;
        notifyError(errMsg);
        return { ok: false, error: errMsg };
      } finally {
        stopSaving();
      }
    },
    [startSaving, stopSaving, notifySuccess, notifyError]
  );

  useEffect(() => {
    const onStart = (ev: Event) => {
      const label = (ev as CustomEvent)?.detail?.label;
      startSaving(typeof label === 'string' && label.trim() ? label : DEFAULT_LOADING_LABEL);
    };
    const onStop = () => stopSaving();
    const onToast = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail) return;
      const title = detail.title || detail.message;
      if (!title) return;
      showFeedback({
        title,
        description: detail.description,
        variant: detail.variant || 'info',
        actionLabel: detail.actionLabel,
        onAction: detail.onAction,
        durationMs: detail.durationMs,
      });
    };
    window.addEventListener(EVENT_START, onStart);
    window.addEventListener(EVENT_STOP, onStop);
    window.addEventListener(EVENT_TOAST, onToast);
    return () => {
      window.removeEventListener(EVENT_START, onStart);
      window.removeEventListener(EVENT_STOP, onStop);
      window.removeEventListener(EVENT_TOAST, onToast);
    };
  }, [startSaving, stopSaving, showFeedback]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      clearLoaderTimers();
    };
  }, [clearLoaderTimers]);

  const handleToastActionClick = async (toast: SaveToastItem) => {
    if (!toast.onAction || busyActionIds[toast.id]) return;
    triggerHaptic(isUndoActionLabel(toast.actionLabel) ? 'warning' : 'selection');
    // Pause auto-dismiss while async action executes
    const t = timersRef.current.get(toast.id);
    if (t) {
      window.clearTimeout(t);
      timersRef.current.delete(toast.id);
    }
    setBusyActionIds((prev) => ({ ...prev, [toast.id]: true }));
    try {
      await toast.onAction();
    } finally {
      dismissToast(toast.id);
    }
  };

  const isSaving = savingCount > 0;

  const contextValue = useMemo<SaveFeedbackContextValue>(
    () => ({
      isSaving,
      savingLabel,
      startSaving,
      stopSaving,
      showFeedback,
      showToast,
      notifySuccess,
      notifyError,
      notifyWarning,
      notifyOffline,
      notifyInfo,
      runWithFeedback,
    }),
    [
      isSaving,
      savingLabel,
      startSaving,
      stopSaving,
      showFeedback,
      showToast,
      notifySuccess,
      notifyError,
      notifyWarning,
      notifyOffline,
      notifyInfo,
      runWithFeedback,
    ]
  );

  return (
    <SaveFeedbackContext.Provider value={contextValue}>
      {children}

      {/* Institutional Elevated Loading Card with Visible Entity Label */}
      {loaderMounted && (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={savingLabel || DEFAULT_LOADING_LABEL}
          data-no-sheet="true"
          className="fixed inset-0 z-[10150] flex items-center justify-center bg-[var(--sigre-ink)]/14 backdrop-blur-[2px] p-4 pointer-events-auto"
        >
          <div className="w-full max-w-[360px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[20px] shadow-[var(--shadow-soft-modal)] px-5 py-4 flex items-center gap-3.5">
            <span className="w-11 h-11 rounded-full bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] inline-flex items-center justify-center shrink-0">
              <SigreIcon name="progress_activity" size={22} spinning />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold text-[var(--sigre-ink)] leading-snug break-words">
                {savingLabel || DEFAULT_LOADING_LABEL}
              </p>
              <p className="text-[12px] font-medium text-[var(--sigre-muted)] mt-0.5 leading-snug">
                A validar e proteger os dados...
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Unified Feedback & Undo Bus (Single Fixed Slot, Max 2 Stacked) */}
      {toasts.length > 0 && (
        <div
          id="sigre-feedback-toast-dock"
          aria-live="polite"
          className={`fixed ${
            isKeyboardOpen
              ? 'top-[calc(64px+env(safe-area-inset-top,0px))] left-3 right-3 md:top-auto md:left-auto md:bottom-6 md:right-6'
              : 'bottom-[calc(156px+env(safe-area-inset-bottom,0px))] left-3 right-3 md:left-auto md:bottom-6 md:right-6'
          } z-[10100] flex flex-col gap-2.5 md:w-[400px] md:max-w-[calc(100vw-3rem)] pointer-events-none transition-all duration-200`}
        >
          {toasts.map((toast) => {
            const style = VARIANT_STYLES[toast.variant] || VARIANT_STYLES.info;
            const isError = toast.variant === 'error';
            const isUndo = isUndoActionLabel(toast.actionLabel);
            const isActionBusy = Boolean(busyActionIds[toast.id]);

            return (
              <div
                key={toast.id}
                role={isError ? 'alert' : 'status'}
                aria-atomic="true"
                className={`pointer-events-auto relative overflow-hidden border rounded-[20px] shadow-[var(--shadow-soft-modal)] transition-all duration-150 ${style.cardClass}`}
              >
                <div className="flex items-start gap-3 px-4 py-3.5">
                  <span
                    className={`w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0 ${style.iconBg} ${style.iconColor}`}
                  >
                    <SigreIcon name={style.icon} size={19} filled={style.filled} />
                  </span>

                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className={`text-[13.5px] leading-snug font-semibold break-words ${style.titleClass}`}>
                      {toast.title}
                    </p>
                    {toast.description && (
                      <p className={`text-[12px] leading-snug mt-0.5 break-words ${style.descClass}`}>
                        {toast.description}
                      </p>
                    )}

                    {toast.actionLabel && toast.onAction && (
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isActionBusy}
                          onClick={() => void handleToastActionClick(toast)}
                          className={`inline-flex items-center gap-1.5 min-h-[32px] px-3.5 rounded-full text-[12px] font-semibold transition-all duration-150 active:scale-[0.97] cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                            isUndo
                              ? 'bg-[#E05A4F] text-white hover:bg-[#C94237]'
                              : style.isDark
                                ? 'bg-white/15 text-white hover:bg-white/25'
                                : 'bg-[#F3F5F8] text-[#1E2024] hover:bg-[#E8E8ED]'
                          }`}
                        >
                          {isActionBusy ? (
                            <SigreIcon name="progress_activity" size={14} spinning />
                          ) : isUndo ? (
                            <SigreIcon name="undo" size={15} />
                          ) : null}
                          <span>{toast.actionLabel}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      dismissToast(toast.id);
                    }}
                    className={`w-8 h-8 -mr-1 -mt-0.5 rounded-full inline-flex items-center justify-center transition-all duration-150 active:scale-[0.97] cursor-pointer shrink-0 ${style.closeClass}`}
                    aria-label="Fechar notificação"
                  >
                    <SigreIcon name="close" size={16} />
                  </button>
                </div>

                {/* Discrete safety countdown bar (always highlighted for Undo 8s window) */}
                {(isUndo || toast.actionLabel) && !isActionBusy && (
                  <div className={`h-[3px] w-full overflow-hidden ${style.countdownTrack}`} aria-hidden="true">
                    <div
                      className={`h-full w-full sigre-toast-countdown-bar ${
                        isUndo ? 'bg-[#E05A4F]' : style.countdownColor
                      }`}
                      style={{ animationDuration: `${toast.durationMs}ms` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SaveFeedbackContext.Provider>
  );
};

export function useSaveFeedback(): SaveFeedbackContextValue {
  const ctx = useContext(SaveFeedbackContext);
  if (ctx) return ctx;
  // Safe fallback if a component renders outside provider (tests/stories)
  return {
    isSaving: false,
    savingLabel: DEFAULT_LOADING_LABEL,
    startSaving: (label) => showGlobalSaveSpinner(label),
    stopSaving: () => hideGlobalSaveSpinner(),
    showFeedback: (payload) => showGlobalFeedback(payload),
    showToast: (input, variant = 'info') =>
      typeof input === 'string'
        ? showGlobalSaveToast(variant, input)
        : showGlobalFeedback(input),
    notifySuccess: (msg = DEFAULT_SUCCESS_TITLE, options) =>
      showGlobalSaveToast('success', msg, options),
    notifyError: (msg = DEFAULT_ERROR_TITLE, options) =>
      showGlobalSaveToast('error', msg, options),
    notifyWarning: (msg, options) => showGlobalSaveToast('warning', msg, options),
    notifyOffline: (msg, options) => showGlobalSaveToast('offline', msg, options),
    notifyInfo: (msg, options) => showGlobalSaveToast('info', msg, options),
    runWithFeedback: async (task, options) => {
      showGlobalSaveSpinner(options?.loadingLabel || DEFAULT_LOADING_LABEL);
      try {
        const result = await task();
        if (options?.isResultOk) {
          const check = options.isResultOk(result);
          if (!check.ok) {
            const errMsg = check.error || options?.errorPrefix || DEFAULT_ERROR_TITLE;
            showGlobalSaveToast('error', errMsg);
            return { ok: false, data: result, error: errMsg };
          }
        }
        const okMsg =
          typeof options?.successMessage === 'function'
            ? options.successMessage(result)
            : options?.successMessage || DEFAULT_SUCCESS_TITLE;
        showGlobalSaveToast('success', okMsg);
        return { ok: true, data: result };
      } catch (err: any) {
        const errMsg = err?.message || String(err || DEFAULT_ERROR_TITLE);
        showGlobalSaveToast('error', errMsg);
        return { ok: false, error: errMsg };
      } finally {
        hideGlobalSaveSpinner();
      }
    },
  };
}
