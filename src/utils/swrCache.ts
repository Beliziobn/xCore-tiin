/**
 * Lightweight Browser-Persisted Stale-While-Revalidate (SWR) Cache for SIGRE
 *
 * Architecture:
 * - L1: Synchronous in-memory Map (0ms instant read on tab switch)
 * - L2: IndexedDB (`sigre_swr_cache_v1`) persisted across reloads & mobile sessions
 * - Fallback: `sessionStorage` for restricted/private contexts where IndexedDB is blocked
 *
 * Guarantees:
 * - Instant 0ms render when cached snapshot exists (no blocking spinner)
 * - Silent parallel revalidation from Supabase updating state & refreshing L1 + L2
 * - Strict table-scoped invalidation on ANY INSERT, UPDATE, DELETE, or Realtime event
 */

import {
  markScopeWriteConfirmed,
  shouldAcceptReadForScope,
  idbUpsertRecord,
  idbDeleteRecord,
  clearPrivateIdbCache,
} from '../services/idbCache';
import { getActiveCacheUid, onCacheUidChange } from './cacheScope';

const DB_NAME = 'sigre_swr_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'entries';
const SESSION_FALLBACK_PREFIX = 'sigre_swr_fb::';
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days max stale window (freshness governed by syncReceiptStore)

export interface SwrCacheEntry<T = any> {
  key: string;
  table: string;
  data: T;
  updatedAt: number;
}

const memoryL1 = new Map<string, SwrCacheEntry>();
const tableKeysIndex = new Map<string, Set<string>>();
const inFlightReads = new Map<string, Promise<any>>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let idbUnavailable = false;

onCacheUidChange(() => {
  memoryL1.clear();
  tableKeysIndex.clear();
  inFlightReads.clear();
});

function getScopedTableTag(table: string): string {
  const norm = String(table || '').trim().toLowerCase();
  return `${getActiveCacheUid()}::${norm}`;
}

export { markScopeWriteConfirmed, shouldAcceptReadForScope };

/**
 * Deduplicates simultaneous identical read requests by sharing the same in-flight Promise.
 */
export function dedupeInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = inFlightReads.get(key);
  if (existing) return existing as Promise<T>;
  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      if (inFlightReads.get(key) === promise) {
        inFlightReads.delete(key);
      }
    });
  inFlightReads.set(key, promise);
  return promise;
}

function trackTableKey(tableOrScopedTag: string, key: string): void {
  const norm = String(tableOrScopedTag || '').trim().toLowerCase();
  if (!norm) return;
  const scopedTag = norm.includes('::') ? norm : getScopedTableTag(norm);
  let set = tableKeysIndex.get(scopedTag);
  if (!set) {
    set = new Set<string>();
    tableKeysIndex.set(scopedTag, set);
  }
  set.add(key);
}

function openSwrDb(): Promise<IDBDatabase | null> {
  if (idbUnavailable || typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('by_table', 'table', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        idbUnavailable = true;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      idbUnavailable = true;
      resolve(null);
    }
  });

  return dbPromise;
}

function readSessionFallback<T>(key: string): SwrCacheEntry<T> | null {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${SESSION_FALLBACK_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.updatedAt === 'number' && 'data' in parsed) {
      return parsed as SwrCacheEntry<T>;
    }
  } catch {}
  return null;
}

function writeSessionFallback<T>(entry: SwrCacheEntry<T>): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
  try {
    const json = JSON.stringify(entry);
    // Keep sessionStorage fallback lean (< 120 KB per key) so quota is never exceeded
    if (json.length <= 120_000) {
      sessionStorage.setItem(`${SESSION_FALLBACK_PREFIX}${entry.key}`, json);
    }
  } catch {}
}

function removeSessionFallbackByTable(scopedTableTag: string): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(`${SESSION_FALLBACK_PREFIX}${scopedTableTag}::`)) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {}
}

/**
 * Synchronous L1 read for instant 0ms first paint inside React components/subscriptions.
 */
export function getSwrSync<T = any>(key: string, maxAgeMs: number = DEFAULT_MAX_AGE_MS): T | null {
  const hit = memoryL1.get(key);
  if (hit && Date.now() - hit.updatedAt <= maxAgeMs) {
    return hit.data as T;
  }
  const fb = readSessionFallback<T>(key);
  if (fb && Date.now() - fb.updatedAt <= maxAgeMs) {
    memoryL1.set(key, fb);
    trackTableKey(fb.table, key);
    return fb.data;
  }
  return null;
}

/**
 * Synchronous L1 lookup for a single record by ID across cached lists of `table`.
 * Used to avoid redundant sequential GET-before-UPDATE network round-trips.
 */
export function findSwrRecordById<T extends Record<string, any>>(
  table: string,
  recordId: string,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): T | null {
  const normTable = String(table || '').trim().toLowerCase();
  const cleanId = String(recordId || '').trim();
  if (!normTable || !cleanId) return null;

  const scopedTag = getScopedTableTag(normTable);
  const now = Date.now();
  const keys = tableKeysIndex.get(scopedTag);
  const checkEntry = (entry: SwrCacheEntry | undefined): T | null => {
    if (!entry || now - entry.updatedAt > maxAgeMs) return null;
    if (Array.isArray(entry.data)) {
      const found = entry.data.find((item: any) => String(item?.id || '').trim() === cleanId);
      if (found && typeof found === 'object') return found as T;
    } else if (entry.data && typeof entry.data === 'object' && String((entry.data as any).id || '').trim() === cleanId) {
      return entry.data as T;
    }
    return null;
  };

  if (keys) {
    for (const k of keys) {
      const match = checkEntry(memoryL1.get(k));
      if (match) return match;
    }
  }
  for (const [k, entry] of memoryL1.entries()) {
    if (entry.table === scopedTag || k.startsWith(`${scopedTag}::`)) {
      const match = checkEntry(entry);
      if (match) return match;
    }
  }
  return null;
}

/**
 * Asynchronous lookup checking L1 memory, then IndexedDB `by_table` snapshots (~1-2ms),
 * avoiding slow HTTP GET round-trips before UPDATE on freshly reloaded sessions.
 */
export async function findSwrRecordByIdAsync<T extends Record<string, any>>(
  table: string,
  recordId: string,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<T | null> {
  const syncHit = findSwrRecordById<T>(table, recordId, maxAgeMs);
  if (syncHit) return syncHit;

  const normTable = String(table || '').trim().toLowerCase();
  const cleanId = String(recordId || '').trim();
  if (!normTable || !cleanId) return null;

  const scopedTag = getScopedTableTag(normTable);
  const db = await openSwrDb();
  if (!db) return null;

  return new Promise<T | null>((resolve) => {
    try {
      const now = Date.now();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('by_table');
      const req = index.getAll(IDBKeyRange.only(scopedTag));
      req.onsuccess = () => {
        const entries = Array.isArray(req.result) ? (req.result as SwrCacheEntry[]) : [];
        for (const entry of entries) {
          if (!entry || now - entry.updatedAt > maxAgeMs) continue;
          memoryL1.set(entry.key, entry);
          trackTableKey(scopedTag, entry.key);
          if (Array.isArray(entry.data)) {
            const found = entry.data.find((item: any) => String(item?.id || '').trim() === cleanId);
            if (found && typeof found === 'object') {
              resolve(found as T);
              return;
            }
          } else if (entry.data && typeof entry.data === 'object' && String((entry.data as any).id || '').trim() === cleanId) {
            resolve(entry.data as T);
            return;
          }
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Asynchronous read checking L1 -> IndexedDB -> sessionStorage fallback.
 */
export async function getSwrCache<T = any>(
  key: string,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<T | null> {
  const syncHit = getSwrSync<T>(key, maxAgeMs);
  if (syncHit !== null) return syncHit;

  const db = await openSwrDb();
  if (!db) return null;

  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const entry = req.result as SwrCacheEntry<T> | undefined;
        if (!entry || Date.now() - entry.updatedAt > maxAgeMs) {
          resolve(null);
          return;
        }
        memoryL1.set(key, entry);
        trackTableKey(entry.table, key);
        resolve(entry.data);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Returns the newest non-empty cached array snapshot for `table` (active UID scope)
 * across L1 memory and IndexedDB `by_table`, regardless of query parameter suffixes.
 */
export async function getLatestSwrTableSnapshot<T = any>(
  table: string,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<T[] | null> {
  const normTable = String(table || '').trim().toLowerCase();
  if (!normTable) return null;
  const scopedTag = getScopedTableTag(normTable);
  const now = Date.now();

  let bestEntry: SwrCacheEntry<T[]> | null = null;
  for (const [k, entry] of memoryL1.entries()) {
    if (entry.table !== scopedTag && !k.startsWith(`${scopedTag}::`)) continue;
    if (!Array.isArray(entry.data) || entry.data.length === 0) continue;
    if (now - entry.updatedAt > maxAgeMs) continue;
    if (!bestEntry || entry.updatedAt > bestEntry.updatedAt) {
      bestEntry = entry as SwrCacheEntry<T[]>;
    }
  }
  if (bestEntry) return bestEntry.data;

  const db = await openSwrDb();
  if (!db) return null;

  return new Promise<T[] | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('by_table');
      const req = index.getAll(IDBKeyRange.only(scopedTag));
      req.onsuccess = () => {
        const entries = Array.isArray(req.result) ? (req.result as SwrCacheEntry<T[]>[]) : [];
        let newest: SwrCacheEntry<T[]> | null = null;
        for (const entry of entries) {
          if (!entry || !Array.isArray(entry.data) || entry.data.length === 0) continue;
          if (now - entry.updatedAt > maxAgeMs) continue;
          memoryL1.set(entry.key, entry);
          trackTableKey(scopedTag, entry.key);
          if (!newest || entry.updatedAt > newest.updatedAt) {
            newest = entry;
          }
        }
        resolve(newest ? newest.data : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Persists fresh snapshot to L1 Map, IndexedDB, and (if compact) sessionStorage fallback.
 */
export async function setSwrCache<T = any>(table: string, key: string, data: T): Promise<void> {
  const scopedTag = getScopedTableTag(table);
  const entry: SwrCacheEntry<T> = {
    key,
    table: scopedTag,
    data,
    updatedAt: Date.now(),
  };

  memoryL1.set(key, entry);
  trackTableKey(scopedTag, key);
  writeSessionFallback(entry);

  const db = await openSwrDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Immediately invalidates ALL cached entries belonging to `table` for the active UID
 * in L1, IndexedDB, and sessionStorage.
 */
export function invalidateSwrTable(table: string): void {
  const normTable = String(table || '').trim().toLowerCase();
  if (!normTable) return;
  const scopedTag = getScopedTableTag(normTable);

  const keys = tableKeysIndex.get(scopedTag);
  if (keys) {
    keys.forEach((k) => memoryL1.delete(k));
    keys.clear();
  }
  for (const [k, v] of Array.from(memoryL1.entries())) {
    if (v.table === scopedTag || k.startsWith(`${scopedTag}::`)) {
      memoryL1.delete(k);
    }
  }
  removeSessionFallbackByTable(scopedTag);

  void openSwrDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('by_table');
      const range = IDBKeyRange.only(scopedTag);
      const cursorReq = index.openKeyCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          store.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
    } catch {}
  });
}

/**
 * Patches all in-memory L1 and IndexedDB L2 list caches for `table` (active UID scope)
 * with the exact row returned by Supabase, so edits survive reload (F5).
 */
export function upsertSwrRecord<T extends Record<string, any>>(table: string, record: T): void {
  const normTable = String(table || '').trim().toLowerCase();
  const recordId = String(record?.id || '').trim();
  if (!normTable || !recordId) return;

  const scopedTag = getScopedTableTag(normTable);
  const now = Date.now();
  markScopeWriteConfirmed(normTable, now);
  idbUpsertRecord(normTable, record);
  const touchedKeys: SwrCacheEntry[] = [];

  for (const [k, entry] of Array.from(memoryL1.entries())) {
    if (entry.table !== scopedTag && !k.startsWith(`${scopedTag}::`)) continue;
    if (!Array.isArray(entry.data)) continue;
    const idx = entry.data.findIndex((item: any) => String(item?.id || '').trim() === recordId);
    const nextList =
      idx >= 0
        ? entry.data.map((item: any, i: number) => (i === idx ? { ...item, ...record } : item))
        : [record, ...entry.data];
    const updatedEntry: SwrCacheEntry = {
      ...entry,
      data: nextList,
      updatedAt: now,
    };
    memoryL1.set(k, updatedEntry);
    trackTableKey(scopedTag, k);
    writeSessionFallback(updatedEntry);
    touchedKeys.push(updatedEntry);
  }

  // Always keep a zero-ms per-record L1 entry scoped by UID so rapid write->update sequences never hit HTTP GET
  const docKey = `${scopedTag}::doc::${recordId}`;
  const existingDocEntry = memoryL1.get(docKey);
  const mergedDoc =
    existingDocEntry?.data && typeof existingDocEntry.data === 'object'
      ? { ...(existingDocEntry.data as Record<string, any>), ...record }
      : record;
  const docEntry: SwrCacheEntry = { key: docKey, table: scopedTag, data: mergedDoc, updatedAt: now };
  memoryL1.set(docKey, docEntry);
  trackTableKey(scopedTag, docKey);
  touchedKeys.push(docEntry);

  if (touchedKeys.length > 0) {
    void openSwrDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const entry of touchedKeys) {
          store.put(entry);
        }
      } catch {}
    });
  }
}

/**
 * Removes a confirmed deleted record from all L1/L2 cached lists for `table`
 * and advances the anti-reversion write timestamp barrier.
 */
export function deleteSwrRecord(table: string, recordId: string): void {
  const normTable = String(table || '').trim().toLowerCase();
  const cleanId = String(recordId || '').trim();
  if (!normTable || !cleanId) return;

  const scopedTag = getScopedTableTag(normTable);
  const now = Date.now();
  markScopeWriteConfirmed(normTable, now);
  idbDeleteRecord(normTable, cleanId);
  memoryL1.delete(`${scopedTag}::doc::${cleanId}`);
  const touchedKeys: SwrCacheEntry[] = [];

  for (const [k, entry] of Array.from(memoryL1.entries())) {
    if (entry.table !== scopedTag && !k.startsWith(`${scopedTag}::`)) continue;
    if (!Array.isArray(entry.data)) continue;
    const nextList = entry.data.filter((item: any) => String(item?.id || '').trim() !== cleanId);
    if (nextList.length === entry.data.length) continue;
    const updatedEntry: SwrCacheEntry = { ...entry, data: nextList, updatedAt: now };
    memoryL1.set(k, updatedEntry);
    writeSessionFallback(updatedEntry);
    touchedKeys.push(updatedEntry);
  }

  if (touchedKeys.length > 0) {
    void openSwrDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const entry of touchedKeys) store.put(entry);
      } catch {}
    });
  }
}

/**
 * Clears the entire SWR cache (used on explicit manual full cloud refresh or logout).
 */
export function clearAllSwrCache(): void {
  memoryL1.clear();
  tableKeysIndex.clear();
  inFlightReads.clear();
  clearPrivateIdbCache();
  if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(SESSION_FALLBACK_PREFIX)) {
          sessionStorage.removeItem(k);
        }
      }
    } catch {}
  }
  void openSwrDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
    } catch {}
  });
}

/**
 * Builds a deterministic UID-scoped SWR cache key for a table + filter/order/limit combination.
 * Uses `guest` fallback for public / unauthenticated flows.
 */
export function buildSwrKey(
  table: string,
  params?: Record<string, unknown>
): string {
  const scopedTag = getScopedTableTag(table);
  if (!params) return `${scopedTag}::all`;
  try {
    const stable = Object.keys(params)
      .sort()
      .reduce<Record<string, unknown>>((acc, k) => {
        const val = params[k];
        if (val !== undefined && val !== null) acc[k] = val;
        return acc;
      }, {});
    return `${scopedTag}::${JSON.stringify(stable)}`;
  } catch {
    return `${scopedTag}::default`;
  }
}

/**
 * High-level Stale-While-Revalidate helper:
 * 1. Emits cached data immediately if present (0ms from L1 or ~2ms from IndexedDB).
 * 2. If `freshTtlMs` is provided and the cached entry is still within that fresh window
 *    (and not superseded by a newer local write), returns immediately with ZERO network calls.
 * 3. Otherwise, runs `fetcher()` silently, persists the fresh snapshot, and emits fresh data.
 */
export async function swrFetch<T>(options: {
  table: string;
  key: string;
  fetcher: () => Promise<T>;
  onData: (data: T, meta: { fromCache: boolean }) => void;
  maxAgeMs?: number;
  freshTtlMs?: number;
  skipCacheIfEmptyArray?: boolean;
}): Promise<T> {
  const {
    table,
    key,
    fetcher,
    onData,
    maxAgeMs = DEFAULT_MAX_AGE_MS,
    freshTtlMs = 0,
    skipCacheIfEmptyArray = true,
  } = options;

  // 0. Fresh-window fast path (L1 or sessionStorage): skip network entirely when still fresh
  if (freshTtlMs > 0) {
    const l1Entry = memoryL1.get(key) || readSessionFallback<T>(key);
    if (
      l1Entry &&
      Date.now() - l1Entry.updatedAt <= freshTtlMs &&
      shouldAcceptReadForScope(table, l1Entry.updatedAt) &&
      !(skipCacheIfEmptyArray && Array.isArray(l1Entry.data) && l1Entry.data.length === 0)
    ) {
      if (!memoryL1.has(key)) {
        memoryL1.set(key, l1Entry);
        trackTableKey(l1Entry.table || getScopedTableTag(table), key);
      }
      onData(l1Entry.data as T, { fromCache: true });
      return l1Entry.data as T;
    }
  }

  // 1. Instant L1 sync paint
  const l1 = getSwrSync<T>(key, maxAgeMs);
  let emittedCache = false;
  if (l1 !== null) {
    emittedCache = true;
    onData(l1, { fromCache: true });
  } else {
    // 2. Fast IndexedDB read (and skip network if IDB entry is still inside freshTtlMs)
    if (freshTtlMs > 0) {
      const idbFresh = await getSwrCache<T>(key, freshTtlMs);
      const hydratedL1 = memoryL1.get(key);
      if (
        idbFresh !== null &&
        hydratedL1 &&
        Date.now() - hydratedL1.updatedAt <= freshTtlMs &&
        shouldAcceptReadForScope(table, hydratedL1.updatedAt) &&
        !(skipCacheIfEmptyArray && Array.isArray(idbFresh) && idbFresh.length === 0)
      ) {
        onData(idbFresh, { fromCache: true });
        return idbFresh;
      }
    }
    void getSwrCache<T>(key, maxAgeMs).then((idbData) => {
      if (!emittedCache && idbData !== null) {
        emittedCache = true;
        onData(idbData, { fromCache: true });
      }
    });
  }

  // 3. Silent background network revalidation (deduplicated + anti-reversion guarded)
  const readStartedAt = Date.now();
  const fresh = await dedupeInFlight(`swr::${key}`, fetcher);
  emittedCache = true;
  if (!shouldAcceptReadForScope(table, readStartedAt)) {
    const newer = getSwrSync<T>(key, maxAgeMs);
    if (newer !== null) {
      return newer;
    }
  }
  const shouldStore =
    fresh !== null &&
    fresh !== undefined &&
    !(skipCacheIfEmptyArray && Array.isArray(fresh) && fresh.length === 0);

  if (shouldStore) {
    void setSwrCache(table, key, fresh);
  }
  onData(fresh, { fromCache: false });
  return fresh;
}
