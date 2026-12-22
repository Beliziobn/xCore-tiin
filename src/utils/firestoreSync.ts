import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  getDoc,
  getDocFromServer,
  setDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  getCountFromServer,
  increment,
  Unsubscribe,
  QueryConstraint,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db, auth, OperationType } from '../firebase';
import type {
  PendingApplication,
  QuickServiceRequest,
  UserAccount,
  AdminSchool,
  AdminTeacher,
  AdminStudent,
  AdminDirector,
  TeacherRegistrationData,
  StudentRegistrationData,
  DirectorRegistrationData,
  DirectorTeacher,
  DirectorStudent,
  DirectorRoom,
  DirectorClass,
  SchoolAnnouncement,
  ChatMessage,
} from '../types';
import { defaultDisciplinasList } from '../data/teacherData';
import { extractFlatRegistrationData, stripNestedRegistrationData } from './svgSanitizer';
import { isExpressApiAvailable } from './apiAvailability';
import {
  areSameCanonicalSchool,
  deduplicateSchoolsCanonical,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
  isPlaceholderSchoolName,
  isRetiredDuplicateOrPlaceholderSchoolId,
  resolveCanonicalSchool,
} from './schoolMatcher';
import { isSupabaseConfigured } from '../supabase';
import {
  supabaseGetDoc,
  supabaseDocExists,
  supabaseSetDoc,
  supabaseDeleteDoc,
  supabaseBatchUpsert,
  supabaseDeleteAllFiltered,
  supabaseFetchCollectionCount,
  supabaseFetchCollectionPage,
  supabaseFetchCollectionPaginated,
  supabaseSubscribeCollection,
  supabaseSubscribeSingleDoc,
  supabaseIncrementDashboardStats,
  supabaseLookupByEmail,
  type SupabaseFilter,
} from './supabaseSync';

const APPLICATIONS_COL = 'applications';
const QUICK_REQUESTS_COL = 'quickRequests';
const USERS_COL = 'users';
const SCHOOLS_COL = 'schools';
const DIRECTORS_COL = 'directors';
const DME_STAFF_COL = 'dme_staff';
const STAFF_COL = 'staff';
const TEACHERS_COL = 'teachers';
const STUDENTS_COL = 'students';
const EFECTIVIDADE_COL = 'efectividade';
const DECLARACAO_SERVICO_COL = 'declaracao_servico';
const GRADES_COL = 'grades';
const ATTENDANCE_COL = 'attendance';
const ANNOUNCEMENTS_COL = 'announcements';
const ROOMS_COL = 'rooms';
const CLASSES_COL = 'classes';
const CHAT_MESSAGES_COL = 'chatMessages';
const GUIAS_FERIAS_COL = 'guias_ferias';
const GUIAS_COLOCACAO_COL = 'guias_colocacao';
const FICHAS_AVALIACAO_COL = 'fichas_avaliacao';
const CADASTRO_DOCENTE_COL = 'cadastro_docente';
const AUDIT_LOGS_COL = 'audit_logs';
const TOMBSTONES_COL = 'tombstones';
const STATS_COL = 'stats';
const DASHBOARD_STATS_DOC_ID = 'dashboard';

export const REALTIME_LISTENER_LIMIT = 20;
export const PAGINATION_PAGE_SIZE = 25;
export const ANNOUNCEMENTS_LIMIT = 15;
export const SCHOOLS_LIST_LIMIT = 60;

export interface CloudWriteResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export function notifyCloudWriteError(collectionName: string, message: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent('sigre-cloud-write-error', {
        detail: {
          collection: collectionName,
          message: message || 'Não foi possível gravar na base de dados na nuvem. Verifique a ligação e tente novamente.',
          timestamp: Date.now(),
        },
      })
    );
  } catch {}
}

function formatCloudWriteError(err: unknown, fallback: string): string {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').trim();
  if (code.includes('permission-denied') || msg.toLowerCase().includes('permission')) {
    return 'Permissão negada pelo servidor na nuvem ao gravar os dados. Verifique a sua sessão ou permissões.';
  }
  if (code.includes('resource-exhausted') || msg.toLowerCase().includes('quota')) {
    return 'Limite diário de escritas na nuvem atingido temporariamente. Os dados não foram confirmados no servidor.';
  }
  if (msg.toLowerCase().includes('timeout') || code.includes('unavailable')) {
    return 'Tempo limite excedido ao aguardar confirmação da nuvem. Verifique a ligação à internet e tente novamente.';
  }
  return msg ? `${fallback} (${msg})` : fallback;
}

async function awaitCloudWrite<T>(op: Promise<T>, timeoutMs: number = 12000): Promise<T> {
  return Promise.race([
    op,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Tempo limite excedido ao confirmar gravação no servidor na nuvem.')), timeoutMs)
    ),
  ]);
}
const ACTIVE_QUICK_REQUEST_STATUSES = [
  'PENDENTE',
  'EM_ANALISE',
  'AGUARDANDO_VAGA_DESTINO',
  'VAGA_CONFIRMADA',
] as const;

const DELETED_ENTITIES_KEY = 'sigre_deleted_entities_tombstones_v1';

const BANNED_ENTITY_IDS = new Set([
  'sch-1790810466749',
  'sch-1792936202845',
  'sige-113013',
  'usr_1790893847062',
  'dir-dossier-usr_1790893847062',
  'dir-dossier-usr_1793568518418',
  'usr_1793568518418',
  'std-1793571845753',
  'std-1793575332234',
  'std-1793568820276',
  'std-1794515948755',
  'std-1793574061873',
  'std-1793574186170',
  'efec-1792754014681-206',
  'efec-1792944193609-356',
  'efec-1792963605316-86',
  'usr_cand_01',
  'usr_test1',
  'app-professor-cand_01',
  'app-professor-test1',
  'guia-colocacao-default-1',
  'ficha-avaliacao-default-1',
]);

const SESSION_READ_QUOTA_KEY = 'sigre_fs_read_quota_until_v1';
const SESSION_WRITE_QUOTA_KEY = 'sigre_fs_write_quota_until_v1';

function readSessionCooldown(key: string): number {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return 0;
  try {
    const val = Number(sessionStorage.getItem(key) || '0');
    return Number.isFinite(val) && val > Date.now() ? val : 0;
  } catch {
    return 0;
  }
}

function writeSessionCooldown(key: string, untilMs: number): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
  try {
    if (untilMs > Date.now()) {
      sessionStorage.setItem(key, String(untilMs));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {}
}

let firestoreReadCooldownUntil = readSessionCooldown(SESSION_READ_QUOTA_KEY);
let firestoreWriteCooldownUntil = readSessionCooldown(SESSION_WRITE_QUOTA_KEY);

function notifyFirestoreQuotaStatus(readExhausted: boolean, writeExhausted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent('sigre-firestore-quota-status', {
        detail: { readExhausted, writeExhausted },
      })
    );
  } catch {}
}

export function isFirestoreQuotaError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    (msg.includes('quota') && !msg.includes('deadline')) ||
    msg.includes('free daily read units') ||
    msg.includes('free daily write units')
  );
}

export function isFirestoreReadQuotaExhausted(): boolean {
  if (isSupabaseConfigured()) return false;
  if (firestoreReadCooldownUntil === 0) {
    firestoreReadCooldownUntil = readSessionCooldown(SESSION_READ_QUOTA_KEY);
  }
  if (firestoreReadCooldownUntil === 0) return false;
  if (Date.now() >= firestoreReadCooldownUntil) {
    firestoreReadCooldownUntil = 0;
    writeSessionCooldown(SESSION_READ_QUOTA_KEY, 0);
    return false;
  }
  return true;
}

export function isFirestoreWriteQuotaExhausted(): boolean {
  if (isSupabaseConfigured()) return false;
  if (firestoreWriteCooldownUntil === 0) {
    firestoreWriteCooldownUntil = readSessionCooldown(SESSION_WRITE_QUOTA_KEY);
  }
  if (firestoreWriteCooldownUntil === 0) return false;
  if (Date.now() >= firestoreWriteCooldownUntil) {
    firestoreWriteCooldownUntil = 0;
    writeSessionCooldown(SESSION_WRITE_QUOTA_KEY, 0);
    return false;
  }
  return true;
}

export function isFirestoreQuotaExhausted(): boolean {
  return isFirestoreReadQuotaExhausted() || isFirestoreWriteQuotaExhausted();
}

export function markFirestoreQuotaIfExhausted(err: any, operation: 'read' | 'write' = 'read'): void {
  if (!isFirestoreQuotaError(err)) return;
  const msg = String(err?.message || err || '').toLowerCase();
  const isDailyFreeTierCap =
    msg.includes('free daily read units') || msg.includes('free daily write units');

  const isReadSpecific =
    msg.includes('read units') ||
    msg.includes('read quota') ||
    (operation === 'read' && !msg.includes('write units'));

  if (isReadSpecific) {
    const wasExhausted = isFirestoreReadQuotaExhausted();
    firestoreReadCooldownUntil = Date.now() + (isDailyFreeTierCap ? 10 * 60_000 : 120_000);
    writeSessionCooldown(SESSION_READ_QUOTA_KEY, firestoreReadCooldownUntil);
    if (!wasExhausted) {
      console.warn(
        '[Firestore] Cota diária gratuita de leituras atingida. A pausar subscrições em tempo real temporariamente e a operar em cache local.'
      );
      notifyFirestoreQuotaStatus(true, isFirestoreWriteQuotaExhausted());
    }
  } else {
    const wasWriteExhausted = isFirestoreWriteQuotaExhausted();
    firestoreWriteCooldownUntil = Date.now() + (isDailyFreeTierCap ? 10 * 60_000 : 60_000);
    writeSessionCooldown(SESSION_WRITE_QUOTA_KEY, firestoreWriteCooldownUntil);
    if (!wasWriteExhausted) {
      console.warn(
        '[Firestore] Cota diária gratuita de escritas atingida. A pausar escritas temporariamente.'
      );
      notifyFirestoreQuotaStatus(isFirestoreReadQuotaExhausted(), true);
    }
  }
}

function forwardNonQuotaSubscriptionError(
  err: unknown,
  onError?: (err: unknown) => void
): void {
  if (isFirestoreQuotaError(err)) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return;
  }
  onError?.(err);
}

function logFirestorePermissionOrQuotaError(
  err: unknown,
  operationType: OperationType,
  path: string
): void {
  markFirestoreQuotaIfExhausted(err, operationType === OperationType.WRITE || operationType === OperationType.CREATE || operationType === OperationType.UPDATE || operationType === OperationType.DELETE ? 'write' : 'read');
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.toLowerCase().includes('missing or insufficient permissions') || msg.toLowerCase().includes('permission-denied')) {
    const errInfo = {
      error: msg,
      operationType,
      path,
      authInfo: {
        userId: auth.currentUser?.uid,
        email: auth.currentUser?.email,
        emailVerified: auth.currentUser?.emailVerified,
        isAnonymous: auth.currentUser?.isAnonymous,
        tenantId: auth.currentUser?.tenantId,
      },
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
}

function resolveNowTimestamp(existingTs?: any): { nowTs: number; nowIso: string } {
  const numeric = typeof existingTs === 'number' && Number.isFinite(existingTs) && existingTs > 1_000_000_000_000
    ? existingTs
    : Date.now();
  return {
    nowTs: numeric,
    nowIso: new Date(numeric).toISOString(),
  };
}

// ============================================================================
// 0. QUOTA-SHIELD ENGINE (TTL READ CACHE, WRITE FINGERPRINTING & SERVER COUNTS)
// Reduz em até ~90% o consumo de leituras, escritas e updates em tempo real
// ============================================================================

const firestoreReadTtlCache = new Map<string, { value: any; expiresAt: number }>();
const firestoreInFlightReads = new Map<string, Promise<any>>();
const lastWrittenDocFingerprint = new Map<string, string>();
const SESSION_COUNT_CACHE_PREFIX = 'sigre_fs_cnt_v1::';
const DEFAULT_COLLECTION_CACHE_TTL_MS = 5 * 60 * 1000; // 5 min
const LONG_COLLECTION_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min
const COUNT_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min

function fnv1aHash(str: string): string {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function computeStablePayloadFingerprint(payload: Record<string, any>): string {
  try {
    const stripVolatile = (val: any): any => {
      if (val === null || val === undefined || typeof val !== 'object') return val;
      if (Array.isArray(val)) return val.map(stripVolatile);
      const out: Record<string, any> = {};
      const keys = Object.keys(val).sort();
      for (const k of keys) {
        if (k === '_updatedAt' || k === 'updatedAt') continue;
        out[k] = stripVolatile(val[k]);
      }
      return out;
    };
    return fnv1aHash(JSON.stringify(stripVolatile(payload)));
  } catch {
    return String(Date.now());
  }
}

function shouldSkipUnchangedWrite(colName: string, docId: string, payload: Record<string, any>): boolean {
  const key = `${colName}::${docId}`;
  const fp = computeStablePayloadFingerprint(payload);
  return lastWrittenDocFingerprint.get(key) === fp;
}

function markWrittenDocFingerprint(colName: string, docId: string, payload: Record<string, any>): void {
  const key = `${colName}::${docId}`;
  const fp = computeStablePayloadFingerprint(payload);
  lastWrittenDocFingerprint.set(key, fp);
  if (lastWrittenDocFingerprint.size > 2000) {
    const firstKey = lastWrittenDocFingerprint.keys().next().value;
    if (firstKey) lastWrittenDocFingerprint.delete(firstKey);
  }
}

export function invalidateFirestoreReadCache(colPrefix?: string): void {
  if (!colPrefix) {
    firestoreReadTtlCache.clear();
    return;
  }
  const needle = `${colPrefix}::`;
  for (const k of Array.from(firestoreReadTtlCache.keys())) {
    if (k.startsWith(needle) || k.startsWith(`count::${colPrefix}`) || k === colPrefix) {
      firestoreReadTtlCache.delete(k);
    }
  }
  if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
    try {
      const targetPrefix = `${SESSION_COUNT_CACHE_PREFIX}${colPrefix}`;
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(targetPrefix)) {
          sessionStorage.removeItem(k);
        }
      }
    } catch {}
  }
}

export function clearFirestoreQuotaCaches(): void {
  firestoreReadTtlCache.clear();
  firestoreInFlightReads.clear();
  lastWrittenDocFingerprint.clear();
  if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(SESSION_COUNT_CACHE_PREFIX)) {
          sessionStorage.removeItem(k);
        }
      }
    } catch {}
  }
}

async function cachedFirestoreRead<T>(
  cacheKey: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  options?: { persistInSession?: boolean; skipCacheIfEmptyArray?: boolean }
): Promise<T> {
  const now = Date.now();
  const cached = firestoreReadTtlCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.value as T;
  }

  if (options?.persistInSession && typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(`${SESSION_COUNT_CACHE_PREFIX}${cacheKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.expiresAt === 'number' && now < parsed.expiresAt) {
          firestoreReadTtlCache.set(cacheKey, { value: parsed.value, expiresAt: parsed.expiresAt });
          return parsed.value as T;
        }
      }
    } catch {}
  }

  const inflight = firestoreInFlightReads.get(cacheKey);
  if (inflight) {
    return inflight as Promise<T>;
  }

  const promise = fetcher()
    .then((result) => {
      const shouldCache =
        result !== null &&
        result !== undefined &&
        !(options?.skipCacheIfEmptyArray && Array.isArray(result) && result.length === 0);
      if (shouldCache) {
        const expiresAt = Date.now() + ttlMs;
        firestoreReadTtlCache.set(cacheKey, { value: result, expiresAt });
        if (options?.persistInSession && typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
          try {
            sessionStorage.setItem(
              `${SESSION_COUNT_CACHE_PREFIX}${cacheKey}`,
              JSON.stringify({ value: result, expiresAt })
            );
          } catch {}
        }
      }
      return result;
    })
    .finally(() => {
      firestoreInFlightReads.delete(cacheKey);
    });

  firestoreInFlightReads.set(cacheKey, promise);
  return promise;
}

function hasLocalRecordWithId(storageKeys: string[], id: string): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  const target = String(id || '').trim().toLowerCase();
  if (!target) return false;
  for (const key of storageKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.some((item: any) => String(item?.id || '').trim().toLowerCase() === target)) {
        return true;
      }
    } catch {}
  }
  return false;
}

export interface DashboardStats {
  totalSchools: number;
  totalTeachers: number;
  totalStudents: number;
  totalDirectors: number;
  totalStaff: number;
  totalUsers: number;
  totalApplications: number;
  pendingApplications: number;
  approvedApplications: number;
  rejectedApplications: number;
  totalQuickRequests: number;
  pendingQuickRequests: number;
  completedQuickRequests?: number;
  totalEfectividade: number;
  totalDeclaracaoServico: number;
  updatedAt?: string;
}

export interface SchoolServerCounts {
  schoolId: string;
  totalTeachers: number;
  totalStudents: number;
  totalClasses: number;
  totalRooms: number;
  totalStaff: number;
  updatedAt: string;
}

export async function fetchDashboardStats(): Promise<DashboardStats | null> {
  if (isSupabaseConfigured()) {
    return supabaseGetDoc<DashboardStats>(STATS_COL, DASHBOARD_STATS_DOC_ID);
  }
  if (isFirestoreReadQuotaExhausted()) return null;
  return cachedFirestoreRead<DashboardStats | null>(
    `${STATS_COL}::${DASHBOARD_STATS_DOC_ID}`,
    DEFAULT_COLLECTION_CACHE_TTL_MS,
    async () => {
      try {
        const snap = await Promise.race([
          getDoc(doc(db, STATS_COL, DASHBOARD_STATS_DOC_ID)),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
        ]);
        if (snap && snap.exists()) {
          return snap.data() as DashboardStats;
        }
        return null;
      } catch (err) {
        logFirestorePermissionOrQuotaError(err, OperationType.GET, `${STATS_COL}/${DASHBOARD_STATS_DOC_ID}`);
        return null;
      }
    },
    { persistInSession: true }
  );
}

export function subscribeToDashboardStats(
  onUpdate: (stats: DashboardStats) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeSingleDoc<DashboardStats>(STATS_COL, DASHBOARD_STATS_DOC_ID, onUpdate, onError);
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    return onSnapshot(
      doc(db, STATS_COL, DASHBOARD_STATS_DOC_ID),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as DashboardStats;
          firestoreReadTtlCache.set(`${STATS_COL}::${DASHBOARD_STATS_DOC_ID}`, {
            value: data,
            expiresAt: Date.now() + DEFAULT_COLLECTION_CACHE_TTL_MS,
          });
          onUpdate(data);
        }
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.GET, `${STATS_COL}/${DASHBOARD_STATS_DOC_ID}`);
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

// Coalesce rapid incrementDashboardStats deltas over 4s into a single Firestore write
let pendingStatsDeltas: Record<string, number> = {};
let pendingStatsFlushTimer: ReturnType<typeof setTimeout> | null = null;
const STATS_FLUSH_DEBOUNCE_MS = 4000;

async function flushPendingDashboardStats(): Promise<void> {
  if (pendingStatsFlushTimer) {
    clearTimeout(pendingStatsFlushTimer);
    pendingStatsFlushTimer = null;
  }
  const snapshot = pendingStatsDeltas;
  pendingStatsDeltas = {};
  const entries = Object.entries(snapshot).filter(([, v]) => typeof v === 'number' && v !== 0);
  if (entries.length === 0) return;

  if (isSupabaseConfigured()) {
    const cleanDeltas: Record<string, number> = {};
    for (const [k, v] of entries) cleanDeltas[k] = v;
    await supabaseIncrementDashboardStats(cleanDeltas);
    return;
  }
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const updatePayload: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };
    for (const [k, v] of entries) {
      updatePayload[k] = increment(v);
    }
    await setDoc(doc(db, STATS_COL, DASHBOARD_STATS_DOC_ID), updatePayload, { merge: true });
    invalidateFirestoreReadCache(STATS_COL);
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.UPDATE, `${STATS_COL}/${DASHBOARD_STATS_DOC_ID}`);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (Object.keys(pendingStatsDeltas).length > 0) {
      void flushPendingDashboardStats();
    }
  });
}

export async function incrementDashboardStats(
  deltas: Partial<Record<Exclude<keyof DashboardStats, 'updatedAt'>, number>>
): Promise<void> {
  let hasNonZero = false;
  for (const [k, v] of Object.entries(deltas)) {
    if (typeof v === 'number' && v !== 0) {
      pendingStatsDeltas[k] = (pendingStatsDeltas[k] || 0) + v;
      hasNonZero = true;
    }
  }
  if (!hasNonZero) return;

  if (typeof window === 'undefined') {
    await flushPendingDashboardStats();
    return;
  }

  if (pendingStatsFlushTimer) clearTimeout(pendingStatsFlushTimer);
  pendingStatsFlushTimer = setTimeout(() => {
    void flushPendingDashboardStats();
  }, STATS_FLUSH_DEBOUNCE_MS);
}

export async function fetchCollectionCount(
  colName: string,
  filters?: Array<{ field: string; op?: '==' | 'in'; value: any }>,
  options?: { forceServer?: boolean }
): Promise<number> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionCount(colName, filters);
  }
  if (isFirestoreReadQuotaExhausted()) return 0;
  const filterKey = filters && filters.length > 0 ? JSON.stringify(filters) : 'all';
  const cacheKey = `count::${colName}::${filterKey}`;
  const runServerCount = async (): Promise<number> => {
    try {
      const constraints: QueryConstraint[] = [];
      if (filters && filters.length > 0) {
        filters.forEach((f) => constraints.push(where(f.field, f.op || '==', f.value)));
      }
      const q = constraints.length > 0 ? query(collection(db, colName), ...constraints) : collection(db, colName);
      const snap = await Promise.race([
        getCountFromServer(q),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Firestore count timeout')), 8000)),
      ]);
      const count = snap.data().count;
      const expiresAt = Date.now() + COUNT_CACHE_TTL_MS;
      firestoreReadTtlCache.set(cacheKey, { value: count, expiresAt });
      if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
        try {
          sessionStorage.setItem(`${SESSION_COUNT_CACHE_PREFIX}${cacheKey}`, JSON.stringify({ value: count, expiresAt }));
        } catch {}
      }
      return count;
    } catch (err) {
      logFirestorePermissionOrQuotaError(err, OperationType.LIST, colName);
      throw err;
    }
  };

  if (options?.forceServer) {
    firestoreReadTtlCache.delete(cacheKey);
    try {
      return await runServerCount();
    } catch {
      return 0;
    }
  }

  return cachedFirestoreRead<number>(
    cacheKey,
    COUNT_CACHE_TTL_MS,
    async () => {
      try {
        return await runServerCount();
      } catch {
        return 0;
      }
    },
    { persistInSession: true }
  );
}

/**
 * Contagens estatísticas por escola usando exclusivamente getCountFromServer()
 * com cache de 10 minutos (1 unidade de leitura por 1.000 registos em vez de descarregar toda a coleção).
 */
export async function fetchSchoolCountsFromServer(schoolId: string): Promise<SchoolServerCounts | null> {
  const cleanId = String(schoolId || '').trim();
  if (!cleanId) return null;
  if (isFirestoreReadQuotaExhausted()) return null;
  return cachedFirestoreRead<SchoolServerCounts | null>(
    `school_counts::${cleanId}`,
    COUNT_CACHE_TTL_MS,
    async () => {
      const [totalTeachers, totalStudents, totalClasses, totalRooms, totalStaff] = await Promise.all([
        fetchCollectionCount(TEACHERS_COL, [{ field: 'schoolId', value: cleanId }]),
        fetchCollectionCount(STUDENTS_COL, [{ field: 'schoolId', value: cleanId }]),
        fetchCollectionCount(CLASSES_COL, [{ field: 'schoolId', value: cleanId }]),
        fetchCollectionCount(ROOMS_COL, [{ field: 'schoolId', value: cleanId }]),
        fetchCollectionCount(STAFF_COL, [{ field: 'schoolId', value: cleanId }]),
      ]);
      return {
        schoolId: cleanId,
        totalTeachers,
        totalStudents,
        totalClasses,
        totalRooms,
        totalStaff,
        updatedAt: new Date().toISOString(),
      };
    },
    { persistInSession: true }
  );
}

let lastStatsServerRefreshAt = 0;

export async function refreshDashboardStatsFromServerCounts(force: boolean = false): Promise<DashboardStats | null> {
  if (isFirestoreReadQuotaExhausted()) return null;
  if (!force && Date.now() - lastStatsServerRefreshAt < COUNT_CACHE_TTL_MS) {
    return fetchDashboardStats();
  }
  try {
    lastStatsServerRefreshAt = Date.now();
    const countOpts = force ? { forceServer: true } : undefined;
    const [
      totalSchools,
      totalTeachers,
      totalStudents,
      totalDirectors,
      totalStaff,
      totalUsers,
      totalApplications,
      pendingApplications,
      approvedApplications,
      rejectedApplications,
      totalQuickRequests,
      pendingQuickRequests,
      totalEfectividade,
      totalDeclaracaoServico,
    ] = await Promise.all([
      fetchCollectionCount(SCHOOLS_COL, undefined, countOpts),
      fetchCollectionCount(TEACHERS_COL, undefined, countOpts),
      fetchCollectionCount(STUDENTS_COL, undefined, countOpts),
      fetchCollectionCount(DIRECTORS_COL, undefined, countOpts),
      fetchCollectionCount(STAFF_COL, undefined, countOpts),
      fetchCollectionCount(USERS_COL, undefined, countOpts),
      fetchCollectionCount(APPLICATIONS_COL, undefined, countOpts),
      fetchCollectionCount(APPLICATIONS_COL, [{ field: 'status', value: 'pendente' }], countOpts),
      fetchCollectionCount(APPLICATIONS_COL, [{ field: 'status', value: 'aprovado' }], countOpts),
      fetchCollectionCount(APPLICATIONS_COL, [{ field: 'status', value: 'rejeitado' }], countOpts),
      fetchCollectionCount(QUICK_REQUESTS_COL, undefined, countOpts),
      fetchCollectionCount(
        QUICK_REQUESTS_COL,
        [{ field: 'status', op: 'in', value: [...ACTIVE_QUICK_REQUEST_STATUSES] }],
        countOpts
      ),
      fetchCollectionCount(EFECTIVIDADE_COL, undefined, countOpts),
      fetchCollectionCount(DECLARACAO_SERVICO_COL, undefined, countOpts),
    ]);

    const payload: DashboardStats = {
      totalSchools,
      totalTeachers,
      totalStudents,
      totalDirectors,
      totalStaff,
      totalUsers,
      totalApplications,
      pendingApplications,
      approvedApplications,
      rejectedApplications,
      totalQuickRequests,
      pendingQuickRequests,
      totalEfectividade,
      totalDeclaracaoServico,
      updatedAt: new Date().toISOString(),
    };

    if (isSupabaseConfigured()) {
      await supabaseSetDoc(STATS_COL, DASHBOARD_STATS_DOC_ID, payload, true).catch(() => {});
    } else if (!isFirestoreWriteQuotaExhausted() && !shouldSkipUnchangedWrite(STATS_COL, DASHBOARD_STATS_DOC_ID, payload)) {
      await setDoc(doc(db, STATS_COL, DASHBOARD_STATS_DOC_ID), payload, { merge: true }).catch(() => {});
      markWrittenDocFingerprint(STATS_COL, DASHBOARD_STATS_DOC_ID, payload);
    }
    firestoreReadTtlCache.set(`${STATS_COL}::${DASHBOARD_STATS_DOC_ID}`, {
      value: payload,
      expiresAt: Date.now() + COUNT_CACHE_TTL_MS,
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-dashboard-stats-updated', { detail: payload }));
    }
    return payload;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.GET, `${STATS_COL}/${DASHBOARD_STATS_DOC_ID}`);
    return null;
  }
}

export interface FirestorePageResult<T> {
  items: T[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  ok: boolean;
  quotaExhausted: boolean;
}

export async function fetchCollectionPage<T = any>(
  colName: string,
  options?: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
    constraints?: QueryConstraint[];
    orderField?: string;
    orderDirection?: 'asc' | 'desc';
    fromServer?: boolean;
  }
): Promise<FirestorePageResult<T>> {
  if (isFirestoreReadQuotaExhausted()) {
    return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: true };
  }
  const maxLimitForCollection =
    colName === ANNOUNCEMENTS_COL ? 100 : 250;
  const maxPageSize = Math.max(1, maxLimitForCollection - 1);
  const pageSize = Math.min(Math.max(options?.pageSize ?? PAGINATION_PAGE_SIZE, 1), maxPageSize);
  const orderField = options?.orderField;
  const orderDirection = options?.orderDirection || 'desc';
  const hasWhereConstraints = Array.isArray(options?.constraints) && options!.constraints.length > 0;
  const readDocs = options?.fromServer ? getDocsFromServer : getDocs;

  try {
    const queryParts: QueryConstraint[] = [
      ...(options?.constraints || []),
      ...(orderField ? [orderBy(orderField, orderDirection)] : []),
      ...(options?.cursor ? [startAfter(options.cursor)] : []),
      limit(pageSize + 1),
    ];
    const snap = await Promise.race([
      readDocs(query(collection(db, colName), ...queryParts)),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Firestore page read timeout')), 8000)),
    ]);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = docs.map((d) => d.data() as T);
    const lastDoc = docs.length > 0 ? docs[docs.length - 1] : null;
    return { items, lastDoc, hasMore, ok: true, quotaExhausted: false };
  } catch (err) {
    const errMsg = String((err as any)?.message || err || '').toLowerCase();
    // Fallback automático caso o índice composto (where + orderBy) ainda esteja a ser construído no Firebase
    if (hasWhereConstraints && !options?.cursor && (errMsg.includes('index') || errMsg.includes('failed-precondition'))) {
      try {
        const fallbackParts: QueryConstraint[] = [
          ...(options?.constraints || []),
          limit(pageSize + 1),
        ];
        const snap = await Promise.race([
          readDocs(query(collection(db, colName), ...fallbackParts)),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Firestore fallback timeout')), 7000)),
        ]);
        const hasMore = snap.docs.length > pageSize;
        const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        const items = docs
          .map((d) => d.data() as T)
          .sort((a: any, b: any) => {
            const aTs = Number(a?._updatedAt || Date.parse(a?.updatedAt || '') || 0);
            const bTs = Number(b?._updatedAt || Date.parse(b?.updatedAt || '') || 0);
            return orderDirection === 'asc' ? aTs - bTs : bTs - aTs;
          });
        const lastDoc = docs.length > 0 ? docs[docs.length - 1] : null;
        return { items, lastDoc, hasMore, ok: true, quotaExhausted: false };
      } catch {}
    }

    logFirestorePermissionOrQuotaError(err, OperationType.LIST, colName);
    return {
      items: [],
      lastDoc: null,
      hasMore: false,
      ok: false,
      quotaExhausted: isFirestoreReadQuotaExhausted(),
    };
  }
}

/**
 * Cursor-based multi-page reader (`startAfter`) that strictly respects per-query
 * limits in Firestore security rules (<= 250 per page, <= 100 for announcements).
 * Supports `fromServer: true` to bypass local IndexedDB cache when authoritative server truth is required.
 */
export async function fetchCollectionPaginated<T = any>(
  colName: string,
  options?: {
    pageSize?: number;
    maxItems?: number;
    constraints?: QueryConstraint[];
    orderField?: string;
    orderDirection?: 'asc' | 'desc';
    timeoutMs?: number;
    fromServer?: boolean;
  }
): Promise<T[]> {
  if (isFirestoreReadQuotaExhausted()) return [];
  const maxRuleLimit = colName === ANNOUNCEMENTS_COL ? 100 : 200;
  const pageSize = Math.min(Math.max(options?.pageSize ?? maxRuleLimit, 1), maxRuleLimit);
  const maxItems = Math.max(options?.maxItems ?? 2000, pageSize);
  const orderField = options?.orderField;
  const orderDirection = options?.orderDirection || 'desc';
  const timeoutMs = options?.timeoutMs ?? 9000;
  const baseConstraints = options?.constraints || [];
  const readDocs = options?.fromServer ? getDocsFromServer : getDocs;

  const collected: T[] = [];
  const seenIds = new Set<string>();
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  const maxPages = Math.ceil(maxItems / pageSize);

  for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
    if (isFirestoreReadQuotaExhausted()) break;
    const remaining = maxItems - collected.length;
    if (remaining <= 0) break;
    const batchLimit = Math.min(pageSize, remaining);

    try {
      const parts: QueryConstraint[] = [
        ...baseConstraints,
        ...(orderField ? [orderBy(orderField, orderDirection)] : []),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(batchLimit),
      ];
      const snap = await Promise.race([
        readDocs(query(collection(db, colName), ...parts)),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);
      if (!snap || snap.empty) break;

      snap.forEach((d) => {
        const data = d.data() as any;
        const key = String(data?.id || d.id || '');
        if (key && seenIds.has(key)) return;
        if (key) seenIds.add(key);
        collected.push({ ...data, id: data?.id || d.id } as T);
      });

      if (snap.docs.length < batchLimit) break;
      cursor = snap.docs[snap.docs.length - 1];
    } catch (err) {
      const errMsg = String((err as any)?.message || err || '').toLowerCase();
      if (
        pageIdx === 0 &&
        orderField &&
        baseConstraints.length > 0 &&
        (errMsg.includes('index') || errMsg.includes('failed-precondition'))
      ) {
        try {
          const fallbackSnap = await Promise.race([
            getDocs(query(collection(db, colName), ...baseConstraints, limit(batchLimit))),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
          ]);
          if (fallbackSnap && !fallbackSnap.empty) {
            fallbackSnap.forEach((d) => {
              const data = d.data() as any;
              const key = String(data?.id || d.id || '');
              if (key && seenIds.has(key)) return;
              if (key) seenIds.add(key);
              collected.push(data as T);
            });
          }
        } catch {}
        break;
      }
      logFirestorePermissionOrQuotaError(err, OperationType.LIST, colName);
      break;
    }
  }

  return collected;
}

export function isBannedSchoolOrEntity(item: any): boolean {
  if (!item) return false;
  if (typeof item === 'string') {
    const s = item.trim().toLowerCase();
    if (!s) return false;
    if (BANNED_ENTITY_IDS.has(s)) return true;
    return (
      s.includes('modelo central') ||
      s.includes('só ciência da educação') ||
      s.includes('so ciencia da educacao') ||
      s === 'só da educação' ||
      s === 'so da educacao' ||
      s.includes('sige-113013')
    );
  }
  const id = String(item.id || item.userId || '').trim().toLowerCase();
  if (id && BANNED_ENTITY_IDS.has(id)) return true;

  const fieldsToCheck = [
    item.id,
    item.userId,
    item.schoolId,
    item.escolaId,
    item.codigoSIGE,
    item.codigoEscola,
    item.name,
    item.nomeOficial,
    item.nomeCompleto,
    item.nome,
    item.schoolName,
    item.nomeEscola,
    item.escola,
    item.sector,
    item.unidadeOrganica,
    item.escolaDestino,
    item.registrationData?.id,
    item.registrationData?.schoolId,
    item.registrationData?.escolaId,
    item.registrationData?.nomeOficial,
    item.registrationData?.nomeEscola,
    item.registrationData?.escola,
    item.registrationData?.codigoSIGE,
  ];

  for (const val of fieldsToCheck) {
    if (typeof val === 'string' && val.trim() && isBannedSchoolOrEntity(val)) {
      return true;
    }
  }
  return false;
}

export function sanitizeDocId(rawId: string | undefined | null): string {
  if (!rawId) return '';
  return String(rawId)
    .trim()
    .replace(/[\/\\.#$[\]]/g, '_')
    .slice(0, 120);
}

// Recursively remove undefined values from objects and arrays for safe Firestore serialization
export function cleanObject<T>(val: T): T {
  if (val === undefined) {
    return null as unknown as T;
  }
  if (val === null || typeof val !== 'object' || val instanceof Date) {
    return val;
  }
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => cleanObject(item)) as unknown as T;
  }
  const result: Record<string, any> = {};
  for (const [key, itemVal] of Object.entries(val as Record<string, any>)) {
    if (itemVal !== undefined) {
      result[key] = cleanObject(itemVal);
    }
  }
  return result as T;
}

// Tombstone registry to prevent deleted items from resurrecting during bidirectional sync
export function getEntityTombstones(): Set<string> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(DELETED_ENTITIES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(
      (Array.isArray(parsed) ? parsed : []).filter(
        (k: any) => typeof k === 'string' && !k.toLowerCase().includes('socienciadaeduca2018')
      )
    );
  } catch {
    return new Set();
  }
}

export function addEntityTombstone(col: string, id: string, skipRemotePropagation: boolean = false): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined' || !id) return;
  try {
    const rawClean = String(id).trim().toLowerCase();
    if (!rawClean || rawClean.includes('socienciadaeduca2018')) return;
    const cleanId = sanitizeDocId(id).toLowerCase();
    if (!cleanId) return;
    const tombKey = `${col}::${cleanId}`;
    const set = getEntityTombstones();
    const isNew = !set.has(tombKey);
    set.add(tombKey);
    set.add(`${col}:${rawClean}`);
    localStorage.setItem(DELETED_ENTITIES_KEY, JSON.stringify(Array.from(set)));

    if (!skipRemotePropagation) {
      if (isSupabaseConfigured()) {
        const tombDocId = sanitizeDocId(tombKey);
        if (tombDocId) {
          const { nowTs, nowIso } = resolveNowTimestamp();
          supabaseSetDoc(
            TOMBSTONES_COL,
            tombDocId,
            { key: tombKey, col, id: cleanId, deletedAt: nowIso, updatedAt: nowIso, _updatedAt: nowTs },
            true
          ).catch(() => {});
        }
      } else if (!isFirestoreWriteQuotaExhausted()) {
        const tombDocId = sanitizeDocId(tombKey);
        if (tombDocId) {
          const { nowTs, nowIso } = resolveNowTimestamp();
          setDoc(
            doc(db, TOMBSTONES_COL, tombDocId),
            { key: tombKey, col, id: cleanId, deletedAt: nowIso, updatedAt: nowIso, _updatedAt: nowTs },
            { merge: true }
          ).catch((e) => markFirestoreQuotaIfExhausted(e, 'write'));
        }
      }
      if (isExpressApiAvailable()) {
        fetch(`/api/network/entity/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    }
  } catch {}
}

export function removeEntityTombstone(col: string, id: string): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined' || !id) return;
  try {
    const set = getEntityTombstones();
    const rawClean = String(id).trim().toLowerCase();
    const cleanId = sanitizeDocId(id).toLowerCase();
    const keysToDelete = [
      `${col}::${cleanId}`,
      `${col}:${cleanId}`,
      `${col}::${rawClean}`,
      `${col}:${rawClean}`,
      cleanId,
      rawClean,
    ];
    let removed = false;
    keysToDelete.forEach((k) => {
      if (set.has(k)) {
        set.delete(k);
        removed = true;
      }
    });
    if (removed) {
      localStorage.setItem(DELETED_ENTITIES_KEY, JSON.stringify(Array.from(set)));
    }
    if (isSupabaseConfigured()) {
      const candidateDocIds = new Set(
        [sanitizeDocId(`${col}::${cleanId}`), sanitizeDocId(`${col}:${rawClean}`)].filter(Boolean)
      );
      candidateDocIds.forEach((tombDocId) => {
        supabaseDeleteDoc(TOMBSTONES_COL, tombDocId).catch(() => {});
      });
    } else if (!isFirestoreWriteQuotaExhausted()) {
      const candidateDocIds = new Set(
        [sanitizeDocId(`${col}::${cleanId}`), sanitizeDocId(`${col}:${rawClean}`)].filter(Boolean)
      );
      candidateDocIds.forEach((tombDocId) => {
        deleteDoc(doc(db, TOMBSTONES_COL, tombDocId)).catch((e) => markFirestoreQuotaIfExhausted(e, 'write'));
      });
    }
  } catch {}
}

export function isEntityTombstoned(col: string, id: string): boolean {
  if (!id) return false;
  if (isBannedSchoolOrEntity(id)) return true;
  const set = getEntityTombstones();
  const rawClean = String(id).trim().toLowerCase();
  const cleanId = sanitizeDocId(id).toLowerCase();
  return (
    set.has(`${col}::${cleanId}`) ||
    set.has(`${col}:${cleanId}`) ||
    set.has(`${col}::${rawClean}`) ||
    set.has(`${col}:${rawClean}`) ||
    set.has(`*::${cleanId}`) ||
    set.has(`*:${rawClean}`) ||
    set.has(rawClean)
  );
}

// ============================================================================
// 1. APPLICATIONS (HOMOLOGAÇÕES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveApplicationToFirestore(app: PendingApplication): Promise<boolean> {
  if (isFirestoreWriteQuotaExhausted()) return false;
  try {
    const docId = sanitizeDocId(app.id || app.userId);
    if (!docId) return false;

    const normBi = typeof app.biNumber === 'string' ? app.biNumber.trim().replace(/\s+/g, '').toUpperCase() : '';
    const cleanEmail = typeof app.email === 'string' ? app.email.trim().toLowerCase().slice(0, 180) : '';

    // Clear any tombstones across applications, users, and target role collection
    const roleCol =
      app.type === 'diretor' || app.schoolRole === 'diretor_geral'
        ? DIRECTORS_COL
        : app.type === 'membro_dme' || app.scope === 'administracao'
        ? DME_STAFF_COL
        : app.type === 'funcionario'
        ? STAFF_COL
        : TEACHERS_COL;
    [app.id, app.userId, cleanEmail, normBi, docId].forEach((ident) => {
      if (ident) {
        removeEntityTombstone(APPLICATIONS_COL, ident);
        removeEntityTombstone(USERS_COL, ident);
        removeEntityTombstone(roleCol, ident);
      }
    });

    const safeStatus: 'pendente' | 'aprovado' | 'rejeitado' =
      app.status === 'rejeitado'
        ? 'rejeitado'
        : app.status === 'aprovado' || Boolean(app.approvedAt)
        ? 'aprovado'
        : 'pendente';

    const { nowTs, nowIso } = resolveNowTimestamp();
    const rawPayload: Record<string, any> = {
      ...app,
      id: app.id || docId,
      ...(normBi ? { biNumber: normBi } : {}),
      targetApproverRole: 'admin',
      targetApproverEmail: 'dmedoquessua@gmail.com',
      approverDirectorName: 'Director Municipal da Educação (dmedoquessua@gmail.com)',
      status: safeStatus,
      ...(safeStatus === 'rejeitado' ? { approvedAt: '' } : {}),
      ...(safeStatus === 'aprovado' ? { rejectionReason: '' } : {}),
      updatedAt: nowIso,
      _updatedAt: nowTs,
    };
    if (cleanEmail) {
      rawPayload.email = cleanEmail;
    } else {
      delete rawPayload.email;
    }
    // Strip top-level null values so Firestore rules (e.g. email is string) never reject null fields
    Object.keys(rawPayload).forEach((k) => {
      if (rawPayload[k] === null || rawPayload[k] === undefined) {
        delete rawPayload[k];
      }
    });

    if (isSupabaseConfigured()) {
      let prevStatus: string | null = null;
      const existing = await supabaseGetDoc<Record<string, any>>(APPLICATIONS_COL, docId);
      if (existing) prevStatus = String(existing.status || 'pendente');
      const ok = await supabaseSetDoc(APPLICATIONS_COL, docId, cleanObject(rawPayload), true);
      if (!ok) return false;
      if (prevStatus === null) {
        incrementDashboardStats({
          totalApplications: 1,
          ...(safeStatus === 'pendente'
            ? { pendingApplications: 1 }
            : safeStatus === 'aprovado'
            ? { approvedApplications: 1 }
            : { rejectedApplications: 1 }),
        }).catch(() => {});
      } else if (prevStatus !== safeStatus) {
        incrementDashboardStats({
          ...(prevStatus === 'pendente'
            ? { pendingApplications: -1 }
            : prevStatus === 'aprovado'
            ? { approvedApplications: -1 }
            : prevStatus === 'rejeitado'
            ? { rejectedApplications: -1 }
            : {}),
          ...(safeStatus === 'pendente'
            ? { pendingApplications: 1 }
            : safeStatus === 'aprovado'
            ? { approvedApplications: 1 }
            : { rejectedApplications: 1 }),
        }).catch(() => {});
      }
      return true;
    }

    const ref = doc(db, APPLICATIONS_COL, docId);
    let prevStatus: string | null = null;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          prevStatus = String(existingSnap.data()?.status || 'pendente');
        }
      } catch {}
    }

    await setDoc(ref, cleanObject(rawPayload), { merge: true });

    // Keep stats/dashboard atomically synchronized without client full-collection counts
    if (prevStatus === null) {
      incrementDashboardStats({
        totalApplications: 1,
        ...(safeStatus === 'pendente'
          ? { pendingApplications: 1 }
          : safeStatus === 'aprovado'
          ? { approvedApplications: 1 }
          : { rejectedApplications: 1 }),
      }).catch(() => {});
    } else if (prevStatus !== safeStatus) {
      incrementDashboardStats({
        ...(prevStatus === 'pendente'
          ? { pendingApplications: -1 }
          : prevStatus === 'aprovado'
          ? { approvedApplications: -1 }
          : prevStatus === 'rejeitado'
          ? { rejectedApplications: -1 }
          : {}),
        ...(safeStatus === 'pendente'
          ? { pendingApplications: 1 }
          : safeStatus === 'aprovado'
          ? { approvedApplications: 1 }
          : { rejectedApplications: 1 }),
      }).catch(() => {});
    }
    return true;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, APPLICATIONS_COL);
    console.warn('[Firestore] Erro ao gravar candidatura no Firestore:', error);
    return false;
  }
}

export interface FirestoreApplicationsFetchResult {
  apps: PendingApplication[];
  ok: boolean;
  quotaExhausted: boolean;
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null;
  hasMore?: boolean;
}

/**
 * Paginated on-demand query via getDocs (Rule 2: archived/completed states fetched on demand, never onSnapshot).
 */
export async function fetchApplicationsByStatusPage(options?: {
  status?: 'pendente' | 'aprovado' | 'rejeitado' | 'todos';
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<FirestorePageResult<PendingApplication>> {
  const status = options?.status || 'pendente';
  if (isSupabaseConfigured()) {
    const filters: SupabaseFilter[] = status !== 'todos' ? [{ field: 'status', value: status }] : [];
    const res = await supabaseFetchCollectionPage<PendingApplication>(APPLICATIONS_COL, {
      pageSize: options?.pageSize ?? PAGINATION_PAGE_SIZE,
      cursor: options?.cursor ?? null,
      filters,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
    return {
      items: res.items,
      lastDoc: res.lastDoc,
      hasMore: res.hasMore,
      ok: res.ok,
      quotaExhausted: false,
    };
  }
  const constraints: QueryConstraint[] =
    status !== 'todos' ? [where('status', '==', status)] : [];
  return fetchCollectionPage<PendingApplication>(APPLICATIONS_COL, {
    pageSize: options?.pageSize ?? PAGINATION_PAGE_SIZE,
    cursor: options?.cursor ?? null,
    constraints,
    orderField: 'updatedAt',
    orderDirection: 'desc',
  });
}

export async function fetchApplicationsFromFirestoreWithStatus(
  statusFilter: 'pendente' | 'aprovado' | 'rejeitado' | 'todos' = 'pendente',
  maxItems: number = 500,
  options?: { fromServer?: boolean }
): Promise<FirestoreApplicationsFetchResult> {
  if (isFirestoreReadQuotaExhausted()) {
    return { apps: [], ok: false, quotaExhausted: true };
  }
  const safeMax = Math.max(maxItems, 50);
  try {
    if (isSupabaseConfigured()) {
      const filters = statusFilter !== 'todos' ? [{ field: 'status', value: statusFilter }] : undefined;
      const items = await supabaseFetchCollectionPaginated<PendingApplication>(APPLICATIONS_COL, {
        pageSize: 100,
        maxItems: safeMax,
        filters,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      });
      return { apps: items, ok: true, quotaExhausted: false, lastDoc: null, hasMore: false };
    }
    const constraints: QueryConstraint[] =
      statusFilter !== 'todos' ? [where('status', '==', statusFilter)] : [];
    const items = await Promise.race([
      fetchCollectionPaginated<PendingApplication>(APPLICATIONS_COL, {
        pageSize: 200,
        maxItems: safeMax,
        constraints,
        fromServer: options?.fromServer,
        timeoutMs: 10000,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Firestore read timeout')), 15000)),
    ]);
    items.sort((a: any, b: any) => {
      const aTs = Number(a?._updatedAt || Date.parse(a?.updatedAt || a?.submittedAt || '') || 0);
      const bTs = Number(b?._updatedAt || Date.parse(b?.updatedAt || b?.submittedAt || '') || 0);
      return bTs - aTs;
    });
    if (firestoreReadCooldownUntil !== 0) {
      firestoreReadCooldownUntil = 0;
      notifyFirestoreQuotaStatus(false, isFirestoreWriteQuotaExhausted());
    }
    return {
      apps: items,
      ok: true,
      quotaExhausted: false,
      lastDoc: null,
      hasMore: false,
    };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.LIST, APPLICATIONS_COL);
    return { apps: [], ok: false, quotaExhausted: isFirestoreReadQuotaExhausted() };
  }
}

export async function fetchApplicationsFromFirestore(maxItems: number = 300): Promise<PendingApplication[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<PendingApplication>(APPLICATIONS_COL, {
      pageSize: 50,
      maxItems,
      filters: [{ field: 'status', value: 'pendente' }],
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  return fetchCollectionPaginated<PendingApplication>(APPLICATIONS_COL, {
    pageSize: 50,
    maxItems,
    constraints: [where('status', '==', 'pendente')],
    orderField: 'updatedAt',
    orderDirection: 'desc',
  });
}

export async function updateApplicationInFirestore(
  appId: string,
  updates: Partial<PendingApplication>
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(appId);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      let prevStatus: string | null = null;
      if (updates.status) {
        const existing = await supabaseGetDoc<Record<string, any>>(APPLICATIONS_COL, docId);
        if (existing) prevStatus = String(existing.status || 'pendente');
      }
      await supabaseSetDoc(
        APPLICATIONS_COL,
        docId,
        cleanObject({ ...updates, updatedAt: nowIso, _updatedAt: nowTs }),
        true
      );
      if (updates.status && prevStatus !== null && prevStatus !== updates.status) {
        const nextStatus = updates.status;
        incrementDashboardStats({
          ...(prevStatus === 'pendente'
            ? { pendingApplications: -1 }
            : prevStatus === 'aprovado'
            ? { approvedApplications: -1 }
            : prevStatus === 'rejeitado'
            ? { rejectedApplications: -1 }
            : {}),
          ...(nextStatus === 'pendente'
            ? { pendingApplications: 1 }
            : nextStatus === 'aprovado'
            ? { approvedApplications: 1 }
            : nextStatus === 'rejeitado'
            ? { rejectedApplications: 1 }
            : {}),
        }).catch(() => {});
      }
      return;
    }

    const ref = doc(db, APPLICATIONS_COL, docId);
    let prevStatus: string | null = null;
    if (updates.status && !isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) prevStatus = String(snap.data()?.status || 'pendente');
      } catch {}
    }
    await setDoc(
      ref,
      cleanObject({ ...updates, updatedAt: nowIso, _updatedAt: nowTs }),
      { merge: true }
    );
    if (updates.status && prevStatus !== null && prevStatus !== updates.status) {
      const nextStatus = updates.status;
      incrementDashboardStats({
        ...(prevStatus === 'pendente'
          ? { pendingApplications: -1 }
          : prevStatus === 'aprovado'
          ? { approvedApplications: -1 }
          : prevStatus === 'rejeitado'
          ? { rejectedApplications: -1 }
          : {}),
        ...(nextStatus === 'pendente'
          ? { pendingApplications: 1 }
          : nextStatus === 'aprovado'
          ? { approvedApplications: 1 }
          : nextStatus === 'rejeitado'
          ? { rejectedApplications: 1 }
          : {}),
      }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.UPDATE, APPLICATIONS_COL);
  }
}

export async function deleteApplicationFromFirestore(appId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(appId);
    if (!docId) return;
    addEntityTombstone(APPLICATIONS_COL, docId);
    if (isSupabaseConfigured()) {
      const existing = await supabaseGetDoc<Record<string, any>>(APPLICATIONS_COL, docId);
      const prevStatus = existing ? String(existing.status || 'pendente') : null;
      await supabaseDeleteDoc(APPLICATIONS_COL, docId);
      if (prevStatus !== null) {
        incrementDashboardStats({
          totalApplications: -1,
          ...(prevStatus === 'pendente'
            ? { pendingApplications: -1 }
            : prevStatus === 'aprovado'
            ? { approvedApplications: -1 }
            : prevStatus === 'rejeitado'
            ? { rejectedApplications: -1 }
            : {}),
        }).catch(() => {});
      }
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, APPLICATIONS_COL, docId);
    let prevStatus: string | null = null;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) prevStatus = String(snap.data()?.status || 'pendente');
      } catch {}
    }
    await deleteDoc(ref);
    if (prevStatus !== null) {
      incrementDashboardStats({
        totalApplications: -1,
        ...(prevStatus === 'pendente'
          ? { pendingApplications: -1 }
          : prevStatus === 'aprovado'
          ? { approvedApplications: -1 }
          : prevStatus === 'rejeitado'
          ? { rejectedApplications: -1 }
          : {}),
      }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, APPLICATIONS_COL);
  }
}

export async function clearApprovedApplicationsFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(APPLICATIONS_COL, [{ field: 'status', value: 'aprovado' }]);
    deleted.forEach((d) => addEntityTombstone(APPLICATIONS_COL, d.id));
    if (deleted.length > 0) {
      incrementDashboardStats({
        totalApplications: -deleted.length,
        approvedApplications: -deleted.length,
      }).catch(() => {});
    }
    return deleted.length;
  }
  if (isFirestoreReadQuotaExhausted() || isFirestoreWriteQuotaExhausted()) return 0;
  try {
    let totalDeleted = 0;
    while (true) {
      const q = query(
        collection(db, APPLICATIONS_COL),
        where('status', '==', 'aprovado'),
        orderBy('updatedAt', 'desc'),
        limit(50)
      );
      const snapshot = await getDocs(q);
      if (snapshot.empty) break;
      const batch = writeBatch(db);
      snapshot.forEach((d) => {
        addEntityTombstone(APPLICATIONS_COL, d.id);
        batch.delete(d.ref);
        totalDeleted++;
      });
      await batch.commit();
      if (snapshot.size < 50) break;
    }
    if (totalDeleted > 0) {
      incrementDashboardStats({
        totalApplications: -totalDeleted,
        approvedApplications: -totalDeleted,
      }).catch(() => {});
    }
    return totalDeleted;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, APPLICATIONS_COL);
    return 0;
  }
}

/**
 * Rule 1 & Rule 2: Operational work-queue listener strictly bounded to
 * active/pending items, ordered by updatedAt desc, limited to 30 records.
 */
export function subscribeToApplications(
  onUpdate: (apps: PendingApplication[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<PendingApplication>(
      APPLICATIONS_COL,
      {
        filters: [{ field: 'status', value: 'pendente' }],
        limitCount: REALTIME_LISTENER_LIMIT,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  let fallbackUnsub: Unsubscribe | null = null;
  try {
    const q = query(
      collection(db, APPLICATIONS_COL),
      where('status', '==', 'pendente'),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    const primaryUnsub = onSnapshot(
      q,
      (snapshot) => {
        if (firestoreReadCooldownUntil !== 0) {
          firestoreReadCooldownUntil = 0;
          notifyFirestoreQuotaStatus(false, isFirestoreWriteQuotaExhausted());
        }
        const apps: PendingApplication[] = [];
        snapshot.forEach((docSnap) => {
          apps.push(docSnap.data() as PendingApplication);
        });
        onUpdate(apps);
      },
      (error) => {
        const errMsg = String((error as any)?.message || error || '').toLowerCase();
        if (!fallbackUnsub && (errMsg.includes('index') || errMsg.includes('failed-precondition'))) {
          try {
            const fallbackQ = query(
              collection(db, APPLICATIONS_COL),
              where('status', '==', 'pendente'),
              limit(REALTIME_LISTENER_LIMIT)
            );
            fallbackUnsub = onSnapshot(
              fallbackQ,
              (snap) => {
                const apps: PendingApplication[] = [];
                snap.forEach((d) => apps.push(d.data() as PendingApplication));
                onUpdate(apps);
              },
              (fbErr) => {
                logFirestorePermissionOrQuotaError(fbErr, OperationType.LIST, APPLICATIONS_COL);
                forwardNonQuotaSubscriptionError(fbErr, onError);
              }
            );
            return;
          } catch {}
        }
        logFirestorePermissionOrQuotaError(error, OperationType.LIST, APPLICATIONS_COL);
        forwardNonQuotaSubscriptionError(error, onError);
      }
    );
    return () => {
      try {
        primaryUnsub();
      } catch {}
      if (fallbackUnsub) {
        try {
          fallbackUnsub();
        } catch {}
      }
    };
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

// ============================================================================
// 2. QUICK REQUESTS (SERVIÇOS RÁPIDOS) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveQuickRequestToFirestore(request: QuickServiceRequest): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(request.id);
    if (!docId) return;
    removeEntityTombstone(QUICK_REQUESTS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      const existing = await supabaseGetDoc<Record<string, any>>(QUICK_REQUESTS_COL, docId);
      const prevStatus: string | null = existing ? String(existing.status || '') : null;
      await supabaseSetDoc(
        QUICK_REQUESTS_COL,
        docId,
        cleanObject({ ...request, updatedAt: nowIso, _updatedAt: nowTs }),
        true
      );
      const isNowActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(request.status as any);
      const isNowCompleted = request.status === 'CONCLUIDO';
      if (prevStatus === null) {
        incrementDashboardStats({
          totalQuickRequests: 1,
          ...(isNowActive ? { pendingQuickRequests: 1 } : {}),
          ...(isNowCompleted ? { completedQuickRequests: 1 } : {}),
        }).catch(() => {});
      } else if (prevStatus !== request.status) {
        const wasActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(prevStatus as any);
        const wasCompleted = prevStatus === 'CONCLUIDO';
        const deltas: Partial<Record<Exclude<keyof DashboardStats, 'updatedAt'>, number>> = {};
        if (wasActive !== isNowActive) deltas.pendingQuickRequests = isNowActive ? 1 : -1;
        if (wasCompleted !== isNowCompleted) deltas.completedQuickRequests = isNowCompleted ? 1 : -1;
        if (Object.keys(deltas).length > 0) incrementDashboardStats(deltas).catch(() => {});
      }
      return;
    }

    const ref = doc(db, QUICK_REQUESTS_COL, docId);
    let prevStatus: string | null = null;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) prevStatus = String(snap.data()?.status || '');
      } catch {}
    }
    await setDoc(
      ref,
      cleanObject({ ...request, updatedAt: nowIso, _updatedAt: nowTs }),
      { merge: true }
    );
    const isNowActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(request.status as any);
    const isNowCompleted = request.status === 'CONCLUIDO';
    if (prevStatus === null) {
      incrementDashboardStats({
        totalQuickRequests: 1,
        ...(isNowActive ? { pendingQuickRequests: 1 } : {}),
        ...(isNowCompleted ? { completedQuickRequests: 1 } : {}),
      }).catch(() => {});
    } else if (prevStatus !== request.status) {
      const wasActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(prevStatus as any);
      const wasCompleted = prevStatus === 'CONCLUIDO';
      const deltas: Partial<Record<Exclude<keyof DashboardStats, 'updatedAt'>, number>> = {};
      if (wasActive !== isNowActive) {
        deltas.pendingQuickRequests = isNowActive ? 1 : -1;
      }
      if (wasCompleted !== isNowCompleted) {
        deltas.completedQuickRequests = isNowCompleted ? 1 : -1;
      }
      if (Object.keys(deltas).length > 0) {
        incrementDashboardStats(deltas).catch(() => {});
      }
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, QUICK_REQUESTS_COL);
  }
}

export async function fetchQuickRequestsByStatusPage(options?: {
  status?: string;
  statuses?: string[];
  schoolId?: string;
  protocol?: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<FirestorePageResult<QuickServiceRequest>> {
  if (isSupabaseConfigured()) {
    const filters: SupabaseFilter[] = [];
    if (options?.protocol) {
      filters.push({ field: 'protocol', value: options.protocol.toUpperCase() });
    } else if (options?.statuses && options.statuses.length > 0) {
      filters.push({ field: 'status', op: 'in', value: options.statuses });
    } else if (options?.status && options.status !== 'TODOS') {
      filters.push({ field: 'status', value: options.status });
    }
    if (options?.schoolId) {
      filters.push({ field: 'targetSchoolId', value: options.schoolId });
    }
    const res = await supabaseFetchCollectionPage<QuickServiceRequest>(QUICK_REQUESTS_COL, {
      pageSize: options?.pageSize ?? PAGINATION_PAGE_SIZE,
      cursor: options?.cursor ?? null,
      filters,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
    return {
      items: res.items,
      lastDoc: res.lastDoc,
      hasMore: res.hasMore,
      ok: res.ok,
      quotaExhausted: false,
    };
  }
  const constraints: QueryConstraint[] = [];
  if (options?.protocol) {
    constraints.push(where('protocol', '==', options.protocol.toUpperCase()));
  } else if (options?.statuses && options.statuses.length > 0) {
    constraints.push(where('status', 'in', options.statuses));
  } else if (options?.status && options.status !== 'TODOS') {
    constraints.push(where('status', '==', options.status));
  }
  if (options?.schoolId) {
    constraints.push(where('targetSchoolId', '==', options.schoolId));
  }
  return fetchCollectionPage<QuickServiceRequest>(QUICK_REQUESTS_COL, {
    pageSize: options?.pageSize ?? PAGINATION_PAGE_SIZE,
    cursor: options?.cursor ?? null,
    constraints,
    orderField: 'updatedAt',
    orderDirection: 'desc',
  });
}

export async function fetchQuickRequestsFromFirestore(options?: {
  includeArchived?: boolean;
  status?: string;
  protocol?: string;
  limitCount?: number;
}): Promise<QuickServiceRequest[]> {
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const res = await fetchQuickRequestsByStatusPage({
      protocol: options?.protocol,
      status: options?.status,
      statuses: !options?.includeArchived && !options?.status && !options?.protocol
        ? [...ACTIVE_QUICK_REQUEST_STATUSES]
        : undefined,
      pageSize: options?.limitCount ?? REALTIME_LISTENER_LIMIT,
    });
    return res.items;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.LIST, QUICK_REQUESTS_COL);
    return [];
  }
}

export async function updateQuickRequestInFirestore(
  id: string,
  updates: Partial<QuickServiceRequest>
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      let prevStatus: string | null = null;
      if (updates.status) {
        const existing = await supabaseGetDoc<Record<string, any>>(QUICK_REQUESTS_COL, docId);
        if (existing) prevStatus = String(existing.status || '');
      }
      await supabaseSetDoc(
        QUICK_REQUESTS_COL,
        docId,
        cleanObject({ ...updates, updatedAt: nowIso, _updatedAt: nowTs }),
        true
      );
      if (updates.status && prevStatus !== null && prevStatus !== updates.status) {
        const wasActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(prevStatus as any);
        const isNowActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(updates.status as any);
        const wasCompleted = prevStatus === 'CONCLUIDO';
        const isNowCompleted = updates.status === 'CONCLUIDO';
        const deltas: Partial<Record<Exclude<keyof DashboardStats, 'updatedAt'>, number>> = {};
        if (wasActive !== isNowActive) deltas.pendingQuickRequests = isNowActive ? 1 : -1;
        if (wasCompleted !== isNowCompleted) deltas.completedQuickRequests = isNowCompleted ? 1 : -1;
        if (Object.keys(deltas).length > 0) incrementDashboardStats(deltas).catch(() => {});
      }
      return;
    }

    const ref = doc(db, QUICK_REQUESTS_COL, docId);
    let prevStatus: string | null = null;
    if (updates.status && !isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) prevStatus = String(snap.data()?.status || '');
      } catch {}
    }
    await setDoc(
      ref,
      cleanObject({ ...updates, updatedAt: nowIso, _updatedAt: nowTs }),
      { merge: true }
    );
    if (updates.status && prevStatus !== null && prevStatus !== updates.status) {
      const wasActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(prevStatus as any);
      const isNowActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(updates.status as any);
      const wasCompleted = prevStatus === 'CONCLUIDO';
      const isNowCompleted = updates.status === 'CONCLUIDO';
      const deltas: Partial<Record<Exclude<keyof DashboardStats, 'updatedAt'>, number>> = {};
      if (wasActive !== isNowActive) {
        deltas.pendingQuickRequests = isNowActive ? 1 : -1;
      }
      if (wasCompleted !== isNowCompleted) {
        deltas.completedQuickRequests = isNowCompleted ? 1 : -1;
      }
      if (Object.keys(deltas).length > 0) {
        incrementDashboardStats(deltas).catch(() => {});
      }
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.UPDATE, QUICK_REQUESTS_COL);
  }
}

export async function deleteQuickRequestFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(QUICK_REQUESTS_COL, docId);
    if (isSupabaseConfigured()) {
      const existing = await supabaseGetDoc<Record<string, any>>(QUICK_REQUESTS_COL, docId);
      const st = existing?.status;
      const wasActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(st);
      const wasCompleted = st === 'CONCLUIDO';
      await supabaseDeleteDoc(QUICK_REQUESTS_COL, docId);
      if (existing) {
        incrementDashboardStats({
          totalQuickRequests: -1,
          ...(wasActive ? { pendingQuickRequests: -1 } : {}),
          ...(wasCompleted ? { completedQuickRequests: -1 } : {}),
        }).catch(() => {});
      }
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, QUICK_REQUESTS_COL, docId);
    let wasActive = false;
    let wasCompleted = false;
    let existed = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          existed = true;
          const st = snap.data()?.status;
          wasActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(st);
          wasCompleted = st === 'CONCLUIDO';
        }
      } catch {}
    }
    await deleteDoc(ref);
    if (existed) {
      incrementDashboardStats({
        totalQuickRequests: -1,
        ...(wasActive ? { pendingQuickRequests: -1 } : {}),
        ...(wasCompleted ? { completedQuickRequests: -1 } : {}),
      }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, QUICK_REQUESTS_COL);
  }
}

export async function clearAllQuickRequestsFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(QUICK_REQUESTS_COL);
    let deletedActive = 0;
    let deletedCompleted = 0;
    deleted.forEach((d) => {
      const st = d.data?.status;
      if (ACTIVE_QUICK_REQUEST_STATUSES.includes(st)) deletedActive++;
      if (st === 'CONCLUIDO') deletedCompleted++;
      addEntityTombstone(QUICK_REQUESTS_COL, d.id);
    });
    if (deleted.length > 0) {
      incrementDashboardStats({
        totalQuickRequests: -deleted.length,
        ...(deletedActive > 0 ? { pendingQuickRequests: -deletedActive } : {}),
        ...(deletedCompleted > 0 ? { completedQuickRequests: -deletedCompleted } : {}),
      }).catch(() => {});
    }
    return deleted.length;
  }
  if (isFirestoreReadQuotaExhausted() || isFirestoreWriteQuotaExhausted()) return 0;
  try {
    let totalDeleted = 0;
    let deletedActive = 0;
    let deletedCompleted = 0;
    while (true) {
      const snapshot = await getDocs(
        query(collection(db, QUICK_REQUESTS_COL), orderBy('updatedAt', 'desc'), limit(50))
      );
      if (snapshot.empty) break;
      const batch = writeBatch(db);
      snapshot.forEach((d) => {
        const st = d.data()?.status;
        if (ACTIVE_QUICK_REQUEST_STATUSES.includes(st)) deletedActive++;
        if (st === 'CONCLUIDO') deletedCompleted++;
        addEntityTombstone(QUICK_REQUESTS_COL, d.id);
        batch.delete(d.ref);
        totalDeleted++;
      });
      await batch.commit();
      if (snapshot.size < 50) break;
    }
    if (totalDeleted > 0) {
      incrementDashboardStats({
        totalQuickRequests: -totalDeleted,
        ...(deletedActive > 0 ? { pendingQuickRequests: -deletedActive } : {}),
        ...(deletedCompleted > 0 ? { completedQuickRequests: -deletedCompleted } : {}),
      }).catch(() => {});
    }
    return totalDeleted;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, QUICK_REQUESTS_COL);
    return 0;
  }
}

/**
 * Rule 1 & Rule 2: Listen strictly to active/pending quick requests (max 30),
 * ordered by updatedAt desc. Completed/rejected/cancelled requests are loaded on demand via getDocs.
 */
export function subscribeToQuickRequests(
  onUpdate: (requests: QuickServiceRequest[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<QuickServiceRequest>(
      QUICK_REQUESTS_COL,
      {
        filters: [{ field: 'status', op: 'in', value: [...ACTIVE_QUICK_REQUEST_STATUSES] }],
        limitCount: REALTIME_LISTENER_LIMIT,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  let fallbackUnsub: Unsubscribe | null = null;
  try {
    const q = query(
      collection(db, QUICK_REQUESTS_COL),
      where('status', 'in', [...ACTIVE_QUICK_REQUEST_STATUSES]),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    const primaryUnsub = onSnapshot(
      q,
      (snapshot) => {
        const list: QuickServiceRequest[] = [];
        snapshot.forEach((docSnap) => {
          list.push(docSnap.data() as QuickServiceRequest);
        });
        onUpdate(list);
      },
      (error) => {
        const errMsg = String((error as any)?.message || error || '').toLowerCase();
        if (!fallbackUnsub && (errMsg.includes('index') || errMsg.includes('failed-precondition'))) {
          try {
            const fbQ = query(
              collection(db, QUICK_REQUESTS_COL),
              where('status', 'in', [...ACTIVE_QUICK_REQUEST_STATUSES]),
              limit(REALTIME_LISTENER_LIMIT)
            );
            fallbackUnsub = onSnapshot(
              fbQ,
              (snap) => {
                const list: QuickServiceRequest[] = [];
                snap.forEach((d) => list.push(d.data() as QuickServiceRequest));
                onUpdate(list);
              },
              (fbErr) => {
                logFirestorePermissionOrQuotaError(fbErr, OperationType.LIST, QUICK_REQUESTS_COL);
                forwardNonQuotaSubscriptionError(fbErr, onError);
              }
            );
            return;
          } catch {}
        }
        logFirestorePermissionOrQuotaError(error, OperationType.LIST, QUICK_REQUESTS_COL);
        forwardNonQuotaSubscriptionError(error, onError);
      }
    );
    return () => {
      try {
        primaryUnsub();
      } catch {}
      if (fallbackUnsub) {
        try {
          fallbackUnsub();
        } catch {}
      }
    };
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

// ============================================================================
// 3. USERS - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveUserToFirestore(user: UserAccount): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const cleanEmail = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
    const docId = sanitizeDocId(cleanEmail || user.id || '');
    if (!docId) return;
    const normBi = typeof user.biNumber === 'string' ? user.biNumber.trim().replace(/\s+/g, '').toUpperCase() : '';
    [docId, user.id, cleanEmail, normBi].forEach((ident) => {
      if (ident) {
        removeEntityTombstone(USERS_COL, ident);
        removeEntityTombstone(APPLICATIONS_COL, ident);
      }
    });
    const safeStatus: 'ativo' | 'pendente' | 'rejeitado' =
      user.status === 'rejeitado'
        ? 'rejeitado'
        : user.status === 'ativo' || Boolean(user.approvedAt)
        ? 'ativo'
        : 'pendente';
    const { nowTs, nowIso } = resolveNowTimestamp();
    const rawUser: Record<string, any> = {
      ...user,
      userId: user.id || docId,
      status: safeStatus,
      ...(safeStatus === 'rejeitado' ? { approvedAt: '' } : {}),
      ...(safeStatus === 'ativo' ? { rejectionReason: '' } : {}),
      updatedAt: nowIso,
      _updatedAt: nowTs,
      ...(normBi ? { biNumber: normBi } : {}),
    };
    if (cleanEmail) {
      rawUser.email = cleanEmail;
    } else {
      delete rawUser.email;
    }
    Object.keys(rawUser).forEach((k) => {
      if (rawUser[k] === null || rawUser[k] === undefined) {
        delete rawUser[k];
      }
    });
    if (isSupabaseConfigured()) {
      const existing = await supabaseGetDoc<UserAccount>(USERS_COL, docId);
      const isNew = !existing;
      await supabaseSetDoc(USERS_COL, docId, cleanObject(rawUser), true);
      if (isNew) incrementDashboardStats({ totalUsers: 1 }).catch(() => {});
      return;
    }
    const ref = doc(db, USERS_COL, docId);
    let isNew = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        isNew = !snap.exists();
      } catch {}
    }
    await setDoc(ref, cleanObject(rawUser), { merge: true });
    if (isNew) {
      incrementDashboardStats({ totalUsers: 1 }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, USERS_COL);
  }
}

export interface CloudAccountLookupResult {
  user: UserAccount | null;
  application: PendingApplication | null;
  director: any | null;
  teacher: any | null;
  dmeStaff: any | null;
  timedOut: boolean;
}

export async function fetchUserFromFirestore(userIdOrEmail: string): Promise<UserAccount | null> {
  if (isFirestoreReadQuotaExhausted()) return null;
  try {
    const rawTrimmed = (userIdOrEmail || '').trim();
    const cleanLower = rawTrimmed.toLowerCase();
    const key = sanitizeDocId(cleanLower);
    if (!key) return null;
    if (isEntityTombstoned(USERS_COL, key) || isEntityTombstoned(APPLICATIONS_COL, key)) {
      return null;
    }

    const isTombstonedUser = (data: UserAccount | null | undefined): boolean =>
      Boolean(
        !data ||
          (data.email && isEntityTombstoned(USERS_COL, data.email)) ||
          (data.id && isEntityTombstoned(USERS_COL, data.id)) ||
          (data.id && isEntityTombstoned(APPLICATIONS_COL, data.id))
      );

    if (isSupabaseConfigured()) {
      const direct = await supabaseGetDoc<UserAccount>(USERS_COL, key);
      if (direct && !isTombstonedUser(direct)) return direct;
      if (cleanLower.includes('@')) {
        const rows = await supabaseLookupByEmail(USERS_COL, ['email'], cleanLower);
        const valid = rows.find((r) => !isTombstonedUser(r as UserAccount));
        if (valid) return valid as UserAccount;
      }
      return null;
    }

    // 1. Direct doc lookup by sanitized email/id
    const ref = doc(db, USERS_COL, key);
    const snap = await Promise.race([
      getDoc(ref),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
    ]);
    if (snap && snap.exists()) {
      const data = snap.data() as UserAccount;
      if (!isTombstonedUser(data)) {
        return data;
      }
      return null;
    }

    // 2. Fallback bounded query by email field (catches docs stored under usr_* IDs or mixed-case emails)
    if (cleanLower.includes('@')) {
      const queries = [
        query(collection(db, USERS_COL), where('email', '==', cleanLower), limit(5)),
      ];
      if (rawTrimmed && rawTrimmed !== cleanLower) {
        queries.push(query(collection(db, USERS_COL), where('email', '==', rawTrimmed), limit(5)));
      }
      const queryResults = await Promise.race([
        Promise.allSettled(queries.map((q) => getDocs(q))),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
      ]);
      if (Array.isArray(queryResults)) {
        for (const res of queryResults) {
          if (res.status === 'fulfilled' && res.value && !res.value.empty) {
            for (const d of res.value.docs) {
              const data = d.data() as UserAccount;
              if (!isTombstonedUser(data)) {
                return data;
              }
            }
          }
        }
      }
    }

    return null;
  } catch (error) {
    markFirestoreQuotaIfExhausted(error, 'read');
    console.warn('[Firestore] Erro ao buscar usuário no Firestore:', error);
    return null;
  }
}

/**
 * Performs a fast, bounded, multi-collection Cloud Firestore lookup by email
 * across users, applications, directors, teachers, and dme_staff (strictly limit(5) per query).
 * Ensures accounts created on any device or prior domain are reliably located on fresh sessions.
 */
export async function fetchAccountRecordsByEmailFromFirestore(
  rawEmail: string,
  timeoutMs: number = 8000
): Promise<CloudAccountLookupResult> {
  const empty: CloudAccountLookupResult = {
    user: null,
    application: null,
    director: null,
    teacher: null,
    dmeStaff: null,
    timedOut: false,
  };
  if (isFirestoreReadQuotaExhausted()) return empty;

  const trimmed = (rawEmail || '').trim();
  const cleanEmail = trimmed.toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return empty;

  const key = sanitizeDocId(cleanEmail);
  if (isEntityTombstoned(USERS_COL, key) || isEntityTombstoned(APPLICATIONS_COL, key)) {
    return empty;
  }

  if (isSupabaseConfigured()) {
    const pickBest = <T extends Record<string, any>>(
      colName: string,
      items: T[],
      filterFn?: (item: T) => boolean
    ): T | null => {
      const candidates = items.filter((data) => {
        if (!data) return false;
        if (data.id && isEntityTombstoned(colName, String(data.id))) return false;
        if (data.email && isEntityTombstoned(colName, String(data.email))) return false;
        if (filterFn && !filterFn(data)) return false;
        return true;
      });
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => {
        const tsA = Number(a._cargoUpdatedAt || a._updatedAt || Date.parse(String(a.updatedAt || '')) || 0);
        const tsB = Number(b._cargoUpdatedAt || b._updatedAt || Date.parse(String(b.updatedAt || '')) || 0);
        if (tsB !== tsA) return tsB - tsA;
        const aActive = a.status === 'ativo' || a.status === 'aprovado' || Boolean(a.approvedAt) ? 1 : 0;
        const bActive = b.status === 'ativo' || b.status === 'aprovado' || Boolean(b.approvedAt) ? 1 : 0;
        return bActive - aActive;
      });
      return candidates[0];
    };

    try {
      const lookupPromise = (async (): Promise<CloudAccountLookupResult> => {
        const [directUser, userRows, appRows, dirRows, teacherRows, dmeRows] = await Promise.all([
          supabaseGetDoc<UserAccount>(USERS_COL, key),
          supabaseLookupByEmail(USERS_COL, ['email'], cleanEmail),
          supabaseLookupByEmail(APPLICATIONS_COL, ['email'], cleanEmail),
          supabaseLookupByEmail(DIRECTORS_COL, ['email', 'email_pessoal'], cleanEmail),
          supabaseLookupByEmail(TEACHERS_COL, ['email'], cleanEmail),
          supabaseLookupByEmail(DME_STAFF_COL, ['email'], cleanEmail),
        ]);

        const safeDirectUser =
          directUser &&
          !(
            (directUser.email && isEntityTombstoned(USERS_COL, directUser.email)) ||
            (directUser.id && isEntityTombstoned(USERS_COL, directUser.id)) ||
            (directUser.id && isEntityTombstoned(APPLICATIONS_COL, directUser.id))
          )
            ? directUser
            : null;

        const queriedUser = pickBest<UserAccount>(
          USERS_COL,
          userRows,
          (u) =>
            !(
              (u.id && isEntityTombstoned(APPLICATIONS_COL, u.id)) ||
              (u.email && isEntityTombstoned(APPLICATIONS_COL, u.email))
            )
        );
        let resolvedUser = safeDirectUser || queriedUser;
        if (safeDirectUser && queriedUser) {
          const dTs = Number((safeDirectUser as any)._cargoUpdatedAt || (safeDirectUser as any)._updatedAt || 0);
          const qTs = Number((queriedUser as any)._cargoUpdatedAt || (queriedUser as any)._updatedAt || 0);
          resolvedUser = qTs > dTs ? queriedUser : safeDirectUser;
        }

        return {
          user: resolvedUser,
          application: pickBest<PendingApplication>(
            APPLICATIONS_COL,
            appRows,
            (a) =>
              !(
                (a.id && isEntityTombstoned(USERS_COL, a.id)) ||
                (a.userId && isEntityTombstoned(USERS_COL, a.userId))
              )
          ),
          director: pickBest<any>(DIRECTORS_COL, dirRows),
          teacher: pickBest<any>(TEACHERS_COL, teacherRows),
          dmeStaff: pickBest<any>(DME_STAFF_COL, dmeRows),
          timedOut: false,
        };
      })();

      return await Promise.race([
        lookupPromise,
        new Promise<CloudAccountLookupResult>((resolve) =>
          setTimeout(() => resolve({ ...empty, timedOut: true }), timeoutMs)
        ),
      ]);
    } catch {
      return empty;
    }
  }

  const emailVariants = trimmed !== cleanEmail ? [cleanEmail, trimmed] : [cleanEmail];

  const runQueryFirst = async <T extends Record<string, any>>(
    colName: string,
    fieldNames: string[],
    filterFn?: (item: T) => boolean
  ): Promise<T | null> => {
    const candidates: T[] = [];
    const promises: Promise<any>[] = [];
    for (const field of fieldNames) {
      for (const variant of emailVariants) {
        promises.push(
          getDocs(query(collection(db, colName), where(field, '==', variant), limit(5))).catch(() => null)
        );
      }
    }
    const snapshots = await Promise.all(promises);
    for (const snap of snapshots) {
      if (!snap || snap.empty) continue;
      snap.forEach((docSnap: any) => {
        const data = docSnap.data() as T;
        if (!data) return;
        const docId = docSnap.id;
        if (isEntityTombstoned(colName, docId)) return;
        if (data.id && isEntityTombstoned(colName, String(data.id))) return;
        if (data.email && isEntityTombstoned(colName, String(data.email))) return;
        if (filterFn && !filterFn(data)) return;
        candidates.push({ ...data, id: data.id || docId });
      });
    }
    if (candidates.length === 0) return null;
    // Prefer the most recently updated record (or approved record when timestamps tie)
    candidates.sort((a, b) => {
      const tsA = Number(a._cargoUpdatedAt || a._updatedAt || Date.parse(String(a.updatedAt || '')) || 0);
      const tsB = Number(b._cargoUpdatedAt || b._updatedAt || Date.parse(String(b.updatedAt || '')) || 0);
      if (tsB !== tsA) return tsB - tsA;
      const aActive = a.status === 'ativo' || a.status === 'aprovado' || Boolean(a.approvedAt) ? 1 : 0;
      const bActive = b.status === 'ativo' || b.status === 'aprovado' || Boolean(b.approvedAt) ? 1 : 0;
      return bActive - aActive;
    });
    return candidates[0];
  };

  let timedOut = false;
  try {
    const lookupPromise = (async (): Promise<CloudAccountLookupResult> => {
      const [directUserSnap, queriedUser, application, director, teacher, dmeStaff] = await Promise.all([
        getDoc(doc(db, USERS_COL, key)).catch(() => null),
        runQueryFirst<UserAccount>(USERS_COL, ['email'], (u) => {
          return !(
            (u.id && isEntityTombstoned(APPLICATIONS_COL, u.id)) ||
            (u.email && isEntityTombstoned(APPLICATIONS_COL, u.email))
          );
        }),
        runQueryFirst<PendingApplication>(APPLICATIONS_COL, ['email'], (a) => {
          return !(
            (a.id && isEntityTombstoned(USERS_COL, a.id)) ||
            (a.userId && isEntityTombstoned(USERS_COL, a.userId))
          );
        }),
        runQueryFirst<any>(DIRECTORS_COL, ['email', 'emailPessoal']),
        runQueryFirst<any>(TEACHERS_COL, ['email']),
        runQueryFirst<any>(DME_STAFF_COL, ['email']),
      ]);

      let directUser: UserAccount | null = null;
      if (directUserSnap && directUserSnap.exists()) {
        const data = directUserSnap.data() as UserAccount;
        const blocked =
          (data?.email && isEntityTombstoned(USERS_COL, data.email)) ||
          (data?.id && isEntityTombstoned(USERS_COL, data.id)) ||
          (data?.id && isEntityTombstoned(APPLICATIONS_COL, data.id));
        if (!blocked) {
          directUser = data;
        }
      }

      // Pick the freshest user record between directUser and queriedUser
      let resolvedUser = directUser || queriedUser;
      if (directUser && queriedUser) {
        const dTs = Number((directUser as any)._cargoUpdatedAt || (directUser as any)._updatedAt || 0);
        const qTs = Number((queriedUser as any)._cargoUpdatedAt || (queriedUser as any)._updatedAt || 0);
        resolvedUser = qTs > dTs ? queriedUser : directUser;
      }

      return {
        user: resolvedUser,
        application,
        director,
        teacher,
        dmeStaff,
        timedOut: false,
      };
    })();

    const timeoutPromise = new Promise<CloudAccountLookupResult>((resolve) =>
      setTimeout(() => {
        timedOut = true;
        resolve({ ...empty, timedOut: true });
      }, timeoutMs)
    );

    const result = await Promise.race([lookupPromise, timeoutPromise]);
    return { ...result, timedOut: timedOut || result.timedOut };
  } catch (error) {
    markFirestoreQuotaIfExhausted(error, 'read');
    console.warn('[Firestore] Erro na pesquisa multi-colecção de conta por e-mail:', error);
    return empty;
  }
}

export async function deleteUserFromFirestore(userIdOrEmail: string): Promise<void> {
  try {
    const docId = sanitizeDocId((userIdOrEmail || '').trim().toLowerCase());
    if (!docId) return;
    addEntityTombstone(USERS_COL, docId);
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(USERS_COL, docId);
      await supabaseDeleteDoc(USERS_COL, docId);
      if (existed) incrementDashboardStats({ totalUsers: -1 }).catch(() => {});
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, USERS_COL, docId);
    let existed = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        existed = snap.exists();
      } catch {}
    }
    await deleteDoc(ref);
    if (existed) {
      incrementDashboardStats({ totalUsers: -1 }).catch(() => {});
    }
  } catch (error) {
    markFirestoreQuotaIfExhausted(error, 'write');
    console.warn('[Firestore] Erro ao eliminar usuário no Firestore:', error);
  }
}

export function subscribeToSingleUserStatus(
  userIdOrEmail: string,
  onUpdate: (user: UserAccount) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    const docId = sanitizeDocId((userIdOrEmail || '').trim().toLowerCase());
    if (!docId) return () => {};
    return supabaseSubscribeSingleDoc<UserAccount>(USERS_COL, docId, onUpdate, onError);
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const docId = sanitizeDocId((userIdOrEmail || '').trim().toLowerCase());
    if (!docId) return () => {};
    const ref = doc(db, USERS_COL, docId);
    return onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          onUpdate(snap.data() as UserAccount);
        }
      },
      (err) => {
        markFirestoreQuotaIfExhausted(err, 'read');
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

export function subscribeToUsers(
  onUpdate: (users: UserAccount[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<UserAccount>(
      USERS_COL,
      {
        filters: [{ field: 'status', value: 'pendente' }],
        limitCount: REALTIME_LISTENER_LIMIT,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, USERS_COL),
      where('status', '==', 'pendente'),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: UserAccount[] = [];
        snapshot.forEach((d) => list.push(d.data() as UserAccount));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, USERS_COL);
        if (!isFirestoreQuotaError(err)) {
          console.warn('[Firestore] Users subscription error:', err);
        }
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

// ============================================================================
// 4. SCHOOLS (UNIDADES ESCOLARES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveSchoolToFirestore(school: AdminSchool): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Escola não confirmada no servidor.';
    notifyCloudWriteError(SCHOOLS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    if (!school || !school.name || school.name.toLowerCase().includes('modelo central')) {
      return { ok: false, error: 'Dados da unidade escolar inválidos.' };
    }
    const docId = sanitizeDocId(school.id || school.name.toLowerCase());
    if (!docId) return { ok: false, error: 'Identificador da escola inválido.' };
    removeEntityTombstone(SCHOOLS_COL, docId);
    removeEntityTombstone(SCHOOLS_COL, school.id || '');
    removeEntityTombstone(SCHOOLS_COL, school.name.trim().toLowerCase());
    if (school.codigoSIGE) {
      removeEntityTombstone(SCHOOLS_COL, school.codigoSIGE);
    }
    const { nowTs, nowIso } = resolveNowTimestamp((school as any)._updatedAt);
    const schoolPayload = cleanObject({
      ...school,
      _updatedAt: nowTs,
      updatedAt: nowIso,
    });
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(SCHOOLS_COL, docId);
      await awaitCloudWrite(supabaseSetDoc(SCHOOLS_COL, docId, schoolPayload, true));
      if (!existed) incrementDashboardStats({ totalSchools: 1 }).catch(() => {});
      return { ok: true, id: docId };
    }
    if (shouldSkipUnchangedWrite(SCHOOLS_COL, docId, schoolPayload)) {
      return { ok: true, id: docId };
    }
    const ref = doc(db, SCHOOLS_COL, docId);
    const isNew = !hasLocalRecordWithId(['ucore_admin_schools', 'ucore_registered_schools_v1'], docId);
    await awaitCloudWrite(setDoc(ref, schoolPayload, { merge: true }));
    markWrittenDocFingerprint(SCHOOLS_COL, docId, schoolPayload);
    invalidateFirestoreReadCache(SCHOOLS_COL);
    if (isNew) {
      incrementDashboardStats({ totalSchools: 1 }).catch(() => {});
    }
    return { ok: true, id: docId };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, SCHOOLS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar escola na nuvem.');
    notifyCloudWriteError(SCHOOLS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteSchoolFromFirestore(schoolId: string, schoolName?: string): Promise<void> {
  try {
    const docId = sanitizeDocId(schoolId);
    if (isSupabaseConfigured()) {
      let existed = false;
      if (docId) {
        addEntityTombstone(SCHOOLS_COL, docId);
        existed = await supabaseDocExists(SCHOOLS_COL, docId);
        await supabaseDeleteDoc(SCHOOLS_COL, docId);
      }
      if (schoolName) {
        const nameId = sanitizeDocId(schoolName.trim().toLowerCase());
        addEntityTombstone(SCHOOLS_COL, schoolName.trim().toLowerCase());
        if (nameId && nameId !== docId) {
          await supabaseDeleteDoc(SCHOOLS_COL, nameId);
        }
      }
      if (existed) incrementDashboardStats({ totalSchools: -1 }).catch(() => {});
      return;
    }
    let existed = false;
    if (docId) {
      addEntityTombstone(SCHOOLS_COL, docId);
      if (!isFirestoreWriteQuotaExhausted()) {
        const ref = doc(db, SCHOOLS_COL, docId);
        if (!isFirestoreReadQuotaExhausted()) {
          try {
            const snap = await getDoc(ref);
            existed = snap.exists();
          } catch {}
        }
        await deleteDoc(ref);
      }
    }
    if (schoolName && !isFirestoreWriteQuotaExhausted()) {
      const nameId = sanitizeDocId(schoolName.trim().toLowerCase());
      addEntityTombstone(SCHOOLS_COL, schoolName.trim().toLowerCase());
      if (nameId && nameId !== docId) {
        await deleteDoc(doc(db, SCHOOLS_COL, nameId)).catch(() => {});
      }
    }
    if (existed) {
      incrementDashboardStats({ totalSchools: -1 }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, SCHOOLS_COL);
  }
}

export async function fetchSchoolsFromFirestore(
  limitCount: number = 200,
  options?: { fromServer?: boolean }
): Promise<AdminSchool[]> {
  if (isSupabaseConfigured()) {
    const rawList = await supabaseFetchCollectionPaginated<AdminSchool>(SCHOOLS_COL, {
      maxItems: Math.min(Math.max(limitCount, 20), 250),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
    return rawList.filter(
      (data) => data && data.name && !data.name.toLowerCase().includes('modelo central')
    );
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  const boundedMax = Math.min(Math.max(limitCount, 20), 250);
  const runFetch = async (): Promise<AdminSchool[]> => {
    try {
      const rawList = await fetchCollectionPaginated<AdminSchool>(SCHOOLS_COL, {
        pageSize: 200,
        maxItems: boundedMax,
        fromServer: options?.fromServer,
        timeoutMs: 9000,
      });
      return rawList
        .filter((data) => data && data.name && !data.name.toLowerCase().includes('modelo central'))
        .sort((a: any, b: any) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
    } catch (error) {
      logFirestorePermissionOrQuotaError(error, OperationType.LIST, SCHOOLS_COL);
      return [];
    }
  };
  if (options?.fromServer) {
    invalidateFirestoreReadCache(SCHOOLS_COL);
    return runFetch();
  }
  return cachedFirestoreRead<AdminSchool[]>(
    `${SCHOOLS_COL}::list::${boundedMax}`,
    LONG_COLLECTION_CACHE_TTL_MS,
    runFetch,
    { skipCacheIfEmptyArray: true }
  );
}

export function subscribeToSchools(
  onUpdate: (schools: AdminSchool[]) => void,
  maxLimit: number = SCHOOLS_LIST_LIMIT
): Unsubscribe {
  if (isSupabaseConfigured()) {
    const safeLimit = Math.min(Math.max(maxLimit, 1), SCHOOLS_LIST_LIMIT);
    return supabaseSubscribeCollection<AdminSchool>(
      SCHOOLS_COL,
      { limitCount: safeLimit, orderField: 'updatedAt', orderDirection: 'desc' },
      (rows) => {
        onUpdate(rows.filter((data) => data && data.name && !data.name.toLowerCase().includes('modelo central')));
      }
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const safeLimit = Math.min(Math.max(maxLimit, 1), SCHOOLS_LIST_LIMIT);
    const q = query(
      collection(db, SCHOOLS_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: AdminSchool[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as AdminSchool;
          if (data && data.name && !data.name.toLowerCase().includes('modelo central')) {
            list.push(data);
          }
        });
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, SCHOOLS_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 5. TEACHERS (PROFESSORES / DOCENTES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveTeacherToFirestore(
  teacher: AdminTeacher | TeacherRegistrationData | DirectorTeacher | Record<string, any>
): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Docente não confirmado no servidor.';
    notifyCloudWriteError(TEACHERS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const rawName = (teacher as any).nomeCompleto || (teacher as any).name || (teacher as any).registrationData?.nomeCompleto || '';
    const rawBi = (teacher as any).biNif || (teacher as any).bi || (teacher as any).registrationData?.biNif || '';
    const id = sanitizeDocId(teacher.id || rawName);
    if (!id) return { ok: false, error: 'Identificador do docente inválido.' };
    removeEntityTombstone(TEACHERS_COL, id);
    if (teacher.id) removeEntityTombstone(TEACHERS_COL, String(teacher.id));
    if (rawName) removeEntityTombstone(TEACHERS_COL, String(rawName));
    if (rawBi) removeEntityTombstone(TEACHERS_COL, String(rawBi));

    const rawSchoolName = String(
      (teacher as any).nomeEscola ||
        (teacher as any).schoolName ||
        (teacher as any).registrationData?.nomeEscola ||
        ''
    ).trim();
    const rawSchoolId = String(
      (teacher as any).escolaId ||
        (teacher as any).schoolId ||
        (teacher as any).registrationData?.escolaId ||
        ''
    ).trim();
    const knownSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');
    const canonicalSchool = resolveCanonicalSchool(knownSchools, {
      schoolId: rawSchoolId,
      schoolName: !isPlaceholderSchoolName(rawSchoolName) ? rawSchoolName : undefined,
    });
    const resolvedSchoolName =
      canonicalSchool?.name ||
      (!isPlaceholderSchoolName(rawSchoolName) ? rawSchoolName : '') ||
      rawSchoolName ||
      'Escola Municipal de Quêssua';
    const resolvedSchoolId = canonicalSchool?.id || rawSchoolId || undefined;
    const rawStatus = String((teacher as any).status || (teacher as any).registrationData?.status || 'Ativo').trim();
    const cleanStatus = rawStatus.toLowerCase() === 'inativo' ? 'Inativo' : 'Ativo';

    const cleanTeacher = stripNestedRegistrationData(teacher as any);
    const flatReg = extractFlatRegistrationData(cleanTeacher) || {};
    const { registrationData: _omitReg, ...teacherRoot } = cleanTeacher;
    const mergedPayload: Record<string, any> = {
      ...flatReg,
      ...teacherRoot,
    };
    if (typeof mergedPayload.foto === 'string' && mergedPayload.foto.length > 220000) {
      delete mergedPayload.foto;
    }

    const { nowTs, nowIso } = resolveNowTimestamp();
    const teacherPayload = cleanObject({
      ...mergedPayload,
      id,
      name: rawName || (cleanTeacher as any).name,
      nomeCompleto: rawName || (cleanTeacher as any).nomeCompleto,
      schoolName: resolvedSchoolName,
      nomeEscola: resolvedSchoolName,
      ...(resolvedSchoolId ? { schoolId: resolvedSchoolId, escolaId: resolvedSchoolId } : {}),
      status: cleanStatus,
      ...(rawBi && rawBi !== '004928172ME041' ? { biNif: rawBi } : {}),
      _updatedAt: nowTs,
      updatedAt: nowIso,
    });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(supabaseSetDoc(TEACHERS_COL, id, teacherPayload, true));
      return { ok: true, id };
    }
    if (shouldSkipUnchangedWrite(TEACHERS_COL, id, teacherPayload)) {
      return { ok: true, id };
    }
    const ref = doc(db, TEACHERS_COL, id);
    await awaitCloudWrite(setDoc(ref, teacherPayload, { merge: true }));
    markWrittenDocFingerprint(TEACHERS_COL, id, teacherPayload);
    invalidateFirestoreReadCache(TEACHERS_COL);
    return { ok: true, id };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, TEACHERS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar docente na nuvem.');
    notifyCloudWriteError(TEACHERS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteTeacherFromFirestore(teacherId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(teacherId);
    if (!docId) return;
    addEntityTombstone(TEACHERS_COL, docId);
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(TEACHERS_COL, docId);
      await supabaseDeleteDoc(TEACHERS_COL, docId);
      if (existed) incrementDashboardStats({ totalTeachers: -1 }).catch(() => {});
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, TEACHERS_COL, docId);
    let existed = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        existed = snap.exists();
      } catch {}
    }
    await deleteDoc(ref);
    if (existed) {
      incrementDashboardStats({ totalTeachers: -1 }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, TEACHERS_COL);
  }
}

export async function clearAllTeachersFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(TEACHERS_COL);
    deleted.forEach((d) => addEntityTombstone(TEACHERS_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalTeachers: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  if (isFirestoreReadQuotaExhausted() || isFirestoreWriteQuotaExhausted()) return 0;
  try {
    let totalDeleted = 0;
    while (true) {
      const snapshot = await getDocs(
        query(collection(db, TEACHERS_COL), orderBy('updatedAt', 'desc'), limit(50))
      );
      if (snapshot.empty) break;
      const batch = writeBatch(db);
      snapshot.forEach((d) => {
        addEntityTombstone(TEACHERS_COL, d.id);
        batch.delete(d.ref);
        totalDeleted++;
      });
      await batch.commit();
      if (snapshot.size < 50) break;
    }
    if (totalDeleted > 0) {
      incrementDashboardStats({ totalTeachers: -totalDeleted }).catch(() => {});
    }
    return totalDeleted;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, TEACHERS_COL);
    return 0;
  }
}

function filterCloudTeachersForSchoolScope(
  list: any[],
  options?: { schoolId?: string; schoolName?: string }
): any[] {
  const cleanId = String(options?.schoolId || '').trim();
  const cleanName = String(options?.schoolName || '').trim();
  const validName = cleanName && !isPlaceholderSchoolName(cleanName) ? cleanName : '';
  if (!cleanId && !validName) return list;

  const knownSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');
  const targetSchool =
    resolveCanonicalSchool(knownSchools, {
      schoolId: cleanId || undefined,
      schoolName: validName || undefined,
    }) ||
    ({
      id: cleanId || 'scoped-school',
      name: validName || cleanId,
    } as AdminSchool);

  return list.filter((t) => doesTeacherBelongToSchool(t, targetSchool, knownSchools));
}

export async function fetchTeachersFromFirestore(options?: {
  schoolId?: string;
  schoolName?: string;
  limitCount?: number;
  fromServer?: boolean;
}): Promise<any[]> {
  if (isSupabaseConfigured()) {
    const maxItems = Math.min(Math.max(options?.limitCount ?? 1000, 20), 2000);
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    const rows = canonicalScopeId
      ? await supabaseFetchCollectionPaginated<any>(TEACHERS_COL, {
          maxItems,
          filters: [{ field: 'schoolId', value: canonicalScopeId }],
        })
      : await supabaseFetchCollectionPaginated<any>(TEACHERS_COL, {
          maxItems,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        });
    const scoped = filterCloudTeachersForSchoolScope(rows, options);
    return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  const maxItems = Math.min(Math.max(options?.limitCount ?? 1000, 20), 2000);
  const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
  const cacheKey = `${TEACHERS_COL}::${canonicalScopeId || 'all'}::${maxItems}`;
  const runFetch = async (): Promise<any[]> => {
    try {
      const list = canonicalScopeId
        ? await fetchCollectionPaginated<any>(TEACHERS_COL, {
            pageSize: 200,
            maxItems,
            constraints: [where('schoolId', '==', canonicalScopeId)],
            fromServer: options?.fromServer,
          }).catch(() => [])
        : await fetchCollectionPaginated<any>(TEACHERS_COL, {
            pageSize: 200,
            maxItems,
            fromServer: options?.fromServer,
          }).catch(() => []);

      const scoped = filterCloudTeachersForSchoolScope(list, options);
      return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
    } catch (err) {
      logFirestorePermissionOrQuotaError(err, OperationType.LIST, TEACHERS_COL);
      return [];
    }
  };
  if (options?.fromServer) {
    invalidateFirestoreReadCache(TEACHERS_COL);
    return runFetch();
  }
  return cachedFirestoreRead<any[]>(
    cacheKey,
    DEFAULT_COLLECTION_CACHE_TTL_MS,
    runFetch,
    { skipCacheIfEmptyArray: true }
  );
}

export function subscribeToTeachers(
  onUpdate: (teachers: any[]) => void,
  options?: { schoolId?: string; schoolName?: string; limitCount?: number }
): Unsubscribe {
  if (isSupabaseConfigured()) {
    const safeLimit = Math.min(Math.max(options?.limitCount ?? REALTIME_LISTENER_LIMIT, 1), 120);
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    return supabaseSubscribeCollection<any>(
      TEACHERS_COL,
      {
        limitCount: safeLimit,
        filters: canonicalScopeId ? [{ field: 'schoolId', value: canonicalScopeId }] : undefined,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      (rows) => {
        const scoped = filterCloudTeachersForSchoolScope(rows, options);
        scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
        onUpdate(scoped);
      }
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const safeLimit = Math.min(Math.max(options?.limitCount ?? REALTIME_LISTENER_LIMIT, 1), 35);
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    // Apenas 1 listener enxuto: filtrado por schoolId para directores/professores ou limitado para admin
    const q = canonicalScopeId
      ? query(collection(db, TEACHERS_COL), where('schoolId', '==', canonicalScopeId), limit(safeLimit))
      : query(collection(db, TEACHERS_COL), orderBy('updatedAt', 'desc'), limit(safeLimit));

    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          if (data) list.push(data);
        });
        const scoped = filterCloudTeachersForSchoolScope(list, options);
        scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
        onUpdate(scoped);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, TEACHERS_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 6. STUDENTS (ALUNOS / DISCENTES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveStudentToFirestore(
  student: StudentRegistrationData | AdminStudent | DirectorStudent | Record<string, any>
): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Matrícula não confirmada no servidor.';
    notifyCloudWriteError(STUDENTS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const nomeCompleto =
      (student as any).nomeCompleto ||
      (student as any).name ||
      (student as any).registrationData?.nomeCompleto ||
      'Estudante';
    const id = sanitizeDocId(student.id || nomeCompleto);
    if (!id) return { ok: false, error: 'Identificador do estudante inválido.' };
    removeEntityTombstone(STUDENTS_COL, id);
    if (student.id) removeEntityTombstone(STUDENTS_COL, String(student.id));
    if (nomeCompleto) removeEntityTombstone(STUDENTS_COL, String(nomeCompleto));
    const numDoc = (student as any).numeroDocumento || (student as any).registrationData?.numeroDocumento;
    if (numDoc) removeEntityTombstone(STUDENTS_COL, String(numDoc));

    const rawSchoolName = String(
      (student as any).escola ||
        (student as any).schoolName ||
        (student as any).nomeEscola ||
        (student as any).registrationData?.escola ||
        (student as any).registrationData?.nomeEscola ||
        ''
    ).trim();
    const rawSchoolId = String(
      (student as any).schoolId || (student as any).registrationData?.schoolId || ''
    ).trim();
    const knownSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');
    const canonicalSchool = resolveCanonicalSchool(knownSchools, {
      schoolId: rawSchoolId,
      schoolName: rawSchoolName,
    });
    const resolvedSchoolName =
      canonicalSchool?.name ||
      (!isPlaceholderSchoolName(rawSchoolName) ? rawSchoolName : '') ||
      rawSchoolName ||
      'Escola Oficial';
    const schoolId =
      canonicalSchool?.id ||
      rawSchoolId ||
      resolvedSchoolName ||
      'escola_municipal';
    const turma = (student as any).turma || (student as any).registrationData?.turma || 'Turma A';
    const classe =
      (student as any).classe ||
      (student as any).gradeClass ||
      (student as any).classeEtapaModulo ||
      (student as any).registrationData?.classe ||
      '1ª Classe';

    const cleanStudent = stripNestedRegistrationData(student as any);
    const flatReg = extractFlatRegistrationData(cleanStudent) || {};
    const { registrationData: _omitStReg, ...studentRoot } = cleanStudent;
    // Guard against Firestore's 1MB document limit when student has large base64 attachments
    const mergedPayload: Record<string, any> = {
      ...flatReg,
      ...studentRoot,
    };
    if (typeof mergedPayload.anexoDocumento === 'string' && mergedPayload.anexoDocumento.length > 220000) {
      delete mergedPayload.anexoDocumento;
    }
    if (typeof mergedPayload.foto === 'string' && mergedPayload.foto.length > 220000) {
      delete mergedPayload.foto;
    }
    const { nowTs, nowIso } = resolveNowTimestamp();
    const studentPayload = cleanObject({
      ...mergedPayload,
      id,
      nomeCompleto,
      name: nomeCompleto,
      escola: resolvedSchoolName,
      schoolName: resolvedSchoolName,
      schoolId,
      turma,
      classe,
      _updatedAt: nowTs,
      updatedAt: nowIso,
    });
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(STUDENTS_COL, id);
      await awaitCloudWrite(supabaseSetDoc(STUDENTS_COL, id, studentPayload, true));
      if (!existed) incrementDashboardStats({ totalStudents: 1 }).catch(() => {});
      return { ok: true, id };
    }
    if (shouldSkipUnchangedWrite(STUDENTS_COL, id, studentPayload)) {
      return { ok: true, id };
    }
    const ref = doc(db, STUDENTS_COL, id);
    const isNew = !hasLocalRecordWithId(
      ['ucore_admin_students', 'ucore_registered_students_v2', 'ucore_director_students'],
      id
    );
    await awaitCloudWrite(setDoc(ref, studentPayload, { merge: true }));
    markWrittenDocFingerprint(STUDENTS_COL, id, studentPayload);
    invalidateFirestoreReadCache(STUDENTS_COL);
    if (isNew) {
      incrementDashboardStats({ totalStudents: 1 }).catch(() => {});
    }
    return { ok: true, id };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, STUDENTS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar aluno na nuvem.');
    notifyCloudWriteError(STUDENTS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteStudentFromFirestore(studentId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(studentId);
    if (!docId) return;
    addEntityTombstone(STUDENTS_COL, docId);
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(STUDENTS_COL, docId);
      await supabaseDeleteDoc(STUDENTS_COL, docId);
      if (existed) incrementDashboardStats({ totalStudents: -1 }).catch(() => {});
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, STUDENTS_COL, docId);
    let existed = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        existed = snap.exists();
      } catch {}
    }
    await deleteDoc(ref);
    if (existed) {
      incrementDashboardStats({ totalStudents: -1 }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, STUDENTS_COL);
  }
}

export async function clearAllStudentsFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(STUDENTS_COL);
    deleted.forEach((d) => addEntityTombstone(STUDENTS_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalStudents: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  if (isFirestoreReadQuotaExhausted() || isFirestoreWriteQuotaExhausted()) return 0;
  try {
    let totalDeleted = 0;
    while (true) {
      const snapshot = await getDocs(
        query(collection(db, STUDENTS_COL), orderBy('updatedAt', 'desc'), limit(50))
      );
      if (snapshot.empty) break;
      const batch = writeBatch(db);
      snapshot.forEach((d) => {
        addEntityTombstone(STUDENTS_COL, d.id);
        batch.delete(d.ref);
        totalDeleted++;
      });
      await batch.commit();
      if (snapshot.size < 50) break;
    }
    if (totalDeleted > 0) {
      incrementDashboardStats({ totalStudents: -totalDeleted }).catch(() => {});
    }
    return totalDeleted;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, STUDENTS_COL);
    return 0;
  }
}

function resolveCanonicalScopeSchoolId(options?: { schoolId?: string; schoolName?: string }): string | undefined {
  const cleanId = String(options?.schoolId || '').trim();
  const cleanName = String(options?.schoolName || '').trim();
  const validName = cleanName && !isPlaceholderSchoolName(cleanName) ? cleanName : undefined;
  if (!cleanId && !validName) return undefined;
  const knownSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');
  const resolved = resolveCanonicalSchool(knownSchools, {
    schoolId: cleanId || undefined,
    schoolName: validName,
  });
  return resolved?.id || (cleanId || undefined);
}

function filterCloudStudentsForSchoolScope(
  list: any[],
  options?: { schoolId?: string; schoolName?: string }
): any[] {
  const cleanId = String(options?.schoolId || '').trim();
  const cleanName = String(options?.schoolName || '').trim();
  const validName = cleanName && !isPlaceholderSchoolName(cleanName) ? cleanName : '';
  if (!cleanId && !validName) return list;

  const knownSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');
  const targetSchool =
    resolveCanonicalSchool(knownSchools, {
      schoolId: cleanId || undefined,
      schoolName: validName || undefined,
    }) ||
    ({
      id: cleanId || 'scoped-school',
      name: validName || cleanId,
    } as AdminSchool);

  return list.filter((st) => doesStudentBelongToSchool(st, targetSchool, knownSchools));
}

export async function fetchStudentsFromFirestore(options?: {
  schoolId?: string;
  schoolName?: string;
  limitCount?: number;
  fromServer?: boolean;
}): Promise<any[]> {
  if (isSupabaseConfigured()) {
    const maxItems = Math.min(Math.max(options?.limitCount ?? 3000, 25), 5000);
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    const rows = canonicalScopeId
      ? await supabaseFetchCollectionPaginated<any>(STUDENTS_COL, {
          maxItems,
          filters: [{ field: 'schoolId', value: canonicalScopeId }],
        })
      : await supabaseFetchCollectionPaginated<any>(STUDENTS_COL, {
          maxItems,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        });
    const scoped = filterCloudStudentsForSchoolScope(rows, options);
    return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  const maxItems = Math.min(Math.max(options?.limitCount ?? 3000, 25), 5000);
  const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
  const cacheKey = `${STUDENTS_COL}::${canonicalScopeId || 'all'}::${maxItems}`;
  const runFetch = async (): Promise<any[]> => {
    try {
      const list = canonicalScopeId
        ? await fetchCollectionPaginated<any>(STUDENTS_COL, {
            pageSize: 200,
            maxItems,
            constraints: [where('schoolId', '==', canonicalScopeId)],
            fromServer: options?.fromServer,
          }).catch(() => [])
        : await fetchCollectionPaginated<any>(STUDENTS_COL, {
            pageSize: 200,
            maxItems,
            fromServer: options?.fromServer,
          }).catch(() => []);

      const scoped = filterCloudStudentsForSchoolScope(list, options);
      return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
    } catch (err) {
      logFirestorePermissionOrQuotaError(err, OperationType.LIST, STUDENTS_COL);
      return [];
    }
  };
  if (options?.fromServer) {
    invalidateFirestoreReadCache(STUDENTS_COL);
    return runFetch();
  }
  return cachedFirestoreRead<any[]>(
    cacheKey,
    DEFAULT_COLLECTION_CACHE_TTL_MS,
    runFetch,
    { skipCacheIfEmptyArray: true }
  );
}

export function subscribeToStudents(
  onUpdate: (students: any[]) => void,
  options?: { schoolId?: string; schoolName?: string; limitCount?: number }
): Unsubscribe {
  if (isSupabaseConfigured()) {
    const safeLimit = Math.min(Math.max(options?.limitCount ?? 40, 1), 150);
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    return supabaseSubscribeCollection<any>(
      STUDENTS_COL,
      {
        limitCount: safeLimit,
        filters: canonicalScopeId ? [{ field: 'schoolId', value: canonicalScopeId }] : undefined,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      (rows) => {
        const scoped = filterCloudStudentsForSchoolScope(rows, options);
        scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
        onUpdate(scoped);
      }
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    const safeLimit = Math.min(Math.max(options?.limitCount ?? (canonicalScopeId ? 40 : 30), 1), 45);
    // Apenas 1 listener enxuto: filtrado por schoolId para directores/professores ou limitado para admin
    const q = canonicalScopeId
      ? query(collection(db, STUDENTS_COL), where('schoolId', '==', canonicalScopeId), limit(safeLimit))
      : query(collection(db, STUDENTS_COL), orderBy('updatedAt', 'desc'), limit(safeLimit));

    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          if (data) list.push(data);
        });
        const scoped = filterCloudStudentsForSchoolScope(list, options);
        scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
        onUpdate(scoped);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, STUDENTS_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 7. DIRECTORS & DME STAFF - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveDirectorToFirestore(
  director: AdminDirector | DirectorRegistrationData | Record<string, any>
): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Director não confirmado no servidor.';
    notifyCloudWriteError(DIRECTORS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const rawName = (director as any).nomeCompleto || (director as any).name || (director as any).registrationData?.nomeCompleto || '';
    const id = sanitizeDocId(director.id || rawName);
    if (!id) return { ok: false, error: 'Identificador do director inválido.' };
    removeEntityTombstone(DIRECTORS_COL, id);
    if (director.id) removeEntityTombstone(DIRECTORS_COL, String(director.id));
    if (rawName) removeEntityTombstone(DIRECTORS_COL, String(rawName));
    const cleanDirector = stripNestedRegistrationData(director as any);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const directorPayload = cleanObject({
      ...cleanDirector,
      id,
      name: rawName || (cleanDirector as any).name,
      nomeCompleto: rawName || (cleanDirector as any).nomeCompleto,
      _updatedAt: nowTs,
      updatedAt: nowIso,
    });
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(DIRECTORS_COL, id);
      await awaitCloudWrite(supabaseSetDoc(DIRECTORS_COL, id, directorPayload, true));
      if (!existed) incrementDashboardStats({ totalDirectors: 1 }).catch(() => {});
      return { ok: true, id };
    }
    if (shouldSkipUnchangedWrite(DIRECTORS_COL, id, directorPayload)) {
      return { ok: true, id };
    }
    const ref = doc(db, DIRECTORS_COL, id);
    const isNew = !hasLocalRecordWithId(['ucore_admin_directors', 'ucore_registered_directors_v2'], id);
    await awaitCloudWrite(setDoc(ref, directorPayload, { merge: true }));
    markWrittenDocFingerprint(DIRECTORS_COL, id, directorPayload);
    invalidateFirestoreReadCache(DIRECTORS_COL);
    if (isNew) {
      incrementDashboardStats({ totalDirectors: 1 }).catch(() => {});
    }
    return { ok: true, id };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, DIRECTORS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar director na nuvem.');
    notifyCloudWriteError(DIRECTORS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteDirectorFromFirestore(directorId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(directorId);
    if (!docId) return;
    addEntityTombstone(DIRECTORS_COL, docId);
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(DIRECTORS_COL, docId);
      await supabaseDeleteDoc(DIRECTORS_COL, docId);
      if (existed) incrementDashboardStats({ totalDirectors: -1 }).catch(() => {});
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, DIRECTORS_COL, docId);
    await deleteDoc(ref);
    invalidateFirestoreReadCache(DIRECTORS_COL);
    incrementDashboardStats({ totalDirectors: -1 }).catch(() => {});
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, DIRECTORS_COL);
  }
}

export async function fetchDirectorsFromFirestore(limitCount: number = 60): Promise<any[]> {
  const boundedMax = Math.min(Math.max(limitCount, 20), 100);
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(DIRECTORS_COL, {
      maxItems: boundedMax,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  return cachedFirestoreRead<any[]>(
    `${DIRECTORS_COL}::list::${boundedMax}`,
    LONG_COLLECTION_CACHE_TTL_MS,
    () =>
      fetchCollectionPaginated<any>(DIRECTORS_COL, {
        pageSize: 50,
        maxItems: boundedMax,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      }),
    { skipCacheIfEmptyArray: true }
  );
}

export function subscribeToDirectors(onUpdate: (directors: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      DIRECTORS_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, DIRECTORS_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, DIRECTORS_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

export async function saveDmeStaffToFirestore(staff: Record<string, any>): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const id = sanitizeDocId(staff.id || staff.email || staff.role);
    if (!id) return;
    removeEntityTombstone(DME_STAFF_COL, id);
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      await supabaseSetDoc(DME_STAFF_COL, id, cleanObject({ ...staff, id, _updatedAt: nowTs, updatedAt: nowIso }), true);
      return;
    }
    const ref = doc(db, DME_STAFF_COL, id);
    await setDoc(ref, cleanObject({ ...staff, id, _updatedAt: nowTs, updatedAt: nowIso }), { merge: true });
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, DME_STAFF_COL);
  }
}

export async function deleteDmeStaffFromFirestore(staffId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(staffId);
    if (!docId) return;
    addEntityTombstone(DME_STAFF_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(DME_STAFF_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, DME_STAFF_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, DME_STAFF_COL);
  }
}

export async function fetchDmeStaffFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(DME_STAFF_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 100),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, DME_STAFF_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: any[] = [];
    snapshot.forEach((d) => list.push(d.data()));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, DME_STAFF_COL);
    return [];
  }
}

export function subscribeToDmeStaff(onUpdate: (staff: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      DME_STAFF_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, DME_STAFF_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, DME_STAFF_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 7B. OUTROS FUNCIONÁRIOS (ADMINISTRATIVOS, SECRETARIADO, AUXILIARES, SEGURANÇA)
// ============================================================================

export async function saveStaffToFirestore(staffMember: Record<string, any>): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const id = sanitizeDocId(
      staffMember.id || staffMember.bi || staffMember.agente || staffMember.nomeCompleto || staffMember.name
    );
    if (!id) return;
    removeEntityTombstone(STAFF_COL, id);
    const nomeCompleto = staffMember.nomeCompleto || staffMember.name || 'Funcionário';
    const funcao = staffMember.funcao || staffMember.role || staffMember.cargo || 'Administrativo / Apoio';
    const schoolName =
      staffMember.schoolName || staffMember.escola || staffMember.nomeEscola || 'Direcção Municipal de Educação';
    const { nowTs, nowIso } = resolveNowTimestamp();
    const staffPayload = cleanObject({
      ...staffMember,
      id,
      nomeCompleto,
      name: nomeCompleto,
      funcao,
      schoolName,
      _updatedAt: nowTs,
      updatedAt: nowIso,
    });
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(STAFF_COL, id);
      await supabaseSetDoc(STAFF_COL, id, staffPayload, true);
      if (!existed) incrementDashboardStats({ totalStaff: 1 }).catch(() => {});
      return;
    }
    if (shouldSkipUnchangedWrite(STAFF_COL, id, staffPayload)) {
      return;
    }
    const ref = doc(db, STAFF_COL, id);
    const isNew = !hasLocalRecordWithId(['ucore_registered_staff_v1'], id);
    await setDoc(ref, staffPayload, { merge: true });
    markWrittenDocFingerprint(STAFF_COL, id, staffPayload);
    invalidateFirestoreReadCache(STAFF_COL);
    if (isNew) {
      incrementDashboardStats({ totalStaff: 1 }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, STAFF_COL);
  }
}

export async function deleteStaffFromFirestore(staffId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(staffId);
    if (!docId) return;
    addEntityTombstone(STAFF_COL, docId);
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(STAFF_COL, docId);
      await supabaseDeleteDoc(STAFF_COL, docId);
      if (existed) incrementDashboardStats({ totalStaff: -1 }).catch(() => {});
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, STAFF_COL, docId);
    await deleteDoc(ref);
    invalidateFirestoreReadCache(STAFF_COL);
    incrementDashboardStats({ totalStaff: -1 }).catch(() => {});
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, STAFF_COL);
  }
}

export async function fetchStaffFromFirestore(limitCount: number = 60): Promise<any[]> {
  const boundedMax = Math.min(Math.max(limitCount, 20), 100);
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(STAFF_COL, {
      maxItems: boundedMax,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  return cachedFirestoreRead<any[]>(
    `${STAFF_COL}::list::${boundedMax}`,
    DEFAULT_COLLECTION_CACHE_TTL_MS,
    () =>
      fetchCollectionPaginated<any>(STAFF_COL, {
        pageSize: 50,
        maxItems: boundedMax,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      }),
    { skipCacheIfEmptyArray: true }
  );
}

export function subscribeToStaff(onUpdate: (staff: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      STAFF_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, STAFF_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, STAFF_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// High-capacity chunked batch writers (supports thousands of records in chunks of 450)
export async function saveBatchStudentsToFirestore(students: Record<string, any>[]): Promise<number> {
  if (!Array.isArray(students) || students.length === 0 || isFirestoreWriteQuotaExhausted()) return 0;
  let saved = 0;
  let newCount = 0;
  const existingIds = new Set(
    safeReadJsonArray<any>('ucore_admin_students').map((s) => sanitizeDocId(s?.id || s?.nomeCompleto || s?.name))
  );
  const { nowTs, nowIso } = resolveNowTimestamp();
  if (isSupabaseConfigured()) {
    const entries: Array<{ id: string; data: Record<string, any> }> = [];
    students.forEach((student) => {
      const id = sanitizeDocId(student.id || student.nomeCompleto || student.name);
      if (!id) return;
      if (!existingIds.has(id)) {
        existingIds.add(id);
        newCount++;
      }
      const nomeCompleto = student.nomeCompleto || student.name || 'Estudante';
      const schoolId = student.schoolId || student.escola || student.schoolName || 'escola_municipal';
      const turma = student.turma || 'Turma A';
      const classe = student.classe || student.gradeClass || student.classeEtapaModulo || '1ª Classe';
      entries.push({
        id,
        data: cleanObject({
          ...student,
          id,
          nomeCompleto,
          name: nomeCompleto,
          schoolId,
          turma,
          classe,
          _updatedAt: nowTs,
          updatedAt: nowIso,
        }),
      });
    });
    saved = await supabaseBatchUpsert(STUDENTS_COL, entries);
    if (newCount > 0) incrementDashboardStats({ totalStudents: newCount }).catch(() => {});
    return saved;
  }
  const CHUNK_SIZE = 450;
  for (let i = 0; i < students.length; i += CHUNK_SIZE) {
    const chunk = students.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((student) => {
      const id = sanitizeDocId(student.id || student.nomeCompleto || student.name);
      if (!id) return;
      if (!existingIds.has(id)) {
        existingIds.add(id);
        newCount++;
      }
      const nomeCompleto = student.nomeCompleto || student.name || 'Estudante';
      const schoolId = student.schoolId || student.escola || student.schoolName || 'escola_municipal';
      const turma = student.turma || 'Turma A';
      const classe = student.classe || student.gradeClass || student.classeEtapaModulo || '1ª Classe';
      const ref = doc(db, STUDENTS_COL, id);
      batch.set(
        ref,
        cleanObject({
          ...student,
          id,
          nomeCompleto,
          name: nomeCompleto,
          schoolId,
          turma,
          classe,
          _updatedAt: nowTs,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
      saved++;
    });
    await batch.commit();
  }
  if (newCount > 0) {
    incrementDashboardStats({ totalStudents: newCount }).catch(() => {});
  }
  return saved;
}

export async function saveBatchTeachersToFirestore(teachers: Record<string, any>[]): Promise<number> {
  if (!Array.isArray(teachers) || teachers.length === 0 || isFirestoreWriteQuotaExhausted()) return 0;
  let saved = 0;
  let newCount = 0;
  const existingIds = new Set(
    safeReadJsonArray<any>('ucore_admin_teachers').map((t) => sanitizeDocId(t?.id || t?.nomeCompleto || t?.name))
  );
  const { nowTs, nowIso } = resolveNowTimestamp();
  if (isSupabaseConfigured()) {
    const entries: Array<{ id: string; data: Record<string, any> }> = [];
    teachers.forEach((teacher) => {
      const id = sanitizeDocId(teacher.id || teacher.nomeCompleto || teacher.name);
      if (!id) return;
      if (!existingIds.has(id)) {
        existingIds.add(id);
        newCount++;
      }
      entries.push({ id, data: cleanObject({ ...teacher, id, _updatedAt: nowTs, updatedAt: nowIso }) });
    });
    saved = await supabaseBatchUpsert(TEACHERS_COL, entries);
    if (newCount > 0) incrementDashboardStats({ totalTeachers: newCount }).catch(() => {});
    return saved;
  }
  const CHUNK_SIZE = 450;
  for (let i = 0; i < teachers.length; i += CHUNK_SIZE) {
    const chunk = teachers.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((teacher) => {
      const id = sanitizeDocId(teacher.id || teacher.nomeCompleto || teacher.name);
      if (!id) return;
      if (!existingIds.has(id)) {
        existingIds.add(id);
        newCount++;
      }
      const ref = doc(db, TEACHERS_COL, id);
      batch.set(
        ref,
        cleanObject({ ...teacher, id, _updatedAt: nowTs, updatedAt: nowIso }),
        { merge: true }
      );
      saved++;
    });
    await batch.commit();
  }
  if (newCount > 0) {
    incrementDashboardStats({ totalTeachers: newCount }).catch(() => {});
  }
  return saved;
}

export async function saveBatchStaffToFirestore(staffList: Record<string, any>[]): Promise<number> {
  if (!Array.isArray(staffList) || staffList.length === 0 || isFirestoreWriteQuotaExhausted()) return 0;
  let saved = 0;
  let newCount = 0;
  const existingIds = new Set(
    safeReadJsonArray<any>('ucore_registered_staff_v1').map((s) =>
      sanitizeDocId(s?.id || s?.bi || s?.agente || s?.nomeCompleto || s?.name)
    )
  );
  const { nowTs, nowIso } = resolveNowTimestamp();
  if (isSupabaseConfigured()) {
    const entries: Array<{ id: string; data: Record<string, any> }> = [];
    staffList.forEach((staffMember) => {
      const id = sanitizeDocId(
        staffMember.id || staffMember.bi || staffMember.agente || staffMember.nomeCompleto || staffMember.name
      );
      if (!id) return;
      if (!existingIds.has(id)) {
        existingIds.add(id);
        newCount++;
      }
      const nomeCompleto = staffMember.nomeCompleto || staffMember.name || 'Funcionário';
      const funcao = staffMember.funcao || staffMember.role || staffMember.cargo || 'Administrativo / Apoio';
      const schoolName =
        staffMember.schoolName || staffMember.escola || staffMember.nomeEscola || 'Direcção Municipal de Educação';
      entries.push({
        id,
        data: cleanObject({
          ...staffMember,
          id,
          nomeCompleto,
          name: nomeCompleto,
          funcao,
          schoolName,
          _updatedAt: nowTs,
          updatedAt: nowIso,
        }),
      });
    });
    saved = await supabaseBatchUpsert(STAFF_COL, entries);
    if (newCount > 0) incrementDashboardStats({ totalStaff: newCount }).catch(() => {});
    return saved;
  }
  const CHUNK_SIZE = 450;
  for (let i = 0; i < staffList.length; i += CHUNK_SIZE) {
    const chunk = staffList.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((staffMember) => {
      const id = sanitizeDocId(
        staffMember.id || staffMember.bi || staffMember.agente || staffMember.nomeCompleto || staffMember.name
      );
      if (!id) return;
      if (!existingIds.has(id)) {
        existingIds.add(id);
        newCount++;
      }
      const nomeCompleto = staffMember.nomeCompleto || staffMember.name || 'Funcionário';
      const funcao = staffMember.funcao || staffMember.role || staffMember.cargo || 'Administrativo / Apoio';
      const schoolName =
        staffMember.schoolName || staffMember.escola || staffMember.nomeEscola || 'Direcção Municipal de Educação';
      const ref = doc(db, STAFF_COL, id);
      batch.set(
        ref,
        cleanObject({
          ...staffMember,
          id,
          nomeCompleto,
          name: nomeCompleto,
          funcao,
          schoolName,
          _updatedAt: nowTs,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
      saved++;
    });
    await batch.commit();
  }
  if (newCount > 0) {
    incrementDashboardStats({ totalStaff: newCount }).catch(() => {});
  }
  return saved;
}

// ============================================================================
// 8. EFECTIVIDADE - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveEfectividadeToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Declaração de efectividade não confirmada no servidor.';
    notifyCloudWriteError(EFECTIVIDADE_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const docId = sanitizeDocId(record.id || record.bi || record.agente);
    if (!docId) return { ok: false, error: 'Identificador da declaração inválido.' };
    removeEntityTombstone(EFECTIVIDADE_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(EFECTIVIDADE_COL, docId);
      await awaitCloudWrite(supabaseSetDoc(EFECTIVIDADE_COL, docId, payload, true));
      if (!existed) incrementDashboardStats({ totalEfectividade: 1 }).catch(() => {});
      invalidateFirestoreReadCache(EFECTIVIDADE_COL);
      return { ok: true, id: docId };
    }
    const ref = doc(db, EFECTIVIDADE_COL, docId);
    let isNew = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        isNew = !snap.exists();
      } catch {}
    }
    await awaitCloudWrite(setDoc(ref, payload, { merge: true }));
    markWrittenDocFingerprint(EFECTIVIDADE_COL, docId, payload);
    invalidateFirestoreReadCache(EFECTIVIDADE_COL);
    if (isNew) {
      incrementDashboardStats({ totalEfectividade: 1 }).catch(() => {});
    }
    return { ok: true, id: docId };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, EFECTIVIDADE_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar declaração de efectividade na nuvem.');
    notifyCloudWriteError(EFECTIVIDADE_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteEfectividadeFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(EFECTIVIDADE_COL, docId);
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(EFECTIVIDADE_COL, docId);
      await supabaseDeleteDoc(EFECTIVIDADE_COL, docId);
      if (existed) incrementDashboardStats({ totalEfectividade: -1 }).catch(() => {});
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, EFECTIVIDADE_COL, docId);
    let existed = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        existed = snap.exists();
      } catch {}
    }
    await deleteDoc(ref);
    if (existed) {
      incrementDashboardStats({ totalEfectividade: -1 }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, EFECTIVIDADE_COL);
  }
}

export async function clearAllEfectividadeFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(EFECTIVIDADE_COL);
    deleted.forEach((d) => addEntityTombstone(EFECTIVIDADE_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalEfectividade: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  if (isFirestoreReadQuotaExhausted() || isFirestoreWriteQuotaExhausted()) return 0;
  try {
    let totalDeleted = 0;
    while (true) {
      const snapshot = await getDocs(
        query(collection(db, EFECTIVIDADE_COL), orderBy('updatedAt', 'desc'), limit(50))
      );
      if (snapshot.empty) break;
      const batch = writeBatch(db);
      snapshot.forEach((d) => {
        addEntityTombstone(EFECTIVIDADE_COL, d.id);
        batch.delete(d.ref);
        totalDeleted++;
      });
      await batch.commit();
      if (snapshot.size < 50) break;
    }
    if (totalDeleted > 0) {
      incrementDashboardStats({ totalEfectividade: -totalDeleted }).catch(() => {});
    }
    return totalDeleted;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, EFECTIVIDADE_COL);
    return 0;
  }
}

export async function fetchEfectividadeFromFirestore(
  maxItems: number = 5000,
  options?: { fromServer?: boolean }
): Promise<any[]> {
  const safeMax = Math.min(Math.max(maxItems, 50), 10000);
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(EFECTIVIDADE_COL, {
      pageSize: 200,
      maxItems: safeMax,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    // Paginação completa sem orderBy('updatedAt') para NUNCA excluir registos legados sem updatedAt
    const list = await fetchCollectionPaginated<any>(EFECTIVIDADE_COL, {
      pageSize: 200,
      maxItems: safeMax,
      fromServer: options?.fromServer,
      timeoutMs: 10000,
    });
    return list.sort((a, b) => {
      const aTs = Number(a?._updatedAt || Date.parse(a?.updatedAt || a?.dataEmissao || '') || 0);
      const bTs = Number(b?._updatedAt || Date.parse(b?.updatedAt || b?.dataEmissao || '') || 0);
      return bTs - aTs;
    });
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, EFECTIVIDADE_COL);
    return [];
  }
}

export function subscribeToEfectividade(onUpdate: (records: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      EFECTIVIDADE_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, EFECTIVIDADE_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, EFECTIVIDADE_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 8B. DECLARAÇÃO DE SERVIÇO - FIRESTORE CLOUD STORE (INDEPENDENT OF EFECTIVIDADE)
// ============================================================================

export async function saveDeclaracaoServicoToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Declaração de serviço não confirmada no servidor.';
    notifyCloudWriteError(DECLARACAO_SERVICO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const docId = sanitizeDocId(record.id || record.ref || record.bi || record.agente);
    if (!docId) return { ok: false, error: 'Identificador da declaração de serviço inválido.' };
    removeEntityTombstone(DECLARACAO_SERVICO_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(DECLARACAO_SERVICO_COL, docId);
      await awaitCloudWrite(supabaseSetDoc(DECLARACAO_SERVICO_COL, docId, payload, true));
      if (!existed) incrementDashboardStats({ totalDeclaracaoServico: 1 }).catch(() => {});
      invalidateFirestoreReadCache(DECLARACAO_SERVICO_COL);
      return { ok: true, id: docId };
    }
    const ref = doc(db, DECLARACAO_SERVICO_COL, docId);
    let isNew = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        isNew = !snap.exists();
      } catch {}
    }
    await awaitCloudWrite(setDoc(ref, payload, { merge: true }));
    markWrittenDocFingerprint(DECLARACAO_SERVICO_COL, docId, payload);
    invalidateFirestoreReadCache(DECLARACAO_SERVICO_COL);
    if (isNew) {
      incrementDashboardStats({ totalDeclaracaoServico: 1 }).catch(() => {});
    }
    return { ok: true, id: docId };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, DECLARACAO_SERVICO_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar declaração de serviço na nuvem.');
    notifyCloudWriteError(DECLARACAO_SERVICO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteDeclaracaoServicoFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(DECLARACAO_SERVICO_COL, docId);
    if (isSupabaseConfigured()) {
      const existed = await supabaseDocExists(DECLARACAO_SERVICO_COL, docId);
      await supabaseDeleteDoc(DECLARACAO_SERVICO_COL, docId);
      if (existed) incrementDashboardStats({ totalDeclaracaoServico: -1 }).catch(() => {});
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    const ref = doc(db, DECLARACAO_SERVICO_COL, docId);
    let existed = false;
    if (!isFirestoreReadQuotaExhausted()) {
      try {
        const snap = await getDoc(ref);
        existed = snap.exists();
      } catch {}
    }
    await deleteDoc(ref);
    if (existed) {
      incrementDashboardStats({ totalDeclaracaoServico: -1 }).catch(() => {});
    }
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, DECLARACAO_SERVICO_COL);
  }
}

export async function clearAllDeclaracaoServicoFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(DECLARACAO_SERVICO_COL);
    deleted.forEach((d) => addEntityTombstone(DECLARACAO_SERVICO_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalDeclaracaoServico: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  if (isFirestoreReadQuotaExhausted() || isFirestoreWriteQuotaExhausted()) return 0;
  try {
    let totalDeleted = 0;
    while (true) {
      const snapshot = await getDocs(
        query(collection(db, DECLARACAO_SERVICO_COL), orderBy('updatedAt', 'desc'), limit(50))
      );
      if (snapshot.empty) break;
      const batch = writeBatch(db);
      snapshot.forEach((d) => {
        addEntityTombstone(DECLARACAO_SERVICO_COL, d.id);
        batch.delete(d.ref);
        totalDeleted++;
      });
      await batch.commit();
      if (snapshot.size < 50) break;
    }
    if (totalDeleted > 0) {
      incrementDashboardStats({ totalDeclaracaoServico: -totalDeleted }).catch(() => {});
    }
    return totalDeleted;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, DECLARACAO_SERVICO_COL);
    return 0;
  }
}

export async function fetchDeclaracaoServicoFromFirestore(
  maxItems: number = 2000,
  options?: { fromServer?: boolean }
): Promise<any[]> {
  const safeMax = Math.min(Math.max(maxItems, 50), 5000);
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(DECLARACAO_SERVICO_COL, {
      pageSize: 200,
      maxItems: safeMax,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const list = await fetchCollectionPaginated<any>(DECLARACAO_SERVICO_COL, {
      pageSize: 200,
      maxItems: safeMax,
      fromServer: options?.fromServer,
      timeoutMs: 10000,
    });
    return list.sort((a, b) => {
      const aTs = Number(a?._updatedAt || Date.parse(a?.updatedAt || a?.dataEmissao || '') || 0);
      const bTs = Number(b?._updatedAt || Date.parse(b?.updatedAt || b?.dataEmissao || '') || 0);
      return bTs - aTs;
    });
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, DECLARACAO_SERVICO_COL);
    return [];
  }
}

export function subscribeToDeclaracaoServico(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      DECLARACAO_SERVICO_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, DECLARACAO_SERVICO_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, DECLARACAO_SERVICO_COL);
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

// ============================================================================
// 9. MINI-PAUTAS & GRADES - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveMiniPautaToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Notas/mini-pauta não confirmadas no servidor.';
    notifyCloudWriteError(GRADES_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const normToken = (v?: string) =>
      String(v || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\bn\s*\.?\s*[ºªo°]\b/gi, 'n')
        .replace(/[ºª°]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    const rawSchool = String(record.schoolName || '').trim();
    const schoolSlug =
      rawSchool && !isPlaceholderSchoolName(rawSchool)
        ? normToken(rawSchool)
        : 'escola-geral';
    const classeToken = normToken(record.classe || record.className || '4a-classe');
    const turmaRaw = normToken(record.turma || 'turma-a');
    const turmaToken = turmaRaw.startsWith('turma-') ? turmaRaw : `turma-${turmaRaw}`;
    const discToken = normToken(record.disciplina || record.subject || 'disciplina');
    const key = `mp-${schoolSlug}-${classeToken}-${turmaToken}-${discToken}`;
    const docId = sanitizeDocId(record.id || key);
    if (!docId) return { ok: false, error: 'Identificador da mini-pauta inválido.' };
    const { nowTs, nowIso } = resolveNowTimestamp();
    const validUpdatedAt =
      typeof record.updatedAt === 'string' && !Number.isNaN(Date.parse(record.updatedAt))
        ? record.updatedAt
        : nowIso;
    const payload = cleanObject({
      ...record,
      id: record.id || docId,
      _updatedAt: Number(record._updatedAt) || nowTs,
      updatedAt: validUpdatedAt,
    });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(supabaseSetDoc(GRADES_COL, docId, payload, true));
      return { ok: true, id: docId };
    }
    if (shouldSkipUnchangedWrite(GRADES_COL, docId, payload)) {
      return { ok: true, id: docId };
    }
    const ref = doc(db, GRADES_COL, docId);
    await awaitCloudWrite(setDoc(ref, payload, { merge: true }));
    markWrittenDocFingerprint(GRADES_COL, docId, payload);
    invalidateFirestoreReadCache(GRADES_COL);
    return { ok: true, id: docId };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, GRADES_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar mini-pauta na nuvem.');
    notifyCloudWriteError(GRADES_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function fetchMiniPautasFromFirestore(limitCount: number = 60): Promise<any[]> {
  const boundedMax = Math.min(Math.max(limitCount, 20), 120);
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(GRADES_COL, {
      maxItems: boundedMax,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  return cachedFirestoreRead<any[]>(
    `${GRADES_COL}::list::${boundedMax}`,
    DEFAULT_COLLECTION_CACHE_TTL_MS,
    () =>
      fetchCollectionPaginated<any>(GRADES_COL, {
        pageSize: 50,
        maxItems: boundedMax,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      }),
    { skipCacheIfEmptyArray: true }
  );
}

export function subscribeToMiniPautas(onUpdate: (records: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      GRADES_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, GRADES_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, GRADES_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 10. ATTENDANCE (ASSIDUIDADE DE ALUNOS E PROFESSORES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveAttendanceToFirestore(
  record: Record<string, any>,
  kind: 'student' | 'teacher'
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const targetId = kind === 'student' ? record.studentId : record.teacherId;
    const docId = sanitizeDocId(`${kind}_${targetId}_${record.date}`);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, attendanceKind: kind, docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await supabaseSetDoc(ATTENDANCE_COL, docId, payload, true);
      return;
    }
    const ref = doc(db, ATTENDANCE_COL, docId);
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ATTENDANCE_COL);
  }
}

export async function saveBatchAttendanceToFirestore(
  records: Record<string, any>[],
  kind: 'student' | 'teacher'
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    if (!Array.isArray(records) || records.length === 0) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      const entries = records
        .map((record) => {
          const targetId = kind === 'student' ? record.studentId : record.teacherId;
          const docId = sanitizeDocId(`${kind}_${targetId}_${record.date}`);
          if (!docId) return null;
          return {
            id: docId,
            data: cleanObject({ ...record, attendanceKind: kind, docId, _updatedAt: nowTs, updatedAt: nowIso }),
          };
        })
        .filter(Boolean) as Array<{ id: string; data: Record<string, any> }>;
      await supabaseBatchUpsert(ATTENDANCE_COL, entries);
      return;
    }
    const batch = writeBatch(db);
    records.forEach((record) => {
      const targetId = kind === 'student' ? record.studentId : record.teacherId;
      const docId = sanitizeDocId(`${kind}_${targetId}_${record.date}`);
      if (docId) {
        const ref = doc(db, ATTENDANCE_COL, docId);
        batch.set(
          ref,
          cleanObject({ ...record, attendanceKind: kind, docId, _updatedAt: nowTs, updatedAt: nowIso }),
          { merge: true }
        );
      }
    });
    await batch.commit();
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ATTENDANCE_COL);
  }
}

export async function fetchAttendanceFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(ATTENDANCE_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 500),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, ATTENDANCE_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: any[] = [];
    snapshot.forEach((d) => list.push(d.data()));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, ATTENDANCE_COL);
    return [];
  }
}

export function subscribeToAttendance(onUpdate: (records: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      ATTENDANCE_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, ATTENDANCE_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, ATTENDANCE_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 11. ANNOUNCEMENTS, ROOMS, CLASSES & CHAT - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveAnnouncementToFirestore(announcement: SchoolAnnouncement): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(announcement.id);
    if (!docId) return;
    removeEntityTombstone(ANNOUNCEMENTS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      await supabaseSetDoc(ANNOUNCEMENTS_COL, docId, cleanObject({ ...announcement, _updatedAt: nowTs, updatedAt: nowIso }), true);
      return;
    }
    const ref = doc(db, ANNOUNCEMENTS_COL, docId);
    await setDoc(
      ref,
      cleanObject({ ...announcement, _updatedAt: nowTs, updatedAt: nowIso }),
      { merge: true }
    );
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ANNOUNCEMENTS_COL);
  }
}

export async function deleteAnnouncementFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(ANNOUNCEMENTS_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(ANNOUNCEMENTS_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, ANNOUNCEMENTS_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, ANNOUNCEMENTS_COL);
  }
}

export async function fetchAnnouncementsFromFirestore(
  limitCount: number = ANNOUNCEMENTS_LIMIT
): Promise<SchoolAnnouncement[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<SchoolAnnouncement>(ANNOUNCEMENTS_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), ANNOUNCEMENTS_LIMIT),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), ANNOUNCEMENTS_LIMIT);
    const q = query(
      collection(db, ANNOUNCEMENTS_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: SchoolAnnouncement[] = [];
    snapshot.forEach((d) => list.push(d.data() as SchoolAnnouncement));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, ANNOUNCEMENTS_COL);
    return [];
  }
}

export function subscribeToAnnouncements(onUpdate: (list: SchoolAnnouncement[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<SchoolAnnouncement>(
      ANNOUNCEMENTS_COL,
      { limitCount: ANNOUNCEMENTS_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, ANNOUNCEMENTS_COL),
      orderBy('updatedAt', 'desc'),
      limit(ANNOUNCEMENTS_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: SchoolAnnouncement[] = [];
        snapshot.forEach((d) => list.push(d.data() as SchoolAnnouncement));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, ANNOUNCEMENTS_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

export async function saveRoomToFirestore(room: DirectorRoom): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(room.id || room.roomNumber);
    if (!docId) return;
    removeEntityTombstone(ROOMS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      await supabaseSetDoc(ROOMS_COL, docId, cleanObject({ ...room, _updatedAt: nowTs, updatedAt: nowIso }), true);
      return;
    }
    const ref = doc(db, ROOMS_COL, docId);
    await setDoc(ref, cleanObject({ ...room, _updatedAt: nowTs, updatedAt: nowIso }), { merge: true });
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ROOMS_COL);
  }
}

export async function deleteRoomFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(ROOMS_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(ROOMS_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, ROOMS_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, ROOMS_COL);
  }
}

export async function fetchRoomsFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<DirectorRoom[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<DirectorRoom>(ROOMS_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, ROOMS_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: DirectorRoom[] = [];
    snapshot.forEach((d) => list.push(d.data() as DirectorRoom));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, ROOMS_COL);
    return [];
  }
}

export function subscribeToRooms(onUpdate: (list: DirectorRoom[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<DirectorRoom>(
      ROOMS_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, ROOMS_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: DirectorRoom[] = [];
        snapshot.forEach((d) => list.push(d.data() as DirectorRoom));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, ROOMS_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

export async function saveClassToFirestore(cls: DirectorClass): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(cls.id || cls.name);
    if (!docId) return;
    removeEntityTombstone(CLASSES_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      await supabaseSetDoc(CLASSES_COL, docId, cleanObject({ ...cls, _updatedAt: nowTs, updatedAt: nowIso }), true);
      return;
    }
    const ref = doc(db, CLASSES_COL, docId);
    await setDoc(ref, cleanObject({ ...cls, _updatedAt: nowTs, updatedAt: nowIso }), { merge: true });
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, CLASSES_COL);
  }
}

export async function deleteClassFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(CLASSES_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(CLASSES_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, CLASSES_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, CLASSES_COL);
  }
}

export async function fetchClassesFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<DirectorClass[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<DirectorClass>(CLASSES_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, CLASSES_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: DirectorClass[] = [];
    snapshot.forEach((d) => list.push(d.data() as DirectorClass));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, CLASSES_COL);
    return [];
  }
}

export function subscribeToClasses(onUpdate: (list: DirectorClass[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<DirectorClass>(
      CLASSES_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, CLASSES_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: DirectorClass[] = [];
        snapshot.forEach((d) => list.push(d.data() as DirectorClass));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, CLASSES_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

export async function saveChatMessageToFirestore(message: ChatMessage): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(message.id);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      await supabaseSetDoc(CHAT_MESSAGES_COL, docId, cleanObject({ ...message, _updatedAt: nowTs, updatedAt: nowIso }), true);
      return;
    }
    const ref = doc(db, CHAT_MESSAGES_COL, docId);
    await setDoc(
      ref,
      cleanObject({ ...message, _updatedAt: nowTs, updatedAt: nowIso }),
      { merge: true }
    );
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, CHAT_MESSAGES_COL);
  }
}

export function subscribeToChatMessages(
  onUpdate: (list: ChatMessage[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<ChatMessage>(
      CHAT_MESSAGES_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, CHAT_MESSAGES_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: ChatMessage[] = [];
        snapshot.forEach((d) => list.push(d.data() as ChatMessage));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, CHAT_MESSAGES_COL);
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

// ============================================================================
// 11B. GUIAS DE FÉRIAS & GUIAS DE COLOCAÇÃO - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveGuiaFeriasToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Guia de férias não confirmada no servidor.';
    notifyCloudWriteError(GUIAS_FERIAS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const docId = sanitizeDocId(record.id || `${record.ng || ''}_${record.ang || ''}_${record.agente || ''}`);
    if (!docId) return { ok: false, error: 'Identificador da guia de férias inválido.' };
    removeEntityTombstone(GUIAS_FERIAS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(supabaseSetDoc(GUIAS_FERIAS_COL, docId, payload, true));
      return { ok: true, id: docId };
    }
    const ref = doc(db, GUIAS_FERIAS_COL, docId);
    await awaitCloudWrite(setDoc(ref, payload, { merge: true }));
    invalidateFirestoreReadCache(GUIAS_FERIAS_COL);
    return { ok: true, id: docId };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, GUIAS_FERIAS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar guia de férias na nuvem.');
    notifyCloudWriteError(GUIAS_FERIAS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteGuiaFeriasFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(GUIAS_FERIAS_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(GUIAS_FERIAS_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, GUIAS_FERIAS_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, GUIAS_FERIAS_COL);
  }
}

export async function fetchGuiasFeriasFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(GUIAS_FERIAS_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, GUIAS_FERIAS_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: any[] = [];
    snapshot.forEach((d) => list.push(d.data()));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, GUIAS_FERIAS_COL);
    return [];
  }
}

export function subscribeToGuiasFerias(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      GUIAS_FERIAS_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, GUIAS_FERIAS_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, GUIAS_FERIAS_COL);
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

export async function saveGuiaColocacaoToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Guia de colocação não confirmada no servidor.';
    notifyCloudWriteError(GUIAS_COLOCACAO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const docId = sanitizeDocId(record.id || `${record.num || ''}_${record.ano || ''}_${record.agente || ''}`);
    if (!docId) return { ok: false, error: 'Identificador da guia de colocação inválido.' };
    removeEntityTombstone(GUIAS_COLOCACAO_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(supabaseSetDoc(GUIAS_COLOCACAO_COL, docId, payload, true));
      return { ok: true, id: docId };
    }
    const ref = doc(db, GUIAS_COLOCACAO_COL, docId);
    await awaitCloudWrite(setDoc(ref, payload, { merge: true }));
    invalidateFirestoreReadCache(GUIAS_COLOCACAO_COL);
    return { ok: true, id: docId };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, GUIAS_COLOCACAO_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar guia de colocação na nuvem.');
    notifyCloudWriteError(GUIAS_COLOCACAO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteGuiaColocacaoFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(GUIAS_COLOCACAO_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(GUIAS_COLOCACAO_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, GUIAS_COLOCACAO_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, GUIAS_COLOCACAO_COL);
  }
}

export async function fetchGuiasColocacaoFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(GUIAS_COLOCACAO_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, GUIAS_COLOCACAO_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: any[] = [];
    snapshot.forEach((d) => list.push(d.data()));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, GUIAS_COLOCACAO_COL);
    return [];
  }
}

export function subscribeToGuiasColocacao(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      GUIAS_COLOCACAO_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, GUIAS_COLOCACAO_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, GUIAS_COLOCACAO_COL);
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

export async function saveFichaAvaliacaoToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  if (isFirestoreWriteQuotaExhausted()) {
    const errMsg = 'Limite diário de escritas na nuvem atingido. Ficha de avaliação não confirmada no servidor.';
    notifyCloudWriteError(FICHAS_AVALIACAO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
  try {
    const docId = sanitizeDocId(record.id || `${record.agente || ''}_${record.dataAval || ''}`);
    if (!docId) return { ok: false, error: 'Identificador da ficha de avaliação inválido.' };
    removeEntityTombstone(FICHAS_AVALIACAO_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(supabaseSetDoc(FICHAS_AVALIACAO_COL, docId, payload, true));
      return { ok: true, id: docId };
    }
    const ref = doc(db, FICHAS_AVALIACAO_COL, docId);
    await awaitCloudWrite(setDoc(ref, payload, { merge: true }));
    invalidateFirestoreReadCache(FICHAS_AVALIACAO_COL);
    return { ok: true, id: docId };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, FICHAS_AVALIACAO_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar ficha de avaliação na nuvem.');
    notifyCloudWriteError(FICHAS_AVALIACAO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteFichaAvaliacaoFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(FICHAS_AVALIACAO_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(FICHAS_AVALIACAO_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, FICHAS_AVALIACAO_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, FICHAS_AVALIACAO_COL);
  }
}

export async function fetchFichasAvaliacaoFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(FICHAS_AVALIACAO_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, FICHAS_AVALIACAO_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: any[] = [];
    snapshot.forEach((d) => list.push(d.data()));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, FICHAS_AVALIACAO_COL);
    return [];
  }
}

export function subscribeToFichasAvaliacao(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      FICHAS_AVALIACAO_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, FICHAS_AVALIACAO_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, FICHAS_AVALIACAO_COL);
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

export async function saveCadastroDocenteToFirestore(record: Record<string, any>): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  try {
    const docId = sanitizeDocId(record.id || `${record.numNota || ''}_${record.bi || ''}_${record.nome || ''}`);
    if (!docId) return;
    removeEntityTombstone(CADASTRO_DOCENTE_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    if (isSupabaseConfigured()) {
      await supabaseSetDoc(
        CADASTRO_DOCENTE_COL,
        docId,
        cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso }),
        true
      );
      return;
    }
    const ref = doc(db, CADASTRO_DOCENTE_COL, docId);
    await setDoc(
      ref,
      cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso }),
      { merge: true }
    );
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, CADASTRO_DOCENTE_COL);
  }
}

export async function deleteCadastroDocenteFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    addEntityTombstone(CADASTRO_DOCENTE_COL, docId);
    if (isSupabaseConfigured()) {
      await supabaseDeleteDoc(CADASTRO_DOCENTE_COL, docId);
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) return;
    await deleteDoc(doc(db, CADASTRO_DOCENTE_COL, docId));
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, CADASTRO_DOCENTE_COL);
  }
}

export async function fetchCadastroDocenteFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(CADASTRO_DOCENTE_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, CADASTRO_DOCENTE_COL),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: any[] = [];
    snapshot.forEach((d) => list.push(d.data()));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, CADASTRO_DOCENTE_COL);
    return [];
  }
}

export function subscribeToCadastroDocente(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      CADASTRO_DOCENTE_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, CADASTRO_DOCENTE_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, CADASTRO_DOCENTE_COL);
        forwardNonQuotaSubscriptionError(err, onError);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    forwardNonQuotaSubscriptionError(err, onError);
    return () => {};
  }
}

export async function fetchAuditLogsFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(AUDIT_LOGS_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'timestamp',
      orderDirection: 'desc',
    });
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 50);
    const q = query(
      collection(db, AUDIT_LOGS_COL),
      orderBy('timestamp', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const list: any[] = [];
    snapshot.forEach((d) => list.push(d.data()));
    return list;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.LIST, AUDIT_LOGS_COL);
    return [];
  }
}

export function subscribeToAuditLogs(onUpdate: (logs: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      AUDIT_LOGS_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'timestamp', orderDirection: 'desc' },
      onUpdate
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, AUDIT_LOGS_COL),
      orderBy('timestamp', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((d) => list.push(d.data()));
        onUpdate(list);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, AUDIT_LOGS_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

export async function fetchTombstonesFromFirestore(limitCount: number = 30): Promise<string[]> {
  const bounded = Math.min(Math.max(limitCount, 10), 50);
  if (isSupabaseConfigured()) {
    const rows = await supabaseFetchCollectionPaginated<any>(TOMBSTONES_COL, {
      maxItems: bounded,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
    const keys: string[] = [];
    rows.forEach((data) => {
      if (data && typeof data.key === 'string') keys.push(data.key);
      else if (data && data.col && data.id) keys.push(`${data.col}::${sanitizeDocId(data.id).toLowerCase()}`);
    });
    return keys;
  }
  if (isFirestoreReadQuotaExhausted()) return [];
  return cachedFirestoreRead<string[]>(
    `${TOMBSTONES_COL}::list::${bounded}`,
    LONG_COLLECTION_CACHE_TTL_MS,
    async () => {
      try {
        const q = query(collection(db, TOMBSTONES_COL), orderBy('updatedAt', 'desc'), limit(bounded));
        const snap = await getDocs(q);
        const keys: string[] = [];
        snap.forEach((d) => {
          const data = d.data();
          if (data && typeof data.key === 'string') keys.push(data.key);
          else if (data && data.col && data.id) keys.push(`${data.col}::${sanitizeDocId(data.id).toLowerCase()}`);
        });
        return keys;
      } catch (err) {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, TOMBSTONES_COL);
        return [];
      }
    }
  );
}

export function subscribeToTombstones(onUpdate: (keys: string[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      TOMBSTONES_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      (rows) => {
        const keys: string[] = [];
        rows.forEach((data) => {
          if (data && typeof data.key === 'string') {
            keys.push(data.key);
          } else if (data && data.col && data.id) {
            keys.push(`${data.col}::${sanitizeDocId(data.id).toLowerCase()}`);
          }
        });
        onUpdate(keys);
      }
    );
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  try {
    const q = query(
      collection(db, TOMBSTONES_COL),
      orderBy('updatedAt', 'desc'),
      limit(REALTIME_LISTENER_LIMIT)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const keys: string[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          if (data && typeof data.key === 'string') {
            keys.push(data.key);
          } else if (data && data.col && data.id) {
            keys.push(`${data.col}::${sanitizeDocId(data.id).toLowerCase()}`);
          }
        });
        onUpdate(keys);
      },
      (err) => {
        logFirestorePermissionOrQuotaError(err, OperationType.LIST, TOMBSTONES_COL);
      }
    );
  } catch (err) {
    markFirestoreQuotaIfExhausted(err, 'read');
    return () => {};
  }
}

// ============================================================================
// 12. VIEW-SCOPED REAL-TIME DATABASE ORCHESTRATOR
// Synchronizes ONLY active view collections (Rule 1, 2, 3, 5) with clean teardowns
// ============================================================================

export interface RealtimeSyncScope {
  view?: string;
  role?: string;
  schoolId?: string;
  schoolName?: string;
}

let globalRealtimeUnsubscribe: (() => void) | null = null;
let activeRealtimeScopeKey: string | null = null;
const activeLiveCollectionSubs = new Map<string, { scopeTag: string; unsub: Unsubscribe }>();
const hydratedCollectionAt = new Map<string, number>();

function hydrateOnceWithTtl<T>(
  colKey: string,
  scopeTag: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  onData: (data: T) => void
): void {
  if (isFirestoreReadQuotaExhausted()) return;
  const cacheKey = `${colKey}::${scopeTag}`;
  const lastAt = hydratedCollectionAt.get(cacheKey) || 0;
  if (lastAt > 0 && Date.now() - lastAt < ttlMs) return;
  hydratedCollectionAt.set(cacheKey, Date.now());
  fetcher()
    .then((data) => {
      if (data !== undefined && data !== null) {
        onData(data);
      }
    })
    .catch(() => {
      hydratedCollectionAt.delete(cacheKey);
    });
}

function ensureLiveSubscription(
  colKey: string,
  scopeTag: string,
  subscribeFn: () => Unsubscribe
): void {
  if (isFirestoreReadQuotaExhausted()) return;
  const existing = activeLiveCollectionSubs.get(colKey);
  if (existing && existing.scopeTag === scopeTag) {
    return;
  }
  if (existing) {
    try {
      existing.unsub();
    } catch {}
    activeLiveCollectionSubs.delete(colKey);
  }
  const unsub = subscribeFn();
  activeLiveCollectionSubs.set(colKey, { scopeTag, unsub });
}

function safeReadJsonArray<T = any>(key: string): T[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function stripHeavyMediaForStorageFallback(data: any): any {
  if (!Array.isArray(data)) return data;
  return data.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const copy: any = { ...item };
    if (typeof copy.anexoDocumento === 'string' && copy.anexoDocumento.length > 20000) {
      delete copy.anexoDocumento;
    }
    if (typeof copy.foto === 'string' && copy.foto.length > 20000) {
      delete copy.foto;
    }
    if (copy.registrationData && typeof copy.registrationData === 'object') {
      const regCopy: any = { ...copy.registrationData };
      if (typeof regCopy.anexoDocumento === 'string' && regCopy.anexoDocumento.length > 20000) {
        delete regCopy.anexoDocumento;
      }
      if (typeof regCopy.foto === 'string' && regCopy.foto.length > 20000) {
        delete regCopy.foto;
      }
      copy.registrationData = regCopy;
    }
    return copy;
  });
}

function safeWriteJsonIfChanged(key: string, data: any): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  const prevWinFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
  (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
  try {
    const nextStr = JSON.stringify(data);
    const prevStr = localStorage.getItem(key);
    if (prevStr !== nextStr) {
      try {
        localStorage.setItem(key, nextStr);
        return true;
      } catch {
        // Fallback when localStorage quota is hit by large base64 attachments
        const lightStr = JSON.stringify(stripHeavyMediaForStorageFallback(data));
        if (prevStr !== lightStr) {
          localStorage.setItem(key, lightStr);
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    (window as any).__SIGRE_APPLYING_SERVER_STATE = prevWinFlag;
  }
}

function resolveScopeCollections(scope?: RealtimeSyncScope): Set<string> {
  const view = String(scope?.view || 'admin-dashboard').toLowerCase();
  const role = String(scope?.role || 'admin').toLowerCase();
  const active = new Set<string>(['tombstones']);
  const isPassiveView =
    view.includes('dashboard') ||
    view === 'overview' ||
    view === 'home' ||
    view.includes('profile') ||
    view.includes('perfil') ||
    view.includes('announcements') ||
    view.includes('comunicados') ||
    view.includes('anuncios');

  if (view.includes('dashboard') || view === 'overview' || view === 'home') {
    // Quota Shield: Dashboard KPIs come from single-doc stats/dashboard + getCountFromServer().
    // Only lightweight one-time TTL hydrations run here (0 extra onSnapshot listeners).
    active.add('announcements');
    active.add('schools');
  } else if (view.includes('approvals') || view.includes('aprovac') || view.includes('inscric')) {
    active.add('users_pending');
    active.add('teachers');
    active.add('students');
  } else if (view.includes('schools') || view.includes('escola')) {
    active.add('schools');
    active.add('directors');
  } else if (view.includes('directors') || view.includes('directores') || view.includes('diretores')) {
    active.add('directors');
    active.add('dme_staff');
    active.add('schools');
  } else if (view.includes('turma') || view.includes('students') || view.includes('aluno')) {
    active.add('students');
    active.add('schools');
    active.add('grades');
    if (view.includes('turma')) {
      active.add('classes');
      active.add('teachers');
    }
  } else if (view.includes('teachers') || view.includes('professor')) {
    active.add('teachers');
    active.add('schools');
    active.add('classes');
  } else if (view.includes('staff') || view.includes('funcionar')) {
    active.add('staff');
    active.add('schools');
  } else if (view.includes('efectividade')) {
    active.add('efectividade');
    active.add('schools');
  } else if (view.includes('declaracao')) {
    active.add('declaracao_servico');
  } else if (view.includes('cadastro-docente') || view.includes('guias') || view.includes('ferias')) {
    active.add('cadastro_docente');
    active.add('guias_ferias');
    active.add('guias_colocacao');
    active.add('fichas_avaliacao');
  } else if (view.includes('grades') || view.includes('pauta') || view.includes('analytics')) {
    active.add('grades');
    active.add('teachers');
    active.add('students');
    active.add('schools');
  } else if (view.includes('attendance') || view.includes('assiduidade') || view.includes('presenca')) {
    active.add('attendance');
    active.add('teachers');
    active.add('students');
  } else if (view.includes('rooms') || view.includes('salas')) {
    active.add('rooms');
  } else if (view.includes('classes')) {
    active.add('classes');
    active.add('teachers');
    active.add('students');
    active.add('schools');
    active.add('grades');
  } else if (view.includes('announcements') || view.includes('comunicados') || view.includes('anuncios')) {
    active.add('announcements');
  } else if (view.includes('quick-services') || view.includes('servicos')) {
    active.add('schools');
  } else if (view.includes('statistics') || view.includes('estatistic')) {
    active.add('schools');
  } else {
    active.add('schools');
  }

  // Only keep teacher & class assignments active on operational views (never on Dashboard/Profile/Announcements)
  if (!isPassiveView && (role === 'professor' || role === 'director' || role === 'diretor')) {
    active.add('teachers');
    active.add('classes');
  }

  return active;
}

export function resetRealtimeSyncScopeCache(): void {
  activeLiveCollectionSubs.forEach((entry) => {
    try {
      entry.unsub();
    } catch {}
  });
  activeLiveCollectionSubs.clear();
  hydratedCollectionAt.clear();
  globalRealtimeUnsubscribe = null;
  activeRealtimeScopeKey = null;
}

export function initViewScopedRealtimeSync(
  scope?: RealtimeSyncScope,
  _onError?: (err: unknown) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  if (isFirestoreReadQuotaExhausted()) return () => {};

  const enabledCols = resolveScopeCollections(scope);
  const roleLower = String(scope?.role || '').toLowerCase();
  const isSchoolScopedRole =
    roleLower === 'director' || roleLower === 'diretor' || roleLower === 'teacher' || roleLower === 'professor';
  const scopedSchoolId = isSchoolScopedRole ? scope?.schoolId : undefined;
  const scopedSchoolName = isSchoolScopedRole ? scope?.schoolName : undefined;

  const scopeTag = `${scopedSchoolId || 'all'}::${scopedSchoolName || ''}`;
  const sortedCols = Array.from(enabledCols).sort().join(',');
  const scopeKey = `${sortedCols}::${scopeTag}`;
  if (globalRealtimeUnsubscribe && activeRealtimeScopeKey === scopeKey) {
    return globalRealtimeUnsubscribe;
  }

  // Selectively tear down ONLY live listeners that are no longer needed or changed school scope.
  // Shared live listeners (e.g. teachers, students, grades) stay attached across tab switches with 0 re-reads!
  for (const [colKey, entry] of Array.from(activeLiveCollectionSubs.entries())) {
    if (!enabledCols.has(colKey) || entry.scopeTag !== scopeTag) {
      try {
        entry.unsub();
      } catch {}
      activeLiveCollectionSubs.delete(colKey);
    }
  }

  const norm = (s?: string) => (s || '').trim().toLowerCase();

  // 0B. ONE-TIME TTL TOMBSTONES MERGE (10-min TTL, limit 30)
  if (enabledCols.has('tombstones')) {
    hydrateOnceWithTtl(
      'tombstones',
      'global',
      10 * 60_000,
      () => fetchTombstonesFromFirestore(30),
      (cloudTombstoneKeys) => {
        try {
          if (!Array.isArray(cloudTombstoneKeys)) return;
          const existingLocal = getEntityTombstones();
          const normalizedUnion = Array.from(
            new Set(
              [...existingLocal, ...cloudTombstoneKeys]
                .filter((k) => typeof k === 'string' && k.trim() !== '' && !k.toLowerCase().includes('socienciadaeduca2018'))
                .map((k) => k.trim().toLowerCase())
            )
          );
          if (safeWriteJsonIfChanged(DELETED_ENTITIES_KEY, normalizedUnion)) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  // 1. ONE-TIME TTL SCHOOLS UNIFICATION (10-min TTL, limit <= 60)
  if (enabledCols.has('schools')) {
    hydrateOnceWithTtl(
      'schools',
      'global',
      10 * 60_000,
      () => fetchSchoolsFromFirestore(SCHOOLS_LIST_LIMIT),
      (cloudSchools) => {
        try {
          const localAdminSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');
          const localRegSchools = safeReadJsonArray<any>('sigre_school_registrations');
          const map = new Map<string, AdminSchool>();

          localAdminSchools.forEach((ls) => {
            if (
              !ls ||
              !ls.name ||
              isBannedSchoolOrEntity(ls) ||
              isPlaceholderSchoolName(ls.name) ||
              isRetiredDuplicateOrPlaceholderSchoolId(ls.id)
            ) {
              return;
            }
            const k = norm(ls.id || ls.name);
            if (isEntityTombstoned(SCHOOLS_COL, ls.id) || isEntityTombstoned(SCHOOLS_COL, ls.name)) return;
            map.set(k, ls);
          });

          localRegSchools.forEach((reg) => {
            if (!reg || !reg.nomeOficial || isBannedSchoolOrEntity(reg) || isPlaceholderSchoolName(reg.nomeOficial)) return;
            if (isEntityTombstoned(SCHOOLS_COL, reg.id) || isEntityTombstoned(SCHOOLS_COL, reg.nomeOficial)) return;
            const matchKey = Array.from(map.keys()).find((k) => {
              const item = map.get(k);
              return item && areSameCanonicalSchool(item, { id: reg.id, name: reg.nomeOficial });
            });
            if (matchKey) {
              const existing = map.get(matchKey);
              if (existing && !existing.registrationData) {
                map.set(matchKey, { ...existing, registrationData: reg });
              }
            }
          });

          cloudSchools.forEach((cs) => {
            if (!cs || !cs.name) return;
            if (isBannedSchoolOrEntity(cs) || isPlaceholderSchoolName(cs.name) || isRetiredDuplicateOrPlaceholderSchoolId(cs.id)) {
              return;
            }
            if (isEntityTombstoned(SCHOOLS_COL, cs.id) || isEntityTombstoned(SCHOOLS_COL, cs.name)) return;
            const matchKey =
              Array.from(map.keys()).find((k) => {
                const item = map.get(k);
                return item && areSameCanonicalSchool(item, cs);
              }) || norm(cs.id || cs.name);
            const existing = map.get(matchKey);
            if (existing) {
              const eTs = Number((existing as any)._updatedAt || Date.parse((existing as any).updatedAt || '') || 0);
              const cTs = Number((cs as any)._updatedAt || Date.parse((cs as any).updatedAt || '') || 0);
              const primary = cTs >= eTs ? cs : existing;
              const secondary = cTs >= eTs ? existing : cs;
              map.set(matchKey, {
                ...secondary,
                ...primary,
                registrationData: primary.registrationData || secondary.registrationData,
              });
            } else {
              map.set(matchKey, cs);
            }
          });

          const unifiedSchools = deduplicateSchoolsCanonical(
            Array.from(map.values()),
            (sc) =>
              isBannedSchoolOrEntity(sc) ||
              isEntityTombstoned(SCHOOLS_COL, sc.id) ||
              isEntityTombstoned(SCHOOLS_COL, sc.name)
          );
          const changedSchools = safeWriteJsonIfChanged('ucore_admin_schools', unifiedSchools);
          safeWriteJsonIfChanged('ucore_registered_schools_v1', unifiedSchools);

          const unifiedRegs = unifiedSchools.map((s) => s.registrationData).filter(Boolean);
          safeWriteJsonIfChanged('sigre_school_registrations', unifiedRegs);

          const validUnifiedSchools = unifiedSchools.filter(
            (cs) => cs && cs.name && !isBannedSchoolOrEntity(cs) && !isEntityTombstoned(SCHOOLS_COL, cs.id) && !isEntityTombstoned(SCHOOLS_COL, cs.name)
          );
          if (
            isExpressApiAvailable() &&
            validUnifiedSchools.length > 0 &&
            (changedSchools || validUnifiedSchools.length !== localAdminSchools.length)
          ) {
            fetch('/api/network/schools', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ schools: validUnifiedSchools }),
            }).catch(() => {});
          }
          if (changedSchools) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch (e) {
          console.warn('[UnifiedSync] Erro ao unificar escolas:', e);
        }
      }
    );
  }

  // 2. REAL-TIME TEACHERS UNIFICATION (Single school-scoped listener, reused across tabs, limit 35)
  if (enabledCols.has('teachers')) {
    ensureLiveSubscription('teachers', scopeTag, () =>
      subscribeToTeachers(
        (cloudTeachers) => {
          try {
            const localReg = safeReadJsonArray<TeacherRegistrationData>('ucore_registered_teachers_v2');
            const localAdmin = safeReadJsonArray<AdminTeacher>('ucore_admin_teachers');
            const localDir = safeReadJsonArray<DirectorTeacher>('ucore_director_teachers_v1');
            const knownSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');

            const regList: TeacherRegistrationData[] = [];
            const adminList: AdminTeacher[] = [];
            const dirList: DirectorTeacher[] = [];

            const stripTId = (v?: string) =>
              String(v || '')
                .trim()
                .toLowerCase()
                .replace(
                  /^(?:dir-dossier-|app-diretor-|app-professor-|app-funcionario-|app-membro_dme-|app-aluno-|app-sim-dir-|app-sim-|usr[_-]|app[_-]|prof[_-]|reg[_-]|dir[_-]|adm[_-]|teacher[_-]|t[_-])+/i,
                  ''
                );
            const isGenEmail = (em?: string) => {
              const c = String(em || '').trim().toLowerCase();
              return !c || c.endsWith('@ucore.edu.ao') || c === 'professor@sigre.edu.ao' || c === 'diretor@sigre.edu.ao';
            };
            const findTIdx = <T extends Record<string, any>>(
              list: T[],
              cand: { id?: string; biNif?: string; bi?: string; email?: string; name?: string; schoolId?: string; schoolName?: string }
            ): number => {
              const cId = String(cand.id || '').trim().toLowerCase();
              const cBase = stripTId(cId);
              const cBi = String(cand.biNif || cand.bi || '').trim().replace(/\s+/g, '').toLowerCase();
              const cEmail = String(cand.email || '').trim().toLowerCase();
              const cName = norm(cand.name || '');
              const cSchool = String(cand.schoolName || '').trim();
              const cSchoolId = String(cand.schoolId || '').trim();
              return list.findIndex((ex: any) => {
                const eId = String(ex.id || '').trim().toLowerCase();
                if (cId && eId && cId === eId) return true;
                const eBase = stripTId(eId);
                if (cBase.length >= 4 && eBase.length >= 4 && cBase === eBase) return true;
                const eBi = String(ex.biNif || ex.bi || ex.registrationData?.biNif || '').trim().replace(/\s+/g, '').toLowerCase();
                if (cBi.length >= 5 && eBi.length >= 5 && cBi !== '004928172me041' && eBi !== '004928172me041' && cBi === eBi) {
                  return true;
                }
                const eEmail = String(ex.email || ex.registrationData?.email || '').trim().toLowerCase();
                if (!isGenEmail(cEmail) && !isGenEmail(eEmail) && cEmail === eEmail) return true;
                const eName = norm(ex.nomeCompleto || ex.name || ex.registrationData?.nomeCompleto || '');
                if (cName.length >= 4 && cName === eName) {
                  const eSchool = String(ex.nomeEscola || ex.schoolName || ex.registrationData?.nomeEscola || '').trim();
                  if (!cSchool || !eSchool || isPlaceholderSchoolName(cSchool) || isPlaceholderSchoolName(eSchool)) return true;
                  return areSameCanonicalSchool(
                    { id: cSchoolId, name: cSchool },
                    { id: ex.escolaId || ex.schoolId || ex.registrationData?.escolaId, name: eSchool }
                  );
                }
                return false;
              });
            };

            const ingestTeacherItem = (item: any) => {
              if (!item || isBannedSchoolOrEntity(item)) return;
              const id = String(item.id || item.nomeCompleto || item.name || '').trim();
              const name = String(item.nomeCompleto || item.name || item.registrationData?.nomeCompleto || '').trim();
              if (!id && !name) return;
              if (isEntityTombstoned(TEACHERS_COL, id) || isEntityTombstoned(TEACHERS_COL, name)) return;

              const rawSchoolName = String(
                item.nomeEscola || item.schoolName || item.registrationData?.nomeEscola || ''
              ).trim();
              if (isBannedSchoolOrEntity(rawSchoolName)) return;

              const rawSchoolId = String(
                item.escolaId || item.schoolId || item.registrationData?.escolaId || ''
              ).trim();
              const canonicalSc = resolveCanonicalSchool(knownSchools, {
                schoolId: rawSchoolId,
                schoolName: !isPlaceholderSchoolName(rawSchoolName) ? rawSchoolName : undefined,
              });
              const schoolName =
                canonicalSc?.name ||
                (!isPlaceholderSchoolName(rawSchoolName) ? rawSchoolName : '') ||
                rawSchoolName ||
                'Escola Municipal de Quêssua';
              const schoolId = canonicalSc?.id || rawSchoolId || undefined;

              const regData = extractFlatRegistrationData(item) as TeacherRegistrationData | undefined;
              const candMeta = {
                id,
                biNif: item.biNif || regData?.biNif,
                bi: item.bi,
                email: item.email || regData?.email,
                name,
                schoolId,
                schoolName,
              };

              const regIdx = findTIdx(regList, candMeta);
              const existingReg = regIdx >= 0 ? regList[regIdx] : undefined;
              const adminIdx = findTIdx(adminList, candMeta);
              const existingAdmin = adminIdx >= 0 ? adminList[adminIdx] : undefined;
              const dirIdx = findTIdx(dirList, candMeta);
              const existingDir = dirIdx >= 0 ? dirList[dirIdx] : undefined;

              const resolvedStatus: 'Ativo' | 'Inativo' =
                String(item.status || '').trim().toLowerCase() === 'inativo'
                  ? 'Inativo'
                  : 'Ativo';

              const getRecAsgTs = (rec: any): number => {
                if (!rec || typeof rec !== 'object') return 0;
                const explicit = Math.max(
                  Number(rec._assignmentsUpdatedAt || 0),
                  Number(rec.registrationData?._assignmentsUpdatedAt || 0)
                );
                if (explicit > 0) return explicit;
                const hasNonEmpty =
                  (Array.isArray(rec.assignedTurmas) && rec.assignedTurmas.length > 0) ||
                  (Array.isArray(rec.registrationData?.assignedTurmas) &&
                    rec.registrationData.assignedTurmas.length > 0);
                if (hasNonEmpty) {
                  return Math.max(
                    Number(rec._updatedAt || 0),
                    Number(rec.registrationData?._updatedAt || 0),
                    1
                  );
                }
                return 0;
              };
              const itemAsgTs = Math.max(getRecAsgTs(item), getRecAsgTs(regData));
              const existingCands = [existingAdmin, existingDir, existingReg].filter(Boolean);
              let bestExisting: any = undefined;
              let bestExistingTs = -1;
              existingCands.forEach((rec) => {
                const ts = getRecAsgTs(rec);
                if (ts > bestExistingTs) {
                  bestExistingTs = ts;
                  bestExisting = rec;
                }
              });

              const itemExplicitClear =
                (item._clearAssignments === true || regData?._clearAssignments === true) &&
                itemAsgTs > 0;
              const existingExplicitClear =
                (bestExisting?._clearAssignments === true ||
                  bestExisting?.registrationData?._clearAssignments === true) &&
                bestExistingTs > 0;
              const itemHasExplicit =
                Array.isArray(item.assignedTurmas) ||
                itemExplicitClear ||
                Array.isArray(regData?.assignedTurmas);
              const itemExplicitList = itemExplicitClear
                ? []
                : Array.isArray(item.assignedTurmas)
                  ? item.assignedTurmas
                  : Array.isArray(regData?.assignedTurmas)
                    ? regData.assignedTurmas
                    : [];
              const existingExplicitList = existingExplicitClear
                ? []
                : Array.isArray(bestExisting?.assignedTurmas)
                  ? bestExisting.assignedTurmas
                  : [];

              let assignedTurmas: any[] = [];
              const resolvedAsgTs = Math.max(itemAsgTs, bestExistingTs > 0 ? bestExistingTs : 0);
              if (itemAsgTs > Math.max(0, bestExistingTs) && itemHasExplicit) {
                assignedTurmas = itemExplicitList;
              } else if (bestExistingTs > itemAsgTs && bestExisting) {
                assignedTurmas = existingExplicitList;
              } else if (itemExplicitClear) {
                assignedTurmas = [];
              } else if (itemExplicitList.length > 0) {
                assignedTurmas = itemExplicitList;
              } else if (existingExplicitList.length > 0 && !itemExplicitClear) {
                assignedTurmas = existingExplicitList;
              } else {
                assignedTurmas = [];
              }
              const resolvedClearAssignments =
                assignedTurmas.length === 0 && (resolvedAsgTs > 0 || itemExplicitClear || existingExplicitClear);
              const primaryTurmaEntry = assignedTurmas[0];

              const resolvedSchoolName =
                !isPlaceholderSchoolName(schoolName)
                  ? schoolName
                  : existingAdmin?.schoolName || existingDir?.schoolName || schoolName;
              const resolvedSchoolId =
                (!isPlaceholderSchoolName(schoolName) ? schoolId : '') ||
                existingAdmin?.schoolId ||
                existingDir?.schoolId ||
                existingReg?.escolaId ||
                schoolId;

              if (regData && regData.nomeCompleto) {
                const updatedReg: TeacherRegistrationData = {
                  ...(existingReg || {}),
                  ...regData,
                  id: existingReg?.id || regData.id || id || `prof-${Date.now()}`,
                  escolaId: resolvedSchoolId || regData.escolaId,
                  nomeEscola: resolvedSchoolName || regData.nomeEscola,
                  status: resolvedStatus,
                  numeroTurmas: assignedTurmas.length,
                  assignedTurmas,
                  _clearAssignments: resolvedClearAssignments,
                  ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs, _updatedAt: resolvedAsgTs } : {}),
                  primaryGradeClass: primaryTurmaEntry ? primaryTurmaEntry.gradeClass : '',
                  primaryRoom: primaryTurmaEntry ? primaryTurmaEntry.room : '',
                  primaryTurma: primaryTurmaEntry ? primaryTurmaEntry.turma : '',
                };
                if (regIdx >= 0) {
                  regList[regIdx] = updatedReg;
                } else {
                  regList.push(updatedReg);
                }
              }

              const latestReg =
                (regIdx >= 0 ? regList[regIdx] : findTIdx(regList, candMeta) >= 0 ? regList[findTIdx(regList, candMeta)] : undefined) ||
                regData ||
                existingReg ||
                existingAdmin?.registrationData;

              const subject = String(
                primaryTurmaEntry?.subject ||
                  item.subject ||
                  item.disciplinas ||
                  latestReg?.disciplinas ||
                  existingDir?.subject ||
                  'Língua Portuguesa'
              );
              const gradeClass = String(primaryTurmaEntry?.gradeClass || 'Sem turma atribuída');
              const phone = String(item.phone || item.telefone || latestReg?.telefone || existingDir?.phone || '+244 923 000 000');
              const email = !isGenEmail(item.email)
                ? String(item.email)
                : String((existingAdmin as any)?.email || latestReg?.email || existingDir?.email || item.email || '');
              const room = String(primaryTurmaEntry?.room || 'A definir');
              const turma = String(primaryTurmaEntry?.turma || '---');

              const stableId = existingAdmin?.id || existingReg?.id || id || `prof-${Date.now()}`;
              const adminObj: AdminTeacher = {
                ...(existingAdmin || {}),
                id: stableId,
                name: name || existingAdmin?.name || 'Docente',
                phone,
                gradeClass,
                room,
                turma,
                category: item.category || item.funcaoCategoria || latestReg?.funcaoCategoria || existingAdmin?.category || 'Docente / Professor',
                location: item.location || existingAdmin?.location || `${item.municipioEscola || latestReg?.municipioEscola || 'Quêssua'}`,
                schoolName: resolvedSchoolName,
                schoolId: resolvedSchoolId,
                status: resolvedStatus,
                presenceRate: typeof item.presenceRate === 'number' ? item.presenceRate : (existingAdmin?.presenceRate ?? 100),
                subject,
                gender: (item.gender || (item.sexo === 'Feminino' || latestReg?.sexo === 'Feminino' ? 'F' : 'M')) as 'M' | 'F',
                qualification: item.qualification || item.nivelAcademico || latestReg?.nivelAcademico || existingAdmin?.qualification,
                assignedTurmas,
                _clearAssignments: resolvedClearAssignments,
                ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs, _updatedAt: resolvedAsgTs } : {}),
                registrationData: latestReg,
              };
              if (adminIdx >= 0) {
                adminList[adminIdx] = adminObj;
              } else {
                adminList.push(adminObj);
              }

              const shiftVal = (
                primaryTurmaEntry?.shift ||
                item.shift ||
                item.primaryShift ||
                latestReg?.primaryShift ||
                existingDir?.shift ||
                (item.turnos?.[0] === 'Tarde' || latestReg?.turnos?.[0] === 'Tarde' ? 'Tarde' : 'Manhã')
              ) as 'Manhã' | 'Tarde' | 'Integral';

              const dirObj: DirectorTeacher = {
                ...(existingDir || {}),
                id: adminObj.id,
                name: adminObj.name,
                schoolId: adminObj.schoolId,
                schoolName: adminObj.schoolName,
                gradeClass: adminObj.gradeClass,
                room: adminObj.room,
                turma: adminObj.turma,
                directorName: item.directorName || existingDir?.directorName || 'Direção Escolar',
                location: adminObj.location,
                subject: adminObj.subject,
                presenceRate: adminObj.presenceRate,
                shift: shiftVal,
                status: resolvedStatus,
                phone: adminObj.phone,
                email: email || undefined,
                assignedTurmas,
                _clearAssignments: resolvedClearAssignments,
                ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs, _updatedAt: resolvedAsgTs } : {}),
                registrationData: adminObj.registrationData,
                schedule: item.schedule || existingDir?.schedule || [
                  {
                    day: 'Segunda',
                    period: shiftVal === 'Tarde' ? '13h00 - 17h15' : '07h30 - 12h00',
                    subject: adminObj.subject,
                    room: adminObj.room,
                  },
                ],
              };
              if (dirIdx >= 0) {
                dirList[dirIdx] = dirObj;
              } else {
                dirList.push(dirObj);
              }
            };

            localReg.forEach(ingestTeacherItem);
            localAdmin.forEach(ingestTeacherItem);
            localDir.forEach(ingestTeacherItem);
            cloudTeachers.forEach(ingestTeacherItem);

            const c1 = safeWriteJsonIfChanged('ucore_registered_teachers_v2', regList);
            const c2 = safeWriteJsonIfChanged('ucore_admin_teachers', adminList);
            const c3 = safeWriteJsonIfChanged('ucore_director_teachers_v1', dirList);

            if (c1 || c2 || c3) {
              try {
                const rawActive = localStorage.getItem('ucore_active_user');
                if (rawActive) {
                  const activeUser = JSON.parse(rawActive);
                  if (activeUser && activeUser.role === 'professor') {
                    const matchedAdmin = adminList[findTIdx(adminList, {
                      id: activeUser.id,
                      biNif: activeUser.biNumber,
                      email: activeUser.email,
                      name: `${activeUser.firstName || ''} ${activeUser.lastName || ''}`.trim(),
                      schoolId: activeUser.schoolId,
                      schoolName: activeUser.schoolName,
                    })];
                    if (matchedAdmin) {
                      const nextActive = {
                        ...activeUser,
                        schoolId: matchedAdmin.schoolId || activeUser.schoolId,
                        schoolName: matchedAdmin.schoolName || activeUser.schoolName,
                        gradeClass: matchedAdmin.gradeClass,
                        turma: matchedAdmin.turma,
                        room: matchedAdmin.room,
                        subject: matchedAdmin.subject,
                        assignedTurmas: matchedAdmin.assignedTurmas || [],
                        _assignmentsUpdatedAt: (matchedAdmin as any)._assignmentsUpdatedAt,
                        _clearAssignments: (matchedAdmin as any)._clearAssignments,
                      };
                      if (JSON.stringify(nextActive) !== rawActive) {
                        safeWriteJsonIfChanged('ucore_active_user', nextActive);
                        window.dispatchEvent(new CustomEvent('ucore-auth-changed'));
                      }
                    }
                  }
                }
              } catch {}
              try {
                if (typeof BroadcastChannel !== 'undefined') {
                  const bc = new BroadcastChannel('sigre_realtime_channel');
                  bc.postMessage({
                    type: 'TEACHER_ASSIGNMENTS_UPDATED',
                    timestamp: Date.now(),
                  });
                  bc.close();
                }
              } catch {}
              window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
              window.dispatchEvent(new CustomEvent('sigre-data-synced'));
            }
          } catch (e) {
            console.warn('[UnifiedSync] Erro ao unificar professores:', e);
          }
        },
        scopedSchoolId || scopedSchoolName
          ? { schoolId: scopedSchoolId, schoolName: scopedSchoolName, limitCount: 35 }
          : { limitCount: 35 }
      )
    );
  }

  // 3. REAL-TIME STUDENTS UNIFICATION (Single school-scoped listener, reused across tabs, limit 40)
  if (enabledCols.has('students')) {
    ensureLiveSubscription('students', scopeTag, () =>
      subscribeToStudents(
        (cloudStudents) => {
          try {
            const localReg = safeReadJsonArray<StudentRegistrationData>('ucore_registered_students_v2');
            const localAdmin = safeReadJsonArray<AdminStudent>('ucore_admin_students');
            const localDir = safeReadJsonArray<DirectorStudent>('ucore_director_students');
            const localTeacher = safeReadJsonArray<any>('ucore_teacher_students');
            const knownSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');

            const regMap = new Map<string, StudentRegistrationData>();
            const adminMap = new Map<string, AdminStudent>();
            const dirMap = new Map<string, DirectorStudent>();
            const teacherMap = new Map<string, any>();

            const ingestStudentItem = (item: any) => {
              if (!item || isBannedSchoolOrEntity(item)) return;
              const id = String(item.id || '').trim();
              const name = String(item.nomeCompleto || item.name || item.registrationData?.nomeCompleto || '').trim();
              if (!id && !name) return;
              if (isEntityTombstoned(STUDENTS_COL, id) || isEntityTombstoned(STUDENTS_COL, name)) return;

              const candidateSchoolName = String(
                item.escola || item.schoolName || item.nomeEscola || item.registrationData?.escola || item.registrationData?.nomeEscola || ''
              ).trim();
              const candidateSchoolId = String(
                item.schoolId || item.registrationData?.schoolId || ''
              ).trim();
              if (candidateSchoolName && isBannedSchoolOrEntity(candidateSchoolName)) return;

              const key = norm(id || `${name}::${candidateSchoolName || 'school'}`);
              const prevReg = regMap.get(key);
              const prevAdmin = adminMap.get(key);
              const prevTs = Math.max(
                Number((prevAdmin as any)?._updatedAt || 0),
                Number((prevReg as any)?._updatedAt || 0),
                Date.parse(String((prevAdmin as any)?.updatedAt || (prevReg as any)?.updatedAt || '')) || 0
              );
              const itemTs = Math.max(
                Number(item._updatedAt || 0),
                Number(item.registrationData?._updatedAt || 0),
                Date.parse(String(item.updatedAt || '')) || 0
              );
              if ((prevAdmin || prevReg) && prevTs > 0 && prevTs > itemTs) {
                return;
              }
              const maxStudentTs = Math.max(prevTs, itemTs);
              const prevSchoolName = String(prevReg?.escola || prevAdmin?.schoolName || '').trim();
              const prevSchoolId = String(prevReg?.schoolId || prevAdmin?.schoolId || '').trim();

              // NEVER allow a shallow record (e.g. localTeacher / localDir) with missing or placeholder school
              // to overwrite a valid real school already associated with this student!
              const hasValidCandidateName = Boolean(candidateSchoolName && !isPlaceholderSchoolName(candidateSchoolName));
              const hasValidPrevName = Boolean(prevSchoolName && !isPlaceholderSchoolName(prevSchoolName));

              const chosenSchoolName = hasValidCandidateName
                ? candidateSchoolName
                : hasValidPrevName
                ? prevSchoolName
                : candidateSchoolName || prevSchoolName || 'Escola Oficial';
              const chosenSchoolId =
                (hasValidCandidateName ? candidateSchoolId : '') ||
                prevSchoolId ||
                candidateSchoolId ||
                undefined;

              const canonicalSchool = resolveCanonicalSchool(knownSchools, {
                schoolId: chosenSchoolId,
                schoolName: !isPlaceholderSchoolName(chosenSchoolName) ? chosenSchoolName : undefined,
              });
              const schoolName = canonicalSchool?.name || chosenSchoolName;
              const resolvedSchoolId = canonicalSchool?.id || chosenSchoolId;

              const studentId = id || `std-${Math.abs(key.split('').reduce((a, c) => a + c.charCodeAt(0), 1000))}`;
              const genero: 'M' | 'F' =
                item.genero === 'M' || item.gender === 'M' || item.registrationData?.genero === 'M'
                  ? 'M'
                  : item.genero === 'F' || item.gender === 'F' || item.registrationData?.genero === 'F'
                  ? 'F'
                  : prevReg?.genero === 'M'
                  ? 'M'
                  : 'F';
              const classe = String(
                item.classeEtapaModulo ||
                  item.classe ||
                  item.gradeClass ||
                  item.registrationData?.classe ||
                  prevReg?.classeEtapaModulo ||
                  prevReg?.classe ||
                  '1.ª Classe'
              );
              const turma = String(item.turma || item.registrationData?.turma || prevReg?.turma || 'Turma A');
              const sala = String(item.sala || item.room || item.registrationData?.sala || prevReg?.sala || 'Sala 01');
              const tipoDoc =
                item.tipoDocumento ||
                item.documentType ||
                item.registrationData?.tipoDocumento ||
                prevReg?.tipoDocumento ||
                (item.hasDocuments === false ? 'sem Documento' : 'BI');
              const hasDocs = tipoDoc !== 'sem Documento';
              const encarregado = String(
                item.encarregado ||
                  item.guardianName ||
                  item.registrationData?.encarregado ||
                  prevReg?.encarregado ||
                  'Encarregado de Educação'
              );
              const endereco = String(
                item.endereco ||
                  item.location ||
                  item.registrationData?.endereco ||
                  prevReg?.endereco ||
                  'Quêssua, Malanje'
              );
              const dataNascimento = String(
                item.dataNascimento ||
                  item.registrationData?.dataNascimento ||
                  prevReg?.dataNascimento ||
                  '2016-05-10'
              );
              const idade = Number(item.idade ?? item.age ?? item.registrationData?.idade ?? prevReg?.idade ?? 9);

              const flatStudentBase = extractFlatRegistrationData(item) || {};
              const albinismoResolved = Boolean(
                typeof item.albinismo === 'boolean'
                  ? item.albinismo
                  : typeof item.registrationData?.albinismo === 'boolean'
                  ? item.registrationData.albinismo
                  : prevReg?.albinismo ?? prevAdmin?.albinismo ?? false
              );
              const regObj: StudentRegistrationData = {
                ...(prevReg || {}),
                ...flatStudentBase,
                id: studentId,
                name,
                nomeCompleto: name,
                genero,
                albinismo: albinismoResolved,
                dataNascimento,
                idade,
                tipoDocumento: tipoDoc as any,
                numeroDocumento:
                  item.numeroDocumento || item.registrationData?.numeroDocumento || prevReg?.numeroDocumento,
                naturezaEscola:
                  item.naturezaEscola ||
                  item.schoolType ||
                  item.registrationData?.naturezaEscola ||
                  prevReg?.naturezaEscola ||
                  'Pública',
                tipoEscolaModalidade:
                  item.tipoEscolaModalidade ||
                  item.registrationData?.tipoEscolaModalidade ||
                  prevReg?.tipoEscolaModalidade ||
                  'primario_regular',
                classeEtapaModulo: classe,
                classe,
                turma,
                sala,
                escola: schoolName,
                schoolId: resolvedSchoolId,
                condicaoMatricula:
                  item.condicaoMatricula ||
                  item.registrationData?.condicaoMatricula ||
                  prevReg?.condicaoMatricula ||
                  'primeira_vez',
                alunoRepetente: Boolean(
                  item.alunoRepetente || item.condicaoMatricula === 'repetente' || prevReg?.alunoRepetente
                ),
                encarregado,
                telefone:
                  item.telefone || item.registrationData?.telefone || prevReg?.telefone || '+244 923 000 000',
                endereco,
                ...(maxStudentTs > 0 ? ({ _updatedAt: maxStudentTs } as any) : {}),
              };
              delete (regObj as any).registrationData;
              regMap.set(key, regObj);

              const adminObj: AdminStudent = {
                id: studentId,
                name,
                gender: genero,
                gradeClass: classe,
                room: sala,
                turma,
                guardianName: encarregado,
                location: endereco,
                presenceRate: typeof item.presenceRate === 'number' ? item.presenceRate : prevAdmin?.presenceRate ?? 98,
                hasDocuments: hasDocs,
                documentType: tipoDoc,
                numeroDocumento: regObj.numeroDocumento,
                dataNascimento,
                idade,
                albinismo: albinismoResolved,
                condicaoMatricula: regObj.condicaoMatricula,
                foto: item.foto || regObj.foto || prevAdmin?.foto,
                anexoDocumentoNome: item.anexoDocumentoNome || regObj.anexoDocumentoNome || prevAdmin?.anexoDocumentoNome,
                performanceScore:
                  typeof item.performanceScore === 'number' ? item.performanceScore : prevAdmin?.performanceScore ?? 8.5,
                schoolName,
                schoolId: resolvedSchoolId,
                schoolType: regObj.naturezaEscola,
                registrationData: regObj,
                ...(maxStudentTs > 0 ? ({ _updatedAt: maxStudentTs } as any) : {}),
              };
              adminMap.set(key, adminObj);

              const dirObj: DirectorStudent & { escola?: string; schoolName?: string; schoolId?: string } = {
                id: studentId,
                name,
                escola: schoolName,
                schoolName,
                schoolId: resolvedSchoolId,
                gradeClass: classe,
                room: sala,
                turma,
                teacherName: item.teacherName || 'Corpo Docente',
                guardianName: encarregado,
                location: endereco,
                hasDocuments: hasDocs,
                documentType: tipoDoc,
                numeroDocumento: regObj.numeroDocumento,
                dataNascimento,
                idade,
                albinismo: albinismoResolved,
                condicaoMatricula: regObj.condicaoMatricula,
                foto: adminObj.foto,
                anexoDocumentoNome: adminObj.anexoDocumentoNome,
                performanceScore: adminObj.performanceScore,
                presenceRate: adminObj.presenceRate,
                registrationData: regObj,
                ...(maxStudentTs > 0 ? ({ _updatedAt: maxStudentTs } as any) : {}),
              };
              dirMap.set(key, dirObj);

              const existingTeacherSt = teacherMap.get(key);
              const teacherStObj = {
                ...(existingTeacherSt || {}),
                id: studentId,
                name,
                escola: schoolName,
                schoolName,
                schoolId: resolvedSchoolId,
                registrationData: regObj,
                numeroChamada: existingTeacherSt?.numeroChamada || teacherMap.size + 1,
                sala,
                turma,
                periodo: item.periodo || regObj.periodo || 'Manhã',
                classe,
                genero,
                idade,
                dataNascimento,
                condicaoMatricula: regObj.condicaoMatricula,
                foto: adminObj.foto,
                tipoDocumento: tipoDoc,
                numeroDocumento: regObj.numeroDocumento,
                anexoDocumentoNome: adminObj.anexoDocumentoNome,
                temDocumentos: hasDocs,
                nomePai: item.nomePai || regObj.nomePai,
                nomeMae: item.nomeMae || regObj.nomeMae,
                encarregado,
                parentescoEncarregado: item.parentescoEncarregado || regObj.parentescoEncarregado,
                telefone: regObj.telefone,
                endereco,
                observacoes: item.observacoes || regObj.observacoes,
                presencaPercent: item.presencaPercent ?? existingTeacherSt?.presencaPercent ?? 100,
                faltas: item.faltas ?? existingTeacherSt?.faltas ?? 0,
                disciplinas: item.disciplinas || existingTeacherSt?.disciplinas || defaultDisciplinasList,
                grades:
                  item.grades ||
                  existingTeacherSt?.grades ||
                  defaultDisciplinasList.map((disc) => ({
                    subject: disc,
                    p1: 0,
                    p2: 0,
                    trabalho: 0,
                    media: 0,
                    status: 'Aprovado' as const,
                  })),
                ...(maxStudentTs > 0 ? { _updatedAt: maxStudentTs } : {}),
              };
              teacherMap.set(key, teacherStObj);
            };

            // Ingest from lowest fidelity -> highest fidelity so full school-bound records ALWAYS win
            localTeacher.forEach(ingestStudentItem);
            localDir.forEach(ingestStudentItem);
            localAdmin.forEach(ingestStudentItem);
            localReg.forEach(ingestStudentItem);
            cloudStudents.forEach(ingestStudentItem);

            const unifiedAdminStudents = Array.from(adminMap.values());
            const c1 = safeWriteJsonIfChanged('ucore_registered_students_v2', Array.from(regMap.values()));
            const c2 = safeWriteJsonIfChanged('ucore_admin_students', unifiedAdminStudents);
            const c3 = safeWriteJsonIfChanged('ucore_director_students', Array.from(dirMap.values()));
            const c4 = safeWriteJsonIfChanged('ucore_teacher_students', Array.from(teacherMap.values()));

            if (c1 || c2 || c3 || c4) {
              window.dispatchEvent(new CustomEvent('sigre-data-synced'));
              window.dispatchEvent(new CustomEvent('ucore-students-updated'));
            }
          } catch (e) {
            console.warn('[UnifiedSync] Erro ao unificar alunos:', e);
          }
        },
        scopedSchoolId || scopedSchoolName
          ? { schoolId: scopedSchoolId, schoolName: scopedSchoolName, limitCount: 40 }
          : { limitCount: 40 }
      )
    );
  }

  const getRealtimeRecordTs = (rec: any): number => {
    if (!rec || typeof rec !== 'object') return 0;
    const directMax = Math.max(
      Number(rec._cargoUpdatedAt || 0),
      Number(rec._assignmentsUpdatedAt || 0),
      Number(rec._updatedAt || 0),
      Number(rec.registrationData?._updatedAt || 0)
    );
    if (Number.isFinite(directMax) && directMax > 0) return directMax;
    const raw = String(rec.updatedAt || '').trim();
    if (!raw) return 0;
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  const mergeByRealtimeTimestamp = <T extends Record<string, any>>(existingRec: T | undefined, incomingRec: T): T => {
    if (!existingRec) return incomingRec;
    const existingTs = getRealtimeRecordTs(existingRec);
    const incomingTs = getRealtimeRecordTs(incomingRec);
    const preferExisting = existingTs > 0 && (incomingTs === 0 || existingTs > incomingTs);
    const merged = (preferExisting ? { ...incomingRec, ...existingRec } : { ...existingRec, ...incomingRec }) as T;
    const maxTs = Math.max(existingTs, incomingTs);
    if (maxTs > 0) {
      (merged as any)._updatedAt = maxTs;
    }
    return merged;
  };

  // 4. ONE-TIME TTL DIRECTORS & DME STAFF UNIFICATION (5-min TTL, limit 40)
  if (enabledCols.has('directors')) {
    hydrateOnceWithTtl(
      'directors',
      'global',
      5 * 60_000,
      () => fetchDirectorsFromFirestore(40),
      (cloudDirs) => {
        try {
          const localReg = safeReadJsonArray<DirectorRegistrationData>('ucore_registered_directors_v2');
          const localAdmin = safeReadJsonArray<AdminDirector>('ucore_admin_directors');
          const regMap = new Map<string, DirectorRegistrationData>();
          const adminMap = new Map<string, AdminDirector>();

          const ingestDirector = (item: any) => {
            if (!item || isBannedSchoolOrEntity(item)) return;
            const id = String(item.id || '').trim();
            const name = String(item.nomeCompleto || item.name || item.registrationData?.nomeCompleto || '').trim();
            if (!id && !name) return;
            if (isEntityTombstoned(DIRECTORS_COL, id) || isEntityTombstoned(DIRECTORS_COL, name)) return;

            const schoolName = String(
              item.nomeEscola || item.schoolName || item.registrationData?.nomeEscola || ''
            ).trim();
            if (isBannedSchoolOrEntity(schoolName)) return;

            const key = norm(id || name);
            const existingAdmin = adminMap.get(key);
            const existingTs = getRealtimeRecordTs(existingAdmin);
            const itemTs = getRealtimeRecordTs(item);
            if (existingAdmin && existingTs > 0 && (itemTs === 0 || existingTs > itemTs)) {
              return;
            }
            const maxDirTs = Math.max(existingTs, itemTs);
            const regData = extractFlatRegistrationData(item) as DirectorRegistrationData | undefined;
            if (regData && regData.nomeCompleto) {
              regMap.set(key, {
                ...(regMap.get(key) || {}),
                ...regData,
                ...(maxDirTs > 0 ? ({ _updatedAt: maxDirTs } as any) : {}),
              });
            }

            const adminObj: AdminDirector = {
              id: id || existingAdmin?.id || `dir-${Date.now()}`,
              name: name || existingAdmin?.name || '',
              schoolName: schoolName || existingAdmin?.schoolName || 'Unidade Escolar Municipal',
              phone: item.phone || item.telefone || regData?.telefone || existingAdmin?.phone || '+244 923 000 000',
              email: item.email || item.emailInstitucional || item.emailPessoal || regData?.emailPessoal || existingAdmin?.email || '',
              appointmentYear: item.appointmentYear || (regData?.dataNomeacao ? parseInt(regData.dataNomeacao.split('-')[0], 10) : 2026) || 2026,
              status: item.status || (regData?.situacaoMandato === 'Anterior / Histórico' ? 'Anterior' : 'Ativo'),
              performanceRating: item.performanceRating ?? existingAdmin?.performanceRating ?? 95,
              teachersCount: item.teachersCount ?? regData?.professoresSobDirecao ?? existingAdmin?.teachersCount ?? 0,
              studentsCount: item.studentsCount ?? regData?.alunosSobDirecao ?? existingAdmin?.studentsCount ?? 0,
              location: item.location || `${regData?.municipioEscola || 'Quêssua'}`,
              registrationData: regData || existingAdmin?.registrationData,
              ...(maxDirTs > 0 ? ({ _updatedAt: maxDirTs } as any) : {}),
            };
            adminMap.set(key, { ...(existingAdmin || {}), ...adminObj });
          };

          localReg.forEach(ingestDirector);
          localAdmin.forEach(ingestDirector);
          cloudDirs.forEach(ingestDirector);

          const c1 = safeWriteJsonIfChanged('ucore_registered_directors_v2', Array.from(regMap.values()));
          const c2 = safeWriteJsonIfChanged('ucore_admin_directors', Array.from(adminMap.values()));
          if (c1 || c2) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch (e) {
          console.warn('[UnifiedSync] Erro ao unificar diretores:', e);
        }
      }
    );
  }

  if (enabledCols.has('dme_staff')) {
    hydrateOnceWithTtl(
      'dme_staff',
      'global',
      5 * 60_000,
      () => fetchDmeStaffFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudStaff) => {
        try {
          const localStaff = safeReadJsonArray<any>('ucore_dme_staff_list');
          const map = new Map<string, any>();
          localStaff.forEach((s) => {
            if (!s || isBannedSchoolOrEntity(s)) return;
            const k = norm(s.id || s.email || s.role);
            if (!k || isEntityTombstoned(DME_STAFF_COL, k)) return;
            map.set(k, s);
          });
          cloudStaff.forEach((cs) => {
            if (!cs || isBannedSchoolOrEntity(cs)) return;
            const k = norm(cs.id || cs.email || cs.role);
            if (!k || isEntityTombstoned(DME_STAFF_COL, k)) return;
            map.set(k, mergeByRealtimeTimestamp(map.get(k), cs));
          });
          if (safeWriteJsonIfChanged('ucore_dme_staff_list', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch (e) {
          console.warn('[UnifiedSync] Erro ao unificar equipa DME:', e);
        }
      }
    );
  }

  // 5. REAL-TIME EFECTIVIDADE SYNC (onSnapshot live stream + full cloud truth without split-brain merge)
  if (enabledCols.has('efectividade')) {
    ensureLiveSubscription('efectividade', 'global', () =>
      subscribeToEfectividade((recentCloudRecords) => {
        try {
          if (!Array.isArray(recentCloudRecords)) return;
          const localRecs = safeReadJsonArray<any>('sigre_cadastramento_efectividade_v2');
          const deletedRaw = safeReadJsonArray<string>('sigre_deleted_efectividade_ids_v2');
          const deletedSet = new Set(deletedRaw.map((id) => norm(id)));
          const map = new Map<string, any>();

          localRecs.forEach((lr) => {
            if (!lr || !lr.id || isBannedSchoolOrEntity(lr)) return;
            if (deletedSet.has(norm(lr.id)) || isEntityTombstoned(EFECTIVIDADE_COL, lr.id)) return;
            map.set(lr.id, lr);
          });
          recentCloudRecords.forEach((cr) => {
            if (!cr || !cr.id || isBannedSchoolOrEntity(cr)) return;
            if (deletedSet.has(norm(cr.id)) || isEntityTombstoned(EFECTIVIDADE_COL, cr.id)) return;
            map.set(cr.id, mergeByRealtimeTimestamp(map.get(cr.id), cr));
          });

          const merged = Array.from(map.values()).sort((a, b) => {
            const aTs = Number(a?._updatedAt || Date.parse(a?.updatedAt || '') || 0);
            const bTs = Number(b?._updatedAt || Date.parse(b?.updatedAt || '') || 0);
            return bTs - aTs;
          });
          if (safeWriteJsonIfChanged('sigre_cadastramento_efectividade_v2', merged)) {
            invalidateFirestoreReadCache(EFECTIVIDADE_COL);
            window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { records: merged } }));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch (e) {
          console.warn('[UnifiedSync] Erro ao sincronizar efectividade em tempo real:', e);
        }
      })
    );
  }

  // 5B. REAL-TIME DECLARAÇÃO DE SERVIÇO SYNC (onSnapshot live stream)
  if (enabledCols.has('declaracao_servico')) {
    ensureLiveSubscription('declaracao_servico', 'global', () =>
      subscribeToDeclaracaoServico((recentCloudRecords) => {
        try {
          if (!Array.isArray(recentCloudRecords)) return;
          const localRecs = safeReadJsonArray<any>('sigre_declaracao_servico_v1');
          const deletedRaw = safeReadJsonArray<string>('sigre_deleted_declaracao_servico_ids_v1');
          const deletedSet = new Set(deletedRaw.map((id) => norm(id)));
          const map = new Map<string, any>();

          localRecs.forEach((lr) => {
            if (!lr || !lr.id || isBannedSchoolOrEntity(lr)) return;
            if (deletedSet.has(norm(lr.id)) || isEntityTombstoned(DECLARACAO_SERVICO_COL, lr.id)) return;
            map.set(lr.id, lr);
          });
          recentCloudRecords.forEach((cr) => {
            if (!cr || !cr.id || isBannedSchoolOrEntity(cr)) return;
            if (deletedSet.has(norm(cr.id)) || isEntityTombstoned(DECLARACAO_SERVICO_COL, cr.id)) return;
            map.set(cr.id, mergeByRealtimeTimestamp(map.get(cr.id), cr));
          });

          const merged = Array.from(map.values()).sort((a, b) => {
            const aTs = Number(a?._updatedAt || Date.parse(a?.updatedAt || '') || 0);
            const bTs = Number(b?._updatedAt || Date.parse(b?.updatedAt || '') || 0);
            return bTs - aTs;
          });
          if (safeWriteJsonIfChanged('sigre_declaracao_servico_v1', merged)) {
            invalidateFirestoreReadCache(DECLARACAO_SERVICO_COL);
            window.dispatchEvent(new CustomEvent('sigre-declaracao-servico-updated', { detail: { records: merged } }));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch (e) {
          console.warn('[UnifiedSync] Erro ao sincronizar Declaração de Serviço em tempo real:', e);
        }
      })
    );
  }

  // 5C. ONE-TIME TTL OUTROS FUNCIONÁRIOS (5-min TTL, limit 40)
  if (enabledCols.has('staff')) {
    hydrateOnceWithTtl(
      'staff',
      'global',
      5 * 60_000,
      () => fetchStaffFromFirestore(40),
      (cloudStaff) => {
        try {
          const localStaff = safeReadJsonArray<any>('ucore_registered_staff_v1');
          const map = new Map<string, any>();
          localStaff.forEach((ls) => {
            if (!ls || isBannedSchoolOrEntity(ls)) return;
            const k = norm(ls.id || ls.bi || ls.agente || ls.nomeCompleto || ls.name);
            if (!k || isEntityTombstoned(STAFF_COL, k) || (ls.id && isEntityTombstoned(STAFF_COL, ls.id))) return;
            map.set(k, ls);
          });
          cloudStaff.forEach((cs) => {
            if (!cs || isBannedSchoolOrEntity(cs)) return;
            const k = norm(cs.id || cs.bi || cs.agente || cs.nomeCompleto || cs.name);
            if (!k || isEntityTombstoned(STAFF_COL, k) || (cs.id && isEntityTombstoned(STAFF_COL, cs.id))) return;
            map.set(k, mergeByRealtimeTimestamp(map.get(k), cs));
          });
          const merged = Array.from(map.values());
          if (safeWriteJsonIfChanged('ucore_registered_staff_v1', merged)) {
            window.dispatchEvent(new CustomEvent('sigre-staff-updated', { detail: { records: merged } }));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch (e) {
          console.warn('[UnifiedSync] Erro ao unificar outros funcionários:', e);
        }
      }
    );
  }

  // 6. REAL-TIME MINI-PAUTAS / GRADES (Reused live listener, bounded limit 20, no redundant 200-doc backfill)
  if (enabledCols.has('grades')) {
    const mergeAndPersistMiniPautas = (cloudPautas: any[]) => {
      try {
        const localPautas = safeReadJsonArray<any>('sigre_teacher_mini_pautas_v5_blank');
        const map = new Map<string, any>();
        const normTok = (v?: string) =>
          String(v || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\bn\s*\.?\s*[ºªo°]\b/gi, 'n')
            .replace(/[ºª°]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        const getKey = (r: any) => {
          const rawCls = norm(r?.classe || r?.className || '');
          const twoD = rawCls.match(/\b(1[0-3])\b/);
          const oneD = rawCls.match(/\b([1-9])\b/);
          const normCls = twoD
            ? `${twoD[1]}-classe`
            : oneD
            ? `${oneD[1]}-classe`
            : rawCls.includes('iniciacao') || rawCls.includes('pre-escolar')
            ? 'iniciacao'
            : normTok(rawCls);
          const rawT = norm(r?.turma || '').replace(/^turma\s+/, '');
          const tMap: Record<string, string> = { '1': 'a', '2': 'b', '3': 'c', '4': 'd', '5': 'e', '6': 'f' };
          const normT = `turma-${tMap[rawT] || normTok(rawT) || 'a'}`;
          const normDisc = normTok(r?.disciplina || r?.subject || '');
          const rawSch = String(r?.schoolName || '').trim();
          const sch = rawSch && !isPlaceholderSchoolName(rawSch) ? normTok(rawSch) : '';
          if (normCls && normDisc) return `${sch}::${normCls}::${normT}::${normDisc}`;
          return String(r?.id || '').trim().toLowerCase();
        };
        const parseRecordTs = (item: any): number => {
          const num = Number(item?._updatedAt || 0);
          if (Number.isFinite(num) && num > 0) return num;
          const raw = String(item?.updatedAt || '').trim();
          if (!raw) return 0;
          const parsed = Date.parse(raw);
          if (Number.isFinite(parsed) && parsed > 0) return parsed;
          const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
          if (m) {
            const dt = new Date(
              parseInt(m[3], 10),
              parseInt(m[2], 10) - 1,
              parseInt(m[1], 10),
              m[4] ? parseInt(m[4], 10) : 0,
              m[5] ? parseInt(m[5], 10) : 0,
              m[6] ? parseInt(m[6], 10) : 0
            ).getTime();
            if (Number.isFinite(dt) && dt > 0) return dt;
          }
          return 0;
        };
        localPautas.forEach((lp) => {
          if (!lp || isBannedSchoolOrEntity(lp)) return;
          const k = getKey(lp);
          if (!k) return;
          const existing = map.get(k);
          if (!existing || parseRecordTs(lp) >= parseRecordTs(existing)) {
            map.set(k, lp);
          }
        });
        cloudPautas.forEach((cp) => {
          if (!cp || isBannedSchoolOrEntity(cp)) return;
          const k = getKey(cp);
          if (!k) return;
          const existing = map.get(k);
          if (!existing) {
            map.set(k, cp);
          } else {
            const localTs = parseRecordTs(existing);
            const cloudTs = parseRecordTs(cp);
            map.set(k, cloudTs >= localTs ? { ...existing, ...cp } : { ...cp, ...existing });
          }
        });
        if (safeWriteJsonIfChanged('sigre_teacher_mini_pautas_v5_blank', Array.from(map.values()))) {
          try {
            if (typeof BroadcastChannel !== 'undefined') {
              const bc = new BroadcastChannel('sigre_realtime_channel');
              bc.postMessage({
                type: 'MINI_PAUTAS_UPDATED',
                timestamp: Date.now(),
              });
              bc.close();
            }
          } catch {}
          window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
          window.dispatchEvent(new CustomEvent('sigre-data-synced'));
        }
      } catch (e) {
        console.warn('[UnifiedSync] Erro ao unificar mini-pautas:', e);
      }
    };

    ensureLiveSubscription('grades', scopeTag, () => subscribeToMiniPautas(mergeAndPersistMiniPautas));
  }

  // 7. ONE-TIME TTL ATTENDANCE (3-min TTL, limit 25)
  if (enabledCols.has('attendance')) {
    hydrateOnceWithTtl(
      'attendance',
      scopeTag,
      3 * 60_000,
      () => fetchAttendanceFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudAttendance) => {
        try {
          const localStudentsAtt = safeReadJsonArray<any>('ucore_student_attendance_records_v2');
          const localTeachersAtt = safeReadJsonArray<any>('ucore_teacher_attendance_records_v2');
          const stuMap = new Map<string, any>();
          const teaMap = new Map<string, any>();

          localStudentsAtt.forEach((r) => {
            if (!r || !r.studentId || !r.date || isBannedSchoolOrEntity(r)) return;
            stuMap.set(`${r.studentId}_${r.date}`, r);
          });
          localTeachersAtt.forEach((r) => {
            if (!r || !r.teacherId || !r.date || isBannedSchoolOrEntity(r)) return;
            teaMap.set(`${r.teacherId}_${r.date}`, r);
          });
          cloudAttendance.forEach((ca) => {
            if (!ca || isBannedSchoolOrEntity(ca)) return;
            if (ca.attendanceKind === 'student' || ca.studentId) {
              const k = `${ca.studentId}_${ca.date}`;
              stuMap.set(k, mergeByRealtimeTimestamp(stuMap.get(k), ca));
            } else if (ca.attendanceKind === 'teacher' || ca.teacherId) {
              const k = `${ca.teacherId}_${ca.date}`;
              teaMap.set(k, mergeByRealtimeTimestamp(teaMap.get(k), ca));
            }
          });
          const c1 = safeWriteJsonIfChanged('ucore_student_attendance_records_v2', Array.from(stuMap.values()));
          const c2 = safeWriteJsonIfChanged('ucore_teacher_attendance_records_v2', Array.from(teaMap.values()));
          if (c1 || c2) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch (e) {
          console.warn('[UnifiedSync] Erro ao unificar presenças:', e);
        }
      }
    );
  }

  // 8. ONE-TIME TTL ANNOUNCEMENTS, ROOMS, CLASSES (5-min TTL, strict limits)
  if (enabledCols.has('announcements')) {
    hydrateOnceWithTtl(
      'announcements',
      'global',
      5 * 60_000,
      () => fetchAnnouncementsFromFirestore(ANNOUNCEMENTS_LIMIT),
      (cloudAnn) => {
        try {
          const localAnn = safeReadJsonArray<SchoolAnnouncement>('ucore_school_announcements_v1');
          const map = new Map<string, SchoolAnnouncement>();
          localAnn.forEach((la) => {
            if (!la || !la.id || isEntityTombstoned(ANNOUNCEMENTS_COL, la.id) || isBannedSchoolOrEntity(la)) return;
            map.set(la.id, la);
          });
          cloudAnn.forEach((ca) => {
            if (!ca || !ca.id || isEntityTombstoned(ANNOUNCEMENTS_COL, ca.id) || isBannedSchoolOrEntity(ca)) return;
            map.set(ca.id, mergeByRealtimeTimestamp(map.get(ca.id), ca));
          });
          if (safeWriteJsonIfChanged('ucore_school_announcements_v1', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  if (enabledCols.has('rooms')) {
    hydrateOnceWithTtl(
      'rooms',
      scopeTag,
      5 * 60_000,
      () => fetchRoomsFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudRooms) => {
        try {
          const localRooms = safeReadJsonArray<DirectorRoom>('ucore_director_rooms');
          const map = new Map<string, DirectorRoom>();
          localRooms.forEach((lr) => {
            if (!lr || !lr.id || isEntityTombstoned(ROOMS_COL, lr.id) || isBannedSchoolOrEntity(lr)) return;
            map.set(lr.id, lr);
          });
          cloudRooms.forEach((cr) => {
            if (!cr || !cr.id || isEntityTombstoned(ROOMS_COL, cr.id) || isBannedSchoolOrEntity(cr)) return;
            map.set(cr.id, mergeByRealtimeTimestamp(map.get(cr.id), cr));
          });
          if (safeWriteJsonIfChanged('ucore_director_rooms', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  if (enabledCols.has('classes')) {
    hydrateOnceWithTtl(
      'classes',
      scopeTag,
      5 * 60_000,
      () => fetchClassesFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudClasses) => {
        try {
          const localClasses = safeReadJsonArray<DirectorClass>('ucore_director_classes');
          const map = new Map<string, DirectorClass>();
          localClasses.forEach((lc) => {
            if (!lc || !lc.id || isEntityTombstoned(CLASSES_COL, lc.id) || isBannedSchoolOrEntity(lc)) return;
            map.set(lc.id, lc);
          });
          cloudClasses.forEach((cc) => {
            if (!cc || !cc.id || isEntityTombstoned(CLASSES_COL, cc.id) || isBannedSchoolOrEntity(cc)) return;
            map.set(cc.id, mergeByRealtimeTimestamp(map.get(cc.id), cc));
          });
          if (safeWriteJsonIfChanged('ucore_director_classes', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  // 9. ONE-TIME TTL GUIAS, FICHAS & CADASTRO DOCENTE (5-min TTL, limit 25)
  if (enabledCols.has('guias_ferias')) {
    hydrateOnceWithTtl(
      'guias_ferias',
      'global',
      5 * 60_000,
      () => fetchGuiasFeriasFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudGuias) => {
        try {
          const localGuias = safeReadJsonArray<any>('sigre_guias_ferias_records_v1');
          const map = new Map<string, any>();
          localGuias.forEach((lg) => {
            if (!lg || !lg.id || isEntityTombstoned(GUIAS_FERIAS_COL, lg.id) || isBannedSchoolOrEntity(lg)) return;
            map.set(lg.id, lg);
          });
          cloudGuias.forEach((cg) => {
            if (!cg || !cg.id || isEntityTombstoned(GUIAS_FERIAS_COL, cg.id) || isBannedSchoolOrEntity(cg)) return;
            map.set(cg.id, mergeByRealtimeTimestamp(map.get(cg.id), cg));
          });
          if (safeWriteJsonIfChanged('sigre_guias_ferias_records_v1', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-guia-ferias-updated'));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  if (enabledCols.has('guias_colocacao')) {
    hydrateOnceWithTtl(
      'guias_colocacao',
      'global',
      5 * 60_000,
      () => fetchGuiasColocacaoFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudGuias) => {
        try {
          const localGuias = safeReadJsonArray<any>('sigre_guias_colocacao_records_v1');
          const map = new Map<string, any>();
          localGuias.forEach((lg) => {
            if (!lg || !lg.id || isEntityTombstoned(GUIAS_COLOCACAO_COL, lg.id) || isBannedSchoolOrEntity(lg)) return;
            map.set(lg.id, lg);
          });
          cloudGuias.forEach((cg) => {
            if (!cg || !cg.id || isEntityTombstoned(GUIAS_COLOCACAO_COL, cg.id) || isBannedSchoolOrEntity(cg)) return;
            map.set(cg.id, mergeByRealtimeTimestamp(map.get(cg.id), cg));
          });
          if (safeWriteJsonIfChanged('sigre_guias_colocacao_records_v1', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated'));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  if (enabledCols.has('fichas_avaliacao')) {
    hydrateOnceWithTtl(
      'fichas_avaliacao',
      'global',
      5 * 60_000,
      () => fetchFichasAvaliacaoFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudFichas) => {
        try {
          const localFichas = safeReadJsonArray<any>('sigre_fichas_avaliacao_records_v1');
          const map = new Map<string, any>();
          localFichas.forEach((lf) => {
            if (!lf || !lf.id || isEntityTombstoned(FICHAS_AVALIACAO_COL, lf.id) || isBannedSchoolOrEntity(lf)) return;
            map.set(lf.id, lf);
          });
          cloudFichas.forEach((cf) => {
            if (!cf || !cf.id || isEntityTombstoned(FICHAS_AVALIACAO_COL, cf.id) || isBannedSchoolOrEntity(cf)) return;
            map.set(cf.id, mergeByRealtimeTimestamp(map.get(cf.id), cf));
          });
          if (safeWriteJsonIfChanged('sigre_fichas_avaliacao_records_v1', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-ficha-avaliacao-updated'));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  if (enabledCols.has('cadastro_docente')) {
    hydrateOnceWithTtl(
      'cadastro_docente',
      'global',
      5 * 60_000,
      () => fetchCadastroDocenteFromFirestore(PAGINATION_PAGE_SIZE),
      (cloudCadastros) => {
        try {
          const localCadastros = safeReadJsonArray<any>('cadastro-docente-registos');
          const map = new Map<string, any>();
          localCadastros.forEach((lc) => {
            if (!lc || !lc.id || isEntityTombstoned(CADASTRO_DOCENTE_COL, lc.id) || isBannedSchoolOrEntity(lc)) return;
            map.set(String(lc.id), lc);
          });
          cloudCadastros.forEach((cc) => {
            if (!cc || !cc.id || isEntityTombstoned(CADASTRO_DOCENTE_COL, cc.id) || isBannedSchoolOrEntity(cc)) return;
            map.set(String(cc.id), mergeByRealtimeTimestamp(map.get(String(cc.id)), cc));
          });
          const merged = Array.from(map.values());
          if (safeWriteJsonIfChanged('cadastro-docente-registos', merged)) {
            window.dispatchEvent(new CustomEvent('sigre-cadastro-docente-updated', { detail: { records: merged } }));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      }
    );
  }

  // Pending Users queue listener (Reused live listener, status == 'pendente', limit 20)
  if (enabledCols.has('users_pending')) {
    ensureLiveSubscription('users_pending', scopeTag, () =>
      subscribeToUsers((cloudUsers) => {
        try {
          const localUsers = safeReadJsonArray<UserAccount>('ucore_registered_users');
          const localApps = safeReadJsonArray<PendingApplication>('ucore_pending_applications');
          const approvedEmails = new Set<string>();
          const approvedIds = new Set<string>();
          localApps.forEach((a) => {
            if (a && (a.status === 'aprovado' || Boolean(a.approvedAt))) {
              if (a.email) approvedEmails.add(norm(a.email));
              if (a.userId) approvedIds.add(norm(a.userId));
              if (a.id) approvedIds.add(norm(a.id));
            }
          });

          const map = new Map<string, UserAccount>();
          localUsers.forEach((lu) => {
            if (!lu || !lu.email || isBannedSchoolOrEntity(lu)) return;
            if (
              isEntityTombstoned(USERS_COL, lu.email) ||
              (lu.id && isEntityTombstoned(USERS_COL, lu.id)) ||
              isEntityTombstoned(APPLICATIONS_COL, lu.email) ||
              (lu.id && isEntityTombstoned(APPLICATIONS_COL, lu.id))
            ) {
              return;
            }
            const k = norm(lu.email);
            const isApproved = approvedEmails.has(k) || (lu.id ? approvedIds.has(norm(lu.id)) : false);
            const normalizedLocal: UserAccount =
              lu.status === 'rejeitado' ? lu : isApproved && lu.status !== 'ativo' ? { ...lu, status: 'ativo' } : lu;
            map.set(k, normalizedLocal);
          });
          cloudUsers.forEach((cu) => {
            if (!cu || !cu.email || isBannedSchoolOrEntity(cu)) return;
            if (
              isEntityTombstoned(USERS_COL, cu.email) ||
              (cu.id && isEntityTombstoned(USERS_COL, cu.id)) ||
              isEntityTombstoned(APPLICATIONS_COL, cu.email) ||
              (cu.id && isEntityTombstoned(APPLICATIONS_COL, cu.id))
            ) {
              return;
            }
            const k = norm(cu.email);
            const prev = map.get(k);
            const prevTs = getRealtimeRecordTs(prev);
            const cuTs = getRealtimeRecordTs(cu);
            const preferPrev = Boolean(prev && prevTs > 0 && (cuTs === 0 || prevTs > cuTs));
            const primary = (preferPrev ? prev : cu) as UserAccount;
            const secondary = (preferPrev ? cu : prev || {}) as Partial<UserAccount>;

            let finalStatus: UserAccount['status'];
            if (prev && prevTs > cuTs && (prev.status === 'rejeitado' || prev.status === 'ativo' || prev.status === 'pendente')) {
              finalStatus = prev.status;
            } else if (cuTs > prevTs && (cu.status === 'rejeitado' || cu.status === 'ativo' || cu.status === 'pendente')) {
              finalStatus = cu.status;
            } else {
              const isApproved =
                prev?.status === 'ativo' ||
                cu.status === 'ativo' ||
                approvedEmails.has(k) ||
                (cu.id ? approvedIds.has(norm(cu.id)) : false);
              finalStatus = isApproved ? 'ativo' : cu.status || prev?.status || 'pendente';
            }

            const resolvedScope =
              primary.scope === 'administracao' || (primary.role === 'admin' && primary.scope !== 'escola')
                ? 'administracao'
                : 'escola';
            const resolvedCargoTitle =
              primary.cargoTitle || (primary as any).roleTitle || secondary.cargoTitle || (secondary as any).roleTitle;
            const mergedUser: UserAccount = {
              ...secondary,
              ...primary,
              scope: resolvedScope,
              adminRole: resolvedScope === 'administracao' ? (primary.adminRole || secondary.adminRole) : undefined,
              adminStaffRole: resolvedScope === 'administracao' ? (primary.adminStaffRole || primary.adminRole || secondary.adminRole) : undefined,
              schoolRole: resolvedScope === 'escola' ? (primary.schoolRole || secondary.schoolRole) : undefined,
              schoolId: resolvedScope === 'escola' ? (primary.schoolId || secondary.schoolId) : undefined,
              cargoTitle: resolvedCargoTitle,
              ...(resolvedCargoTitle ? ({ roleTitle: resolvedCargoTitle } as any) : {}),
              status: finalStatus,
              ...(Math.max(prevTs, cuTs) > 0 ? ({ _updatedAt: Math.max(prevTs, cuTs) } as any) : {}),
            };
            map.set(k, mergedUser);
          });
          if (safeWriteJsonIfChanged('ucore_registered_users', Array.from(map.values()))) {
            window.dispatchEvent(new CustomEvent('sigre-users-updated'));
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
          }
        } catch {}
      })
    );
  }

  activeRealtimeScopeKey = scopeKey;
  globalRealtimeUnsubscribe = () => {
    activeLiveCollectionSubs.forEach((entry) => {
      try {
        entry.unsub();
      } catch {}
    });
    activeLiveCollectionSubs.clear();
    globalRealtimeUnsubscribe = null;
    activeRealtimeScopeKey = null;
  };

  return globalRealtimeUnsubscribe;
}

export function initUnifiedRealtimeDatabaseSync(): () => void {
  return initViewScopedRealtimeSync();
}

/**
 * Flushes all local collections (schools, directors, dmeStaff, teachers, students, staff, applications,
 * efectividade, declaracaoServico, guiasFerias, guiasColocacao, fichasAvaliacao, cadastroDocente,
 * miniPautas, rooms, classes, users, quickRequests, tombstones)
 * to both the shared backend disk store (/api/network/sync) and Firestore cloud database.
 */
export interface ForceCloudSyncResult {
  ok: boolean;
  counts?: DashboardStats | null;
  schools?: AdminSchool[];
  students?: any[];
  teachers?: any[];
  efectividadeCount?: number;
  applicationsCount?: number;
  error?: string;
}

let expressBackupHydrationPromise: Promise<ForceCloudSyncResult | null> | null = null;

function mergeByIdNonDestructive<T = any>(
  localItems: T[],
  remoteItems: T[],
  tombstoneCol?: string,
  extraFilter?: (item: any) => boolean
): T[] {
  const map = new Map<string, T>();
  const addItem = (raw: any) => {
    if (!raw || typeof raw !== 'object') return;
    if (isBannedSchoolOrEntity(raw)) return;
    if (extraFilter && !extraFilter(raw)) return;
    const id = String(raw.id || raw.userId || raw.codigoSIGE || '').trim();
    if (tombstoneCol && id && isEntityTombstoned(tombstoneCol, id)) return;
    const key = id || JSON.stringify(raw).slice(0, 120);
    const existing = map.get(key) as any;
    if (!existing) {
      map.set(key, raw as T);
      return;
    }
    const existingTs = Number(existing._updatedAt || Date.parse(existing.updatedAt || existing.criadoEm || existing.criado || '') || 0);
    const incomingTs = Number(raw._updatedAt || Date.parse(raw.updatedAt || raw.criadoEm || raw.criado || '') || 0);
    if (incomingTs >= existingTs) {
      map.set(key, { ...existing, ...raw } as T);
    }
  };
  (Array.isArray(localItems) ? localItems : []).forEach(addItem);
  (Array.isArray(remoteItems) ? remoteItems : []).forEach(addItem);
  return Array.from(map.values());
}

/**
 * Non-destructive fallback hydration from the Express server store (`/api/network/state`).
 * Used automatically when Firestore daily read quota is exhausted (429) or core local caches
 * are empty on startup, ensuring no SIGRE data appears zeroed or lost.
 */
export async function hydrateAllFromExpressBackup(): Promise<ForceCloudSyncResult | null> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  if (!isExpressApiAvailable()) return null;
  if (expressBackupHydrationPromise) return expressBackupHydrationPromise;

  expressBackupHydrationPromise = (async (): Promise<ForceCloudSyncResult | null> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort('backup-hydration-timeout'), 12000);
    try {
      const res = await fetch('/api/network/state', {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || typeof data !== 'object') return null;

      let schools: AdminSchool[] = [];
      if (Array.isArray(data.schools) && data.schools.length > 0) {
        const localSchools = safeReadJsonArray<AdminSchool>('ucore_admin_schools');
        const mergedSchools = deduplicateSchoolsCanonical(
          mergeByIdNonDestructive<AdminSchool>(
            localSchools,
            data.schools,
            SCHOOLS_COL,
            (s) => Boolean(s?.name) && !isPlaceholderSchoolName(s.name)
          ),
          (s) => isBannedSchoolOrEntity(s)
        );
        if (mergedSchools.length > 0) {
          schools = mergedSchools;
          safeWriteJsonIfChanged('ucore_admin_schools', mergedSchools);
          safeWriteJsonIfChanged('ucore_registered_schools_v1', mergedSchools);
          window.dispatchEvent(new CustomEvent('ucore-schools-updated'));
        }
      }

      if (Array.isArray(data.directors) && data.directors.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('ucore_admin_directors'),
          data.directors,
          DIRECTORS_COL
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('ucore_admin_directors', merged);
          safeWriteJsonIfChanged('ucore_registered_directors_v2', merged);
        }
      }

      let teachers: any[] = [];
      if (Array.isArray(data.teachers) && data.teachers.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('ucore_admin_teachers'),
          data.teachers,
          TEACHERS_COL
        );
        if (merged.length > 0) {
          teachers = merged;
          safeWriteJsonIfChanged('ucore_admin_teachers', merged);
          safeWriteJsonIfChanged('ucore_registered_teachers_v2', merged);
          safeWriteJsonIfChanged('ucore_director_teachers_v1', merged);
          window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
        }
      }

      let students: any[] = [];
      if (Array.isArray(data.students) && data.students.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('ucore_admin_students'),
          data.students,
          STUDENTS_COL
        );
        if (merged.length > 0) {
          students = merged;
          safeWriteJsonIfChanged('ucore_admin_students', merged);
          safeWriteJsonIfChanged('ucore_registered_students_v2', merged);
          safeWriteJsonIfChanged('ucore_director_students', merged);
          window.dispatchEvent(new CustomEvent('ucore-students-updated'));
        }
      }

      if (Array.isArray(data.staff) && data.staff.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('ucore_registered_staff_v1'),
          data.staff,
          STAFF_COL
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('ucore_registered_staff_v1', merged);
        }
      }

      if (Array.isArray(data.dmeStaff) && data.dmeStaff.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('ucore_dme_staff_list'),
          data.dmeStaff,
          DME_STAFF_COL
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('ucore_dme_staff_list', merged);
        }
      }

      let applications: any[] = safeReadJsonArray('ucore_pending_applications');
      if (Array.isArray(data.applications) && data.applications.length > 0) {
        const merged = mergeByIdNonDestructive(
          applications,
          data.applications,
          APPLICATIONS_COL
        );
        if (merged.length > 0) {
          applications = merged;
          safeWriteJsonIfChanged('ucore_pending_applications', merged);
          window.dispatchEvent(new CustomEvent('ucore_applications_updated', { detail: { backup: true } }));
        }
      }

      if (Array.isArray(data.users) && data.users.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('ucore_registered_users'),
          data.users,
          USERS_COL
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('ucore_registered_users', merged);
          window.dispatchEvent(new CustomEvent('sigre-users-updated'));
        }
      }

      let efectividade: any[] = safeReadJsonArray('sigre_cadastramento_efectividade_v2');
      if (Array.isArray(data.efectividade) && data.efectividade.length > 0) {
        const deletedEfec = new Set(safeReadJsonArray<string>('sigre_deleted_efectividade_ids_v2'));
        const merged = mergeByIdNonDestructive(
          efectividade,
          data.efectividade,
          EFECTIVIDADE_COL,
          (e) => Boolean(e?.id) && !deletedEfec.has(String(e.id))
        );
        if (merged.length > 0) {
          efectividade = merged;
          safeWriteJsonIfChanged('sigre_cadastramento_efectividade_v2', merged);
          window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { records: merged, backup: true } }));
        }
      }

      let declaracaoServico: any[] = safeReadJsonArray('sigre_declaracao_servico_v1');
      if (Array.isArray(data.declaracaoServico) && data.declaracaoServico.length > 0) {
        const deletedDecl = new Set(safeReadJsonArray<string>('sigre_deleted_declaracao_servico_ids_v1'));
        const merged = mergeByIdNonDestructive(
          declaracaoServico,
          data.declaracaoServico,
          DECLARACAO_SERVICO_COL,
          (d) => Boolean(d?.id) && !deletedDecl.has(String(d.id))
        );
        if (merged.length > 0) {
          declaracaoServico = merged;
          safeWriteJsonIfChanged('sigre_declaracao_servico_v1', merged);
          window.dispatchEvent(new CustomEvent('sigre-declaracao-servico-updated', { detail: { records: merged, backup: true } }));
        }
      }

      if (Array.isArray(data.guiasFerias) && data.guiasFerias.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('sigre_guias_ferias_records_v1'),
          data.guiasFerias,
          GUIAS_FERIAS_COL
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('sigre_guias_ferias_records_v1', merged);
          window.dispatchEvent(new CustomEvent('sigre-guia-ferias-updated'));
        }
      }

      if (Array.isArray(data.guiasColocacao) && data.guiasColocacao.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('sigre_guias_colocacao_records_v1'),
          data.guiasColocacao,
          GUIAS_COLOCACAO_COL,
          (g) => g?.id !== 'guia-colocacao-default-1'
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('sigre_guias_colocacao_records_v1', merged);
          window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated'));
        }
      }

      if (Array.isArray(data.fichasAvaliacao) && data.fichasAvaliacao.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('sigre_fichas_avaliacao_records_v1'),
          data.fichasAvaliacao,
          FICHAS_AVALIACAO_COL,
          (f) => f?.id !== 'ficha-avaliacao-default-1'
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('sigre_fichas_avaliacao_records_v1', merged);
          window.dispatchEvent(new CustomEvent('sigre-ficha-avaliacao-updated'));
        }
      }

      if (Array.isArray(data.cadastroDocente) && data.cadastroDocente.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('cadastro-docente-registos'),
          data.cadastroDocente,
          CADASTRO_DOCENTE_COL
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('cadastro-docente-registos', merged);
          window.dispatchEvent(new CustomEvent('sigre-cadastro-docente-updated'));
          window.dispatchEvent(new CustomEvent('sigre-vagas-docentes-updated'));
        }
      }

      if (Array.isArray(data.quickRequests) && data.quickRequests.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('sigre_quick_services_local_cache'),
          data.quickRequests,
          QUICK_REQUESTS_COL
        );
        if (merged.length > 0) {
          safeWriteJsonIfChanged('sigre_quick_services_local_cache', merged);
        }
      }

      if (Array.isArray(data.rooms) && data.rooms.length > 0) {
        const merged = mergeByIdNonDestructive(safeReadJsonArray('ucore_director_rooms'), data.rooms, ROOMS_COL);
        if (merged.length > 0) safeWriteJsonIfChanged('ucore_director_rooms', merged);
      }

      if (Array.isArray(data.classes) && data.classes.length > 0) {
        const merged = mergeByIdNonDestructive(safeReadJsonArray('ucore_director_classes'), data.classes, CLASSES_COL);
        if (merged.length > 0) safeWriteJsonIfChanged('ucore_director_classes', merged);
      }

      if (Array.isArray(data.miniPautas) && data.miniPautas.length > 0) {
        const merged = mergeByIdNonDestructive(safeReadJsonArray('sigre_teacher_mini_pautas_v5_blank'), data.miniPautas, GRADES_COL);
        if (merged.length > 0) {
          safeWriteJsonIfChanged('sigre_teacher_mini_pautas_v5_blank', merged);
          window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
        }
      }

      if (Array.isArray(data.announcements) && data.announcements.length > 0) {
        const merged = mergeByIdNonDestructive(
          safeReadJsonArray('ucore_school_announcements_v1'),
          data.announcements,
          ANNOUNCEMENTS_COL
        );
        if (merged.length > 0) safeWriteJsonIfChanged('ucore_school_announcements_v1', merged);
      }

      const finalSchools = schools.length > 0 ? schools : safeReadJsonArray<AdminSchool>('ucore_admin_schools');
      const finalTeachers = teachers.length > 0 ? teachers : safeReadJsonArray('ucore_admin_teachers');
      const finalStudents = students.length > 0 ? students : safeReadJsonArray('ucore_admin_students');
      const finalDirectors = safeReadJsonArray('ucore_admin_directors');
      const finalStaff = safeReadJsonArray('ucore_registered_staff_v1');
      const finalUsers = safeReadJsonArray('ucore_registered_users');
      const finalQuickRequests = safeReadJsonArray<any>('sigre_quick_services_local_cache');
      const pendingApps = applications.filter((a: any) => String(a?.status || '').toLowerCase() === 'pendente').length;
      const approvedApps = applications.filter((a: any) => String(a?.status || '').toLowerCase() === 'aprovado').length;
      const rejectedApps = applications.filter((a: any) => String(a?.status || '').toLowerCase() === 'rejeitado').length;
      const activeQuick = finalQuickRequests.filter((q: any) =>
        ACTIVE_QUICK_REQUEST_STATUSES.includes(String(q?.status || '').toUpperCase() as any)
      ).length;

      const counts: DashboardStats = {
        totalSchools: finalSchools.length,
        totalTeachers: finalTeachers.length,
        totalStudents: finalStudents.length,
        totalDirectors: finalDirectors.length,
        totalStaff: finalStaff.length,
        totalUsers: finalUsers.length,
        totalApplications: applications.length,
        pendingApplications: pendingApps,
        approvedApplications: approvedApps,
        rejectedApplications: rejectedApps,
        totalQuickRequests: finalQuickRequests.length,
        pendingQuickRequests: activeQuick,
        totalEfectividade: efectividade.length,
        totalDeclaracaoServico: declaracaoServico.length,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
      };

      window.dispatchEvent(new CustomEvent('sigre-dashboard-stats-updated', { detail: counts }));
      window.dispatchEvent(new CustomEvent('sigre-data-synced', { detail: { backup: true, counts } }));

      return {
        ok: true,
        counts,
        schools: finalSchools,
        students: finalStudents,
        teachers: finalTeachers,
        efectividadeCount: efectividade.length,
        applicationsCount: applications.length,
      };
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError' || String(err).includes('backup-hydration-timeout');
      if (!isAbort) {
        console.warn('[hydrateAllFromExpressBackup] Aviso ao ler cópia de segurança do servidor:', err);
      }
      return null;
    } finally {
      clearTimeout(timeoutId);
      expressBackupHydrationPromise = null;
    }
  })();

  return expressBackupHydrationPromise;
}

/**
 * Forced cloud refresh trigger (Rule 4 — End Split-Brain):
 * Clears all in-memory/session caches, bypasses IndexedDB offline cache via `fromServer: true`,
 * fetches authoritative snapshots + exact server counts (`getCountFromServer()`), and updates
 * local UI mirrors safely — NEVER overwriting non-empty local data with empty arrays on quota/errors,
 * and falling back automatically to the Express server store when Firestore read quota is exhausted.
 */
export async function forceCloudFullSync(scope?: {
  role?: string;
  schoolId?: string;
  schoolName?: string;
}): Promise<ForceCloudSyncResult> {
  if (isFirestoreReadQuotaExhausted()) {
    if (isExpressApiAvailable()) {
      const backupRes = await hydrateAllFromExpressBackup();
      if (backupRes?.ok) return backupRes;
    }
    return {
      ok: false,
      error: 'Limite diário de leituras na nuvem atingido. Os dados locais continuam protegidos.',
    };
  }
  try {
    clearFirestoreQuotaCaches();
    hydratedCollectionAt.clear();
    lastStatsServerRefreshAt = 0;

    const roleLower = String(scope?.role || '').toLowerCase();
    const isSchoolScoped =
      roleLower === 'director' || roleLower === 'diretor' || roleLower === 'teacher' || roleLower === 'professor';
    const schoolOpts = isSchoolScoped
      ? { schoolId: scope?.schoolId, schoolName: scope?.schoolName, fromServer: true }
      : { fromServer: true };

    const [schools, efectividade, declaracaoServico, students, teachers, appsResult, counts] = await Promise.all([
      fetchSchoolsFromFirestore(200, { fromServer: true }),
      fetchEfectividadeFromFirestore(5000, { fromServer: true }),
      fetchDeclaracaoServicoFromFirestore(2000, { fromServer: true }),
      fetchStudentsFromFirestore({ ...schoolOpts, limitCount: 3000 }),
      fetchTeachersFromFirestore({ ...schoolOpts, limitCount: 1000 }),
      fetchApplicationsFromFirestoreWithStatus('todos', 500, { fromServer: true }),
      refreshDashboardStatsFromServerCounts(true),
    ]);

    const quotaBecameExhausted = isFirestoreReadQuotaExhausted();
    const needsExpressFallback =
      quotaBecameExhausted ||
      schools.length === 0 ||
      efectividade.length === 0 ||
      declaracaoServico.length === 0;

    let backupRes: ForceCloudSyncResult | null = null;
    if (needsExpressFallback && isExpressApiAvailable()) {
      backupRes = await hydrateAllFromExpressBackup();
    }

    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      if (Array.isArray(schools) && schools.length > 0) {
        const cleanSchools = deduplicateSchoolsCanonical(
          schools.filter((s) => s && s.name && !isBannedSchoolOrEntity(s) && !isPlaceholderSchoolName(s.name)),
          (s) => isBannedSchoolOrEntity(s)
        );
        if (cleanSchools.length > 0) {
          safeWriteJsonIfChanged('ucore_admin_schools', cleanSchools);
          safeWriteJsonIfChanged('ucore_registered_schools_v1', cleanSchools);
        }
      }

      if (Array.isArray(efectividade) && efectividade.length > 0) {
        const cleanEfec = efectividade.filter((e) => e && e.id && !isBannedSchoolOrEntity(e));
        if (cleanEfec.length > 0) {
          safeWriteJsonIfChanged('sigre_cadastramento_efectividade_v2', cleanEfec);
          window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { records: cleanEfec, forced: true } }));
        }
      }

      if (Array.isArray(declaracaoServico) && declaracaoServico.length > 0) {
        const cleanDecl = declaracaoServico.filter((d) => d && d.id && !isBannedSchoolOrEntity(d));
        if (cleanDecl.length > 0) {
          safeWriteJsonIfChanged('sigre_declaracao_servico_v1', cleanDecl);
          window.dispatchEvent(new CustomEvent('sigre-declaracao-servico-updated', { detail: { records: cleanDecl, forced: true } }));
        }
      }

      if (Array.isArray(students) && students.length > 0) {
        const cleanStudents = students.filter((s) => s && !isBannedSchoolOrEntity(s));
        if (cleanStudents.length > 0) {
          safeWriteJsonIfChanged('ucore_admin_students', cleanStudents);
        }
      }

      if (Array.isArray(teachers) && teachers.length > 0) {
        const cleanTeachers = teachers.filter((t) => t && !isBannedSchoolOrEntity(t));
        if (cleanTeachers.length > 0) {
          safeWriteJsonIfChanged('ucore_admin_teachers', cleanTeachers);
        }
      }

      if (appsResult?.ok && Array.isArray(appsResult.apps) && appsResult.apps.length > 0) {
        const cleanApps = appsResult.apps.filter((a) => a && a.id && !isBannedSchoolOrEntity(a));
        if (cleanApps.length > 0) {
          safeWriteJsonIfChanged('ucore_pending_applications', cleanApps);
          window.dispatchEvent(new CustomEvent('ucore_applications_updated', { detail: { forced: true } }));
        }
      }

      window.dispatchEvent(new CustomEvent('sigre-data-synced', { detail: { forced: true, counts: counts || backupRes?.counts } }));
    }

    if (backupRes?.ok && (quotaBecameExhausted || (efectividade.length === 0 && (backupRes.efectividadeCount ?? 0) > 0))) {
      return backupRes;
    }

    return {
      ok: true,
      counts: counts || backupRes?.counts,
      schools: schools.length > 0 ? schools : backupRes?.schools,
      students: students.length > 0 ? students : backupRes?.students,
      teachers: teachers.length > 0 ? teachers : backupRes?.teachers,
      efectividadeCount: efectividade.length > 0 ? efectividade.length : backupRes?.efectividadeCount,
      applicationsCount: appsResult?.ok && appsResult.apps.length > 0 ? appsResult.apps.length : backupRes?.applicationsCount,
    };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaIfExhausted(err, 'read');
      console.warn('[forceCloudFullSync] Cota diária do Firestore atingida durante sincronização manual.');
      if (isExpressApiAvailable()) {
        const backupRes = await hydrateAllFromExpressBackup();
        if (backupRes?.ok) return backupRes;
      }
    } else {
      console.error('[forceCloudFullSync] Falha ao sincronizar com o servidor:', err);
    }
    return {
      ok: false,
      error: formatCloudWriteError(err, 'Falha ao sincronizar dados frescos com o servidor na nuvem.'),
    };
  }
}

export async function flushAllLocalDataToCloudAndServer(useBeaconOrKeepalive: boolean = false): Promise<void> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const schools = safeReadJsonArray<AdminSchool>('ucore_admin_schools').filter((s) => !isBannedSchoolOrEntity(s));
    const directors = safeReadJsonArray<any>('ucore_admin_directors').filter((d) => !isBannedSchoolOrEntity(d));
    const regDirectors = safeReadJsonArray<any>('ucore_registered_directors_v2').filter((d) => !isBannedSchoolOrEntity(d));
    const dmeStaff = safeReadJsonArray<any>('ucore_dme_staff_list').filter((s) => !isBannedSchoolOrEntity(s));
    const teachers = safeReadJsonArray<any>('ucore_admin_teachers').filter((t) => !isBannedSchoolOrEntity(t));
    const regTeachers = safeReadJsonArray<any>('ucore_registered_teachers_v2').filter((t) => !isBannedSchoolOrEntity(t));
    const dirTeachers = safeReadJsonArray<any>('ucore_director_teachers_v1').filter((t) => !isBannedSchoolOrEntity(t));
    const students = safeReadJsonArray<any>('ucore_admin_students').filter((s) => !isBannedSchoolOrEntity(s));
    const regStudents = safeReadJsonArray<any>('ucore_registered_students_v2').filter((s) => !isBannedSchoolOrEntity(s));
    const dirStudents = safeReadJsonArray<any>('ucore_director_students').filter((s) => !isBannedSchoolOrEntity(s));
    const staff = safeReadJsonArray<any>('ucore_registered_staff_v1').filter((s) => !isBannedSchoolOrEntity(s));
    const applications = safeReadJsonArray<any>('ucore_pending_applications').filter((a) => !isBannedSchoolOrEntity(a));
    const quickRequestsPrimary = safeReadJsonArray<any>('sigre_quick_services_local_cache');
    const quickRequestsLegacy = safeReadJsonArray<any>('ucore_quick_service_requests_v1');
    const quickRequests = [...quickRequestsLegacy, ...quickRequestsPrimary].filter((q) => !isBannedSchoolOrEntity(q));
    const efectividade = safeReadJsonArray<any>('sigre_cadastramento_efectividade_v2').filter((e) => !isBannedSchoolOrEntity(e));
    const declaracaoServico = safeReadJsonArray<any>('sigre_declaracao_servico_v1').filter((d) => !isBannedSchoolOrEntity(d));
    const guiasFerias = safeReadJsonArray<any>('sigre_guias_ferias_records_v1').filter((g) => !isBannedSchoolOrEntity(g));
    const guiasColocacao = safeReadJsonArray<any>('sigre_guias_colocacao_records_v1').filter((g) => !isBannedSchoolOrEntity(g));
    const fichasAvaliacao = safeReadJsonArray<any>('sigre_fichas_avaliacao_records_v1').filter((f) => !isBannedSchoolOrEntity(f));
    const cadastroDocente = safeReadJsonArray<any>('cadastro-docente-registos').filter((c) => !isBannedSchoolOrEntity(c));
    const miniPautas = safeReadJsonArray<any>('sigre_teacher_mini_pautas_v5_blank').filter((m) => !isBannedSchoolOrEntity(m));
    const rooms = safeReadJsonArray<any>('ucore_director_rooms').filter((r) => !isBannedSchoolOrEntity(r));
    const classes = safeReadJsonArray<any>('ucore_director_classes').filter((c) => !isBannedSchoolOrEntity(c));
    const users = safeReadJsonArray<any>('ucore_registered_users').filter((u) => !isBannedSchoolOrEntity(u));
    const payload = {
      schools,
      directors: directors.length > 0 ? directors : regDirectors,
      dmeStaff,
      teachers: teachers.length > 0 ? teachers : regTeachers.length > 0 ? regTeachers : dirTeachers,
      students: students.length > 0 ? students : regStudents.length > 0 ? regStudents : dirStudents,
      staff,
      applications,
      quickRequests,
      efectividade,
      declaracaoServico,
      guiasFerias,
      guiasColocacao,
      fichasAvaliacao,
      cadastroDocente,
      miniPautas,
      rooms,
      classes,
      users,
    };

    if (!isExpressApiAvailable()) {
      return;
    }

    const jsonBody = JSON.stringify(payload);

    if (useBeaconOrKeepalive && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([jsonBody], { type: 'application/json' });
        navigator.sendBeacon('/api/network/sync', blob);
        return;
      } catch {}
    }

    await fetch('/api/network/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: jsonBody,
      keepalive: useBeaconOrKeepalive,
    }).catch(() => null);
  } catch {}
}
