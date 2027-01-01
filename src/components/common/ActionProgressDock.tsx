import React, { useEffect, useState } from 'react';
import {
  subscribeActionProgress,
  dismissActionProgress,
  type ActionProgressTask,
} from '../../utils/actionProgress';
import { SigreIcon } from '../ui/SigreIcon';

const CATEGORY_ICON_NAME: Record<ActionProgressTask['category'], string> = {
  pdf: 'picture_as_pdf',
  excel: 'table_view',
  csv: 'table_chart',
  save: 'save',
  sync: 'sync',
  backup: 'backup',
};

/**
 * Global floating progress dock rendered once at App root.
 * Uses SigreIcon exclusively and official --sigre-* semantic tokens.
 */
export const ActionProgressDock: React.FC = () => {
  const [tasks, setTasks] = useState<ActionProgressTask[]>([]);

  useEffect(() => {
    return subscribeActionProgress(setTasks);
  }, []);

  if (tasks.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Progresso das operações em curso"
      className="fixed bottom-20 md:bottom-6 right-4 z-[95] flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))] pointer-events-none no-print print:hidden"
    >
      {tasks.map((task) => {
        const iconName =
          task.status === 'done'
            ? 'check_circle'
            : task.status === 'error'
              ? 'error'
              : CATEGORY_ICON_NAME[task.category] || 'save';

        const pct = Math.max(0, Math.min(100, Math.round(task.progress)));

        return (
          <div
            key={task.id}
            className="pointer-events-auto bg-[var(--sigre-surface)] rounded-[22px] px-4 py-3.5 shadow-[0_8px_24px_rgba(30,32,36,0.12)] border border-[var(--sigre-border)]"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                    task.status === 'error'
                      ? 'bg-[#FDECEB] text-[#C94237]'
                      : task.status === 'done'
                        ? 'bg-[#1E2024] text-white'
                        : 'bg-[#FDECEB] text-[#E05A4F]'
                  }`}
                >
                  <SigreIcon
                    name={iconName}
                    size={17}
                    filled={task.status === 'done' || task.status === 'error'}
                    spinning={task.status === 'running' && task.category === 'sync'}
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-[var(--sigre-ink)] leading-snug truncate">
                    {task.label}
                  </p>
                  {task.detail && (
                    <p className="text-[11.5px] font-medium text-[var(--sigre-muted)] leading-snug truncate mt-0.5">
                      {task.detail}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[12px] font-semibold tabular-nums text-[var(--sigre-ink)]">
                  {task.status === 'error' ? 'Erro' : `${pct}%`}
                </span>
                <button
                  type="button"
                  onClick={() => dismissActionProgress(task.id)}
                  aria-label="Fechar indicador de progresso"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] hover:bg-[var(--sigre-bg)] transition-colors cursor-pointer"
                >
                  <SigreIcon name="close" size={15} />
                </button>
              </div>
            </div>

            {/* Smooth progress bar track */}
            <div className="mt-2.5 h-2 w-full rounded-full bg-[var(--sigre-bg)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-[width] duration-200 ease-out ${
                  task.status === 'done'
                    ? 'bg-[#1E2024]'
                    : task.status === 'error'
                      ? 'bg-[#C94237]'
                      : 'bg-[#E05A4F]'
                }`}
                style={{ width: `${task.status === 'error' ? Math.max(pct, 18) : pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
