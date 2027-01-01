/**
 * Escudo Inteligente de Comunicação com a Base de Dados (SIGRE).
 *
 * Centraliza e simplifica as 4 regras de ouro para comunicação rápida e económica
 * entre o sistema e a base de dados — evitando tempos longos de ida/volta e
 * impedindo consultas ou gravações em vão:
 *
 * 1. Leitura Rápida com Cache Curta (L1) + Recibo de Sincronização (TTL):
 *    Evita repetir leituras do mesmo documento/lista quando os dados locais já estão frescos.
 * 2. Filtragem No-Op em Lote (Batch Pruning):
 *    Antes de enviar lotes à base de dados, elimina registos inalterados (preservando sempre actos oficiais).
 * 3. Deduplicação e Cooldown de Chamadas:
 *    Agrupa pedidos simultâneos e impede disparos repetidos para a mesma rota/tabela em segundos.
 * 4. Envio Concorrente Controlado (Bounded Concurrency):
 *    Envia filas pendentes em paralelo controlado (4 em simultâneo) em vez de 1 a 1 sequencial.
 */

import { isNoOpWrite, isOfficialActWrite } from './writeNoOpGuard';
import { isSyncReceiptFresh } from './syncReceiptStore';

interface TimedCacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_DOC_CACHE_TTL_MS = 60_000;
const DEFAULT_EMAIL_LOOKUP_TTL_MS = 60_000;
const DEFAULT_DEMANDS_CACHE_TTL_MS = 120_000;
const MAX_DOC_CACHE_ENTRIES = 600;

const docReadCache = new Map<string, TimedCacheEntry<any>>();
const emailLookupCache = new Map<string, TimedCacheEntry<any[]>>();
const pingCooldownMap = new Map<string, number>();
const demandsApiCache = new Map<string, TimedCacheEntry<any[]>>();
const demandsInFlight = new Map<string, Promise<any[] | null>>();

const shieldStats = {
  docReadsSaved: 0,
  emailLookupsSaved: 0,
  batchWritesSaved: 0,
  apiReadsSaved: 0,
  cooldownSkips: 0,
};

function evictOldestIfNeeded<T>(map: Map<string, TimedCacheEntry<T>>, maxEntries: number): void {
  if (map.size < maxEntries) return;
  const now = Date.now();
  for (const [k, entry] of map.entries()) {
    if (entry.expiresAt <= now) {
      map.delete(k);
    }
  }
  while (map.size >= maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

export function getDbShieldStats(): Readonly<typeof shieldStats> {
  return { ...shieldStats };
}

export function resetDbShieldState(): void {
  docReadCache.clear();
  emailLookupCache.clear();
  pingCooldownMap.clear();
  demandsApiCache.clear();
  demandsInFlight.clear();
  shieldStats.docReadsSaved = 0;
  shieldStats.emailLookupsSaved = 0;
  shieldStats.batchWritesSaved = 0;
  shieldStats.apiReadsSaved = 0;
  shieldStats.cooldownSkips = 0;
}

export function clearShortLivedReadCaches(): void {
  docReadCache.clear();
  emailLookupCache.clear();
  pingCooldownMap.clear();
  demandsApiCache.clear();
}

/**
 * Regra 1A: Verifica se uma colecção pode evitar nova consulta remota
 * porque já possui dados locais válidos dentro do TTL do recibo.
 */
export function shouldSkipRemoteRead(
  table: string,
  scopeId: string | undefined,
  hasLocalData: boolean
): boolean {
  if (!hasLocalData) return false;
  return isSyncReceiptFresh(table, scopeId);
}

/**
 * Regra 1B: Cache de curta duração para leituras individuais (`supabaseGetDocDetailed`),
 * invalidada imediatamente em qualquer escrita local ou evento Realtime.
 */
export function getCachedDocRead<T = any>(table: string, docId: string): { hit: boolean; data: T | null } {
  const key = `${table}::${docId}`;
  const entry = docReadCache.get(key);
  if (!entry) return { hit: false, data: null };
  if (entry.expiresAt <= Date.now()) {
    docReadCache.delete(key);
    return { hit: false, data: null };
  }
  shieldStats.docReadsSaved += 1;
  return { hit: true, data: entry.value as T | null };
}

export function setCachedDocRead(
  table: string,
  docId: string,
  data: any,
  ttlMs: number = DEFAULT_DOC_CACHE_TTL_MS
): void {
  if (!table || !docId) return;
  evictOldestIfNeeded(docReadCache, MAX_DOC_CACHE_ENTRIES);
  docReadCache.set(`${table}::${docId}`, {
    value: data,
    expiresAt: Date.now() + Math.max(500, ttlMs),
  });
}

export function invalidateCachedDocRead(table: string, docId?: string): void {
  if (!table) return;
  if (docId) {
    docReadCache.delete(`${table}::${docId}`);
    return;
  }
  const prefix = `${table}::`;
  for (const key of Array.from(docReadCache.keys())) {
    if (key.startsWith(prefix)) {
      docReadCache.delete(key);
    }
  }
}

/**
 * Cache curta para lookups de e-mail (`supabaseLookupByEmail`) — evita bater na BD várias vezes seguidas.
 */
export function getCachedEmailLookup(table: string, email: string): any[] | null {
  const key = `${table}::${email.toLowerCase()}`;
  const entry = emailLookupCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    emailLookupCache.delete(key);
    return null;
  }
  shieldStats.emailLookupsSaved += 1;
  return entry.value;
}

export function setCachedEmailLookup(
  table: string,
  email: string,
  rows: any[],
  ttlMs: number = DEFAULT_EMAIL_LOOKUP_TTL_MS
): void {
  if (!table || !email) return;
  evictOldestIfNeeded(emailLookupCache, 200);
  emailLookupCache.set(`${table}::${email.toLowerCase()}`, {
    value: rows,
    expiresAt: Date.now() + Math.max(1_000, ttlMs),
  });
}

export function invalidateEmailLookupCache(table?: string): void {
  if (!table) {
    emailLookupCache.clear();
    return;
  }
  const prefix = `${table}::`;
  for (const key of Array.from(emailLookupCache.keys())) {
    if (key.startsWith(prefix)) {
      emailLookupCache.delete(key);
    }
  }
}

/**
 * Regra 2: Filtra entradas idênticas antes de um batch upsert na base de dados.
 * Actos oficiais (matrícula, emissão, aprovação, trancamento) NUNCA são filtrados.
 */
export function filterChangedBatchEntries<T extends { id: string; data: Record<string, any> }>(
  table: string,
  entries: T[],
  options?: { skipNoOpFilter?: boolean }
): { changed: T[]; skippedCount: number } {
  if (options?.skipNoOpFilter || !Array.isArray(entries) || entries.length === 0) {
    return { changed: entries || [], skippedCount: 0 };
  }

  const changed: T[] = [];
  let skippedCount = 0;

  for (const entry of entries) {
    const payload = { ...(entry.data || {}), id: entry.id };
    if (isOfficialActWrite(table, payload)) {
      changed.push(entry);
      continue;
    }
    if (isNoOpWrite(table, entry.id, payload)) {
      skippedCount += 1;
      continue;
    }
    changed.push(entry);
  }

  if (skippedCount > 0) {
    shieldStats.batchWritesSaved += skippedCount;
  }

  return { changed, skippedCount };
}

/**
 * Regra 3: Porta de cooldown leve para evitar pedidos redundantes à BD dentro de uma janela curta.
 */
export function shouldAllowDatabasePing(key: string, cooldownMs: number = 5_000): boolean {
  const now = Date.now();
  const last = pingCooldownMap.get(key) || 0;
  if (last > 0 && now - last < cooldownMs) {
    shieldStats.cooldownSkips += 1;
    return false;
  }
  pingCooldownMap.set(key, now);
  return true;
}

export function clearDatabasePingCooldown(key?: string): void {
  if (!key) {
    pingCooldownMap.clear();
  } else {
    pingCooldownMap.delete(key);
  }
}

/**
 * Regra 4: Execução concorrente controlada (bounded concurrency) para filas de escrita
 * (dirty_buffer / outbox) — reduz em 3× a 4× o tempo total de envio sem sobrecarregar a BD.
 */
export async function runWithConcurrencyLimit<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (!Array.isArray(items) || items.length === 0) return [];
  const limit = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length));
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runWorker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

/**
 * Cache cliente leve + single-flight para `/api/demands` (Anúncios e Comunicados):
 * abre a página instantaneamente e evita consultas repetidas ao alternar abas.
 */
export function getCachedDemandsList<T = any>(scopeKey: string): { hit: boolean; fresh: boolean; items: T[] } {
  const entry = demandsApiCache.get(scopeKey);
  if (!entry) return { hit: false, fresh: false, items: [] };
  const fresh = entry.expiresAt > Date.now();
  if (fresh) {
    shieldStats.apiReadsSaved += 1;
  }
  return { hit: true, fresh, items: entry.value as T[] };
}

export function setCachedDemandsList<T = any>(
  scopeKey: string,
  items: T[],
  ttlMs: number = DEFAULT_DEMANDS_CACHE_TTL_MS
): void {
  demandsApiCache.set(scopeKey, {
    value: items,
    expiresAt: Date.now() + Math.max(2_000, ttlMs),
  });
}

export function invalidateDemandsCache(scopeKey?: string): void {
  if (!scopeKey) {
    demandsApiCache.clear();
  } else {
    demandsApiCache.delete(scopeKey);
  }
}

export async function fetchDemandsWithShield<T = any>(
  scopeKey: string,
  fetcher: () => Promise<T[] | null>,
  options?: { force?: boolean; ttlMs?: number }
): Promise<T[] | null> {
  if (!options?.force) {
    const cached = getCachedDemandsList<T>(scopeKey);
    if (cached.hit && cached.fresh) {
      return cached.items;
    }
  }

  const existing = demandsInFlight.get(scopeKey);
  if (existing) {
    return existing as Promise<T[] | null>;
  }

  const promise = (async () => {
    try {
      const items = await fetcher();
      if (Array.isArray(items)) {
        setCachedDemandsList(scopeKey, items, options?.ttlMs ?? DEFAULT_DEMANDS_CACHE_TTL_MS);
      }
      return items;
    } finally {
      demandsInFlight.delete(scopeKey);
    }
  })();

  demandsInFlight.set(scopeKey, promise);
  return promise;
}
