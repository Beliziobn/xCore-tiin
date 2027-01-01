import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { SigreIcon } from '../ui/SigreIcon';

export interface NativeSnackbarProps {
  isOpen: boolean;
  message: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  onClose?: () => void;
  /** Auto-dismiss delay in ms. Set to 0 or null to keep open until dismissed. Defaults to 4000ms. */
  duration?: number | null;
  zIndexClass?: string;
  className?: string;
}

export const NativeSnackbar: React.FC<NativeSnackbarProps> = ({
  isOpen,
  message,
  actionLabel,
  onAction,
  onClose,
  duration = 4000,
  zIndexClass = 'z-[160]',
  className = '',
}) => {
  useEffect(() => {
    if (!isOpen || !duration || duration <= 0 || !onClose) return;
    const timer = window.setTimeout(() => {
      onClose();
    }, duration);
    return () => window.clearTimeout(timer);
  }, [isOpen, duration, onClose]);

  if (!isOpen) return null;

  const snackbarNode = (
    <div
      data-native-sheet="true"
      data-no-sheet="true"
      role="status"
      aria-live="polite"
      className={`fixed left-4 right-4 md:left-auto md:right-6 bottom-[calc(84px+env(safe-area-inset-bottom,0px))] md:bottom-6 ${zIndexClass} flex justify-center md:justify-end pointer-events-none`}
    >
      <div
        className={`pointer-events-auto w-full md:w-auto md:min-w-[320px] md:max-w-md min-h-[48px] px-4 py-3 rounded-[10px] bg-[var(--md-ink-primary,#1F1F1F)] text-white shadow-[0_8px_24px_rgba(0,0,0,0.24)] flex items-center justify-between gap-3 ${className}`.trim()}
      >
        <div className="min-w-0 flex-1 text-[14px] font-normal leading-snug text-white">
          {message}
        </div>

        <div className="shrink-0 flex items-center gap-1.5">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={() => {
                onAction();
                onClose?.();
              }}
              className="px-2.5 py-1.5 rounded-[6px] text-[13.5px] font-semibold text-[#FDECEB] hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              {actionLabel}
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Dispensar notificação"
              className="w-8 h-8 rounded-full text-white/75 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
            >
              <SigreIcon name="close" size={18} hoverEffect="none" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(snackbarNode, document.body);
  }
  return snackbarNode;
};

export default NativeSnackbar;
