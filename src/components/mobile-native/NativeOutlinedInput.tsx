import React, { forwardRef, useId, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { useAppEnvironment } from '../../utils/appEnvironment';

export interface NativeOutlinedFieldCommonProps {
  label: string;
  error?: string;
  helperText?: string;
  required?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  showCounter?: boolean;
  maxLength?: number;
  containerClassName?: string;
  /** Compatibility attribute used by focusFieldByKey / useFormValidation */
  'data-field'?: string;
}

export interface NativeOutlinedInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'>,
    NativeOutlinedFieldCommonProps {}

export const NativeOutlinedInput = forwardRef<HTMLInputElement, NativeOutlinedInputProps>(
  (
    {
      id,
      name,
      label,
      value,
      defaultValue,
      error,
      helperText,
      required = false,
      disabled = false,
      leftIcon,
      rightIcon,
      showCounter = false,
      maxLength,
      type = 'text',
      placeholder,
      containerClassName = '',
      className = '',
      onFocus,
      onBlur,
      onChange,
      'data-field': dataField,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id || generatedId;
    const errorId = `${inputId}-error`;
    const helperId = `${inputId}-helper`;

    const [focused, setFocused] = useState(false);
    const [uncontrolledLength, setUncontrolledLength] = useState(() =>
      defaultValue !== undefined ? String(defaultValue).length : 0
    );

    const stringVal = value !== undefined && value !== null ? String(value) : undefined;
    const currentLength = stringVal !== undefined ? stringVal.length : uncontrolledLength;
    const hasValue = currentLength > 0;
    const isDateOrTimeInput =
      type === 'date' || type === 'time' || type === 'datetime-local' || type === 'month';
    const isFloating = focused || hasValue || Boolean(placeholder) || isDateOrTimeInput;
    const hasError = Boolean(error);

    const { isNativeAppShell } = useAppEnvironment();
    const borderClasses = hasError
      ? 'border-[#DC2626] ring-1 ring-[#DC2626]'
      : focused
      ? isNativeAppShell
        ? 'border-[#E05A4F] ring-1 ring-[#E05A4F]'
        : 'border-[#f75142] ring-2 ring-[#f75142]/20'
      : isNativeAppShell
      ? 'border-[#C4C7C5] hover:border-[#5F6368]'
      : 'border-[#D1D1D6] hover:border-[#8E8E93]';

    const labelColorClasses = hasError
      ? 'text-[#DC2626]'
      : focused
      ? isNativeAppShell
        ? 'text-[#E05A4F]'
        : 'text-[#f75142]'
      : isNativeAppShell
      ? 'text-[#5F6368]'
      : 'text-[#6E6E73]';

    const surfaceBg = isNativeAppShell ? 'bg-[#FFFFFF]' : 'bg-white';
    const radiusClass = isNativeAppShell ? 'rounded-[8px]' : 'rounded-[12px]';

    return (
      <div className={`w-full ${containerClassName}`.trim()}>
        <div
          className={`relative flex items-center min-h-[54px] ${radiusClass} border ${surfaceBg} transition-colors ${borderClasses} ${
            disabled ? 'opacity-60 cursor-not-allowed bg-[#F8F9FA]' : ''
          }`}
        >
          {leftIcon && (
            <span className="pl-3.5 pr-1 text-[#5F6368] flex items-center shrink-0 pointer-events-none">
              {leftIcon}
            </span>
          )}

          <div className="relative flex-1 min-w-0">
            <label
              htmlFor={inputId}
              className={`pointer-events-none absolute transition-all duration-150 ease-out origin-left max-w-[calc(100%-16px)] truncate ${
                isFloating
                  ? `-top-2.5 px-1.5 text-[12px] font-medium leading-none ${surfaceBg} ${
                      leftIcon ? '-left-6' : 'left-2.5'
                    }`
                  : `top-1/2 -translate-y-1/2 text-[16px] leading-none ${
                      leftIcon ? 'left-2' : 'left-3.5'
                    }`
              } ${labelColorClasses}`}
            >
              {label}
              {required && (
                <span aria-hidden="true" className={`${isNativeAppShell ? 'text-[#E05A4F]' : 'text-[#f75142]'} ml-0.5`}>
                  *
                </span>
              )}
            </label>

            <input
              ref={ref}
              id={inputId}
              name={name}
              data-field={dataField || name}
              data-native-outlined="true"
              type={type}
              value={value}
              defaultValue={defaultValue}
              disabled={disabled}
              required={required}
              maxLength={maxLength}
              placeholder={focused || isFloating ? placeholder : undefined}
              aria-invalid={hasError ? true : undefined}
              aria-describedby={hasError ? errorId : helperText ? helperId : undefined}
              onFocus={(e) => {
                setFocused(true);
                onFocus?.(e);
              }}
              onBlur={(e) => {
                setFocused(false);
                onBlur?.(e);
              }}
              onChange={(e) => {
                if (value === undefined) {
                  setUncontrolledLength(e.target.value.length);
                }
                onChange?.(e);
              }}
              className={`w-full h-[52px] bg-transparent text-[16px] md:text-[15px] text-[#1F1F1F] placeholder:text-[#5F6368]/70 border-0 outline-none focus:outline-none focus:ring-0 ${
                leftIcon ? 'pl-2' : 'pl-3.5'
              } ${rightIcon ? 'pr-2' : 'pr-3.5'} ${className}`.trim()}
              {...rest}
            />
          </div>

          {rightIcon && (
            <span className="pr-3.5 pl-1 text-[#5F6368] flex items-center shrink-0">
              {rightIcon}
            </span>
          )}
        </div>

        {(hasError || helperText || (showCounter && typeof maxLength === 'number')) && (
          <div className="mt-1.5 px-1 flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              {hasError ? (
                <p id={errorId} role="alert" className="text-[12px] font-medium text-[#DC2626] leading-snug">
                  {error}
                </p>
              ) : helperText ? (
                <p id={helperId} className="text-[12px] text-[var(--md-ink-secondary,#5F6368)] leading-snug">
                  {helperText}
                </p>
              ) : null}
            </div>

            {showCounter && typeof maxLength === 'number' && (
              <span className="text-[12px] text-[var(--md-ink-secondary,#5F6368)] tabular-nums shrink-0 leading-snug">
                {currentLength}/{maxLength}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

NativeOutlinedInput.displayName = 'NativeOutlinedInput';

export interface NativeOutlinedSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface NativeOutlinedSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'>,
    Omit<NativeOutlinedFieldCommonProps, 'showCounter' | 'maxLength'> {
  options?: ReadonlyArray<NativeOutlinedSelectOption>;
  placeholderOption?: string;
}

export const NativeOutlinedSelect = forwardRef<HTMLSelectElement, NativeOutlinedSelectProps>(
  (
    {
      id,
      name,
      label,
      value,
      defaultValue,
      options,
      placeholderOption,
      error,
      helperText,
      required = false,
      disabled = false,
      leftIcon,
      rightIcon,
      containerClassName = '',
      className = '',
      children,
      onFocus,
      onBlur,
      onChange,
      'data-field': dataField,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const selectId = id || generatedId;
    const errorId = `${selectId}-error`;
    const helperId = `${selectId}-helper`;

    const [focused, setFocused] = useState(false);
    const hasError = Boolean(error);

    const safeOptions = Array.isArray(options) ? options : [];

    const { isNativeAppShell } = useAppEnvironment();
    const borderClasses = hasError
      ? 'border-[#DC2626] ring-1 ring-[#DC2626]'
      : focused
      ? isNativeAppShell
        ? 'border-[#E05A4F] ring-1 ring-[#E05A4F]'
        : 'border-[#f75142] ring-2 ring-[#f75142]/20'
      : isNativeAppShell
      ? 'border-[#C4C7C5] hover:border-[#5F6368]'
      : 'border-[#D1D1D6] hover:border-[#8E8E93]';

    const labelColorClasses = hasError
      ? 'text-[#DC2626]'
      : focused
      ? isNativeAppShell
        ? 'text-[#E05A4F]'
        : 'text-[#f75142]'
      : isNativeAppShell
      ? 'text-[#5F6368]'
      : 'text-[#6E6E73]';

    const surfaceBg = isNativeAppShell ? 'bg-[#FFFFFF]' : 'bg-white';
    const radiusClass = isNativeAppShell ? 'rounded-[8px]' : 'rounded-[12px]';

    return (
      <div className={`w-full ${containerClassName}`.trim()}>
        <div
          className={`relative flex items-center min-h-[54px] ${radiusClass} border ${surfaceBg} transition-colors ${borderClasses} ${
            disabled ? 'opacity-60 cursor-not-allowed bg-[#F8F9FA]' : ''
          }`}
        >
          {leftIcon && (
            <span className="pl-3.5 pr-1 text-[#5F6368] flex items-center shrink-0 pointer-events-none">
              {leftIcon}
            </span>
          )}

          <div className="relative flex-1 min-w-0">
            <label
              htmlFor={selectId}
              className={`pointer-events-none absolute -top-2.5 px-1.5 text-[12px] font-medium leading-none ${surfaceBg} max-w-[calc(100%-16px)] truncate ${
                leftIcon ? '-left-6' : 'left-2.5'
              } ${labelColorClasses}`}
            >
              {label}
              {required && (
                <span aria-hidden="true" className={`${isNativeAppShell ? 'text-[#E05A4F]' : 'text-[#f75142]'} ml-0.5`}>
                  *
                </span>
              )}
            </label>

            <select
              ref={ref}
              id={selectId}
              name={name}
              data-field={dataField || name}
              data-native-outlined="true"
              value={value}
              defaultValue={defaultValue}
              disabled={disabled}
              required={required}
              aria-invalid={hasError ? true : undefined}
              aria-describedby={hasError ? errorId : helperText ? helperId : undefined}
              onFocus={(e) => {
                setFocused(true);
                onFocus?.(e);
              }}
              onBlur={(e) => {
                setFocused(false);
                onBlur?.(e);
              }}
              onChange={onChange}
              className={`no-soft-select appearance-none cursor-pointer w-full h-[52px] bg-transparent text-[16px] md:text-[15px] text-[#1F1F1F] border-0 outline-none focus:outline-none focus:ring-0 pr-10 ${
                leftIcon ? 'pl-2' : 'pl-3.5'
              } ${className}`.trim()}
              {...rest}
            >
              {placeholderOption !== undefined && (
                <option value="">{placeholderOption}</option>
              )}
              {safeOptions.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))}
              {children}
            </select>

            <span
              aria-hidden="true"
              className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 flex items-center ${
                hasError ? 'text-[#DC2626]' : 'text-[#5F6368]'
              }`}
            >
              {rightIcon || <SigreIcon name="expand_more" size={20} hoverEffect="none" />}
            </span>
          </div>
        </div>

        {(hasError || helperText) && (
          <div className="mt-1.5 px-1">
            {hasError ? (
              <p id={errorId} role="alert" className="text-[12px] font-medium text-[#DC2626] leading-snug">
                {error}
              </p>
            ) : helperText ? (
              <p id={helperId} className="text-[12px] text-[var(--md-ink-secondary,#5F6368)] leading-snug">
                {helperText}
              </p>
            ) : null}
          </div>
        )}
      </div>
    );
  }
);

NativeOutlinedSelect.displayName = 'NativeOutlinedSelect';

export interface NativeOutlinedTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    Omit<NativeOutlinedFieldCommonProps, 'rightIcon'> {}

export const NativeOutlinedTextarea = forwardRef<HTMLTextAreaElement, NativeOutlinedTextareaProps>(
  (
    {
      id,
      name,
      label,
      value,
      defaultValue,
      error,
      helperText,
      required = false,
      disabled = false,
      leftIcon,
      showCounter = false,
      maxLength,
      rows = 3,
      placeholder,
      containerClassName = '',
      className = '',
      onFocus,
      onBlur,
      onChange,
      'data-field': dataField,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const textareaId = id || generatedId;
    const errorId = `${textareaId}-error`;
    const helperId = `${textareaId}-helper`;

    const [focused, setFocused] = useState(false);
    const [uncontrolledLength, setUncontrolledLength] = useState(() =>
      defaultValue !== undefined ? String(defaultValue).length : 0
    );

    const stringVal = value !== undefined && value !== null ? String(value) : undefined;
    const currentLength = stringVal !== undefined ? stringVal.length : uncontrolledLength;
    const hasValue = currentLength > 0;
    const isFloating = focused || hasValue || Boolean(placeholder);
    const hasError = Boolean(error);

    const { isNativeAppShell } = useAppEnvironment();
    const borderClasses = hasError
      ? 'border-[#DC2626] ring-1 ring-[#DC2626]'
      : focused
      ? isNativeAppShell
        ? 'border-[#E05A4F] ring-1 ring-[#E05A4F]'
        : 'border-[#f75142] ring-2 ring-[#f75142]/20'
      : isNativeAppShell
      ? 'border-[#C4C7C5] hover:border-[#5F6368]'
      : 'border-[#D1D1D6] hover:border-[#8E8E93]';

    const labelColorClasses = hasError
      ? 'text-[#DC2626]'
      : focused
      ? isNativeAppShell
        ? 'text-[#E05A4F]'
        : 'text-[#f75142]'
      : isNativeAppShell
      ? 'text-[#5F6368]'
      : 'text-[#6E6E73]';

    const surfaceBg = isNativeAppShell ? 'bg-[#FFFFFF]' : 'bg-white';
    const radiusClass = isNativeAppShell ? 'rounded-[8px]' : 'rounded-[12px]';

    return (
      <div className={`w-full ${containerClassName}`.trim()}>
        <div
          className={`relative flex items-start ${radiusClass} border ${surfaceBg} transition-colors ${borderClasses} ${
            disabled ? 'opacity-60 cursor-not-allowed bg-[#F8F9FA]' : ''
          }`}
        >
          {leftIcon && (
            <span className="pl-3.5 pr-1 pt-3.5 text-[#5F6368] flex items-center shrink-0 pointer-events-none">
              {leftIcon}
            </span>
          )}

          <div className="relative flex-1 min-w-0">
            <label
              htmlFor={textareaId}
              className={`pointer-events-none absolute transition-all duration-150 ease-out origin-left max-w-[calc(100%-16px)] truncate ${
                isFloating
                  ? `-top-2.5 px-1.5 text-[12px] font-medium leading-none ${surfaceBg} ${
                      leftIcon ? '-left-6' : 'left-2.5'
                    }`
                  : `top-4 text-[16px] leading-none ${leftIcon ? 'left-2' : 'left-3.5'}`
              } ${labelColorClasses}`}
            >
              {label}
              {required && (
                <span aria-hidden="true" className={`${isNativeAppShell ? 'text-[#E05A4F]' : 'text-[#f75142]'} ml-0.5`}>
                  *
                </span>
              )}
            </label>

            <textarea
              ref={ref}
              id={textareaId}
              name={name}
              data-field={dataField || name}
              data-native-outlined="true"
              value={value}
              defaultValue={defaultValue}
              disabled={disabled}
              required={required}
              maxLength={maxLength}
              rows={rows}
              placeholder={focused || isFloating ? placeholder : undefined}
              aria-invalid={hasError ? true : undefined}
              aria-describedby={hasError ? errorId : helperText ? helperId : undefined}
              onFocus={(e) => {
                setFocused(true);
                onFocus?.(e);
              }}
              onBlur={(e) => {
                setFocused(false);
                onBlur?.(e);
              }}
              onChange={(e) => {
                if (value === undefined) {
                  setUncontrolledLength(e.target.value.length);
                }
                onChange?.(e);
              }}
              className={`w-full min-h-[96px] py-3.5 bg-transparent text-[16px] md:text-[15px] leading-relaxed text-[#1F1F1F] placeholder:text-[#5F6368]/70 border-0 outline-none focus:outline-none focus:ring-0 resize-y overflow-y-auto ${
                leftIcon ? 'pl-2' : 'pl-3.5'
              } pr-3.5 ${className}`.trim()}
              {...rest}
            />
          </div>
        </div>

        {(hasError || helperText || (showCounter && typeof maxLength === 'number')) && (
          <div className="mt-1.5 px-1 flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              {hasError ? (
                <p id={errorId} role="alert" className="text-[12px] font-medium text-[#DC2626] leading-snug">
                  {error}
                </p>
              ) : helperText ? (
                <p id={helperId} className="text-[12px] text-[var(--md-ink-secondary,#5F6368)] leading-snug">
                  {helperText}
                </p>
              ) : null}
            </div>

            {showCounter && typeof maxLength === 'number' && (
              <span className="text-[12px] text-[var(--md-ink-secondary,#5F6368)] tabular-nums shrink-0 leading-snug">
                {currentLength}/{maxLength}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

NativeOutlinedTextarea.displayName = 'NativeOutlinedTextarea';

export default NativeOutlinedInput;
