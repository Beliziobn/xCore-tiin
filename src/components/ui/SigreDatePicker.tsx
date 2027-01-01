import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SigreIcon } from './SigreIcon';

export interface SigreDatePickerProps {
  value: string; // ISO YYYY-MM-DD or ''
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  className?: string;
  minYear?: number;
  maxYear?: number;
  'aria-label'?: string;
  'data-field'?: string;
}

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTHS_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const WEEKDAYS_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function parseIsoDate(raw: string): Date | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}/.test(raw)) return null;
  const [y, m, d] = raw.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function toIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplayPT(raw: string): string {
  const dt = parseIsoDate(raw);
  if (!dt) return '';
  const d = String(dt.getDate()).padStart(2, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const y = dt.getFullYear();
  return `${d}/${m}/${y}`;
}

function isSameDay(a: Date | null, b: Date | null): boolean {
  if (!a || !b) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

type ViewMode = 'days' | 'months' | 'years';

export const SigreDatePicker: React.FC<SigreDatePickerProps> = ({
  value,
  onChange,
  placeholder = 'DD/MM/AAAA',
  id,
  disabled = false,
  className = '',
  minYear = 1935,
  maxYear = new Date().getFullYear() + 5,
  'aria-label': ariaLabel,
  'data-field': dataField,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('days');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const selectedDate = useMemo(() => parseIsoDate(value), [value]);
  const today = useMemo(() => {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate());
  }, []);

  const [cursorYear, setCursorYear] = useState(() => selectedDate?.getFullYear() ?? today.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(() => selectedDate?.getMonth() ?? today.getMonth());
  const [yearPageStart, setYearPageStart] = useState(
    () => Math.floor((selectedDate?.getFullYear() ?? today.getFullYear()) / 12) * 12
  );
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });

  // Sync cursor when opened with an existing value
  useEffect(() => {
    if (isOpen) {
      const base = selectedDate ?? today;
      setCursorYear(base.getFullYear());
      setCursorMonth(base.getMonth());
      setYearPageStart(Math.floor(base.getFullYear() / 12) * 12);
      setViewMode('days');
    }
  }, [isOpen, selectedDate, today]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const margin = 12;
    const popWidth = Math.min(304, Math.max(260, window.innerWidth - margin * 2));
    const popHeight = Math.min(356, window.innerHeight - margin * 2);

    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < popHeight && rect.top > popHeight;
    const top = openUp
      ? Math.max(margin, rect.top - popHeight - 8)
      : Math.max(margin, Math.min(window.innerHeight - popHeight - margin, rect.bottom + 8));

    const maxLeft = Math.max(margin, window.innerWidth - popWidth - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);

    setCoords({ top, left, openUp });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setIsOpen(false);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  // Build Monday-first 42-cell calendar matrix
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(cursorYear, cursorMonth, 1);
    const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(cursorYear, cursorMonth, 1 - mondayOffset);

    return Array.from({ length: 42 }, (_, idx) => {
      const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + idx);
      return {
        date,
        inCurrentMonth: date.getMonth() === cursorMonth,
        isToday: isSameDay(date, today),
        isSelected: isSameDay(date, selectedDate),
      };
    });
  }, [cursorYear, cursorMonth, today, selectedDate]);

  const handlePrev = () => {
    if (viewMode === 'days') {
      if (cursorMonth === 0) {
        if (cursorYear > minYear) {
          setCursorMonth(11);
          setCursorYear((y) => y - 1);
        }
      } else {
        setCursorMonth((m) => m - 1);
      }
    } else if (viewMode === 'months') {
      setCursorYear((y) => Math.max(minYear, y - 1));
    } else {
      setYearPageStart((y) => Math.max(minYear, y - 12));
    }
  };

  const handleNext = () => {
    if (viewMode === 'days') {
      if (cursorMonth === 11) {
        if (cursorYear < maxYear) {
          setCursorMonth(0);
          setCursorYear((y) => y + 1);
        }
      } else {
        setCursorMonth((m) => m + 1);
      }
    } else if (viewMode === 'months') {
      setCursorYear((y) => Math.min(maxYear, y + 1));
    } else {
      setYearPageStart((y) => Math.min(maxYear - 11, y + 12));
    }
  };

  const handleSelectDate = (date: Date) => {
    onChange(toIsoDate(date));
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const displayLabel = formatDisplayPT(value);

  const popover = isOpen
    ? createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-modal="false"
          aria-label="Seleccionar data"
          style={{
            position: 'fixed',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            width: 'min(304px, calc(100vw - 24px))',
            maxHeight: 'calc(100dvh - 24px)',
            overflowY: 'auto',
            zIndex: 9999,
          }}
          className={`rounded-[22px] bg-[#FFFFFF] p-3.5 shadow-[0_18px_48px_-12px_rgba(35,37,41,0.22),0_4px_12px_-4px_rgba(35,37,41,0.08)] ring-1 ring-[#232529]/[0.06] sigre-popover-in ${
            coords.openUp ? 'origin-bottom' : 'origin-top'
          }`}
        >
          {/* Header with fast month/year switching */}
          <div className="flex items-center justify-between gap-1.5 mb-3">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Anterior"
              className="w-8 h-8 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <SigreIcon name="keyboard_arrow_left" size={18} hoverEffect="none" />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setViewMode((v) => (v === 'months' ? 'days' : 'months'))}
                className={`h-8 px-2.5 rounded-full text-[13px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-0.5 ${
                  viewMode === 'months'
                    ? 'bg-[#E05A4F]/10 text-[#E05A4F]'
                    : 'text-[#232529] hover:bg-[#F3F5F8]'
                }`}
              >
                <span>{MONTHS_PT[cursorMonth]}</span>
                <SigreIcon
                  name="keyboard_arrow_down"
                  size={15}
                  hoverEffect="none"
                  className={`transition-transform duration-200 ${viewMode === 'months' ? 'rotate-180' : ''}`}
                />
              </button>

              <button
                type="button"
                onClick={() => {
                  setYearPageStart(Math.floor(cursorYear / 12) * 12);
                  setViewMode((v) => (v === 'years' ? 'days' : 'years'));
                }}
                className={`h-8 px-2.5 rounded-full text-[13px] font-semibold tabular-nums transition-colors cursor-pointer inline-flex items-center gap-0.5 ${
                  viewMode === 'years'
                    ? 'bg-[#E05A4F]/10 text-[#E05A4F]'
                    : 'text-[#232529] hover:bg-[#F3F5F8]'
                }`}
              >
                <span>{cursorYear}</span>
                <SigreIcon
                  name="keyboard_arrow_down"
                  size={15}
                  hoverEffect="none"
                  className={`transition-transform duration-200 ${viewMode === 'years' ? 'rotate-180' : ''}`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={handleNext}
              aria-label="Seguinte"
              className="w-8 h-8 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <SigreIcon name="keyboard_arrow_right" size={18} hoverEffect="none" />
            </button>
          </div>

          {/* Days view */}
          {viewMode === 'days' && (
            <div key={`d-${cursorYear}-${cursorMonth}`} className="sigre-calendar-view">
              <div className="grid grid-cols-7 mb-1.5">
                {WEEKDAYS_PT.map((wd) => (
                  <span
                    key={wd}
                    className="h-7 flex items-center justify-center text-[11px] font-semibold text-[#6E6E73]"
                  >
                    {wd}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5">
                {calendarDays.map(({ date, inCurrentMonth, isToday, isSelected }) => (
                  <button
                    key={toIsoDate(date)}
                    type="button"
                    onClick={() => handleSelectDate(date)}
                    className={`h-9 w-9 mx-auto rounded-full text-[13px] tabular-nums flex items-center justify-center transition-all duration-150 cursor-pointer ${
                      isSelected
                        ? 'bg-[#E05A4F] text-white font-semibold shadow-[0_4px_12px_-4px_rgba(224, 90, 79,0.55)]'
                        : isToday
                        ? 'bg-[#E05A4F]/12 text-[#E05A4F] font-semibold hover:bg-[#E05A4F]/20'
                        : inCurrentMonth
                        ? 'text-[#232529] hover:bg-[#F3F5F8] font-medium'
                        : 'text-[#6E6E73]/45 hover:bg-[#F3F5F8]/70'
                    }`}
                  >
                    {date.getDate()}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Months quick-pick grid */}
          {viewMode === 'months' && (
            <div key="months" className="grid grid-cols-3 gap-2 py-2 sigre-calendar-view">
              {MONTHS_SHORT_PT.map((label, idx) => {
                const active = idx === cursorMonth;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setCursorMonth(idx);
                      setViewMode('days');
                    }}
                    className={`h-11 rounded-[14px] text-[13px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-[#E05A4F] text-white font-semibold'
                        : 'bg-[#F8F9FA] text-[#232529] hover:bg-[#F3F5F8]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Years quick-pick grid */}
          {viewMode === 'years' && (
            <div key={`y-${yearPageStart}`} className="grid grid-cols-3 gap-2 py-2 sigre-calendar-view">
              {Array.from({ length: 12 }, (_, idx) => yearPageStart + idx).map((yr) => {
                const active = yr === cursorYear;
                const outOfBounds = yr < minYear || yr > maxYear;
                return (
                  <button
                    key={yr}
                    type="button"
                    disabled={outOfBounds}
                    onClick={() => {
                      setCursorYear(yr);
                      setViewMode('months');
                    }}
                    className={`h-11 rounded-[14px] text-[13px] tabular-nums font-medium transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-[#E05A4F] text-white font-semibold'
                        : 'bg-[#F8F9FA] text-[#232529] hover:bg-[#F3F5F8]'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
            </div>
          )}

          {/* Footer shortcuts */}
          <div className="mt-3 pt-2.5 border-t border-[#E8E8ED] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onChange('');
                setIsOpen(false);
              }}
              className="h-8 px-3 rounded-full text-[12px] font-medium text-[#6E6E73] hover:text-[#232529] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => handleSelectDate(today)}
              className="h-8 px-3.5 rounded-full text-[12px] font-semibold text-[#E05A4F] bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 transition-colors cursor-pointer"
            >
              Hoje
            </button>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="relative w-full">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        data-field={dataField}
        aria-label={ariaLabel || placeholder}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => !disabled && setIsOpen((v) => !v)}
        className={`sigre-date-trigger w-full h-11 px-3.5 rounded-[14px] flex items-center justify-between gap-2 text-left text-[14px] transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          isOpen
            ? 'bg-[#FFFFFF] ring-1 ring-[#E05A4F] shadow-[0_0_0_3px_rgba(224, 90, 79,0.14)]'
            : 'bg-[#F3F5F8] hover:bg-[#E8E8ED]/80'
        } ${className}`}
      >
        <span className={`tabular-nums truncate ${displayLabel ? 'text-[#232529] font-medium' : 'text-[#6E6E73]'}`}>
          {displayLabel || placeholder}
        </span>
        <SigreIcon
          name="calendar_month"
          size={18}
          hoverEffect="none"
          className={`shrink-0 transition-colors ${isOpen ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`}
        />
      </button>
      {popover}
    </div>
  );
};
