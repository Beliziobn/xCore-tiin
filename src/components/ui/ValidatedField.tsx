import React, { useState, useCallback, useRef } from 'react';
import { SigreIcon } from './SigreIcon';
import { useAppEnvironment } from '../../utils/appEnvironment';
import { normalizeAngolaPhoneInput } from '../../utils/smartFieldHelpers';

/* ==========================================================================
   SIGRE VALIDATED FIELD SYSTEM
   - Web Site (isNativeAppShell === false): fundo #F2F2F7 border-0 rounded-[14px] text-[14px],
     foco ring-[#232529]/[0.06], erro #f75142.
   - Native App (.apk / .exe — isNativeAppShell === true): MD3 Outlined (#FFFFFF, borda #C4C7C5,
     foco #E05A4F, 16px no mobile).
   ========================================================================== */

function resolveNativeFieldMode(explicitOverride?: boolean): boolean {
  if (typeof explicitOverride === 'boolean') return explicitOverride;
  if (typeof document !== 'undefined') {
    if (document.documentElement.classList.contains('sigre-native-app')) return true;
    if (document.documentElement.classList.contains('sigre-web-site')) return false;
  }
  return false;
}

export const VF_BASE_INPUT =
  'w-full h-11 px-3.5 rounded-[14px] text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 border-0 focus:outline-none transition';

export const VF_BASE_INPUT_NATIVE =
  'w-full h-11 max-md:min-h-[48px] max-md:h-auto max-md:py-2.5 px-3.5 rounded-[14px] max-md:rounded-[10px] text-[14px] max-md:text-[16px] text-[#232529] max-md:text-[#1F1F1F] placeholder:text-[#6E6E73]/70 border-0 focus:outline-none transition';

export function validatedInputClass(
  state: 'idle' | 'invalid' | 'valid' = 'idle',
  extra: string = '',
  isNativeAppShell?: boolean
): string {
  const isNative = resolveNativeFieldMode(isNativeAppShell);
  if (!isNative) {
    const tone =
      state === 'invalid'
        ? 'bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/45 focus:bg-white focus:ring-2 focus:ring-[#f75142]/60 pr-10'
        : state === 'valid'
        ? 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06] pr-10'
        : 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06]';
    return `${VF_BASE_INPUT} ${tone} ${extra}`.trim();
  }
  const tone =
    state === 'invalid'
      ? 'bg-[#E05A4F]/[0.04] ring-2 ring-[#E05A4F]/40 focus:bg-white focus:ring-2 focus:ring-[#E05A4F]/60 max-md:border-2 max-md:border-[#E05A4F] max-md:ring-0 max-md:focus:ring-0 max-md:focus:border-[#E05A4F] pr-10'
      : state === 'valid'
      ? 'bg-[#F3F5F8] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06] max-md:bg-[#FFFFFF] max-md:border max-md:border-[#C4C7C5] max-md:focus:border-2 max-md:focus:border-[#E05A4F] max-md:focus:ring-0 pr-10'
      : 'bg-[#F3F5F8] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06] max-md:bg-[#FFFFFF] max-md:border max-md:border-[#C4C7C5] max-md:focus:border-2 max-md:focus:border-[#E05A4F] max-md:focus:ring-0';
  return `${VF_BASE_INPUT_NATIVE} ${tone} ${extra}`.trim();
}

export function validatedTextareaClass(
  state: 'idle' | 'invalid' | 'valid' = 'idle',
  extra: string = '',
  isNativeAppShell?: boolean
): string {
  const isNative = resolveNativeFieldMode(isNativeAppShell);
  if (!isNative) {
    const tone =
      state === 'invalid'
        ? 'bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/45 focus:bg-white focus:ring-2 focus:ring-[#f75142]/60 pr-10'
        : 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06]';
    return `w-full px-3.5 py-2.5 rounded-[14px] text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 border-0 focus:outline-none transition resize-none ${tone} ${extra}`.trim();
  }
  const tone =
    state === 'invalid'
      ? 'bg-[#E05A4F]/[0.04] ring-2 ring-[#E05A4F]/40 focus:bg-white focus:ring-2 focus:ring-[#E05A4F]/60 max-md:border-2 max-md:border-[#E05A4F] max-md:ring-0 max-md:focus:ring-0 max-md:focus:border-[#E05A4F] pr-10'
      : 'bg-[#F3F5F8] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06] max-md:bg-[#FFFFFF] max-md:border max-md:border-[#C4C7C5] max-md:focus:border-2 max-md:focus:border-[#E05A4F] max-md:focus:ring-0';
  return `w-full px-3.5 py-2.5 max-md:min-h-[96px] rounded-[14px] max-md:rounded-[10px] text-[14px] max-md:text-[16px] text-[#232529] max-md:text-[#1F1F1F] placeholder:text-[#6E6E73]/70 border-0 focus:outline-none transition resize-none ${tone} ${extra}`.trim();
}

export function validatedSelectClass(
  state: 'idle' | 'invalid' | 'valid' = 'idle',
  extra: string = '',
  isNativeAppShell?: boolean
): string {
  const isNative = resolveNativeFieldMode(isNativeAppShell);
  if (!isNative) {
    const tone =
      state === 'invalid'
        ? 'bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/45 focus:bg-white focus:ring-2 focus:ring-[#f75142]/60'
        : 'bg-[#F2F2F7] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06]';
    return `no-soft-select appearance-none cursor-pointer w-full h-11 pl-3.5 pr-10 rounded-[14px] text-[14px] text-[#232529] border-0 focus:outline-none transition ${tone} ${extra}`.trim();
  }
  const tone =
    state === 'invalid'
      ? 'bg-[#E05A4F]/[0.04] ring-2 ring-[#E05A4F]/40 focus:bg-white focus:ring-2 focus:ring-[#E05A4F]/60 max-md:border-2 max-md:border-[#E05A4F] max-md:ring-0 max-md:focus:ring-0 max-md:focus:border-[#E05A4F]'
      : 'bg-[#F3F5F8] focus:bg-white focus:ring-4 focus:ring-[#232529]/[0.06] max-md:bg-[#FFFFFF] max-md:border max-md:border-[#C4C7C5] max-md:focus:border-2 max-md:focus:border-[#E05A4F] max-md:focus:ring-0';
  return `no-soft-select appearance-none cursor-pointer w-full h-11 max-md:min-h-[48px] max-md:h-auto max-md:py-2.5 pl-3.5 pr-10 rounded-[14px] max-md:rounded-[10px] text-[14px] max-md:text-[16px] text-[#232529] max-md:text-[#1F1F1F] border-0 focus:outline-none transition ${tone} ${extra}`.trim();
}

/**
 * Formatação automática de telefone angolano (+244 923 579 198).
 * Padroniza automaticamente 9 dígitos locais ou 12 dígitos (244...) sem "+".
 */
export function formatAngolaPhoneDisplay(raw?: string | null, withPrefix = true): string {
  if (!raw) return '';
  if (withPrefix) {
    return normalizeAngolaPhoneInput(String(raw));
  }
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return String(raw).trim();
  let local = digits;
  if (local.startsWith('244') && local.length >= 12) {
    local = local.slice(3);
  }
  if (local.length === 9 && (local.startsWith('9') || local.startsWith('2'))) {
    return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6, 9)}`;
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
  const { isNativeAppShell } = useAppEnvironment();
  const hasError = Boolean(error);
  const showValid = !hasError && valid;
  const suppressTrailingOverlay = isSelect || isDatePicker || hasCustomChevron;
  const errorColorClass = isNativeAppShell ? 'text-[#E05A4F]' : 'text-[#f75142]';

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
            className={`${errorColorClass} text-xs font-semibold ml-0.5`}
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
              hasError ? errorColorClass : 'text-[#6E6E73]'
            }`}
          />
        )}

        {!suppressTrailingOverlay && hasError && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 ${errorColorClass} flex items-center`}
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
        <p role="alert" className={`mt-1 text-[12px] ${errorColorClass} font-medium leading-snug`}>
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
