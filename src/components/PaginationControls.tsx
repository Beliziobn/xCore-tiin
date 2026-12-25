import React from 'react';
import { SigreIcon } from './ui/SigreIcon';

interface PaginationControlsProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
  embedded?: boolean;
}

export const PaginationControls: React.FC<PaginationControlsProps> = React.memo(
  ({
    currentPage,
    totalItems,
    pageSize,
    onPageChange,
    itemLabel = 'registos',
    embedded = false,
  }) => {
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    if (totalItems <= pageSize) return null;

    const safePage = Math.min(Math.max(1, currentPage), totalPages);
    const startItem = (safePage - 1) * pageSize + 1;
    const endItem = Math.min(safePage * pageSize, totalItems);

    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    if (end - start < maxButtons - 1) start = Math.max(1, end - maxButtons + 1);
    for (let i = start; i <= end; i += 1) pages.push(i);

    const containerClass = embedded
      ? 'flex flex-wrap items-center justify-between gap-3'
      : 'mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[24px] bg-white/90 px-4 py-3 shadow-[0_8px_24px_-18px_rgba(35,37,41,0.18)] ring-1 ring-[#232529]/[0.04]';

    return (
      <div className={containerClass}>
        <span className="text-xs text-[#6E6E73] tabular-nums">
          <strong className="font-semibold text-[#232529]">{startItem}–{endItem}</strong> de{' '}
          <strong className="font-semibold text-[#232529]">{totalItems}</strong> {itemLabel}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Página anterior"
            className="inline-flex items-center gap-1 h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-xs font-medium text-[#232529] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border-0 transition-colors"
          >
            <SigreIcon name="chevron_left" size={16} />
            <span>Anterior</span>
          </button>

          <div className="hidden sm:flex items-center gap-1 px-0.5">
            {pages.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onPageChange(p)}
                aria-current={p === safePage ? 'page' : undefined}
                className={`w-8 h-8 rounded-full text-xs font-semibold border-0 transition-colors cursor-pointer tabular-nums ${
                  p === safePage
                    ? 'bg-[#f75142] text-white'
                    : 'bg-transparent text-[#383B42] hover:bg-[#F2F2F7]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <span className="sm:hidden text-xs font-semibold text-[#232529] px-2 tabular-nums">
            {safePage}/{totalPages}
          </span>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Página seguinte"
            className="inline-flex items-center gap-1 h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-xs font-medium text-[#232529] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border-0 transition-colors"
          >
            <span>Seguinte</span>
            <SigreIcon name="chevron_right" size={16} />
          </button>
        </div>
      </div>
    );
  }
);

PaginationControls.displayName = 'PaginationControls';
