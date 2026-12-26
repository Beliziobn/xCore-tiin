import React, { useState, useCallback, useRef } from 'react';
import { SigreIcon } from './SigreIcon';

/* ==========================================================================
   SIGRE VALIDATED FIELD SYSTEM (8-Token Closed Palette)
   Tokens: #FFFFFF, #FBFBFD, #F2F2F7, #E8E8ED, #232529, #383B42, #6E6E73, #f75142
   - Marcação discreta de obrigatórios (* em #f75142 apenas no rótulo)
   - Validação em onBlur (zero erros prematuros) + onChange após touched/submit
   - Feedback inline: ring-2 ring-[#f75142]/40 + ícone error / check_circle (#6E6E73)
   ========================================================================== */

export const VF_BASE_INPUT =
  'w-full h-11 px-3.5 rounded-[14px] text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 border-0 focus:outline-none transition';

export function validatedInputClass(
  state: 'idle' | 'invalid' | 'valid' = 'idle',
  extra: string = ''
): string {
  const tone =
    state === 'invalid'
      ? 'bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/40 focus:bg-white focus:ring-2 focus:ring-[#f75142]/60 pr-10'
      : state === 'valid'
      ? 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06] pr-10'
      : 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06]';
  return `${VF_BASE_INPUT} ${tone} ${extra}`.trim();
}

export function validatedTextareaClass(
  state: 'idle' | 'invalid' | 'valid' = 'idle',
  extra: string = ''
): string {
  const tone =
    state === 'invalid'
      ? 'bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/40 focus:bg-white focus:ring-2 focus:ring-[#f75142]/60 pr-10'
      : 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06]';
  return `w-full px-3.5 py-2.5 rounded-[14px] text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 border-0 focus:outline-none transition resize-none ${tone} ${extra}`.trim();
}

export function validatedSelectClass(
  state: 'idle' | 'invalid' | 'valid' = 'idle',
  extra: string = ''
): string {
  const tone =
    state === 'invalid'
      ? 'bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/40 focus:bg-white focus:ring-2 focus:ring-[#f75142]/60'
      : 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06]';
  return `no-soft-select appearance-none cursor-pointer w-full h-11 pl-3.5 pr-10 rounded-[14px] text-[14px] text-[#232529] border-0 focus:outline-none transition ${tone} ${extra}`.trim();
}

/**
 * Formatação automática de telefone angolano (923 579 198 ou +244 923 579 198)
 */
export function formatAngolaPhoneDisplay(raw?: string | null, withPrefix = false): string {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return String(raw).trim();
  let local = digits;
  if (local.startsWith('244') && local.length >= 12) {
    local = local.slice(3);
  }
  if (local.length === 9 && local.startsWith('9')) {
    const grouped = `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6, 9)}`;
    return withPrefix ? `+244 ${grouped}` : grouped;
  }
  return String(raw).trim();
}

/**
 * Formata data ISO para DD/MM/YYYY às HH:mm (sem segundos)
 */
export function formatDateTimeNoSeconds(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
    if (m) {
      return m[4] ? `${m[3]}/${m[2]}/${m[1]} às ${m[4]}:${m[5]}` : `${m[3]}/${m[2]}/${m[1]}`;
    }
    return String(raw);
  }
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
}

export interface ValidatedFieldProps {
  label: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  valid?: boolean;
  hint?: string;
  isSelect?: boolean;
  isDatePicker?: boolean;
  hasCustomChevron?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const ValidatedField: React.FC<ValidatedFieldProps> = ({
  label,
  htmlFor,
  required = false,
  error,
  valid = false,
  hint,
  isSelect = false,
  isDatePicker = false,
  hasCustomChevron = false,
  className = '',
  children,
}) => {
  const hasError = Boolean(error);
  const showValid = !hasError && valid;
  const suppressTrailingOverlay = isSelect || isDatePicker || hasCustomChevron;

  return (
    <div className={className}>
      <label
        htmlFor={htmlFor}
        className="block text-[13px] font-medium text-[#383B42] mb-1.5 leading-snug"
      >
        {label}
        {required && (
          <span
            aria-hidden="true"
            className="text-[#f75142] text-xs font-semibold ml-0.5"
          >
            *
          </span>
        )}
      </label>

      <div className="relative">
        {children}

        {isSelect && !hasCustomChevron && (
          <SigreIcon
            name="expand_more"
            size={18}
            hoverEffect="none"
            className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 ${
              hasError ? 'text-[#f75142]' : 'text-[#6E6E73]'
            }`}
          />
        )}

        {!suppressTrailingOverlay && hasError && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#f75142] flex items-center"
          >
            <SigreIcon name="error" size={18} hoverEffect="none" />
          </span>
        )}

        {!suppressTrailingOverlay && showValid && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] flex items-center"
          >
            <SigreIcon name="check_circle" size={18} filled hoverEffect="none" />
          </span>
        )}
      </div>

      {hasError ? (
        <p role="alert" className="mt-1 text-[12px] text-[#f75142] font-medium leading-snug">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[11.5px] text-[#6E6E73] leading-snug">{hint}</p>
      ) : null}
    </div>
  );
};

export type FieldValidatorMap<K extends string = string> = Record<
  K,
  () => string | undefined
>;

export function focusFieldByKey(key: string, attrName: string = 'data-field'): void {
  if (typeof document === 'undefined') return;
  const doFocus = () => {
    const el =
      document.querySelector<HTMLElement>(`[${attrName}="${key}"]`) ||
      document.querySelector<HTMLElement>(`[name="${key}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (typeof el.focus === 'function') {
        el.focus({ preventScroll: true });
      }
    }
  };
  requestAnimationFrame(() => setTimeout(doFocus, 60));
}

export function useFormValidation<K extends string = string>() {
  const [touched, setTouched] = useState<Partial<Record<K, boolean>>>({});
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const validatorsRef = useRef<Partial<Record<K, (val?: any) => string | undefined>>>({});

  const resetValidation = useCallback(() => {
    setTouched({});
    setErrors({});
    setSubmitted(false);
  }, []);

  const setFieldError = useCallback((key: K, message?: string) => {
    setErrors((prev) => {
      if (!message) {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: message };
    });
  }, []);

  const handleBlur = useCallback((key: K, validator?: () => string | undefined) => {
    setTouched((prev) => ({ ...prev, [key]: true }));
    const fn = validator || validatorsRef.current[key];
    if (fn) {
      const msg = fn();
      setErrors((prev) => {
        if (!msg) {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return { ...prev, [key]: msg };
      });
    }
  }, []);

  const handleChangeRevalidate = useCallback(
    (key: K, validator?: () => string | undefined) => {
      if (!touched[key] && !submitted) return;
      const fn = validator || validatorsRef.current[key];
      if (!fn) return;
      const msg = fn();
      setErrors((prev) => {
        if (!msg) {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return { ...prev, [key]: msg };
      });
    },
    [touched, submitted]
  );

  const validateAll = useCallback((nextErrors: Partial<Record<K, string>>) => {
    setSubmitted(true);
    const cleaned: Partial<Record<K, string>> = {};
    const touchedNext: Partial<Record<K, boolean>> = {};
    (Object.keys(nextErrors) as K[]).forEach((k) => {
      const msg = nextErrors[k];
      if (msg) {
        cleaned[k] = msg;
        touchedNext[k] = true;
      }
    });
    setErrors(cleaned);
    setTouched((prev) => ({ ...prev, ...touchedNext }));
    const keys = Object.keys(cleaned) as K[];
    return {
      valid: keys.length === 0,
      errors: cleaned,
      firstErrorKey: keys[0] || null,
      errorCount: keys.length,
    };
  }, []);

  const fieldState = useCallback(
    (key: K, hasValue: boolean): 'idle' | 'invalid' | 'valid' => {
      if (errors[key]) return 'invalid';
      if ((touched[key] || submitted) && hasValue) return 'valid';
      return 'idle';
    },
    [errors, touched, submitted]
  );

  const errorCount = Object.values(errors).filter(Boolean).length;

  return {
    touched,
    errors,
    submitted,
    errorCount,
    setErrors,
    setFieldError,
    handleBlur,
    handleChangeRevalidate,
    validateAll,
    resetValidation,
    fieldState,
    validatorsRef,
  };
}
