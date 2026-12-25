/**
 * Global Action Progress Bus for SIGRE
 *
 * Tracks live visual progress (0–100% + stage label) for every operation that
 * emits documents, downloads PDFs/CSVs/Excel files, exports reports, or saves records.
 * Drives both the global floating `ActionProgressDock` and inline button progress bars.
 */

export type ActionProgressStatus = 'running' | 'done' | 'error';

export type ActionProgressCategory = 'pdf' | 'excel' | 'csv' | 'save' | 'sync' | 'backup';

export interface ActionProgressTask {
  id: string;
  label: string;
  detail?: string;
  category: ActionProgressCategory;
  progress: number; // 0..100
  status: ActionProgressStatus;
  startedAt: number;
  updatedAt: number;
}

type Listener = (tasks: ActionProgressTask[]) => void;

const tasks = new Map<string, ActionProgressTask>();
const autoTickTimers = new Map<string, ReturnType<typeof setInterval>>();
const autoRemoveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<Listener>();

function emit(): void {
  const snapshot = Array.from(tasks.values()).sort((a, b) => a.startedAt - b.startedAt);
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {}
  });
}

function clearTimersFor(id: string): void {
  const tick = autoTickTimers.get(id);
  if (tick) {
    clearInterval(tick);
    autoTickTimers.delete(id);
  }
  const rem = autoRemoveTimers.get(id);
  if (rem) {
    clearTimeout(rem);
    autoRemoveTimers.delete(id);
  }
}

export function subscribeActionProgress(listener: Listener): () => void {
  listeners.add(listener);
  listener(Array.from(tasks.values()));
  return () => {
    listeners.delete(listener);
  };
}

export function getActiveActionProgressTasks(): ActionProgressTask[] {
  return Array.from(tasks.values());
}

export function startActionProgress(options: {
  id?: string;
  label: string;
  detail?: string;
  category?: ActionProgressCategory;
  initialProgress?: number;
  autoAdvance?: boolean;
}): string {
  const id = options.id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  clearTimersFor(id);

  const now = Date.now();
  const initial = Math.max(4, Math.min(95, Math.round(options.initialProgress ?? 12)));

  tasks.set(id, {
    id,
    label: options.label,
    detail: options.detail,
    category: options.category || 'save',
    progress: initial,
    status: 'running',
    startedAt: now,
    updatedAt: now,
  });
  emit();

  if (options.autoAdvance !== false) {
    const timer = setInterval(() => {
      const current = tasks.get(id);
      if (!current || current.status !== 'running') {
        clearTimersFor(id);
        return;
      }
      // Smoothly advance asymptotically towards 92% while async work runs
      if (current.progress < 92) {
        const remaining = 92 - current.progress;
        const step = Math.max(1.5, remaining * 0.16);
        current.progress = Math.min(92, Math.round(current.progress + step));
        current.updatedAt = Date.now();
        emit();
      }
    }, 260);
    autoTickTimers.set(id, timer);
  }

  return id;
}

export function updateActionProgress(
  id: string,
  progress: number,
  detail?: string,
  label?: string
): void {
  const current = tasks.get(id);
  if (!current) return;
  current.progress = Math.max(current.progress, Math.min(99, Math.round(progress)));
  if (detail !== undefined) current.detail = detail;
  if (label !== undefined) current.label = label;
  current.updatedAt = Date.now();
  emit();
}

export function finishActionProgress(id: string, detail?: string): void {
  const current = tasks.get(id);
  if (!current) return;
  clearTimersFor(id);
  current.progress = 100;
  current.status = 'done';
  if (detail !== undefined) current.detail = detail;
  current.updatedAt = Date.now();
  emit();

  const rem = setTimeout(() => {
    tasks.delete(id);
    autoRemoveTimers.delete(id);
    emit();
  }, 1900);
  autoRemoveTimers.set(id, rem);
}

export function failActionProgress(id: string, detail?: string): void {
  const current = tasks.get(id);
  if (!current) return;
  clearTimersFor(id);
  current.status = 'error';
  if (detail !== undefined) current.detail = detail;
  current.updatedAt = Date.now();
  emit();

  const rem = setTimeout(() => {
    tasks.delete(id);
    autoRemoveTimers.delete(id);
    emit();
  }, 3600);
  autoRemoveTimers.set(id, rem);
}

export function dismissActionProgress(id: string): void {
  clearTimersFor(id);
  tasks.delete(id);
  emit();
}

/**
 * Wraps any async operation (PDF generation, Excel export, Supabase save, CSV download)
 * with guaranteed visual progress feedback from start to 100% completion or error.
 */
export async function runWithActionProgress<T>(
  options: {
    label: string;
    detail?: string;
    doneDetail?: string;
    category?: ActionProgressCategory;
  },
  fn: (report: (pct: number, detail?: string) => void) => Promise<T>
): Promise<T> {
  const id = startActionProgress({
    label: options.label,
    detail: options.detail || 'A iniciar processo...',
    category: options.category || 'save',
    initialProgress: 12,
    autoAdvance: true,
  });

  try {
    const result = await fn((pct, stageDetail) => {
      updateActionProgress(id, pct, stageDetail);
    });
    finishActionProgress(id, options.doneDetail || 'Concluído com sucesso.');
    return result;
  } catch (err: any) {
    failActionProgress(id, err?.message ? String(err.message).slice(0, 110) : 'Falha na operação.');
    throw err;
  }
}
