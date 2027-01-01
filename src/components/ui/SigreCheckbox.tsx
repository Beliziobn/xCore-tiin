import React, { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export type SigreCheckboxVariant = 'card' | 'inline' | 'box-only';

export interface SigreCheckboxProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'onChange' | 'size'
  > {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  variant?: SigreCheckboxVariant;
  boxSize?: 'sm' | 'md';
  containerClassName?: string;
}

export const SigreCheckbox: React.FC<SigreCheckboxProps> = ({
  checked,
  onChange,
  label,
  description,
  badge,
  variant = label ? 'card' : 'box-only',
  boxSize = 'md',
  className,
  containerClassName,
  disabled = false,
  id,
  onBlur,
  ...rest
}) => {
  const autoId = useId();
  const inputId = id || `sigre-cb-${autoId}`;
  const prevCheckedRef = useRef<boolean>(checked);
  const timerRef = useRef<number | null>(null);
  const [pulsePhase, setPulsePhase] = useState<'idle' | 'checking' | 'unchecking'>('idle');
  const [pulseKey, setPulseKey] = useState(0);

  useEffect(() => {
    if (prevCheckedRef.current !== checked) {
      const nextPhase = checked ? 'checking' : 'unchecking';
      prevCheckedRef.current = checked;
      setPulsePhase(nextPhase);
      setPulseKey((k) => k + 1);

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setPulsePhase('idle');
      }, 360);
    }
  }, [checked]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    onChange(e.target.checked);
  };

  const sizePx = boxSize === 'sm' ? 'w-[18px] h-[18px] rounded-[6px]' : 'w-[21px] h-[21px] rounded-[7px]';
  const checkSvgSize = boxSize === 'sm' ? 12 : 14;

  const animatedBox = (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center select-none',
        sizePx,
        // Borda base que transiciona suavemente ao seleccionar / deseleccionar
        'border transition-[border-color,background-color,box-shadow,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
        checked
          ? 'border-[#E05A4F] bg-[#FFFFFF] shadow-[0_2px_8px_rgba(224, 90, 79,0.22)]'
          : 'border-[#232529]/22 bg-[#FFFFFF] group-hover/sigre-cb:border-[#232529]/45 group-hover/sigre-cb:bg-[#F8F9FA]',
        // Micro-reacção física ao clicar
        'group-active/sigre-cb:scale-[0.86]',
        // Foco acessível via teclado
        'peer-focus-visible:ring-[3px] peer-focus-visible:ring-[#E05A4F]/25 peer-focus-visible:border-[#E05A4F]',
        // Keyframes de bounce na entrada e recolha suave na saída
        pulsePhase === 'checking' && 'sigre-cb-pop-in',
        pulsePhase === 'unchecking' && 'sigre-cb-pop-out',
        disabled && 'opacity-55',
        boxSize === 'md' ? 'mt-0' : ''
      )}
      aria-hidden="true"
    >
      {/* Halo expansivo fluido — dispara tanto ao seleccionar como ao deseleccionar */}
      {pulsePhase !== 'idle' && (
        <span
          key={pulseKey}
          className={cn(
            'pointer-events-none absolute -inset-1 rounded-[10px]',
            pulsePhase === 'checking' ? 'sigre-cb-halo-in' : 'sigre-cb-halo-out'
          )}
        />
      )}

      {/* Preenchimento coral que cresce do centro (check) e retrai suavemente (uncheck) */}
      <span
        className={cn(
          'pointer-events-none absolute inset-[-1px] rounded-[7px] bg-[#E05A4F] transition-[transform,opacity] will-change-[transform,opacity]',
          checked
            ? 'scale-100 opacity-100 duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]'
            : 'scale-[0.38] opacity-0 duration-200 ease-[cubic-bezier(0.4,0,0.2,1)]'
        )}
      />

      {/* Traço SVG sempre montado: desenha ao marcar e recolhe fluentemente ao desmarcar */}
      <svg
        width={checkSvgSize}
        height={checkSvgSize}
        viewBox="0 0 16 16"
        fill="none"
        className={cn(
          'relative z-[1] pointer-events-none overflow-visible transition-[transform,opacity]',
          checked
            ? 'scale-100 opacity-100 duration-200 delay-[40ms] ease-[cubic-bezier(0.34,1.56,0.64,1)]'
            : 'scale-75 opacity-0 duration-150 delay-0 ease-out'
        )}
      >
        <path
          d="M3.4 8.3L6.6 11.4L12.7 4.7"
          stroke="#FFFFFF"
          strokeWidth="2.15"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            strokeDasharray: 20,
            strokeDashoffset: checked ? 0 : 20,
            transition: checked
              ? 'stroke-dashoffset 220ms cubic-bezier(0.22, 1, 0.36, 1) 45ms'
              : 'stroke-dashoffset 150ms cubic-bezier(0.4, 0, 0.2, 1) 0ms',
          }}
        />
      </svg>
    </span>
  );

  if (variant === 'box-only') {
    return (
      <span className={cn('group/sigre-cb relative inline-flex items-center justify-center', containerClassName, className)}>
        <input
          id={inputId}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={handleInputChange}
          onBlur={onBlur}
          className="peer sr-only"
          {...rest}
        />
        {animatedBox}
      </span>
    );
  }

  if (variant === 'inline') {
    return (
      <label
        htmlFor={inputId}
        className={cn(
          'group/sigre-cb inline-flex items-start gap-2.5 select-none cursor-pointer',
          disabled && 'cursor-not-allowed opacity-60',
          containerClassName,
          className
        )}
      >
        <input
          id={inputId}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={handleInputChange}
          onBlur={onBlur}
          className="peer sr-only"
          {...rest}
        />
        <span className="pt-0.5">{animatedBox}</span>
        {(label || description || badge) && (
          <span className="flex-1 min-w-0">
            <span className="flex items-center gap-2 text-[13px] font-medium leading-snug text-[#232529]">
              <span className="min-w-0">{label}</span>
              {badge}
            </span>
            {description && (
              <span className="mt-0.5 block text-[11.5px] leading-relaxed text-[#6E6E73]">
                {description}
              </span>
            )}
          </span>
        )}
      </label>
    );
  }

  // Variante 'card' (padrão para formulários e modais SIGRE)
  return (
    <label
      htmlFor={inputId}
      className={cn(
        'group/sigre-cb flex items-center gap-3 rounded-[14px] px-3.5 py-3 select-none cursor-pointer border transition-[background-color,border-color,box-shadow,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
        checked
          ? 'bg-[#E05A4F]/[0.045] border-[#E05A4F]/28 shadow-[0_2px_10px_rgba(224, 90, 79,0.08)]'
          : 'bg-[#F3F5F8]/75 border-transparent hover:bg-[#E8E8ED]/70 hover:border-[#232529]/10',
        disabled && 'cursor-not-allowed opacity-60 pointer-events-none',
        containerClassName,
        className
      )}
    >
      <input
        id={inputId}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={handleInputChange}
        onBlur={onBlur}
        className="peer sr-only"
        {...rest}
      />
      {animatedBox}
      {(label || description || badge) && (
        <span className="flex-1 min-w-0">
          <span className="flex items-center justify-between gap-2">
            <span
              className={cn(
                'text-[13px] leading-snug transition-colors duration-150',
                checked ? 'font-semibold text-[#232529]' : 'font-medium text-[#383B42]'
              )}
            >
              {label}
            </span>
            {badge}
          </span>
          {description && (
            <span className="mt-0.5 block text-[11.5px] leading-snug text-[#6E6E73]">
              {description}
            </span>
          )}
        </span>
      )}
    </label>
  );
};

SigreCheckbox.displayName = 'SigreCheckbox';
