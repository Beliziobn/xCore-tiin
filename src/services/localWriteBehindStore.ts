/**
 * Local-First / Write-Behind Store in IndexedDB (UID-scoped with `guest` fallback).
 *
 * Responsibilities:
 * 1. Persist heavy form drafts in IndexedDB (`drafts` store), keeping `localStorage`
 *    strictly for lightweight metadata (`updatedAt`, `hasDraft`).
 * 2. Maintain a UID-scoped `dirty_buffer` store with snapshot base (`baseHash`,
 *    `baseUpdatedAtMs`), debounce/maxWait coalescing, and automatic no-op cancellation
 *    when the user reverts back to the base snapshot.
 * 3. Guard incoming Realtime/pull snapshots by `updated_at` so pending local `dirty`
 *    edits are NEVER silently overwritten (emits `sigre-sync-conflict` on true conflicts).
 * 4. Guarantee Guardrail 3: Official acts (matrículas, service/declaration emissions,
 *    approvals, submitted mini-pautas, attendance locks) NEVER enter `dirty_buffer`
 *    and are dispatched immediately with an `idempotencyKey`.
 */

import { buildScopedStorageKey, getActiveCacheUid, onCacheUidChange } from '../utils/cacheScope';
import {
  computeNormalizedPayloadHash,
  isOfficialActWrite,
  recordConfirmedDocHash,
} from '../utils/writeNoOpGuard';

const LOCAL_FIRST_DB_NAME = 'sigre_local_first_v1';
const LOCAL_FIRST_DB_VERSION = 1;
const STORE_DRAFTS = 'drafts';
const STORE_DIRTY = 'dirty_buffer';
const DRAFT_META_PREFIX = 'sigre_draft_meta_v1::';

const DEFAULT_DEBOUNCE_MS = 1_200;
const DEFAULT_MAX_WAIT_MS = 4_000;

export interface ScopedDraftRecord<T = any> {
  scopedKey: string; // `<uid>::<draftId>`
  uid: string;
  draftId: string;
  data: T;
  updatedAt: number;
}

export type DirtyEntryStatus = 'dirty' | 'flushing' | 'conflict';

export interface DirtyBufferEntry<T extends Record<string, any> = Record<string, any>> {
  scopedKey: string; // `<uid>::<table>::<docId>`
  uid: string;
  table: string;
  docId: string;
  baseHash: string;
  baseUpdatedAtMs: number;
  payload: T;
  payloadHash: string;
  localUpdatedAtMs: number;
  firstDirtyAtMs: number;
  status: DirtyEntryStatus;
  conflictRemote?: Record<string, any> | null;
}

export interface DirtyFlushResult {
  ok: boolean;
  data?: Record<string, any> | null;
  error?: string;
  noOp?: boolean;
  queued?: boolean;
  offline?: boolean;
}

export type DirtyFlushExecutor = (
  table: string,
  docId: string,
  payload: Record<string, any>
) => Promise<DirtyFlushResult>;

export type ConflictResolutionResult<T> =
  | { action: 'accept_remote'; record: T }
  | { action: 'preserve_local'; record: T }
  | { action: 'conflict_preserve_local'; record: T; remote: T };

const draftsMem = new Map<string, ScopedDraftRecord>();
const dirtyMem = new Map<string, DirtyBufferEntry>();
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightOfficialActs = new Map<string, Promise<any>>();

let dbPromise: Promise<IDBDatabase | null> | null = null;
let idbBlocked = false;
let registeredFlushExecutor: DirtyFlushExecutor | null = null;
let lifecycleHooksAttached = false;

onCacheUidChange(() => {
  // Clear pending timers & in-memory view for previous account (IndexedDB remains isolated per UID)
  debounceTimers.forEach((t) => clearTimeout(t));
  debounceTimers.clear();
  draftsMem.clear();
  dirtyMem.clear();
});

function openLocalFirstDb(): Promise<IDBDatabase | null> {
  if (idbBlocked || typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(LOCAL_FIRST_DB_NAME, LOCAL_FIRST_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          const draftsStore = db.createObjectStore(STORE_DRAFTS, { keyPath: 'scopedKey' });
          draftsStore.createIndex('by_uid', 'uid', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_DIRTY)) {
          const dirtyStore = db.createObjectStore(STORE_DIRTY, { keyPath: 'scopedKey' });
          dirtyStore.createIndex('by_uid', 'uid', { unique: false });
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
  return dbPromise;
}

function makeDirtyScopedKey(table: string, docId: string, uidOverride?: string): string {
  const uid = uidOverride || getActiveCacheUid();
  return `${uid}::${String(table || '').trim().toLowerCase()}::${String(docId || '').trim()}`;
}

export function parseRecordUpdatedAtMs(record: Record<string, any> | null | undefined): number {
  if (!record || typeof record !== 'object') return 0;
  if (typeof record._updatedAt === 'number' && Number.isFinite(record._updatedAt) && record._updatedAt > 0) {
    return record._updatedAt;
  }
  if (typeof record.updated_at_ms === 'number' && Number.isFinite(record.updated_at_ms) && record.updated_at_ms > 0) {
    return record.updated_at_ms;
  }
  const iso = record.updatedAt || record.updated_at || record.atualizadoEm;
  if (typeof iso === 'string' && iso.trim()) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

// ============================================================================
// 1. UID-SCOPED DRAFTS IN INDEXEDDB (lightweight metadata only in localStorage)
// ============================================================================

function writeDraftMetaPointer(draftId: string, present: boolean, updatedAt: number): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const metaKey = buildScopedStorageKey(`${DRAFT_META_PREFIX}${draftId}`);
    if (!present) {
      localStorage.removeItem(metaKey);
    } else {
      localStorage.setItem(metaKey, JSON.stringify({ hasDraft: true, updatedAt }));
    }
  } catch {
    // Silent fallback when localStorage is unavailable or full
  }
}

export async function saveScopedDraftIdb<T = any>(draftId: string, data: T): Promise<void> {
  const cleanDraftId = String(draftId || '').trim();
  if (!cleanDraftId) return;
  const uid = getActiveCacheUid();
  const scopedKey = `${uid}::${cleanDraftId}`;
  const now = Date.now();
  const entry: ScopedDraftRecord<T> = {
    scopedKey,
    uid,
    draftId: cleanDraftId,
    data,
    updatedAt: now,
  };
  draftsMem.set(scopedKey, entry);
  writeDraftMetaPointer(cleanDraftId, true, now);

  const db = await openLocalFirstDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadScopedDraftIdb<T = any>(draftId: string): Promise<T | null> {
  const cleanDraftId = String(draftId || '').trim();
  if (!cleanDraftId) return null;
  const uid = getActiveCacheUid();
  const scopedKey = `${uid}::${cleanDraftId}`;

  const memHit = draftsMem.get(scopedKey);
  if (memHit) return memHit.data as T;

  const db = await openLocalFirstDb();
  if (!db) return null;

  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const req = tx.objectStore(STORE_DRAFTS).get(scopedKey);
      req.onsuccess = () => {
        const found = req.result as ScopedDraftRecord<T> | undefined;
        if (!found) {
          resolve(null);
          return;
        }
        draftsMem.set(scopedKey, found);
        resolve(found.data);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteScopedDraftIdb(draftId: string): Promise<void> {
  const cleanDraftId = String(draftId || '').trim();
  if (!cleanDraftId) return;
  const uid = getActiveCacheUid();
  const scopedKey = `${uid}::${cleanDraftId}`;
  draftsMem.delete(scopedKey);
  writeDraftMetaPointer(cleanDraftId, false, 0);

  const db = await openLocalFirstDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).delete(scopedKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ============================================================================
// 2. DIRTY BUFFER + WRITE-BEHIND COALESCING (IndexedDB-backed, UID-scoped)
// ============================================================================

function persistDirtyEntryToIdb(entry: DirtyBufferEntry): void {
  void openLocalFirstDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_DIRTY, 'readwrite');
      tx.objectStore(STORE_DIRTY).put(entry);
    } catch {}
  });
}

function removeDirtyEntryFromIdb(scopedKey: string): void {
  void openLocalFirstDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_DIRTY, 'readwrite');
      tx.objectStore(STORE_DIRTY).delete(scopedKey);
    } catch {}
  });
}

export function registerDirtyFlushExecutor(executor: DirtyFlushExecutor): void {
  registeredFlushExecutor = executor;
  attachDirtyLifecycleHooks();
}

function attachDirtyLifecycleHooks(): void {
  if (lifecycleHooksAttached || typeof window === 'undefined') return;
  lifecycleHooksAttached = true;

  const triggerFlush = () => {
    void flushAllDirtyEdits();
  };
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('online', triggerFlush);
    window.addEventListener('sigre-network-reconnected', triggerFlush);
    window.addEventListener('sigre-supabase-ready', triggerFlush);
    window.addEventListener('pagehide', triggerFlush);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        triggerFlush();
      }
    });
  }
}

export function clearDirtyEntry(table: string, docId: string): void {
  const scopedKey = makeDirtyScopedKey(table, docId);
  const timer = debounceTimers.get(scopedKey);
  if (timer) {
    clearTimeout(timer);
    debounceTimers.delete(scopedKey);
  }
  dirtyMem.delete(scopedKey);
  removeDirtyEntryFromIdb(scopedKey);
}

export function getDirtyEntry<T extends Record<string, any> = Record<string, any>>(
  table: string,
  docId: string
): DirtyBufferEntry<T> | null {
  const entry = dirtyMem.get(makeDirtyScopedKey(table, docId));
  return entry ? (entry as DirtyBufferEntry<T>) : null;
}

export function getDirtyEntriesForTable(table: string): DirtyBufferEntry[] {
  const normTable = String(table || '').trim().toLowerCase();
  const uid = getActiveCacheUid();
  const results: DirtyBufferEntry[] = [];
  for (const entry of dirtyMem.values()) {
    if (entry.uid === uid && entry.table === normTable) {
      results.push(entry);
    }
  }
  return results;
}

export function getPendingDirtyCount(): number {
  const uid = getActiveCacheUid();
  let count = 0;
  for (const entry of dirtyMem.values()) {
    if (entry.uid === uid && (entry.status === 'dirty' || entry.status === 'flushing')) {
      count += 1;
    }
  }
  return count;
}

export async function hydrateDirtyBufferFromIdb(): Promise<DirtyBufferEntry[]> {
  const uid = getActiveCacheUid();
  const db = await openLocalFirstDb();
  if (!db) return Array.from(dirtyMem.values()).filter((e) => e.uid === uid);

  return new Promise<DirtyBufferEntry[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_DIRTY, 'readonly');
      const idx = tx.objectStore(STORE_DIRTY).index('by_uid');
      const req = idx.getAll(IDBKeyRange.only(uid));
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as DirtyBufferEntry[]) : [];
        for (const item of list) {
          if (item?.scopedKey && !dirtyMem.has(item.scopedKey)) {
            dirtyMem.set(item.scopedKey, item);
          }
        }
        resolve(Array.from(dirtyMem.values()).filter((e) => e.uid === uid));
      };
      req.onerror = () => resolve(Array.from(dirtyMem.values()).filter((e) => e.uid === uid));
    } catch {
      resolve(Array.from(dirtyMem.values()).filter((e) => e.uid === uid));
    }
  });
}

/**
 * Generates a deterministic/safe idempotency key for official acts.
 */
export function buildOfficialActIdempotencyKey(
  scope: string,
  payload: Record<string, any>
): string {
  const existingKey = String(payload?.idempotencyKey || '').trim();
  if (existingKey) return existingKey;
  const uid = getActiveCacheUid();
  const normScope = String(scope || 'act').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const contentHash = computeNormalizedPayloadHash(payload).replace(/[^a-z0-9]/gi, '').slice(0, 14);
  return `act-${uid.slice(0, 16)}-${normScope}-${contentHash}`;
}

/**
 * Executes an official act IMMEDIATELY (0ms delay, NEVER enters dirty_buffer)
 * while deduplicating concurrent identical double-clicks via `idempotencyKey`.
 */
export function runOfficialActImmediate<T>(
  scope: string,
  payload: Record<string, any>,
  executor: (idempotencyKey: string) => Promise<T>
): Promise<T> {
  const idempotencyKey = buildOfficialActIdempotencyKey(scope, payload);
  const existing = inFlightOfficialActs.get(idempotencyKey);
  if (existing) return existing as Promise<T>;

  const promise = Promise.resolve()
    .then(() => executor(idempotencyKey))
    .finally(() => {
      if (inFlightOfficialActs.get(idempotencyKey) === promise) {
        inFlightOfficialActs.delete(idempotencyKey);
      }
    });

  inFlightOfficialActs.set(idempotencyKey, promise);
  return promise;
}

/**
 * Stages an editable draft/record update in the UID-scoped `dirty_buffer` with
 * snapshot-base no-op cancellation and debounce/maxWait coalescing.
 *
 * Guardrail 3: If `isOfficialActWrite(table, payload)` is true, this bypasses
 * `dirty_buffer` completely and dispatches IMMEDIATELY with an `idempotencyKey`.
 */
export async function stageDirtyEdit(options: {
  table: string;
  docId: string;
  payload: Record<string, any>;
  baseSnapshot?: Record<string, any> | null;
  debounceMs?: number;
  maxWaitMs?: number;
  executor?: DirtyFlushExecutor;
}): Promise<{
  status: 'buffered' | 'noop_cancelled' | 'official_immediate';
  idempotencyKey?: string;
  flushResult?: DirtyFlushResult;
}> {
  const normTable = String(options.table || '').trim().toLowerCase();
  const cleanId = String(options.docId || '').trim();
  const executor = options.executor || registeredFlushExecutor;

  // Guardrail 3: official acts NEVER wait in dirty_buffer
  if (isOfficialActWrite(normTable, options.payload)) {
    const idempotencyKey = buildOfficialActIdempotencyKey(`${normTable}:${cleanId}`, options.payload);
    const stamped = { ...options.payload, idempotencyKey };
    clearDirtyEntry(normTable, cleanId);
    if (!executor) {
      return { status: 'official_immediate', idempotencyKey };
    }
    const flushResult = await runOfficialActImmediate(`${normTable}:${cleanId}`, stamped, () =>
      executor(normTable, cleanId, stamped)
    );
    return { status: 'official_immediate', idempotencyKey, flushResult };
  }

  const uid = getActiveCacheUid();
  const scopedKey = makeDirtyScopedKey(normTable, cleanId, uid);
  const existing = dirtyMem.get(scopedKey);
  const now = Date.now();

  const baseHash = existing
    ? existing.baseHash
    : options.baseSnapshot
    ? computeNormalizedPayloadHash(options.baseSnapshot)
    : '';
  const baseUpdatedAtMs = existing
    ? existing.baseUpdatedAtMs
    : parseRecordUpdatedAtMs(options.baseSnapshot);

  const mergedPayload = existing
    ? { ...existing.payload, ...options.payload, id: cleanId }
    : { ...options.payload, id: cleanId };
  const payloadHash = computeNormalizedPayloadHash(mergedPayload);

  // No-Op guard against snapshot base: if edits reverted back to base, cancel cleanly!
  if (baseHash && payloadHash === baseHash) {
    clearDirtyEntry(normTable, cleanId);
    return { status: 'noop_cancelled' };
  }

  const entry: DirtyBufferEntry = {
    scopedKey,
    uid,
    table: normTable,
    docId: cleanId,
    baseHash,
    baseUpdatedAtMs,
    payload: mergedPayload,
    payloadHash,
    localUpdatedAtMs: Math.max(now, parseRecordUpdatedAtMs(mergedPayload)),
    firstDirtyAtMs: existing?.firstDirtyAtMs || now,
    status: 'dirty',
    conflictRemote: existing?.conflictRemote || null,
  };

  dirtyMem.set(scopedKey, entry);
  persistDirtyEntryToIdb(entry);

  const debounceMs = Math.max(50, options.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  const maxWaitMs = Math.max(debounceMs, options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
  const elapsedSinceFirst = now - entry.firstDirtyAtMs;

  const prevTimer = debounceTimers.get(scopedKey);
  if (prevTimer) {
    clearTimeout(prevTimer);
    debounceTimers.delete(scopedKey);
  }

  if (elapsedSinceFirst >= maxWaitMs) {
    void flushDirtyEntry(normTable, cleanId, executor || undefined);
  } else {
    const waitMs = Math.min(debounceMs, Math.max(50, maxWaitMs - elapsedSinceFirst));
    const timer = setTimeout(() => {
      debounceTimers.delete(scopedKey);
      void flushDirtyEntry(normTable, cleanId, executor || undefined);
    }, waitMs);
    if (typeof (timer as any).unref === 'function') {
      (timer as any).unref();
    }
    debounceTimers.set(scopedKey, timer);
  }

  return { status: 'buffered' };
}

export async function flushDirtyEntry(
  table: string,
  docId: string,
  executorOverride?: DirtyFlushExecutor
): Promise<DirtyFlushResult | null> {
  const normTable = String(table || '').trim().toLowerCase();
  const cleanId = String(docId || '').trim();
  const scopedKey = makeDirtyScopedKey(normTable, cleanId);
  const entry = dirtyMem.get(scopedKey);
  if (!entry || entry.status === 'flushing') return null;

  const executor = executorOverride || registeredFlushExecutor;
  if (!executor) return null;

  // Cancel if reverted to base snapshot before flush
  if (entry.baseHash && entry.payloadHash === entry.baseHash) {
    clearDirtyEntry(normTable, cleanId);
    return { ok: true, noOp: true, data: entry.payload };
  }

  const pendingTimer = debounceTimers.get(scopedKey);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    debounceTimers.delete(scopedKey);
  }

  const flushedHash = entry.payloadHash;
  entry.status = 'flushing';
  dirtyMem.set(scopedKey, entry);

  try {
    const res = await executor(normTable, cleanId, entry.payload);
    const latest = dirtyMem.get(scopedKey);
    if (res.ok && !res.offline && !res.queued) {
      if (res.data && typeof res.data === 'object') {
        recordConfirmedDocHash(normTable, cleanId, res.data);
      } else {
        recordConfirmedDocHash(normTable, cleanId, entry.payload);
      }
      // Only remove if no newer local edit happened while flushing
      if (latest && latest.payloadHash === flushedHash) {
        clearDirtyEntry(normTable, cleanId);
      } else if (latest) {
        latest.baseHash = flushedHash;
        latest.baseUpdatedAtMs = Date.now();
        latest.status = 'dirty';
        latest.conflictRemote = null;
        dirtyMem.set(scopedKey, latest);
        persistDirtyEntryToIdb(latest);
      }
    } else if (latest) {
      latest.status = 'dirty';
      dirtyMem.set(scopedKey, latest);
      persistDirtyEntryToIdb(latest);
    }
    return res;
  } catch (err: any) {
    const latest = dirtyMem.get(scopedKey);
    if (latest) {
      latest.status = 'dirty';
      dirtyMem.set(scopedKey, latest);
      persistDirtyEntryToIdb(latest);
    }
    return { ok: false, error: err?.message || 'Erro ao enviar buffer local.' };
  }
}

export async function flushAllDirtyEdits(
  executorOverride?: DirtyFlushExecutor
): Promise<{ flushed: number; failed: number }> {
  const uid = getActiveCacheUid();
  const entries = Array.from(dirtyMem.values()).filter(
    (e) => e.uid === uid && e.status === 'dirty'
  );
  if (entries.length === 0) return { flushed: 0, failed: 0 };

  let flushed = 0;
  let failed = 0;
  const concurrency = Math.min(4, entries.length);
  let cursor = 0;

  const runWorker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= entries.length) break;
      const entry = entries[idx];
      const res = await flushDirtyEntry(entry.table, entry.docId, executorOverride);
      if (res?.ok) flushed += 1;
      else if (res && !res.ok) failed += 1;
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
  return { flushed, failed };
}

// ============================================================================
// 3. CONFLICT GUARD BY `updated_at` (NEVER SILENTLY OVERWRITE PENDING DIRTY EDITS)
// ============================================================================

function emitConflictSignal(detail: {
  table: string;
  docId: string;
  localUpdatedAtMs: number;
  remoteUpdatedAtMs: number;
  local: Record<string, any>;
  remote: Record<string, any>;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('sigre-sync-conflict', { detail }));
  } catch {}
}

/**
 * Resolves an incoming remote record against any pending local `dirty` edit for `(uid, table, docId)`.
 * - If no dirty entry exists -> accepts remote.
 * - If remote content equals dirty payload -> clears dirty and accepts remote.
 * - If remote `updated_at` <= base/local -> preserves local dirty edit silently (remote is stale).
 * - If remote `updated_at` > baseUpdatedAtMs AND content differs -> flags conflict, stores
 *   `conflictRemote`, emits `sigre-sync-conflict`, and preserves local dirty edit without silent loss!
 */
export function resolveIncomingRecordAgainstDirty<T extends Record<string, any>>(
  table: string,
  remoteRecord: T
): ConflictResolutionResult<T> {
  const recordId = String(remoteRecord?.id || '').trim();
  if (!recordId) return { action: 'accept_remote', record: remoteRecord };

  const scopedKey = makeDirtyScopedKey(table, recordId);
  const dirty = dirtyMem.get(scopedKey);
  if (!dirty) return { action: 'accept_remote', record: remoteRecord };

  const remoteHash = computeNormalizedPayloadHash(remoteRecord);
  if (remoteHash === dirty.payloadHash) {
    clearDirtyEntry(table, recordId);
    return { action: 'accept_remote', record: remoteRecord };
  }

  const remoteMs = parseRecordUpdatedAtMs(remoteRecord);
  const isRemoteNewerThanBase =
    remoteMs > 0 && dirty.baseUpdatedAtMs > 0
      ? remoteMs > dirty.baseUpdatedAtMs
      : remoteMs > dirty.localUpdatedAtMs;

  if (isRemoteNewerThanBase) {
    dirty.status = 'conflict';
    dirty.conflictRemote = remoteRecord;
    dirtyMem.set(scopedKey, dirty);
    persistDirtyEntryToIdb(dirty);
    emitConflictSignal({
      table: dirty.table,
      docId: dirty.docId,
      localUpdatedAtMs: dirty.localUpdatedAtMs,
      remoteUpdatedAtMs: remoteMs,
      local: dirty.payload,
      remote: remoteRecord,
    });
    return {
      action: 'conflict_preserve_local',
      record: dirty.payload as T,
      remote: remoteRecord,
    };
  }

  return {
    action: 'preserve_local',
    record: dirty.payload as T,
  };
}

/**
 * Applies `resolveIncomingRecordAgainstDirty` across an incoming list snapshot so
 * `pull()` / Realtime never clobber pending local edits.
 */
export function guardIncomingListWithDirtyBuffer<T extends Record<string, any>>(
  table: string,
  remoteItems: T[]
): T[] {
  const dirtyForTable = getDirtyEntriesForTable(table);
  if (dirtyForTable.length === 0) return remoteItems;

  const dirtyById = new Map<string, DirtyBufferEntry>();
  for (const d of dirtyForTable) {
    dirtyById.set(d.docId, d);
  }

  const seenIds = new Set<string>();
  const guarded = remoteItems.map((item) => {
    const id = String(item?.id || '').trim();
    if (id) seenIds.add(id);
    if (!id || !dirtyById.has(id)) return item;
    return resolveIncomingRecordAgainstDirty(table, item).record;
  });

  // Preserve locally created dirty items not yet reflected in the remote snapshot
  for (const d of dirtyForTable) {
    if (!seenIds.has(d.docId)) {
      guarded.unshift(d.payload as T);
    }
  }
  return guarded;
}

/**
 * Explicit user/app conflict resolution: either keep local (re-stage to flush) or accept remote.
 */
export function resolveDirtyConflict(
  table: string,
  docId: string,
  choice: 'keep_local' | 'accept_remote'
): Record<string, any> | null {
  const scopedKey = makeDirtyScopedKey(table, docId);
  const entry = dirtyMem.get(scopedKey);
  if (!entry) return null;

  if (choice === 'accept_remote') {
    const remote = entry.conflictRemote || null;
    clearDirtyEntry(table, docId);
    if (remote) {
      recordConfirmedDocHash(table, docId, remote);
    }
    return remote;
  }

  // keep_local: advance baseUpdatedAtMs above conflictRemote and mark dirty for flush
  const remoteMs = parseRecordUpdatedAtMs(entry.conflictRemote);
  entry.baseUpdatedAtMs = Math.max(Date.now(), remoteMs + 1);
  entry.localUpdatedAtMs = Math.max(Date.now(), remoteMs + 2);
  entry.status = 'dirty';
  entry.conflictRemote = null;
  dirtyMem.set(scopedKey, entry);
  persistDirtyEntryToIdb(entry);
  return entry.payload;
}

export function clearAllDirtyBufferMemoryForTests(): void {
  debounceTimers.forEach((t) => clearTimeout(t));
  debounceTimers.clear();
  dirtyMem.clear();
  draftsMem.clear();
  inFlightOfficialActs.clear();
}
