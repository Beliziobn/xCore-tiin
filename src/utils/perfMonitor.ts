/**
 * Silent Performance Monitor for SIGRE (xCore-tiin)
 *
 * Strictly zero UI footprint and zero overhead for end users.
 * Active ONLY in `import.meta.env.DEV` or when `localStorage.getItem('sigre_perf_debug') === '1'`.
 *
 * Thresholds:
 * - Supabase queries > 400ms
 * - Payloads > 150KB
 * - Renders / route switches > 100ms
 * - localStorage writes > 50KB
 */

export type PerfCategory = 'query' | 'payload' | 'route' | 'render' | 'storage';

export interface PerfEntry {
  category: PerfCategory;
  label: string;
  durationMs: number;
  sizeBytes?: number;
  timestamp: number;
}

const MAX_ENTRIES = 200;
const THRESHOLD_QUERY_MS = 400;
const THRESHOLD_PAYLOAD_BYTES = 150 * 1024;
const THRESHOLD_ROUTE_MS = 100;
const THRESHOLD_STORAGE_BYTES = 50 * 1024;

const entries: PerfEntry[] = [];

export function isPerfDebugEnabled(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV) {
      return true;
    }
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      return localStorage.getItem('sigre_perf_debug') === '1';
    }
  } catch {}
  return false;
}

function recordEntry(entry: PerfEntry, warnMessage?: string): void {
  if (!isPerfDebugEnabled()) return;
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) {
    entries.shift();
  }
  if (warnMessage) {
    console.warn(`[SIGRE Perf] ${warnMessage}`);
  }
}

export function trackSupabaseQuery(label: string, durationMs: number, payloadBytes?: number): void {
  if (!isPerfDebugEnabled()) return;
  const roundedMs = Math.round(durationMs);
  const size = typeof payloadBytes === 'number' ? payloadBytes : undefined;

  if (roundedMs > THRESHOLD_QUERY_MS) {
    recordEntry(
      { category: 'query', label, durationMs: roundedMs, sizeBytes: size, timestamp: Date.now() },
      `Query lenta: ${label} levou ${roundedMs}ms${size ? ` (${(size / 1024).toFixed(1)}KB)` : ''}`
    );
  }
  if (size !== undefined && size > THRESHOLD_PAYLOAD_BYTES) {
    recordEntry(
      { category: 'payload', label, durationMs: roundedMs, sizeBytes: size, timestamp: Date.now() },
      `Payload pesado: ${label} devolveu ${(size / 1024).toFixed(1)}KB (>150KB)`
    );
  }
}

export function trackRouteSwitch(routeName: string, durationMs: number): void {
  if (!isPerfDebugEnabled()) return;
  const roundedMs = Math.round(durationMs);
  if (roundedMs > THRESHOLD_ROUTE_MS) {
    recordEntry(
      { category: 'route', label: routeName, durationMs: roundedMs, timestamp: Date.now() },
      `Troca de rota lenta: ${routeName} levou ${roundedMs}ms`
    );
  }
}

export function trackStorageWrite(key: string, jsonLength: number): void {
  if (!isPerfDebugEnabled()) return;
  if (jsonLength > THRESHOLD_STORAGE_BYTES) {
    recordEntry(
      { category: 'storage', label: key, durationMs: 0, sizeBytes: jsonLength, timestamp: Date.now() },
      `localStorage pesado: "${key}" gravou ${(jsonLength / 1024).toFixed(1)}KB (>50KB)`
    );
  }
}

export function estimateBytes(value: unknown): number {
  try {
    if (typeof value === 'string') return value.length;
    return JSON.stringify(value)?.length || 0;
  } catch {
    return 0;
  }
}

export function getSlowestPerfEntries(limit: number = 10): PerfEntry[] {
  return [...entries]
    .sort((a, b) => {
      const scoreA = a.durationMs + (a.sizeBytes ? a.sizeBytes / 1024 : 0);
      const scoreB = b.durationMs + (b.sizeBytes ? b.sizeBytes / 1024 : 0);
      return scoreB - scoreA;
    })
    .slice(0, limit);
}

declare global {
  interface Window {
    __sigrePerfReport?: () => PerfEntry[];
  }
}

if (typeof window !== 'undefined') {
  window.__sigrePerfReport = () => {
    const top = getSlowestPerfEntries(10);
    if (top.length === 0) {
      console.info(
        '[SIGRE Perf] Nenhuma operação acima dos limites (ou debug desligado). Active com localStorage.setItem("sigre_perf_debug", "1").'
      );
      return [];
    }
    console.table(
      top.map((e) => ({
        Categoria: e.category,
        Operacao: e.label,
        Duracao_ms: e.durationMs,
        Tamanho_KB: e.sizeBytes ? Number((e.sizeBytes / 1024).toFixed(1)) : '-',
        Hora: new Date(e.timestamp).toLocaleTimeString('pt-AO'),
      }))
    );
    return top;
  };
}
