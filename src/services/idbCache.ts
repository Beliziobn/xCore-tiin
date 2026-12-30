/**
 * Native IndexedDB Persistent Cache with Anti-Reversion Write Guard
 * Zero external dependencies (~120 lines).
 *
 * Key convention: `swr:<scope>:<key>` with `updatedAt` and schema `version`.
 *
 * Anti-Reversion Guarantee:
 * Every confirmed write records a `table -> lastWriteTs` barrier so any slower,
 * in-flight GET request that started BEFORE that write CANNOT overwrite the
 * freshly confirmed state or snapshot.
 */

import { getActiveCacheUid, onCacheUidChange } from '../utils/cacheScope';

const IDB_NAME = 'sigre_swr_idb_v2';
const IDB_SCHEMA_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days max stale window (freshness governed by syncReceiptStore)

export interface IdbSnapshotRecord<T = unknown> {
  key: string; // e.g. `swr:<uid>:schools:all`
  scope: string; // normalized `<uid>:<table>` domain name
  data: T;
  updatedAt: number;
  version: number;
}

const memCache = new Map<string, IdbSnapshotRecord>();
const lastConfirmedWriteByScope = new Map<string, number>();
let dbOpenPromise: Promise<IDBDatabase | null> | null = null;
let idbBlocked = false;

onCacheUidChange(() => {
  memCache.clear();
  lastConfirmedWriteByScope.clear();
});

function normalizeScope(scope: string): string {
  return String(scope || '').trim().toLowerCase();
}

function getScopedDomain(scope: string): string {
  const s = normalizeScope(scope);
  return `${getActiveCacheUid()}:${s}`;
}

export function buildIdbKey(scope: string, subKey: string = 'all'): string {
  const uid = getActiveCacheUid();
  const s = normalizeScope(scope);
  const prefix = `swr:${uid}:${s}:`;
  return subKey.startsWith(prefix) ? subKey : `${prefix}${subKey}`;
}

/**
 * Records the exact timestamp of a confirmed server write for `scope`.
 * Any read initiated BEFORE this timestamp must NOT overwrite cached data.
 */
export function markScopeWriteConfirmed(scope: string, ts: number = Date.now()): void {
  const s = getScopedDomain(scope);
  if (!normalizeScope(scope)) return;
  const prev = lastConfirmedWriteByScope.get(s) || 0;
  if (ts > prev) lastConfirmedWriteByScope.set(s, ts);
}

export function getScopeLastWriteTs(scope: string): number {
  return lastConfirmedWriteByScope.get(getScopedDomain(scope)) || 0;
}

/**
 * Returns `true` only if a read that STARTED at `readStartedAt` is newer than
 * the most recently confirmed server write on `scope`.
 */
export function shouldAcceptReadForScope(scope: string, readStartedAt: number): boolean {
  const lastWrite = getScopeLastWriteTs(scope);
  return lastWrite === 0 || readStartedAt >= lastWrite;
}

function openDb(): Promise<IDBDatabase | null> {
  if (idbBlocked || typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbOpenPromise) return dbOpenPromise;

  dbOpenPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_SCHEMA_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          const store = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
          store.createIndex('by_scope', 'scope', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        idbBlocked = true;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      idbBlocked = true;
      resolve(null);
    }
  });
  return dbOpenPromise;
}

export function idbGetSync<T = unknown>(
  key: string,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): T | null {
  const hit = memCache.get(key);
  if (!hit || hit.version !== IDB_SCHEMA_VERSION) return null;
  if (Date.now() - hit.updatedAt > maxAgeMs) return null;
  return hit.data as T;
}

export async function idbGet<T = unknown>(
  key: string,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<T | null> {
  const syncHit = idbGetSync<T>(key, maxAgeMs);
  if (syncHit !== null) return syncHit;

  const db = await openDb();
  if (!db) return null;

  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(key);
      req.onsuccess = () => {
        const entry = req.result as IdbSnapshotRecord<T> | undefined;
        if (!entry || entry.version !== IDB_SCHEMA_VERSION || Date.now() - entry.updatedAt > maxAgeMs) {
          resolve(null);
          return;
        }
        memCache.set(key, entry);
        resolve(entry.data);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet<T = unknown>(
  scope: string,
  key: string,
  data: T,
  options?: { isConfirmedWrite?: boolean }
): Promise<void> {
  const normScope = normalizeScope(scope);
  const scopedDomain = getScopedDomain(normScope);
  const fullKey = buildIdbKey(normScope, key);
  const now = Date.now();
  if (options?.isConfirmedWrite) {
    markScopeWriteConfirmed(normScope, now);
  }
  const entry: IdbSnapshotRecord<T> = {
    key: fullKey,
    scope: scopedDomain,
    data,
    updatedAt: now,
    version: IDB_SCHEMA_VERSION,
  };
  memCache.set(fullKey, entry);

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function idbDeleteScope(scope: string): void {
  const normScope = normalizeScope(scope);
  if (!normScope) return;
  const uid = getActiveCacheUid();
  const scopedDomain = `${uid}:${normScope}`;
  const keyPrefix = `swr:${uid}:${normScope}:`;
  for (const [k, v] of Array.from(memCache.entries())) {
    if (v.scope === scopedDomain || k.startsWith(keyPrefix)) {
      memCache.delete(k);
    }
  }
  void openDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const idx = store.index('by_scope');
      const cursorReq = idx.openKeyCursor(IDBKeyRange.only(scopedDomain));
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
 * Patches all cached list snapshots for `scope` with a confirmed server record
 * and advances the anti-reversion write timestamp barrier.
 */
export function idbUpsertRecord<T extends Record<string, any>>(scope: string, record: T): void {
  const normScope = normalizeScope(scope);
  const recordId = String(record?.id || '').trim();
  if (!normScope || !recordId) return;

  const uid = getActiveCacheUid();
  const scopedDomain = `${uid}:${normScope}`;
  const keyPrefix = `swr:${uid}:${normScope}:`;
  const now = Date.now();
  markScopeWriteConfirmed(normScope, now);
  const touched: IdbSnapshotRecord[] = [];

  for (const [k, entry] of Array.from(memCache.entries())) {
    if (entry.scope !== scopedDomain && !k.startsWith(keyPrefix)) continue;
    if (!Array.isArray(entry.data)) continue;
    const idx = entry.data.findIndex((it: any) => String(it?.id || '').trim() === recordId);
    const nextList =
      idx >= 0
        ? entry.data.map((it: any, i: number) => (i === idx ? { ...it, ...record } : it))
        : [record, ...entry.data];
    const nextEntry: IdbSnapshotRecord = {
      ...entry,
      data: nextList,
      updatedAt: now,
    };
    memCache.set(k, nextEntry);
    touched.push(nextEntry);
  }

  if (touched.length > 0) {
    void openDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
        const store = tx.objectStore(STORE_SNAPSHOTS);
        for (const item of touched) store.put(item);
      } catch {}
    });
  }
}

/**
 * Removes a confirmed deleted record from all cached lists for `scope`
 * and advances the anti-reversion write timestamp barrier.
 */
export function idbDeleteRecord(scope: string, recordId: string): void {
  const normScope = normalizeScope(scope);
  const cleanId = String(recordId || '').trim();
  if (!normScope || !cleanId) return;

  const uid = getActiveCacheUid();
  const scopedDomain = `${uid}:${normScope}`;
  const keyPrefix = `swr:${uid}:${normScope}:`;
  const now = Date.now();
  markScopeWriteConfirmed(normScope, now);
  const touched: IdbSnapshotRecord[] = [];

  for (const [k, entry] of Array.from(memCache.entries())) {
    if (entry.scope !== scopedDomain && !k.startsWith(keyPrefix)) continue;
    if (!Array.isArray(entry.data)) continue;
    const nextList = entry.data.filter((it: any) => String(it?.id || '').trim() !== cleanId);
    if (nextList.length === entry.data.length) continue;
    const nextEntry: IdbSnapshotRecord = { ...entry, data: nextList, updatedAt: now };
    memCache.set(k, nextEntry);
    touched.push(nextEntry);
  }

  if (touched.length > 0) {
    void openDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
        const store = tx.objectStore(STORE_SNAPSHOTS);
        for (const item of touched) store.put(item);
      } catch {}
    });
  }
}

/**
 * Clears all private cached snapshots (MUST be called on logout).
 */
export function clearPrivateIdbCache(): void {
  memCache.clear();
  lastConfirmedWriteByScope.clear();
  void openDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).clear();
    } catch {}
  });
}
