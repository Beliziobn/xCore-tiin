import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  FileDown,
  FileSpreadsheet,
  Save,
  RefreshCw,
  Database,
  X,
} from 'lucide-react';
import {
  subscribeActionProgress,
  dismissActionProgress,
  type ActionProgressTask,
} from '../../utils/actionProgress';

const CATEGORY_ICON: Record<ActionProgressTask['category'], React.ComponentType<{ className?: string }>> = {
  pdf: FileDown,
  excel: FileSpreadsheet,
  csv: FileSpreadsheet,
  save: Save,
  sync: RefreshCw,
  backup: Database,
};

/**
 * Global floating progress dock rendered once at App root.
 * Strictly follows the closed 8-color SIGRE palette (#FFFFFF, #FBFBFD, #F2F2F7,
 * #E8E8ED, #232529, #383B42, #6E6E73, #f75142).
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
        const Icon =
          task.status === 'done'
            ? CheckCircle2
            : task.status === 'error'
              ? AlertCircle
              : CATEGORY_ICON[task.category] || Save;

        const pct = Math.max(0, Math.min(100, Math.round(task.progress)));

        return (
          <div
            key={task.id}
            className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-[22px] px-4 py-3.5 shadow-[0_12px_32px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.06] animate-in fade-in slide-in-from-bottom-3 duration-200"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                    task.status === 'error'
                      ? 'bg-[#f75142]/15 text-[#f75142]'
                      : task.status === 'done'
                        ? 'bg-[#232529]/10 text-[#232529]'
                        : 'bg-[#f75142]/10 text-[#f75142]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-[#232529] leading-snug truncate">
                    {task.label}
                  </p>
                  {task.detail && (
                    <p className="text-[11.5px] font-medium text-[#6E6E73] leading-snug truncate mt-0.5">
                      {task.detail}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[12px] font-semibold tabular-nums text-[#232529]">
                  {task.status === 'error' ? 'Erro' : `${pct}%`}
                </span>
                <button
                  type="button"
                  onClick={() => dismissActionProgress(task.id)}
                  aria-label="Fechar indicador de progresso"
                  className="w-6 h-6 rounded-full flex items-center justify-center text-[#6E6E73] hover:text-[#232529] hover:bg-[#F2F2F7] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Smooth progress bar track */}
            <div className="mt-2.5 h-2 w-full rounded-full bg-[#F2F2F7] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ease-out ${
                  task.status === 'done'
                    ? 'bg-[#232529]'
                    : 'bg-[#f75142]'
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
