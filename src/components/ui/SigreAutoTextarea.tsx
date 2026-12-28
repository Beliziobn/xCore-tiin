import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

export interface SigreAutoTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Número mínimo de linhas visíveis antes de crescer conforme o conteúdo */
  minRows?: number;
  /** Variante visual: 'default' aplica o padrão SIGRE (#F3F5F8, rounded-[14px]) quando não substituído */
  variant?: 'default' | 'bare';
}

function mergeRefs<T>(
  ...refs: Array<React.Ref<T> | undefined>
): React.RefCallback<T> {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') {
        ref(node);
      } else {
        (ref as React.MutableRefObject<T | null>).current = node;
      }
    }
  };
}

export const SigreAutoTextarea = React.forwardRef<
  HTMLTextAreaElement,
  SigreAutoTextareaProps
>(
  (
    {
      className,
      minRows = 2,
      variant = 'default',
      rows,
      onChange,
      style,
      value,
      defaultValue,
      ...props
    },
    forwardedRef
  ) => {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);
    const effectiveMinRows = Math.max(1, rows ?? minRows);

    const adjustHeight = useCallback(() => {
      const el = innerRef.current;
      if (!el) return;

      // Se estiver dentro de uma secção oculta (ex.: colapso fechado), aguarda até ganhar largura
      if (el.clientWidth === 0 && el.offsetParent === null) return;

      const computed = window.getComputedStyle(el);
      const parsedLineHeight = parseFloat(computed.lineHeight);
      const fontSize = parseFloat(computed.fontSize) || 14;
      const lineHeight = Number.isFinite(parsedLineHeight)
        ? parsedLineHeight
        : fontSize * 1.55;
      const padTop = parseFloat(computed.paddingTop) || 0;
      const padBottom = parseFloat(computed.paddingBottom) || 0;
      const borderTop = parseFloat(computed.borderTopWidth) || 0;
      const borderBottom = parseFloat(computed.borderBottomWidth) || 0;

      const minHeight = Math.ceil(
        lineHeight * effectiveMinRows + padTop + padBottom + borderTop + borderBottom
      );

      el.style.height = 'auto';
      const contentHeight = el.scrollHeight + borderTop + borderBottom;
      el.style.height = `${Math.max(minHeight, contentHeight)}px`;
    }, [effectiveMinRows]);

    useLayoutEffect(() => {
      adjustHeight();
    }, [value, defaultValue, adjustHeight]);

    useLayoutEffect(() => {
      const el = innerRef.current;
      if (!el) return;

      adjustHeight();

      let ro: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(() => {
          adjustHeight();
        });
        ro.observe(el);
      }

      window.addEventListener('resize', adjustHeight);
      return () => {
        ro?.disconnect();
        window.removeEventListener('resize', adjustHeight);
      };
    }, [adjustHeight]);

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange?.(e);
      adjustHeight();
    };

    const baseClasses =
      variant === 'default'
        ? 'w-full rounded-[14px] bg-[#F3F5F8] px-3.5 py-2.5 text-[14px] leading-[1.55] text-[#232529] placeholder:text-[#6E6E73]/70 border border-transparent focus:border-[#E05A4F]/45 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/15 transition-[background-color,border-color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-60'
        : 'w-full transition-[background-color,border-color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-60';

    return (
      <textarea
        ref={mergeRefs(innerRef, forwardedRef)}
        rows={effectiveMinRows}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        style={{
          ...style,
          overflow: 'hidden',
          resize: 'none',
        }}
        className={cn(
          baseClasses,
          className,
          '!overflow-hidden !resize-none'
        )}
        {...props}
      />
    );
  }
);

SigreAutoTextarea.displayName = 'SigreAutoTextarea';
