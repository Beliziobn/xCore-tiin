import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { SigreIcon } from './SigreIcon';

export type SaveToastVariant = 'success' | 'error' | 'info';

export interface SaveToastItem {
  id: number;
  variant: SaveToastVariant;
  message: string;
}

interface SaveFeedbackContextValue {
  isSaving: boolean;
  savingLabel: string;
  startSaving: (label?: string) => void;
  stopSaving: () => void;
  notifySuccess: (message?: string) => void;
  notifyError: (message: string) => void;
  notifyInfo: (message: string) => void;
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

/**
 * Imperative helpers usable outside React components (storage/sync layers).
 */
export function showGlobalSaveSpinner(label: string = 'A guardar...'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT_START, { detail: { label } }));
}

export function hideGlobalSaveSpinner(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT_STOP));
}

export function showGlobalSaveToast(variant: SaveToastVariant, message: string): void {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent(EVENT_TOAST, { detail: { variant, message } }));
}

export const SaveFeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [savingCount, setSavingCount] = useState(0);
  const [savingLabel, setSavingLabel] = useState('A guardar...');
  const [loaderMounted, setLoaderMounted] = useState(false);
  const [loaderClosing, setLoaderClosing] = useState(false);
  const [toasts, setToasts] = useState<SaveToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());
  const shownAtRef = useRef<number>(0);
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
  }, []);

  const pushToast = useCallback(
    (variant: SaveToastVariant, message: string) => {
      const cleanMsg = String(message || '').trim();
      if (!cleanMsg) return;
      const id = nextIdRef.current++;
      setToasts((prev) => {
        // Avoid duplicating the exact same toast message stacked
        const deduped = prev.filter((item) => item.message !== cleanMsg);
        return [...deduped.slice(-2), { id, variant, message: cleanMsg }];
      });
      const durationMs = variant === 'error' ? 5200 : 3200;
      const timerId = window.setTimeout(() => dismissToast(id), durationMs);
      timersRef.current.set(id, timerId);
    },
    [dismissToast]
  );

  const startSaving = useCallback(
    (label: string = 'A guardar...') => {
      clearLoaderTimers();
      setSavingLabel(label);
      setSavingCount((c) => {
        if (c === 0) {
          shownAtRef.current = performance.now();
        }
        return c + 1;
      });
      setLoaderClosing(false);
      setLoaderMounted(true);
    },
    [clearLoaderTimers]
  );

  const stopSaving = useCallback(() => {
    setSavingCount((c) => {
      const next = Math.max(0, c - 1);
      if (next === 0) {
        clearLoaderTimers();
        const elapsed = performance.now() - shownAtRef.current;
        // Minimal 50ms anti-flicker floor so real saves close immediately with zero artificial drag
        const remaining = Math.max(0, 50 - elapsed);
        hideDelayTimerRef.current = window.setTimeout(() => {
          hideDelayTimerRef.current = null;
          setLoaderClosing(true);
          unmountTimerRef.current = window.setTimeout(() => {
            unmountTimerRef.current = null;
            setLoaderMounted(false);
            setLoaderClosing(false);
          }, 50);
        }, remaining);
      }
      return next;
    });
  }, [clearLoaderTimers]);

  const notifySuccess = useCallback(
    (message: string = 'Guardado com sucesso') => pushToast('success', message),
    [pushToast]
  );

  const notifyError = useCallback(
    (message: string) => pushToast('error', message || 'Não foi possível guardar as alterações.'),
    [pushToast]
  );

  const notifyInfo = useCallback(
    (message: string) => pushToast('info', message),
    [pushToast]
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
      startSaving(options?.loadingLabel || 'A guardar...');
      try {
        const result = await task();
        if (options?.isResultOk) {
          const check = options.isResultOk(result);
          if (!check.ok) {
            const errMsg = check.error || options?.errorPrefix || 'Erro ao confirmar gravação no servidor.';
            notifyError(errMsg);
            return { ok: false, data: result, error: errMsg };
          }
        }
        const okMsg =
          typeof options?.successMessage === 'function'
            ? options.successMessage(result)
            : options?.successMessage || 'Guardado com sucesso';
        notifySuccess(okMsg);
        return { ok: true, data: result };
      } catch (err: any) {
        const raw = err?.message || String(err || 'Erro inesperado ao guardar.');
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
      startSaving(typeof label === 'string' && label.trim() ? label : 'A guardar...');
    };
    const onStop = () => stopSaving();
    const onToast = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail || !detail.message) return;
      pushToast(detail.variant || 'info', detail.message);
    };
    window.addEventListener(EVENT_START, onStart);
    window.addEventListener(EVENT_STOP, onStop);
    window.addEventListener(EVENT_TOAST, onToast);
    return () => {
      window.removeEventListener(EVENT_START, onStart);
      window.removeEventListener(EVENT_STOP, onStop);
      window.removeEventListener(EVENT_TOAST, onToast);
    };
  }, [startSaving, stopSaving, pushToast]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      clearLoaderTimers();
    };
  }, [clearLoaderTimers]);

  const isSaving = savingCount > 0;

  return (
    <SaveFeedbackContext.Provider
      value={{
        isSaving,
        savingLabel,
        startSaving,
        stopSaving,
        notifySuccess,
        notifyError,
        notifyInfo,
        runWithFeedback,
      }}
    >
      {children}

      {/* Minimal frameless centered single-line spinner (zero white card, zero inner pulse) */}
      {loaderMounted && (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={savingLabel || 'A guardar'}
          data-no-sheet="true"
          className={`fixed inset-0 z-[1200] flex items-center justify-center bg-transparent ${
            loaderClosing ? 'sigre-save-overlay-exit pointer-events-none' : 'sigre-save-overlay-enter'
          }`}
        >
          <svg
            viewBox="0 0 64 64"
            width="60"
            height="60"
            aria-hidden="true"
            className="w-[60px] h-[60px] sigre-orbit-cw overflow-visible"
          >
            <circle
              cx="32"
              cy="32"
              r="26"
              fill="none"
              stroke="#E05A4F"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeDasharray="112 220"
            />
          </svg>
        </div>
      )}

      {/* Global confirmation & error toasts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] left-4 right-4 md:left-auto md:bottom-6 md:right-6 z-[1110] flex flex-col gap-2.5 md:max-w-[380px] pointer-events-none"
        >
          {toasts.map((toast) => {
            const isSuccess = toast.variant === 'success';
            const isError = toast.variant === 'error';
            return (
              <div
                key={toast.id}
                role={isError ? 'alert' : 'status'}
                className="pointer-events-auto flex items-start gap-2.5 px-4 py-3 bg-white/95 backdrop-blur-sm rounded-[18px] shadow-sm border border-[#E1E3E8] text-[#1F1F1F] transition-all duration-200"
              >
                <span
                  className={`mt-0.5 shrink-0 ${
                    isError ? 'text-[#E05A4F]' : isSuccess ? 'text-[#232529]' : 'text-[#6E6E73]'
                  }`}
                >
                  <SigreIcon
                    name={isError ? 'error' : isSuccess ? 'check_circle' : 'info'}
                    size={20}
                    filled={isSuccess || isError}
                  />
                </span>
                <p className="text-[13px] leading-snug font-medium text-[#232529] flex-1 break-words">
                  {toast.message}
                </p>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-[#6E6E73] hover:text-[#232529] p-0.5 rounded-full transition-colors cursor-pointer shrink-0"
                  aria-label="Fechar notificação"
                >
                  <SigreIcon name="close" size={16} />
                </button>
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
    savingLabel: 'A guardar...',
    startSaving: (label) => showGlobalSaveSpinner(label),
    stopSaving: () => hideGlobalSaveSpinner(),
    notifySuccess: (msg = 'Guardado com sucesso') => showGlobalSaveToast('success', msg),
    notifyError: (msg) => showGlobalSaveToast('error', msg),
    notifyInfo: (msg) => showGlobalSaveToast('info', msg),
    runWithFeedback: async (task, options) => {
      showGlobalSaveSpinner(options?.loadingLabel || 'A guardar...');
      try {
        const result = await task();
        if (options?.isResultOk) {
          const check = options.isResultOk(result);
          if (!check.ok) {
            const errMsg = check.error || options?.errorPrefix || 'Erro ao guardar.';
            showGlobalSaveToast('error', errMsg);
            return { ok: false, data: result, error: errMsg };
          }
        }
        const okMsg =
          typeof options?.successMessage === 'function'
            ? options.successMessage(result)
            : options?.successMessage || 'Guardado com sucesso';
        showGlobalSaveToast('success', okMsg);
        return { ok: true, data: result };
      } catch (err: any) {
        const errMsg = err?.message || String(err || 'Erro ao guardar.');
        showGlobalSaveToast('error', errMsg);
        return { ok: false, error: errMsg };
      } finally {
        hideGlobalSaveSpinner();
      }
    },
  };
}
