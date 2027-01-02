export type CloudPageCursor = any;
type QueryConstraint = any;
type Unsubscribe = () => void;
type QueryDocumentSnapshot<T = any> = any;
type DocumentData = Record<string, any>;
import { auth, OperationType } from '../firebase';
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
import { normalizeMiniPautaRecord } from './gradeDataSanitizer';
import { normalizeTeacherSchedule } from './teacherSchedule';
import { checkExpressApiResponse, isExpressApiAvailable } from './apiAvailability';
import {
  areSameCanonicalSchool,
  deduplicateSchoolsCanonical,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
  isPlaceholderSchoolName,
  isRetiredDuplicateOrPlaceholderSchoolId,
  resolveCanonicalSchool,
} from './schoolMatcher';
import {
  hasActiveSupabaseAuthSession,
  isSupabaseConfigured,
  isSupabaseFirebaseJwtEnabled,
  testSupabaseConnection,
  waitForFirebaseAuthReady,
} from '../supabase';
import { buildSigreAuthHeaders } from './authHeaders';
import { ensureSigreSessionReady, exchangeFirebaseTokenForSigreSession, hasActiveSigreServerSession } from './sigreSession';
import {
  applyLocalWriteShieldToList,
  clearReadErrorBackoff,
  supabaseGetDoc,
  supabaseSetDoc,
  supabaseSetDocDetailed,
  supabaseUpdateDoc,
  supabaseDeleteDoc,
  supabaseDeleteConfirmed,
  supabaseBatchUpsert,
  supabaseBatchUpsertDetailed,
  supabaseDeleteAllFiltered,
  supabaseFetchCollectionCount,
  supabaseFetchBadgeCounts,
  supabaseFetchCollectionPage,
  supabaseFetchCollectionPaginated,
  supabaseSubscribeCollection,
  supabaseSubscribeSingleDoc,
  supabaseIncrementDashboardStats,
  supabaseLookupByEmail,
  supabaseFetchPublicSchoolsForSignup,
  fetchAllRows,
  fetchAllRowsWithStatus,
  fetchIncrementalRowsSince,
  fetchSigreTableWatermarks,
  markEntityCloudSynced,
  wasEntityRecentlyCloudSynced,
  resolveSupabaseTable,
  MISSING_FIREBASE_AUTH_MSG,
  type SupabaseFilter,
} from './supabaseSync';
import {
  buildSwrKey,
  findSwrRecordById,
  getSwrSync,
  getSwrCache,
  setSwrCache,
  swrFetch,
  invalidateSwrTable,
  clearAllSwrCache,
} from './swrCache';
import {
  computeCollectionReceiptEtag,
  extractMaxUpdatedAtIso,
  getSyncReceipt,
  getTableSyncPolicy,
  isSyncReceiptFresh,
  notifySyncReceiptRealtimeEvent,
  recordSyncReceipt,
} from './syncReceiptStore';
import { runWithConcurrencyLimit } from './dbCommunicationShield';
import { MAX_INLINE_DATA_URL_CHARS, sanitizeOversizedBase64InRecord } from './imageCompressor';
import {
  syncMiniPautaBundleToSupabase,
  syncMiniPautaBundlesBatchToSupabase,
  mirrorApplicationToHomologacoes,
  deleteHomologacaoFromSupabase,
  saveTurmaToSupabase,
  deleteTurmaFromSupabase,
} from '../services/pedagogicalSupabaseService';
import { postSigreBroadcast } from './realtimeBroadcast';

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
  code?: string;
  details?: string;
  hint?: string;
  queued?: boolean;
  offline?: boolean;
}

let lastCloudWriteAuthErrorAt = 0;

export function notifyCloudWriteError(
  collectionName: string,
  message: string,
  meta?: { code?: string; details?: string; hint?: string }
): void {
  if (typeof window === 'undefined') return;
  const isAuthReq = meta?.code === 'AUTH_REQUIRED' || /sess[aã]o\s+google\/firebase/i.test(message || '');
  if (isAuthReq) {
    const now = Date.now();
    if (now - lastCloudWriteAuthErrorAt < 5_000) return;
    lastCloudWriteAuthErrorAt = now;
  }
  try {
    window.dispatchEvent(
      new CustomEvent('sigre-cloud-write-error', {
        detail: {
          collection: collectionName,
          message: message || 'Não foi possível gravar na base de dados na nuvem. Verifique a ligação e tente novamente.',
          code: isAuthReq ? 'AUTH_REQUIRED' : meta?.code,
          details: meta?.details,
          hint: meta?.hint,
          timestamp: Date.now(),
        },
      })
    );
  } catch {}
}

function formatCloudWriteError(err: unknown, fallback: string): string {
  const code = String((err as any)?.code || '').trim();
  const msg = String((err as any)?.message || err || '').trim();
  const details = String((err as any)?.details || '').trim();
  const hint = String((err as any)?.hint || '').trim();
  const lowerCode = code.toLowerCase();
  const lowerMsg = msg.toLowerCase();

  if (lowerCode === 'auth_required' || /sess[aã]o\s+google\/firebase/i.test(msg)) {
    return MISSING_FIREBASE_AUTH_MSG;
  }

  if (code || msg || details || hint) {
    console.warn('[SIGRE CloudWrite] Detalhe técnico de gravação:', {
      code,
      msg,
      details,
      hint,
      fallback,
    });
  }

  if (lowerCode.includes('permission-denied') || lowerCode === '42501' || lowerMsg.includes('permission') || lowerMsg.includes('row-level security')) {
    return 'A sua conta não tem autorização activa para concluir esta alteração no servidor central. Os seus dados locais permanecem protegidos.';
  }
  if (lowerCode === '42p01' || lowerCode === 'pgrst205' || lowerCode === '42703' || lowerCode === 'pgrst204') {
    return 'O serviço central encontra-se em actualização técnica. Os seus dados locais continuam protegidos e podem ser reenviados em instantes.';
  }
  if (lowerMsg.includes('quotaexceedederror') || lowerMsg.includes('ns_error_dom_quota_reached') || lowerMsg.includes('exceeded the quota')) {
    return 'O armazenamento local do navegador ficou cheio (~5–10 MB). Limpe os dados em cache do navegador se necessário — a gravação na nuvem continua separada.';
  }
  if (lowerCode === '53100' || lowerCode === '507' || lowerMsg.includes('disk full') || lowerMsg.includes('out of disk') || lowerMsg.includes('insufficient_storage') || lowerMsg.includes('egress') || lowerMsg.includes('storage quota')) {
    return 'O servidor central atingiu o limite temporário de armazenamento. Os seus registos locais continuam protegidos neste dispositivo.';
  }
  if (lowerCode === '413' || lowerMsg.includes('payload too large') || lowerMsg.includes('request entity too large')) {
    return 'Os dados enviados excedem o tamanho máximo permitido por pedido. Reduza o tamanho dos anexos ou envie em lotes menores.';
  }
  if (lowerCode === '429' || lowerMsg.includes('too many requests') || lowerMsg.includes('rate limit')) {
    return 'Muitos utilizadores a gravar ao mesmo tempo. Aguarde alguns segundos e tente novamente.';
  }
  if (lowerCode === '53300' || lowerMsg.includes('too many connections')) {
    return 'Pico temporário de acessos simultâneos no servidor central. Aguarde alguns segundos e tente novamente.';
  }
  if (lowerMsg.includes('timeout') || lowerMsg.includes('tempo limite') || lowerCode.includes('unavailable')) {
    return 'O servidor central demorou a responder. Verifique a ligação à internet e tente novamente — os seus dados locais permanecem seguros.';
  }
  const cleanFallback = /supabase|postgresql|rls\s*42501|vite_supabase/i.test(fallback)
    ? 'Não foi possível confirmar o envio para o servidor central agora — os seus dados locais continuam protegidos.'
    : fallback;
  return cleanFallback;
}

function buildTypedCloudError(res: { error?: string; code?: string; details?: string; hint?: string }, fallback: string): Error {
  const err = new Error(res.error || fallback) as Error & { code?: string; details?: string; hint?: string };
  if (res.code) err.code = res.code;
  if (res.details) err.details = res.details;
  if (res.hint) err.hint = res.hint;
  return err;
}

async function strictSupabaseSetDoc<T = any>(
  colName: string,
  docId: string,
  payload: Record<string, any>,
  merge: boolean = false
): Promise<T | null> {
  const res = await supabaseSetDocDetailed(colName, docId, payload, merge);
  if (!res.ok) {
    console.warn('[SIGRE CloudWrite] strictSupabaseSetDoc falhou:', { colName, docId, res });
    throw buildTypedCloudError(
      res,
      'Não foi possível confirmar o envio para o servidor central agora — os seus dados locais permanecem protegidos.'
    );
  }
  return (res.data as T) ?? null;
}

async function strictSupabaseDeleteDoc(
  colName: string,
  docId: string,
  options?: { recordTombstone?: boolean }
): Promise<void> {
  const res = await supabaseDeleteConfirmed(colName, docId, options);
  if (!res.ok) {
    console.warn('[SIGRE CloudWrite] strictSupabaseDeleteDoc falhou:', { colName, docId, res });
    throw buildTypedCloudError(
      res,
      'Não foi possível concluir a remoção no servidor central agora — tente novamente em instantes.'
    );
  }
}

// Sem limite artificial de tempo: nunca aborta uma gravação válida no Supabase em redes móveis lentas
const DEFAULT_CLOUD_WRITE_TIMEOUT_MS = 0;

async function awaitCloudWrite<T>(op: Promise<T>, timeoutMs: number = DEFAULT_CLOUD_WRITE_TIMEOUT_MS): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0 || !Number.isFinite(timeoutMs)) {
    return await op;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      op,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Tempo limite excedido ao confirmar gravação no servidor na nuvem.')),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
const INFLIGHT_STUDENT_WRITES = new Map<string, Promise<CloudWriteResult>>();
const PENDING_STUDENT_WRITES = new Map<string, Record<string, any>>();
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

function notifyFirestoreQuotaStatus(_readExhausted: boolean, _writeExhausted: boolean): void {
  // Desativado definitivamente: Supabase é o único banco de dados principal do SIGRE.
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
  return false;
}

export function isFirestoreWriteQuotaExhausted(): boolean {
  return false;
}

export function isFirestoreQuotaExhausted(): boolean {
  return false;
}

export function markFirestoreQuotaIfExhausted(_err: any, _operation: 'read' | 'write' = 'read'): void {
  // Sem bloqueios nem alertas de cota do Firestore.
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

function extractRecordUpdatedTs(rec: any): number {
  if (!rec || typeof rec !== 'object') return 0;
  const direct = Math.max(
    Number(rec._updatedAt || 0),
    Number(rec.updated_at_ms || 0),
    Number(rec.registrationData?._updatedAt || 0)
  );
  if (Number.isFinite(direct) && direct > 1_000_000_000_000) return direct;
  const raw = String(
    rec.updatedAt ||
      rec.atualizadoEm ||
      rec.actualizadoEm ||
      rec.registrationData?.updatedAt ||
      rec.registrationData?.atualizadoEm ||
      ''
  ).trim();
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) && parsed > 1_000_000_000_000 ? parsed : 0;
}

const entityLatestTsMemory = new Map<string, number>();
const parsedStorageTsIndexCache = new Map<string, { rawLen: number; rawPrefix: string; rawSuffix: string; byId: Map<string, number> }>();

function getMaxExistingEntityTs(storageKeys: string[], entityId: string, incoming?: any): number {
  let maxTs = extractRecordUpdatedTs(incoming);
  const normId = String(entityId || '').trim().toLowerCase();
  if (!normId) return maxTs;

  const memTs = entityLatestTsMemory.get(normId) || 0;
  if (memTs > maxTs) maxTs = memTs;

  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return maxTs;
  }
  for (const key of storageKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const rawLen = raw.length;
      const rawPrefix = raw.slice(0, 48);
      const rawSuffix = raw.slice(-48);
      let cached = parsedStorageTsIndexCache.get(key);
      if (!cached || cached.rawLen !== rawLen || cached.rawPrefix !== rawPrefix || cached.rawSuffix !== rawSuffix) {
        const arr = JSON.parse(raw);
        const byId = new Map<string, number>();
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (!item || typeof item !== 'object') continue;
            const itemId = String(item.id || '').trim().toLowerCase();
            if (!itemId) continue;
            const ts = extractRecordUpdatedTs(item);
            if (ts > (byId.get(itemId) || 0)) {
              byId.set(itemId, ts);
            }
          }
        }
        cached = { rawLen, rawPrefix, rawSuffix, byId };
        parsedStorageTsIndexCache.set(key, cached);
      }
      const hitTs = cached.byId.get(normId) || 0;
      if (hitTs > maxTs) maxTs = hitTs;
    } catch {}
  }
  if (maxTs > memTs) {
    entityLatestTsMemory.set(normId, maxTs);
    if (entityLatestTsMemory.size > 4000) {
      const firstKey = entityLatestTsMemory.keys().next().value;
      if (firstKey) entityLatestTsMemory.delete(firstKey);
    }
  }
  return maxTs;
}

function resolveNowTimestamp(existingTs?: any): { nowTs: number; nowIso: string } {
  const numericExisting =
    typeof existingTs === 'number' && Number.isFinite(existingTs) && existingTs > 1_000_000_000_000
      ? existingTs
      : extractRecordUpdatedTs(existingTs);
  // Strictly monotonic: defeats device vs server clock skew (e.g. future timestamps stored in DB)
  const numeric = numericExisting > 0 ? Math.max(numericExisting + 1000, Date.now()) : Date.now();
  return {
    nowTs: numeric,
    nowIso: new Date(numeric).toISOString(),
  };
}

const EXPRESS_SYNC_KEY_BY_COL: Record<string, string> = {
  applications: 'applications',
  quickRequests: 'quickRequests',
  quick_requests: 'quickRequests',
  users: 'users',
  schools: 'schools',
  directors: 'directors',
  dme_staff: 'dmeStaff',
  staff: 'staff',
  teachers: 'teachers',
  students: 'students',
  efectividade: 'efectividade',
  declaracao_servico: 'declaracaoServico',
  grades: 'miniPautas',
  announcements: 'announcements',
  rooms: 'rooms',
  turmas: 'turmas',
  classes: 'classes',
  chatMessages: 'chatMessages',
  chat_messages: 'chatMessages',
  guias_ferias: 'guiasFerias',
  guias_colocacao: 'guiasColocacao',
  fichas_avaliacao: 'fichasAvaliacao',
  cadastro_docente: 'cadastroDocente',
};

function canUseExpressFetch(): boolean {
  if (!isExpressApiAvailable()) return false;
  if (typeof window === 'undefined' && typeof globalThis.fetch === 'function') {
    const fnStr = String(globalThis.fetch);
    if (fnStr.includes('[native code]')) return false;
  }
  return typeof fetch === 'function';
}

async function postJsonToExpressApi(url: string, body: Record<string, any>): Promise<CloudWriteResult> {
  if (!canUseExpressFetch()) {
    console.warn('[SIGRE CloudWrite] Serviços de sincronização indisponíveis para:', url);
    return {
      ok: false,
      error: 'Não foi possível ligar ao servidor central agora — os seus dados locais continuam protegidos.',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('express-write-timeout'), 15_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SIGRE-Client-Request': 'sigre-quessua-2026',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const validApi = checkExpressApiResponse(res);
    const json = await res.json().catch(() => null);
    if (!validApi || !res.ok || (json && json.success === false)) {
      return {
        ok: false,
        error: json?.error || `Falha ao gravar no servidor local (HTTP ${res.status}).`,
      };
    }
    return { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Erro de comunicação com o servidor local.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function persistEntityToExpressApi(
  colName: string,
  docId: string,
  payload: Record<string, any>
): Promise<CloudWriteResult> {
  const cleanPayload: Record<string, any> = cleanObject({ ...payload, id: payload.id || docId });
  let url = '/api/network/sync';
  let body: Record<string, any>;

  if (colName === SCHOOLS_COL) {
    url = '/api/network/schools';
    body = { school: { ...cleanPayload, _explicitUpdate: true } };
  } else if (colName === ROOMS_COL) {
    url = '/api/structure/rooms';
    body = {
      room: {
        ...cleanPayload,
        nome: cleanPayload.nome || cleanPayload.name || cleanPayload.roomName || cleanPayload.roomNumber || docId,
        numero: cleanPayload.numero || cleanPayload.roomNumber || cleanPayload.name || docId,
      },
    };
  } else if (colName === 'turmas') {
    url = '/api/structure/turmas';
    body = {
      turma: {
        ...cleanPayload,
        classe: cleanPayload.classe || cleanPayload.gradeLevel || cleanPayload.name || '1ª Classe',
        designacao: cleanPayload.designacao || cleanPayload.nome || cleanPayload.name || docId,
      },
    };
  } else if (colName === EFECTIVIDADE_COL) {
    url = '/api/efectividade';
    body = { record: cleanPayload };
  } else if (colName === DECLARACAO_SERVICO_COL) {
    url = '/api/declaracao-servico';
    body = { record: cleanPayload };
  } else if (colName === STAFF_COL) {
    url = '/api/staff';
    body = { record: cleanPayload };
  } else if (colName === ATTENDANCE_COL) {
    const syncKey = cleanPayload.attendanceKind === 'teacher' ? 'teacherAttendance' : 'studentAttendance';
    body = { [syncKey]: [cleanPayload], preferIncoming: true, syncImmediate: true };
  } else {
    const syncKey = EXPRESS_SYNC_KEY_BY_COL[colName];
    if (!syncKey) {
      return { ok: false, error: `Coleção "${colName}" não suportada no servidor local.` };
    }
    body = { [syncKey]: [cleanPayload], preferIncoming: true, syncImmediate: true };
  }

  const res = await postJsonToExpressApi(url, body);
  if (res.ok) {
    markEntityCloudSynced(colName, docId);
    return { ok: true, id: docId };
  }
  return res;
}

async function persistBatchToExpressApi(
  colName: string,
  entries: Array<{ id: string; data: Record<string, any> }>
): Promise<{ ok: boolean; count: number; error?: string }> {
  if (!Array.isArray(entries) || entries.length === 0) return { ok: true, count: 0 };
  const items: Array<Record<string, any>> = entries.map((e) => cleanObject({ ...e.data, id: e.data.id || e.id }));
  let res: CloudWriteResult;
  if (colName === STAFF_COL) {
    res = await postJsonToExpressApi('/api/staff', { records: items });
  } else if (colName === ATTENDANCE_COL) {
    const studentItems = items.filter((i) => i.attendanceKind !== 'teacher');
    const teacherItems = items.filter((i) => i.attendanceKind === 'teacher');
    res = await postJsonToExpressApi('/api/network/sync', {
      ...(studentItems.length > 0 ? { studentAttendance: studentItems } : {}),
      ...(teacherItems.length > 0 ? { teacherAttendance: teacherItems } : {}),
      preferIncoming: true,
      syncImmediate: true,
    });
  } else {
    const syncKey = EXPRESS_SYNC_KEY_BY_COL[colName];
    if (!syncKey) {
      return { ok: false, count: 0, error: `Coleção "${colName}" não suportada em lote no servidor local.` };
    }
    res = await postJsonToExpressApi('/api/network/sync', { [syncKey]: items, preferIncoming: true, syncImmediate: true });
  }
  if (!res.ok) {
    return { ok: false, count: 0, error: res.error };
  }
  entries.forEach((e) => markEntityCloudSynced(colName, e.id));
  return { ok: true, count: items.length };
}

async function deleteEntityFromExpressApi(colName: string, docId: string): Promise<CloudWriteResult> {
  if (!canUseExpressFetch()) {
    return { ok: false, error: 'Servidor local Express indisponível.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('express-delete-timeout'), 12_000);
  try {
    const headers = await buildSigreAuthHeaders();
    const res = await fetch(`/api/network/entity/${encodeURIComponent(colName)}/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
      headers,
      signal: controller.signal,
    });
    const validApi = checkExpressApiResponse(res);
    const json = await res.json().catch(() => null);
    if (!validApi || !res.ok || (json && json.success === false)) {
      return { ok: false, error: json?.error || `Erro HTTP ${res.status} ao eliminar no servidor.` };
    }
    return { ok: true, id: docId };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro de rede ao eliminar no servidor.' };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCollectionFromExpressApi<T = any>(colName: string): Promise<T[]> {
  if (!canUseExpressFetch()) return [];
  const stateKey = EXPRESS_SYNC_KEY_BY_COL[colName];
  if (!stateKey) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('express-read-timeout'), 10_000);
  try {
    const res = await fetch(`/api/network/state?collections=${encodeURIComponent(stateKey)}`, {
      headers: {
        Accept: 'application/json',
        'X-SIGRE-Client-Request': 'sigre-quessua-2026',
      },
      signal: controller.signal,
    });
    if (!checkExpressApiResponse(res) || !res.ok) return [];
    const data = await res.json().catch(() => null);
    const raw = data?.[stateKey];
    if (!Array.isArray(raw)) return [];
    return raw.filter((item: any) => {
      if (!item || isBannedSchoolOrEntity(item)) return false;
      const itemId = String(item.id || item.userId || item.email || '').trim();
      if (itemId && isEntityTombstoned(colName, itemId)) return false;
      return true;
    }) as T[];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// 0. QUOTA-SHIELD ENGINE (TTL READ CACHE, WRITE FINGERPRINTING & SERVER COUNTS)
// Reduz em até ~90% o consumo de leituras, escritas e updates em tempo real
// ============================================================================

const firestoreReadTtlCache = new Map<string, { value: any; expiresAt: number }>();
const firestoreInFlightReads = new Map<string, Promise<any>>();
const lastWrittenDocFingerprint = new Map<string, string>();
const SESSION_COUNT_CACHE_PREFIX = 'sigre_fs_cnt_v1::';
const DEFAULT_COLLECTION_CACHE_TTL_MS = 180_000; // 3 min (invalidado imediatamente após escrita local)
const LONG_COLLECTION_CACHE_TTL_MS = 600_000; // 10 min (escolas, tombstones, catálogos)
const COUNT_CACHE_TTL_MS = 300_000; // 5 min (contadores agregados leves)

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
    hydratedCollectionAt.clear();
    lastStatsServerRefreshAt = 0;
    // Preserva L1/IndexedDB durante a sessão activa (nunca faz os dados desaparecerem em uso normal)
    return;
  }
  const resolvedTbl = resolveSupabaseTable(colPrefix);
  // Preserva o último snapshot local/IndexedDB para arranque instantâneo e força apenas delta incremental
  notifySyncReceiptRealtimeEvent(resolvedTbl, { appliedLocally: false });
  lastStatsServerRefreshAt = 0;
  const needle = `${colPrefix}::`;
  for (const k of Array.from(hydratedCollectionAt.keys())) {
    if (k.startsWith(needle) || k === colPrefix) {
      hydratedCollectionAt.delete(k);
    }
  }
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
  hydratedCollectionAt.clear();
  lastStatsServerRefreshAt = 0;
  lastWrittenDocFingerprint.clear();
  clearAllSwrCache();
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

/**
 * Leitura inteligente de colecções (Local-First + Recibo + Delta Incremental):
 * 1. Se o recibo estiver fresco (dentro do TTL e sem invalidação remota), devolve L1/IDB em 0–1ms (0 pedidos à BD).
 * 2. Se já existir cache local + cursor `updated_at`, pede APENAS os registos alterados (`updated_at > cursor`).
 * 3. Caso contrário (arranque frio ou `fromServer: true`), executa o `fetcher` completo e persiste em L1/L2 + recibo.
 */
async function cachedSupabaseCollectionRead<T extends Record<string, any>>(
  colName: string,
  cacheKeyParams: Record<string, any>,
  fetcher: () => Promise<T[]>,
  options?: {
    fromServer?: boolean;
    filters?: SupabaseFilter[];
    maxItems?: number;
    sortFn?: (a: T, b: T) => number;
  }
): Promise<T[]> {
  const table = resolveSupabaseTable(colName);
  const swrKey = buildSwrKey(table, cacheKeyParams);
  const receipt = getSyncReceipt(table, swrKey);

  let localItems: T[] | null = null;
  if (!options?.fromServer) {
    const l1 = getSwrSync<T[]>(swrKey);
    if (Array.isArray(l1)) {
      localItems = l1;
    } else {
      const idb = await getSwrCache<T[]>(swrKey);
      if (Array.isArray(idb)) {
        localItems = idb;
      }
    }

    if (localItems && isSyncReceiptFresh(table, swrKey)) {
      const shieldedLocal = applyLocalWriteShieldToList(table, localItems);
      return options?.sortFn ? [...shieldedLocal].sort(options.sortFn) : shieldedLocal;
    }

    if (localItems && localItems.length > 0 && receipt?.cursorUpdatedAt) {
      const deltaRes = await fetchIncrementalRowsSince<T>(table, receipt.cursorUpdatedAt, {
        filters: options?.filters,
        limit: 200,
      });
      if (deltaRes.ok) {
        let merged = [...localItems];
        if (deltaRes.items.length > 0) {
          const byId = new Map<string, number>();
          merged.forEach((it, idx) => {
            const id = String((it as any)?.id || '').trim();
            if (id) byId.set(id, idx);
          });
          for (const incoming of deltaRes.items) {
            const id = String((incoming as any)?.id || '').trim();
            if (!id) continue;
            const existingIdx = byId.get(id);
            if ((incoming as any)?.deleted_at || (incoming as any)?.deletedAt) {
              if (existingIdx !== undefined) merged[existingIdx] = null as any;
              continue;
            }
            if (existingIdx !== undefined) {
              merged[existingIdx] = incoming;
            } else {
              merged.unshift(incoming);
              byId.set(id, 0);
            }
          }
          merged = merged.filter(Boolean);
        }
        merged = applyLocalWriteShieldToList(table, merged);
        if (options?.maxItems && merged.length > options.maxItems) {
          merged = merged.slice(0, options.maxItems);
        }
        if (options?.sortFn) {
          merged.sort(options.sortFn);
        }
        const nextCursor =
          deltaRes.maxUpdatedAtIso ||
          extractMaxUpdatedAtIso(merged) ||
          receipt.cursorUpdatedAt;
        if (merged.length > 0) {
          void setSwrCache(table, swrKey, merged);
          recordSyncReceipt(table, {
            scopeId: swrKey,
            cursorUpdatedAt: nextCursor,
            etag: computeCollectionReceiptEtag(merged, nextCursor),
            count: merged.length,
          });
        }
        return merged;
      }
      // Se o delta falhou por erro transitório de rede, preserva os dados locais!
      const shieldedFallback = applyLocalWriteShieldToList(table, localItems);
      return options?.sortFn ? [...shieldedFallback].sort(options.sortFn) : shieldedFallback;
    }
  }

  const fresh = await fetcher();
  const safeList = applyLocalWriteShieldToList(table, Array.isArray(fresh) ? fresh : []);
  // Zero-Wipe Guard: nunca substituir cache local não-vazio por [] numa leitura transitória/vazia
  if (safeList.length === 0 && localItems && localItems.length > 0) {
    const shieldedLocal = applyLocalWriteShieldToList(table, localItems);
    return options?.sortFn ? [...shieldedLocal].sort(options.sortFn) : shieldedLocal;
  }
  if (safeList.length > 0) {
    const serverCursorIso = extractMaxUpdatedAtIso(safeList);
    void setSwrCache(table, swrKey, safeList);
    recordSyncReceipt(table, {
      scopeId: swrKey,
      ...(serverCursorIso ? { cursorUpdatedAt: serverCursorIso } : {}),
      etag: computeCollectionReceiptEtag(safeList, serverCursorIso || ''),
      count: safeList.length,
    });
    return options?.sortFn ? [...safeList].sort(options.sortFn) : safeList;
  }
  return safeList;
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
  const memKey = `${STATS_COL}::${DASHBOARD_STATS_DOC_ID}`;
  const cached = firestoreReadTtlCache.get(memKey);
  if (cached && cached.expiresAt > Date.now() && cached.value) {
    return cached.value as DashboardStats;
  }

  // Recibo Classe 1 no localStorage + snapshot no IndexedDB (0 requests no F5 dentro do TTL)
  const swrStatsKey = buildSwrKey(STATS_COL, { doc: DASHBOARD_STATS_DOC_ID });
  if (isSyncReceiptFresh(STATS_COL, DASHBOARD_STATS_DOC_ID)) {
    const idbStats = await getSwrCache<DashboardStats>(swrStatsKey, getTableSyncPolicy(STATS_COL).ttlMs);
    if (idbStats) {
      firestoreReadTtlCache.set(memKey, {
        value: idbStats,
        expiresAt: Date.now() + 60_000,
      });
      return idbStats;
    }
  }

  if (isSupabaseConfigured()) {
    const rpcCounts = await supabaseFetchBadgeCounts();
    if (rpcCounts) {
      const nowIso = new Date().toISOString();
      const prevStats = readCachedDashboardStatsSync();
      const authActive = hasActiveSupabaseAuthSession();
      const jwtEnforced = isSupabaseFirebaseJwtEnabled();
      const pickRpcCount = (incoming: number, prevVal?: number): number => {
        if (!authActive && jwtEnforced && typeof prevVal === 'number' && incoming < prevVal) {
          return prevVal;
        }
        if (incoming === 0 && typeof prevVal === 'number' && prevVal > 0 && (!authActive || jwtEnforced)) {
          return prevVal;
        }
        return incoming;
      };
      const rpcStats: DashboardStats = {
        totalSchools: pickRpcCount(rpcCounts.escolas, prevStats?.totalSchools),
        totalDirectors: pickRpcCount(rpcCounts.directores, prevStats?.totalDirectors),
        totalTeachers: pickRpcCount(rpcCounts.professores, prevStats?.totalTeachers),
        totalStudents: pickRpcCount(rpcCounts.alunos, prevStats?.totalStudents),
        totalStaff: prevStats?.totalStaff ?? 0,
        totalUsers: prevStats?.totalUsers ?? 0,
        totalApplications: Math.max(prevStats?.totalApplications ?? 0, rpcCounts.homologacoes_pendentes),
        pendingApplications: pickRpcCount(rpcCounts.homologacoes_pendentes, prevStats?.pendingApplications),
        approvedApplications: prevStats?.approvedApplications ?? 0,
        rejectedApplications: prevStats?.rejectedApplications ?? 0,
        totalQuickRequests: Math.max(prevStats?.totalQuickRequests ?? 0, rpcCounts.servicos_pendentes),
        pendingQuickRequests: pickRpcCount(rpcCounts.servicos_pendentes, prevStats?.pendingQuickRequests),
        totalEfectividade: prevStats?.totalEfectividade ?? 0,
        totalDeclaracaoServico: prevStats?.totalDeclaracaoServico ?? 0,
        updatedAt: nowIso,
      };
      firestoreReadTtlCache.set(memKey, {
        value: rpcStats,
        expiresAt: Date.now() + 60_000,
      });
      writeCachedDashboardStatsSync(rpcStats);
      void setSwrCache(STATS_COL, swrStatsKey, rpcStats);
      recordSyncReceipt(STATS_COL, {
        scopeId: DASHBOARD_STATS_DOC_ID,
        cursorUpdatedAt: nowIso,
        count: rpcStats.totalSchools + rpcStats.totalTeachers + rpcStats.totalStudents,
      });
      return rpcStats;
    }
    const docStats = await supabaseGetDoc<DashboardStats>(STATS_COL, DASHBOARD_STATS_DOC_ID);
    if (docStats) {
      void setSwrCache(STATS_COL, swrStatsKey, docStats);
      recordSyncReceipt(STATS_COL, {
        scopeId: DASHBOARD_STATS_DOC_ID,
        cursorUpdatedAt: docStats.updatedAt || new Date().toISOString(),
      });
    }
    return docStats;
  }
  return null;
}

export function subscribeToDashboardStats(
  onUpdate: (stats: DashboardStats) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeSingleDoc<DashboardStats>(STATS_COL, DASHBOARD_STATS_DOC_ID, onUpdate, onError);
  }
  return () => {};
}

// Coalesce rapid incrementDashboardStats deltas over 4s into a single Firestore write
let pendingStatsDeltas: Record<string, number> = {};
let pendingStatsFlushTimer: ReturnType<typeof setTimeout> | null = null;
const STATS_FLUSH_DEBOUNCE_MS = 500;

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
  return;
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
  options?: { forceServer?: boolean; estimated?: boolean; returnNegativeOnError?: boolean }
): Promise<number> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionCount(colName, filters, {
      estimated: options?.estimated,
      returnNegativeOnError: options?.returnNegativeOnError,
    });
  }
  return options?.returnNegativeOnError ? -1 : 0;
}

/**
 * Contagens estatísticas por escola usando exclusivamente getCountFromServer()
 * com cache de 10 minutos (1 unidade de leitura por 1.000 registos em vez de descarregar toda a coleção).
 */
export async function fetchSchoolCountsFromServer(schoolId: string): Promise<SchoolServerCounts | null> {
  const cleanId = String(schoolId || '').trim();
  if (!cleanId) return null;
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

const DASHBOARD_STATS_CACHE_KEY = 'sigre_dashboard_stats_cache_v1';

export function readCachedDashboardStatsSync(): DashboardStats | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DASHBOARD_STATS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardStats;
    if (parsed && typeof parsed === 'object' && typeof parsed.totalSchools === 'number') {
      return parsed;
    }
  } catch {}
  return null;
}

function writeCachedDashboardStatsSync(stats: DashboardStats): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DASHBOARD_STATS_CACHE_KEY, JSON.stringify(stats));
  } catch {}
}

let lastStatsServerRefreshAt = 0;
let lastSecondaryStatsFetchAt = 0;
let refreshStatsInFlight: Promise<DashboardStats | null> | null = null;
const MIN_FORCE_STATS_REFRESH_MS = 15_000;
const MIN_SECONDARY_STATS_REFRESH_MS = 5 * 60_000;

export async function refreshDashboardStatsFromServerCounts(force: boolean = false): Promise<DashboardStats | null> {
  const now = Date.now();
  const memEntry = firestoreReadTtlCache.get(`${STATS_COL}::${DASHBOARD_STATS_DOC_ID}`);
  const localStats = (memEntry?.value as DashboardStats | undefined) || readCachedDashboardStatsSync() || undefined;
  const swrStatsKey = buildSwrKey(STATS_COL, { doc: DASHBOARD_STATS_DOC_ID });

  if (!force && localStats && isSyncReceiptFresh(STATS_COL, DASHBOARD_STATS_DOC_ID, COUNT_CACHE_TTL_MS)) {
    if (!memEntry) {
      firestoreReadTtlCache.set(`${STATS_COL}::${DASHBOARD_STATS_DOC_ID}`, {
        value: localStats,
        expiresAt: now + COUNT_CACHE_TTL_MS,
      });
    }
    return localStats;
  }
  if (!force && now - lastStatsServerRefreshAt < COUNT_CACHE_TTL_MS && localStats) {
    return localStats;
  }
  if (force && now - lastStatsServerRefreshAt < MIN_FORCE_STATS_REFRESH_MS && localStats) {
    return localStats;
  }
  if (refreshStatsInFlight) {
    return refreshStatsInFlight;
  }
  refreshStatsInFlight = (async (): Promise<DashboardStats | null> => {
  try {
    lastStatsServerRefreshAt = Date.now();
    const estOpts = force
      ? { forceServer: true, returnNegativeOnError: true }
      : { estimated: true, returnNegativeOnError: true };
    const rpcCounts = isSupabaseConfigured() ? await supabaseFetchBadgeCounts(force) : null;
    const prevCached = localStats;

    const authActiveForStats = hasActiveSupabaseAuthSession();
    const jwtEnforcedForStats = isSupabaseFirebaseJwtEnabled();
    const resolveSafeCount = (incoming: number, prevVal?: number): number => {
      if (incoming < 0) return typeof prevVal === 'number' && prevVal >= 0 ? prevVal : 0;
      // Sem sessão Firebase activa em modo JWT, nunca deixar contagem anónima/RLS reduzir os totais em cache
      if (!authActiveForStats && jwtEnforcedForStats && typeof prevVal === 'number' && incoming < prevVal) {
        return prevVal;
      }
      // Em modo `estimated` ou perante 0 transitório sem confirmação explícita de limpeza, preservar valor anterior válido
      if (incoming === 0 && typeof prevVal === 'number' && prevVal > 0 && (!force || !authActiveForStats)) {
        return prevVal;
      }
      return incoming;
    };

    // Só refaz as 8 consultas secundárias HEAD count=exact quando não há cache ou após >= 60s
    const shouldFetchSecondary =
      !prevCached ||
      (force && Date.now() - lastSecondaryStatsFetchAt >= MIN_SECONDARY_STATS_REFRESH_MS);
    if (shouldFetchSecondary) {
      lastSecondaryStatsFetchAt = Date.now();
    }
    const [
      rawTotalStaff,
      rawTotalUsers,
      rawTotalApplications,
      rawApprovedApplications,
      rawRejectedApplications,
      rawTotalQuickRequests,
      rawTotalEfectividade,
      rawTotalDeclaracaoServico,
    ] = shouldFetchSecondary
      ? await Promise.all([
          fetchCollectionCount(STAFF_COL, undefined, estOpts),
          fetchCollectionCount(USERS_COL, undefined, estOpts),
          fetchCollectionCount(APPLICATIONS_COL, undefined, estOpts),
          fetchCollectionCount(APPLICATIONS_COL, [{ field: 'status', op: 'in', value: ['aprovado', 'homologado'] }], estOpts),
          fetchCollectionCount(APPLICATIONS_COL, [{ field: 'status', op: 'in', value: ['rejeitado', 'indeferido'] }], estOpts),
          fetchCollectionCount(QUICK_REQUESTS_COL, undefined, estOpts),
          fetchCollectionCount(EFECTIVIDADE_COL, undefined, estOpts),
          fetchCollectionCount(DECLARACAO_SERVICO_COL, undefined, estOpts),
        ])
      : [
          prevCached.totalStaff,
          prevCached.totalUsers,
          prevCached.totalApplications,
          prevCached.approvedApplications,
          prevCached.rejectedApplications,
          prevCached.totalQuickRequests,
          prevCached.totalEfectividade,
          prevCached.totalDeclaracaoServico,
        ];

    const [
      rawTotalSchools,
      rawTotalTeachers,
      rawTotalStudents,
      rawTotalDirectors,
      rawPendingApplications,
      rawPendingQuickRequests,
    ] = rpcCounts
      ? [
          rpcCounts.escolas,
          rpcCounts.professores,
          rpcCounts.alunos,
          rpcCounts.directores,
          rpcCounts.homologacoes_pendentes,
          rpcCounts.servicos_pendentes,
        ]
      : await Promise.all([
          fetchCollectionCount(SCHOOLS_COL, undefined, estOpts),
          fetchCollectionCount(TEACHERS_COL, undefined, estOpts),
          fetchCollectionCount(STUDENTS_COL, undefined, estOpts),
          fetchCollectionCount(DIRECTORS_COL, undefined, estOpts),
          fetchCollectionCount(APPLICATIONS_COL, [{ field: 'status', value: 'pendente' }], estOpts),
          fetchCollectionCount(
            QUICK_REQUESTS_COL,
            [{ field: 'status', op: 'in', value: [...ACTIVE_QUICK_REQUEST_STATUSES] }],
            estOpts
          ),
        ]);

    const payload: DashboardStats = {
      totalSchools: resolveSafeCount(rawTotalSchools, prevCached?.totalSchools),
      totalTeachers: resolveSafeCount(rawTotalTeachers, prevCached?.totalTeachers),
      totalStudents: resolveSafeCount(rawTotalStudents, prevCached?.totalStudents),
      totalDirectors: resolveSafeCount(rawTotalDirectors, prevCached?.totalDirectors),
      totalStaff: resolveSafeCount(rawTotalStaff, prevCached?.totalStaff),
      totalUsers: resolveSafeCount(rawTotalUsers, prevCached?.totalUsers),
      totalApplications: resolveSafeCount(rawTotalApplications, prevCached?.totalApplications),
      pendingApplications: resolveSafeCount(rawPendingApplications, prevCached?.pendingApplications),
      approvedApplications: resolveSafeCount(rawApprovedApplications, prevCached?.approvedApplications),
      rejectedApplications: resolveSafeCount(rawRejectedApplications, prevCached?.rejectedApplications),
      totalQuickRequests: resolveSafeCount(rawTotalQuickRequests, prevCached?.totalQuickRequests),
      pendingQuickRequests: resolveSafeCount(rawPendingQuickRequests, prevCached?.pendingQuickRequests),
      totalEfectividade: resolveSafeCount(rawTotalEfectividade, prevCached?.totalEfectividade),
      totalDeclaracaoServico: resolveSafeCount(rawTotalDeclaracaoServico, prevCached?.totalDeclaracaoServico),
      updatedAt: new Date().toISOString(),
    };

    // Mantemos os contadores exatos em cache em memória, localStorage, SWR/IDB e recibo leve
    // sem gerar escrita redundante na tabela auxiliar `stats/dashboard` a cada leitura.
    firestoreReadTtlCache.set(`${STATS_COL}::${DASHBOARD_STATS_DOC_ID}`, {
      value: payload,
      expiresAt: Date.now() + COUNT_CACHE_TTL_MS,
    });
    writeCachedDashboardStatsSync(payload);
    void setSwrCache(STATS_COL, swrStatsKey, payload);
    recordSyncReceipt(STATS_COL, {
      scopeId: DASHBOARD_STATS_DOC_ID,
      cursorUpdatedAt: payload.updatedAt,
      count: payload.totalSchools + payload.totalTeachers + payload.totalStudents,
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-dashboard-stats-updated', { detail: payload }));
    }
    return payload;
  } catch (err) {
    logFirestorePermissionOrQuotaError(err, OperationType.GET, `${STATS_COL}/${DASHBOARD_STATS_DOC_ID}`);
    return null;
  }
  })();
  try {
    return await refreshStatsInFlight;
  } finally {
    refreshStatsInFlight = null;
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
  if (!isSupabaseConfigured()) {
    return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
  }
  const pageSize = Math.min(Math.max(options?.pageSize ?? PAGINATION_PAGE_SIZE, 1), 500);
  const res = await supabaseFetchCollectionPage<T>(colName, {
    pageSize,
    cursor: options?.cursor ?? null,
    orderField: options?.orderField,
    orderDirection: options?.orderDirection || 'desc',
  });
  return {
    items: res.items,
    lastDoc: res.lastDoc as any,
    hasMore: res.hasMore,
    ok: res.ok,
    quotaExhausted: false,
  };
}

/**
 * Full Supabase paginated reader backed by `fetchAllRows` (.range(from, to) in 1,000-row blocks).
 * Zero Firestore reads are ever executed.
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
  if (!isSupabaseConfigured()) return [];
  return fetchAllRows<T>(colName, {
    pageSize: Math.min(Math.max(options?.pageSize ?? 1000, 1), 1000),
    maxItems: options?.maxItems,
    orderField: options?.orderField,
    orderDirection: options?.orderDirection || 'desc',
  });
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
    .replace(/\s+/g, '_')
    .replace(/[\/\\?#%$[\]]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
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
let cachedTombstonesRaw: string | null | undefined = undefined;
let cachedTombstonesSet: Set<string> = new Set();

export function getEntityTombstones(): Set<string> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(DELETED_ENTITIES_KEY);
    if (raw === cachedTombstonesRaw) {
      return cachedTombstonesSet;
    }
    if (!raw) {
      cachedTombstonesRaw = raw;
      cachedTombstonesSet = new Set();
      return cachedTombstonesSet;
    }
    const parsed = JSON.parse(raw);
    const nextSet = new Set(
      (Array.isArray(parsed) ? parsed : []).filter(
        (k: any) => typeof k === 'string' && !k.toLowerCase().includes('socienciadaeduca2018')
      )
    );
    cachedTombstonesRaw = raw;
    cachedTombstonesSet = nextSet;
    return cachedTombstonesSet;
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
    const set = new Set(getEntityTombstones());
    const altKey = `${col}:${rawClean}`;
    if (!set.has(tombKey) || !set.has(altKey)) {
      set.add(tombKey);
      set.add(altKey);
      const serialized = JSON.stringify(Array.from(set));
      localStorage.setItem(DELETED_ENTITIES_KEY, serialized);
      cachedTombstonesRaw = serialized;
      cachedTombstonesSet = set;
    }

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
      }
      if (isExpressApiAvailable()) {
        void buildSigreAuthHeaders()
          .then((headers) =>
            fetch(`/api/network/entity/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              headers,
            })
          )
          .catch(() => {});
      }
    }
  } catch {}
}

export function removeEntityTombstone(col: string, id: string): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined' || !id) return;
  try {
    const set = new Set(getEntityTombstones());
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
      const serialized = JSON.stringify(Array.from(set));
      localStorage.setItem(DELETED_ENTITIES_KEY, serialized);
      cachedTombstonesRaw = serialized;
      cachedTombstonesSet = set;
    }
    if (removed && isSupabaseConfigured()) {
      const candidateDocIds = new Set(
        [sanitizeDocId(`${col}::${cleanId}`), sanitizeDocId(`${col}:${rawClean}`)].filter(Boolean)
      );
      candidateDocIds.forEach((tombDocId) => {
        supabaseDeleteDoc(TOMBSTONES_COL, tombDocId, { recordTombstone: false }).catch(() => {});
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

    const rawStatus = String(app.status || '').toLowerCase();
    const safeStatus: string =
      rawStatus === 'rejeitado' || rawStatus === 'indeferido'
        ? rawStatus
        : rawStatus === 'homologado'
        ? 'homologado'
        : rawStatus === 'aprovado' || Boolean(app.approvedAt)
        ? 'aprovado'
        : rawStatus === 'indefinido'
        ? 'indefinido'
        : rawStatus === 'em_analise'
        ? 'em_analise'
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
      ...(safeStatus === 'rejeitado' || safeStatus === 'indeferido' ? { approvedAt: '' } : {}),
      ...(safeStatus === 'aprovado' || safeStatus === 'homologado' ? { rejectionReason: '' } : {}),
      updatedAt: nowIso,
      _updatedAt: nowTs,
    };
    if (cleanEmail) {
      rawPayload.email = cleanEmail;
    } else {
      delete rawPayload.email;
    }
    Object.keys(rawPayload).forEach((k) => {
      if (rawPayload[k] === null || rawPayload[k] === undefined) {
        delete rawPayload[k];
      }
    });

    const cleaned = cleanObject(rawPayload);
    if (isSupabaseConfigured()) {
      // Gravação directa e enxuta: sem GET prévio nem consultas bloqueantes
      await awaitCloudWrite(strictSupabaseSetDoc(APPLICATIONS_COL, docId, cleaned, false));
      markEntityCloudSynced(APPLICATIONS_COL, docId);
      void mirrorApplicationToHomologacoes(docId, cleaned).catch(() => {});
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(APPLICATIONS_COL, docId, cleaned).catch(() => {});
      }
      return true;
    }

    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(APPLICATIONS_COL, docId, cleaned);
      if (!expressRes.ok) {
        notifyCloudWriteError(APPLICATIONS_COL, expressRes.error || 'Erro ao gravar candidatura/homologação no servidor.');
        return false;
      }
      return true;
    }

    notifyCloudWriteError(APPLICATIONS_COL, 'Supabase não configurado ao gravar candidatura/homologação.');
    return false;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, APPLICATIONS_COL);
    notifyCloudWriteError(APPLICATIONS_COL, formatCloudWriteError(error, 'Erro ao gravar candidatura/homologação no Supabase.'));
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
  status?: 'pendente' | 'indefinido' | 'aprovado' | 'rejeitado' | 'todos';
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<FirestorePageResult<PendingApplication>> {
  const status = options?.status || 'pendente';
  if (isSupabaseConfigured()) {
    const filters: SupabaseFilter[] =
      status === 'aprovado'
        ? [{ field: 'status', op: 'in', value: ['aprovado', 'homologado'] }]
        : status === 'rejeitado'
        ? [{ field: 'status', op: 'in', value: ['rejeitado', 'indeferido'] }]
        : status === 'indefinido'
        ? [{ field: 'status', op: 'in', value: ['indefinido', 'em_analise'] }]
        : status !== 'todos'
        ? [{ field: 'status', value: status }]
        : [];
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
  if (isExpressApiAvailable()) {
    const allApps = await fetchCollectionFromExpressApi<PendingApplication>(APPLICATIONS_COL);
    const filtered = status === 'todos' ? allApps : allApps.filter((a) => String(a?.status || '').toLowerCase() === status);
    return { items: filtered, lastDoc: null, hasMore: false, ok: true, quotaExhausted: false };
  }
  return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
}

export async function fetchApplicationsFromFirestoreWithStatus(
  statusFilter: 'pendente' | 'aprovado' | 'rejeitado' | 'todos' = 'pendente',
  maxItems: number = 500,
  options?: { fromServer?: boolean }
): Promise<FirestoreApplicationsFetchResult> {
  const safeMax = Math.max(maxItems, 50);
  try {
    if (isSupabaseConfigured()) {
      const filters: SupabaseFilter[] | undefined =
        statusFilter === 'aprovado'
          ? [{ field: 'status', op: 'in', value: ['aprovado', 'homologado'] }]
          : statusFilter === 'rejeitado'
          ? [{ field: 'status', op: 'in', value: ['rejeitado', 'indeferido'] }]
          : statusFilter !== 'todos'
          ? [{ field: 'status', value: statusFilter }]
          : undefined;
      const items = await cachedSupabaseCollectionRead<PendingApplication>(
        APPLICATIONS_COL,
        { statusFilter, maxItems: safeMax, orderField: 'updatedAt', orderDirection: 'desc' },
        () =>
          supabaseFetchCollectionPaginated<PendingApplication>(APPLICATIONS_COL, {
            pageSize: 100,
            maxItems: safeMax,
            filters,
            orderField: 'updatedAt',
            orderDirection: 'desc',
          }),
        { fromServer: options?.fromServer, filters, maxItems: safeMax }
      );
      return { apps: items, ok: true, quotaExhausted: false, lastDoc: null, hasMore: false };
    }
    if (isExpressApiAvailable()) {
      const allApps = await fetchCollectionFromExpressApi<PendingApplication>(APPLICATIONS_COL);
      const filtered =
        statusFilter === 'aprovado'
          ? allApps.filter((a) => ['aprovado', 'homologado'].includes(String(a?.status || '').toLowerCase()))
          : statusFilter === 'rejeitado'
          ? allApps.filter((a) => ['rejeitado', 'indeferido'].includes(String(a?.status || '').toLowerCase()))
          : statusFilter !== 'todos'
          ? allApps.filter((a) => String(a?.status || '').toLowerCase() === statusFilter)
          : allApps;
      return { apps: filtered.slice(0, safeMax), ok: true, quotaExhausted: false, lastDoc: null, hasMore: false };
    }
    return { apps: [], ok: false, quotaExhausted: false };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.LIST, APPLICATIONS_COL);
    return { apps: [], ok: false, quotaExhausted: false };
  }
}

export async function fetchApplicationsFromFirestore(maxItems: number = 300): Promise<PendingApplication[]> {
  if (isSupabaseConfigured()) {
    const filters: SupabaseFilter[] = [{ field: 'status', value: 'pendente' }];
    return cachedSupabaseCollectionRead<PendingApplication>(
      APPLICATIONS_COL,
      { statusFilter: 'pendente', maxItems, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<PendingApplication>(APPLICATIONS_COL, {
          pageSize: 50,
          maxItems,
          filters,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { filters, maxItems }
    );
  }
  if (isExpressApiAvailable()) {
    const allApps = await fetchCollectionFromExpressApi<PendingApplication>(APPLICATIONS_COL);
    return allApps.filter((a) => String(a?.status || '').toLowerCase() === 'pendente').slice(0, maxItems);
  }
  return [];
}

export async function updateApplicationInFirestore(
  appId: string,
  updates: Partial<PendingApplication>
): Promise<void> {
  try {
    const docId = sanitizeDocId(appId);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    const cleanPatch = cleanObject({ ...updates, id: docId, updatedAt: nowIso, _updatedAt: nowTs });
    if (isSupabaseConfigured()) {
      const cachedApp = findSwrRecordById<Record<string, any>>(APPLICATIONS_COL, docId);
      const prevStatus =
        updates.status && cachedApp ? String(cachedApp.status || 'pendente').toLowerCase() : null;
      const res = await supabaseUpdateDoc<Record<string, any>>(
        APPLICATIONS_COL,
        docId,
        cleanObject({ ...updates, updatedAt: nowIso, _updatedAt: nowTs }),
        cachedApp ? { existingRecord: cachedApp } : undefined
      );
      if (!res.ok) {
        notifyCloudWriteError(APPLICATIONS_COL, res.error || 'Falha ao atualizar homologação no Supabase.');
        return;
      }
      if (res.data) {
        void mirrorApplicationToHomologacoes(docId, res.data).catch(() => {});
      }
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(APPLICATIONS_COL, docId, res.data || cleanPatch).catch(() => {});
      }
      if (updates.status && prevStatus !== null && prevStatus !== String(updates.status).toLowerCase()) {
        const nextStatus = String(updates.status).toLowerCase();
        const isApprovedLike = (s: string) => s === 'aprovado' || s === 'homologado';
        incrementDashboardStats({
          ...(prevStatus === 'pendente' || prevStatus === 'indefinido'
            ? { pendingApplications: -1 }
            : isApprovedLike(prevStatus)
            ? { approvedApplications: -1 }
            : prevStatus === 'rejeitado' || prevStatus === 'indeferido'
            ? { rejectedApplications: -1 }
            : {}),
          ...(nextStatus === 'pendente' || nextStatus === 'indefinido'
            ? { pendingApplications: 1 }
            : isApprovedLike(nextStatus)
            ? { approvedApplications: 1 }
            : nextStatus === 'rejeitado' || nextStatus === 'indeferido'
            ? { rejectedApplications: 1 }
            : {}),
        }).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const expressApps = await fetchCollectionFromExpressApi<PendingApplication>(APPLICATIONS_COL);
      const existing = expressApps.find((a) => sanitizeDocId(a?.id || a?.userId) === docId || String(a?.id || '') === String(appId));
      const expressRes = await persistEntityToExpressApi(APPLICATIONS_COL, docId, { ...(existing || {}), ...cleanPatch });
      if (!expressRes.ok) {
        notifyCloudWriteError(APPLICATIONS_COL, expressRes.error || 'Falha ao atualizar homologação no servidor.');
      }
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.UPDATE, APPLICATIONS_COL);
    notifyCloudWriteError(APPLICATIONS_COL, formatCloudWriteError(error, 'Erro ao atualizar homologação no Supabase.'));
  }
}

export async function deleteApplicationFromFirestore(appId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(appId);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      const cachedApp = findSwrRecordById<Record<string, any>>(APPLICATIONS_COL, docId);
      const prevStatus = cachedApp ? String(cachedApp.status || 'pendente').toLowerCase() : null;
      await Promise.all([
        strictSupabaseDeleteDoc(APPLICATIONS_COL, docId, { recordTombstone: true }),
        deleteHomologacaoFromSupabase(docId).catch(() => ({ ok: true })),
      ]);
      addEntityTombstone(APPLICATIONS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(APPLICATIONS_COL, docId).catch(() => {});
      }
      if (prevStatus !== null) {
        incrementDashboardStats({
          totalApplications: -1,
          ...(prevStatus === 'pendente' || prevStatus === 'indefinido'
            ? { pendingApplications: -1 }
            : prevStatus === 'aprovado' || prevStatus === 'homologado'
            ? { approvedApplications: -1 }
            : prevStatus === 'rejeitado' || prevStatus === 'indeferido'
            ? { rejectedApplications: -1 }
            : {}),
        }).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(APPLICATIONS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(APPLICATIONS_COL, delRes.error || 'Erro ao eliminar candidatura no servidor.');
        return;
      }
      addEntityTombstone(APPLICATIONS_COL, docId, true);
    }
    return;
  } catch (error: any) {
    if (error?.code === 'AUTH_REQUIRED') return;
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, APPLICATIONS_COL);
    notifyCloudWriteError(APPLICATIONS_COL, formatCloudWriteError(error, 'Erro ao eliminar candidatura/homologação no Supabase.'));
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
  return 0;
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
        fetchAll: true,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      onUpdate,
      onError
    );
  }
  return () => {};
}

// ============================================================================
// 2. QUICK REQUESTS (SERVIÇOS RÁPIDOS) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveQuickRequestToFirestore(request: QuickServiceRequest): Promise<void> {
  try {
    const docId = sanitizeDocId(request.id);
    if (!docId) return;
    removeEntityTombstone(QUICK_REQUESTS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...request, updatedAt: nowIso, _updatedAt: nowTs });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(QUICK_REQUESTS_COL, docId, payload, false));
      markEntityCloudSynced(QUICK_REQUESTS_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(QUICK_REQUESTS_COL, docId, payload).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(QUICK_REQUESTS_COL, docId, payload);
      if (!res.ok) notifyCloudWriteError(QUICK_REQUESTS_COL, res.error || 'Erro ao gravar pedido rápido no servidor.');
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, QUICK_REQUESTS_COL);
    notifyCloudWriteError(QUICK_REQUESTS_COL, formatCloudWriteError(error, 'Erro ao gravar pedido rápido no Supabase.'));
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
  if (isExpressApiAvailable()) {
    let items = await fetchCollectionFromExpressApi<QuickServiceRequest>(QUICK_REQUESTS_COL);
    if (options?.protocol) {
      const p = options.protocol.toUpperCase();
      items = items.filter((r) => String(r?.protocol || '').toUpperCase() === p);
    } else if (options?.statuses && options.statuses.length > 0) {
      const set = new Set(options.statuses.map((s) => s.toUpperCase()));
      items = items.filter((r) => set.has(String(r?.status || '').toUpperCase()));
    } else if (options?.status && options.status !== 'TODOS') {
      items = items.filter((r) => String(r?.status || '').toUpperCase() === String(options.status).toUpperCase());
    }
    if (options?.schoolId) {
      items = items.filter((r) => String(r?.targetSchoolId || '') === String(options.schoolId));
    }
    return { items, lastDoc: null, hasMore: false, ok: true, quotaExhausted: false };
  }
  return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
}

export async function fetchQuickRequestsFromFirestore(options?: {
  includeArchived?: boolean;
  status?: string;
  protocol?: string;
  limitCount?: number;
}): Promise<QuickServiceRequest[]> {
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
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    const cleanPatch = cleanObject({ ...updates, id: docId, updatedAt: nowIso, _updatedAt: nowTs });
    if (isSupabaseConfigured()) {
      const res = await awaitCloudWrite(
        supabaseUpdateDoc(
          QUICK_REQUESTS_COL,
          docId,
          cleanObject({ ...updates, updatedAt: nowIso, _updatedAt: nowTs })
        )
      );
      if (!res.ok) {
        throw buildTypedCloudError(res, 'Falha ao atualizar pedido rápido no Supabase.');
      }
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(QUICK_REQUESTS_COL, docId, (res.data as any) || cleanPatch).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const list = await fetchCollectionFromExpressApi<QuickServiceRequest>(QUICK_REQUESTS_COL);
      const existing = list.find((r) => sanitizeDocId(r?.id) === docId || String(r?.id || '') === String(id));
      const res = await persistEntityToExpressApi(QUICK_REQUESTS_COL, docId, { ...(existing || {}), ...cleanPatch });
      if (!res.ok) notifyCloudWriteError(QUICK_REQUESTS_COL, res.error || 'Erro ao atualizar pedido rápido no servidor.');
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.UPDATE, QUICK_REQUESTS_COL);
    notifyCloudWriteError(QUICK_REQUESTS_COL, formatCloudWriteError(error, 'Erro ao atualizar pedido rápido no Supabase.'));
  }
}

export async function deleteQuickRequestFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      const cached = findSwrRecordById<Record<string, any>>(QUICK_REQUESTS_COL, docId);
      const st = cached?.status;
      const wasActive = ACTIVE_QUICK_REQUEST_STATUSES.includes(st);
      const wasCompleted = st === 'CONCLUIDO';
      await strictSupabaseDeleteDoc(QUICK_REQUESTS_COL, docId, { recordTombstone: true });
      addEntityTombstone(QUICK_REQUESTS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(QUICK_REQUESTS_COL, docId).catch(() => {});
      }
      if (cached) {
        incrementDashboardStats({
          totalQuickRequests: -1,
          ...(wasActive ? { pendingQuickRequests: -1 } : {}),
          ...(wasCompleted ? { completedQuickRequests: -1 } : {}),
        }).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await deleteEntityFromExpressApi(QUICK_REQUESTS_COL, docId);
      if (!res.ok) {
        notifyCloudWriteError(QUICK_REQUESTS_COL, res.error || 'Erro ao eliminar pedido rápido no servidor.');
        return;
      }
      addEntityTombstone(QUICK_REQUESTS_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, QUICK_REQUESTS_COL);
    notifyCloudWriteError(QUICK_REQUESTS_COL, formatCloudWriteError(error, 'Erro ao eliminar pedido rápido no Supabase.'));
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
  return 0;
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
        limitCount: 150,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      onUpdate,
      onError
    );
  }
  return () => {};
}

// ============================================================================
// 3. USERS - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveUserToFirestore(user: UserAccount): Promise<CloudWriteResult> {
  try {
    const cleanEmail = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
    const docId = sanitizeDocId(cleanEmail || user.id || '');
    if (!docId) return { ok: false, error: 'Identificador de utilizador inválido.' };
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
    const cleanedUser = cleanObject(rawUser);
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(USERS_COL, docId, cleanedUser, false));
      markEntityCloudSynced(USERS_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(USERS_COL, docId, cleanedUser).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(USERS_COL, docId, cleanedUser);
      if (!res.ok) notifyCloudWriteError(USERS_COL, res.error || 'Erro ao gravar conta de utilizador no servidor.');
      return res;
    }
    return { ok: false, error: 'Sem servidor ou base de dados configurada.' };
  } catch (error) {
    const msg = formatCloudWriteError(error, 'Erro ao gravar conta de utilizador no Supabase.');
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, USERS_COL);
    notifyCloudWriteError(USERS_COL, msg);
    return { ok: false, error: msg };
  }
}

export interface CloudAccountLookupResult {
  user: UserAccount | null;
  application: PendingApplication | null;
  director: any | null;
  teacher: any | null;
  dmeStaff: any | null;
  adminRow?: any | null;
  allVerifiers?: string[];
  timedOut: boolean;
}

export async function fetchUserFromFirestore(userIdOrEmail: string): Promise<UserAccount | null> {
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

    if (isExpressApiAvailable()) {
      const usersList = await fetchCollectionFromExpressApi<UserAccount>(USERS_COL);
      const match = usersList.find(
        (u) =>
          !isTombstonedUser(u) &&
          (sanitizeDocId(u?.id || '').toLowerCase() === key ||
            String(u?.email || '').trim().toLowerCase() === cleanLower)
      );
      if (match) return match;
    }

    return null;
  } catch (error) {
    console.warn('[Supabase] Erro ao buscar utilizador:', error);
    return null;
  }
}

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
    adminRow: null,
    allVerifiers: [],
    timedOut: false,
  };

  const trimmed = (rawEmail || '').trim();
  const cleanEmail = trimmed.toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return empty;

  const key = sanitizeDocId(cleanEmail);

  if (isSupabaseConfigured()) {
    const isExplicitlyLiveAccount = (data: Record<string, any> | null | undefined): boolean => {
      if (!data) return false;
      const st = String(data.status || '').trim().toLowerCase();
      return st === 'ativo' || st === 'aprovado' || st === 'homologado' || Boolean(data.approvedAt);
    };

    const pickBest = <T extends Record<string, any>>(
      colName: string,
      items: T[],
      filterFn?: (item: T) => boolean
    ): T | null => {
      const candidates = items.filter((data) => {
        if (!data) return false;
        const live = isExplicitlyLiveAccount(data);
        if (!live) {
          if (data.id && isEntityTombstoned(colName, String(data.id))) return false;
          if (data.email && isEntityTombstoned(colName, String(data.email))) return false;
        }
        if (filterFn && !live && !filterFn(data)) return false;
        return true;
      });
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => {
        const aActive = isExplicitlyLiveAccount(a) ? 1 : 0;
        const bActive = isExplicitlyLiveAccount(b) ? 1 : 0;
        const aRej = String(a.status || '').trim().toLowerCase() === 'rejeitado';
        const bRej = String(b.status || '').trim().toLowerCase() === 'rejeitado';
        if (aActive !== bActive && !aRej && !bRej) return bActive - aActive;
        const tsA = Number(a._cargoUpdatedAt || a._updatedAt || Date.parse(String(a.updatedAt || '')) || 0);
        const tsB = Number(b._cargoUpdatedAt || b._updatedAt || Date.parse(String(b.updatedAt || '')) || 0);
        if (tsB !== tsA) return tsB - tsA;
        return bActive - aActive;
      });
      return candidates[0];
    };

    try {
      const lookupPromise = (async (): Promise<CloudAccountLookupResult> => {
        const isOfficialMaster = cleanEmail === 'dmedoquessua@gmail.com';
        const [directUser, userRows, appRows, dirRows, teacherRows, dmeRows, directAdmin, adminRows] = await Promise.all([
          supabaseGetDoc<UserAccount>(USERS_COL, key),
          supabaseLookupByEmail(USERS_COL, ['email'], cleanEmail),
          supabaseLookupByEmail(APPLICATIONS_COL, ['email'], cleanEmail),
          supabaseLookupByEmail(DIRECTORS_COL, ['email', 'email_pessoal'], cleanEmail),
          supabaseLookupByEmail(TEACHERS_COL, ['email'], cleanEmail),
          supabaseLookupByEmail(DME_STAFF_COL, ['email'], cleanEmail),
          isOfficialMaster ? supabaseGetDoc<any>('admins', key).catch(() => null) : Promise.resolve(null),
          isOfficialMaster ? supabaseLookupByEmail('admins', ['email'], cleanEmail).catch(() => []) : Promise.resolve([]),
        ]);

        const safeDirectUser =
          directUser &&
          (isExplicitlyLiveAccount(directUser) ||
            !(
              (directUser.email && isEntityTombstoned(USERS_COL, directUser.email)) ||
              (directUser.id && isEntityTombstoned(USERS_COL, directUser.id)) ||
              (directUser.id && isEntityTombstoned(APPLICATIONS_COL, directUser.id))
            ))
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

        const resolvedApp = pickBest<PendingApplication>(
          APPLICATIONS_COL,
          appRows,
          (a) =>
            !(
              (a.id && isEntityTombstoned(USERS_COL, a.id)) ||
              (a.userId && isEntityTombstoned(USERS_COL, a.userId))
            )
        );
        const resolvedDir = pickBest<any>(DIRECTORS_COL, dirRows);
        const resolvedTeacher = pickBest<any>(TEACHERS_COL, teacherRows);
        const resolvedDme = pickBest<any>(DME_STAFF_COL, dmeRows);
        const resolvedAdmin = directAdmin || (Array.isArray(adminRows) && adminRows.length > 0 ? adminRows[0] : null);

        // Recolher todos os passwordVerifiers presentes em qualquer registo correspondente
        // (evita falsos erros de palavra-passe quando existem múltiplos registos ou migrações)
        const verifierSet = new Set<string>();
        const collectVerifier = (rec: any) => {
          const pv = typeof rec?.passwordVerifier === 'string' ? rec.passwordVerifier.trim() : '';
          if (pv) verifierSet.add(pv);
        };
        collectVerifier(directUser);
        collectVerifier(resolvedUser);
        collectVerifier(resolvedApp);
        collectVerifier(resolvedDir);
        collectVerifier(resolvedTeacher);
        collectVerifier(resolvedDme);
        collectVerifier(directAdmin);
        for (const r of userRows || []) collectVerifier(r);
        for (const r of appRows || []) collectVerifier(r);
        for (const r of dirRows || []) collectVerifier(r);
        for (const r of teacherRows || []) collectVerifier(r);
        for (const r of dmeRows || []) collectVerifier(r);
        for (const r of adminRows || []) collectVerifier(r);

        // Heal stale local tombstones if authoritative cloud returned an explicitly active/approved record
        if (
          isExplicitlyLiveAccount(resolvedUser) ||
          isExplicitlyLiveAccount(resolvedApp) ||
          isExplicitlyLiveAccount(resolvedDir) ||
          isExplicitlyLiveAccount(resolvedTeacher) ||
          isExplicitlyLiveAccount(resolvedDme)
        ) {
          removeEntityTombstone(USERS_COL, key);
          removeEntityTombstone(APPLICATIONS_COL, key);
          removeEntityTombstone(USERS_COL, cleanEmail);
          removeEntityTombstone(APPLICATIONS_COL, cleanEmail);
        }

        return {
          user: resolvedUser,
          application: resolvedApp,
          director: resolvedDir,
          teacher: resolvedTeacher,
          dmeStaff: resolvedDme,
          adminRow: resolvedAdmin,
          allVerifiers: Array.from(verifierSet),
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

  if (isExpressApiAvailable()) {
    try {
      const [userRows, appRows, dirRows, teacherRows, dmeRows] = await Promise.all([
        fetchCollectionFromExpressApi<UserAccount>(USERS_COL),
        fetchCollectionFromExpressApi<PendingApplication>(APPLICATIONS_COL),
        fetchCollectionFromExpressApi<any>(DIRECTORS_COL),
        fetchCollectionFromExpressApi<any>(TEACHERS_COL),
        fetchCollectionFromExpressApi<any>(DME_STAFF_COL),
      ]);
      const byEmail = (rows: any[], fields: string[] = ['email']) => {
        const matches = rows.filter(
          (r) => r && fields.some((f) => String(r?.[f] || '').trim().toLowerCase() === cleanEmail)
        );
        if (matches.length === 0) return null;
        matches.sort(
          (a, b) =>
            Number(b?._cargoUpdatedAt || b?._updatedAt || Date.parse(String(b?.updatedAt || '')) || 0) -
            Number(a?._cargoUpdatedAt || a?._updatedAt || Date.parse(String(a?.updatedAt || '')) || 0)
        );
        return matches[0];
      };
      return {
        user: byEmail(userRows),
        application: byEmail(appRows),
        director: byEmail(dirRows, ['email', 'emailPessoal', 'email_pessoal']),
        teacher: byEmail(teacherRows),
        dmeStaff: byEmail(dmeRows),
        timedOut: false,
      };
    } catch {
      return empty;
    }
  }

  return empty;
}

export async function deleteUserFromFirestore(userIdOrEmail: string): Promise<void> {
  try {
    const docId = sanitizeDocId((userIdOrEmail || '').trim().toLowerCase());
    if (!docId) return;
    if (isSupabaseConfigured()) {
      const delRes = await supabaseDeleteConfirmed(USERS_COL, docId, { recordTombstone: true });
      if (!delRes.ok) {
        if (delRes.code !== 'AUTH_REQUIRED') {
          notifyCloudWriteError(USERS_COL, delRes.error || 'Falha ao eliminar utilizador no Supabase.', {
            code: delRes.code,
            details: delRes.details,
          });
        }
        return;
      }
      addEntityTombstone(USERS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(USERS_COL, docId).catch(() => {});
      }
      incrementDashboardStats({ totalUsers: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(USERS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(USERS_COL, delRes.error || 'Erro ao eliminar utilizador no servidor.');
        return;
      }
      addEntityTombstone(USERS_COL, docId, true);
    }
    return;
  } catch (error) {
    console.warn('[Supabase] Erro ao eliminar utilizador:', error);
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
  return () => {};
}

export function subscribeToUsers(
  onUpdate: (users: UserAccount[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<UserAccount>(
      USERS_COL,
      {
        fetchAll: true,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      onUpdate,
      onError
    );
  }
  return () => {};
}

// ============================================================================
// 4. SCHOOLS (UNIDADES ESCOLARES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveSchoolToFirestore(school: AdminSchool): Promise<CloudWriteResult> {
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
      await awaitCloudWrite(strictSupabaseSetDoc(SCHOOLS_COL, docId, schoolPayload, false));
      markEntityCloudSynced(SCHOOLS_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(SCHOOLS_COL, docId, schoolPayload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(SCHOOLS_COL, docId, schoolPayload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Falha ao gravar unidade escolar no servidor.';
        notifyCloudWriteError(SCHOOLS_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id: docId };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(SCHOOLS_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, SCHOOLS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar escola no Supabase.');
    notifyCloudWriteError(SCHOOLS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export interface SchoolCascadeCloudSyncResult {
  totalSynced: number;
  syncedByCollection: Record<string, number>;
  errors: string[];
}

/**
 * Propagates school rename / natureza migration batches to Supabase and Express API
 * using chunked batch upserts so every connected device receives the updated links.
 */
export async function syncSchoolCascadeEntitiesToCloud(
  batchesByCollection: Record<string, Record<string, any>[]>
): Promise<SchoolCascadeCloudSyncResult> {
  const result: SchoolCascadeCloudSyncResult = {
    totalSynced: 0,
    syncedByCollection: {},
    errors: [],
  };
  if (!batchesByCollection || typeof batchesByCollection !== 'object') {
    return result;
  }

  const colMap: Record<string, string> = {
    students: STUDENTS_COL,
    teachers: TEACHERS_COL,
    directors: DIRECTORS_COL,
    classes: CLASSES_COL,
    rooms: ROOMS_COL,
    grades: GRADES_COL,
    users: USERS_COL,
    applications: APPLICATIONS_COL,
    announcements: ANNOUNCEMENTS_COL,
    staff: STAFF_COL,
    efectividade: EFECTIVIDADE_COL,
    declaracao_servico: DECLARACAO_SERVICO_COL,
    guias_ferias: GUIAS_FERIAS_COL,
    guias_colocacao: GUIAS_COLOCACAO_COL,
    fichas_avaliacao: FICHAS_AVALIACAO_COL,
    cadastro_docente: CADASTRO_DOCENTE_COL,
    quickRequests: QUICK_REQUESTS_COL,
    student_attendance: 'student_attendance',
    teacher_attendance: 'teacher_attendance',
    attendance_notes: 'attendance_notes',
    chat_channels: 'chat_channels',
    chatMessages: CHAT_MESSAGES_COL,
  };

  const { nowTs, nowIso } = resolveNowTimestamp();
  const tasks: Array<Promise<void>> = [];

  for (const [rawKey, items] of Object.entries(batchesByCollection)) {
    const colName = colMap[rawKey];
    if (!colName || !Array.isArray(items) || items.length === 0) continue;

    const deduped = new Map<string, Record<string, any>>();
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const rawId =
        item.id ||
        item.userId ||
        item.protocol ||
        item.ref ||
        item.biNif ||
        item.numeroDocumento ||
        item.email ||
        item.nomeCompleto ||
        item.name;
      const docId = sanitizeDocId(String(rawId || ''));
      if (!docId) continue;
      deduped.set(
        docId,
        cleanObject({
          ...item,
          id: item.id || docId,
          _updatedAt: Math.max(Number(item._updatedAt || 0), nowTs),
          updatedAt: item.updatedAt || nowIso,
        })
      );
    }

    const entries = Array.from(deduped.entries()).map(([id, data]) => ({ id, data }));
    if (entries.length === 0) continue;

    tasks.push(
      (async () => {
        try {
          if (isSupabaseConfigured()) {
            const count = await supabaseBatchUpsert(colName, entries);
            result.syncedByCollection[colName] = count;
            result.totalSynced += count;
            if (isExpressApiAvailable()) {
              void persistBatchToExpressApi(colName, entries).catch(() => {});
            }
            return;
          }
          if (isExpressApiAvailable()) {
            const res = await persistBatchToExpressApi(colName, entries);
            if (res.ok) {
              result.syncedByCollection[colName] = res.count;
              result.totalSynced += res.count;
            } else if (res.error) {
              result.errors.push(`${colName}: ${res.error}`);
            }
          }
        } catch (err) {
          result.errors.push(`${colName}: ${formatCloudWriteError(err, 'falha na cascata')}`);
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
  return result;
}

export async function deleteSchoolFromFirestore(schoolId: string, schoolName?: string): Promise<void> {
  try {
    const docId = sanitizeDocId(schoolId);
    if (isSupabaseConfigured()) {
      const nameId = schoolName ? sanitizeDocId(schoolName.trim().toLowerCase()) : '';
      const delTasks: Array<Promise<any>> = [];
      if (docId) {
        delTasks.push(
          strictSupabaseDeleteDoc(SCHOOLS_COL, docId, { recordTombstone: true }).then(() => {
            addEntityTombstone(SCHOOLS_COL, docId, true);
          })
        );
      }
      if (nameId && nameId !== docId) {
        delTasks.push(
          supabaseDeleteConfirmed(SCHOOLS_COL, nameId, { recordTombstone: true }).then((delNameRes) => {
            if (delNameRes.ok && schoolName) {
              addEntityTombstone(SCHOOLS_COL, schoolName.trim().toLowerCase(), true);
            }
          })
        );
      }
      await Promise.all(delTasks);
      if (isExpressApiAvailable() && docId) {
        void deleteEntityFromExpressApi(SCHOOLS_COL, docId).catch(() => {});
      }
      if (docId) incrementDashboardStats({ totalSchools: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable() && docId) {
      const delRes = await deleteEntityFromExpressApi(SCHOOLS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(SCHOOLS_COL, delRes.error || 'Erro ao eliminar escola no servidor.');
        return;
      }
      addEntityTombstone(SCHOOLS_COL, docId, true);
      if (schoolName) addEntityTombstone(SCHOOLS_COL, schoolName.trim().toLowerCase(), true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, SCHOOLS_COL);
    notifyCloudWriteError(SCHOOLS_COL, formatCloudWriteError(error, 'Erro ao eliminar escola no Supabase.'));
  }
}

export async function fetchSchoolsFromFirestore(
  limitCount: number = 200,
  _options?: { fromServer?: boolean }
): Promise<AdminSchool[]> {
  if (isSupabaseConfigured()) {
    if (!hasActiveSupabaseAuthSession()) {
      const publicList = await supabaseFetchPublicSchoolsForSignup<AdminSchool>();
      return publicList
        .filter((data) => data && data.name && !data.name.toLowerCase().includes('modelo central'))
        .slice(0, Math.min(Math.max(limitCount, 20), 2000));
    }
    const safeLimit = Math.min(Math.max(limitCount, 20), 2000);
    const schoolsCacheKey = buildSwrKey(SCHOOLS_COL, {
      fetchAll: true,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
    if (!_options?.fromServer && isSyncReceiptFresh(SCHOOLS_COL, schoolsCacheKey)) {
      const l1Schools = getSwrSync<AdminSchool[]>(schoolsCacheKey);
      if (Array.isArray(l1Schools) && l1Schools.length > 0) {
        return l1Schools
          .filter((data) => data && data.name && !data.name.toLowerCase().includes('modelo central'))
          .slice(0, safeLimit);
      }
      const idbSchools = await getSwrCache<AdminSchool[]>(schoolsCacheKey);
      if (Array.isArray(idbSchools) && idbSchools.length > 0) {
        return idbSchools
          .filter((data) => data && data.name && !data.name.toLowerCase().includes('modelo central'))
          .slice(0, safeLimit);
      }
    }
    const rawList = await supabaseFetchCollectionPaginated<AdminSchool>(SCHOOLS_COL, {
      maxItems: safeLimit,
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
    const cleaned = rawList.filter(
      (data) => data && data.name && !data.name.toLowerCase().includes('modelo central')
    );
    if (cleaned.length > 0 && rawList.length < safeLimit) {
      const cursorIso = extractMaxUpdatedAtIso(cleaned as any[]) || new Date().toISOString();
      void setSwrCache(SCHOOLS_COL, schoolsCacheKey, cleaned);
      recordSyncReceipt(SCHOOLS_COL, {
        scopeId: schoolsCacheKey,
        cursorUpdatedAt: cursorIso,
        etag: computeCollectionReceiptEtag(cleaned as any[], cursorIso),
        count: cleaned.length,
      });
    }
    return cleaned;
  }
  if (isExpressApiAvailable()) {
    const rawList = await fetchCollectionFromExpressApi<AdminSchool>(SCHOOLS_COL);
    return rawList
      .filter((data) => data && data.name && !data.name.toLowerCase().includes('modelo central'))
      .slice(0, Math.min(Math.max(limitCount, 20), 2000));
  }
  return [];
}

export function subscribeToSchools(
  onUpdate: (schools: AdminSchool[]) => void,
  maxLimit: number = SCHOOLS_LIST_LIMIT
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<AdminSchool>(
      SCHOOLS_COL,
      {
        fetchAll: !maxLimit || maxLimit >= 200,
        limitCount: maxLimit && maxLimit < 200 ? maxLimit : undefined,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      },
      (rows) => {
        onUpdate(rows.filter((data) => data && data.name && !data.name.toLowerCase().includes('modelo central')));
      }
    );
  }
  return () => {};
}

// ============================================================================
// 5. TEACHERS (PROFESSORES / DOCENTES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveTeacherToFirestore(
  teacher: AdminTeacher | TeacherRegistrationData | DirectorTeacher | Record<string, any>
): Promise<CloudWriteResult> {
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
    if (typeof mergedPayload.foto === 'string' && mergedPayload.foto.length > MAX_INLINE_DATA_URL_CHARS) {
      delete mergedPayload.foto;
    }

    const prevTeacherTs = getMaxExistingEntityTs(
      ['ucore_registered_teachers_v2', 'ucore_admin_teachers', 'ucore_director_teachers_v1'],
      id,
      teacher
    );
    const { nowTs, nowIso } = resolveNowTimestamp(prevTeacherTs);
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
      atualizadoEm: nowIso,
    });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(TEACHERS_COL, id, teacherPayload, false));
      markEntityCloudSynced(TEACHERS_COL, id);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(TEACHERS_COL, id, teacherPayload).catch(() => {});
      }
      return { ok: true, id };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(TEACHERS_COL, id, teacherPayload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar docente no servidor.';
        notifyCloudWriteError(TEACHERS_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(TEACHERS_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, TEACHERS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar docente no Supabase.');
    notifyCloudWriteError(TEACHERS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteTeacherFromFirestore(teacherId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(teacherId);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(TEACHERS_COL, docId, { recordTombstone: true });
      addEntityTombstone(TEACHERS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(TEACHERS_COL, docId).catch(() => {});
      }
      incrementDashboardStats({ totalTeachers: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(TEACHERS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(TEACHERS_COL, delRes.error || 'Erro ao eliminar docente no servidor.');
        return;
      }
      addEntityTombstone(TEACHERS_COL, docId, true);
    }
    return;
  } catch (error: any) {
    if (error?.code === 'AUTH_REQUIRED') return;
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, TEACHERS_COL);
    notifyCloudWriteError(TEACHERS_COL, formatCloudWriteError(error, 'Erro ao eliminar professor no Supabase.'));
  }
}

export async function clearAllTeachersFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(TEACHERS_COL);
    deleted.forEach((d) => addEntityTombstone(TEACHERS_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalTeachers: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  return 0;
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
    const filters = canonicalScopeId ? [{ field: 'schoolId', value: canonicalScopeId }] : undefined;
    const rows = await cachedSupabaseCollectionRead<any>(
      TEACHERS_COL,
      { schoolId: canonicalScopeId || 'all', maxItems, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        canonicalScopeId
          ? supabaseFetchCollectionPaginated<any>(TEACHERS_COL, {
              maxItems,
              filters,
            })
          : supabaseFetchCollectionPaginated<any>(TEACHERS_COL, {
              maxItems,
              orderField: 'updatedAt',
              orderDirection: 'desc',
            }),
      { fromServer: options?.fromServer, filters, maxItems }
    );
    const scoped = filterCloudTeachersForSchoolScope(rows, options);
    return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(TEACHERS_COL);
    const scoped = filterCloudTeachersForSchoolScope(rows, options);
    return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  }
  return [];
}

export function subscribeToTeachers(
  onUpdate: (teachers: any[]) => void,
  options?: { schoolId?: string; schoolName?: string; limitCount?: number }
): Unsubscribe {
  if (isSupabaseConfigured()) {
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    const hasExplicitLimit = typeof options?.limitCount === 'number' && options.limitCount > 0;
    return supabaseSubscribeCollection<any>(
      TEACHERS_COL,
      {
        fetchAll: !hasExplicitLimit,
        limitCount: hasExplicitLimit ? Math.max(options!.limitCount!, 25) : undefined,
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
  return () => {};
}

// ============================================================================
// 6. STUDENTS (ALUNOS / DISCENTES) - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveStudentToFirestore(
  student: StudentRegistrationData | AdminStudent | DirectorStudent | Record<string, any>
): Promise<CloudWriteResult> {
  const nomeCompleto =
    (student as any).nomeCompleto ||
    (student as any).name ||
    (student as any).registrationData?.nomeCompleto ||
    'Estudante';
  const id = sanitizeDocId(student.id || nomeCompleto);
  if (!id) return { ok: false, error: 'Identificador do estudante inválido.' };

  // Deduplica gravações concorrentes para o mesmo aluno SEM descartar a edição mais recente:
  // enfileira sempre o payload mais novo para ser enviado assim que a requisição em curso terminar.
  const inflight = INFLIGHT_STUDENT_WRITES.get(id);
  if (inflight) {
    PENDING_STUDENT_WRITES.set(id, { ...(student as any), id });
    return inflight.then(async () => {
      const queued = PENDING_STUDENT_WRITES.get(id);
      if (queued) {
        PENDING_STUDENT_WRITES.delete(id);
        return saveStudentToFirestore(queued);
      }
      return { ok: true, id };
    });
  }

  const writePromise = (async (): Promise<CloudWriteResult> => {
    try {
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
      const mergedPayload: Record<string, any> = sanitizeOversizedBase64InRecord(
        {
          ...flatReg,
          ...studentRoot,
        },
        MAX_INLINE_DATA_URL_CHARS
      );
      if (typeof mergedPayload.anexoDocumento === 'string' && mergedPayload.anexoDocumento.length > MAX_INLINE_DATA_URL_CHARS) {
        delete mergedPayload.anexoDocumento;
      }
      if (typeof mergedPayload.foto === 'string' && mergedPayload.foto.length > MAX_INLINE_DATA_URL_CHARS) {
        delete mergedPayload.foto;
      }
      const prevStudentTs = getMaxExistingEntityTs(
        ['ucore_registered_students_v2', 'ucore_admin_students', 'ucore_director_students', 'ucore_teacher_students'],
        id,
        student
      );
      const { nowTs, nowIso } = resolveNowTimestamp(prevStudentTs);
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
        // Gravação directa e enxuta: sem consultas prévias (HEAD/GET), sem .select('*') e timeout 45s
        await awaitCloudWrite(strictSupabaseSetDoc(STUDENTS_COL, id, studentPayload, false));
        markEntityCloudSynced(STUDENTS_COL, id);
        if (isExpressApiAvailable()) {
          void persistEntityToExpressApi(STUDENTS_COL, id, studentPayload).catch(() => {});
        }
        return { ok: true, id };
      }
      if (isExpressApiAvailable()) {
        const expressRes = await persistEntityToExpressApi(STUDENTS_COL, id, studentPayload);
        if (!expressRes.ok) {
          const errMsg = expressRes.error || 'Erro ao gravar estudante no servidor.';
          notifyCloudWriteError(STUDENTS_COL, errMsg);
          return { ok: false, error: errMsg };
        }
        return { ok: true, id };
      }
      const cfgErr = 'Supabase não configurado.';
      notifyCloudWriteError(STUDENTS_COL, cfgErr);
      return { ok: false, error: cfgErr };
    } catch (error) {
      logFirestorePermissionOrQuotaError(error, OperationType.WRITE, STUDENTS_COL);
      const errMsg = formatCloudWriteError(error, 'Erro ao gravar aluno no Supabase.');
      notifyCloudWriteError(STUDENTS_COL, errMsg);
      return { ok: false, error: errMsg };
    } finally {
      INFLIGHT_STUDENT_WRITES.delete(id);
    }
  })();

  INFLIGHT_STUDENT_WRITES.set(id, writePromise);
  return writePromise;
}

export async function deleteStudentFromFirestore(studentId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(studentId);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(STUDENTS_COL, docId, { recordTombstone: true });
      addEntityTombstone(STUDENTS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(STUDENTS_COL, docId).catch(() => {});
      }
      incrementDashboardStats({ totalStudents: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(STUDENTS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(STUDENTS_COL, delRes.error || 'Erro ao eliminar aluno no servidor.');
        return;
      }
      addEntityTombstone(STUDENTS_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, STUDENTS_COL);
    notifyCloudWriteError(STUDENTS_COL, formatCloudWriteError(error, 'Erro ao eliminar aluno no Supabase.'));
  }
}

export async function clearAllStudentsFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(STUDENTS_COL);
    deleted.forEach((d) => addEntityTombstone(STUDENTS_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalStudents: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  return 0;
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
    const filters = canonicalScopeId ? [{ field: 'schoolId', value: canonicalScopeId }] : undefined;
    const rows = await cachedSupabaseCollectionRead<any>(
      STUDENTS_COL,
      { schoolId: canonicalScopeId || 'all', maxItems, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        canonicalScopeId
          ? supabaseFetchCollectionPaginated<any>(STUDENTS_COL, {
              maxItems,
              filters,
            })
          : supabaseFetchCollectionPaginated<any>(STUDENTS_COL, {
              maxItems,
              orderField: 'updatedAt',
              orderDirection: 'desc',
            }),
      { fromServer: options?.fromServer, filters, maxItems }
    );
    const scoped = filterCloudStudentsForSchoolScope(rows, options);
    return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(STUDENTS_COL);
    const scoped = filterCloudStudentsForSchoolScope(rows, options);
    return scoped.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  }
  return [];
}

export function subscribeToStudents(
  onUpdate: (students: any[]) => void,
  options?: { schoolId?: string; schoolName?: string; limitCount?: number }
): Unsubscribe {
  if (isSupabaseConfigured()) {
    const canonicalScopeId = resolveCanonicalScopeSchoolId(options);
    const hasExplicitLimit = typeof options?.limitCount === 'number' && options.limitCount > 0;
    return supabaseSubscribeCollection<any>(
      STUDENTS_COL,
      {
        fetchAll: !hasExplicitLimit,
        limitCount: hasExplicitLimit ? Math.max(options!.limitCount!, 30) : undefined,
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
  return () => {};
}

// ============================================================================
// 7. DIRECTORS & DME STAFF - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveDirectorToFirestore(
  director: AdminDirector | DirectorRegistrationData | Record<string, any>
): Promise<CloudWriteResult> {
  try {
    const rawName = (director as any).nomeCompleto || (director as any).name || (director as any).registrationData?.nomeCompleto || '';
    const id = sanitizeDocId(director.id || rawName);
    if (!id) return { ok: false, error: 'Identificador do director inválido.' };
    removeEntityTombstone(DIRECTORS_COL, id);
    if (director.id) removeEntityTombstone(DIRECTORS_COL, String(director.id));
    if (rawName) removeEntityTombstone(DIRECTORS_COL, String(rawName));
    const cleanDirector = stripNestedRegistrationData(director as any);
    const flatReg = extractFlatRegistrationData(cleanDirector) || {};
    const { registrationData: _omitDirReg, ...dirRoot } = cleanDirector;
    const prevDirectorTs = getMaxExistingEntityTs(
      ['ucore_registered_directors_v2', 'ucore_admin_directors'],
      id,
      director
    );
    const { nowTs, nowIso } = resolveNowTimestamp(prevDirectorTs);
    const resolvedDirSchoolName = String(
      (dirRoot as any).nomeEscola ||
        (dirRoot as any).schoolName ||
        (flatReg as any).nomeEscola ||
        (flatReg as any).schoolName ||
        ''
    ).trim();
    const resolvedDirSchoolId = String(
      (dirRoot as any).escolaId ||
        (dirRoot as any).schoolId ||
        (flatReg as any).escolaId ||
        (flatReg as any).schoolId ||
        ''
    ).trim();
    const resolvedDirEmail = String(
      (dirRoot as any).emailInstitucional ||
        (dirRoot as any).email ||
        (dirRoot as any).emailPessoal ||
        (flatReg as any).emailInstitucional ||
        (flatReg as any).emailPessoal ||
        ''
    ).trim();
    const directorPayload = cleanObject({
      ...flatReg,
      ...dirRoot,
      id,
      name: rawName || (cleanDirector as any).name,
      nomeCompleto: rawName || (cleanDirector as any).nomeCompleto,
      ...(resolvedDirSchoolName ? { schoolName: resolvedDirSchoolName, nomeEscola: resolvedDirSchoolName } : {}),
      ...(resolvedDirSchoolId ? { schoolId: resolvedDirSchoolId, escolaId: resolvedDirSchoolId } : {}),
      ...(resolvedDirEmail ? { email: resolvedDirEmail } : {}),
      _updatedAt: nowTs,
      updatedAt: nowIso,
      atualizadoEm: nowIso,
    });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(DIRECTORS_COL, id, directorPayload, false));
      markEntityCloudSynced(DIRECTORS_COL, id);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(DIRECTORS_COL, id, directorPayload).catch(() => {});
      }
      return { ok: true, id };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(DIRECTORS_COL, id, directorPayload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar director no servidor.';
        notifyCloudWriteError(DIRECTORS_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(DIRECTORS_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, DIRECTORS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar director no Supabase.');
    notifyCloudWriteError(DIRECTORS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteDirectorFromFirestore(directorId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(directorId);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(DIRECTORS_COL, docId, { recordTombstone: true });
      addEntityTombstone(DIRECTORS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(DIRECTORS_COL, docId).catch(() => {});
      }
      incrementDashboardStats({ totalDirectors: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(DIRECTORS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(DIRECTORS_COL, delRes.error || 'Erro ao eliminar director no servidor.');
        return;
      }
      addEntityTombstone(DIRECTORS_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, DIRECTORS_COL);
    notifyCloudWriteError(DIRECTORS_COL, formatCloudWriteError(error, 'Erro ao eliminar director no Supabase.'));
  }
}

export async function fetchDirectorsFromFirestore(limitCount: number = 500): Promise<any[]> {
  const boundedMax = Math.min(Math.max(limitCount, 20), 2000);
  if (isSupabaseConfigured()) {
    return cachedSupabaseCollectionRead<any>(
      DIRECTORS_COL,
      { maxItems: boundedMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<any>(DIRECTORS_COL, {
          maxItems: boundedMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { maxItems: boundedMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(DIRECTORS_COL);
    return rows.slice(0, boundedMax);
  }
  return [];
}

export function subscribeToDirectors(onUpdate: (directors: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      DIRECTORS_COL,
      { fetchAll: true, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

export async function saveDmeStaffToFirestore(staff: Record<string, any>): Promise<void> {
  try {
    const id = sanitizeDocId(staff.id || staff.email || staff.role);
    if (!id) return;
    removeEntityTombstone(DME_STAFF_COL, id);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...staff, id, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(DME_STAFF_COL, id, payload, false));
      markEntityCloudSynced(DME_STAFF_COL, id);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(DME_STAFF_COL, id, payload).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(DME_STAFF_COL, id, payload);
      if (!res.ok) notifyCloudWriteError(DME_STAFF_COL, res.error || 'Erro ao gravar membro DME no servidor.');
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, DME_STAFF_COL);
    notifyCloudWriteError(DME_STAFF_COL, formatCloudWriteError(error, 'Erro ao gravar membro DME no Supabase.'));
  }
}

export async function deleteDmeStaffFromFirestore(staffId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(staffId);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(DME_STAFF_COL, docId, { recordTombstone: true });
      addEntityTombstone(DME_STAFF_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(DME_STAFF_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(DME_STAFF_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(DME_STAFF_COL, delRes.error || 'Erro ao eliminar membro DME no servidor.');
        return;
      }
      addEntityTombstone(DME_STAFF_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, DME_STAFF_COL);
    notifyCloudWriteError(DME_STAFF_COL, formatCloudWriteError(error, 'Erro ao eliminar membro DME no Supabase.'));
  }
}

export async function fetchDmeStaffFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    const safeMax = Math.min(Math.max(limitCount, 1), 100);
    return cachedSupabaseCollectionRead<any>(
      DME_STAFF_COL,
      { maxItems: safeMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<any>(DME_STAFF_COL, {
          maxItems: safeMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { maxItems: safeMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(DME_STAFF_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), 100));
  }
  return [];
}

export function subscribeToDmeStaff(onUpdate: (staff: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      DME_STAFF_COL,
      { limitCount: 100, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

// ============================================================================
// 7B. OUTROS FUNCIONÁRIOS (ADMINISTRATIVOS, SECRETARIADO, AUXILIARES, SEGURANÇA)
// ============================================================================

export async function saveStaffToFirestore(staffMember: Record<string, any>): Promise<void> {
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
      await awaitCloudWrite(strictSupabaseSetDoc(STAFF_COL, id, staffPayload, false));
      markEntityCloudSynced(STAFF_COL, id);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(STAFF_COL, id, staffPayload).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(STAFF_COL, id, staffPayload);
      if (!res.ok) notifyCloudWriteError(STAFF_COL, res.error || 'Erro ao gravar funcionário no servidor.');
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, STAFF_COL);
    notifyCloudWriteError(STAFF_COL, formatCloudWriteError(error, 'Erro ao gravar funcionário no Supabase.'));
  }
}

export async function deleteStaffFromFirestore(staffId: string): Promise<void> {
  try {
    const docId = sanitizeDocId(staffId);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(STAFF_COL, docId, { recordTombstone: true });
      addEntityTombstone(STAFF_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(STAFF_COL, docId).catch(() => {});
      }
      incrementDashboardStats({ totalStaff: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(STAFF_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(STAFF_COL, delRes.error || 'Erro ao eliminar funcionário no servidor.');
        return;
      }
      addEntityTombstone(STAFF_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, STAFF_COL);
    notifyCloudWriteError(STAFF_COL, formatCloudWriteError(error, 'Erro ao eliminar funcionário no Supabase.'));
  }
}

export async function fetchStaffFromFirestore(limitCount: number = 60): Promise<any[]> {
  const boundedMax = Math.min(Math.max(limitCount, 20), 100);
  if (isSupabaseConfigured()) {
    return cachedSupabaseCollectionRead<any>(
      STAFF_COL,
      { maxItems: boundedMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<any>(STAFF_COL, {
          maxItems: boundedMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { maxItems: boundedMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(STAFF_COL);
    return rows.slice(0, boundedMax);
  }
  return [];
}

export function subscribeToStaff(onUpdate: (staff: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      STAFF_COL,
      { limitCount: 150, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

// High-capacity chunked batch writers (supports thousands of records in chunks of 450)
export async function saveBatchStudentsToFirestore(students: Record<string, any>[]): Promise<number> {
  if (!Array.isArray(students) || students.length === 0) return 0;
  let saved = 0;
  let newCount = 0;
  const existingIds = new Set(
    safeReadJsonArray<any>('ucore_admin_students').map((s) => sanitizeDocId(s?.id || s?.nomeCompleto || s?.name))
  );
  const { nowTs, nowIso } = resolveNowTimestamp();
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
  if (isSupabaseConfigured()) {
    saved = await supabaseBatchUpsert(STUDENTS_COL, entries);
    if (saved < entries.length) {
      notifyCloudWriteError('Estudantes (Lote)', `Apenas ${saved} de ${entries.length} estudantes foram gravados no Supabase.`);
    }
    if (isExpressApiAvailable()) {
      void persistBatchToExpressApi(STUDENTS_COL, entries).catch(() => {});
    }
    if (newCount > 0) incrementDashboardStats({ totalStudents: newCount }).catch((err) => console.error('[SIGRE] stats error:', err));
    return saved;
  }
  if (isExpressApiAvailable()) {
    const batchRes = await persistBatchToExpressApi(STUDENTS_COL, entries);
    if (!batchRes.ok) {
      notifyCloudWriteError('Estudantes (Lote)', batchRes.error || 'Erro ao gravar estudantes em lote no servidor.');
      return 0;
    }
    return batchRes.count;
  }
  return 0;
}

export async function saveBatchTeachersToFirestore(teachers: Record<string, any>[]): Promise<number> {
  if (!Array.isArray(teachers) || teachers.length === 0) return 0;
  let saved = 0;
  let newCount = 0;
  const existingIds = new Set(
    safeReadJsonArray<any>('ucore_admin_teachers').map((t) => sanitizeDocId(t?.id || t?.nomeCompleto || t?.name))
  );
  const { nowTs, nowIso } = resolveNowTimestamp();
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
  if (isSupabaseConfigured()) {
    saved = await supabaseBatchUpsert(TEACHERS_COL, entries);
    if (saved < entries.length) {
      notifyCloudWriteError('Professores (Lote)', `Apenas ${saved} de ${entries.length} professores foram gravados no Supabase.`);
    }
    if (isExpressApiAvailable()) {
      void persistBatchToExpressApi(TEACHERS_COL, entries).catch(() => {});
    }
    if (newCount > 0) incrementDashboardStats({ totalTeachers: newCount }).catch((err) => console.error('[SIGRE] stats error:', err));
    return saved;
  }
  if (isExpressApiAvailable()) {
    const batchRes = await persistBatchToExpressApi(TEACHERS_COL, entries);
    if (!batchRes.ok) {
      notifyCloudWriteError('Professores (Lote)', batchRes.error || 'Erro ao gravar docentes em lote no servidor.');
      return 0;
    }
    return batchRes.count;
  }
  return 0;
}

export async function saveBatchStaffToFirestore(staffList: Record<string, any>[]): Promise<number> {
  if (!Array.isArray(staffList) || staffList.length === 0) return 0;
  let saved = 0;
  let newCount = 0;
  const existingIds = new Set(
    safeReadJsonArray<any>('ucore_registered_staff_v1').map((s) =>
      sanitizeDocId(s?.id || s?.bi || s?.agente || s?.nomeCompleto || s?.name)
    )
  );
  const { nowTs, nowIso } = resolveNowTimestamp();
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
  if (isSupabaseConfigured()) {
    saved = await supabaseBatchUpsert(STAFF_COL, entries);
    if (isExpressApiAvailable()) {
      void persistBatchToExpressApi(STAFF_COL, entries).catch(() => {});
    }
    if (newCount > 0) incrementDashboardStats({ totalStaff: newCount }).catch(() => {});
    return saved;
  }
  if (isExpressApiAvailable()) {
    const batchRes = await persistBatchToExpressApi(STAFF_COL, entries);
    if (!batchRes.ok) {
      notifyCloudWriteError('Funcionários (Lote)', batchRes.error || 'Erro ao gravar funcionários em lote no servidor.');
      return 0;
    }
    return batchRes.count;
  }
  return 0;
}

// ============================================================================
// 8. EFECTIVIDADE - FIRESTORE CLOUD STORE
// ============================================================================

export async function saveEfectividadeToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(record.id || record.bi || record.agente);
    if (!docId) return { ok: false, error: 'Identificador da declaração inválido.' };
    removeEntityTombstone(EFECTIVIDADE_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(EFECTIVIDADE_COL, docId, payload, false));
      markEntityCloudSynced(EFECTIVIDADE_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(EFECTIVIDADE_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(EFECTIVIDADE_COL, docId, payload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar declaração de efectividade no servidor.';
        notifyCloudWriteError(EFECTIVIDADE_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      invalidateFirestoreReadCache(EFECTIVIDADE_COL);
      return { ok: true, id: docId };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(EFECTIVIDADE_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, EFECTIVIDADE_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar declaração de efectividade no Supabase.');
    notifyCloudWriteError(EFECTIVIDADE_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteEfectividadeFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(EFECTIVIDADE_COL, docId, { recordTombstone: true });
      addEntityTombstone(EFECTIVIDADE_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(EFECTIVIDADE_COL, docId).catch(() => {});
      }
      incrementDashboardStats({ totalEfectividade: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(EFECTIVIDADE_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(EFECTIVIDADE_COL, delRes.error || 'Erro ao eliminar declaração de efectividade no servidor.');
        return;
      }
      addEntityTombstone(EFECTIVIDADE_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, EFECTIVIDADE_COL);
    notifyCloudWriteError(EFECTIVIDADE_COL, formatCloudWriteError(error, 'Erro ao eliminar declaração de efectividade no Supabase.'));
  }
}

export async function clearAllEfectividadeFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(EFECTIVIDADE_COL);
    deleted.forEach((d) => addEntityTombstone(EFECTIVIDADE_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalEfectividade: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  return 0;
}

export async function fetchEfectividadeFromFirestore(
  maxItems: number = 5000,
  _options?: { fromServer?: boolean }
): Promise<any[]> {
  const safeMax = Math.min(Math.max(maxItems, 50), 10000);
  if (isSupabaseConfigured()) {
    return cachedSupabaseCollectionRead<any>(
      EFECTIVIDADE_COL,
      { maxItems: safeMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<any>(EFECTIVIDADE_COL, {
          pageSize: 200,
          maxItems: safeMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { fromServer: _options?.fromServer, maxItems: safeMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(EFECTIVIDADE_COL);
    return rows.slice(0, safeMax);
  }
  return [];
}

export function subscribeToEfectividade(onUpdate: (records: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      EFECTIVIDADE_COL,
      { limitCount: 250, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

// ============================================================================
// 8B. DECLARAÇÃO DE SERVIÇO - SUPABASE CLOUD STORE (INDEPENDENT OF EFECTIVIDADE)
// ============================================================================

export async function saveDeclaracaoServicoToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(record.id || record.ref || record.bi || record.agente);
    if (!docId) return { ok: false, error: 'Identificador da declaração de serviço inválido.' };
    removeEntityTombstone(DECLARACAO_SERVICO_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(DECLARACAO_SERVICO_COL, docId, payload, false));
      markEntityCloudSynced(DECLARACAO_SERVICO_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(DECLARACAO_SERVICO_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(DECLARACAO_SERVICO_COL, docId, payload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar declaração de serviço no servidor.';
        notifyCloudWriteError(DECLARACAO_SERVICO_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      invalidateFirestoreReadCache(DECLARACAO_SERVICO_COL);
      return { ok: true, id: docId };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(DECLARACAO_SERVICO_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, DECLARACAO_SERVICO_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar declaração de serviço no Supabase.');
    notifyCloudWriteError(DECLARACAO_SERVICO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteDeclaracaoServicoFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(DECLARACAO_SERVICO_COL, docId, { recordTombstone: true });
      addEntityTombstone(DECLARACAO_SERVICO_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(DECLARACAO_SERVICO_COL, docId).catch(() => {});
      }
      incrementDashboardStats({ totalDeclaracaoServico: -1 }).catch(() => {});
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(DECLARACAO_SERVICO_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(DECLARACAO_SERVICO_COL, delRes.error || 'Erro ao eliminar declaração de serviço no servidor.');
        return;
      }
      addEntityTombstone(DECLARACAO_SERVICO_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, DECLARACAO_SERVICO_COL);
    notifyCloudWriteError(DECLARACAO_SERVICO_COL, formatCloudWriteError(error, 'Erro ao eliminar declaração de serviço no Supabase.'));
  }
}

export async function clearAllDeclaracaoServicoFromFirestore(): Promise<number> {
  if (isSupabaseConfigured()) {
    const deleted = await supabaseDeleteAllFiltered(DECLARACAO_SERVICO_COL);
    deleted.forEach((d) => addEntityTombstone(DECLARACAO_SERVICO_COL, d.id));
    if (deleted.length > 0) incrementDashboardStats({ totalDeclaracaoServico: -deleted.length }).catch(() => {});
    return deleted.length;
  }
  return 0;
}

export async function fetchDeclaracaoServicoFromFirestore(
  maxItems: number = 2000,
  _options?: { fromServer?: boolean }
): Promise<any[]> {
  const safeMax = Math.min(Math.max(maxItems, 50), 5000);
  if (isSupabaseConfigured()) {
    return cachedSupabaseCollectionRead<any>(
      DECLARACAO_SERVICO_COL,
      { maxItems: safeMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<any>(DECLARACAO_SERVICO_COL, {
          pageSize: 200,
          maxItems: safeMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { fromServer: _options?.fromServer, maxItems: safeMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(DECLARACAO_SERVICO_COL);
    return rows.slice(0, safeMax);
  }
  return [];
}

export function subscribeToDeclaracaoServico(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      DECLARACAO_SERVICO_COL,
      { limitCount: 200, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  return () => {};
}

// ============================================================================
// 9. MINI-PAUTAS & GRADES - SUPABASE CLOUD STORE
// ============================================================================

function prepareMiniPautaDoc(record: Record<string, any>): { docId: string; payload: Record<string, any> } | null {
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
  if (!docId) return null;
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
  return { docId, payload };
}

export async function saveMiniPautaToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  try {
    const prepared = prepareMiniPautaDoc(record);
    if (!prepared) return { ok: false, error: 'Identificador da mini-pauta inválido.' };
    const { docId, payload } = prepared;
    if (isSupabaseConfigured()) {
      // Gravação directa e enxuta na tabela principal `grades` preservando estado offline/queued
      const writeRes = await awaitCloudWrite(supabaseSetDocDetailed(GRADES_COL, docId, payload, false));
      if (!writeRes.ok) {
        throw buildTypedCloudError(
          writeRes,
          'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.'
        );
      }
      markEntityCloudSynced(GRADES_COL, docId);
      if (writeRes.offline || writeRes.queued) {
        return {
          ok: true,
          id: docId,
          offline: Boolean(writeRes.offline),
          queued: Boolean(writeRes.queued),
        };
      }
      // Espelho assíncrono em lote nas tabelas relacionais secundárias (mini_pautas_disciplinas, mini_pautas_trimestrais, notas_alunos)
      void syncMiniPautaBundleToSupabase(payload).catch((err) =>
        console.warn('[Grades] Falha no espelho pedagógico secundário:', err)
      );
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(GRADES_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(GRADES_COL, docId, payload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
        notifyCloudWriteError(GRADES_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id: docId };
    }
    console.warn('[Grades] Sincronização remota não configurada; mantendo rascunho local.');
    const cfgErr = 'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
    notifyCloudWriteError(GRADES_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error: any) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, GRADES_COL);
    console.warn('[Grades] Erro técnico ao gravar mini-pauta:', {
      code: error?.code,
      message: error?.message,
      details: error?.details,
      hint: error?.hint,
    });
    const friendlyErr =
      'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
    notifyCloudWriteError(GRADES_COL, friendlyErr, {
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
    });
    return {
      ok: false,
      error: friendlyErr,
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
    };
  }
}

/**
 * Grava várias mini-pautas em LOTE ÚNICO na tabela `grades` (1 único upsert)
 * e sincroniza em paralelo o espelho em lote em `mini_pautas_disciplinas`, `mini_pautas_trimestrais` e `notas_alunos`.
 */
export async function saveMiniPautasBatchToFirestore(records: Record<string, any>[]): Promise<CloudWriteResult> {
  try {
    if (!Array.isArray(records) || records.length === 0) return { ok: true };
    const prepared = records
      .map((r) => prepareMiniPautaDoc(r))
      .filter((p): p is { docId: string; payload: Record<string, any> } => Boolean(p));
    if (prepared.length === 0) return { ok: true };

    const gradeEntries = prepared.map((p) => ({ id: p.docId, data: p.payload }));
    const payloads = prepared.map((p) => p.payload);

    if (!isSupabaseConfigured()) {
      if (isExpressApiAvailable()) {
        const batchRes = await persistBatchToExpressApi(GRADES_COL, gradeEntries);
        if (!batchRes.ok) {
          const errMsg = 'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
          notifyCloudWriteError(GRADES_COL, errMsg);
          return { ok: false, error: errMsg };
        }
        return { ok: true };
      }
      console.warn('[Grades Batch] Sincronização remota não configurada; mantendo rascunho local.');
      const cfgErr = 'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
      notifyCloudWriteError(GRADES_COL, cfgErr);
      return { ok: false, error: cfgErr };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      for (const entry of gradeEntries) {
        await supabaseSetDocDetailed(GRADES_COL, entry.id, entry.data, false);
      }
      return { ok: true, offline: true, queued: true };
    }

    const gradesRes = await awaitCloudWrite(
      supabaseBatchUpsertDetailed(GRADES_COL, gradeEntries, { batchSize: 100, confirmCount: false })
    );

    if (gradesRes.errors.length > 0) {
      console.warn('[Grades Batch] Falha ao sincronizar lote de notas:', gradesRes.errors);
      const errMsg = 'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
      notifyCloudWriteError(GRADES_COL, errMsg);
      return { ok: false, error: errMsg };
    }

    if (isExpressApiAvailable()) {
      void persistBatchToExpressApi(GRADES_COL, gradeEntries).catch(() => {});
    }

    // Espelho em lote nas tabelas secundárias (1 pedido por tabela em paralelo, sem bloquear a confirmação principal)
    void syncMiniPautaBundlesBatchToSupabase(payloads).catch((err) =>
      console.warn('[Grades] Falha no espelho pedagógico em lote:', err)
    );
    return { ok: true };
  } catch (error: any) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, GRADES_COL);
    console.warn('[Grades Batch] Erro técnico ao gravar lote de notas:', {
      code: error?.code,
      message: error?.message,
      details: error?.details,
      hint: error?.hint,
    });
    const friendlyErr =
      'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
    notifyCloudWriteError(GRADES_COL, friendlyErr, {
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
    });
    return {
      ok: false,
      error: friendlyErr,
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
    };
  }
}

export async function fetchMiniPautasFromFirestore(limitCount: number = 60): Promise<any[]> {
  const boundedMax = Math.min(Math.max(limitCount, 20), 120);
  if (isSupabaseConfigured()) {
    return cachedSupabaseCollectionRead<any>(
      GRADES_COL,
      { maxItems: boundedMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<any>(GRADES_COL, {
          maxItems: boundedMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { maxItems: boundedMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(GRADES_COL);
    return rows.slice(0, boundedMax);
  }
  return [];
}

export function subscribeToMiniPautas(onUpdate: (records: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      GRADES_COL,
      { limitCount: 250, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

// ============================================================================
// 10. ATTENDANCE (ASSIDUIDADE DE ALUNOS E PROFESSORES) - SUPABASE CLOUD STORE
// ============================================================================

export async function saveAttendanceToFirestore(
  record: Record<string, any>,
  kind: 'student' | 'teacher'
): Promise<void> {
  try {
    const targetId = kind === 'student' ? record.studentId : record.teacherId;
    const docId = sanitizeDocId(`${kind}_${targetId}_${record.date}`);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, attendanceKind: kind, docId, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(ATTENDANCE_COL, docId, payload, false));
      markEntityCloudSynced(ATTENDANCE_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(ATTENDANCE_COL, docId, payload).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(ATTENDANCE_COL, docId, payload);
      if (!res.ok) notifyCloudWriteError(ATTENDANCE_COL, res.error || 'Erro ao gravar assiduidade no servidor.');
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ATTENDANCE_COL);
    console.warn('[Attendance] Falha ao sincronizar assiduidade:', error);
    notifyCloudWriteError(
      ATTENDANCE_COL,
      'Não foi possível confirmar o envio da assiduidade agora, mas o registo continua protegido neste dispositivo.'
    );
  }
}

export async function deleteAttendanceFromFirestore(
  targetId: string,
  date: string,
  kind: 'student' | 'teacher'
): Promise<void> {
  try {
    const docId = sanitizeDocId(`${kind}_${targetId}_${date}`);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(ATTENDANCE_COL, docId, { recordTombstone: false });
      return;
    }
  } catch (error) {
    console.warn('[Attendance] Falha ao reverter registo de assiduidade na nuvem:', error);
  }
}

export async function saveBatchAttendanceToFirestore(
  records: Record<string, any>[],
  kind: 'student' | 'teacher'
): Promise<void> {
  try {
    if (!Array.isArray(records) || records.length === 0) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    const entries = records
      .map((record) => {
        const targetId = kind === 'student' ? record.studentId : record.teacherId;
        const docId = sanitizeDocId(`${kind}_${targetId}_${record.date}`);
        if (!docId) return null;
        return {
          id: docId,
          data: cleanObject({ ...record, attendanceKind: kind, docId, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso }),
        };
      })
      .filter(Boolean) as Array<{ id: string; data: Record<string, any> }>;
    if (isSupabaseConfigured()) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        for (const entry of entries) {
          await supabaseSetDocDetailed(ATTENDANCE_COL, entry.id, entry.data, false);
        }
        return;
      }
      const batchRes = await supabaseBatchUpsertDetailed(ATTENDANCE_COL, entries, {
        batchSize: 100,
        confirmCount: false,
      });
      if (batchRes.errors.length > 0) {
        console.warn('[Attendance Batch] Erro ao gravar assiduidade em lote:', batchRes.errors);
        notifyCloudWriteError(
          ATTENDANCE_COL,
          'Não foi possível confirmar o envio em lote da assiduidade agora, mas os registos locais continuam protegidos.'
        );
      }
      if (isExpressApiAvailable()) {
        void persistBatchToExpressApi(ATTENDANCE_COL, entries).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await persistBatchToExpressApi(ATTENDANCE_COL, entries);
      if (!res.ok) {
        notifyCloudWriteError(
          ATTENDANCE_COL,
          'Não foi possível confirmar o envio em lote da assiduidade agora, mas os registos locais continuam protegidos.'
        );
      }
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ATTENDANCE_COL);
    console.warn('[Attendance Batch] Falha ao gravar assiduidade em lote:', error);
    notifyCloudWriteError(
      ATTENDANCE_COL,
      'Não foi possível confirmar o envio em lote da assiduidade agora, mas os registos locais continuam protegidos.'
    );
  }
}

export async function fetchAttendanceFromFirestore(limitCount: number = 500): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(ATTENDANCE_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 1000),
      orderField: 'updatedAt',
      orderDirection: 'desc',
    });
  }
  return [];
}

export function subscribeToAttendance(onUpdate: (records: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      ATTENDANCE_COL,
      { limitCount: 300, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

// ============================================================================
// 11. ANNOUNCEMENTS, ROOMS, CLASSES & CHAT - SUPABASE CLOUD STORE
// ============================================================================

export async function saveAnnouncementToFirestore(announcement: SchoolAnnouncement): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(announcement.id);
    if (!docId) return { ok: false, error: 'Identificador do comunicado inválido.' };
    removeEntityTombstone(ANNOUNCEMENTS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...announcement, id: docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(ANNOUNCEMENTS_COL, docId, payload, false));
      markEntityCloudSynced(ANNOUNCEMENTS_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(ANNOUNCEMENTS_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(ANNOUNCEMENTS_COL, docId, payload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar comunicado no servidor.';
        notifyCloudWriteError(ANNOUNCEMENTS_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id: docId };
    }
    return { ok: false, error: 'Supabase não configurado.' };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ANNOUNCEMENTS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar comunicado no Supabase.');
    notifyCloudWriteError(ANNOUNCEMENTS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteAnnouncementFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(ANNOUNCEMENTS_COL, docId, { recordTombstone: true });
      addEntityTombstone(ANNOUNCEMENTS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(ANNOUNCEMENTS_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(ANNOUNCEMENTS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(ANNOUNCEMENTS_COL, delRes.error || 'Erro ao eliminar comunicado no servidor.');
        return;
      }
      addEntityTombstone(ANNOUNCEMENTS_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, ANNOUNCEMENTS_COL);
    notifyCloudWriteError(ANNOUNCEMENTS_COL, formatCloudWriteError(error, 'Erro ao eliminar comunicado no Supabase.'));
  }
}

export async function fetchAnnouncementsFromFirestore(
  limitCount: number = ANNOUNCEMENTS_LIMIT
): Promise<SchoolAnnouncement[]> {
  if (isSupabaseConfigured()) {
    const safeMax = Math.min(Math.max(limitCount, 1), ANNOUNCEMENTS_LIMIT);
    return cachedSupabaseCollectionRead<SchoolAnnouncement>(
      ANNOUNCEMENTS_COL,
      { maxItems: safeMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<SchoolAnnouncement>(ANNOUNCEMENTS_COL, {
          maxItems: safeMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { maxItems: safeMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<SchoolAnnouncement>(ANNOUNCEMENTS_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), ANNOUNCEMENTS_LIMIT));
  }
  return [];
}

export function subscribeToAnnouncements(onUpdate: (list: SchoolAnnouncement[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<SchoolAnnouncement>(
      ANNOUNCEMENTS_COL,
      { limitCount: ANNOUNCEMENTS_LIMIT, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

export async function saveRoomToFirestore(room: DirectorRoom): Promise<void> {
  try {
    const docId = sanitizeDocId(room.id || room.roomNumber);
    if (!docId) return;
    removeEntityTombstone(ROOMS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...room, id: room.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(ROOMS_COL, docId, payload, false));
      markEntityCloudSynced(ROOMS_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(ROOMS_COL, docId, payload).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(ROOMS_COL, docId, payload);
      if (!res.ok) notifyCloudWriteError(ROOMS_COL, res.error || 'Erro ao gravar sala no servidor.');
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, ROOMS_COL);
    notifyCloudWriteError(ROOMS_COL, formatCloudWriteError(error, 'Erro ao gravar sala no Supabase.'));
  }
}

export async function deleteRoomFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(ROOMS_COL, docId, { recordTombstone: true });
      addEntityTombstone(ROOMS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(ROOMS_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(ROOMS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(ROOMS_COL, delRes.error || 'Erro ao eliminar sala no servidor.');
        return;
      }
      addEntityTombstone(ROOMS_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, ROOMS_COL);
    notifyCloudWriteError(ROOMS_COL, formatCloudWriteError(error, 'Erro ao eliminar sala no Supabase.'));
  }
}

export async function fetchRoomsFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<DirectorRoom[]> {
  if (isSupabaseConfigured()) {
    const safeMax = Math.min(Math.max(limitCount, 1), 200);
    return cachedSupabaseCollectionRead<DirectorRoom>(
      ROOMS_COL,
      { maxItems: safeMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<DirectorRoom>(ROOMS_COL, {
          maxItems: safeMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { maxItems: safeMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<DirectorRoom>(ROOMS_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), 200));
  }
  return [];
}

export function subscribeToRooms(onUpdate: (list: DirectorRoom[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<DirectorRoom>(
      ROOMS_COL,
      { limitCount: 200, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

export async function saveClassToFirestore(cls: DirectorClass): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(cls.id || cls.name);
    if (!docId) return { ok: false, error: 'ID da classe inválido.' };
    removeEntityTombstone(CLASSES_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp((cls as any)._updatedAt);
    const payload = cleanObject({ ...cls, id: cls.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(
        Promise.all([
          strictSupabaseSetDoc(CLASSES_COL, docId, payload, false),
          saveTurmaToSupabase({
            id: docId,
            schoolId: (cls as any).schoolId,
            schoolName: (cls as any).schoolName,
            classe: (cls as any).gradeLevel || (cls as any).classe || cls.name,
            periodo: (cls as any).shift || (cls as any).period || (cls as any).periodo || 'Manhã',
            nome: cls.name,
            sala: (cls as any).roomName || (cls as any).roomNumber || (cls as any).sala,
            teacherId: (cls as any).teacherId || (cls as any).directorId,
            teacherName: (cls as any).teacherName || (cls as any).classDirector,
            capacidade: typeof (cls as any).maxStudents === 'number' ? (cls as any).maxStudents : undefined,
            anoLectivo: (cls as any).academicYear || '2025/2026',
            status: (cls as any).status || 'Ativa',
          }),
        ])
      );
      markEntityCloudSynced(CLASSES_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(CLASSES_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(CLASSES_COL, docId, payload);
      if (!res.ok) {
        const msg = res.error || 'Erro ao gravar classe/turma no servidor.';
        notifyCloudWriteError(CLASSES_COL, msg);
        return { ok: false, error: msg };
      }
      markEntityCloudSynced(CLASSES_COL, docId);
    }
    return { ok: true, id: docId };
  } catch (error) {
    const msg = formatCloudWriteError(error, 'Erro ao gravar classe/turma na base de dados.');
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, CLASSES_COL);
    notifyCloudWriteError(CLASSES_COL, msg);
    return { ok: false, error: msg };
  }
}

export async function deleteClassFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await Promise.all([
        strictSupabaseDeleteDoc(CLASSES_COL, docId, { recordTombstone: true }),
        deleteTurmaFromSupabase(docId),
      ]);
      addEntityTombstone(CLASSES_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(CLASSES_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(CLASSES_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(CLASSES_COL, delRes.error || 'Erro ao eliminar classe/turma no servidor.');
        return;
      }
      addEntityTombstone(CLASSES_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, CLASSES_COL);
    notifyCloudWriteError(CLASSES_COL, formatCloudWriteError(error, 'Erro ao eliminar classe/turma no Supabase.'));
  }
}

export async function fetchClassesFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<DirectorClass[]> {
  if (isSupabaseConfigured()) {
    const safeMax = Math.min(Math.max(limitCount, 1), 200);
    return cachedSupabaseCollectionRead<DirectorClass>(
      CLASSES_COL,
      { maxItems: safeMax, orderField: 'updatedAt', orderDirection: 'desc' },
      () =>
        supabaseFetchCollectionPaginated<DirectorClass>(CLASSES_COL, {
          maxItems: safeMax,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        }),
      { maxItems: safeMax }
    );
  }
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<DirectorClass>(CLASSES_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), 200));
  }
  return [];
}

export function subscribeToClasses(onUpdate: (list: DirectorClass[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<DirectorClass>(
      CLASSES_COL,
      { limitCount: 200, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
}

export async function saveChatMessageToFirestore(message: ChatMessage): Promise<void> {
  try {
    const docId = sanitizeDocId(message.id);
    if (!docId) return;
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...message, id: docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(CHAT_MESSAGES_COL, docId, payload, false));
      markEntityCloudSynced(CHAT_MESSAGES_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(CHAT_MESSAGES_COL, docId, payload).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(CHAT_MESSAGES_COL, docId, payload);
      if (!res.ok) notifyCloudWriteError(CHAT_MESSAGES_COL, res.error || 'Erro ao enviar mensagem no servidor.');
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, CHAT_MESSAGES_COL);
    notifyCloudWriteError(CHAT_MESSAGES_COL, formatCloudWriteError(error, 'Erro ao enviar mensagem no Supabase.'));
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
  return () => {};
}

// ============================================================================
// 11B. GUIAS DE FÉRIAS & GUIAS DE COLOCAÇÃO - SUPABASE CLOUD STORE
// ============================================================================

export async function saveGuiaFeriasToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(record.id || `${record.ng || ''}_${record.ang || ''}_${record.agente || ''}`);
    if (!docId) return { ok: false, error: 'Identificador da guia de férias inválido.' };
    removeEntityTombstone(GUIAS_FERIAS_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(GUIAS_FERIAS_COL, docId, payload, false));
      markEntityCloudSynced(GUIAS_FERIAS_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(GUIAS_FERIAS_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(GUIAS_FERIAS_COL, docId, payload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar guia de férias no servidor.';
        notifyCloudWriteError(GUIAS_FERIAS_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id: docId };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(GUIAS_FERIAS_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, GUIAS_FERIAS_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar guia de férias no Supabase.');
    notifyCloudWriteError(GUIAS_FERIAS_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteGuiaFeriasFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(GUIAS_FERIAS_COL, docId, { recordTombstone: true });
      addEntityTombstone(GUIAS_FERIAS_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(GUIAS_FERIAS_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(GUIAS_FERIAS_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(GUIAS_FERIAS_COL, delRes.error || 'Erro ao eliminar guia de férias no servidor.');
        return;
      }
      addEntityTombstone(GUIAS_FERIAS_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, GUIAS_FERIAS_COL);
    notifyCloudWriteError(GUIAS_FERIAS_COL, formatCloudWriteError(error, 'Erro ao eliminar guia de férias no Supabase.'));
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
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(GUIAS_FERIAS_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), 200));
  }
  return [];
}

export function subscribeToGuiasFerias(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      GUIAS_FERIAS_COL,
      { limitCount: 150, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  return () => {};
}

export async function saveGuiaColocacaoToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(record.id || `${record.num || ''}_${record.ano || ''}_${record.agente || ''}`);
    if (!docId) return { ok: false, error: 'Identificador da guia de colocação inválido.' };
    removeEntityTombstone(GUIAS_COLOCACAO_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(GUIAS_COLOCACAO_COL, docId, payload, false));
      markEntityCloudSynced(GUIAS_COLOCACAO_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(GUIAS_COLOCACAO_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(GUIAS_COLOCACAO_COL, docId, payload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar guia de colocação no servidor.';
        notifyCloudWriteError(GUIAS_COLOCACAO_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id: docId };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(GUIAS_COLOCACAO_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, GUIAS_COLOCACAO_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar guia de colocação no Supabase.');
    notifyCloudWriteError(GUIAS_COLOCACAO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteGuiaColocacaoFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(GUIAS_COLOCACAO_COL, docId, { recordTombstone: true });
      addEntityTombstone(GUIAS_COLOCACAO_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(GUIAS_COLOCACAO_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(GUIAS_COLOCACAO_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(GUIAS_COLOCACAO_COL, delRes.error || 'Erro ao eliminar guia de colocação no servidor.');
        return;
      }
      addEntityTombstone(GUIAS_COLOCACAO_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, GUIAS_COLOCACAO_COL);
    notifyCloudWriteError(GUIAS_COLOCACAO_COL, formatCloudWriteError(error, 'Erro ao eliminar guia de colocação no Supabase.'));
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
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(GUIAS_COLOCACAO_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), 200));
  }
  return [];
}

export function subscribeToGuiasColocacao(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      GUIAS_COLOCACAO_COL,
      { limitCount: 150, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  return () => {};
}

export async function saveFichaAvaliacaoToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(record.id || `${record.agente || ''}_${record.dataAval || ''}`);
    if (!docId) return { ok: false, error: 'Identificador da ficha de avaliação inválido.' };
    removeEntityTombstone(FICHAS_AVALIACAO_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp();
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(FICHAS_AVALIACAO_COL, docId, payload, false));
      markEntityCloudSynced(FICHAS_AVALIACAO_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(FICHAS_AVALIACAO_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const expressRes = await persistEntityToExpressApi(FICHAS_AVALIACAO_COL, docId, payload);
      if (!expressRes.ok) {
        const errMsg = expressRes.error || 'Erro ao gravar ficha de avaliação no servidor.';
        notifyCloudWriteError(FICHAS_AVALIACAO_COL, errMsg);
        return { ok: false, error: errMsg };
      }
      return { ok: true, id: docId };
    }
    const cfgErr = 'Supabase não configurado.';
    notifyCloudWriteError(FICHAS_AVALIACAO_COL, cfgErr);
    return { ok: false, error: cfgErr };
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, FICHAS_AVALIACAO_COL);
    const errMsg = formatCloudWriteError(error, 'Erro ao gravar ficha de avaliação no Supabase.');
    notifyCloudWriteError(FICHAS_AVALIACAO_COL, errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function deleteFichaAvaliacaoFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(FICHAS_AVALIACAO_COL, docId, { recordTombstone: true });
      addEntityTombstone(FICHAS_AVALIACAO_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(FICHAS_AVALIACAO_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(FICHAS_AVALIACAO_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(FICHAS_AVALIACAO_COL, delRes.error || 'Erro ao eliminar ficha de avaliação no servidor.');
        return;
      }
      addEntityTombstone(FICHAS_AVALIACAO_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, FICHAS_AVALIACAO_COL);
    notifyCloudWriteError(FICHAS_AVALIACAO_COL, formatCloudWriteError(error, 'Erro ao eliminar ficha de avaliação no Supabase.'));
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
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(FICHAS_AVALIACAO_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), 200));
  }
  return [];
}

export function subscribeToFichasAvaliacao(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      FICHAS_AVALIACAO_COL,
      { limitCount: 150, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  return () => {};
}

export async function saveCadastroDocenteToFirestore(record: Record<string, any>): Promise<CloudWriteResult> {
  try {
    const docId = sanitizeDocId(record.id || `${record.numNota || ''}_${record.bi || ''}_${record.nome || ''}`);
    if (!docId) return { ok: false, error: 'ID de cadastro docente inválido.' };
    removeEntityTombstone(CADASTRO_DOCENTE_COL, docId);
    const { nowTs, nowIso } = resolveNowTimestamp(record._updatedAt);
    const payload = cleanObject({ ...record, id: record.id || docId, _updatedAt: nowTs, updatedAt: nowIso });
    if (isSupabaseConfigured()) {
      await awaitCloudWrite(strictSupabaseSetDoc(CADASTRO_DOCENTE_COL, docId, payload, false));
      markEntityCloudSynced(CADASTRO_DOCENTE_COL, docId);
      if (isExpressApiAvailable()) {
        void persistEntityToExpressApi(CADASTRO_DOCENTE_COL, docId, payload).catch(() => {});
      }
      return { ok: true, id: docId };
    }
    if (isExpressApiAvailable()) {
      const res = await persistEntityToExpressApi(CADASTRO_DOCENTE_COL, docId, payload);
      if (!res.ok) {
        const msg = res.error || 'Erro ao gravar cadastro docente no servidor.';
        notifyCloudWriteError(CADASTRO_DOCENTE_COL, msg);
        return { ok: false, error: msg };
      }
      markEntityCloudSynced(CADASTRO_DOCENTE_COL, docId);
    }
    return { ok: true, id: docId };
  } catch (error) {
    const msg = formatCloudWriteError(error, 'Erro ao gravar cadastro docente na base de dados.');
    logFirestorePermissionOrQuotaError(error, OperationType.WRITE, CADASTRO_DOCENTE_COL);
    notifyCloudWriteError(CADASTRO_DOCENTE_COL, msg);
    return { ok: false, error: msg };
  }
}

export async function deleteCadastroDocenteFromFirestore(id: string): Promise<void> {
  try {
    const docId = sanitizeDocId(id);
    if (!docId) return;
    if (isSupabaseConfigured()) {
      await strictSupabaseDeleteDoc(CADASTRO_DOCENTE_COL, docId, { recordTombstone: true });
      addEntityTombstone(CADASTRO_DOCENTE_COL, docId, true);
      if (isExpressApiAvailable()) {
        void deleteEntityFromExpressApi(CADASTRO_DOCENTE_COL, docId).catch(() => {});
      }
      return;
    }
    if (isExpressApiAvailable()) {
      const delRes = await deleteEntityFromExpressApi(CADASTRO_DOCENTE_COL, docId);
      if (!delRes.ok) {
        notifyCloudWriteError(CADASTRO_DOCENTE_COL, delRes.error || 'Erro ao eliminar cadastro docente no servidor.');
        return;
      }
      addEntityTombstone(CADASTRO_DOCENTE_COL, docId, true);
    }
    return;
  } catch (error) {
    logFirestorePermissionOrQuotaError(error, OperationType.DELETE, CADASTRO_DOCENTE_COL);
    notifyCloudWriteError(CADASTRO_DOCENTE_COL, formatCloudWriteError(error, 'Erro ao eliminar cadastro docente no Supabase.'));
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
  if (isExpressApiAvailable()) {
    const rows = await fetchCollectionFromExpressApi<any>(CADASTRO_DOCENTE_COL);
    return rows.slice(0, Math.min(Math.max(limitCount, 1), 200));
  }
  return [];
}

export function subscribeToCadastroDocente(
  onUpdate: (records: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      CADASTRO_DOCENTE_COL,
      { limitCount: 150, orderField: 'updatedAt', orderDirection: 'desc' },
      onUpdate,
      onError
    );
  }
  return () => {};
}

export async function fetchAuditLogsFromFirestore(limitCount: number = PAGINATION_PAGE_SIZE): Promise<any[]> {
  if (isSupabaseConfigured()) {
    return supabaseFetchCollectionPaginated<any>(AUDIT_LOGS_COL, {
      maxItems: Math.min(Math.max(limitCount, 1), 200),
      orderField: 'timestamp',
      orderDirection: 'desc',
    });
  }
  return [];
}

export function subscribeToAuditLogs(onUpdate: (logs: any[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      AUDIT_LOGS_COL,
      { limitCount: REALTIME_LISTENER_LIMIT, orderField: 'timestamp', orderDirection: 'desc' },
      onUpdate
    );
  }
  return () => {};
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
  return [];
}

export function subscribeToTombstones(onUpdate: (keys: string[]) => void): Unsubscribe {
  if (isSupabaseConfigured()) {
    return supabaseSubscribeCollection<any>(
      TOMBSTONES_COL,
      { limitCount: 150, orderField: 'updatedAt', orderDirection: 'desc' },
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
  return () => {};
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
  const cacheKey = `${colKey}::${scopeTag}`;
  const table = resolveSupabaseTable(colKey);
  const policyTtl = getTableSyncPolicy(table).ttlMs;
  const effectiveTtlMs = Math.max(10_000, ttlMs);
  const receiptTtlMs = Math.max(effectiveTtlMs, policyTtl);
  const lastAt = hydratedCollectionAt.get(cacheKey) || 0;
  if (lastAt > 0 && Date.now() - lastAt < effectiveTtlMs) return;
  hydratedCollectionAt.set(cacheKey, Date.now());
  const swrKey = buildSwrKey(table, { scopeTag, hydrate: true });

  // Verifica recibo leve no localStorage: se fresco após F5 e há cache em IndexedDB, evita GET ao Supabase
  const receiptFresh = isSyncReceiptFresh(table, scopeTag, receiptTtlMs);
  swrFetch<T>({
    table,
    key: swrKey,
    fetcher: async () => {
      const freshData = await fetcher();
      if (Array.isArray(freshData)) {
        const shieldedArr = applyLocalWriteShieldToList(
          table,
          freshData as Array<Record<string, any>>
        );
        // Nunca gravar recibo de 0 registos: uma falha transitória ou atraso de RLS jamais deve
        // congelar a coleção como vazia durante o TTL!
        if (shieldedArr.length > 0) {
          const cursorIso = extractMaxUpdatedAtIso(shieldedArr) || new Date().toISOString();
          recordSyncReceipt(table, {
            scopeId: scopeTag,
            cursorUpdatedAt: cursorIso,
            etag: computeCollectionReceiptEtag(shieldedArr, cursorIso),
            count: shieldedArr.length,
          });
        } else {
          hydratedCollectionAt.delete(cacheKey);
        }
        return shieldedArr as unknown as T;
      }
      return freshData;
    },
    freshTtlMs: receiptFresh ? effectiveTtlMs : 0,
    onData: (data) => {
      if (data !== undefined && data !== null) {
        onData(data);
      }
    },
  }).catch(() => {
    hydratedCollectionAt.delete(cacheKey);
  });
}

function ensureLiveSubscription(
  colKey: string,
  scopeTag: string,
  subscribeFn: () => Unsubscribe
): void {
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
    // Lazy Loading estrito: o Dashboard carrega APENAS contadores exatos (.select('*', { count: 'exact', head: true }))
    // sem descarregar tabelas completas no arranque.
    return new Set<string>();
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

let coalescedDataSyncedTimer: ReturnType<typeof setTimeout> | null = null;
function dispatchCoalescedDataSynced(): void {
  if (typeof window === 'undefined') return;
  if (coalescedDataSyncedTimer !== null) return;
  coalescedDataSyncedTimer = setTimeout(() => {
    coalescedDataSyncedTimer = null;
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  }, 60);
}

export function initViewScopedRealtimeSync(
  scope?: RealtimeSyncScope,
  _onError?: (err: unknown) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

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

  // Keep live listeners warm across tab switches for the SAME school scope (zero re-bootstrap / zero localStorage merge storms!).
  // Tear down ONLY subscriptions whose school scope changed, or evict oldest entries if active subs exceed a safe cap (10).
  const MAX_WARM_LIVE_SUBS = 10;
  for (const [colKey, entry] of Array.from(activeLiveCollectionSubs.entries())) {
    if (entry.scopeTag !== scopeTag) {
      try {
        entry.unsub();
      } catch {}
      activeLiveCollectionSubs.delete(colKey);
    }
  }
  if (activeLiveCollectionSubs.size > MAX_WARM_LIVE_SUBS) {
    for (const [colKey, entry] of Array.from(activeLiveCollectionSubs.entries())) {
      if (activeLiveCollectionSubs.size <= MAX_WARM_LIVE_SUBS) break;
      if (!enabledCols.has(colKey)) {
        try {
          entry.unsub();
        } catch {}
        activeLiveCollectionSubs.delete(colKey);
      }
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
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            const createTeacherIndex = <T extends Record<string, any>>(list: T[]) => {
              const byId = new Map<string, number>();
              const byBase = new Map<string, number>();
              const byBi = new Map<string, number>();
              const byEmail = new Map<string, number>();
              const byName = new Map<string, number[]>();

              const index = (idx: number, ex: T) => {
                const eId = String(ex.id || '').trim().toLowerCase();
                if (eId && !byId.has(eId)) byId.set(eId, idx);
                const eBase = stripTId(eId);
                if (eBase.length >= 4 && !byBase.has(eBase)) byBase.set(eBase, idx);
                const eBi = String(ex.biNif || ex.bi || ex.registrationData?.biNif || '').trim().replace(/\s+/g, '').toLowerCase();
                if (eBi.length >= 5 && eBi !== '004928172me041' && !byBi.has(eBi)) byBi.set(eBi, idx);
                const eEmail = String(ex.email || ex.registrationData?.email || '').trim().toLowerCase();
                if (!isGenEmail(eEmail) && !byEmail.has(eEmail)) byEmail.set(eEmail, idx);
                const eName = norm(ex.nomeCompleto || ex.name || ex.registrationData?.nomeCompleto || '');
                if (eName.length >= 4) {
                  const bucket = byName.get(eName);
                  if (bucket) {
                    if (!bucket.includes(idx)) bucket.push(idx);
                  } else {
                    byName.set(eName, [idx]);
                  }
                }
              };

              const find = (cand: {
                id?: string;
                biNif?: string;
                bi?: string;
                email?: string;
                name?: string;
                schoolId?: string;
                schoolName?: string;
              }): number => {
                const cId = String(cand.id || '').trim().toLowerCase();
                if (cId && byId.has(cId)) return byId.get(cId)!;
                const cBase = stripTId(cId);
                if (cBase.length >= 4 && byBase.has(cBase)) return byBase.get(cBase)!;
                const cBi = String(cand.biNif || cand.bi || '').trim().replace(/\s+/g, '').toLowerCase();
                if (cBi.length >= 5 && cBi !== '004928172me041' && byBi.has(cBi)) return byBi.get(cBi)!;
                const cEmail = String(cand.email || '').trim().toLowerCase();
                if (!isGenEmail(cEmail) && byEmail.has(cEmail)) return byEmail.get(cEmail)!;
                const cName = norm(cand.name || '');
                if (cName.length >= 4) {
                  const bucket = byName.get(cName);
                  if (bucket) {
                    const cSchool = String(cand.schoolName || '').trim();
                    const cSchoolId = String(cand.schoolId || '').trim();
                    for (const idx of bucket) {
                      const ex = list[idx] as any;
                      if (!ex) continue;
                      const eSchool = String(ex.nomeEscola || ex.schoolName || ex.registrationData?.nomeEscola || '').trim();
                      if (!cSchool || !eSchool || isPlaceholderSchoolName(cSchool) || isPlaceholderSchoolName(eSchool)) return idx;
                      if (
                        areSameCanonicalSchool(
                          { id: cSchoolId, name: cSchool },
                          { id: ex.escolaId || ex.schoolId || ex.registrationData?.escolaId, name: eSchool }
                        )
                      ) {
                        return idx;
                      }
                    }
                  }
                }
                return -1;
              };

              return { find, index };
            };

            const regIndex = createTeacherIndex(regList);
            const adminIndex = createTeacherIndex(adminList);
            const dirIndex = createTeacherIndex(dirList);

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

              const regIdx = regIndex.find(candMeta);
              const existingReg = regIdx >= 0 ? regList[regIdx] : undefined;
              const adminIdx = adminIndex.find(candMeta);
              const existingAdmin = adminIdx >= 0 ? adminList[adminIdx] : undefined;
              const dirIdx = dirIndex.find(candMeta);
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

              const schedCandidates = [
                { sched: item.schedule, ts: Number(item._scheduleUpdatedAt || 0) },
                { sched: regData?.schedule, ts: Number(regData?._scheduleUpdatedAt || 0) },
                { sched: existingReg?.schedule, ts: Number(existingReg?._scheduleUpdatedAt || 0) },
                { sched: existingDir?.schedule, ts: Number(existingDir?._scheduleUpdatedAt || 0) },
                { sched: existingAdmin?.schedule, ts: Number(existingAdmin?._scheduleUpdatedAt || 0) },
                { sched: existingAdmin?.registrationData?.schedule, ts: Number(existingAdmin?.registrationData?._scheduleUpdatedAt || 0) },
              ].filter((c) => Array.isArray(c.sched));
              let resolvedSchedule: any[] = [];
              let resolvedScheduleUpdatedAt = 0;
              if (schedCandidates.length > 0) {
                const maxSchedTs = Math.max(...schedCandidates.map((c) => c.ts));
                if (maxSchedTs > 0) {
                  const winner = schedCandidates.find((c) => c.ts === maxSchedTs)!;
                  resolvedSchedule = normalizeTeacherSchedule(winner.sched);
                  resolvedScheduleUpdatedAt = maxSchedTs;
                } else {
                  const firstNonEmpty = schedCandidates.find((c) => c.sched.length > 0) || schedCandidates[0];
                  resolvedSchedule = normalizeTeacherSchedule(firstNonEmpty.sched);
                }
              }

              const itemTeacherTs = Math.max(extractRecordUpdatedTs(item), extractRecordUpdatedTs(regData));
              const existingTeacherTs = Math.max(
                extractRecordUpdatedTs(existingAdmin),
                extractRecordUpdatedTs(existingReg),
                extractRecordUpdatedTs(existingDir)
              );
              // Precedência rigorosa por timestamp: um snapshot remoto antigo JAMAIS reverte uma edição local mais recente
              if (
                existingAdmin &&
                existingTeacherTs > 0 &&
                itemTeacherTs > 0 &&
                existingTeacherTs > itemTeacherTs
              ) {
                return;
              }
              const maxTeacherTs = Math.max(itemTeacherTs, existingTeacherTs, resolvedAsgTs);

              let savedReg: TeacherRegistrationData | undefined;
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
                  schedule: resolvedSchedule,
                  ...(resolvedScheduleUpdatedAt > 0 ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt } : {}),
                  _clearAssignments: resolvedClearAssignments,
                  ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
                  ...(maxTeacherTs > 0 ? { _updatedAt: maxTeacherTs } : {}),
                  primaryGradeClass: primaryTurmaEntry ? primaryTurmaEntry.gradeClass : '',
                  primaryRoom: primaryTurmaEntry ? primaryTurmaEntry.room : '',
                  primaryTurma: primaryTurmaEntry ? primaryTurmaEntry.turma : '',
                };
                if (regIdx >= 0) {
                  regList[regIdx] = updatedReg;
                  regIndex.index(regIdx, updatedReg);
                } else {
                  const nextRegIdx = regList.length;
                  regList.push(updatedReg);
                  regIndex.index(nextRegIdx, updatedReg);
                }
                savedReg = updatedReg;
              }

              const latestReg =
                savedReg ||
                existingReg ||
                regData ||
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
              const phone = String(item.phone || item.telefone || latestReg?.telefone || existingDir?.phone || '');
              const email = !isGenEmail(item.email)
                ? String(item.email)
                : String((existingAdmin as any)?.email || latestReg?.email || existingDir?.email || item.email || '');
              const room = String(primaryTurmaEntry?.room || 'A definir');
              const turma = String(primaryTurmaEntry?.turma || '---');

              const resolvedAvatar = String(
                item.avatar ||
                  item.avatarUrl ||
                  item.foto ||
                  latestReg?.avatar ||
                  latestReg?.foto ||
                  existingAdmin?.avatar ||
                  existingAdmin?.foto ||
                  (existingDir as any)?.avatar ||
                  ''
              ).trim();

              const stableId = existingAdmin?.id || existingReg?.id || id || `prof-${Date.now()}`;
              const adminObj: AdminTeacher = {
                ...(existingAdmin || {}),
                id: stableId,
                name: name || existingAdmin?.name || 'Docente',
                phone,
                ...(email ? { email } : {}),
                ...(resolvedAvatar ? { avatar: resolvedAvatar, foto: resolvedAvatar } : {}),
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
                schedule: resolvedSchedule,
                ...(resolvedScheduleUpdatedAt > 0 ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt } : {}),
                _clearAssignments: resolvedClearAssignments,
                ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
                ...(maxTeacherTs > 0 ? { _updatedAt: maxTeacherTs } : {}),
                registrationData: latestReg
                  ? {
                      ...latestReg,
                      schedule: resolvedSchedule,
                      ...(resolvedScheduleUpdatedAt > 0 ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt } : {}),
                      ...(resolvedAvatar ? { avatar: resolvedAvatar, foto: resolvedAvatar } : {}),
                    }
                  : latestReg,
              };
              if (adminIdx >= 0) {
                adminList[adminIdx] = adminObj;
                adminIndex.index(adminIdx, adminObj);
              } else {
                const nextAdminIdx = adminList.length;
                adminList.push(adminObj);
                adminIndex.index(nextAdminIdx, adminObj);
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
                ...(resolvedScheduleUpdatedAt > 0 ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt } : {}),
                ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
                ...(maxTeacherTs > 0 ? { _updatedAt: maxTeacherTs } : {}),
                registrationData: adminObj.registrationData,
                schedule: resolvedSchedule,
              };
              if (dirIdx >= 0) {
                dirList[dirIdx] = dirObj;
                dirIndex.index(dirIdx, dirObj);
              } else {
                const nextDirIdx = dirList.length;
                dirList.push(dirObj);
                dirIndex.index(nextDirIdx, dirObj);
              }
            };

            // Preserva sempre registos locais não-eliminados (tombstones já filtram exclusões legítimas)
            // para que leituras parciais, filtradas por RLS ou sem sessão nunca façam listas caírem de 50 -> 4.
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
                    const matchedAdmin = adminList[adminIndex.find({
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
                        schedule: matchedAdmin.schedule || [],
                        _scheduleUpdatedAt: (matchedAdmin as any)._scheduleUpdatedAt,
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
              postSigreBroadcast({
                type: 'TEACHER_ASSIGNMENTS_UPDATED',
                timestamp: Date.now(),
              });
              window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
              dispatchCoalescedDataSynced();
            }
          } catch (e) {
            console.warn('[UnifiedSync] Erro ao unificar professores:', e);
          }
        },
        scopedSchoolId || scopedSchoolName
          ? { schoolId: scopedSchoolId, schoolName: scopedSchoolName, limitCount: 1500 }
          : { limitCount: 2500 }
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
                  item.telefone || item.registrationData?.telefone || prevReg?.telefone || '',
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

            // Preserva sempre alunos locais não-eliminados para impedir quedas falsas (ex.: 50 -> 4)
            // em leituras parciais, filtradas por RLS ou sem sessão Firebase activa.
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
              dispatchCoalescedDataSynced();
              window.dispatchEvent(new CustomEvent('ucore-students-updated'));
            }
          } catch (e) {
            console.warn('[UnifiedSync] Erro ao unificar alunos:', e);
          }
        },
        scopedSchoolId || scopedSchoolName
          ? { schoolId: scopedSchoolId, schoolName: scopedSchoolName, limitCount: 3000 }
          : { limitCount: 5000 }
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

  // 4. ONE-TIME TTL DIRECTORS & DME STAFF UNIFICATION (limit 500 so no director is truncated)
  if (enabledCols.has('directors')) {
    hydrateOnceWithTtl(
      'directors',
      'global',
      5 * 60_000,
      () => fetchDirectorsFromFirestore(150),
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
              phone: item.phone || item.telefone || regData?.telefone || existingAdmin?.phone || '',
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

          // Preserva sempre directores locais não-eliminados (tombstones já excluem remoções legítimas)
          localReg.forEach(ingestDirector);
          localAdmin.forEach(ingestDirector);
          cloudDirs.forEach(ingestDirector);

          const c1 = safeWriteJsonIfChanged('ucore_registered_directors_v2', Array.from(regMap.values()));
          const c2 = safeWriteJsonIfChanged('ucore_admin_directors', Array.from(adminMap.values()));
          if (c1 || c2) {
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { records: merged } }));
            dispatchCoalescedDataSynced();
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
            window.dispatchEvent(new CustomEvent('sigre-declaracao-servico-updated', { detail: { records: merged } }));
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
        const safeCloudPautas = Array.isArray(cloudPautas) ? cloudPautas : [];
        (Array.isArray(localPautas) ? localPautas : []).forEach((rawLp) => {
          if (!rawLp || isBannedSchoolOrEntity(rawLp)) return;
          const lp = normalizeMiniPautaRecord(rawLp);
          if (!lp) return;
          const k = getKey(lp);
          if (!k) return;
          const existing = map.get(k);
          if (!existing || parseRecordTs(lp) >= parseRecordTs(existing)) {
            map.set(k, lp);
          }
        });
        safeCloudPautas.forEach((rawCp) => {
          if (!rawCp || isBannedSchoolOrEntity(rawCp)) return;
          const cp = normalizeMiniPautaRecord(rawCp);
          if (!cp) return;
          const k = getKey(cp);
          if (!k) return;
          const existing = map.get(k);
          if (!existing) {
            map.set(k, cp);
          } else {
            const localTs = parseRecordTs(existing);
            const cloudTs = parseRecordTs(cp);
            const mergedRaw = cloudTs >= localTs ? { ...existing, ...cp } : { ...cp, ...existing };
            const normalizedMerged = normalizeMiniPautaRecord(mergedRaw) ?? cp;
            map.set(k, normalizedMerged);
          }
        });
        if (safeWriteJsonIfChanged('sigre_teacher_mini_pautas_v5_blank', Array.from(map.values()))) {
          postSigreBroadcast({
            type: 'MINI_PAUTAS_UPDATED',
            timestamp: Date.now(),
          });
          window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
          dispatchCoalescedDataSynced();
        }
      } catch (e) {
        console.warn('[UnifiedSync] Erro ao unificar mini-pautas:', e);
      }
    };

    ensureLiveSubscription('grades', scopeTag, () => subscribeToMiniPautas(mergeAndPersistMiniPautas));
  }

  // 7. ONE-TIME TTL ATTENDANCE (3-min TTL, up to 500 recent records, non-destructive merge)
  if (enabledCols.has('attendance')) {
    hydrateOnceWithTtl(
      'attendance',
      scopeTag,
      3 * 60_000,
      () => fetchAttendanceFromFirestore(500),
      (cloudAttendance) => {
        try {
          const localStudentsAtt = safeReadJsonArray<any>('ucore_student_attendance_records_v2');
          const localTeachersAtt = safeReadJsonArray<any>('ucore_teacher_attendance_records_v2');
          const stuMap = new Map<string, any>();
          const teaMap = new Map<string, any>();

          // Always preserve existing local attendance records so partial cloud windows NEVER erase older days/classes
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
              if (!ca.studentId || !ca.date) return;
              const k = `${ca.studentId}_${ca.date}`;
              const existing = stuMap.get(k);
              // Never overwrite an already-locked record with an unlocked cloud row
              if (existing?.isLocked && !ca.isLocked) return;
              stuMap.set(k, mergeByRealtimeTimestamp(existing, ca));
            } else if (ca.attendanceKind === 'teacher' || ca.teacherId) {
              if (!ca.teacherId || !ca.date) return;
              const k = `${ca.teacherId}_${ca.date}`;
              const existing = teaMap.get(k);
              if (existing?.isLocked && !ca.isLocked) return;
              teaMap.set(k, mergeByRealtimeTimestamp(existing, ca));
            }
          });
          const c1 = safeWriteJsonIfChanged('ucore_student_attendance_records_v2', Array.from(stuMap.values()));
          const c2 = safeWriteJsonIfChanged('ucore_teacher_attendance_records_v2', Array.from(teaMap.values()));
          if (c1 || c2) {
            window.dispatchEvent(new CustomEvent('sigre-attendance-updated', { detail: { kind: 'sync' } }));
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
            dispatchCoalescedDataSynced();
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
    const getTs = (obj: any): number => {
      if (!obj || typeof obj !== 'object') return 0;
      return Math.max(
        Number(obj._cargoUpdatedAt || 0),
        Number(obj._assignmentsUpdatedAt || 0),
        Number(obj._scheduleUpdatedAt || 0),
        Number(obj._updatedAt || 0),
        Number(obj.registrationData?._updatedAt || 0),
        Number(obj.registrationData?._assignmentsUpdatedAt || 0),
        Number(obj.registrationData?._scheduleUpdatedAt || 0),
        Number(
          Date.parse(
            obj.updatedAt || obj.atualizadoEm || obj.actualizadoEm || obj.criadoEm || obj.criado || ''
          ) || 0
        )
      );
    };
    const existingTs = getTs(existing);
    const incomingTs = getTs(raw);
    if (incomingTs > existingTs) {
      map.set(key, { ...existing, ...raw } as T);
    } else {
      map.set(key, { ...raw, ...existing } as T);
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
export async function hydrateAllFromExpressBackup(
  collections?: string[]
): Promise<ForceCloudSyncResult | null> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  if (!isExpressApiAvailable()) return null;
  if (expressBackupHydrationPromise) return expressBackupHydrationPromise;

  const querySuffix =
    Array.isArray(collections) && collections.length > 0
      ? `?collections=${encodeURIComponent(collections.join(','))}`
      : '';

  expressBackupHydrationPromise = (async (): Promise<ForceCloudSyncResult | null> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort('backup-hydration-timeout'), 12000);
    try {
      const res = await fetch(`/api/network/state${querySuffix}`, {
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
  if (!isSupabaseConfigured()) {
    if (isExpressApiAvailable()) {
      const expressRes = await hydrateAllFromExpressBackup();
      if (expressRes?.ok) {
        return expressRes;
      }
      return {
        ok: false,
        error: 'Não foi possível carregar os dados do servidor local.',
      };
    }
    console.warn('[SIGRE] Servidor central não configurado para sincronização remota.');
    return {
      ok: false,
      error: 'O servidor central do SIGRE está indisponível neste momento. Os seus dados locais continuam protegidos.',
    };
  }
  try {
    // Mantém SWR/IndexedDB intactos enquanto actualiza — só limpa caches voláteis de TTL em memória
    firestoreReadTtlCache.clear();
    firestoreInFlightReads.clear();
    hydratedCollectionAt.clear();
    lastStatsServerRefreshAt = 0;

    const roleLower = String(scope?.role || '').toLowerCase();
    const isSchoolScoped =
      roleLower === 'director' || roleLower === 'diretor' || roleLower === 'teacher' || roleLower === 'professor';
    const schoolIdFilter =
      isSchoolScoped && scope?.schoolId ? [{ field: 'schoolId', value: scope.schoolId }] : undefined;

    // Marca d'água global em 1 único pedido (~1 KB): permite saltar tabelas inalteradas
    // ou puxar apenas deltas incrementais, garantindo dados completos com ~85% menos Egress/Logs!
    const watermarks = await fetchSigreTableWatermarks(
      isSchoolScoped ? scope?.schoolId : undefined,
      { force: true }
    ).catch(() => null);

    const runSmartCollectionSync = async <T = any>(
      colName: string,
      storageKey: string,
      opts: { filters?: SupabaseFilter[]; maxItems: number; orderDirection?: 'asc' | 'desc' }
    ): Promise<{ ok: boolean; items: T[]; error?: { code?: string; message?: string } }> => {
      const tbl = resolveSupabaseTable(colName);
      const wm = watermarks?.[tbl];
      const localRows = safeReadJsonArray<T>(storageKey);
      const receipt = getSyncReceipt(tbl, 'all');
      if (wm && localRows.length > 0 && receipt?.cursorUpdatedAt) {
        const wmIso = wm.max_updated_at ? new Date(Date.parse(wm.max_updated_at)).toISOString() : '';
        const localCountEnough = localRows.length >= wm.row_count;
        if ((!wmIso || wmIso <= receipt.cursorUpdatedAt) && localCountEnough) {
          return { ok: true, items: localRows };
        }
        if (wmIso && wmIso > receipt.cursorUpdatedAt && localCountEnough) {
          const delta = await fetchIncrementalRowsSince<T>(colName, receipt.cursorUpdatedAt, {
            filters: opts.filters,
            limit: 500,
          });
          if (delta.ok && delta.items.length < 500) {
            return { ok: true, items: delta.items.length > 0 ? delta.items : localRows };
          }
        }
      }
      return fetchAllRowsWithStatus<T>(colName, {
        filters: opts.filters,
        maxItems: opts.maxItems,
        orderField: 'updatedAt',
        orderDirection: opts.orderDirection || 'desc',
      });
    };

    // Execução com concorrência controlada (4 pedidos em simultâneo) em vez de 24 em rajada,
    // evitando saturar o pool PostgREST e causar timeouts em redes móveis.
    // Usa fetchAllRowsWithStatus para NUNCA sobrescrever dados locais com [] quando uma tabela falhar ou der timeout!
    const syncTasks: Array<{ key: string; run: () => Promise<any> }> = [
      { key: 'schools', run: () => runSmartCollectionSync<AdminSchool>(SCHOOLS_COL, 'ucore_admin_schools', { maxItems: 500 }) },
      { key: 'teachers', run: () => runSmartCollectionSync<any>(TEACHERS_COL, 'ucore_admin_teachers', { filters: schoolIdFilter, maxItems: 2500 }) },
      { key: 'students', run: () => runSmartCollectionSync<any>(STUDENTS_COL, 'ucore_admin_students', { filters: schoolIdFilter, maxItems: 5000 }) },
      { key: 'directors', run: () => runSmartCollectionSync<any>(DIRECTORS_COL, 'ucore_admin_directors', { maxItems: 500 }) },
      { key: 'users', run: () => runSmartCollectionSync<any>(USERS_COL, 'ucore_registered_users', { maxItems: 2000 }) },
      { key: 'applications', run: () => runSmartCollectionSync<PendingApplication>(APPLICATIONS_COL, 'ucore_pending_applications', { maxItems: 1000 }) },
      { key: 'quickRequests', run: () => runSmartCollectionSync<QuickServiceRequest>(QUICK_REQUESTS_COL, 'sigre_quick_services_local_cache', { maxItems: 1000 }) },
      { key: 'counts', run: () => refreshDashboardStatsFromServerCounts(true) },
      { key: 'dmeStaff', run: () => runSmartCollectionSync<any>(DME_STAFF_COL, 'ucore_dme_staff_list', { maxItems: 300 }) },
      { key: 'staff', run: () => runSmartCollectionSync<any>(STAFF_COL, 'ucore_registered_staff_v1', { filters: schoolIdFilter, maxItems: 800 }) },
      { key: 'efectividade', run: () => runSmartCollectionSync<any>(EFECTIVIDADE_COL, 'sigre_cadastramento_efectividade_v2', { maxItems: 600 }) },
      { key: 'declaracaoServico', run: () => runSmartCollectionSync<any>(DECLARACAO_SERVICO_COL, 'sigre_declaracao_servico_v1', { maxItems: 600 }) },
      { key: 'guiasFerias', run: () => runSmartCollectionSync<any>(GUIAS_FERIAS_COL, 'sigre_guias_ferias_records_v1', { maxItems: 400 }) },
      { key: 'guiasColocacao', run: () => runSmartCollectionSync<any>(GUIAS_COLOCACAO_COL, 'sigre_guias_colocacao_records_v1', { maxItems: 400 }) },
      { key: 'fichasAvaliacao', run: () => runSmartCollectionSync<any>(FICHAS_AVALIACAO_COL, 'sigre_fichas_avaliacao_records_v1', { maxItems: 400 }) },
      { key: 'cadastroDocente', run: () => runSmartCollectionSync<any>(CADASTRO_DOCENTE_COL, 'cadastro-docente-registos', { maxItems: 600 }) },
      { key: 'rooms', run: () => runSmartCollectionSync<DirectorRoom>(ROOMS_COL, 'ucore_director_rooms', { filters: schoolIdFilter, maxItems: 600 }) },
      { key: 'classes', run: () => runSmartCollectionSync<DirectorClass>(CLASSES_COL, 'ucore_director_classes', { filters: schoolIdFilter, maxItems: 600 }) },
      { key: 'grades', run: () => runSmartCollectionSync<any>(GRADES_COL, 'sigre_teacher_mini_pautas_v5_blank', { filters: schoolIdFilter, maxItems: 1000 }) },
      { key: 'announcements', run: () => runSmartCollectionSync<SchoolAnnouncement>(ANNOUNCEMENTS_COL, 'ucore_school_announcements_v1', { maxItems: 150 }) },
      { key: 'periodos', run: () => fetchAllRowsWithStatus<any>('periodos', { filters: schoolIdFilter, maxItems: 100, orderField: 'updatedAt', orderDirection: 'asc' }) },
      { key: 'turmas', run: () => fetchAllRowsWithStatus<any>('turmas', { filters: schoolIdFilter, maxItems: 1500, orderField: 'updatedAt', orderDirection: 'desc' }) },
      { key: 'pautasFinais', run: () => fetchAllRowsWithStatus<any>('pautas_finais', { filters: schoolIdFilter, maxItems: 600, orderField: 'updatedAt', orderDirection: 'desc' }) },
      { key: 'homologacoes', run: () => fetchAllRowsWithStatus<any>('homologacoes', { maxItems: 500, orderField: 'updatedAt', orderDirection: 'desc' }) },
    ];
    // Aguarda restauração automática da sessão SIGRE / Firebase Auth antes de disparar leituras
    clearReadErrorBackoff();
    if (isSupabaseFirebaseJwtEnabled()) {
      if (isExpressApiAvailable() && !hasActiveSigreServerSession()) {
        await ensureSigreSessionReady(3500);
      }
      if (!hasActiveSupabaseAuthSession()) {
        await waitForFirebaseAuthReady(3000);
      }
      if (auth?.currentUser && isExpressApiAvailable() && !hasActiveSigreServerSession()) {
        await exchangeFirebaseTokenForSigreSession(false).catch(() => false);
      }
    }

    const resultsMap: Record<string, any> = {};
    const taskOkMap: Record<string, boolean> = {};
    const taskErrorMap: Record<string, { code?: string; message?: string }> = {};
    const authReadyForWrite = hasActiveSupabaseAuthSession();
    await runWithConcurrencyLimit(syncTasks, 4, async (task) => {
      try {
        const res = await task.run();
        if (task.key === 'counts') {
          resultsMap.counts = res;
          taskOkMap.counts = Boolean(res);
        } else {
          const ok = Boolean(res?.ok);
          const items = Array.isArray(res?.items) ? res.items : [];
          if (!ok && res?.error) {
            taskErrorMap[task.key] = res.error;
          }
          // Só aceita lista vazia se a leitura teve ok=true E a sessão está autenticada (evita [] silencioso de RLS anónimo)
          taskOkMap[task.key] = ok && (items.length > 0 || authReadyForWrite);
          resultsMap[task.key] = items;
        }
      } catch (err: any) {
        taskOkMap[task.key] = false;
        taskErrorMap[task.key] = {
          code: err?.code ? String(err.code) : undefined,
          message: err?.message ? String(err.message) : 'Erro inesperado na consulta.',
        };
        resultsMap[task.key] = task.key === 'counts' ? null : [];
      }
    });
    const schools: AdminSchool[] = resultsMap.schools || [];
    const teachers: any[] = resultsMap.teachers || [];
    const students: any[] = resultsMap.students || [];
    const directors: any[] = resultsMap.directors || [];
    const dmeStaff: any[] = resultsMap.dmeStaff || [];
    const staff: any[] = resultsMap.staff || [];
    const users: any[] = resultsMap.users || [];
    const applications: PendingApplication[] = resultsMap.applications || [];
    const quickRequests: QuickServiceRequest[] = resultsMap.quickRequests || [];
    const efectividade: any[] = resultsMap.efectividade || [];
    const declaracaoServico: any[] = resultsMap.declaracaoServico || [];
    const guiasFerias: any[] = resultsMap.guiasFerias || [];
    const guiasColocacao: any[] = resultsMap.guiasColocacao || [];
    const fichasAvaliacao: any[] = resultsMap.fichasAvaliacao || [];
    const cadastroDocente: any[] = resultsMap.cadastroDocente || [];
    const rooms: DirectorRoom[] = resultsMap.rooms || [];
    const classes: DirectorClass[] = resultsMap.classes || [];
    const grades: any[] = resultsMap.grades || [];
    const announcements: SchoolAnnouncement[] = resultsMap.announcements || [];
    const counts: DashboardStats | null = resultsMap.counts || null;

    const cleanSchools = deduplicateSchoolsCanonical(
      schools.filter((s) => s && s.name && !isBannedSchoolOrEntity(s) && !isPlaceholderSchoolName(s.name)),
      (s) => isBannedSchoolOrEntity(s)
    );
    const cleanTeachers = (
      isSchoolScoped ? filterCloudTeachersForSchoolScope(teachers, scope) : teachers
    ).filter((t) => t && !isBannedSchoolOrEntity(t));
    const cleanStudents = (
      isSchoolScoped ? filterCloudStudentsForSchoolScope(students, scope) : students
    ).filter((s) => s && !isBannedSchoolOrEntity(s));
    const cleanDirectors = directors.filter((d) => d && !isBannedSchoolOrEntity(d));
    const cleanDmeStaff = dmeStaff.filter((s) => s && !isBannedSchoolOrEntity(s));
    const cleanStaff = staff.filter((s) => s && !isBannedSchoolOrEntity(s));
    const cleanUsers = users.filter((u) => u && !isBannedSchoolOrEntity(u));
    const cleanApps = applications.filter((a) => a && a.id && !isBannedSchoolOrEntity(a));
    const cleanQuick = quickRequests.filter((q) => q && q.id && !isBannedSchoolOrEntity(q));
    const cleanEfec = efectividade.filter((e) => e && e.id && !isBannedSchoolOrEntity(e));
    const cleanDecl = declaracaoServico.filter((d) => d && d.id && !isBannedSchoolOrEntity(d));
    const cleanGuiasFerias = guiasFerias.filter((g) => g && g.id && !isBannedSchoolOrEntity(g));
    const cleanGuiasColocacao = guiasColocacao.filter((g) => g && g.id && !isBannedSchoolOrEntity(g));
    const cleanFichas = fichasAvaliacao.filter((f) => f && f.id && !isBannedSchoolOrEntity(f));
    const cleanCadastro = cadastroDocente.filter((c) => c && c.id && !isBannedSchoolOrEntity(c));
    const cleanRooms = rooms.filter((r) => r && r.id && !isBannedSchoolOrEntity(r));
    const cleanClasses = classes.filter((c) => c && c.id && !isBannedSchoolOrEntity(c));
    const cleanGrades = grades.filter((g) => g && !isBannedSchoolOrEntity(g));
    const cleanAnnouncements = announcements.filter((a) => a && a.id && !isBannedSchoolOrEntity(a));

    const writeMirrorIfOk = (
      taskKey: string,
      storageKeys: string[],
      rows: any[],
      tombstoneCol: string,
      isSchoolList = false
    ): any[] => {
      if (!taskOkMap[taskKey]) return rows;
      let latestMerged = rows;
      for (const sk of storageKeys) {
        const localExisting = safeReadJsonArray<any>(sk);
        const merged = mergeByIdNonDestructive(localExisting, rows, tombstoneCol);
        const finalList = isSchoolList
          ? deduplicateSchoolsCanonical(
              merged.filter((s) => s && s.name && !isBannedSchoolOrEntity(s) && !isPlaceholderSchoolName(s.name)),
              (s) => isBannedSchoolOrEntity(s)
            )
          : merged;
        if (sk === storageKeys[0]) latestMerged = finalList;
        safeWriteJsonIfChanged(sk, finalList);
      }
      return latestMerged;
    };

    let mergedSchoolsOut = cleanSchools;
    let mergedTeachersOut = cleanTeachers;
    let mergedStudentsOut = cleanStudents;
    let mergedEfecOut = cleanEfec;
    let mergedAppsOut = cleanApps;

    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      mergedSchoolsOut = writeMirrorIfOk('schools', ['ucore_admin_schools', 'ucore_registered_schools_v1'], cleanSchools, SCHOOLS_COL, true);
      mergedTeachersOut = writeMirrorIfOk('teachers', ['ucore_admin_teachers', 'ucore_registered_teachers_v2', 'ucore_director_teachers_v1'], cleanTeachers, TEACHERS_COL);
      mergedStudentsOut = writeMirrorIfOk('students', ['ucore_admin_students', 'ucore_registered_students_v2', 'ucore_director_students'], cleanStudents, STUDENTS_COL);
      writeMirrorIfOk('directors', ['ucore_admin_directors'], cleanDirectors, DIRECTORS_COL);
      writeMirrorIfOk('dmeStaff', ['ucore_dme_staff_list'], cleanDmeStaff, DME_STAFF_COL);
      writeMirrorIfOk('staff', ['ucore_registered_staff_v1'], cleanStaff, STAFF_COL);
      writeMirrorIfOk('users', ['ucore_registered_users'], cleanUsers, USERS_COL);
      mergedAppsOut = writeMirrorIfOk('applications', ['ucore_pending_applications'], cleanApps, APPLICATIONS_COL);
      writeMirrorIfOk('quickRequests', ['sigre_quick_services_local_cache'], cleanQuick, QUICK_REQUESTS_COL);
      mergedEfecOut = writeMirrorIfOk('efectividade', ['sigre_cadastramento_efectividade_v2'], cleanEfec, EFECTIVIDADE_COL);
      writeMirrorIfOk('declaracaoServico', ['sigre_declaracao_servico_v1'], cleanDecl, DECLARACAO_SERVICO_COL);
      writeMirrorIfOk('guiasFerias', ['sigre_guias_ferias_records_v1'], cleanGuiasFerias, GUIAS_FERIAS_COL);
      writeMirrorIfOk('guiasColocacao', ['sigre_guias_colocacao_records_v1'], cleanGuiasColocacao, GUIAS_COLOCACAO_COL);
      writeMirrorIfOk('fichasAvaliacao', ['sigre_fichas_avaliacao_records_v1'], cleanFichas, FICHAS_AVALIACAO_COL);
      writeMirrorIfOk('cadastroDocente', ['cadastro-docente-registos'], cleanCadastro, CADASTRO_DOCENTE_COL);
      writeMirrorIfOk('rooms', ['ucore_director_rooms'], cleanRooms, ROOMS_COL);
      writeMirrorIfOk('classes', ['ucore_director_classes'], cleanClasses, CLASSES_COL);
      writeMirrorIfOk('grades', ['sigre_teacher_mini_pautas_v5_blank'], cleanGrades, GRADES_COL);
      writeMirrorIfOk('announcements', ['ucore_school_announcements_v1'], cleanAnnouncements, ANNOUNCEMENTS_COL);

      if (taskOkMap.efectividade) {
        window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { records: mergedEfecOut, forced: true } }));
      }
      if (taskOkMap.declaracaoServico) {
        window.dispatchEvent(new CustomEvent('sigre-declaracao-servico-updated', { detail: { records: safeReadJsonArray<any>('sigre_declaracao_servico_v1'), forced: true } }));
      }
      if (taskOkMap.applications) {
        window.dispatchEvent(new CustomEvent('ucore_applications_updated', { detail: { forced: true } }));
      }
      if (taskOkMap.teachers) {
        window.dispatchEvent(new CustomEvent('ucore-teachers-updated', { detail: { forced: true } }));
      }
      if (taskOkMap.students) {
        window.dispatchEvent(new CustomEvent('ucore-students-updated', { detail: { forced: true } }));
      }
      if (taskOkMap.guiasFerias) {
        window.dispatchEvent(new CustomEvent('sigre-guia-ferias-updated', { detail: { forced: true } }));
      }
      if (taskOkMap.guiasColocacao) {
        window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated', { detail: { forced: true } }));
      }
      if (taskOkMap.fichasAvaliacao) {
        window.dispatchEvent(new CustomEvent('sigre-ficha-avaliacao-updated', { detail: { forced: true } }));
      }
      if (taskOkMap.cadastroDocente) {
        window.dispatchEvent(new CustomEvent('sigre-cadastro-docente-updated', { detail: { records: safeReadJsonArray<any>('cadastro-docente-registos'), forced: true } }));
      }
      if (counts) {
        window.dispatchEvent(new CustomEvent('sigre-dashboard-stats-updated', { detail: counts }));
      }
      window.dispatchEvent(new CustomEvent('sigre-data-synced', { detail: { forced: true, counts } }));
    }

    const syncedReceiptEntries: Array<[string, string, Array<Record<string, any>>]> = [
      ['schools', SCHOOLS_COL, mergedSchoolsOut as any[]],
      ['teachers', TEACHERS_COL, mergedTeachersOut as any[]],
      ['students', STUDENTS_COL, mergedStudentsOut as any[]],
      ['directors', DIRECTORS_COL, cleanDirectors as any[]],
      ['dmeStaff', DME_STAFF_COL, cleanDmeStaff as any[]],
      ['staff', STAFF_COL, cleanStaff as any[]],
      ['users', USERS_COL, cleanUsers as any[]],
      ['applications', APPLICATIONS_COL, mergedAppsOut as any[]],
      ['quickRequests', QUICK_REQUESTS_COL, cleanQuick as any[]],
      ['efectividade', EFECTIVIDADE_COL, mergedEfecOut as any[]],
      ['declaracaoServico', DECLARACAO_SERVICO_COL, cleanDecl as any[]],
      ['guiasFerias', GUIAS_FERIAS_COL, cleanGuiasFerias as any[]],
      ['guiasColocacao', GUIAS_COLOCACAO_COL, cleanGuiasColocacao as any[]],
      ['fichasAvaliacao', FICHAS_AVALIACAO_COL, cleanFichas as any[]],
      ['cadastroDocente', CADASTRO_DOCENTE_COL, cleanCadastro as any[]],
      ['rooms', ROOMS_COL, cleanRooms as any[]],
      ['classes', CLASSES_COL, cleanClasses as any[]],
      ['grades', GRADES_COL, cleanGrades as any[]],
      ['announcements', ANNOUNCEMENTS_COL, cleanAnnouncements as any[]],
    ];
    for (const [taskKey, colName, rows] of syncedReceiptEntries) {
      if (!taskOkMap[taskKey]) continue;
      const resolvedTbl = resolveSupabaseTable(colName);
      const maxIso = extractMaxUpdatedAtIso(rows);
      if (rows.length > 0) {
        void setSwrCache(resolvedTbl, buildSwrKey(resolvedTbl, { fetchAll: true, orderField: 'updatedAt', orderDirection: 'desc' }), rows);
        void setSwrCache(resolvedTbl, buildSwrKey(resolvedTbl, { scopeTag: resolvedTbl, hydrate: true }), rows);
      }
      recordSyncReceipt(resolvedTbl, {
        scopeId: 'all',
        ...(maxIso ? { cursorUpdatedAt: maxIso } : {}),
        etag: computeCollectionReceiptEtag(rows, maxIso || ''),
        count: rows.length,
      });
    }

    const failedTasks = Object.keys(taskOkMap).filter((k) => !taskOkMap[k] && k !== 'counts');
    const coreFailed = !taskOkMap.schools && !taskOkMap.teachers && !taskOkMap.students;
    if (coreFailed && failedTasks.length > 0) {
      const firstCoreErr = taskErrorMap.schools || taskErrorMap.teachers || taskErrorMap.students || taskErrorMap[failedTasks[0]];
      const errCode = String(firstCoreErr?.code || '');
      const errMsg = String(firstCoreErr?.message || '');
      const errLower = `${errCode} ${errMsg}`.toLowerCase();
      const health = await testSupabaseConnection().catch(() => null);
      console.warn('[SIGRE Sync Diagnóstico]', {
        authReadyForWrite,
        firebaseJwtMode: isSupabaseFirebaseJwtEnabled(),
        failedTasks,
        firstCoreErr,
        health,
      });

      const authReadyAfterSync =
        authReadyForWrite || hasActiveSupabaseAuthSession() || hasActiveSigreServerSession();
      let diagnosticMsg =
        'O servidor central não respondeu agora — os seus dados locais permanecem protegidos e não foram apagados.';
      if (!authReadyAfterSync && isSupabaseFirebaseJwtEnabled()) {
        diagnosticMsg = MISSING_FIREBASE_AUTH_MSG;
      } else if (
        errCode === 'PGRST301' ||
        errCode === '401' ||
        errLower.includes('jwt') ||
        errLower.includes('jws') ||
        errLower.includes('unauthorized')
      ) {
        diagnosticMsg =
          'A autenticação segura com o servidor central precisa de ser renovada. Os seus dados locais permanecem protegidos; tente sincronizar novamente.';
      } else if (errCode === '42501' || errCode === '403' || errLower.includes('permission denied') || errLower.includes('row-level security')) {
        diagnosticMsg =
          health?.connected && health.authRequired
            ? 'A sessão segura de sincronização com o Supabase ainda não estava ativa neste navegador. Recarregue ou inicie sessão novamente — os seus dados locais continuam protegidos.'
            : `Acesso bloqueado pelas regras de segurança do Supabase (${errCode || '42501'}). Verifique se esta conta está registada e verificada em public.admins ou public.users.`;
      } else if (errCode === '42P01' || errCode === 'PGRST205') {
        diagnosticMsg = `Tabela em falta no esquema do Supabase (${errCode}).`;
      } else if (errCode === 'ETIMEDOUT' || errLower.includes('timeout') || errLower.includes('failed to fetch') || errLower.includes('network')) {
        diagnosticMsg = `Tempo limite ou falha de rede ao contactar o Supabase (${errCode || 'REDE'}). Os seus dados locais continuam seguros.`;
      } else if (errCode || errMsg) {
        diagnosticMsg = `Falha ao ler do Supabase (${errCode || 'ERRO'}: ${errMsg.slice(0, 120)}). Os seus dados locais permanecem protegidos.`;
      }
      return {
        ok: false,
        error: diagnosticMsg,
      };
    }

    if (
      authReadyForWrite &&
      isSupabaseFirebaseJwtEnabled() &&
      cleanSchools.length === 0 &&
      cleanTeachers.length === 0 &&
      cleanStudents.length === 0
    ) {
      const health = await testSupabaseConnection().catch(() => null);
      if (health?.connected && (!health.hasProfile && !health.isDme)) {
        console.warn('[SIGRE Sync Diagnóstico — 0 registos por RLS]', { health });
        return {
          ok: false,
          error:
            'Ligação ao Supabase ativa, mas esta conta ainda não tem perfil reconhecido nas regras RLS (has_profile=false, is_dme=false). Confirme o e-mail/UID em public.users ou public.admins.',
        };
      }
    }

    return {
      ok: true,
      counts: counts || undefined,
      ...(taskOkMap.schools ? { schools: mergedSchoolsOut } : {}),
      ...(taskOkMap.students ? { students: mergedStudentsOut } : {}),
      ...(taskOkMap.teachers ? { teachers: mergedTeachersOut } : {}),
      ...(taskOkMap.efectividade ? { efectividadeCount: mergedEfecOut.length } : {}),
      ...(taskOkMap.applications ? { applicationsCount: mergedAppsOut.length } : {}),
    };
  } catch (err) {
    console.error('[forceCloudFullSync] Falha ao sincronizar com o Supabase:', err);
    return {
      ok: false,
      error: formatCloudWriteError(err, 'Falha ao sincronizar dados frescos com o Supabase.'),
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
