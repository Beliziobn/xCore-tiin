import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationControlsProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
}

export const PaginationControls: React.FC<PaginationControlsProps> = React.memo(
  ({ currentPage, totalItems, pageSize, onPageChange, itemLabel = 'registos' }) => {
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

    return (
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[24px] bg-white/90 px-4 py-3 shadow-[0_8px_24px_-18px_rgba(35,37,41,0.18)] ring-1 ring-[#232529]/[0.04]">
        <span className="text-xs font-medium text-[#6E6E73]">
          A mostrar <strong className="font-semibold text-[#232529]">{startItem}–{endItem}</strong> de{' '}
          <strong className="font-semibold text-[#232529]">{totalItems}</strong> {itemLabel} (Página{' '}
          <strong className="font-semibold text-[#232529]">{safePage}</strong> de {totalPages})
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-xs font-semibold text-[#232529] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Anterior</span>
          </button>
          <div className="hidden sm:flex items-center gap-1 px-1">
            {pages.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onPageChange(p)}
                className={`w-8 h-8 rounded-full text-xs font-semibold transition-all cursor-pointer tabular-nums ${
                  p === safePage
                    ? 'bg-[#f75142] text-white shadow-[0_8px_18px_-8px_rgba(247,81,66,0.55)]'
                    : 'bg-[#F2F2F7] text-[#232529] hover:bg-[#E8E8ED]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <span className="sm:hidden text-xs font-semibold text-[#232529] px-2 tabular-nums">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-xs font-semibold text-[#232529] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
          >
            <span>Seguinte</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }
);

PaginationControls.displayName = 'PaginationControls';
