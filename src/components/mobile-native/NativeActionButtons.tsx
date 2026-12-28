import React from 'react';
import { SigreIcon } from '../ui/SigreIcon';

export type NativeActionButtonVariant = 'primary' | 'outlined' | 'tonal';

export interface NativeActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: NativeActionButtonVariant;
  icon?: string | React.ReactNode;
  busy?: boolean;
  busyLabel?: string;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<NativeActionButtonVariant, string> = {
  primary:
    'bg-[var(--md-accent-primary,#E05A4F)] text-white border border-transparent hover:brightness-95 active:brightness-90 shadow-[0_2px_8px_rgba(224,90,79,0.22)]',
  outlined:
    'bg-[var(--md-bg-base,#FFFFFF)] text-[var(--md-ink-primary,#1F1F1F)] border border-[var(--md-outline,#C4C7C5)] hover:bg-[var(--md-surface-2,#F8F9FA)] active:bg-[var(--md-surface-1,#F3F5F8)]',
  tonal:
    'bg-[var(--md-pill-active,#FDECEB)] text-[var(--md-pill-ink,#C94237)] border border-transparent hover:brightness-95 active:brightness-90',
};

export const NativeActionButton: React.FC<NativeActionButtonProps> = ({
  variant = 'primary',
  icon,
  busy = false,
  busyLabel = 'A processar...',
  fullWidth = false,
  disabled,
  type = 'button',
  className = '',
  children,
  ...rest
}) => {
  const isDisabled = Boolean(disabled || busy);

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full text-[14.5px] font-semibold leading-none whitespace-nowrap transition-all cursor-pointer active:scale-[0.98] disabled:opacity-55 disabled:cursor-not-allowed ${
        fullWidth ? 'w-full' : ''
      } ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {busy ? (
        <SigreIcon name="progress_activity" size={18} spinning hoverEffect="none" />
      ) : (
        icon &&
        (typeof icon === 'string' ? (
          <SigreIcon name={icon} size={18} hoverEffect="none" />
        ) : (
          icon
        ))
      )}
      <span>{busy ? busyLabel : children}</span>
    </button>
  );
};

export interface NativeActionButtonsProps {
  children: React.ReactNode;
  direction?: 'row' | 'column' | 'responsive';
  className?: string;
}

export const NativeActionButtons: React.FC<NativeActionButtonsProps> = ({
  children,
  direction = 'row',
  className = '',
}) => {
  const dirClass =
    direction === 'column'
      ? 'flex-col'
      : direction === 'responsive'
      ? 'flex-col-reverse sm:flex-row sm:justify-end'
      : 'flex-row items-center justify-end';

  return <div className={`flex gap-2.5 w-full ${dirClass} ${className}`.trim()}>{children}</div>;
};

export default NativeActionButton;
