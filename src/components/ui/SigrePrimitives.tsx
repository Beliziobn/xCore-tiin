import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SigreIcon, type SigreIconHoverEffect } from './SigreIcon';
import { beginGuardedAction, buildSubmitFingerprint } from '../../utils/submitGuard';

let openModalScrollLockCount = 0;
let savedBodyOverflow = '';

export function acquireModalBodyScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (openModalScrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  openModalScrollLockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openModalScrollLockCount = Math.max(0, openModalScrollLockCount - 1);
    if (openModalScrollLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow;
    }
  };
}

function resolveModalZIndex(zIndexClass: string): string {
  switch (zIndexClass) {
    case 'z-50':
      return 'z-[100]';
    case 'z-60':
    case 'z-[60]':
      return 'z-[110]';
    case 'z-[70]':
      return 'z-[120]';
    case 'z-[80]':
      return 'z-[130]';
    default:
      return zIndexClass || 'z-[100]';
  }
}

/* ==========================================================================
   SIGRE SHARED UI PRIMITIVES (8-Token Closed Palette)
   Tokens:
     Canvas / Card:   #FFFFFF
     Soft Surface:    #FBFBFD
     Input / Pill:    #F2F2F7
     Hairline Border: #E8E8ED
     Ink Primary:     #232529
     Ink Secondary:   #383B42
     Ink Muted:       #6E6E73
     Brand Coral:     #f75142
   ========================================================================== */

/* --------------------------------------------------------------------------
   1. ModalShell — Light header (#FFFFFF), #232529 title, #6E6E73 subtitle,
      coral-tinted SigreIcon badge, circular #F2F2F7 close button.
      NEVER solid coral header, NEVER white text on white, NEVER dark footer.
   -------------------------------------------------------------------------- */
export type ModalShellSize = 'sm' | 'md' | 'lg' | 'xl';

const MODAL_SIZE_MAP: Record<ModalShellSize, string> = {
  sm: 'max-w-[560px]',
  md: 'max-w-[860px]',
  lg: 'max-w-[960px]',
  xl: 'max-w-[1120px]',
};

export interface ModalShellProps {
  id?: string;
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: string | React.ReactNode;
  size?: ModalShellSize;
  maxWidthClass?: string;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  bodyClassName?: string;
  zIndexClass?: string;
  closeOnBackdrop?: boolean;
  printClean?: boolean;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  id,
  isOpen,
  onClose,
  title,
  subtitle,
  icon = 'apps',
  size = 'md',
  maxWidthClass,
  headerRight,
  footer,
  children,
  bodyClassName = 'p-5 sm:p-7 overflow-y-auto flex-1',
  zIndexClass = 'z-50',
  closeOnBackdrop = true,
  printClean = false,
}) => {
  const resolvedWidth = maxWidthClass || MODAL_SIZE_MAP[size] || MODAL_SIZE_MAP.md;
  const resolvedZIndex = resolveModalZIndex(zIndexClass);
  const resolvedBodyClassName = `${bodyClassName} min-h-0 overscroll-contain${
    printClean ? ' print:overflow-visible print:p-0' : ''
  }`.trim();

  useEffect(() => {
    if (!isOpen) return;
    const releaseLock = acquireModalBodyScrollLock();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      releaseLock();
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const modalNode = (
    <div
      id={id}
      data-modal-shell="true"
      data-no-sheet="true"
      className={`fixed inset-0 ${resolvedZIndex} flex items-end sm:items-center justify-center bg-[#232529]/50 sm:p-5 overflow-hidden sigre-modal-backdrop-in${
        printClean ? ' print:static print:inset-auto print:p-0 print:bg-white print:overflow-visible' : ''
      }`}
      role="dialog"
      aria-modal="true"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        className={`relative w-full sm:w-[94vw] ${resolvedWidth} max-h-[92dvh] sm:max-h-[90dvh] bg-white rounded-t-[24px] sm:rounded-[28px] shadow-[0_24px_64px_rgba(35,37,41,0.20)] ring-1 ring-[#232529]/[0.08] flex flex-col overflow-hidden sigre-modal-panel-in${
          printClean
            ? ' print:w-full print:max-w-none print:max-h-none print:rounded-none print:ring-0 print:shadow-none print:bg-white print:overflow-visible'
            : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Pinned Light Header */}
        <div
          className={`px-5 sm:px-7 py-4 sm:py-5 bg-white border-b border-[#E8E8ED] flex items-center justify-between gap-3 sm:gap-4 shrink-0${
            printClean ? ' no-print print:hidden' : ''
          }`}
        >
          <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
              {typeof icon === 'string' ? <SigreIcon name={icon} size={22} filled /> : icon}
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] sm:text-[18px] font-bold text-[#232529] leading-snug tracking-tight truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="text-[12px] sm:text-[12.5px] text-[#6E6E73] leading-snug mt-0.5 truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela"
              className="w-9 h-9 rounded-full bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED] hover:text-[#232529] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <SigreIcon name="close" size={18} />
            </button>
          </div>
        </div>

        {/* Single Smooth Scrollable Body */}
        <div className={resolvedBodyClassName}>{children}</div>

        {/* Optional Clean Pinned Light Footer */}
        {footer && (
          <div
            className={`px-5 sm:px-7 py-3.5 sm:py-4 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-4 bg-[#FBFBFD] border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3 shrink-0${
              printClean ? ' no-print print:hidden' : ''
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};

/* --------------------------------------------------------------------------
   2. SoftCard & BentoPanel — Unified rounded-[28px] cards & rounded-[20px] sub-blocks
   -------------------------------------------------------------------------- */
export interface SoftCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'card' | 'inset';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export const SoftCard: React.FC<SoftCardProps> = ({
  variant = 'card',
  padding = 'md',
  className = '',
  children,
  ...rest
}) => {
  const padClass =
    padding === 'none'
      ? ''
      : padding === 'sm'
      ? 'p-4'
      : padding === 'lg'
      ? 'p-6 sm:p-7'
      : 'p-5 sm:p-6';

  const surfaceClass =
    variant === 'inset'
      ? 'bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#232529]/[0.04]'
      : 'bg-white rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04]';

  return (
    <div className={`${surfaceClass} ${padClass} ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
};

export const BentoPanel = SoftCard;

/* --------------------------------------------------------------------------
   3. SoftTabs — Segmented control (track #F2F2F7, active pill #FFFFFF)
      Zero solid black, zero legacy underlines inside modals.
   -------------------------------------------------------------------------- */
export interface SoftTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: string | React.ReactNode;
  badge?: number;
}

export interface SoftTabsProps<T extends string = string> {
  items: ReadonlyArray<SoftTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  className?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

export function SoftTabs<T extends string = string>({
  items,
  activeId,
  onChange,
  className = '',
  size = 'md',
  fullWidth = false,
}: SoftTabsProps<T>) {
  return (
    <div
      role="tablist"
      className={`inline-flex items-center gap-1 p-1 rounded-full bg-[#F2F2F7] overflow-x-auto max-w-full ${
        fullWidth ? 'w-full' : ''
      } ${className}`.trim()}
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              fullWidth ? 'flex-1' : ''
            } ${size === 'sm' ? 'px-3.5 py-1.5 text-[12px]' : 'px-4 py-2 text-[13px]'} ${
              isActive
                ? 'bg-white text-[#232529] shadow-[0_2px_8px_rgba(35,37,41,0.06)]'
                : 'text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            {item.icon &&
              (typeof item.icon === 'string' ? (
                <SigreIcon
                  name={item.icon}
                  size={16}
                  filled={isActive}
                  className={isActive ? 'text-[#f75142]' : 'text-[#6E6E73]'}
                />
              ) : (
                item.icon
              ))}
            <span>{item.label}</span>
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span
                className={`ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[11px] font-bold tabular-nums ${
                  isActive
                    ? 'bg-[#f75142]/10 text-[#f75142]'
                    : 'bg-white/80 text-[#383B42]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* --------------------------------------------------------------------------
   4. FilterToolbar — Guaranteed non-overlapping search (pl-11) + single chevron selects
   -------------------------------------------------------------------------- */
export interface FilterSelectConfig {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  ariaLabel?: string;
  className?: string;
}

export interface FilterToolbarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  selects?: ReadonlyArray<FilterSelectConfig>;
  rightSlot?: React.ReactNode;
  className?: string;
}

export const FilterToolbar: React.FC<FilterToolbarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Pesquisar...',
  selects = [],
  rightSlot,
  className = '',
}) => {
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`.trim()}>
      {onSearchChange !== undefined && (
        <div className="relative flex-1 min-w-[220px]">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6E73] flex items-center">
            <SigreIcon name="search" size={18} />
          </span>
          <input
            type="text"
            value={searchValue ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full h-10 pl-11 pr-9 rounded-full bg-[#F2F2F7] border-0 text-[13.5px] font-medium text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 transition"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpar pesquisa"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full text-[#6E6E73] hover:bg-[#E8E8ED] hover:text-[#232529] flex items-center justify-center cursor-pointer"
            >
              <SigreIcon name="close" size={14} />
            </button>
          )}
        </div>
      )}

      {selects.map((sel) => (
        <div key={sel.id} className={`relative shrink-0 ${sel.className || ''}`.trim()}>
          <select
            value={sel.value}
            onChange={(e) => sel.onChange(e.target.value)}
            aria-label={sel.ariaLabel || sel.id}
            className="appearance-none h-10 pl-4 pr-9 rounded-full bg-[#F2F2F7] border-0 text-[13px] font-medium text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 transition cursor-pointer"
          >
            {sel.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] flex items-center">
            <SigreIcon name="expand_more" size={18} />
          </span>
        </div>
      ))}

      {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
    </div>
  );
};

/* --------------------------------------------------------------------------
   5. StatusPill — Strict semantics:
      - neutral: 0, 0%, Concluído / Emitido, Activo, Normal, Informação
      - warning: Em análise, Pendente, Aviso
      - alert:   Erro crítico, alerta real > 0, Crítico
   -------------------------------------------------------------------------- */
export type StatusPillTone = 'neutral' | 'warning' | 'alert' | 'alert-soft';

export interface StatusPillProps {
  tone?: StatusPillTone;
  variant?: StatusPillTone | 'coral';
  icon?: string | React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const STATUS_PILL_TONE_CLASSES: Record<StatusPillTone, string> = {
  neutral: 'bg-[#F2F2F7] text-[#232529]',
  warning: 'bg-[#f75142]/10 text-[#f75142]',
  alert: 'bg-[#f75142] text-white',
  'alert-soft': 'bg-[#f75142]/15 text-[#f75142]',
};

export const StatusPill: React.FC<StatusPillProps> = ({
  tone,
  variant,
  icon,
  children,
  className = '',
}) => {
  const resolvedTone: StatusPillTone =
    tone ?? (variant === 'coral' ? 'warning' : variant) ?? 'neutral';

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap shrink-0 tabular-nums ${STATUS_PILL_TONE_CLASSES[resolvedTone]} ${className}`.trim()}
    >
      {icon && (typeof icon === 'string' ? <SigreIcon name={icon} size={14} /> : icon)}
      <span>{children}</span>
    </span>
  );
};

/* --------------------------------------------------------------------------
   6. SoftTableShell — rounded-[28px] container, overflow-x-auto, rounded thead
   -------------------------------------------------------------------------- */
export interface SoftTableShellProps {
  header?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const SoftTableShell: React.FC<SoftTableShellProps> = ({
  header,
  footer,
  children,
  className = '',
}) => {
  return (
    <div
      className={`bg-white rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] overflow-hidden ${className}`.trim()}
    >
      {header && (
        <div className="px-5 sm:px-6 py-4 border-b border-[#E8E8ED]">{header}</div>
      )}
      <div className="overflow-x-auto">{children}</div>
      {footer && (
        <div className="px-5 sm:px-6 py-3.5 bg-[#FBFBFD] border-t border-[#E8E8ED]">
          {footer}
        </div>
      )}
    </div>
  );
};

/* --------------------------------------------------------------------------
   7. ActionProgressButton — Rounded-full CTA with built-in progress fill,
      short status text ("A preparar...", "A emitir...", "A guardar..."),
      and synchronous double-click lock via submitGuard.
   -------------------------------------------------------------------------- */
export interface ActionProgressButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<void>;
  actionKey?: string;
  fingerprintParts?: ReadonlyArray<unknown>;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: string | React.ReactNode;
  iconHoverEffect?: SigreIconHoverEffect;
  busy?: boolean;
  isLoading?: boolean;
  progress?: number; // 0..100 optional externally controlled progress
  busyLabel?: string;
  loadingLabel?: string;
  label?: React.ReactNode;
  children?: React.ReactNode;
}

export const ActionProgressButton: React.FC<ActionProgressButtonProps> = ({
  onClick,
  actionKey,
  fingerprintParts,
  variant = 'primary',
  size = 'md',
  icon,
  iconHoverEffect = 'nudge',
  busy: externalBusy = false,
  isLoading: externalIsLoading = false,
  progress: externalProgress,
  busyLabel,
  loadingLabel,
  label,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}) => {
  const [internalBusy, setInternalBusy] = useState(false);
  const [internalProgress, setInternalProgress] = useState(0);
  const lockRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const resolvedLabel = children ?? label;
  const resolvedBusyLabel = busyLabel || loadingLabel || 'A processar...';
  const isBusy = externalBusy || externalIsLoading || internalBusy;
  const pct =
    typeof externalProgress === 'number'
      ? Math.max(0, Math.min(100, externalProgress))
      : internalBusy
      ? internalProgress
      : 0;

  const variantClasses: Record<NonNullable<ActionProgressButtonProps['variant']>, string> = {
    primary: 'bg-[#f75142] text-white hover:brightness-95 active:scale-[0.97] shadow-[0_4px_14px_rgba(247,81,66,0.22)]',
    secondary: 'bg-[#F2F2F7] text-[#232529] hover:bg-[#E8E8ED]',
    ghost: 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F2F2F7]',
    danger: 'bg-[#f75142]/10 text-[#f75142] hover:bg-[#f75142]/15',
  };

  const sizeClasses: Record<NonNullable<ActionProgressButtonProps['size']>, string> = {
    sm: 'h-9 px-4 text-[12.5px] gap-1.5',
    md: 'h-10 px-5 text-[13.5px] gap-2',
    lg: 'h-11 px-6 text-[14px] gap-2',
  };

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!onClick || disabled || isBusy || lockRef.current) return;

    const guardKey = actionKey || `btn::${typeof resolvedLabel === 'string' ? resolvedLabel : 'action'}`;
    const fp = fingerprintParts ? buildSubmitFingerprint(guardKey, fingerprintParts) : undefined;
    const guard = beginGuardedAction(guardKey, fp, 1500);
    if (!guard.allowed) return;

    lockRef.current = true;
    setInternalBusy(true);
    setInternalProgress(18);

    timerRef.current = window.setInterval(() => {
      setInternalProgress((prev) => (prev < 88 ? prev + 12 : prev));
    }, 180);

    try {
      await onClick(e);
      setInternalProgress(100);
      guard.release(Boolean(fp));
    } catch (err) {
      guard.release(false);
      throw err;
    } finally {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      window.setTimeout(() => {
        lockRef.current = false;
        setInternalBusy(false);
        setInternalProgress(0);
      }, 40);
    }
  };

  return (
    <button
      type={type}
      onClick={onClick ? handleClick : undefined}
      disabled={disabled || isBusy}
      className={`relative overflow-hidden inline-flex items-center justify-center rounded-full font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${className}`.trim()}
      {...rest}
    >
      {/* Integrated Progress Fill */}
      {isBusy && pct > 0 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-200 ease-out ${
            variant === 'primary' ? 'bg-white/20' : 'bg-[#f75142]/15'
          }`}
          style={{ width: `${pct}%` }}
        />
      )}

      <span className="relative z-10 inline-flex items-center gap-1.5">
        {isBusy ? (
          <SigreIcon name="progress_activity" size={16} spinning />
        ) : (
          icon &&
          (typeof icon === 'string' ? (
            <SigreIcon name={icon} size={17} hoverEffect={iconHoverEffect} />
          ) : (
            icon
          ))
        )}
        <span>{isBusy ? resolvedBusyLabel : resolvedLabel}</span>
      </span>
    </button>
  );
};

/* --------------------------------------------------------------------------
   8. ConfirmDestructiveAction — Explicit safety confirmation modal for
      Apagar, Apagar Todos, Apagar Homologados, Zerar Pedidos, etc.
   -------------------------------------------------------------------------- */
export interface ConfirmDestructiveActionProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  requireKeyword?: string;
}

export const ConfirmDestructiveAction: React.FC<ConfirmDestructiveActionProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirmar eliminação',
  cancelLabel = 'Cancelar',
  busyLabel = 'A eliminar...',
  requireKeyword,
}) => {
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (!isOpen) setTyped('');
  }, [isOpen]);

  const keywordMatched =
    !requireKeyword || typed.trim().toUpperCase() === requireKeyword.trim().toUpperCase();

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle="Esta acção requer confirmação explícita"
      icon="warning"
      maxWidthClass="max-w-md"
      zIndexClass="z-[70]"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13.5px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
          >
            {cancelLabel}
          </button>
          <ActionProgressButton
            variant="primary"
            icon="delete_forever"
            busyLabel={busyLabel}
            disabled={!keywordMatched}
            onClick={async () => {
              await onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </ActionProgressButton>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[14px] text-[#383B42] leading-relaxed">{description}</p>
        {requireKeyword && (
          <div className="space-y-1.5">
            <label className="block text-[12px] font-semibold text-[#6E6E73]">
              Escreva <span className="font-mono text-[#232529]">{requireKeyword}</span> para confirmar
            </label>
            <input
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={requireKeyword}
              className="w-full h-10 px-4 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] font-mono text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
            />
          </div>
        )}
      </div>
    </ModalShell>
  );
};
