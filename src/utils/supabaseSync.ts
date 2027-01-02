import {
  getSupabaseClient,
  hasActiveSupabaseAuthSession,
  isSupabaseConfigured,
  isSupabaseFirebaseJwtEnabled,
  waitForFirebaseAuthReady,
} from '../supabase';
import { isExpressApiAvailable, resolveApiUrl } from './apiAvailability';
import {
  callSupabaseRelay,
  ensureRelaySessionIfExpress,
  ensureSigreSessionReady,
  shouldUseServerSupabaseRelay,
} from './sigreSession';
export { ensureRelaySessionIfExpress };
import { sanitizeOversizedBase64InRecord, stripHeavyFieldsForList } from './imageCompressor';
import {
  buildSwrKey,
  findSwrRecordById,
  findSwrRecordByIdAsync,
  getSwrSync,
  getSwrCache,
  setSwrCache,
  invalidateSwrTable,
  upsertSwrRecord,
  deleteSwrRecord,
  dedupeInFlight,
  markScopeWriteConfirmed,
  shouldAcceptReadForScope,
} from './swrCache';
import { postSigreBroadcast, subscribeSigreBroadcast } from './realtimeBroadcast';
import { trackSupabaseQuery, estimateBytes } from './perfMonitor';
import {
  clearConfirmedDocHash,
  isNoOpWrite,
  isOfficialActWrite,
  recordConfirmedDocHash,
} from './writeNoOpGuard';
import {
  buildOfficialActIdempotencyKey,
  clearDirtyEntry,
  flushAllDirtyEdits,
  guardIncomingListWithDirtyBuffer,
  registerDirtyFlushExecutor,
  resolveIncomingRecordAgainstDirty,
  stageDirtyEdit,
} from '../services/localWriteBehindStore';
import {
  FORCE_SYNC_REFRESH_EVENT,
  computeCollectionReceiptEtag,
  extractMaxUpdatedAtIso,
  getSyncReceipt,
  isSyncReceiptFresh,
  markSyncReceiptAfterWrite,
  notifySyncReceiptRealtimeEvent,
  recordSyncReceipt,
} from './syncReceiptStore';
import {
  clearShortLivedReadCaches,
  filterChangedBatchEntries,
  getCachedDocRead,
  getCachedEmailLookup,
  invalidateCachedDocRead,
  invalidateEmailLookupCache,
  runWithConcurrencyLimit,
  setCachedDocRead,
  setCachedEmailLookup,
} from './dbCommunicationShield';
import {
  startActionProgress,
  updateActionProgress,
  finishActionProgress,
  failActionProgress,
} from './actionProgress';
import { getActiveCacheUid, GUEST_CACHE_UID, onCacheUidChange } from './cacheScope';

const SUPABASE_READ_TIMEOUT_MS = 20_000;
const SUPABASE_WRITE_TIMEOUT_MS = 20_000;
const SUPABASE_BATCH_TIMEOUT_MS = 28_000;

export { isSupabaseConfigured };

export interface SupabaseFilter {
  field: string;
  op?: '==' | 'in' | 'ilike';
  value: any;
}

export interface SupabasePageOptions {
  pageSize?: number;
  cursor?: any;
  filters?: SupabaseFilter[];
  searchField?: string;
  searchQuery?: string;
  lightweight?: boolean;
  orderField?: string;
  orderDirection?: 'asc' | 'desc';
  signal?: AbortSignal;
  select?: string;
}

export interface SupabasePageResult<T> {
  items: T[];
  lastDoc: any;
  hasMore: boolean;
  ok: boolean;
  quotaExhausted: boolean;
}

const COLLECTION_TO_TABLE: Record<string, string> = {
  applications: 'applications',
  quickRequests: 'quick_requests',
  quick_requests: 'quick_requests',
  users: 'users',
  schools: 'schools',
  directors: 'directors',
  dme_staff: 'dme_staff',
  staff: 'staff',
  teachers: 'teachers',
  students: 'students',
  efectividade: 'efectividade',
  declaracao_servico: 'declaracao_servico',
  grades: 'grades',
  attendance: 'attendance',
  announcements: 'announcements',
  rooms: 'rooms',
  classes: 'classes',
  periodos: 'periodos',
  turmas: 'turmas',
  notas_alunos: 'notas_alunos',
  notasAlunos: 'notas_alunos',
  mini_pautas_trimestrais: 'mini_pautas_trimestrais',
  miniPautasTrimestrais: 'mini_pautas_trimestrais',
  mini_pautas_disciplinas: 'mini_pautas_disciplinas',
  miniPautasDisciplinas: 'mini_pautas_disciplinas',
  pautas_finais: 'pautas_finais',
  pautasFinais: 'pautas_finais',
  homologacoes: 'homologacoes',
  chatMessages: 'chat_messages',
  chat_messages: 'chat_messages',
  guias_ferias: 'guias_ferias',
  guias_colocacao: 'guias_colocacao',
  fichas_avaliacao: 'fichas_avaliacao',
  cadastro_docente: 'cadastro_docente',
  tombstones: 'tombstones',
  audit_logs: 'audit_logs',
  stats: 'stats',
  admins: 'admins',
  backups: 'backups',
  meetings: 'meetings',
  meeting_participants: 'meeting_participants',
  meeting_signals: 'meeting_signals',
  meeting_chat: 'meeting_chat',
  system_health: 'system_health',
  notificacoes_operacionais: 'notificacoes_operacionais',
  operational_notifications: 'notificacoes_operacionais',
  student_attendance: 'student_attendance',
  studentAttendance: 'student_attendance',
  teacher_attendance: 'teacher_attendance',
  teacherAttendance: 'teacher_attendance',
  attendance_notes: 'attendance_notes',
  attendanceNotes: 'attendance_notes',
  chat_channels: 'chat_channels',
  chatChannels: 'chat_channels',
};

const FIELD_TO_COLUMN_BY_TABLE: Record<string, Record<string, string>> = {
  schools: {
    id: 'id',
    name: 'name',
    codigoSIGE: 'codigo_sige',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  directors: {
    id: 'id',
    email: 'email',
    emailPessoal: 'email_pessoal',
    schoolId: 'school_id',
    schoolName: 'school_name',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  dme_staff: {
    id: 'id',
    email: 'email',
    role: 'role',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  staff: {
    id: 'id',
    email: 'email',
    schoolId: 'school_id',
    schoolName: 'school_name',
    biNif: 'bi_nif',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  teachers: {
    id: 'id',
    email: 'email',
    schoolId: 'school_id',
    escolaId: 'escola_id',
    schoolName: 'school_name',
    nomeEscola: 'nome_escola',
    biNif: 'bi_nif',
    bi: 'bi',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  students: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    escola: 'escola',
    numeroDocumento: 'numero_documento',
    bi: 'bi',
    turma: 'turma',
    classe: 'classe',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  users: {
    id: 'id',
    userId: 'user_id',
    email: 'email',
    role: 'role',
    status: 'status',
    schoolId: 'school_id',
    biNumber: 'bi_number',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  applications: {
    id: 'id',
    userId: 'user_id',
    email: 'email',
    biNumber: 'bi_number',
    type: 'app_type',
    perfil: 'perfil',
    classe: 'classe',
    schoolId: 'school_id',
    schoolName: 'school_name',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  homologacoes: {
    id: 'id',
    userId: 'user_id',
    email: 'email',
    type: 'app_type',
    perfil: 'perfil',
    classe: 'classe',
    schoolId: 'school_id',
    schoolName: 'school_name',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  classes: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    teacherId: 'teacher_id',
    classe: 'classe',
    nivel: 'nivel',
    ciclo: 'ciclo',
    regime: 'regime',
    anoLectivo: 'ano_lectivo',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  periodos: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    nome: 'nome',
    codigo: 'codigo',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  turmas: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    classeId: 'classe_id',
    classe: 'classe',
    periodoId: 'periodo_id',
    periodo: 'periodo',
    nome: 'nome',
    sala: 'sala',
    teacherId: 'teacher_id',
    anoLectivo: 'ano_lectivo',
    regimePedagogico: 'regime_pedagogico',
    regime_pedagogico: 'regime_pedagogico',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  notas_alunos: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    studentId: 'student_id',
    turmaId: 'turma_id',
    turma: 'turma',
    classe: 'classe',
    disciplina: 'disciplina',
    trimestre: 'trimestre',
    teacherId: 'teacher_id',
    anoLectivo: 'ano_lectivo',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  mini_pautas_trimestrais: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    turmaId: 'turma_id',
    turma: 'turma',
    classe: 'classe',
    periodo: 'periodo',
    disciplina: 'disciplina',
    trimestre: 'trimestre',
    teacherId: 'teacher_id',
    anoLectivo: 'ano_lectivo',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  mini_pautas_disciplinas: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    turmaId: 'turma_id',
    turma: 'turma',
    classe: 'classe',
    disciplina: 'disciplina',
    teacherId: 'teacher_id',
    anoLectivo: 'ano_lectivo',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  pautas_finais: {
    id: 'id',
    schoolId: 'school_id',
    schoolName: 'school_name',
    turmaId: 'turma_id',
    turma: 'turma',
    classe: 'classe',
    periodo: 'periodo',
    anoLectivo: 'ano_lectivo',
    status: 'status',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  notificacoes_operacionais: {
    id: 'id',
    userId: 'user_id',
    roleDestino: 'role_destino',
    schoolId: 'school_id',
    schoolName: 'school_name',
    tipo: 'tipo',
    entidadeId: 'entidade_id',
    lida: 'lida',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  quick_requests: {
    id: 'id',
    protocol: 'protocol',
    status: 'status',
    targetSchoolId: 'target_school_id',
    schoolId: 'school_id',
    requestType: 'request_type',
    updatedAt: 'updated_at',
    _updatedAt: 'updated_at_ms',
  },
  audit_logs: {
    id: 'id',
    action: 'action',
    severity: 'severity',
    actorId: 'actor_id',
    actorRole: 'actor_role',
    targetId: 'target_id',
    targetType: 'target_type',
    timestamp: 'timestamp',
    updatedAt: 'updated_at',
  },
};

export function resolveSupabaseTable(colName: string): string {
  return COLLECTION_TO_TABLE[colName] || colName;
}

const BASE_SYNC_COLS = ['id', 'updated_at', 'updated_at_ms', 'sync_source', 'pending_firestore_sync', 'data'] as const;
const BASE_SYNC_COLS_NO_MS = ['id', 'updated_at', 'sync_source', 'pending_firestore_sync', 'data'] as const;

const ALLOWED_COLUMNS_BY_TABLE: Record<string, ReadonlySet<string>> = {
  schools: new Set([...BASE_SYNC_COLS, 'name', 'codigo_sige', 'municipality', 'location', 'level', 'director_name', 'student_count', 'teacher_count', 'status']),
  directors: new Set([...BASE_SYNC_COLS, 'email', 'email_pessoal', 'school_id', 'school_name', 'status']),
  dme_staff: new Set([...BASE_SYNC_COLS, 'email', 'role', 'status']),
  staff: new Set([...BASE_SYNC_COLS, 'email', 'school_id', 'school_name', 'bi_nif', 'funcao', 'municipio', 'status']),
  teachers: new Set([...BASE_SYNC_COLS, 'email', 'school_id', 'escola_id', 'school_name', 'nome_escola', 'bi_nif', 'bi', 'subject', 'status']),
  students: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'escola', 'numero_documento', 'bi', 'turma', 'turma_id', 'sala_id', 'classe', 'genero', 'estado_matricula', 'status']),
  users: new Set([...BASE_SYNC_COLS, 'user_id', 'auth_uid', 'email', 'role', 'scope', 'status', 'school_id', 'bi_number', 'account_validated', 'email_verified']),
  admins: new Set([...BASE_SYNC_COLS_NO_MS, 'email', 'created_at']),
  applications: new Set([...BASE_SYNC_COLS, 'user_id', 'email', 'bi_number', 'app_type', 'perfil', 'classe', 'school_id', 'school_name', 'status']),
  homologacoes: new Set([...BASE_SYNC_COLS, 'user_id', 'email', 'app_type', 'perfil', 'classe', 'school_id', 'school_name', 'status']),
  quick_requests: new Set([...BASE_SYNC_COLS, 'protocol', 'status', 'target_school_id', 'school_id', 'request_type']),
  efectividade: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'teacher_id', 'status', 'bi']),
  declaracao_servico: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'teacher_id', 'status', 'bi']),
  grades: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'student_id', 'teacher_id', 'turma_id', 'status']),
  attendance: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'student_id', 'teacher_id', 'turma_id', 'status']),
  student_attendance: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'student_id', 'turma_id', 'classe', 'turma', 'date', 'status']),
  teacher_attendance: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'teacher_id', 'date', 'status']),
  attendance_notes: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'author_id', 'date', 'status']),
  announcements: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'status']),
  rooms: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'ano_lectivo', 'nome', 'numero', 'sala_pendente_confirmacao', 'estado', 'tipo', 'regime_pedagogico', 'status', 'created_at']),
  classes: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'teacher_id', 'classe', 'nivel', 'ciclo', 'regime', 'regime_pedagogico', 'ano_lectivo', 'status']),
  periodos: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'nome', 'codigo', 'horario_inicio', 'horario_fim', 'status']),
  turmas: new Set([
    ...BASE_SYNC_COLS,
    'school_id',
    'school_name',
    'classe_id',
    'classe',
    'regime_pedagogico',
    'periodo_id',
    'periodo',
    'turno',
    'nome',
    'designacao',
    'modalidade',
    'curso',
    'nivel_ensino',
    'opcao_nivel',
    'horario_opcional',
    'sala_id',
    'sala',
    'teacher_id',
    'teacher_name',
    'teacher_ids',
    'teacher_names',
    'capacidade',
    'capacidade_maxima',
    'capacidade_alterada_por',
    'capacidade_motivo',
    'capacidade_alterada_em',
    'origem_reconciliacao',
    'ano_lectivo',
    'status',
    'created_at',
  ]),
  notas_alunos: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'student_id', 'student_name', 'turma_id', 'turma', 'classe', 'disciplina', 'trimestre', 'mac', 'npt', 'mt', 'mfd', 'observacao', 'teacher_id', 'ano_lectivo', 'status']),
  mini_pautas_trimestrais: new Set([
    ...BASE_SYNC_COLS,
    'school_id',
    'school_name',
    'turma_id',
    'turma',
    'classe',
    'periodo',
    'disciplina',
    'trimestre',
    'teacher_id',
    'teacher_name',
    'ano_lectivo',
    'escala_avaliacao',
    'estado',
    'versao',
    'ultimo_motivo_devolucao',
    'ultima_resposta_professor',
    'devolvida_por',
    'devolvida_em',
    'aprovada_por',
    'aprovada_em',
    'historico',
    'status',
  ]),
  mini_pautas_disciplinas: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'turma_id', 'turma', 'classe', 'disciplina', 'teacher_id', 'teacher_name', 'ano_lectivo', 'status']),
  pautas_finais: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'turma_id', 'turma', 'classe', 'periodo', 'ano_lectivo', 'status', 'homologada_por', 'homologada_em']),
  notificacoes_operacionais: new Set([
    ...BASE_SYNC_COLS,
    'user_id',
    'role_destino',
    'school_id',
    'school_name',
    'tipo',
    'entidade_id',
    'titulo',
    'mensagem',
    'classe',
    'turma',
    'disciplina',
    'trimestre',
    'lida',
    'created_at',
  ]),
  chat_channels: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'name', 'type', 'status']),
  chat_messages: new Set([...BASE_SYNC_COLS, 'room_id', 'sender_id', 'school_id', 'status']),
  guias_ferias: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'teacher_id', 'bi', 'status']),
  guias_colocacao: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'teacher_id', 'bi', 'status']),
  fichas_avaliacao: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'teacher_id', 'bi', 'status']),
  cadastro_docente: new Set([...BASE_SYNC_COLS, 'school_id', 'school_name', 'bi', 'status']),
  tombstones: new Set([...BASE_SYNC_COLS, 'key', 'col', 'entity_id', 'deleted_at']),
  audit_logs: new Set([...BASE_SYNC_COLS_NO_MS, 'action', 'severity', 'actor_id', 'actor_role', 'target_id', 'target_type', 'timestamp']),
  stats: new Set([...BASE_SYNC_COLS_NO_MS]),
  backups: new Set([...BASE_SYNC_COLS_NO_MS, 'filename', 'actor', 'label', 'size_bytes', 'created_at_ms', 'timestamp']),
  meetings: new Set([...BASE_SYNC_COLS, 'title', 'host_name', 'host_id', 'school_name', 'status', 'participant_count', 'created_at']),
  meeting_participants: new Set([...BASE_SYNC_COLS, 'room_id', 'socket_id', 'last_seen']),
  meeting_signals: new Set([...BASE_SYNC_COLS, 'room_id', 'from_peer_id', 'to_peer_id', 'payload', 'created_at_ms']),
  meeting_chat: new Set([...BASE_SYNC_COLS, 'room_id', 'created_at_ms']),
  system_health: new Set([...BASE_SYNC_COLS_NO_MS, 'active_backend', 'firestore_status', 'supabase_status', 'failover_active', 'firestore_quota_exceeded', 'last_error', 'last_firestore_check', 'last_supabase_check', 'last_failover_at', 'pending_sync_count']),
};

// Persistent cache of columns confirmed missing by PostgREST (PGRST204 / 42703) so page reloads never repeat failed retries
const MISSING_COLS_STORAGE_KEY = 'sigre_supabase_missing_cols_v1';
const MISSING_COLS_TTL_MS = 24 * 60 * 60 * 1000;
const MISSING_COLUMNS_BY_TABLE = new Map<string, Set<string>>();
let missingColsHydrated = false;

function hydrateMissingColsFromStorage(): void {
  if (missingColsHydrated) return;
  missingColsHydrated = true;
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(MISSING_COLS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    const savedAt = Number(parsed.savedAt || 0);
    if (savedAt > 0 && Date.now() - savedAt > MISSING_COLS_TTL_MS) {
      localStorage.removeItem(MISSING_COLS_STORAGE_KEY);
      return;
    }
    const tables = parsed.tables;
    if (tables && typeof tables === 'object') {
      for (const [tbl, cols] of Object.entries(tables)) {
        if (Array.isArray(cols) && cols.length > 0) {
          MISSING_COLUMNS_BY_TABLE.set(tbl, new Set(cols.map((c) => String(c).trim()).filter(Boolean)));
        }
      }
    }
  } catch {}
}

function persistMissingColsToStorage(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const tables: Record<string, string[]> = {};
    for (const [tbl, set] of MISSING_COLUMNS_BY_TABLE.entries()) {
      if (set.size > 0) {
        tables[tbl] = Array.from(set);
      }
    }
    localStorage.setItem(
      MISSING_COLS_STORAGE_KEY,
      JSON.stringify({ savedAt: Date.now(), tables })
    );
  } catch {}
}

export function getRuntimeMissingCols(table: string): Set<string> {
  hydrateMissingColsFromStorage();
  let set = MISSING_COLUMNS_BY_TABLE.get(table);
  if (!set) {
    set = new Set<string>();
    MISSING_COLUMNS_BY_TABLE.set(table, set);
  }
  return set;
}

export function recordRuntimeMissingCol(table: string, col: string): void {
  const cleanCol = String(col || '').trim();
  if (!cleanCol) return;
  const set = getRuntimeMissingCols(table);
  if (!set.has(cleanCol)) {
    set.add(cleanCol);
    persistMissingColsToStorage();
  }
}

export function clearRuntimeMissingCols(table?: string): void {
  missingColsHydrated = true;
  if (table) {
    MISSING_COLUMNS_BY_TABLE.delete(table);
  } else {
    MISSING_COLUMNS_BY_TABLE.clear();
  }
  persistMissingColsToStorage();
}

export function sanitizeCleanDocId(rawId: unknown): string {
  if (rawId === null || rawId === undefined) return '';
  return String(rawId)
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\/\\?#%]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
}

function toIsoSafe(val?: any): string {
  if (typeof val === 'string' && !Number.isNaN(Date.parse(val))) {
    return new Date(val).toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 1_000_000_000_000) {
    return new Date(val).toISOString();
  }
  return new Date().toISOString();
}

function toMsSafe(val?: any): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 1_000_000_000_000) {
    return Math.round(val);
  }
  if (typeof val === 'string' && !Number.isNaN(Date.parse(val))) {
    return Date.parse(val);
  }
  return Date.now();
}

function sanitizeJsonValue(val: any, seen?: WeakSet<object>): any {
  if (val === undefined || typeof val === 'function' || typeof val === 'symbol') {
    return undefined;
  }
  if (val === null) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'bigint') {
    return val.toString();
  }
  if (typeof val !== 'object') {
    return val;
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  if (typeof File !== 'undefined' && val instanceof File) return undefined;
  if (typeof Blob !== 'undefined' && val instanceof Blob) return undefined;
  const tracker = seen || new WeakSet<object>();
  if (tracker.has(val)) return undefined;
  tracker.add(val);
  if (Array.isArray(val)) {
    return val
      .map((v) => sanitizeJsonValue(v, tracker))
      .filter((v) => v !== undefined);
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    const cleaned = sanitizeJsonValue(v, tracker);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out;
}

function sanitizeJsonRootObject(raw: any): Record<string, any> {
  const cleaned = sanitizeJsonValue(raw);
  if (cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned)) {
    return cleaned as Record<string, any>;
  }
  return {};
}

export interface SupabaseSyncMeta {
  syncSource?: 'firestore' | 'supabase' | 'server' | 'local' | 'manual';
  pendingFirestoreSync?: boolean;
}

export function buildSupabaseRow(
  table: string,
  id: string,
  rawData: Record<string, any>,
  syncMeta?: SupabaseSyncMeta
): Record<string, any> {
  const cleanId = sanitizeCleanDocId(id);
  const safeInput = rawData && typeof rawData === 'object' && !Array.isArray(rawData) ? rawData : {};
  const candidateMs = Math.max(
    toMsSafe(safeInput._updatedAt || safeInput.updated_at_ms || safeInput.updatedAt || safeInput.updated_at),
    toMsSafe(safeInput.registrationData?._updatedAt || safeInput.registrationData?.updatedAt),
    Date.now()
  );
  const updatedAtMs = Number.isFinite(candidateMs) && candidateMs > 0 ? candidateMs : Date.now();
  const updatedAtIso = new Date(updatedAtMs).toISOString();
  const cleanData = sanitizeOversizedBase64InRecord(
    sanitizeJsonRootObject({
      ...safeInput,
      id: sanitizeCleanDocId(safeInput.id) || cleanId,
      updatedAt: updatedAtIso,
      _updatedAt: updatedAtMs,
    })
  );

  const row: Record<string, any> = {
    id: cleanId,
    data: cleanData,
    sync_source: syncMeta?.syncSource || 'supabase',
    pending_firestore_sync: Boolean(syncMeta?.pendingFirestoreSync ?? false),
  };

  if (table === 'schools') {
    row.name = cleanData.name || null;
    row.codigo_sige = cleanData.codigoSIGE || null;
    row.status = cleanData.status || 'Ativa';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'directors') {
    row.email = typeof cleanData.email === 'string' ? cleanData.email.trim().toLowerCase() : null;
    row.email_pessoal = typeof cleanData.emailPessoal === 'string' ? cleanData.emailPessoal.trim().toLowerCase() : null;
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.status = cleanData.status || 'Ativo';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'dme_staff') {
    row.email = typeof cleanData.email === 'string' ? cleanData.email.trim().toLowerCase() : null;
    row.role = cleanData.role || null;
    row.status = cleanData.status || 'Ativo';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'staff') {
    row.email = typeof cleanData.email === 'string' ? cleanData.email.trim().toLowerCase() : null;
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.bi_nif = cleanData.biNif || cleanData.bi || null;
    row.status = cleanData.status || 'Ativo';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'teachers') {
    row.email = typeof cleanData.email === 'string' ? cleanData.email.trim().toLowerCase() : null;
    row.school_id = cleanData.schoolId || cleanData.escolaId || null;
    row.escola_id = cleanData.escolaId || cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || cleanData.nomeEscola || null;
    row.nome_escola = cleanData.nomeEscola || cleanData.schoolName || null;
    row.bi_nif = cleanData.biNif ? String(cleanData.biNif).trim().toUpperCase() : null;
    row.bi = cleanData.bi ? String(cleanData.bi).trim().toUpperCase() : null;
    row.status = cleanData.status || 'Ativo';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'students') {
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || cleanData.escola || null;
    row.escola = cleanData.escola || cleanData.schoolName || null;
    const normDocType = String(cleanData.tipoDocumento || cleanData.documentType || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
    const isNoDoc =
      normDocType === 'sem documento' ||
      normDocType === 'sem bi' ||
      normDocType.includes('sem documento') ||
      normDocType.includes('pendente');
    const rawNumDoc = cleanData.numeroDocumento ? String(cleanData.numeroDocumento).trim() : '';
    const normNumDoc = rawNumDoc
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
    const isDocPlaceholder =
      !normNumDoc ||
      normNumDoc === 'sem documento' ||
      normNumDoc === 'sem bi' ||
      normNumDoc === 'n/a' ||
      normNumDoc === 'na' ||
      normNumDoc === '-' ||
      normNumDoc === '—' ||
      normNumDoc.startsWith('pendente');
    row.numero_documento = !isNoDoc && !isDocPlaceholder ? rawNumDoc.toUpperCase() : null;
    const rawBi = cleanData.bi ? String(cleanData.bi).trim() : '';
    const normBi = rawBi
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
    row.bi =
      !isNoDoc && rawBi && normBi !== 'sem documento' && !normBi.startsWith('pendente')
        ? rawBi.toUpperCase()
        : null;
    row.turma = cleanData.turma || null;
    row.turma_id = cleanData.turmaId || cleanData.turma_id || null;
    row.sala_id = cleanData.salaId || cleanData.sala_id || null;
    row.classe = cleanData.classe || cleanData.gradeClass || null;
    row.genero = cleanData.genero || cleanData.gender || null;
    row.estado_matricula = cleanData.estadoMatricula || cleanData.estado_matricula || (cleanData.status === 'Transferido' ? 'transferido' : 'activo');
    row.status = cleanData.status || 'Ativo';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'users') {
    row.user_id = cleanData.userId || cleanData.id || id;
    row.email = typeof cleanData.email === 'string' ? cleanData.email.trim().toLowerCase() : null;
    row.role = cleanData.role || null;
    row.status = cleanData.status || 'pendente';
    row.school_id = cleanData.schoolId || null;
    row.bi_number = cleanData.biNumber || null;
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'applications' || table === 'homologacoes') {
    row.user_id = cleanData.userId || null;
    row.email = typeof cleanData.email === 'string' ? cleanData.email.trim().toLowerCase() : null;
    if (table === 'applications') {
      row.bi_number = cleanData.biNumber || null;
    }
    row.app_type = cleanData.type || cleanData.appType || null;
    row.perfil = cleanData.perfil || cleanData.role || cleanData.type || null;
    row.classe = cleanData.classe || cleanData.gradeClass || cleanData.registrationData?.classe || null;
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || cleanData.escola || cleanData.registrationData?.schoolName || null;
    row.status = String(cleanData.status || 'pendente').toLowerCase();
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'classes') {
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.teacher_id = cleanData.teacherId || null;
    row.classe = cleanData.classe || cleanData.gradeClass || cleanData.name || null;
    row.nivel = cleanData.nivel || cleanData.level || null;
    row.ciclo = cleanData.ciclo || null;
    row.regime = cleanData.regime || null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.academicYear || null;
    row.status = cleanData.status || 'Ativa';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'periodos') {
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.nome = cleanData.nome || cleanData.name || null;
    row.codigo = cleanData.codigo || cleanData.code || null;
    row.horario_inicio = cleanData.horarioInicio || cleanData.startTime || null;
    row.horario_fim = cleanData.horarioFim || cleanData.endTime || null;
    row.status = cleanData.status || 'Ativo';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'rooms') {
    row.school_id = cleanData.schoolId || cleanData.school_id || null;
    row.school_name = cleanData.schoolName || cleanData.school_name || null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.ano_lectivo || '2026/2027';
    row.nome = cleanData.nome || cleanData.name || null;
    row.numero = cleanData.numero || cleanData.number || null;
    row.sala_pendente_confirmacao = Boolean(cleanData.salaPendenteConfirmacao ?? cleanData.sala_pendente_confirmacao ?? false);
    row.estado = cleanData.estado || 'activa';
    row.tipo = cleanData.tipo || cleanData.type || 'Regular';
    row.status = cleanData.status || 'Ativa';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'turmas') {
    row.school_id = cleanData.schoolId || cleanData.school_id || null;
    row.school_name = cleanData.schoolName || cleanData.school_name || null;
    row.classe_id = cleanData.classeId || cleanData.classe_id || null;
    row.classe = cleanData.classe || cleanData.gradeClass || null;
    row.periodo_id = cleanData.periodoId || cleanData.periodo_id || null;
    row.periodo = cleanData.periodo || cleanData.shift || null;
    row.turno = cleanData.turno || cleanData.periodo || cleanData.shift || 'Manhã';
    row.nome = cleanData.nome || cleanData.name || cleanData.turma || cleanData.designacao || null;
    row.designacao = cleanData.designacao || cleanData.nome || cleanData.name || cleanData.turma || null;
    row.modalidade = cleanData.modalidade || 'primario_regular';
    row.curso = cleanData.curso ?? '';
    row.nivel_ensino = cleanData.nivelEnsino || cleanData.nivel_ensino || null;
    row.opcao_nivel = cleanData.opcaoNivel || cleanData.opcao_nivel || null;
    row.horario_opcional = cleanData.horarioOpcional || cleanData.horario_opcional || null;
    row.sala_id = cleanData.salaId || cleanData.sala_id || null;
    row.sala = cleanData.sala || cleanData.roomName || null;
    row.teacher_id = cleanData.teacherId || cleanData.teacher_id || null;
    row.teacher_name = cleanData.teacherName || cleanData.teacher_name || null;
    row.teacher_ids = Array.isArray(cleanData.teacherIds)
      ? cleanData.teacherIds
      : Array.isArray(cleanData.teacher_ids)
        ? cleanData.teacher_ids
        : [];
    row.teacher_names = Array.isArray(cleanData.teacherNames)
      ? cleanData.teacherNames
      : Array.isArray(cleanData.teacher_names)
        ? cleanData.teacher_names
        : [];
    const capRaw = cleanData.capacidadeMaxima ?? cleanData.capacidade_maxima ?? cleanData.capacidade;
    const capNum = typeof capRaw === 'number' && Number.isFinite(capRaw) && capRaw > 0 ? Math.round(capRaw) : 45;
    row.capacidade = capNum;
    row.capacidade_maxima = capNum;
    row.capacidade_alterada_por = cleanData.capacidadeAlteradaPor || cleanData.capacidade_alterada_por || null;
    row.capacidade_motivo = cleanData.capacidadeMotivo || cleanData.capacidade_motivo || null;
    row.capacidade_alterada_em = (cleanData.capacidadeAlteradaEm || cleanData.capacidade_alterada_em)
      ? toIsoSafe(cleanData.capacidadeAlteradaEm || cleanData.capacidade_alterada_em)
      : null;
    row.origem_reconciliacao = Boolean(cleanData.origemReconciliacao ?? cleanData.origem_reconciliacao ?? false);
    row.ano_lectivo = cleanData.anoLectivo || cleanData.ano_lectivo || cleanData.academicYear || '2026/2027';
    row.status = cleanData.status || 'Ativa';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'notas_alunos') {
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.student_id = cleanData.studentId || null;
    row.student_name = cleanData.studentName || null;
    row.turma_id = cleanData.turmaId || null;
    row.turma = cleanData.turma || null;
    row.classe = cleanData.classe || null;
    row.disciplina = cleanData.disciplina || cleanData.subject || null;
    row.trimestre = cleanData.trimestre || null;
    row.mac = typeof cleanData.mac === 'number' ? cleanData.mac : null;
    row.npt = typeof cleanData.npt === 'number' ? cleanData.npt : null;
    row.mt = typeof cleanData.mt === 'number' ? cleanData.mt : null;
    row.mfd = typeof cleanData.mfd === 'number' ? cleanData.mfd : null;
    row.observacao = cleanData.observacao || null;
    row.teacher_id = cleanData.teacherId || null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.academicYear || null;
    row.status = cleanData.status || 'lancada';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'mini_pautas_trimestrais') {
    row.school_id = cleanData.schoolId || cleanData.school_id || null;
    row.school_name = cleanData.schoolName || cleanData.school_name || null;
    row.turma_id = cleanData.turmaId || cleanData.turma_id || null;
    row.turma = cleanData.turma || cleanData.turmaName || null;
    row.classe = cleanData.classe || null;
    row.periodo = cleanData.periodo || null;
    row.disciplina = cleanData.disciplina || cleanData.subject || null;
    row.trimestre = cleanData.trimestre || null;
    row.teacher_id = cleanData.teacherId || cleanData.teacher_id || null;
    row.teacher_name = cleanData.teacherName || cleanData.teacher_name || null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.ano_lectivo || cleanData.academicYear || '2026/2027';
    row.escala_avaliacao = cleanData.escalaAvaliacao || cleanData.escala_avaliacao || null;
    const rawEstado = String(cleanData.estado || cleanData.status || 'rascunho').toLowerCase();
    const validEstados = new Set(['rascunho', 'submetida', 'devolvida', 'reenviada', 'aprovada']);
    row.estado = validEstados.has(rawEstado) ? rawEstado : 'rascunho';
    row.versao = typeof cleanData.versao === 'number' && Number.isFinite(cleanData.versao) && cleanData.versao >= 1 ? Math.round(cleanData.versao) : 1;
    row.ultimo_motivo_devolucao = cleanData.ultimoMotivoDevolucao || cleanData.ultimo_motivo_devolucao || null;
    row.ultima_resposta_professor = cleanData.ultimaRespostaProfessor || cleanData.ultima_resposta_professor || null;
    row.devolvida_por = cleanData.devolvidaPor || cleanData.devolvida_por || null;
    row.devolvida_em = (cleanData.devolvidaEm || cleanData.devolvida_em) ? toIsoSafe(cleanData.devolvidaEm || cleanData.devolvida_em) : null;
    row.aprovada_por = cleanData.aprovadaPor || cleanData.aprovada_por || null;
    row.aprovada_em = (cleanData.aprovadaEm || cleanData.aprovada_em) ? toIsoSafe(cleanData.aprovadaEm || cleanData.aprovada_em) : null;
    row.historico = Array.isArray(cleanData.historico) ? cleanData.historico : [];
    row.status = cleanData.status || row.estado || 'em_preenchimento';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'mini_pautas_disciplinas') {
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.turma_id = cleanData.turmaId || null;
    row.turma = cleanData.turma || cleanData.turmaName || null;
    row.classe = cleanData.classe || null;
    row.disciplina = cleanData.disciplina || cleanData.subject || null;
    row.teacher_id = cleanData.teacherId || null;
    row.teacher_name = cleanData.teacherName || null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.academicYear || null;
    row.status = cleanData.status || 'em_preenchimento';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'pautas_finais') {
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.turma_id = cleanData.turmaId || null;
    row.turma = cleanData.turma || cleanData.turmaName || null;
    row.classe = cleanData.classe || null;
    row.periodo = cleanData.periodo || null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.academicYear || null;
    row.status = cleanData.status || 'pendente';
    row.homologada_por = cleanData.homologadaPor || null;
    row.homologada_em = cleanData.homologadaEm ? toIsoSafe(cleanData.homologadaEm) : null;
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'notificacoes_operacionais') {
    row.user_id = cleanData.userId || cleanData.user_id || null;
    row.role_destino = String(cleanData.roleDestino || cleanData.role_destino || 'director');
    row.school_id = cleanData.schoolId || cleanData.school_id || null;
    row.school_name = cleanData.schoolName || cleanData.school_name || null;
    row.tipo = String(cleanData.tipo || 'sistema');
    row.entidade_id = String(cleanData.entidadeId || cleanData.entidade_id || cleanId);
    row.titulo = String(cleanData.titulo || cleanData.title || 'Notificação SIGRE');
    row.mensagem = String(cleanData.mensagem || cleanData.message || '');
    row.classe = cleanData.classe || null;
    row.turma = cleanData.turma || null;
    row.disciplina = cleanData.disciplina || null;
    row.trimestre = cleanData.trimestre || null;
    row.lida = Boolean(cleanData.lida ?? false);
    row.created_at = toIsoSafe(cleanData.createdAt || cleanData.created_at || updatedAtIso);
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'attendance') {
    row.school_id = cleanData.schoolId || cleanData.school_id || null;
    row.school_name = cleanData.schoolName || cleanData.school_name || null;
    row.student_id = cleanData.studentId || cleanData.student_id || null;
    row.teacher_id = cleanData.teacherId || cleanData.teacher_id || null;
    row.turma_id = cleanData.turmaId || cleanData.turma_id || null;
    row.status = cleanData.status || 'presente';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'student_attendance' || table === 'teacher_attendance' || table === 'attendance_notes' || table === 'chat_channels') {
    row.school_id = cleanData.schoolId || cleanData.school_id || null;
    row.school_name = cleanData.schoolName || cleanData.school_name || null;
    if (table === 'student_attendance') {
      row.student_id = cleanData.studentId || cleanData.student_id || null;
      row.turma_id = cleanData.turmaId || cleanData.turma_id || null;
      row.classe = cleanData.classe || null;
      row.turma = cleanData.turma || null;
      row.date = cleanData.date || null;
    } else if (table === 'teacher_attendance') {
      row.teacher_id = cleanData.teacherId || cleanData.teacher_id || null;
      row.date = cleanData.date || null;
    } else if (table === 'attendance_notes') {
      row.author_id = cleanData.authorId || cleanData.author_id || null;
      row.date = cleanData.date || null;
    } else if (table === 'chat_channels') {
      row.name = cleanData.name || cleanData.title || null;
      row.type = cleanData.type || null;
    }
    row.status = cleanData.status || 'Ativo';
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'quick_requests') {
    row.protocol = cleanData.protocol ? String(cleanData.protocol).trim().toUpperCase() : null;
    row.status = cleanData.status || 'PENDENTE';
    row.target_school_id = cleanData.targetSchoolId || null;
    row.school_id = cleanData.schoolId || null;
    row.request_type = cleanData.requestType || cleanData.type || null;
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'audit_logs') {
    row.action = cleanData.action || null;
    row.severity = cleanData.severity || 'INFO';
    row.actor_id = cleanData.actorId || null;
    row.actor_role = cleanData.actorRole || null;
    row.target_id = cleanData.targetId || null;
    row.target_type = cleanData.targetType || null;
    row.timestamp = toIsoSafe(cleanData.timestamp);
    row.updated_at = updatedAtIso;
  } else if (table === 'tombstones') {
    row.key = cleanData.key || null;
    row.col = cleanData.col || null;
    row.entity_id = cleanData.id || null;
    row.deleted_at = toIsoSafe(cleanData.deletedAt || updatedAtIso);
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'stats') {
    row.updated_at = updatedAtIso;
  } else if (table === 'backups') {
    row.filename = cleanData.filename || `${id}.json`;
    row.actor = String(cleanData.actor || 'dmedoquessua@gmail.com').slice(0, 180);
    row.label = cleanData.label || 'manual';
    row.size_bytes = Number(cleanData.sizeBytes || 0);
    row.created_at_ms = toMsSafe(cleanData.createdAt);
    row.timestamp = toIsoSafe(cleanData.timestamp || cleanData.isoDate);
  } else if (table === 'rag_documents') {
    row.title = String(cleanData.title || 'Documento SIGRE').slice(0, 300);
    row.category = cleanData.category || 'normativo_med';
    row.author = cleanData.author || 'DME Quêssua';
    row.created_at = toIsoSafe(cleanData.createdAt);
    row.updated_at = updatedAtIso;
  } else if (table === 'admins') {
    row.email = typeof cleanData.email === 'string' ? cleanData.email.trim().toLowerCase() : null;
    row.updated_at = updatedAtIso;
  } else if (table === 'system_health') {
    row.active_backend = ['firestore', 'supabase', 'hybrid'].includes(cleanData.activeBackend)
      ? cleanData.activeBackend
      : 'supabase';
    row.firestore_status = ['online', 'degraded', 'quota_exceeded', 'offline'].includes(cleanData.firestoreStatus)
      ? cleanData.firestoreStatus
      : 'online';
    row.supabase_status = ['online', 'degraded', 'offline'].includes(cleanData.supabaseStatus)
      ? cleanData.supabaseStatus
      : 'online';
    row.failover_active = Boolean(cleanData.failoverActive);
    row.firestore_quota_exceeded = Boolean(
      cleanData.firestoreQuotaExceeded ?? cleanData.firestore_quota_exceeded ?? false
    );
    row.last_error = cleanData.lastError ? String(cleanData.lastError).slice(0, 1000) : null;
    row.pending_sync_count = Number(cleanData.pendingSyncCount || 0);
    row.updated_at = updatedAtIso;
  } else if (table === 'meeting_participants') {
    row.room_id = String(cleanData.roomId || '').trim();
    row.socket_id = cleanData.socketId || null;
    row.last_seen = typeof cleanData.lastSeen === 'number' ? Math.round(cleanData.lastSeen) : null;
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'meeting_signals') {
    row.room_id = String(cleanData.roomId || '').trim();
    row.from_peer_id = cleanData.fromPeerId || null;
    row.to_peer_id = cleanData.toPeerId || null;
    row.payload = typeof cleanData.payload === 'string' ? cleanData.payload : JSON.stringify(cleanData.payload || {});
    row.created_at_ms = toMsSafe(cleanData.createdAt);
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else if (table === 'meeting_chat') {
    row.room_id = String(cleanData.roomId || '').trim();
    row.created_at_ms = toMsSafe(cleanData.createdAt);
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  } else {
    row.updated_at = updatedAtIso;
    if ('schoolId' in cleanData) row.school_id = cleanData.schoolId || null;
    if ('schoolName' in cleanData) row.school_name = cleanData.schoolName || null;
    if ('teacherId' in cleanData) row.teacher_id = cleanData.teacherId || null;
    if ('studentId' in cleanData) row.student_id = cleanData.studentId || null;
    if ('turmaId' in cleanData) row.turma_id = cleanData.turmaId || null;
    if ('status' in cleanData) row.status = cleanData.status || null;
    if ('bi' in cleanData) row.bi = cleanData.bi || null;
    if ('roomId' in cleanData) row.room_id = cleanData.roomId || null;
    if ('senderId' in cleanData) row.sender_id = cleanData.senderId || null;
  }

  // Sincronização bidirecional estrita: reutiliza o objeto já sanitizado sem re-clonar pela 3.ª vez
  const syncedData: Record<string, any> = { ...cleanData, id: cleanData.id || cleanId };
  if ('status' in row && row.status != null) syncedData.status = row.status;
  if ('email' in row && row.email != null) syncedData.email = row.email;
  if ('school_id' in row && row.school_id != null && !syncedData.schoolId) syncedData.schoolId = row.school_id;
  if ('school_name' in row && row.school_name != null && !syncedData.schoolName) syncedData.schoolName = row.school_name;
  if ('classe' in row && row.classe != null && !syncedData.classe) syncedData.classe = row.classe;
  if ('turma' in row && row.turma != null && !syncedData.turma) syncedData.turma = row.turma;
  if ('periodo' in row && row.periodo != null && !syncedData.periodo) syncedData.periodo = row.periodo;
  if ('disciplina' in row && row.disciplina != null && !syncedData.disciplina) syncedData.disciplina = row.disciplina;
  if ('trimestre' in row && row.trimestre != null && !syncedData.trimestre) syncedData.trimestre = row.trimestre;
  if ('perfil' in row && row.perfil != null && !syncedData.perfil) syncedData.perfil = row.perfil;
  if ('updated_at' in row && row.updated_at != null) syncedData.updatedAt = row.updated_at;
  if ('updated_at_ms' in row && row.updated_at_ms != null) syncedData._updatedAt = row.updated_at_ms;
  row.data = syncedData;

  // Filtragem estrita pela whitelist real da tabela SQL + colunas detectadas como ausentes no PostgREST.
  // Nenhum atributo é perdido: todos permanecem integralmente dentro de `row.data` (JSONB).
  const allowedCols = ALLOWED_COLUMNS_BY_TABLE[table];
  const runtimeMissing = getRuntimeMissingCols(table);
  for (const key of Object.keys(row)) {
    if (key === 'id' || key === 'data') continue;
    if (runtimeMissing.has(key)) {
      delete row[key];
      continue;
    }
    if (allowedCols && !allowedCols.has(key)) {
      delete row[key];
      continue;
    }
    if (!allowedCols && !BASE_SYNC_COLS_NO_MS.includes(key as any)) {
      delete row[key];
      continue;
    }
    if (row[key] === undefined) {
      row[key] = null;
    }
  }

  return row;
}

export function extractSupabaseRecord<T = any>(row: any): T | null {
  if (!row) return null;
  if (row.data && typeof row.data === 'object') {
    const base: Record<string, any> = { ...row.data };
    // Sincronizar colunas tipadas do Postgres de volta no objeto JS para que
    // edições diretas nas colunas nunca fiquem invisíveis na UI.
    base.id = row.id || base.id;
    if (row.name != null && String(row.name).trim() !== '') base.name = row.name;
    if (row.codigo_sige != null && String(row.codigo_sige).trim() !== '') base.codigoSIGE = row.codigo_sige;
    if (row.bi_nif != null && String(row.bi_nif).trim() !== '') base.biNif = row.bi_nif;
    if (row.bi != null && String(row.bi).trim() !== '') base.bi = row.bi;
    if (row.numero_documento != null && String(row.numero_documento).trim() !== '') {
      const normRowDoc = String(row.numero_documento)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
      if (
        normRowDoc !== 'sem documento' &&
        normRowDoc !== 'sem bi' &&
        !normRowDoc.startsWith('pendente')
      ) {
        base.numeroDocumento = row.numero_documento;
      }
    }
    if (row.status != null && String(row.status).trim() !== '') base.status = row.status;
    if (row.email != null && String(row.email).trim() !== '') base.email = row.email;
    if (row.school_id != null && String(row.school_id).trim() !== '') base.schoolId = row.school_id;
    if (row.escola_id != null && String(row.escola_id).trim() !== '') base.escolaId = row.escola_id;
    if (row.school_name != null && String(row.school_name).trim() !== '') base.schoolName = row.school_name;
    if (row.nome_escola != null && String(row.nome_escola).trim() !== '') base.nomeEscola = row.nome_escola;
    if (row.escola != null && String(row.escola).trim() !== '') base.escola = row.escola;
    if (row.teacher_id != null && String(row.teacher_id).trim() !== '') base.teacherId = row.teacher_id;
    if (row.student_id != null && String(row.student_id).trim() !== '') base.studentId = row.student_id;
    if (row.turma_id != null && String(row.turma_id).trim() !== '') base.turmaId = row.turma_id;
    if (row.turma != null && String(row.turma).trim() !== '') base.turma = row.turma;
    if (row.classe != null && String(row.classe).trim() !== '') base.classe = row.classe;
    if (row.periodo != null && String(row.periodo).trim() !== '') base.periodo = row.periodo;
    if (row.disciplina != null && String(row.disciplina).trim() !== '') base.disciplina = row.disciplina;
    if (row.trimestre != null && String(row.trimestre).trim() !== '') base.trimestre = row.trimestre;
    if (row.mac != null && base.mac == null) base.mac = Number(row.mac);
    if (row.npt != null && base.npt == null) base.npt = Number(row.npt);
    if (row.mt != null && base.mt == null) base.mt = Number(row.mt);
    if (row.mfd != null && base.mfd == null) base.mfd = Number(row.mfd);
    if (row.perfil != null && !base.perfil) base.perfil = row.perfil;
    if (row.app_type != null && !base.type) base.type = row.app_type;
    if (row.sala_id != null && String(row.sala_id).trim() !== '' && !base.salaId) base.salaId = row.sala_id;
    if (row.estado_matricula != null && String(row.estado_matricula).trim() !== '' && !base.estadoMatricula) base.estadoMatricula = row.estado_matricula;
    if (row.escala_avaliacao != null && !base.escalaAvaliacao) base.escalaAvaliacao = row.escala_avaliacao;
    if (row.estado != null && String(row.estado).trim() !== '' && !base.estado) base.estado = row.estado;
    if (row.versao != null && base.versao == null) base.versao = Number(row.versao);
    if (row.lida != null && base.lida == null) base.lida = Boolean(row.lida);
    if (row.role_destino != null && !base.roleDestino) base.roleDestino = row.role_destino;
    if (row.tipo != null && !base.tipo) base.tipo = row.tipo;
    if (row.entidade_id != null && !base.entidadeId) base.entidadeId = row.entidade_id;
    if (row.capacidade_maxima != null && base.capacidadeMaxima == null) base.capacidadeMaxima = Number(row.capacidade_maxima);
    if (row.turno != null && !base.turno) base.turno = row.turno;
    if (row.designacao != null && !base.designacao) base.designacao = row.designacao;
    if (row.modalidade != null && !base.modalidade) base.modalidade = row.modalidade;
    if (row.curso != null && base.curso == null) base.curso = row.curso;
    if (Array.isArray(row.teacher_ids) && !Array.isArray(base.teacherIds)) base.teacherIds = row.teacher_ids;
    if (Array.isArray(row.teacher_names) && !Array.isArray(base.teacherNames)) base.teacherNames = row.teacher_names;
    if (row.updated_at != null) base.updatedAt = row.updated_at;
    if (row.updated_at_ms != null) base._updatedAt = Number(row.updated_at_ms);
    return base as T;
  }
  return row as T;
}

function getOrderColumn(table: string, orderField?: string): string {
  const field = orderField || (table === 'audit_logs' ? 'timestamp' : 'updatedAt');
  const map = FIELD_TO_COLUMN_BY_TABLE[table];
  if (map && map[field]) return map[field];
  if (field === 'updatedAt') return 'updated_at';
  if (field === '_updatedAt') return 'updated_at_ms';
  if (field === 'timestamp') return 'timestamp';
  if (field === 'createdAt') return 'created_at';
  return 'updated_at';
}

function isDevSyncLog(): boolean {
  try {
    return Boolean(typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV);
  } catch {
    return false;
  }
}

function logSyncWarn(...args: unknown[]): void {
  if (isDevSyncLog()) {
    console.warn(...args);
  }
}

function applySupabaseFilter(q: any, table: string, f: SupabaseFilter): any {
  if (f.value === null || f.value === undefined) {
    return q;
  }
  const map = FIELD_TO_COLUMN_BY_TABLE[table];
  const col = map?.[f.field];
  if (col) {
    if (f.op === 'in' && Array.isArray(f.value)) {
      const cleanValues = f.value.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
      if (cleanValues.length === 0) return q;
      return q.in(col, cleanValues);
    }
    if (f.op === 'ilike') {
      const term = String(f.value || '').trim();
      if (!term) return q;
      return q.ilike(col, `%${term}%`);
    }
    if (col === 'email' || col === 'email_pessoal') {
      const cleanEmail = String(f.value || '').trim();
      if (!cleanEmail) return q;
      return q.ilike(col, cleanEmail);
    }
    return q.eq(col, f.value);
  }
  // Filter inside JSONB column via PostgREST filter syntax
  const safeField = f.field.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeField) return q;
  if (f.op === 'in' && Array.isArray(f.value)) {
    const cleanValues = f.value.filter((v) => v !== null && v !== undefined).map(String).filter(Boolean);
    if (cleanValues.length === 0) return q;
    return q.in(`data->>${safeField}`, cleanValues);
  }
  if (f.op === 'ilike') {
    const term = String(f.value || '').trim();
    if (!term) return q;
    return q.ilike(`data->>${safeField}`, `%${term}%`);
  }
  return q.eq(`data->>${safeField}`, String(f.value));
}

export function shouldRelayViaSigreServer(): boolean {
  return shouldUseServerSupabaseRelay();
}

export function isAnonOrJwtAuthError(error: any): boolean {
  if (!error) return false;
  const code = String(error?.code || '').toUpperCase();
  const msg = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();
  return (
    code === '42501' ||
    code === '401' ||
    code === '403' ||
    code === 'PGRST301' ||
    msg.includes('permission denied') ||
    msg.includes('to anon') ||
    msg.includes('row-level security') ||
    msg.includes('jwt') ||
    msg.includes('unauthorized')
  );
}

async function ensureAuthenticatedSessionOrRelay(
  timeoutMs = 2500
): Promise<{ useRelay: boolean; authenticated: boolean }> {
  if (shouldUseServerSupabaseRelay()) {
    return { useRelay: true, authenticated: true };
  }
  if (isExpressApiAvailable()) {
    const relayReady = await ensureRelaySessionIfExpress(timeoutMs);
    if (relayReady || shouldUseServerSupabaseRelay()) {
      return { useRelay: true, authenticated: true };
    }
  }
  if (!isSupabaseFirebaseJwtEnabled()) {
    return { useRelay: false, authenticated: true };
  }
  if (hasActiveSupabaseAuthSession()) {
    return { useRelay: shouldUseServerSupabaseRelay(), authenticated: true };
  }
  await waitForFirebaseAuthReady(timeoutMs);
  if (shouldUseServerSupabaseRelay()) {
    return { useRelay: true, authenticated: true };
  }
  if (isExpressApiAvailable() && hasActiveSupabaseAuthSession()) {
    const relayReady = await ensureRelaySessionIfExpress(1500);
    if (relayReady) {
      return { useRelay: true, authenticated: true };
    }
  }
  return { useRelay: shouldUseServerSupabaseRelay(), authenticated: hasActiveSupabaseAuthSession() };
}

async function tryRecoverRelayForAuthError(error: any): Promise<boolean> {
  if (!isExpressApiAvailable()) return false;
  if (shouldUseServerSupabaseRelay()) return true;
  if (isAnonOrJwtAuthError(error)) {
    return await ensureSigreSessionReady(2000);
  }
  return false;
}

export async function executeSupabaseRpc<T = any>(
  fn: string,
  args?: Record<string, any>
): Promise<{ data: T | null; error: any }> {
  const { useRelay, authenticated } = await ensureAuthenticatedSessionOrRelay(2500);
  if (useRelay) {
    try {
      const res = await callSupabaseRelay<{ ok: boolean; data?: T; error?: any }>('/api/supabase/rpc', {
        method: 'POST',
        body: { fn, args: args || {} },
      });
      return { data: (res?.data ?? null) as T | null, error: res?.ok ? null : res?.error || { message: 'Falha RPC.' } };
    } catch (err: any) {
      return { data: null, error: { code: 'RELAY_ERROR', message: err?.message || 'Falha na chamada RPC.' } };
    }
  }
  const client = getSupabaseClient();
  if (!client) {
    return { data: null, error: { code: 'NO_CLIENT', message: 'Ligação ao servidor central temporariamente indisponível.' } };
  }
  if (!authenticated && isSupabaseFirebaseJwtEnabled()) {
    return { data: null, error: { code: 'AUTH_REQUIRED', message: MISSING_FIREBASE_AUTH_MSG } };
  }
  try {
    const res = await withSupabaseWriteTimeout(client.rpc(fn, args || {}), SUPABASE_READ_TIMEOUT_MS);
    if (res.error && (await tryRecoverRelayForAuthError(res.error))) {
      const relayRes = await callSupabaseRelay<{ ok: boolean; data?: T; error?: any }>('/api/supabase/rpc', {
        method: 'POST',
        body: { fn, args: args || {} },
      });
      return {
        data: (relayRes?.data ?? null) as T | null,
        error: relayRes?.ok ? null : relayRes?.error || res.error,
      };
    }
    return { data: (res.data ?? null) as T | null, error: res.error || null };
  } catch (err: any) {
    return { data: null, error: err };
  }
}

export async function relaySupabaseRawQuery<T = any>(req: {
  table: string;
  select?: string;
  filters?: Array<{ col: string; op?: string; value: any }>;
  orExpr?: string;
  order?: Array<{ col: string; ascending?: boolean }>;
  range?: [number, number];
  limit?: number;
  head?: boolean;
  countMode?: 'exact' | 'estimated';
  maybeSingle?: boolean;
  single?: boolean;
}): Promise<{ data: T | null; count?: number | null; error: any }> {
  try {
    await ensureRelaySessionIfExpress(2000);
    const res = await callSupabaseRelay<{ ok: boolean; data?: T; count?: number; error?: any }>('/api/supabase/query', {
      method: 'POST',
      body: {
        op: 'raw_query',
        ...req,
      },
    });
    return {
      data: (res?.data ?? null) as T | null,
      count: typeof res?.count === 'number' ? res.count : null,
      error: res?.ok ? null : res?.error || { message: 'Falha na consulta.' },
    };
  } catch (err: any) {
    return { data: null, count: null, error: err };
  }
}

export async function relaySupabaseRawWrite<T = any>(req: {
  table: string;
  mode?: 'upsert' | 'update' | 'insert';
  id?: string;
  row?: Record<string, any>;
  rows?: Record<string, any>[];
  filters?: Array<{ col: string; op?: string; value: any }>;
  onConflict?: string;
  ignoreDuplicates?: boolean;
  allowUpsertIfMissing?: boolean;
  select?: string;
}): Promise<{ data: T | null; error: any }> {
  try {
    await ensureRelaySessionIfExpress(2000);
    if (Array.isArray(req.rows)) {
      const res = await callSupabaseRelay<{ ok: boolean; count?: number; error?: any }>('/api/supabase/batch-upsert', {
        method: 'POST',
        body: {
          table: req.table,
          rows: req.rows,
          onConflict: req.onConflict || 'id',
          ignoreDuplicates: Boolean(req.ignoreDuplicates),
        },
      });
      return { data: (res?.ok ? req.rows : null) as T | null, error: res?.ok ? null : res?.error || { message: 'Falha no lote.' } };
    }
    const res = await callSupabaseRelay<{ ok: boolean; data?: T; error?: any }>('/api/supabase/write', {
      method: 'POST',
      body: {
        table: req.table,
        mode: req.mode || 'upsert',
        id: req.id,
        row: req.row,
        filters: req.filters,
        onConflict: req.onConflict,
        ignoreDuplicates: req.ignoreDuplicates,
        allowUpsertIfMissing: req.allowUpsertIfMissing,
        select: req.select,
      },
    });
    return {
      data: (res?.data ?? null) as T | null,
      error: res?.ok ? null : res?.error || { message: 'Falha ao gravar.' },
    };
  } catch (err: any) {
    return { data: null, error: err };
  }
}

export async function relaySupabaseRawDelete(req: {
  table: string;
  id?: string;
  colName?: string;
  filters?: Array<{ field?: string; col?: string; op?: string; value: any }>;
  recordTombstone?: boolean;
}): Promise<{ ok: boolean; error?: any }> {
  try {
    await ensureRelaySessionIfExpress(2000);
    const res = await callSupabaseRelay<{ ok: boolean; error?: any }>('/api/supabase/delete', {
      method: 'POST',
      body: req,
    });
    return { ok: Boolean(res?.ok), error: res?.error };
  } catch (err: any) {
    return { ok: false, error: err };
  }
}

export async function supabaseGetDocDetailed<T = any>(
  colName: string,
  docId: string,
  options?: { bypassCache?: boolean }
): Promise<{ ok: boolean; data: T | null; error?: any }> {
  const table = resolveSupabaseTable(colName);
  const client = getSupabaseClient();
  if (!docId || (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable())) {
    return {
      ok: false,
      data: null,
      error: { message: 'Ligação ao servidor central temporariamente indisponível.' },
    };
  }
  if (!options?.bypassCache) {
    const cached = getCachedDocRead<T>(table, docId);
    if (cached.hit) {
      return { ok: true, data: cached.data };
    }
    const l1Record = findSwrRecordById<Record<string, any>>(table, docId, 120_000);
    if (l1Record) {
      setCachedDocRead(table, docId, l1Record as T);
      return { ok: true, data: l1Record as T };
    }
  }
  const dedupeKey = `doc::${table}::${docId}`;
  return dedupeInFlight(dedupeKey, async () => {
    try {
      const fetchViaRelay = async (): Promise<{ ok: boolean; data: T | null; error?: any }> => {
        const res = await callSupabaseRelay<{ ok: boolean; data?: any; error?: any }>('/api/supabase/query', {
          method: 'POST',
          body: { op: 'get', table, id: docId, select: 'id, data, updated_at' },
        });
        if (!res?.ok) return { ok: false, data: null, error: res?.error };
        const record = res.data ? extractSupabaseRecord<T>(res.data) : null;
        if (record && typeof record === 'object') {
          recordConfirmedDocHash(table, docId, record as Record<string, any>);
        }
        setCachedDocRead(table, docId, record);
        return { ok: true, data: record };
      };

      const { useRelay, authenticated } = await ensureAuthenticatedSessionOrRelay(2500);
      if (useRelay) {
        return await fetchViaRelay();
      }
      if (!client) {
        return {
          ok: false,
          data: null,
          error: { message: 'Ligação ao servidor central temporariamente indisponível.' },
        };
      }
      if (!authenticated && isSupabaseFirebaseJwtEnabled()) {
        return { ok: false, data: null, error: { code: 'AUTH_REQUIRED', message: MISSING_FIREBASE_AUTH_MSG } };
      }
      const { data, error } = await withSupabaseWriteTimeout(
        client.from(table).select('id, data, updated_at').eq('id', docId).maybeSingle(),
        SUPABASE_READ_TIMEOUT_MS
      );
      if (error) {
        if (await tryRecoverRelayForAuthError(error)) {
          return await fetchViaRelay();
        }
        return { ok: false, data: null, error };
      }
      // Guard against silent empty-RLS responses on direct PostgREST SELECT when Express relay is available
      if (!data && isExpressApiAvailable()) {
        const relayReady = await ensureRelaySessionIfExpress(1800);
        if (relayReady || shouldUseServerSupabaseRelay()) {
          return await fetchViaRelay();
        }
      }
      const record = data ? extractSupabaseRecord<T>(data) : null;
      if (record && typeof record === 'object') {
        recordConfirmedDocHash(table, docId, record as Record<string, any>);
      }
      setCachedDocRead(table, docId, record);
      return { ok: true, data: record };
    } catch (error) {
      return { ok: false, data: null, error };
    }
  });
}

export async function supabaseGetDoc<T = any>(colName: string, docId: string): Promise<T | null> {
  const res = await supabaseGetDocDetailed<T>(colName, docId);
  return res.data;
}

export async function supabaseDocExists(colName: string, docId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!docId || (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable())) return false;
  const table = resolveSupabaseTable(colName);
  const cached = getCachedDocRead(table, docId);
  if (cached.hit) return cached.data !== null;
  const dedupeKey = `exists::${table}::${docId}`;
  return dedupeInFlight(dedupeKey, async () => {
    try {
      const { useRelay, authenticated } = await ensureAuthenticatedSessionOrRelay(2500);
      if (useRelay) {
        const res = await callSupabaseRelay<{ ok: boolean; data?: any }>('/api/supabase/query', {
          method: 'POST',
          body: { op: 'exists', table, id: docId },
        });
        return Boolean(res?.ok && res.data);
      }
      if (!client) return false;
      if (!authenticated && isSupabaseFirebaseJwtEnabled()) return false;
      const { count, error } = await withSupabaseWriteTimeout(
        client.from(table).select('id', { count: 'exact', head: true }).eq('id', docId),
        SUPABASE_READ_TIMEOUT_MS
      );
      if (error) {
        if (await tryRecoverRelayForAuthError(error)) {
          const res = await callSupabaseRelay<{ ok: boolean; data?: any }>('/api/supabase/query', {
            method: 'POST',
            body: { op: 'exists', table, id: docId },
          });
          return Boolean(res?.ok && res.data);
        }
        return false;
      }
      return Number(count || 0) > 0;
    } catch {
      return false;
    }
  });
}

export interface SupabaseWriteResult<T = any> {
  ok: boolean;
  data?: T | null;
  error?: string;
  code?: string;
  details?: string;
  hint?: string;
  queued?: boolean;
  offline?: boolean;
  noOp?: boolean;
}

export const OFFLINE_OUTBOX_STORAGE_KEY = 'sigre_pending_outbox';
const RETRY_BACKOFF_MS = [2_000, 5_000] as const;
const MAX_OUTBOX_AUTO_ATTEMPTS = 3;
const MAX_REALTIME_RECONNECT_ATTEMPTS = 3;
const REALTIME_RECONNECT_DELAYS_MS = [2_000, 5_000, 15_000] as const;
const AUXILIARY_TELEMETRY_TABLES = new Set(['stats', 'audit_logs', 'system_health', 'backups']);
const TRIGGER_SCHEMA_MISMATCH_TABLES = new Set<string>();

export interface SigreOutboxEntry {
  id: string;
  op: 'upsert' | 'update' | 'delete';
  table: string;
  docId: string;
  ownerUid?: string;
  payload?: Record<string, any>;
  merge?: boolean;
  recordTombstone?: boolean;
  queuedAt: number;
  attempts: number;
  lastError?: string;
  failed?: boolean;
  transientFailure?: boolean;
}

export function getActiveOutboxOwnerUid(): string {
  const uid = getActiveCacheUid();
  return uid && uid !== GUEST_CACHE_UID ? uid : GUEST_CACHE_UID;
}

export function partitionOutboxEntriesByOwner(
  entries: SigreOutboxEntry[],
  currentUid: string
): { owned: SigreOutboxEntry[]; foreign: SigreOutboxEntry[] } {
  const normalizedUid = String(currentUid || '').trim().toLowerCase();
  if (!normalizedUid || normalizedUid === GUEST_CACHE_UID) {
    return { owned: [], foreign: entries.slice() };
  }
  const owned: SigreOutboxEntry[] = [];
  const foreign: SigreOutboxEntry[] = [];
  for (const item of entries) {
    const itemOwner = String(item.ownerUid || '').trim().toLowerCase();
    if (itemOwner && itemOwner === normalizedUid) {
      owned.push(item);
    } else {
      foreign.push(item);
    }
  }
  return { owned, foreign };
}

let isFlushingOutbox = false;
let outboxRetryTimer: ReturnType<typeof setTimeout> | null = null;
let outboxRetryDelayMs = 1_000;

export const MISSING_FIREBASE_AUTH_MSG =
  'A sua sessão SIGRE expirou neste navegador. Inicie sessão novamente para sincronizar os seus dados com a nuvem — os seus dados locais continuam protegidos.';

let lastAuthRequiredNoticeAt = 0;

function notifyMissingFirebaseAuthOnce(table: string): void {
  const now = Date.now();
  if (now - lastAuthRequiredNoticeAt < 5_000) return;
  lastAuthRequiredNoticeAt = now;
  console.warn(`[Supabase] Operação aguardando confirmação de sessão SIGRE (${table}).`);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('sigre-cloud-write-error', {
          detail: {
            collection: table,
            message: MISSING_FIREBASE_AUTH_MSG,
            code: 'AUTH_REQUIRED',
            timestamp: now,
          },
        })
      );
    } catch {}
  }
}

async function ensureSupabaseAuthBeforeWrite(table: string): Promise<boolean> {
  if (!isSupabaseFirebaseJwtEnabled()) return true;
  if (hasActiveSupabaseAuthSession()) return true;
  if (isExpressApiAvailable()) {
    const ready = await ensureSigreSessionReady(2500);
    if (ready || hasActiveSupabaseAuthSession()) return true;
  }
  await waitForFirebaseAuthReady(2500);
  if (hasActiveSupabaseAuthSession()) return true;
  if (isExpressApiAvailable()) {
    const refreshed = await ensureSigreSessionReady(1500);
    if (refreshed || hasActiveSupabaseAuthSession()) return true;
  }
  // Never spam scary AUTH_REQUIRED banners for optional/auxiliary mirror tables
  if (!AUXILIARY_TELEMETRY_TABLES.has(table) && table !== 'homologacoes') {
    notifyMissingFirebaseAuthOnce(table);
  }
  return false;
}

export function formatSupabaseError(
  error: any,
  table?: string
): {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
  formatted: string;
} {
  const code = error?.code ? String(error.code).trim() : undefined;
  const rawMessage = String(error?.message || error || 'Não foi possível concluir a sincronização com o servidor central agora.').trim();
  const details = error?.details ? String(error.details).trim() : undefined;
  const rawHint = error?.hint ? String(error.hint).trim() : undefined;
  const lower = `${code || ''} ${rawMessage} ${details || ''} ${rawHint || ''}`.toLowerCase();
  const isAnonPermissionDenied =
    code === '42501' &&
    (lower.includes('to anon') ||
      lower.includes('permission denied') ||
      (isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()));

  if (error) {
    console.warn('[SIGRE Sync] Detalhe técnico de sincronização:', { table, code, rawMessage });
  }

  let message = rawMessage;
  let hint = isAnonPermissionDenied ? undefined : rawHint;
  if (isAnonPermissionDenied) {
    message =
      isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()
        ? MISSING_FIREBASE_AUTH_MSG
        : 'Acesso negado pelas regras de segurança do servidor para esta operação.';
  } else if (code === '53100' || code === '507' || lower.includes('insufficient_storage') || lower.includes('disk full') || lower.includes('out of disk') || lower.includes('storage quota')) {
    message = 'O servidor central atingiu o limite de armazenamento temporário. Os seus registos locais continuam protegidos.';
  } else if (lower.includes('egress') || (lower.includes('exceed') && lower.includes('quota'))) {
    message = 'O tráfego do servidor central atingiu o limite temporário. Os seus registos locais continuam protegidos.';
  } else if (code === '413' || lower.includes('payload too large') || lower.includes('request entity too large')) {
    message = 'O volume de dados deste envio excede o limite de uma única remessa. Tente guardar por partes.';
  } else if (code === '429' || lower.includes('too many requests') || lower.includes('rate limit')) {
    message = 'Muitos acessos em simultâneo no servidor escolar. O sistema tentará novamente em instantes.';
  } else if (code === '53300' || lower.includes('too many connections')) {
    message = 'Pico de ligações simultâneas no servidor escolar. Tente novamente em poucos segundos.';
  }

  const parts: string[] = [];
  if (table && code) parts.push(`[${table}, ${code}]`);
  else if (code) parts.push(`[${code}]`);
  else if (table) parts.push(`[${table}]`);
  parts.push(message);
  if (details && details !== rawMessage) parts.push(`Detalhes: ${details}`);
  if (hint && hint !== rawMessage) parts.push(`Dica: ${hint}`);
  return { code, message, details, hint, formatted: parts.join(' — ') };
}

function isUpdatedAtMsTriggerError(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === '42703' && msg.includes('updated_at_ms');
}

function extractMissingColumnName(error: { message?: string; details?: string; code?: string } | null | undefined): string | null {
  if (!error) return null;
  const code = String(error.code || '');
  const combined = `${error.message || ''} ${error.details || ''}`;
  // PostgREST PGRST204: "Could not find the 'perfil' column of 'applications' in the schema cache"
  const pgrstMatch = combined.match(/could not find the '([^']+)' column/i);
  if (pgrstMatch && pgrstMatch[1]) return pgrstMatch[1].trim();
  // Postgres 42703: column "foo" of relation "bar" does not exist
  const pgColMatch = combined.match(/column\s+"?([a-zA-Z0-9_]+)"?\s+(?:of relation\s+"?[^"]+"?\s+)?does not exist/i);
  if (pgColMatch && pgColMatch[1]) return pgColMatch[1].trim();
  if (code === 'PGRST204') {
    const anyQuote = combined.match(/'([a-zA-Z0-9_]+)'/);
    if (anyQuote && anyQuote[1]) return anyQuote[1].trim();
  }
  return null;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isTransientNetworkError(error: any): boolean {
  if (isBrowserOffline()) return true;
  const code = String(error?.code || '').toUpperCase();
  const msg = String(error?.message || error || '').toLowerCase();
  if (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'PGRST000' ||
    code === '429' ||
    code === '502' ||
    code === '503' ||
    code === '504' ||
    code === '53300'
  ) {
    return true;
  }
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('tempo limite') ||
    msg.includes('too many requests') ||
    msg.includes('too many connections') ||
    msg.includes('rate limit') ||
    msg.includes('aborterror') ||
    msg.includes('aborted') ||
    (msg.includes('fetch') && msg.includes('error')) ||
    /\b(429|502|503|504|520|522|524)\b/.test(msg)
  );
}

function mapLegacyApplicationStatus(status: string): string {
  const s = String(status || 'pendente').toLowerCase();
  if (s === 'homologado') return 'aprovado';
  if (s === 'indeferido') return 'rejeitado';
  if (s === 'indefinido') return 'pendente';
  if (['pendente', 'em_analise', 'aprovado', 'rejeitado'].includes(s)) return s;
  return 'pendente';
}

function readOutbox(): SigreOutboxEntry[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOutbox(entries: SigreOutboxEntry[]): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  try {
    if (entries.length === 0) {
      localStorage.removeItem(OFFLINE_OUTBOX_STORAGE_KEY);
    } else {
      // Sem corte silencioso: mantém todos os registos pendentes até confirmação do servidor central
      localStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(entries));
    }
    try {
      window.dispatchEvent(
        new CustomEvent('sigre-outbox-changed', {
          detail: {
            count: entries.length,
            failedCount: entries.filter((e) => Boolean(e.failed)).length,
          },
        })
      );
    } catch {}
    return true;
  } catch (err: any) {
    console.warn('[SIGRE Outbox] Quota local excedida ao guardar fila offline:', err);
    emitOutboxEvent({
      status: 'error',
      count: entries.length,
      message: 'Espaço local do dispositivo quase cheio ao proteger a Caderneta Offline. Mantenha a aplicação aberta com internet até concluir a sincronização.',
    });
    return false;
  }
}

export function getSigrePendingOutboxCount(): number {
  return readOutbox().length;
}

export function getSigrePendingOutboxCountForUser(uid?: string): number {
  const owner = String(uid || getActiveOutboxOwnerUid()).trim().toLowerCase();
  if (!owner || owner === GUEST_CACHE_UID) return readOutbox().length;
  return partitionOutboxEntriesByOwner(readOutbox(), owner).owned.length;
}

export function getSigreFailedOutboxCount(): number {
  const owner = getActiveOutboxOwnerUid();
  const list = readOutbox();
  if (owner === GUEST_CACHE_UID) return 0;
  return partitionOutboxEntriesByOwner(list, owner).owned.filter((e) => Boolean(e.failed)).length;
}

export function clearSigrePendingOutbox(): void {
  if (outboxRetryTimer) {
    clearTimeout(outboxRetryTimer);
    outboxRetryTimer = null;
  }
  outboxRetryDelayMs = 1_000;
  writeOutbox([]);
}

function emitOutboxEvent(detail: {
  status: 'queued' | 'flushed' | 'error';
  count: number;
  message: string;
  table?: string;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('sigre-outbox-status', { detail }));
  } catch {}
}

function scheduleOutboxRetry(): void {
  if (typeof window === 'undefined') return;
  const currentUid = getActiveOutboxOwnerUid();
  const { owned } = partitionOutboxEntriesByOwner(readOutbox(), currentUid);
  const hasRetryable = owned.some((e) => !e.failed && e.attempts < MAX_OUTBOX_AUTO_ATTEMPTS);
  if (!hasRetryable) {
    outboxRetryDelayMs = 1_000;
    if (outboxRetryTimer) {
      clearTimeout(outboxRetryTimer);
      outboxRetryTimer = null;
    }
    return;
  }
  if (outboxRetryTimer) return;
  const waitMs = outboxRetryDelayMs;
  outboxRetryDelayMs = Math.min(Math.round(outboxRetryDelayMs * 2), 5_000);
  outboxRetryTimer = setTimeout(() => {
    outboxRetryTimer = null;
    if (!isBrowserOffline()) {
      void flushSigrePendingOutbox();
    }
  }, waitMs);
}

export function mergeOutboxEntrySmart(
  list: SigreOutboxEntry[],
  entry: Omit<SigreOutboxEntry, 'id' | 'queuedAt' | 'attempts'>
): { next: SigreOutboxEntry[]; cancelledPendingUpsert: boolean } {
  const cleanDocId = sanitizeCleanDocId(entry.docId);
  if (!cleanDocId || !entry.table) {
    return { next: list, cancelledPendingUpsert: false };
  }
  const entryOwner = String(entry.ownerUid || getActiveOutboxOwnerUid()).trim().toLowerCase();
  const entityKey = `${entry.table}::${cleanDocId}`;
  const isSameEntity = (item: SigreOutboxEntry) => {
    const itemOwner = String(item.ownerUid || '').trim().toLowerCase();
    if (entryOwner && itemOwner && itemOwner !== entryOwner) return false;
    return (
      item.id === entityKey ||
      (item.table === entry.table && sanitizeCleanDocId(item.docId) === cleanDocId)
    );
  };

  const existingForEntity = list.filter(isSameEntity);
  const remaining = list.filter((item) => !isSameEntity(item));

  // Se o registo ainda estava apenas como `upsert` local na outbox (nunca subiu ao servidor)
  // e recebeu um `delete` (ex.: Desfazer offline), cancela a operação sem acumular upsert + delete.
  if (entry.op === 'delete' && existingForEntity.some((item) => item.op === 'upsert')) {
    return { next: remaining, cancelledPendingUpsert: true };
  }

  remaining.push({
    ...entry,
    id: entityKey,
    docId: cleanDocId,
    ownerUid: entryOwner && entryOwner !== GUEST_CACHE_UID ? entryOwner : entry.ownerUid,
    payload: entry.payload ? sanitizeJsonRootObject(entry.payload) : undefined,
    queuedAt: Date.now(),
    attempts: 0,
    failed: false,
  });
  return { next: remaining, cancelledPendingUpsert: false };
}

function enqueueOutbox(entry: Omit<SigreOutboxEntry, 'id' | 'queuedAt' | 'attempts'>): void {
  const cleanDocId = sanitizeCleanDocId(entry.docId);
  if (!cleanDocId || !entry.table) return;
  const ownerUid = entry.ownerUid || getActiveOutboxOwnerUid();
  const list = readOutbox();
  const { next: filtered, cancelledPendingUpsert } = mergeOutboxEntrySmart(list, {
    ...entry,
    ownerUid,
  });
  writeOutbox(filtered);
  if (cancelledPendingUpsert) {
    emitOutboxEvent({
      status: 'flushed',
      count: filtered.length,
      table: entry.table,
      message: 'Alteração pendente removida da Caderneta Offline.',
    });
    return;
  }
  emitOutboxEvent({
    status: 'queued',
    count: filtered.length,
    table: entry.table,
    message: isBrowserOffline()
      ? 'Guardado na Caderneta Offline — será enviado automaticamente assim que a ligação voltar.'
      : 'Ligação instável — alteração protegida na Caderneta Offline para envio em segundo plano.',
  });
  scheduleOutboxRetry();
}

export async function retrySigreFailedOutbox(): Promise<{
  flushed: number;
  remaining: number;
  errors: string[];
}> {
  const currentUid = getActiveOutboxOwnerUid();
  const items = readOutbox();
  if (items.length === 0) return { flushed: 0, remaining: 0, errors: [] };
  if (currentUid === GUEST_CACHE_UID) {
    return { flushed: 0, remaining: items.length, errors: [] };
  }
  const reset = items.map((item) => {
    const itemOwner = String(item.ownerUid || '').trim().toLowerCase();
    return itemOwner && itemOwner === currentUid ? { ...item, failed: false } : item;
  });
  writeOutbox(reset);
  outboxRetryDelayMs = 1_000;
  return await flushSigrePendingOutbox();
}

function withSupabaseWriteTimeout<T>(op: PromiseLike<T>, timeoutMs: number = 0): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0 || !Number.isFinite(timeoutMs)) {
    return Promise.resolve(op);
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    Promise.resolve(op),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err: any = new Error('Tempo limite excedido ao gravar no Supabase.');
        err.code = 'ETIMEDOUT';
        reject(err);
      }, timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function executeRowWriteWithSchemaRecovery(
  client: ReturnType<typeof getSupabaseClient>,
  table: string,
  cleanId: string,
  initialRow: Record<string, any>,
  mode: 'upsert' | 'update',
  options?: { allowUpsertIfMissing?: boolean; timeoutMs?: number }
): Promise<{ data?: any; error?: any; usedUpsertFallback?: boolean }> {
  const writeViaRelay = async (): Promise<{ data?: any; error?: any; usedUpsertFallback?: boolean }> => {
    const res = await callSupabaseRelay<{ ok: boolean; data?: any; error?: any }>('/api/supabase/write', {
      method: 'POST',
      timeoutMs: options?.timeoutMs ?? SUPABASE_WRITE_TIMEOUT_MS,
      body: {
        table,
        id: cleanId,
        mode,
        allowUpsertIfMissing: options?.allowUpsertIfMissing !== false,
        row: initialRow,
      },
    });
    if (res?.ok) {
      return { data: res.data ?? { id: cleanId }, usedUpsertFallback: mode === 'update' };
    }
    return { error: res?.error || { code: 'RELAY_WRITE_FAILED', message: 'Falha ao gravar no servidor SIGRE.' } };
  };

  const { useRelay } = await ensureAuthenticatedSessionOrRelay(2500);
  if (useRelay || !client) {
    if (useRelay || shouldUseServerSupabaseRelay()) {
      const relayResult = await writeViaRelay();
      if (!relayResult.error) {
        return relayResult;
      }
      const rCode = String(relayResult.error?.code || '').toUpperCase();
      const canFallbackDirect =
        Boolean(client) &&
        (rCode === 'NO_SERVER_CLIENT' || rCode === 'STATIC_CDN_MODE' || rCode === '503' || rCode === 'RELAY_WRITE_FAILED') &&
        (!isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession());
      if (!canFallbackDirect) {
        return relayResult;
      }
    } else {
      return { error: { code: 'NO_CLIENT', message: 'Cliente Supabase ainda não inicializado.' } };
    }
  }

  let workingRow: Record<string, any> = { ...initialRow };
  let triedStatusFallback = false;
  let effectiveMode: 'upsert' | 'update' = mode;
  // ACK leve: confirma gravação real + RLS no servidor devolvendo apenas colunas mínimas (~95% mais rápido em redes móveis)
  let ackSelect = AUXILIARY_TELEMETRY_TABLES.has(table) || table === 'admins' ? 'id' : 'id, updated_at';

  for (let schemaAttempt = 0; schemaAttempt < 4; schemaAttempt++) {
    let op: PromiseLike<{ data: any; error: any }>;
    if (effectiveMode === 'update') {
      const updatePatch = { ...workingRow };
      delete updatePatch.id;
      // .maybeSingle() evita erro PostgREST/Postgres PGRST116 quando a linha ainda não existe na nuvem
      op = client.from(table).update(updatePatch).eq('id', cleanId).select(ackSelect).maybeSingle();
    } else {
      op = client.from(table).upsert(workingRow, { onConflict: 'id' }).select(ackSelect).maybeSingle();
    }
    const { data: returnedRow, error } = await withSupabaseWriteTimeout(
      op,
      options?.timeoutMs ?? SUPABASE_WRITE_TIMEOUT_MS
    );
    const result: { data?: any; error?: any; usedUpsertFallback?: boolean } = {
      data: returnedRow ?? null,
      error,
      usedUpsertFallback: mode === 'update' && effectiveMode === 'upsert',
    };

    if (!result.error) {
      if (!result.data) {
        if (effectiveMode === 'update' && options?.allowUpsertIfMissing !== false) {
          effectiveMode = 'upsert';
          continue;
        }
        if (isExpressApiAvailable() && (await ensureSigreSessionReady(1500))) {
          return await writeViaRelay();
        }
        return {
          error: {
            code: 'NO_ROWS_CONFIRMED',
            message: `O servidor Supabase não devolveu o registo gravado em "${table}/${cleanId}".`,
          },
        };
      }
      return result;
    }

    if (
      effectiveMode === 'update' &&
      options?.allowUpsertIfMissing !== false &&
      String(result.error?.code || '') === 'PGRST116'
    ) {
      effectiveMode = 'upsert';
      continue;
    }

    const err = result.error;
    // Se falhar por 42501/anon/JWT e existir sessão Express disponível, executa via ponte autenticada
    if (await tryRecoverRelayForAuthError(err)) {
      return await writeViaRelay();
    }
    // Recuperação automática de coluna ausente (PGRST204 / 42703): move/preserva em `data` JSONB e retira da raiz
    const missingCol = extractMissingColumnName(err);
    if (missingCol === 'updated_at' && ackSelect !== 'id') {
      ackSelect = 'id';
      continue;
    }
    if (missingCol && missingCol !== 'id' && missingCol !== 'data' && missingCol in workingRow) {
      recordRuntimeMissingCol(table, missingCol);
      delete workingRow[missingCol];
      logSyncWarn(
        `[Supabase] Coluna "${missingCol}" ausente em "${table}" (${err.code || 'schema'}). Mantida em data JSONB e a reenviar.`
      );
      continue;
    }

    const errCodeDirect = String(err?.code || '');
    if (table === 'homologacoes' && (errCodeDirect === '42P01' || errCodeDirect === 'PGRST205')) {
      return { data: { id: cleanId } };
    }

    // Fallback de enum RLS antigo em applications (42501) quando o SQL novo ainda não foi aplicado
    if (
      !triedStatusFallback &&
      table === 'applications' &&
      String(err.code || '') === '42501' &&
      workingRow.status &&
      !['pendente', 'em_analise', 'aprovado', 'rejeitado'].includes(String(workingRow.status).toLowerCase())
    ) {
      triedStatusFallback = true;
      const originalStatus = String(workingRow.status);
      const mapped = mapLegacyApplicationStatus(originalStatus);
      workingRow = {
        ...workingRow,
        status: mapped,
        data: {
          ...(workingRow.data || {}),
          detailedStatus: originalStatus,
          status: mapped,
        },
      };
      logSyncWarn(
        `[Supabase] Política RLS antiga em "applications" rejeitou status="${originalStatus}". A reenviar com status="${mapped}" (original preservado em data.detailedStatus).`
      );
      continue;
    }

    return result;
  }

  return { error: { code: 'SCHEMA_RETRY_LIMIT', message: `Limite de tentativas de adaptação de esquema atingido para "${table}".` } };
}

export async function flushSigrePendingOutbox(): Promise<{
  flushed: number;
  remaining: number;
  errors: string[];
}> {
  if (isFlushingOutbox || isBrowserOffline()) {
    return { flushed: 0, remaining: readOutbox().length, errors: [] };
  }
  const client = getSupabaseClient();
  const { useRelay: canUseRelayForOutbox } = await ensureAuthenticatedSessionOrRelay(2500);
  if (!client && !canUseRelayForOutbox && !shouldUseServerSupabaseRelay()) {
    return { flushed: 0, remaining: readOutbox().length, errors: [] };
  }
  const allItems = readOutbox();
  if (allItems.length === 0) {
    return { flushed: 0, remaining: 0, errors: [] };
  }

  const currentUid = getActiveOutboxOwnerUid();
  if (currentUid === GUEST_CACHE_UID) {
    return { flushed: 0, remaining: allItems.length, errors: [] };
  }

  // Isolamento estrito por utilizador: nunca drena mutações enfileiradas por outro utilizador
  const { owned: items, foreign: foreignItems } = partitionOutboxEntriesByOwner(allItems, currentUid);
  if (items.length === 0) {
    return { flushed: 0, remaining: foreignItems.length, errors: [] };
  }

  const totalToSync = items.filter((e) => !e.failed).length;
  const progressTaskId =
    totalToSync > 0
      ? startActionProgress({
          id: 'sigre-offline-vault-drain',
          category: 'sync',
          label: 'Caderneta Offline',
          detail: `A sincronizar Caderneta Offline... (0/${totalToSync})`,
          initialProgress: 12,
          autoAdvance: false,
        })
      : null;

  const emitSyncProgress = (syncing: boolean, syncedCount: number, totalCount: number) => {
    if (typeof window === 'undefined') return;
    try {
      window.dispatchEvent(
        new CustomEvent('sigre-outbox-progress', {
          detail: {
            syncing,
            synced: syncedCount,
            total: totalCount,
          },
        })
      );
    } catch {}
  };

  if (totalToSync > 0) {
    emitSyncProgress(true, 0, totalToSync);
  }

  isFlushingOutbox = true;
  let flushed = 0;
  const remaining: SigreOutboxEntry[] = [...foreignItems];
  const errors: string[] = [];

  const reportItemFlushed = () => {
    flushed++;
    if (progressTaskId && totalToSync > 0) {
      const pct = Math.min(96, Math.round(12 + (flushed / totalToSync) * 84));
      updateActionProgress(
        progressTaskId,
        pct,
        `A sincronizar Caderneta Offline... (${flushed}/${totalToSync})`
      );
      emitSyncProgress(true, flushed, totalToSync);
    }
  };

  try {
    // Separa itens já marcados como falhados (preservados intactos) e agrupa os pendentes por `table::docId`
    // para manter ordem estrita por registo enquanto acelera o envio de registos distintos em paralelo (4×).
    const groupedChains = new Map<string, SigreOutboxEntry[]>();
    for (const item of items) {
      if (item.failed) {
        remaining.push(item);
        continue;
      }
      const key = `${item.table}::${item.docId}`;
      const chain = groupedChains.get(key);
      if (chain) chain.push(item);
      else groupedChains.set(key, [item]);
    }

    const chains = Array.from(groupedChains.values());
    await runWithConcurrencyLimit(chains, 4, async (chain) => {
      for (let i = 0; i < chain.length; i++) {
        const item = chain[i];
        if (isBrowserOffline()) {
          remaining.push(...chain.slice(i));
          break;
        }
        try {
          if (item.op === 'delete') {
            if (canUseRelayForOutbox || shouldUseServerSupabaseRelay() || !client) {
              const delRes = await callSupabaseRelay<{ ok: boolean; error?: any }>('/api/supabase/delete', {
                method: 'POST',
                body: { table: item.table, id: item.docId, recordTombstone: item.recordTombstone },
              });
              if (!delRes?.ok) throw delRes?.error || new Error('Falha ao eliminar no servidor.');
            } else {
              const { error } = await client.from(item.table).delete().eq('id', item.docId);
              if (error) {
                if (await tryRecoverRelayForAuthError(error)) {
                  const delRes = await callSupabaseRelay<{ ok: boolean; error?: any }>('/api/supabase/delete', {
                    method: 'POST',
                    body: { table: item.table, id: item.docId, recordTombstone: item.recordTombstone },
                  });
                  if (!delRes?.ok) throw delRes?.error || error;
                } else {
                  throw error;
                }
              }
            }
            clearConfirmedDocHash(item.table, item.docId);
            invalidateCachedDocRead(item.table, item.docId);
            deleteSwrRecord(item.table, item.docId);
            reportItemFlushed();
          } else {
            const payloadWithId = { ...(item.payload || {}), id: item.docId };
            if (
              !AUXILIARY_TELEMETRY_TABLES.has(item.table) &&
              !isOfficialActWrite(item.table, payloadWithId) &&
              isNoOpWrite(item.table, item.docId, payloadWithId)
            ) {
              reportItemFlushed();
              continue;
            }
            const row = buildSupabaseRow(item.table, item.docId, item.payload || {});
            const res = await executeRowWriteWithSchemaRecovery(
              client,
              item.table,
              item.docId,
              row,
              item.op === 'update' ? 'update' : 'upsert'
            );
            if (res.error) throw res.error;
            const confirmed = {
              ...(item.payload || {}),
              id: res.data?.id || item.docId,
              ...(res.data?.updated_at ? { updatedAt: res.data.updated_at } : {}),
            };
            recordConfirmedDocHash(item.table, item.docId, confirmed);
            setCachedDocRead(item.table, item.docId, confirmed);
            if (!AUXILIARY_TELEMETRY_TABLES.has(item.table)) {
              upsertSwrRecord(item.table, confirmed);
              markSyncReceiptAfterWrite(item.table, {
                updatedAtIso:
                  typeof res.data?.updated_at === 'string' ? res.data.updated_at : undefined,
                docId: item.docId,
              });
            } else {
              invalidateSwrTable(item.table);
            }
            reportItemFlushed();
          }
        } catch (err: any) {
          const formatted = formatSupabaseError(err, item.table);
          const nextAttempts = item.attempts + 1;
          const isTransient = isTransientNetworkError(err);
          if (isTransient && nextAttempts < MAX_OUTBOX_AUTO_ATTEMPTS) {
            remaining.push({ ...item, attempts: nextAttempts, lastError: formatted.formatted, failed: false, transientFailure: true });
          } else {
            // Zero perda silenciosa: preserva na fila com flag failed=true; apenas falhas transitórias podem reabrir no evento online
            remaining.push({
              ...item,
              attempts: nextAttempts,
              lastError: formatted.formatted,
              failed: true,
              transientFailure: isTransient,
            });
            errors.push(`${item.table}/${item.docId}: ${formatted.formatted}`);
            console.warn(`[SIGRE Outbox] Registo retido para revisão (${item.table}/${item.docId}):`, {
              code: formatted.code,
              message: formatted.message,
              details: formatted.details,
            });
          }
          // Se falhou uma operação nesta cadeia, mantém as restantes da mesma entidade em ordem
          if (i + 1 < chain.length) {
            remaining.push(...chain.slice(i + 1));
          }
          break;
        }
      }
    });
    writeOutbox(remaining);
    if (errors.length > 0) {
      if (progressTaskId) {
        failActionProgress(
          progressTaskId,
          `${errors.length} alteração(ões) continuam protegidas no cofre local.`
        );
      }
      emitOutboxEvent({
        status: 'error',
        count: remaining.length,
        message: `${errors.length} alteração(ões) continuam protegidas na Caderneta Offline e não foram perdidas. Clique em "Reenviar pendentes" quando a ligação estabilizar.`,
      });
    } else if (flushed > 0) {
      outboxRetryDelayMs = 1_000;
      const hora = new Date().toLocaleTimeString('pt-PT', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const doneMessage =
        remaining.length === 0
          ? `Caderneta 100% sincronizada com a escola às ${hora}!`
          : `${flushed} alteração(ões) sincronizada(s); ${remaining.length} ainda protegida(s) na Caderneta Offline.`;
      if (progressTaskId) {
        finishActionProgress(progressTaskId, doneMessage);
      }
      emitOutboxEvent({
        status: 'flushed',
        count: remaining.length,
        message: doneMessage,
      });
    } else if (progressTaskId) {
      finishActionProgress(progressTaskId, 'Caderneta Offline verificada.');
    }
  } finally {
    isFlushingOutbox = false;
    emitSyncProgress(false, flushed, totalToSync);
    scheduleOutboxRetry();
  }

  return { flushed, remaining: remaining.length, errors };
}

function isNonRetryableOutboxErrorText(errText?: string): boolean {
  const lower = String(errText || '').toLowerCase();
  if (!lower) return false;
  return (
    /\b(42501|23505|23503|23502|23514|22p02|22001|42703|pgrst\d{3})\b/i.test(lower) ||
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('rls') ||
    lower.includes('jwt') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('constraint') ||
    lower.includes('violates') ||
    lower.includes('duplicate key') ||
    lower.includes('invalid input')
  );
}

if (typeof window !== 'undefined') {
  const w = window as any;
  if (!w.__sigreOutboxListenerAttached && typeof window.addEventListener === 'function') {
    w.__sigreOutboxListenerAttached = true;
    const reopenAndFlushOutbox = () => {
      outboxRetryDelayMs = 1_000;
      const items = readOutbox();
      let reopened = 0;
      const next = items.map((item) => {
        const isRetryableTransient =
          item.transientFailure === true ||
          (item.transientFailure === undefined && isTransientNetworkError({ message: item.lastError }));
        if (item.failed && isRetryableTransient && !isNonRetryableOutboxErrorText(item.lastError)) {
          reopened++;
          return { ...item, failed: false, attempts: 0 };
        }
        return item;
      });
      if (reopened > 0) writeOutbox(next);
      if (next.some((e) => !e.failed)) {
        void flushSigrePendingOutbox();
      }
    };
    window.addEventListener('online', reopenAndFlushOutbox);
    window.addEventListener('sigre-network-reconnected', reopenAndFlushOutbox);
    const reopenAuthFailuresAndFlush = () => {
      clearReadErrorBackoff();
      clearShortLivedReadCaches();
      const items = readOutbox();
      let reopened = 0;
      const next = items.map((item) => {
        const errText = String(item.lastError || '').toLowerCase();
        if (
          item.failed &&
          (errText.includes('42501') ||
            errText.includes('permission denied') ||
            errText.includes('anon') ||
            errText.includes('auth_required'))
        ) {
          reopened++;
          return { ...item, failed: false, attempts: 0 };
        }
        return item;
      });
      if (reopened > 0) {
        writeOutbox(next);
      }
      if (!isBrowserOffline() && next.some((e) => !e.failed)) {
        outboxRetryDelayMs = 1_000;
        void flushSigrePendingOutbox();
      }
    };
    window.addEventListener('sigre-supabase-ready', () => {
      reopenAuthFailuresAndFlush();
      reopenAndFlushOutbox();
    });
    window.addEventListener('sigre-auth-session-ready', reopenAuthFailuresAndFlush);
    window.addEventListener('sigre-firebase-auth-changed', (evt: Event) => {
      const uid = (evt as CustomEvent)?.detail?.uid;
      if (!uid) return;
      reopenAuthFailuresAndFlush();
    });
    if (navigator.onLine !== false && readOutbox().length > 0) {
      setTimeout(() => {
        void flushSigrePendingOutbox();
      }, 1000);
    }
  }
}

const recentCloudWriteTimestamps = new Map<string, number>();

interface RecentLocalWriteEntry {
  uid: string;
  table: string;
  docId: string;
  record: Record<string, any>;
  writtenAtMs: number;
  recordUpdatedAtMs: number;
}

const RECENT_LOCAL_WRITE_TTL_MS = 120_000;
const RECENT_LOCAL_DELETE_TTL_MS = 60_000;
const recentLocalWrites = new Map<string, RecentLocalWriteEntry>();
const recentLocalDeletes = new Map<string, { uid: string; deletedAtMs: number }>();

onCacheUidChange(() => {
  // Isolate in-memory optimistic shields when switching accounts
  recentLocalWrites.clear();
  recentLocalDeletes.clear();
});

function extractNumericUpdatedAtMs(rec: any): number {
  if (!rec || typeof rec !== 'object') return 0;
  const direct = Math.max(
    Number(rec._updatedAt || 0),
    Number(rec.updated_at_ms || 0),
    Number(rec.registrationData?._updatedAt || 0)
  );
  if (Number.isFinite(direct) && direct > 0) return direct;
  const iso = rec.updatedAt || rec.updated_at || rec.atualizadoEm || rec.registrationData?.updatedAt;
  if (typeof iso === 'string' && iso.trim()) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function pruneRecentLocalShieldMaps(now: number = Date.now()): void {
  if (recentLocalWrites.size > 300) {
    for (const [k, entry] of recentLocalWrites.entries()) {
      if (now - entry.writtenAtMs > RECENT_LOCAL_WRITE_TTL_MS) {
        recentLocalWrites.delete(k);
      }
    }
  }
  if (recentLocalDeletes.size > 300) {
    for (const [k, entry] of recentLocalDeletes.entries()) {
      if (now - entry.deletedAtMs > RECENT_LOCAL_DELETE_TTL_MS) {
        recentLocalDeletes.delete(k);
      }
    }
  }
}

/**
 * Registers an optimistic local create/edit BEFORE the async network round-trip finishes so
 * NO in-flight pull, SWR revalidation, or page switch can make a newly registered record disappear.
 */
export function registerOptimisticLocalWrite(
  colName: string,
  record: Record<string, any>,
  options?: { emitDelta?: boolean }
): void {
  const table = resolveSupabaseTable(colName);
  const cleanId = sanitizeCleanDocId(record?.id);
  if (!table || !cleanId || AUXILIARY_TELEMETRY_TABLES.has(table) || table === 'tombstones') return;

  const now = Date.now();
  const uid = getActiveCacheUid();
  const mapKey = `${table}::${cleanId}`;
  const prev = recentLocalWrites.get(mapKey);
  const incomingTs = extractNumericUpdatedAtMs(record);
  const recordUpdatedAtMs = Math.max(now, incomingTs, prev?.recordUpdatedAtMs || 0);
  const stampedRecord: Record<string, any> = {
    ...(prev?.record || {}),
    ...record,
    id: cleanId,
    _updatedAt: recordUpdatedAtMs,
    updatedAt: record.updatedAt || new Date(recordUpdatedAtMs).toISOString(),
  };

  recentLocalDeletes.delete(mapKey);
  recentLocalWrites.set(mapKey, {
    uid,
    table,
    docId: cleanId,
    record: stampedRecord,
    writtenAtMs: now,
    recordUpdatedAtMs,
  });
  pruneRecentLocalShieldMaps(now);

  markEntityCloudSynced(table, cleanId);
  markScopeWriteConfirmed(table, now);
  setCachedDocRead(table, cleanId, stampedRecord);
  upsertSwrRecord(table, stampedRecord);
  if (options?.emitDelta !== false) {
    publishSigreRealtimeDelta({
      table,
      eventType: 'UPSERT',
      row: stampedRecord,
    });
  }
}

export function clearOptimisticLocalWrite(colName: string, docId: string): void {
  const table = resolveSupabaseTable(colName);
  const cleanId = sanitizeCleanDocId(docId);
  if (!table || !cleanId) return;
  const now = Date.now();
  const mapKey = `${table}::${cleanId}`;
  recentLocalWrites.delete(mapKey);
  recentLocalDeletes.set(mapKey, { uid: getActiveCacheUid(), deletedAtMs: now });
  pruneRecentLocalShieldMaps(now);
}

export function isRecentlyLocallyDeleted(colName: string, docId: string): boolean {
  const table = resolveSupabaseTable(colName);
  const cleanId = sanitizeCleanDocId(docId);
  if (!table || !cleanId) return false;
  const entry = recentLocalDeletes.get(`${table}::${cleanId}`);
  if (!entry) return false;
  if (Date.now() - entry.deletedAtMs > RECENT_LOCAL_DELETE_TTL_MS) {
    recentLocalDeletes.delete(`${table}::${cleanId}`);
    return false;
  }
  return true;
}

export function applyLocalWriteShieldToList<T = any>(
  colName: string,
  items: T[],
  filters?: SupabaseFilter[]
): T[] {
  const table = resolveSupabaseTable(colName);
  if (!table || !Array.isArray(items)) return items;
  const now = Date.now();
  const activeUid = getActiveCacheUid();
  const tablePrefix = `${table}::`;

  // 1. Remove any records explicitly deleted locally in the last 60s
  const filtered: T[] = [];
  const idxById = new Map<string, number>();
  for (const it of items) {
    const id = sanitizeCleanDocId((it as any)?.id);
    if (id && isRecentlyLocallyDeleted(table, id)) {
      continue;
    }
    if (id) {
      idxById.set(id, filtered.length);
    }
    filtered.push(it);
  }

  // 2. Overlay any records created/edited locally in the last 120s so stale pulls never wipe them
  const toPrepend: T[] = [];
  for (const [k, entry] of recentLocalWrites.entries()) {
    if (!k.startsWith(tablePrefix)) continue;
    if (now - entry.writtenAtMs > RECENT_LOCAL_WRITE_TTL_MS) {
      recentLocalWrites.delete(k);
      continue;
    }
    if (entry.uid !== activeUid && entry.uid !== GUEST_CACHE_UID && activeUid !== GUEST_CACHE_UID) {
      continue;
    }
    if (isRecentlyLocallyDeleted(table, entry.docId)) continue;
    if (!matchesLocalFilters(entry.record, filters)) continue;

    const existingIdx = idxById.get(entry.docId);
    if (existingIdx !== undefined) {
      const incoming = filtered[existingIdx] as any;
      const incomingTs = extractNumericUpdatedAtMs(incoming);
      if (incomingTs <= entry.recordUpdatedAtMs) {
        filtered[existingIdx] = { ...incoming, ...entry.record } as T;
      }
    } else {
      toPrepend.push(entry.record as T);
    }
  }

  return toPrepend.length > 0 ? [...toPrepend.reverse(), ...filtered] : filtered;
}

export function clearRecentLocalWritesForTests(): void {
  recentLocalWrites.clear();
  recentLocalDeletes.clear();
  recentCloudWriteTimestamps.clear();
}

export function markEntityCloudSynced(colName: string, docId: string): void {
  const cleanId = sanitizeCleanDocId(docId);
  const table = resolveSupabaseTable(colName);
  if (!cleanId || !table) return;
  recentCloudWriteTimestamps.set(`${table}::${cleanId}`, Date.now());
  if (recentCloudWriteTimestamps.size > 400) {
    const cutoff = Date.now() - 90_000;
    for (const [k, ts] of recentCloudWriteTimestamps.entries()) {
      if (ts < cutoff) recentCloudWriteTimestamps.delete(k);
    }
  }
}

export function wasEntityRecentlyCloudSynced(
  colName: string,
  docId: string,
  withinMs: number = 12_000
): boolean {
  const cleanId = sanitizeCleanDocId(docId);
  const table = resolveSupabaseTable(colName);
  if (!cleanId || !table) return false;
  const ts = recentCloudWriteTimestamps.get(`${table}::${cleanId}`);
  if (!ts) return false;
  return Date.now() - ts <= withinMs;
}

function applyPendingOutboxOverlayToList<T = any>(
  table: string,
  items: T[],
  filters?: SupabaseFilter[]
): T[] {
  if (!table || !Array.isArray(items)) return items;
  const allQueued = readOutbox();
  if (allQueued.length === 0) return items;
  const currentUid = getActiveOutboxOwnerUid();
  const { owned } = partitionOutboxEntriesByOwner(allQueued, currentUid);
  const relevant = owned.filter((entry) => entry.table === table);
  if (relevant.length === 0) return items;

  const next = [...items];
  const byId = new Map<string, number>();
  const addedMap = new Map<string, T>();
  next.forEach((it: any, idx) => {
    const id = String(it?.id || '').trim();
    if (id) byId.set(id, idx);
  });
  for (const entry of relevant) {
    const id = String(entry.docId || '').trim();
    if (!id) continue;
    const existingIdx = byId.get(id);
    if (entry.op === 'delete') {
      if (existingIdx !== undefined) next[existingIdx] = null as any;
      addedMap.delete(id);
      continue;
    }
    const basePayload =
      entry.payload && typeof entry.payload === 'object' ? entry.payload : {};
    const prevBase =
      existingIdx !== undefined && next[existingIdx] && typeof next[existingIdx] === 'object'
        ? (next[existingIdx] as any)
        : (addedMap.get(id) as any) || {};
    const mergedRecord = { ...prevBase, ...basePayload, id } as T;
    if (!matchesLocalFilters(mergedRecord, filters)) {
      if (existingIdx !== undefined) next[existingIdx] = null as any;
      addedMap.delete(id);
      continue;
    }
    if (existingIdx !== undefined) {
      next[existingIdx] = mergedRecord;
    } else {
      addedMap.set(id, mergedRecord);
    }
  }
  const prepended = Array.from(addedMap.values()).reverse();
  return [...prepended, ...next.filter(Boolean)];
}

function persistQueuedUpsertLocally(
  table: string,
  cleanId: string,
  record: Record<string, any>
): void {
  if (!table || !cleanId || AUXILIARY_TELEMETRY_TABLES.has(table)) return;
  const localRecord = { ...record, id: cleanId };
  registerOptimisticLocalWrite(table, localRecord, { emitDelta: true });
}

function persistQueuedDeleteLocally(table: string, cleanId: string): void {
  if (!table || !cleanId || table === 'tombstones') return;
  clearOptimisticLocalWrite(table, cleanId);
  markEntityCloudSynced(table, cleanId);
  invalidateCachedDocRead(table, cleanId);
  deleteSwrRecord(table, cleanId);
  publishSigreRealtimeDelta({
    table,
    eventType: 'DELETE',
    oldRow: { id: cleanId },
  });
}

export async function supabaseSetDocDetailed(
  colName: string,
  docId: string,
  payload: Record<string, any>,
  merge: boolean = true,
  options?: { skipOutbox?: boolean; mergeExisting?: boolean; skipNoOpGuard?: boolean }
): Promise<SupabaseWriteResult> {
  const cleanId = sanitizeCleanDocId(docId);
  const table = resolveSupabaseTable(colName);
  if (!cleanId) {
    console.warn(`[SIGRE Sync] ID de registo inválido para "${table}".`, { rawId: docId });
    return {
      ok: false,
      error: 'Não foi possível validar a identificação deste registo, mas os seus dados locais continuam seguros.',
      code: 'INVALID_ID',
    };
  }
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) {
    console.warn('[SIGRE Sync] Ligação ao servidor central ainda não inicializada.');
    return {
      ok: false,
      error: 'Não foi possível confirmar o envio para o servidor central agora, mas os seus dados locais continuam protegidos neste dispositivo.',
      code: 'NO_CLIENT',
    };
  }
  if (AUXILIARY_TELEMETRY_TABLES.has(table) && TRIGGER_SCHEMA_MISMATCH_TABLES.has(table)) {
    console.warn('[SIGRE Sync] Tabela auxiliar aguarda migração de trigger de timestamp:', { table });
    return {
      ok: false,
      error: 'Registo auxiliar adiado temporariamente — sem impacto nos seus dados principais.',
      code: '42703',
    };
  }

  const rawSafeInput = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};

  // Offline imediato: envia para a fila persistente `sigre_pending_outbox` sem perder dados
  if (isBrowserOffline() && !options?.skipOutbox && !AUXILIARY_TELEMETRY_TABLES.has(table)) {
    const safePayload = sanitizeJsonRootObject(rawSafeInput);
    const queuedRecord = { ...safePayload, id: cleanId };
    enqueueOutbox({ op: 'upsert', table, docId: cleanId, payload: safePayload, merge });
    persistQueuedUpsertLocally(table, cleanId, queuedRecord);
    return {
      ok: true,
      queued: true,
      offline: true,
      data: queuedRecord,
      error: 'Guardado na Caderneta Offline — será enviado automaticamente assim que a ligação voltar.',
    };
  }

  if (!(await ensureSupabaseAuthBeforeWrite(table))) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: MISSING_FIREBASE_AUTH_MSG,
    };
  }

  let finalPayload = rawSafeInput;
  // Zero consultas prévias por padrão: só lê o registo existente quando explicitamente pedido (mergeExisting: true)
  if (options?.mergeExisting === true && !isBrowserOffline()) {
    try {
      const existing = await supabaseGetDoc<Record<string, any>>(colName, cleanId);
      if (existing) {
        finalPayload = { ...existing, ...rawSafeInput };
      }
    } catch {
      // Não bloqueia o upsert se o GET prévio falhar
    }
  }

  // Guardrail 3: atos oficiais (matrícula, emissão, aprovação, submissão final, trancamento)
  // seguem imediatamente com chave de idempotência — nunca retidos no dirty-buffer nem no no-op guard.
  const isOfficialAct = isOfficialActWrite(table, finalPayload);
  if (isOfficialAct && !finalPayload.idempotencyKey) {
    finalPayload = {
      ...finalPayload,
      idempotencyKey: buildOfficialActIdempotencyKey(`${table}:${cleanId}`, finalPayload),
    };
  }

  // No-Op Guard: evita escritas duplicadas/inalteradas (ignora apenas updatedAt/_updatedAt; nunca bloqueia atos oficiais)
  if (
    !options?.skipNoOpGuard &&
    !AUXILIARY_TELEMETRY_TABLES.has(table) &&
    !isOfficialAct &&
    isNoOpWrite(table, cleanId, { ...finalPayload, id: cleanId })
  ) {
    return { ok: true, data: { ...finalPayload, id: cleanId }, noOp: true };
  }

  const row = buildSupabaseRow(table, cleanId, finalPayload);
  // Protect the newly registered/edited record IMMEDIATELY in SWR/deltas/local shield
  // BEFORE the network round-trip finishes so no in-flight pull can make it disappear.
  if (!AUXILIARY_TELEMETRY_TABLES.has(table) && table !== 'tombstones') {
    registerOptimisticLocalWrite(table, {
      ...finalPayload,
      ...(row.data && typeof row.data === 'object' ? row.data : {}),
      id: cleanId,
    });
  }
  let lastError: any = null;

  for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt++) {
    try {
      const res = await executeRowWriteWithSchemaRecovery(client, table, cleanId, row, 'upsert');
      if (!res.error) {
        const confirmedRecord: Record<string, any> = {
          ...finalPayload,
          ...(row.data && typeof row.data === 'object' ? row.data : {}),
          id: res.data?.id || cleanId,
          ...(res.data?.updated_at ? { updatedAt: res.data.updated_at } : {}),
        };
        markEntityCloudSynced(table, cleanId);
        recordConfirmedDocHash(table, cleanId, confirmedRecord);
        setCachedDocRead(table, cleanId, confirmedRecord);
        invalidateEmailLookupCache(table);
        clearDirtyEntry(table, cleanId);
        if (BADGE_COUNT_TABLES.has(table)) {
          invalidateBadgeCountsCache();
        }
        if (!AUXILIARY_TELEMETRY_TABLES.has(table)) {
          registerOptimisticLocalWrite(table, confirmedRecord, { emitDelta: false });
          markSyncReceiptAfterWrite(table, {
            updatedAtIso: typeof res.data?.updated_at === 'string' ? res.data.updated_at : undefined,
            docId: cleanId,
          });
          publishSigreRealtimeDelta({
            table,
            eventType: 'UPSERT',
            row: confirmedRecord,
          });
        } else {
          invalidateSwrTable(table);
        }
        return { ok: true, data: confirmedRecord };
      }
      lastError = res.error;
      if (AUXILIARY_TELEMETRY_TABLES.has(table) && isUpdatedAtMsTriggerError(res.error)) {
        if (!TRIGGER_SCHEMA_MISMATCH_TABLES.has(table)) {
          TRIGGER_SCHEMA_MISMATCH_TABLES.add(table);
          logSyncWarn(
            `[Supabase] Tabela auxiliar "${table}" aguarda atualização da trigger sigre_set_updated_at (updated_at_ms). Escrita ignorada sem impacto funcional.`
          );
        }
        return { ok: false, error: res.error.message, code: res.error.code, details: res.error.details };
      }
      if (isTransientNetworkError(res.error) && attempt < RETRY_BACKOFF_MS.length) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
        continue;
      }
      break;
    } catch (err: any) {
      lastError = err;
      if (isTransientNetworkError(err) && attempt < RETRY_BACKOFF_MS.length) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
        continue;
      }
      break;
    }
  }

  const fmt = formatSupabaseError(lastError, table);
  console.warn(`[SIGRE Sync] Falha ao gravar em ${table}/${cleanId}:`, {
    code: fmt.code,
    message: fmt.message,
    details: fmt.details,
    hint: fmt.hint,
  });

  if (isTransientNetworkError(lastError) && !options?.skipOutbox && !AUXILIARY_TELEMETRY_TABLES.has(table)) {
    const queuedRecord = { ...finalPayload, id: cleanId };
    enqueueOutbox({ op: 'upsert', table, docId: cleanId, payload: finalPayload, merge });
    persistQueuedUpsertLocally(table, cleanId, queuedRecord);
    return {
      ok: true,
      queued: true,
      offline: true,
      data: queuedRecord,
      code: fmt.code,
      details: fmt.details,
      error: 'Guardado na Caderneta Offline — será enviado automaticamente assim que a ligação voltar.',
    };
  }

  return {
    ok: false,
    error: 'Não foi possível confirmar o envio para o servidor central agora, mas os seus dados locais permanecem protegidos neste dispositivo.',
    code: fmt.code,
    details: fmt.details,
    hint: fmt.hint,
  };
}

export async function supabaseSetDoc(
  colName: string,
  docId: string,
  payload: Record<string, any>,
  merge: boolean = true
): Promise<boolean> {
  const res = await supabaseSetDocDetailed(colName, docId, payload, merge);
  return res.ok;
}

export async function supabaseUpdateDoc<T = any>(
  colName: string,
  docId: string,
  patch: Record<string, any>,
  options?: { existingRecord?: Record<string, any>; skipRefetch?: boolean; skipNoOpGuard?: boolean }
): Promise<{ ok: boolean; data?: T | null; error?: string; code?: string; details?: string; queued?: boolean; offline?: boolean; noOp?: boolean }> {
  const cleanId = sanitizeCleanDocId(docId);
  const table = resolveSupabaseTable(colName);
  if (!cleanId) {
    console.warn(`[SIGRE Sync] ID inválido para atualização em "${table}".`, { rawId: docId });
    return { ok: false, error: 'Não foi possível identificar o registo para actualização.', code: 'INVALID_ID' };
  }
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) {
    console.warn('[SIGRE Sync] Cliente de sincronização remota ainda não inicializado.');
    return {
      ok: false,
      error: 'Não foi possível confirmar o envio para o servidor central agora, mas os seus dados locais continuam protegidos.',
      code: 'NO_CLIENT',
    };
  }

  const safePatch = sanitizeJsonRootObject(patch);
  if (isBrowserOffline() && !AUXILIARY_TELEMETRY_TABLES.has(table)) {
    const queuedRecord = { ...(options?.existingRecord || {}), ...safePatch, id: cleanId };
    enqueueOutbox({ op: 'update', table, docId: cleanId, payload: safePatch, merge: true });
    persistQueuedUpsertLocally(table, cleanId, queuedRecord);
    return {
      ok: true,
      queued: true,
      offline: true,
      data: queuedRecord as T,
      error: 'Sem internet — guardando assim que a ligação voltar',
    };
  }

  if (!(await ensureSupabaseAuthBeforeWrite(table))) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: MISSING_FIREBASE_AUTH_MSG,
    };
  }

  const cachedExisting = !options?.existingRecord && !options?.skipRefetch
    ? (findSwrRecordById<Record<string, any>>(table, cleanId) ||
      (await findSwrRecordByIdAsync<Record<string, any>>(table, cleanId)))
    : null;
  let existing: Record<string, any> = options?.existingRecord
    ? { ...options.existingRecord }
    : cachedExisting
    ? { ...cachedExisting }
    : {};
  const hasFullCallerRecord = Boolean(options?.skipRefetch || options?.existingRecord || cachedExisting);
  let allowUpsertIfMissing = hasFullCallerRecord;
  let fetchedFullExisting = Boolean(options?.existingRecord);
  if (!hasFullCallerRecord) {
    const fetchRes = await supabaseGetDocDetailed<Record<string, any>>(colName, cleanId);
    if (!fetchRes.ok) {
      const fmt = formatSupabaseError(fetchRes.error, table);
      if (isTransientNetworkError(fetchRes.error) && !AUXILIARY_TELEMETRY_TABLES.has(table)) {
        const queuedRecord = { ...existing, ...safePatch, id: cleanId };
        enqueueOutbox({ op: 'update', table, docId: cleanId, payload: safePatch, merge: true });
        persistQueuedUpsertLocally(table, cleanId, queuedRecord);
        return {
          ok: true,
          queued: true,
          offline: true,
          data: queuedRecord as T,
          code: fmt.code,
          details: fmt.details,
          error: 'Sem internet — guardando assim que a ligação voltar',
        };
      }
      return {
        ok: false,
        error: `Falha ao ler registo existente antes de atualizar "${table}/${cleanId}": ${fmt.formatted}`,
        code: fmt.code,
        details: fmt.details,
      };
    }
    if (fetchRes.data) {
      existing = fetchRes.data;
      fetchedFullExisting = true;
    } else {
      allowUpsertIfMissing = true;
    }
  }
  const merged = {
    ...existing,
    ...safePatch,
    id: sanitizeCleanDocId(existing.id) || cleanId,
    updatedAt: safePatch.updatedAt || new Date().toISOString(),
    _updatedAt: typeof safePatch._updatedAt === 'number' ? safePatch._updatedAt : Date.now(),
  };

  const isOfficialAct = isOfficialActWrite(table, merged);
  const finalMerged =
    isOfficialAct && !(merged as Record<string, any>).idempotencyKey
      ? {
          ...merged,
          idempotencyKey: buildOfficialActIdempotencyKey(`${table}:${cleanId}`, merged),
        }
      : merged;

  // No-Op Guard: ignora atualização sem alteração real (apenas updatedAt/_updatedAt), nunca bloqueando atos oficiais
  if (
    !options?.skipNoOpGuard &&
    !AUXILIARY_TELEMETRY_TABLES.has(table) &&
    !isOfficialAct &&
    isNoOpWrite(table, cleanId, finalMerged, fetchedFullExisting ? existing : undefined)
  ) {
    return { ok: true, data: finalMerged as T, noOp: true };
  }

  const row = buildSupabaseRow(table, cleanId, finalMerged);
  if (!AUXILIARY_TELEMETRY_TABLES.has(table) && table !== 'tombstones') {
    registerOptimisticLocalWrite(table, {
      ...finalMerged,
      ...(row.data && typeof row.data === 'object' ? row.data : {}),
      id: cleanId,
    });
  }

  let lastError: any = null;
  for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt++) {
    try {
      const res = await executeRowWriteWithSchemaRecovery(
        client,
        table,
        cleanId,
        row,
        'update',
        { allowUpsertIfMissing }
      );
      if (!res.error) {
        const confirmedRecord = {
          ...finalMerged,
          ...(row.data && typeof row.data === 'object' ? row.data : {}),
          id: res.data?.id || cleanId,
          ...(res.data?.updated_at ? { updatedAt: res.data.updated_at } : {}),
        } as T;
        markEntityCloudSynced(table, cleanId);
        recordConfirmedDocHash(table, cleanId, confirmedRecord as Record<string, any>);
        setCachedDocRead(table, cleanId, confirmedRecord);
        invalidateEmailLookupCache(table);
        clearDirtyEntry(table, cleanId);
        if (BADGE_COUNT_TABLES.has(table)) {
          invalidateBadgeCountsCache();
        }
        if (!AUXILIARY_TELEMETRY_TABLES.has(table)) {
          registerOptimisticLocalWrite(table, confirmedRecord as Record<string, any>, { emitDelta: false });
          markSyncReceiptAfterWrite(table, {
            updatedAtIso:
              typeof res.data?.updated_at === 'string'
                ? res.data.updated_at
                : undefined,
            docId: cleanId,
          });
          publishSigreRealtimeDelta({
            table,
            eventType: 'UPDATE',
            row: confirmedRecord,
          });
        } else {
          invalidateSwrTable(table);
        }
        return { ok: true, data: confirmedRecord };
      }
      lastError = res.error;
      if (isTransientNetworkError(res.error) && attempt < RETRY_BACKOFF_MS.length) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
        continue;
      }
      break;
    } catch (err: any) {
      lastError = err;
      if (isTransientNetworkError(err) && attempt < RETRY_BACKOFF_MS.length) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
        continue;
      }
      break;
    }
  }

  const fmt = formatSupabaseError(lastError, table);
  console.error(`[Supabase] Falha ao atualizar ${table}/${cleanId}:`, {
    code: fmt.code,
    message: fmt.message,
    details: fmt.details,
    hint: fmt.hint,
  });

  if (isTransientNetworkError(lastError) && !AUXILIARY_TELEMETRY_TABLES.has(table)) {
    enqueueOutbox({ op: 'update', table, docId: cleanId, payload: merged, merge: true });
    persistQueuedUpsertLocally(table, cleanId, merged);
    return {
      ok: true,
      queued: true,
      offline: true,
      data: merged as T,
      code: fmt.code,
      details: fmt.details,
      error: 'Sem internet — guardando assim que a ligação voltar',
    };
  }

  return { ok: false, error: fmt.formatted, code: fmt.code, details: fmt.details };
}

export async function supabaseDeleteConfirmed(
  colName: string,
  docId: string,
  options?: { recordTombstone?: boolean }
): Promise<{ ok: boolean; error?: string; code?: string; details?: string; queued?: boolean; offline?: boolean }> {
  const cleanId = sanitizeCleanDocId(docId);
  const table = resolveSupabaseTable(colName);
  if (!cleanId) {
    return { ok: false, error: `ID inválido para eliminação em "${table}".`, code: 'INVALID_ID' };
  }
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) {
    console.warn('[SIGRE Sync] Cliente de sincronização indisponível para eliminação.');
    return {
      ok: false,
      error: 'Não foi possível confirmar o envio para o servidor central agora, mas os seus dados locais continuam protegidos.',
      code: 'NO_CLIENT',
    };
  }

  if (isBrowserOffline() && table !== 'tombstones') {
    enqueueOutbox({ op: 'delete', table, docId: cleanId, recordTombstone: options?.recordTombstone });
    persistQueuedDeleteLocally(table, cleanId);
    return { ok: true, queued: true, offline: true, error: 'Sem internet — guardando assim que a ligação voltar' };
  }

  if (!(await ensureSupabaseAuthBeforeWrite(table))) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: MISSING_FIREBASE_AUTH_MSG,
    };
  }

  const finishSuccessfulDelete = (skipClientTombstone: boolean) => {
    clearOptimisticLocalWrite(table, cleanId);
    clearConfirmedDocHash(table, cleanId);
    if (!skipClientTombstone && client && options?.recordTombstone !== false && table !== 'tombstones') {
      const normId = cleanId.toLowerCase().replace(/[^a-z0-9._:-]/g, '_');
      const tombKey = `${colName}::${normId}`;
      const tombId = `${table}__${normId}`.slice(0, 120);
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      void Promise.resolve(
        client.from('tombstones').upsert(
          buildSupabaseRow('tombstones', tombId, {
            id: tombId,
            key: tombKey,
            col: colName,
            table,
            entityId: cleanId,
            deletedAt: nowIso,
            updatedAt: nowIso,
            _updatedAt: nowMs,
          }),
          { onConflict: 'id' }
        )
      ).catch(() => {});
    }
    invalidateBadgeCountsCache();
    invalidateCachedDocRead(table, cleanId);
    invalidateEmailLookupCache(table);
    deleteSwrRecord(table, cleanId);
    markSyncReceiptAfterWrite(table, { docId: cleanId });
    publishSigreRealtimeDelta({
      table,
      eventType: 'DELETE',
      oldRow: { id: cleanId },
    });
    return { ok: true } as const;
  };

  let lastError: any = null;
  for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt++) {
    try {
      const { useRelay } = await ensureAuthenticatedSessionOrRelay(2500);
      if (useRelay || shouldUseServerSupabaseRelay() || !client) {
        const relayRes = await callSupabaseRelay<{ ok: boolean; error?: any }>('/api/supabase/delete', {
          method: 'POST',
          timeoutMs: SUPABASE_WRITE_TIMEOUT_MS,
          body: {
            table,
            id: cleanId,
            colName,
            recordTombstone: options?.recordTombstone !== false,
          },
        });
        if (relayRes?.ok) {
          return finishSuccessfulDelete(true);
        }
        lastError = relayRes?.error || { message: 'Falha ao eliminar no servidor.' };
        if (isTransientNetworkError(lastError) && attempt < RETRY_BACKOFF_MS.length) {
          await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
          continue;
        }
        break;
      }

      const { error } = await withSupabaseWriteTimeout(
        client.from(table).delete().eq('id', cleanId),
        SUPABASE_WRITE_TIMEOUT_MS
      );
      if (!error) {
        return finishSuccessfulDelete(false);
      }
      if (await tryRecoverRelayForAuthError(error)) {
        const relayRes = await callSupabaseRelay<{ ok: boolean; error?: any }>('/api/supabase/delete', {
          method: 'POST',
          timeoutMs: SUPABASE_WRITE_TIMEOUT_MS,
          body: {
            table,
            id: cleanId,
            colName,
            recordTombstone: options?.recordTombstone !== false,
          },
        });
        if (relayRes?.ok) {
          return finishSuccessfulDelete(true);
        }
        lastError = relayRes?.error || error;
        break;
      }
      lastError = error;
      if (isTransientNetworkError(error) && attempt < RETRY_BACKOFF_MS.length) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
        continue;
      }
      break;
    } catch (err: any) {
      lastError = err;
      if (isTransientNetworkError(err) && attempt < RETRY_BACKOFF_MS.length) {
        await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
        continue;
      }
      break;
    }
  }

  const fmt = formatSupabaseError(lastError, table);
  if (fmt.code === '42501') {
    console.warn(`[Supabase] Remoção recusada pelas permissões/RLS em ${table}/${cleanId}:`, {
      code: fmt.code,
      message: fmt.message,
      details: fmt.details,
    });
  } else {
    console.error(`[Supabase] Falha ao remover em ${table}/${cleanId}:`, {
      code: fmt.code,
      message: fmt.message,
      details: fmt.details,
      hint: fmt.hint,
    });
  }

  if (isTransientNetworkError(lastError) && table !== 'tombstones') {
    enqueueOutbox({ op: 'delete', table, docId: cleanId, recordTombstone: options?.recordTombstone });
    persistQueuedDeleteLocally(table, cleanId);
    return {
      ok: true,
      queued: true,
      offline: true,
      code: fmt.code,
      details: fmt.details,
      error: 'Sem internet — guardando assim que a ligação voltar',
    };
  }

  return { ok: false, error: fmt.formatted, code: fmt.code, details: fmt.details };
}

export async function supabaseDeleteDoc(
  colName: string,
  docId: string,
  options?: { recordTombstone?: boolean }
): Promise<boolean> {
  const res = await supabaseDeleteConfirmed(colName, docId, options);
  return res.ok;
}

export interface BatchUpsertDetailedResult {
  table: string;
  attemptedCount: number;
  upsertedCount: number;
  batches: number;
  failedBatches: number;
  confirmedCount: number | null;
  errors: string[];
}

export async function supabaseBatchUpsertDetailed(
  colName: string,
  entries: Array<{ id: string; data: Record<string, any> }>,
  options?: {
    batchSize?: number;
    syncMeta?: SupabaseSyncMeta;
    confirmCount?: boolean;
    onBatchProgress?: (batchesDone: number, totalBatches: number, upsertedSoFar: number) => void;
  }
): Promise<BatchUpsertDetailedResult> {
  const client = getSupabaseClient();
  const table = resolveSupabaseTable(colName);
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) {
    return {
      table,
      attemptedCount: 0,
      upsertedCount: 0,
      batches: 0,
      failedBatches: 1,
      confirmedCount: null,
      errors: ['Não foi possível confirmar o envio em lote para o servidor central agora — os seus dados locais continuam protegidos.'],
    };
  }

  // Deduplicate by exact clean document ID to guarantee zero duplicate rows in conflict batch
  const deduped = new Map<string, { id: string; data: Record<string, any> }>();
  for (const entry of entries || []) {
    const cleanId = sanitizeCleanDocId(entry?.id);
    if (!cleanId) continue;
    deduped.set(cleanId, { id: cleanId, data: sanitizeJsonRootObject(entry.data || {}) });
  }

  const allUniqueEntries = Array.from(deduped.values());
  // Não incomodar a base de dados em vão: envia apenas registos realmente alterados (actos oficiais passam sempre)
  const { changed: uniqueEntries, skippedCount: noOpSkippedCount } = filterChangedBatchEntries(
    table,
    allUniqueEntries
  );
  if (uniqueEntries.length === 0) {
    return {
      table,
      attemptedCount: allUniqueEntries.length,
      upsertedCount: noOpSkippedCount,
      batches: 0,
      failedBatches: 0,
      confirmedCount: null,
      errors: [],
    };
  }
  if (!(await ensureSupabaseAuthBeforeWrite(table))) {
    return {
      table,
      attemptedCount: allUniqueEntries.length,
      upsertedCount: 0,
      batches: 0,
      failedBatches: 1,
      confirmedCount: null,
      errors: [MISSING_FIREBASE_AUTH_MSG],
    };
  }
  const chunkSize = Math.min(Math.max(options?.batchSize ?? 100, 1), 100);
  const totalBatches = Math.ceil(uniqueEntries.length / chunkSize);
  const chunks: Array<{ batchIndex: number; chunk: typeof uniqueEntries }> = [];
  for (let i = 0; i < uniqueEntries.length; i += chunkSize) {
    chunks.push({
      batchIndex: Math.floor(i / chunkSize) + 1,
      chunk: uniqueEntries.slice(i, i + chunkSize),
    });
  }
  let upsertedCount = noOpSkippedCount;
  let failedBatches = 0;
  let completedBatches = 0;
  let lastConfirmedCountFromRelay: number | null = null;
  const errors: string[] = [];

  await runWithConcurrencyLimit(chunks, 3, async ({ batchIndex, chunk }) => {
    let rows = chunk.map((e) => buildSupabaseRow(table, e.id, e.data, options?.syncMeta));

    let batchErrorObj: any = null;
    for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt++) {
      try {
        const { useRelay } = await ensureAuthenticatedSessionOrRelay(2500);
        if (useRelay || shouldUseServerSupabaseRelay() || !client) {
          const relayRes = await callSupabaseRelay<{ ok: boolean; count?: number; confirmedCount?: number | null; error?: any }>(
            '/api/supabase/batch-upsert',
            {
              method: 'POST',
              timeoutMs: SUPABASE_BATCH_TIMEOUT_MS,
              body: {
                table,
                rows,
                onConflict: 'id',
                confirmCount: options?.confirmCount === true && batchIndex === totalBatches,
              },
            }
          );
          if (relayRes?.ok) {
            if (typeof relayRes.confirmedCount === 'number') {
              lastConfirmedCountFromRelay = relayRes.confirmedCount;
            }
            batchErrorObj = null;
            break;
          }
          batchErrorObj = relayRes?.error || { message: 'Falha no envio em lote.' };
          if (isTransientNetworkError(batchErrorObj) && attempt < RETRY_BACKOFF_MS.length) {
            await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
            continue;
          }
          break;
        }

        const { error } = await withSupabaseWriteTimeout(
          client.from(table).upsert(rows, { onConflict: 'id' }),
          SUPABASE_BATCH_TIMEOUT_MS
        );
        if (!error) {
          batchErrorObj = null;
          break;
        }
        if (await tryRecoverRelayForAuthError(error)) {
          const relayRes = await callSupabaseRelay<{ ok: boolean; confirmedCount?: number | null; error?: any }>(
            '/api/supabase/batch-upsert',
            {
              method: 'POST',
              timeoutMs: SUPABASE_BATCH_TIMEOUT_MS,
              body: {
                table,
                rows,
                onConflict: 'id',
                confirmCount: options?.confirmCount === true && batchIndex === totalBatches,
              },
            }
          );
          if (relayRes?.ok) {
            if (typeof relayRes.confirmedCount === 'number') {
              lastConfirmedCountFromRelay = relayRes.confirmedCount;
            }
            batchErrorObj = null;
            break;
          }
          batchErrorObj = relayRes?.error || error;
          break;
        }
        const missingCol = extractMissingColumnName(error);
        if (missingCol && missingCol !== 'id' && missingCol !== 'data') {
          recordRuntimeMissingCol(table, missingCol);
          rows = rows.map((r) => {
            const copy = { ...r };
            delete copy[missingCol];
            return copy;
          });
          logSyncWarn(`[Supabase Batch] Coluna "${missingCol}" ausente em "${table}". Removida da raiz (mantida em data JSONB) e a reenviar lote.`);
          continue;
        }
        batchErrorObj = error;
        if (isTransientNetworkError(error) && attempt < RETRY_BACKOFF_MS.length) {
          await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
          continue;
        }
        break;
      } catch (err: any) {
        batchErrorObj = err;
        if (isTransientNetworkError(err) && attempt < RETRY_BACKOFF_MS.length) {
          await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[attempt]));
          continue;
        }
        break;
      }
    }

    if (batchErrorObj) {
      const fmt = formatSupabaseError(batchErrorObj, table);
      failedBatches += 1;
      errors.push(`${fmt.formatted} (lote ${batchIndex}/${totalBatches})`);
      if (fmt.code === '42501') {
        console.warn(`[Supabase] Lote recusado pelas permissões/RLS em ${table} (${batchIndex}/${totalBatches}):`, {
          code: fmt.code,
          message: fmt.message,
          details: fmt.details,
        });
      } else {
        console.error(`[Supabase] Erro batch upsert em ${table} (${batchIndex}/${totalBatches}):`, {
          code: fmt.code,
          message: fmt.message,
          details: fmt.details,
          hint: fmt.hint,
        });
      }
    } else {
      upsertedCount += rows.length;
    }

    completedBatches += 1;
    options?.onBatchProgress?.(completedBatches, totalBatches, upsertedCount);
  });

  if (upsertedCount > 0 && !AUXILIARY_TELEMETRY_TABLES.has(table)) {
    const maxBatchIso = extractMaxUpdatedAtIso(uniqueEntries.map((e) => e.data));
    markSyncReceiptAfterWrite(table, {
      updatedAtIso: maxBatchIso || undefined,
      docId: `batch_${upsertedCount}`,
    });
  }

  let confirmedCount: number | null = lastConfirmedCountFromRelay;
  if (options?.confirmCount === true && confirmedCount === null) {
    try {
      if (shouldUseServerSupabaseRelay() || !client) {
        const cnt = await supabaseFetchCollectionCount(colName, undefined, { returnNegativeOnError: true });
        if (cnt >= 0) confirmedCount = cnt;
      } else {
        const { count, error } = await client.from(table).select('id', { count: 'exact', head: true });
        if (!error && typeof count === 'number') {
          confirmedCount = count;
        }
      }
    } catch {
      confirmedCount = null;
    }
  }

  if (upsertedCount > 0) {
    if (BADGE_COUNT_TABLES.has(table)) {
      invalidateBadgeCountsCache();
    }
    invalidateEmailLookupCache(table);
    for (const entry of uniqueEntries) {
      const mergedRec = { ...(entry.data || {}), id: entry.id };
      recordConfirmedDocHash(table, entry.id, mergedRec);
      setCachedDocRead(table, entry.id, mergedRec);
    }
    if (!AUXILIARY_TELEMETRY_TABLES.has(table) && uniqueEntries.length <= 25) {
      for (const entry of uniqueEntries) {
        upsertSwrRecord(table, { ...(entry.data || {}), id: entry.id });
        publishSigreRealtimeDelta({
          table,
          eventType: 'UPSERT',
          row: { ...(entry.data || {}), id: entry.id },
        });
      }
    }
  }

  return {
    table,
    attemptedCount: allUniqueEntries.length,
    upsertedCount,
    batches: totalBatches,
    failedBatches,
    confirmedCount,
    errors,
  };
}

export async function supabaseBatchUpsert(
  colName: string,
  entries: Array<{ id: string; data: Record<string, any> }>
): Promise<number> {
  const res = await supabaseBatchUpsertDetailed(colName, entries, {
    batchSize: 100,
    confirmCount: false,
  });
  return res.upsertedCount;
}

/**
 * Updates system_health/primary in Supabase marking firestore_quota_exceeded = true
 * and activating Supabase failover immediately.
 * Falls back cleanly if the optional top-level firestore_quota_exceeded column
 * has not been added yet (still persists the flag inside data JSONB + status columns).
 */
export async function supabaseMarkFirestoreQuotaExceeded(meta?: {
  reason?: string;
  totalMigratedRecords?: number;
  source?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    console.warn('[SIGRE Sync] Cliente de sincronização indisponível para activar modo remoto.');
    return {
      ok: false,
      error: 'Ligação ao servidor central temporariamente indisponível.',
    };
  }
  const nowIso = new Date().toISOString();
  const reason = meta?.reason || 'Cota diária de leituras do Firestore esgotada';
  const payloadData = {
    id: 'primary',
    activeBackend: 'supabase',
    firestoreStatus: 'quota_exceeded',
    supabaseStatus: 'online',
    failoverActive: true,
    firestoreQuotaExceeded: true,
    firestore_quota_exceeded: true,
    lastError: reason.slice(0, 1000),
    lastFailoverAt: nowIso,
    lastMigrationSource: meta?.source || 'indexeddb_cache',
    totalMigratedRecords: Number(meta?.totalMigratedRecords || 0),
    updatedAt: nowIso,
  };

  const baseRow: Record<string, any> = {
    id: 'primary',
    active_backend: 'supabase',
    firestore_status: 'quota_exceeded',
    supabase_status: 'online',
    failover_active: true,
    last_error: reason.slice(0, 1000),
    last_failover_at: nowIso,
    last_supabase_check: nowIso,
    updated_at: nowIso,
    sync_source: 'supabase',
    pending_firestore_sync: false,
    data: payloadData,
  };

  const rowWithColumn = { ...baseRow, firestore_quota_exceeded: true };

  try {
    const first = await client.from('system_health').upsert(rowWithColumn, { onConflict: 'id' });
    if (!first.error) {
      return { ok: true };
    }
    const errMsg = String(first.error.message || '');
    const missingCol =
      errMsg.includes('firestore_quota_exceeded') &&
      (errMsg.includes('schema cache') || errMsg.includes('does not exist') || first.error.code === 'PGRST204');
    if (missingCol) {
      const retry = await client.from('system_health').upsert(baseRow, { onConflict: 'id' });
      if (!retry.error) {
        return { ok: true };
      }
      return { ok: false, error: retry.error.message || 'Falha ao atualizar system_health.' };
    }
    return { ok: false, error: errMsg || 'Falha ao atualizar system_health.' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao atualizar system_health.' };
  }
}

export async function supabaseDeleteAllFiltered(
  colName: string,
  filters?: SupabaseFilter[]
): Promise<Array<{ id: string; data: any }>> {
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) return [];
  const table = resolveSupabaseTable(colName);
  if (!(await ensureSupabaseAuthBeforeWrite(table))) {
    return [];
  }
  try {
    const { useRelay } = await ensureAuthenticatedSessionOrRelay(2500);
    if (useRelay || shouldUseServerSupabaseRelay() || !client) {
      const res = await callSupabaseRelay<{ ok: boolean; deletedRows?: Array<{ id: string; data: any }> }>(
        '/api/supabase/delete',
        {
          method: 'POST',
          body: { table, filters: filters || [] },
        }
      );
      if (res?.ok) {
        invalidateSwrTable(table);
        return (res.deletedRows || []).map((r: any) => ({ id: r.id, data: extractSupabaseRecord(r) }));
      }
      return [];
    }
    let q = client.from(table).select('id,data').limit(500);
    if (filters && filters.length > 0) {
      for (const f of filters) {
        q = applySupabaseFilter(q, table, f);
      }
    }
    const { data, error } = await q;
    if (error) {
      if (await tryRecoverRelayForAuthError(error)) {
        const res = await callSupabaseRelay<{ ok: boolean; deletedRows?: Array<{ id: string; data: any }> }>(
          '/api/supabase/delete',
          {
            method: 'POST',
            body: { table, filters: filters || [] },
          }
        );
        if (res?.ok) {
          invalidateSwrTable(table);
          return (res.deletedRows || []).map((r: any) => ({ id: r.id, data: extractSupabaseRecord(r) }));
        }
      }
      return [];
    }
    if (!data || data.length === 0) return [];
    const ids = data.map((r: any) => r.id).filter(Boolean);
    if (ids.length > 0) {
      await client.from(table).delete().in('id', ids);
      invalidateSwrTable(table);
    }
    return data.map((r: any) => ({ id: r.id, data: extractSupabaseRecord(r) }));
  } catch {
    return [];
  }
}

const readErrorBackoffUntil = new Map<string, number>();

export function clearReadErrorBackoff(): void {
  readErrorBackoffUntil.clear();
}

function getReadBackoffMs(error: any): number {
  const code = String(error?.code || '').toUpperCase();
  const msg = String(error?.message || '').toLowerCase();
  if (
    code === '42P01' ||
    code === '42P17' ||
    code === '42703' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('infinite recursion')
  ) {
    return 30 * 60_000;
  }
  if (code === 'AUTH_REQUIRED') {
    return 2_000;
  }
  if (
    code === '42501' ||
    code === '401' ||
    code === '403' ||
    code === 'PGRST301' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security') ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('jwt')
  ) {
    // Se a sessão Firebase ainda não assentou no arranque frio, usar backoff curto (2s) em vez de 5 min
    return hasActiveSupabaseAuthSession() ? 5 * 60_000 : 2_000;
  }
  return 60_000;
}

function isReadBackedOff(key: string): boolean {
  const until = readErrorBackoffUntil.get(key);
  if (!until) return false;
  if (Date.now() < until) return true;
  readErrorBackoffUntil.delete(key);
  return false;
}

function markReadBackoff(key: string, error: any): void {
  readErrorBackoffUntil.set(key, Date.now() + getReadBackoffMs(error));
}

export async function supabaseFetchCollectionCount(
  colName: string,
  filters?: SupabaseFilter[],
  options?: { estimated?: boolean; returnNegativeOnError?: boolean }
): Promise<number> {
  const errSentinel = options?.returnNegativeOnError ? -1 : 0;
  const client = getSupabaseClient();
  if (isBrowserOffline() || (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable())) return errSentinel;
  const table = resolveSupabaseTable(colName);
  const backoffKey = `count::${table}`;
  if (isReadBackedOff(backoffKey)) return errSentinel;
  const countMode = options?.estimated && (!filters || filters.length === 0) ? 'estimated' : 'exact';
  const dedupeKey = `count::${buildSwrKey(table, {
    countMode,
    errSentinel,
    filters: filters && filters.length > 0 ? filters : undefined,
  })}`;

  return dedupeInFlight(dedupeKey, async () => {
    try {
      const fetchCountViaRelay = async (): Promise<number> => {
        const res = await callSupabaseRelay<{ ok: boolean; count?: number; error?: any }>('/api/supabase/query', {
          method: 'POST',
          body: { op: 'count', table, filters, estimated: Boolean(options?.estimated) },
        });
        if (!res?.ok || typeof res.count !== 'number') {
          if (res?.error) markReadBackoff(backoffKey, res.error);
          return errSentinel;
        }
        readErrorBackoffUntil.delete(backoffKey);
        return res.count >= 0 ? res.count : errSentinel;
      };

      const { useRelay, authenticated } = await ensureAuthenticatedSessionOrRelay(2500);
      if (useRelay || shouldUseServerSupabaseRelay()) {
        return await fetchCountViaRelay();
      }
      if (!client) return errSentinel;
      if (!authenticated && isSupabaseFirebaseJwtEnabled()) {
        markReadBackoff(backoffKey, { code: 'AUTH_REQUIRED' });
        return errSentinel;
      }

      let q = client.from(table).select('id', { count: countMode, head: true });
      if (filters && filters.length > 0) {
        for (const f of filters) {
          q = applySupabaseFilter(q, table, f);
        }
      }
      const { count, error } = await withSupabaseWriteTimeout(q, SUPABASE_READ_TIMEOUT_MS);
      if (error || count === null || count === undefined) {
        if (error && (await tryRecoverRelayForAuthError(error))) {
          return await fetchCountViaRelay();
        }
        if (error) markReadBackoff(backoffKey, error);
        return errSentinel;
      }
      readErrorBackoffUntil.delete(backoffKey);
      const parsed = Number(count);
      if (!Number.isFinite(parsed) || parsed < 0) return errSentinel;
      return parsed;
    } catch (err) {
      markReadBackoff(backoffKey, err);
      return errSentinel;
    }
  });
}

export async function supabaseFetchCollectionPage<T = any>(
  colName: string,
  options?: SupabasePageOptions
): Promise<SupabasePageResult<T>> {
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) {
    return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
  }
  const table = resolveSupabaseTable(colName);
  const pageSize = Math.min(Math.max(options?.pageSize ?? 30, 1), 500);
  const offset =
    options?.cursor && typeof options.cursor.__supabaseOffset === 'number'
      ? Math.max(0, options.cursor.__supabaseOffset)
      : 0;
  const orderCol = getOrderColumn(table, options?.orderField);
  const ascending = options?.orderDirection === 'asc';
  const selectCols = options?.select || 'id, data, updated_at';

  const execPage = async (): Promise<SupabasePageResult<T>> => {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const fetchPageViaRelay = async (): Promise<SupabasePageResult<T>> => {
      const res = await callSupabaseRelay<{ ok: boolean; data?: any[]; error?: any }>('/api/supabase/query', {
        method: 'POST',
        body: {
          op: 'page',
          table,
          select: selectCols,
          orderCol,
          ascending,
          offset,
          limit: pageSize + 1,
          filters: options?.filters,
          searchField: options?.searchField,
          searchQuery: options?.searchQuery?.trim() || undefined,
        },
      });
      if (!res?.ok || !Array.isArray(res.data)) {
        return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
      }
      const rows = res.data;
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      trackSupabaseQuery(`page:${table}`, elapsed, estimateBytes(rows));
      const hasMore = rows.length > pageSize;
      const sliced = hasMore ? rows.slice(0, pageSize) : rows;
      const rawItems = sliced.map((r) => extractSupabaseRecord<T>(r)).filter(Boolean) as T[];
      const items = options?.lightweight !== false ? rawItems.map((it) => stripHeavyFieldsForList(it)) : rawItems;
      return {
        items,
        lastDoc: hasMore ? { __supabaseOffset: offset + pageSize } : null,
        hasMore,
        ok: true,
        quotaExhausted: false,
      };
    };

    try {
      const { useRelay, authenticated } = await ensureAuthenticatedSessionOrRelay(2500);
      if (useRelay || shouldUseServerSupabaseRelay()) {
        return await fetchPageViaRelay();
      }
      if (!client) return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
      if (!authenticated && isSupabaseFirebaseJwtEnabled()) {
        return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
      }

      let q = client.from(table).select(selectCols);
      if (options?.signal) {
        q = (q as any).abortSignal(options.signal);
      }
      if (options?.filters && options.filters.length > 0) {
        for (const f of options.filters) {
          q = applySupabaseFilter(q, table, f);
        }
      }
      if (options?.searchField && options?.searchQuery && options.searchQuery.trim()) {
        q = applySupabaseFilter(q, table, {
          field: options.searchField,
          op: 'ilike',
          value: options.searchQuery.trim(),
        });
      }
      q = q.order(orderCol, { ascending }).range(offset, offset + pageSize);
      const { data, error } = await withSupabaseWriteTimeout(q, SUPABASE_READ_TIMEOUT_MS);
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      if (error) {
        if (options?.signal?.aborted) {
          return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
        }
        if (await tryRecoverRelayForAuthError(error)) {
          return await fetchPageViaRelay();
        }
        logSyncWarn(`[Supabase] Erro ao listar ${table}:`, error.message);
        return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
      }
      const rows = Array.isArray(data) ? data : [];
      trackSupabaseQuery(`page:${table}`, elapsed, estimateBytes(rows));
      const hasMore = rows.length > pageSize;
      const sliced = hasMore ? rows.slice(0, pageSize) : rows;
      const rawItems = sliced.map((r) => extractSupabaseRecord<T>(r)).filter(Boolean) as T[];
      const items = options?.lightweight !== false ? rawItems.map((it) => stripHeavyFieldsForList(it)) : rawItems;
      return {
        items,
        lastDoc: hasMore ? { __supabaseOffset: offset + pageSize } : null,
        hasMore,
        ok: true,
        quotaExhausted: false,
      };
    } catch {
      return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
    }
  };

  if (options?.signal) {
    return execPage();
  }
  const dedupeKey = `page::${buildSwrKey(table, {
    selectCols,
    pageSize,
    offset,
    orderCol,
    ascending,
    lightweight: options?.lightweight !== false,
    searchField: options?.searchField,
    searchQuery: options?.searchQuery?.trim() || undefined,
    filters: options?.filters && options.filters.length > 0 ? options.filters : undefined,
  })}`;
  return dedupeInFlight(dedupeKey, execPage);
}

export interface FetchAllRowsOptions<T = any> {
  pageSize?: number;
  maxItems?: number;
  filters?: SupabaseFilter[];
  orderField?: string;
  orderDirection?: 'asc' | 'desc';
  select?: string;
  /**
   * Progressive first-paint chunk size (e.g. 30 rows) emitted via `onFirstChunk`
   * immediately on the first round-trip while remaining rows stream in the background.
   */
  firstChunkSize?: number;
  onFirstChunk?: (firstItems: T[]) => void;
  signal?: AbortSignal;
}

export async function fetchAllRowsWithStatus<T = any>(
  colNameOrTable: string,
  options?: FetchAllRowsOptions<T>
): Promise<{ ok: boolean; items: T[]; error?: { code?: string; message?: string } }> {
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) {
    return {
      ok: false,
      items: [],
      error: { code: 'NO_CLIENT', message: 'Cliente Supabase ainda não inicializado.' },
    };
  }
  const table = resolveSupabaseTable(colNameOrTable);
  const pageSize = Math.min(Math.max(options?.pageSize ?? 1000, 1), 1000);
  const maxItems =
    typeof options?.maxItems === 'number' && options.maxItems > 0 ? options.maxItems : Infinity;
  const selectCols = options?.select || 'id, data, updated_at';
  const orderCol = options?.orderField
    ? getOrderColumn(table, options.orderField)
    : selectCols === 'id'
      ? 'id'
      : getOrderColumn(table, undefined);
  const ascending = options?.orderField ? options.orderDirection === 'asc' : selectCols === 'id';
  const useLightProjection = selectCols !== 'id' && LIGHTWEIGHT_LIST_TABLES.has(table);
  const progressiveFirstSize =
    options?.onFirstChunk && (!Number.isFinite(maxItems) || maxItems > 120)
      ? Math.min(Math.max(options.firstChunkSize ?? 80, 20), pageSize)
      : null;

  const execFetchAll = async (): Promise<{ ok: boolean; items: T[]; error?: { code?: string; message?: string } }> => {
    const queryStartedWall = Date.now();
    const queryStartedPerf = typeof performance !== 'undefined' ? performance.now() : queryStartedWall;
    const seenIds = new Set<string>();
    const allItems: T[] = [];
    let from = 0;
    let chunkIndex = 0;
    let hadError = false;
    let lastErr: { code?: string; message?: string } | undefined;

    let activeSelectCols = selectCols;
    let activeOrderCol = orderCol;
    let retriedWithoutUpdatedAt = false;
    const authCheck = await ensureAuthenticatedSessionOrRelay(2500);
    let useRelay = authCheck.useRelay;

    if (!useRelay && !authCheck.authenticated && isSupabaseFirebaseJwtEnabled()) {
      return {
        ok: false,
        items: [],
        error: { code: 'AUTH_REQUIRED', message: MISSING_FIREBASE_AUTH_MSG },
      };
    }

    try {
      while (allItems.length < maxItems) {
        if (options?.signal?.aborted) {
          hadError = true;
          break;
        }
        const remaining = Number.isFinite(maxItems) ? maxItems - allItems.length : pageSize;
        const targetBatch = chunkIndex === 0 && progressiveFirstSize ? progressiveFirstSize : pageSize;
        const batchLen = Math.min(targetBatch, remaining);
        const to = from + batchLen - 1;

        let data: any[] | null = null;
        let error: any = null;

        if (useRelay || !client) {
          const res = await callSupabaseRelay<{ ok: boolean; data?: any[]; error?: any }>('/api/supabase/query', {
            method: 'POST',
            body: {
              op: 'list',
              table,
              select: activeSelectCols,
              orderCol: activeOrderCol,
              ascending,
              from,
              to,
              filters: options?.filters,
            },
          });
          data = res?.ok && Array.isArray(res.data) ? res.data : null;
          error = res?.ok ? null : res?.error || { message: 'Falha ao listar via servidor.' };
        } else {
          // Egress Shield: use server-side compact projection RPC (strips heavy base64 inside PostgreSQL)
          // when querying lightweight list tables without custom filters/ascending overrides.
          const canUseCompactRpc =
            compactListRpcAvailable !== false &&
            useLightProjection &&
            selectCols === 'id, data, updated_at' &&
            !ascending &&
            (!options?.filters ||
              options.filters.length === 0 ||
              (options.filters.length === 1 &&
                options.filters[0].field === 'schoolId' &&
                (!options.filters[0].op || options.filters[0].op === '==')));

          let compactAttempted = false;
          if (canUseCompactRpc) {
            const schoolFilterVal =
              options?.filters && options.filters.length === 1
                ? String(options.filters[0].value || '').trim() || null
                : null;
            const rpcRes = await withSupabaseWriteTimeout(
              client.rpc('sigre_list_compact', {
                p_table: table,
                p_school_id: schoolFilterVal,
                p_since: null,
                p_limit: batchLen,
                p_offset: from,
              }),
              SUPABASE_READ_TIMEOUT_MS
            );
            if (!rpcRes.error && Array.isArray(rpcRes.data)) {
              compactListRpcAvailable = true;
              compactAttempted = true;
              data = rpcRes.data;
              error = null;
            } else if (isMissingRpcFunctionError(rpcRes.error)) {
              compactListRpcAvailable = false;
            }
          }

          if (!compactAttempted) {
            let q = client.from(table).select(activeSelectCols);
            if (options?.signal) {
              q = (q as any).abortSignal(options.signal);
            }
            if (options?.filters && options.filters.length > 0) {
              for (const f of options.filters) {
                q = applySupabaseFilter(q, table, f);
              }
            }
            q = q.order(activeOrderCol, { ascending });
            if (activeOrderCol !== 'id') {
              q = q.order('id', { ascending: true });
            }
            q = q.range(from, to);

            const res = await withSupabaseWriteTimeout(q, SUPABASE_READ_TIMEOUT_MS);
            data = Array.isArray(res.data) ? res.data : null;
            error = res.error;
          }
          if (error && (await tryRecoverRelayForAuthError(error))) {
            useRelay = true;
            continue;
          }
          // CRITICAL: PostgreSQL RLS on direct SELECT with missing/expired JWT returns 200 OK `data: []` with error: null!
          // Always double-check via authenticated Express relay before accepting an empty first page as authoritative.
          if (
            !error &&
            from === 0 &&
            Array.isArray(data) &&
            data.length === 0 &&
            isExpressApiAvailable()
          ) {
            const relayReady = await ensureRelaySessionIfExpress(2000);
            if (relayReady || shouldUseServerSupabaseRelay()) {
              useRelay = true;
              continue;
            }
          }
        }

        if (error || !Array.isArray(data)) {
          const errCode = String((error as any)?.code || '');
          const errMsg = String((error as any)?.message || '');
          const isMissingColumn =
            errCode === '42703' ||
            errCode === 'PGRST204' ||
            /column .* does not exist/i.test(errMsg);
          if (isMissingColumn && !retriedWithoutUpdatedAt && (activeOrderCol !== 'id' || activeSelectCols.includes('updated_at'))) {
            retriedWithoutUpdatedAt = true;
            activeOrderCol = 'id';
            if (activeSelectCols === 'id, data, updated_at') {
              activeSelectCols = 'id, data';
            }
            continue;
          }
          hadError = true;
          lastErr = {
            code: errCode || (error as any)?.status?.toString?.() || undefined,
            message: errMsg || 'Resposta inválida do Supabase.',
          };
          if (error && !options?.signal?.aborted) {
            logSyncWarn(`[Supabase] Falha na paginação de ${table} (${from}-${to}):`, error.message);
          }
          break;
        }

        for (const rawRow of data) {
          const recordId = String((rawRow as any)?.id || (rawRow as any)?.data?.id || '');
          if (recordId) {
            if (seenIds.has(recordId)) continue;
            seenIds.add(recordId);
          }
          if (selectCols === 'id') {
            allItems.push({ id: recordId } as T);
          } else {
            const parsed = extractSupabaseRecord<T>(rawRow);
            if (parsed) {
              allItems.push(useLightProjection ? stripHeavyFieldsForList(parsed) : parsed);
            }
          }
          if (allItems.length >= maxItems) break;
        }

        if (chunkIndex === 0 && progressiveFirstSize && options?.onFirstChunk && allItems.length > 0 && data.length >= batchLen && allItems.length < maxItems) {
          try {
            if (shouldAcceptReadForScope(table, queryStartedWall)) {
              options.onFirstChunk([...allItems]);
            }
          } catch {}
        }

        chunkIndex++;
        if (data.length < batchLen) {
          break;
        }
        from += data.length;
      }
    } catch (err: any) {
      hadError = true;
      lastErr = {
        code: err?.code ? String(err.code) : undefined,
        message: err?.message ? String(err.message) : 'Erro de rede ao consultar Supabase.',
      };
      if (!options?.signal?.aborted) {
        logSyncWarn(`[Supabase] Erro ao paginar ${table}:`, err);
      }
    }

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - queryStartedPerf;
    trackSupabaseQuery(`fetchAll:${table}`, elapsed, estimateBytes(allItems));
    const ok = !hadError;
    return ok ? { ok, items: allItems } : { ok, items: allItems, error: lastErr };
  };

  if (options?.signal || options?.onFirstChunk) {
    return execFetchAll();
  }
  const dedupeKey = `fetchAll::${buildSwrKey(table, {
    selectCols,
    pageSize,
    maxItems: Number.isFinite(maxItems) ? maxItems : 'inf',
    orderCol,
    ascending,
    filters: options?.filters,
  })}`;
  return dedupeInFlight(dedupeKey, execFetchAll);
}

/**
 * Busca 100% dos registos de uma tabela no Supabase em blocos paginados de 1.000
 * (.range(from, to)), com suporte a carregamento progressivo dos primeiros 30 registos
 * para pintura instantânea na interface.
 */
export async function fetchAllRows<T = any>(
  colNameOrTable: string,
  options?: FetchAllRowsOptions<T>
): Promise<T[]> {
  const res = await fetchAllRowsWithStatus<T>(colNameOrTable, options);
  return res.items;
}

export async function supabaseFetchCollectionPaginated<T = any>(
  colName: string,
  options?: {
    pageSize?: number;
    maxItems?: number;
    filters?: SupabaseFilter[];
    orderField?: string;
    orderDirection?: 'asc' | 'desc';
    select?: string;
  }
): Promise<T[]> {
  return fetchAllRows<T>(colName, {
    pageSize: Math.min(Math.max(options?.pageSize ?? 1000, 1), 1000),
    maxItems: options?.maxItems,
    filters: options?.filters,
    orderField: options?.orderField,
    orderDirection: options?.orderDirection,
    select: options?.select,
  });
}

/**
 * Intervalo padrão de fallback de segurança em segundo plano (5 minutos enquanto o separador estiver visível).
 * Só dispara quando o canal Realtime não está conectado (SUBSCRIBED), evitando tráfego redundante e poupando Log Ingestion.
 */
export const SUPABASE_FALLBACK_POLL_MS = 300_000;

const LIGHTWEIGHT_LIST_TABLES = new Set([
  'schools',
  'students',
  'teachers',
  'users',
  'applications',
  'directors',
  'staff',
  'dme_staff',
  'quick_requests',
]);

let compactListRpcAvailable: boolean | null = null;
let watermarksRpcAvailable: boolean | null = null;
let lastWatermarksCache: {
  schoolKey: string;
  fetchedAt: number;
  map: Record<string, { max_updated_at: string | null; row_count: number }>;
} | null = null;

function isMissingRpcFunctionError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

export interface SigreTableWatermark {
  max_updated_at: string | null;
  row_count: number;
}

/**
 * Consulta leve em 1 único pedido (~1 KB) que devolve `max_updated_at` e `row_count`
 * por tabela no Supabase. Permite saltar completamente tabelas sem alterações,
 * cortando Egress e Log Ingestion em ~85% para dezenas de milhares de utilizadores.
 */
export async function fetchSigreTableWatermarks(
  schoolId?: string,
  options?: { force?: boolean }
): Promise<Record<string, SigreTableWatermark> | null> {
  if (watermarksRpcAvailable === false || isBrowserOffline()) return null;
  const client = getSupabaseClient();
  if (!client) return null;
  const cleanSchool = String(schoolId || '').trim() || null;
  const schoolKey = cleanSchool || 'all';
  const now = Date.now();
  if (
    !options?.force &&
    lastWatermarksCache &&
    lastWatermarksCache.schoolKey === schoolKey &&
    now - lastWatermarksCache.fetchedAt < 45_000
  ) {
    return lastWatermarksCache.map;
  }

  return dedupeInFlight(`rpc::watermarks::${schoolKey}`, async () => {
    try {
      const res = await withSupabaseWriteTimeout(
        client.rpc('sigre_table_watermarks', { p_school_id: cleanSchool }),
        8_000
      );
      if (res.error) {
        if (isMissingRpcFunctionError(res.error)) {
          watermarksRpcAvailable = false;
        }
        return null;
      }
      if (!res.data || typeof res.data !== 'object') return null;
      watermarksRpcAvailable = true;
      const map = res.data as Record<string, SigreTableWatermark>;
      lastWatermarksCache = { schoolKey, fetchedAt: Date.now(), map };
      return map;
    } catch {
      return null;
    }
  });
}

function matchesLocalFilters(record: any, filters?: SupabaseFilter[]): boolean {
  if (!record || !filters || filters.length === 0) return true;
  return filters.every((f) => {
    const actual =
      f.field === 'schoolId'
        ? record.schoolId ||
          record.escolaId ||
          record.school_id ||
          record.registrationData?.schoolId ||
          record.registrationData?.escolaId
        : record[f.field];
    if (f.op === 'in' && Array.isArray(f.value)) {
      return f.value.some((v) => String(v).toLowerCase() === String(actual ?? '').toLowerCase());
    }
    if (f.op === 'ilike') {
      return String(actual ?? '').toLowerCase().includes(String(f.value ?? '').trim().toLowerCase());
    }
    if (f.field === 'email' || f.field === 'emailPessoal') {
      return String(actual ?? '').trim().toLowerCase() === String(f.value ?? '').trim().toLowerCase();
    }
    return String(actual ?? '') === String(f.value ?? '');
  });
}

function attachVisibilityFallbackPolling(
  pull: () => Promise<void>,
  isActive: () => boolean,
  intervalMs: number = SUPABASE_FALLBACK_POLL_MS,
  shouldPoll?: () => boolean
): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastVisibilityWakeAt = 0;

  const safePull = () => {
    if (!isActive() || isBrowserOffline()) return;
    if (shouldPoll && !shouldPoll()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void pull();
  };

  timer = setInterval(safePull, intervalMs);

  const onOnline = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(safePull, 400);
  };

  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastVisibilityWakeAt < 60_000) return;
    lastVisibilityWakeAt = now;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(safePull, 300);
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', onOnline);
    window.addEventListener('sigre-network-reconnected', onOnline);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }

  return () => {
    if (timer) clearInterval(timer);
    if (debounceTimer) clearTimeout(debounceTimer);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('sigre-network-reconnected', onOnline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
  };
}

// Barramento interno + Broadcast para propagar deltas em <50ms entre vistas, separadores e dispositivos
const tableDeltaListeners = new Map<string, Set<(payload: SigreRealtimeChangePayload) => void>>();
const recentRealtimeFingerprints = new Map<string, number>();
let activeBroadcastChannelSender: ((payload: SigreRealtimeChangePayload) => void) | null = null;

function notifyTableDeltaListeners(payload: SigreRealtimeChangePayload): void {
  const table = resolveSupabaseTable(payload.table || '');
  if (!table) return;
  const listeners = tableDeltaListeners.get(table);
  if (!listeners || listeners.size === 0) return;
  const normalized: SigreRealtimeChangePayload = {
    ...payload,
    table,
    eventType: payload.eventType === 'UPSERT' ? 'UPDATE' : payload.eventType,
  };
  listeners.forEach((fn) => {
    try {
      fn(normalized);
    } catch {}
  });
}

function subscribeTableDeltaBus(
  table: string,
  listener: (payload: SigreRealtimeChangePayload) => void
): () => void {
  const norm = resolveSupabaseTable(table);
  let set = tableDeltaListeners.get(norm);
  if (!set) {
    set = new Set();
    tableDeltaListeners.set(norm, set);
  }
  set.add(listener);
  return () => {
    const current = tableDeltaListeners.get(norm);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      tableDeltaListeners.delete(norm);
    }
  };
}

function isDuplicateRealtimeDelta(payload: SigreRealtimeChangePayload): boolean {
  const id = String(payload.row?.id || payload.oldRow?.id || '').trim();
  if (!id) return false;
  const ts = String(payload.row?._updatedAt || payload.row?.updatedAt || '');
  const ev = payload.eventType === 'UPSERT' ? 'UPDATE' : payload.eventType;
  const fp = `${payload.table}::${ev}::${id}::${ts}`;
  const now = Date.now();
  const prev = recentRealtimeFingerprints.get(fp);
  if (prev && now - prev < 5_000) {
    return true;
  }
  recentRealtimeFingerprints.set(fp, now);
  if (recentRealtimeFingerprints.size > 400) {
    const cutoff = now - 8_000;
    for (const [k, v] of recentRealtimeFingerprints.entries()) {
      if (v < cutoff) recentRealtimeFingerprints.delete(k);
    }
  }
  return false;
}

let globalRealtimeActiveCount = 0;
let isGlobalRealtimeConnected = false;

const GLOBAL_REALTIME_IGNORED_TABLES = new Set<string>([
  'audit_logs',
  'system_health',
  'stats',
  'backups',
  'meetings',
  'meeting_participants',
  'meeting_signals',
  'meeting_chat',
]);

export function publishSigreRealtimeDelta(payload: {
  table: string;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE' | 'UPSERT';
  row?: any;
  oldRow?: any;
}): void {
  const table = resolveSupabaseTable(payload.table || '');
  if (!table || AUXILIARY_TELEMETRY_TABLES.has(table) || table === 'tombstones') return;

  const compactRow =
    payload.row && typeof payload.row === 'object'
      ? LIGHTWEIGHT_LIST_TABLES.has(table)
        ? stripHeavyFieldsForList(payload.row)
        : payload.row
      : undefined;

  const normalizedPayload: SigreRealtimeChangePayload = {
    table,
    eventType: payload.eventType === 'UPSERT' ? 'UPDATE' : payload.eventType,
    row: compactRow,
    oldRow: payload.oldRow,
  };

  // 1. Atualiza imediatamente todas as subscrições ativas na mesma instância
  notifyTableDeltaListeners(normalizedPayload);

  // 2. Propaga em <5ms para outros separadores / WebViews do mesmo dispositivo
  postSigreBroadcast({
    type: 'SIGRE_REALTIME_DELTA',
    payload: normalizedPayload,
    sentAt: Date.now(),
  });

  // 3. Evita duplicação de mensagens Realtime (WAL + Broadcast) quando o canal global já está SUBSCRIBED;
  // utiliza WebSocket Broadcast apenas em fallback quando o canal WAL global ainda não está ligado.
  if (!isGlobalRealtimeConnected) {
    try {
      activeBroadcastChannelSender?.(normalizedPayload);
    } catch {}
  }
}

export async function fetchIncrementalRowsSince<T = any>(
  colName: string,
  sinceIso: string,
  options?: { filters?: SupabaseFilter[]; limit?: number }
): Promise<{ ok: boolean; items: T[]; maxUpdatedAtIso: string }> {
  const client = getSupabaseClient();
  const table = resolveSupabaseTable(colName);
  const parsedSinceMs = sinceIso ? Date.parse(sinceIso) : Number.NaN;
  if ((!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) || isBrowserOffline() || !sinceIso || !Number.isFinite(parsedSinceMs)) {
    return { ok: false, items: [], maxUpdatedAtIso: sinceIso || '' };
  }
  const backoffKey = `delta::${table}`;
  if (isReadBackedOff(backoffKey)) {
    return { ok: false, items: [], maxUpdatedAtIso: sinceIso || '' };
  }
  const normalizedSinceIso = new Date(parsedSinceMs).toISOString();
  const limit = Math.min(Math.max(options?.limit ?? 200, 1), 500);
  const dedupeKey = `delta::${buildSwrKey(table, {
    since: normalizedSinceIso,
    limit,
    filters: options?.filters && options.filters.length > 0 ? options.filters : undefined,
  })}`;

  return dedupeInFlight(dedupeKey, async () => {
    try {
      const useLightProjection = LIGHTWEIGHT_LIST_TABLES.has(table);
      let rowsData: any[] | null = null;
      let errObj: any = null;

      const { useRelay, authenticated } = await ensureAuthenticatedSessionOrRelay(2500);
      if (!useRelay && !authenticated && isSupabaseFirebaseJwtEnabled()) {
        return { ok: false, items: [], maxUpdatedAtIso: normalizedSinceIso };
      }
      if (useRelay || !client) {
        const res = await callSupabaseRelay<{ ok: boolean; data?: any[]; error?: any }>('/api/supabase/query', {
          method: 'POST',
          body: {
            op: 'delta',
            table,
            sinceIso: normalizedSinceIso,
            limit,
            filters: options?.filters,
          },
        });
        rowsData = res?.ok && Array.isArray(res.data) ? res.data : null;
        errObj = res?.ok ? null : res?.error;
      } else {
        const canUseCompactDeltaRpc =
          compactListRpcAvailable !== false &&
          useLightProjection &&
          (!options?.filters ||
            options.filters.length === 0 ||
            (options.filters.length === 1 &&
              options.filters[0].field === 'schoolId' &&
              (!options.filters[0].op || options.filters[0].op === '==')));

        let usedCompactDelta = false;
        if (canUseCompactDeltaRpc) {
          const schoolFilterVal =
            options?.filters && options.filters.length === 1
              ? String(options.filters[0].value || '').trim() || null
              : null;
          const rpcRes = await withSupabaseWriteTimeout(
            client.rpc('sigre_list_compact', {
              p_table: table,
              p_school_id: schoolFilterVal,
              p_since: normalizedSinceIso,
              p_limit: limit,
              p_offset: 0,
            }),
            SUPABASE_READ_TIMEOUT_MS
          );
          if (!rpcRes.error && Array.isArray(rpcRes.data)) {
            compactListRpcAvailable = true;
            usedCompactDelta = true;
            rowsData = rpcRes.data;
            errObj = null;
          } else if (isMissingRpcFunctionError(rpcRes.error)) {
            compactListRpcAvailable = false;
          }
        }

        if (!usedCompactDelta) {
          let q = client
            .from(table)
            .select('id, data, updated_at')
            .gt('updated_at', normalizedSinceIso)
            .order('updated_at', { ascending: true })
            .limit(limit);
          if (options?.filters && options.filters.length > 0) {
            for (const f of options.filters) {
              q = applySupabaseFilter(q, table, f);
            }
          }
          const { data, error } = await withSupabaseWriteTimeout(q, SUPABASE_READ_TIMEOUT_MS);
          rowsData = Array.isArray(data) ? data : null;
          errObj = error;
        }
        if (errObj && (await tryRecoverRelayForAuthError(errObj))) {
          const res = await callSupabaseRelay<{ ok: boolean; data?: any[]; error?: any }>('/api/supabase/query', {
            method: 'POST',
            body: {
              op: 'delta',
              table,
              sinceIso: normalizedSinceIso,
              limit,
              filters: options?.filters,
            },
          });
          rowsData = res?.ok && Array.isArray(res.data) ? res.data : null;
          errObj = res?.ok ? null : res?.error;
        }
      }

      if (errObj || !Array.isArray(rowsData)) {
        if (errObj) markReadBackoff(backoffKey, errObj);
        return { ok: false, items: [], maxUpdatedAtIso: normalizedSinceIso };
      }
      readErrorBackoffUntil.delete(backoffKey);
      let maxIso = normalizedSinceIso;
      const items: T[] = [];
      for (const row of rowsData) {
        if (row?.updated_at && String(row.updated_at) > maxIso) {
          maxIso = String(row.updated_at);
        }
        const parsed = extractSupabaseRecord<T>(row);
        if (parsed) {
          items.push(useLightProjection ? stripHeavyFieldsForList(parsed) : parsed);
        }
      }
      return { ok: true, items, maxUpdatedAtIso: maxIso };
    } catch (err) {
      markReadBackoff(backoffKey, err);
      return { ok: false, items: [], maxUpdatedAtIso: sinceIso };
    }
  });
}

export function supabaseSubscribeCollection<T = any>(
  colName: string,
  options: {
    filters?: SupabaseFilter[];
    limitCount?: number;
    fetchAll?: boolean;
    orderField?: string;
    orderDirection?: 'asc' | 'desc';
  },
  onUpdate: (items: T[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) return () => {};
  const table = resolveSupabaseTable(colName);
  const shouldFetchAll = Boolean(options?.fetchAll) || !options?.limitCount;
  const maxItems = shouldFetchAll ? undefined : Math.max(options?.limitCount ?? 200, 1);

  const swrKey = buildSwrKey(table, {
    filters: options?.filters,
    limitCount: options?.limitCount,
    fetchAll: options?.fetchAll,
    orderField: options?.orderField,
    orderDirection: options?.orderDirection,
  });

  const receiptScopeId = swrKey;
  const initialReceipt = getSyncReceipt(table, receiptScopeId);

  const useLightProjection = LIGHTWEIGHT_LIST_TABLES.has(table);
  let active = true;
  let currentItems: T[] = [];
  let hasAuthoritativeNetworkData = false;
  let pendingRealtimeDeltas: any[] = [];
  let lastPullUpdatedAtIso = initialReceipt?.cursorUpdatedAt || '';
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let wasDisconnected = false;
  let isChannelSubscribed = false;
  let channel: ReturnType<NonNullable<typeof client>['channel']> | null = null;

  const normalizeForList = (item: T): T =>
    useLightProjection ? stripHeavyFieldsForList(item) : item;

  const updateMaxUpdatedIso = (items: any[]) => {
    const best = extractMaxUpdatedAtIso(items, lastPullUpdatedAtIso);
    if (best && (!lastPullUpdatedAtIso || best > lastPullUpdatedAtIso)) {
      lastPullUpdatedAtIso = best;
    }
  };

  const commitReceiptFromCurrent = (cursorOverride?: string) => {
    if (AUXILIARY_TELEMETRY_TABLES.has(table)) return;
    const cursor = cursorOverride || lastPullUpdatedAtIso || extractMaxUpdatedAtIso(currentItems as any[]);
    if (cursor && (!lastPullUpdatedAtIso || cursor > lastPullUpdatedAtIso)) {
      lastPullUpdatedAtIso = cursor;
    }
    recordSyncReceipt(table, {
      scopeId: receiptScopeId,
      cursorUpdatedAt: lastPullUpdatedAtIso || new Date().toISOString(),
      etag: computeCollectionReceiptEtag(currentItems as any[], lastPullUpdatedAtIso),
      count: currentItems.length,
    });
  };

  const mergeBatchIntoCurrent = (changedItems: T[]) => {
    if (!active || changedItems.length === 0) return;
    const byId = new Map<string, number>();
    const next = [...currentItems];
    next.forEach((it: any, idx) => {
      const id = String(it?.id || '').trim();
      if (id) byId.set(id, idx);
    });
    let changed = false;
    for (const rawItem of changedItems) {
      const guardedRes = resolveIncomingRecordAgainstDirty(table, rawItem as any);
      const item = normalizeForList(guardedRes.record as T);
      const id = String((item as any)?.id || '').trim();
      if (!id) continue;
      // Tombstone lógico: se o registo remoto tiver deleted_at / deletedAt, remove apenas este id
      if ((item as any)?.deleted_at || (item as any)?.deletedAt) {
        const existingIdx = byId.get(id);
        if (existingIdx !== undefined) {
          next[existingIdx] = null as any;
          deleteSwrRecord(table, id);
          changed = true;
        }
        continue;
      }
      if (isRecentlyLocallyDeleted(table, id)) {
        const existingIdx = byId.get(id);
        if (existingIdx !== undefined) {
          next[existingIdx] = null as any;
          changed = true;
        }
        continue;
      }
      const matches = matchesLocalFilters(item, options?.filters);
      const existingIdx = byId.get(id);
      if (!matches) {
        if (existingIdx !== undefined) {
          next[existingIdx] = null as any;
          changed = true;
        }
        continue;
      }
      if (existingIdx !== undefined) {
        const prevItem = next[existingIdx] as any;
        const prevTs = extractNumericUpdatedAtMs(prevItem);
        const incomingTs = extractNumericUpdatedAtMs(item);
        if (prevTs > 0 && incomingTs > 0 && prevTs > incomingTs) {
          continue;
        }
        next[existingIdx] = { ...prevItem, ...(item as any) } as T;
        changed = true;
      } else {
        if (options?.orderDirection === 'asc') {
          next.push(item);
        } else {
          next.unshift(item);
        }
        byId.set(id, options?.orderDirection === 'asc' ? next.length - 1 : 0);
        changed = true;
      }
    }
    if (!changed) return;
    const compact = next.filter(Boolean);
    currentItems = maxItems && compact.length > maxItems ? compact.slice(0, maxItems) : compact;
    updateMaxUpdatedIso(currentItems as any[]);
    void setSwrCache(table, swrKey, currentItems);
    onUpdate(currentItems);
  };

  const applyRealtimeDelta = (payload: any, silent = false) => {
    if (!active) return;
    // CRÍTICO: enquanto o pull inicial autoritativo não terminar, guarda o delta em buffer.
    // Se currentItems ainda estiver vazio, NÃO emite `[singleRecord]` — evita apagar todos os outros registos da tela!
    if (!hasAuthoritativeNetworkData && !silent) {
      pendingRealtimeDeltas.push(payload);
      if (pendingRealtimeDeltas.length > 100) {
        pendingRealtimeDeltas = pendingRealtimeDeltas.slice(-100);
      }
      if (currentItems.length === 0) {
        notifySyncReceiptRealtimeEvent(table, { appliedLocally: false });
        return;
      }
    }
    const eventType = String(payload?.eventType || '').toUpperCase();
    if (eventType === 'INSERT' || eventType === 'UPDATE' || eventType === 'UPSERT') {
      const rawRecord = payload?.row || extractSupabaseRecord<T>(payload?.new);
      const guardedRecord = rawRecord ? resolveIncomingRecordAgainstDirty(table, rawRecord as any).record : null;
      const record = guardedRecord ? normalizeForList(guardedRecord as T) : null;
      const recordId = String((record as any)?.id || payload?.new?.id || '');
      if (!record || !recordId) return;
      invalidateCachedDocRead(table, recordId);
      const recUpdatedIso =
        typeof (record as any).updatedAt === 'string'
          ? (record as any).updatedAt
          : typeof (record as any).updated_at === 'string'
          ? (record as any).updated_at
          : '';
      if (recUpdatedIso && (!lastPullUpdatedAtIso || recUpdatedIso > lastPullUpdatedAtIso)) {
        lastPullUpdatedAtIso = recUpdatedIso;
      }
      const matches = matchesLocalFilters(record, options?.filters);
      const idx = currentItems.findIndex((it: any) => String(it?.id || '') === recordId);
      let next: T[];
      if (!matches || (record as any)?.deleted_at || (record as any)?.deletedAt) {
        if (idx < 0) return;
        next = currentItems.filter((it: any) => String(it?.id || '') !== recordId);
      } else if (idx >= 0) {
        next = [...currentItems];
        next[idx] = { ...(next[idx] as any), ...(record as any) };
      } else {
        next = options?.orderDirection === 'asc' ? [...currentItems, record] : [record, ...currentItems];
        if (maxItems && next.length > maxItems) {
          next = next.slice(0, maxItems);
        }
      }
      currentItems = next;
      if (!silent) {
        void setSwrCache(table, swrKey, next);
        notifySyncReceiptRealtimeEvent(table, {
          updatedAtIso: recUpdatedIso || lastPullUpdatedAtIso || undefined,
          appliedLocally: true,
        });
        onUpdate(next);
      }
      return;
    }

    if (eventType === 'DELETE') {
      const deletedId = String(payload?.oldRow?.id || payload?.old?.id || payload?.old?.data?.id || '');
      if (!deletedId) {
        notifySyncReceiptRealtimeEvent(table, { appliedLocally: false });
        if (!silent) {
          void pull(false);
        }
        return;
      }
      invalidateCachedDocRead(table, deletedId);
      deleteSwrRecord(table, deletedId);
      const next = currentItems.filter((it: any) => String(it?.id || '') !== deletedId);
      if (next.length !== currentItems.length) {
        currentItems = next;
        if (!silent) {
          void setSwrCache(table, swrKey, next);
          notifySyncReceiptRealtimeEvent(table, { appliedLocally: true });
          onUpdate(next);
        }
      }
    }
  };

  const pull = async (forceFull: boolean = false) => {
    if (!active) return;
    try {
      // INCREMENTAL-FIRST (ZERO RESET): quando já existe snapshot local válido e cursor `updated_at`,
      // pede APENAS alterações novas (`updated_at > cursor`) com limite seguro e faz merge cirúrgico por `id`.
      if (!forceFull && lastPullUpdatedAtIso && currentItems.length > 0) {
        const deltaRes = await fetchIncrementalRowsSince<T>(colName, lastPullUpdatedAtIso, {
          filters: options?.filters,
          limit: 200,
        });
        if (!active) return;
        if (deltaRes.ok) {
          hasAuthoritativeNetworkData = true;
          if (deltaRes.maxUpdatedAtIso && (!lastPullUpdatedAtIso || deltaRes.maxUpdatedAtIso > lastPullUpdatedAtIso)) {
            lastPullUpdatedAtIso = deltaRes.maxUpdatedAtIso;
          }
          if (deltaRes.items.length > 0) {
            mergeBatchIntoCurrent(deltaRes.items);
          }
          commitReceiptFromCurrent(lastPullUpdatedAtIso);
          return;
        }
        // Falha transitória na busca incremental: mantém intacto o snapshot local já visível!
        logSyncWarn(`[Supabase] Delta incremental incompleto de ${table} (mantendo cache local).`);
        return;
      }

      const pullStartedAt = Date.now();
      const fetchRes = await fetchAllRowsWithStatus<T>(colName, {
        maxItems,
        filters: options?.filters,
        orderField: options?.orderField,
        orderDirection: options?.orderDirection,
      });
      if (!active) return;
      // NUNCA apagar os dados já visíveis na interface se a leitura do Supabase falhou ou expirou (timeout)!
      if (!fetchRes.ok) {
        logSyncWarn(`[Supabase] Leitura incompleta de ${table} (mantendo dados em cache).`);
        return;
      }

      const authActive = hasActiveSupabaseAuthSession();
      const jwtEnforced = isSupabaseFirebaseJwtEnabled();
      if (!authActive && jwtEnforced && currentItems.length > 0 && fetchRes.items.length === 0) {
        logSyncWarn(`[Supabase] Leitura vazia sem sessão Firebase activa em ${table} — preservando ${currentItems.length} registos locais.`);
        return;
      }

      hasAuthoritativeNetworkData = true;
      const normalizedRemote = useLightProjection ? fetchRes.items.map(normalizeForList) : fetchRes.items;
      const dirtyGuarded = guardIncomingListWithDirtyBuffer(table, normalizedRemote as any[]) as T[];
      const outboxOverlaid = applyPendingOutboxOverlayToList(table, dirtyGuarded, options?.filters);
      const overlaidRemote = applyLocalWriteShieldToList(table, outboxOverlaid, options?.filters);

      // ZERO-WIPE GUARD: never replace non-empty visible data with an unexpected empty pull
      // (real deletions already remove records via DELETE deltas / tombstones / recentLocalDeletes).
      if (currentItems.length > 0 && overlaidRemote.length === 0) {
        logSyncWarn(
          `[Supabase] Pull vazio inesperado em ${table} com ${currentItems.length} registos já visíveis — mantendo dados intactos.`
        );
        return;
      }

      const hasNewerLocalWrite = !shouldAcceptReadForScope(table, pullStartedAt);
      const isSuspiciousShrink =
        currentItems.length > 0 &&
        overlaidRemote.length < currentItems.length &&
        (hasNewerLocalWrite ||
          (!authActive && jwtEnforced) ||
          Boolean(maxItems && fetchRes.items.length >= maxItems) ||
          !shouldFetchAll ||
          overlaidRemote.length < Math.ceil(currentItems.length * 0.5));

      if (isSuspiciousShrink) {
        // Mescla não-destrutiva por ID e timestamp: preserva registos existentes não eliminados
        // e actualiza apenas com versões mais recentes do servidor.
        const mergedById = new Map<string, T>();
        for (const existing of currentItems) {
          const eid = sanitizeCleanDocId((existing as any)?.id);
          if (!eid || isRecentlyLocallyDeleted(table, eid)) continue;
          mergedById.set(eid, existing);
        }
        for (const incoming of overlaidRemote) {
          const iid = sanitizeCleanDocId((incoming as any)?.id);
          if (!iid || isRecentlyLocallyDeleted(table, iid)) continue;
          const prev = mergedById.get(iid);
          if (!prev) {
            mergedById.set(iid, incoming);
          } else {
            const prevTs = extractNumericUpdatedAtMs(prev);
            const incTs = extractNumericUpdatedAtMs(incoming);
            mergedById.set(
              iid,
              prevTs > 0 && incTs > 0 && prevTs > incTs
                ? ({ ...(incoming as any), ...(prev as any) } as T)
                : ({ ...(prev as any), ...(incoming as any) } as T)
            );
          }
        }
        currentItems = Array.from(mergedById.values());
      } else {
        // Mesmo em substituição normal, preserva qualquer registo gravado localmente recentemente (<= 90s)
        // que ainda possa não ter aparecido numa leitura concorrente.
        const nextById = new Map<string, T>();
        for (const incoming of overlaidRemote) {
          const iid = sanitizeCleanDocId((incoming as any)?.id);
          if (!iid || isRecentlyLocallyDeleted(table, iid)) continue;
          nextById.set(iid, incoming);
        }
        for (const existing of currentItems) {
          const eid = sanitizeCleanDocId((existing as any)?.id);
          if (!eid || nextById.has(eid) || isRecentlyLocallyDeleted(table, eid)) continue;
          if (wasEntityRecentlyCloudSynced(table, eid, 90_000)) {
            nextById.set(eid, existing);
          }
        }
        currentItems = Array.from(nextById.values());
      }
      updateMaxUpdatedIso(currentItems as any[]);
      if (pendingRealtimeDeltas.length > 0) {
        const queued = pendingRealtimeDeltas;
        pendingRealtimeDeltas = [];
        for (const delta of queued) {
          applyRealtimeDelta(delta, true);
        }
      }
      onUpdate(currentItems);
      if (currentItems.length > 0) {
        void setSwrCache(table, swrKey, currentItems);
        commitReceiptFromCurrent();
      } else if (authActive && !hasNewerLocalWrite) {
        commitReceiptFromCurrent();
      }
    } catch (err) {
      onError?.(err);
    }
  };

  // Hidratação local-first + decisão orientada a recibo leve no localStorage (0 requests no F5 se TTL válido)
  const bootstrapFromLocalAndReceipt = async () => {
    const l1Cached = getSwrSync<T[]>(swrKey);
    if (Array.isArray(l1Cached) && l1Cached.length > 0) {
      currentItems = applyLocalWriteShieldToList(table, l1Cached, options?.filters);
      updateMaxUpdatedIso(currentItems as any[]);
      try {
        onUpdate(currentItems);
      } catch {}
    } else {
      const idbCached = await getSwrCache<T[]>(swrKey);
      if (!active) return;
      if (!hasAuthoritativeNetworkData && currentItems.length === 0 && Array.isArray(idbCached) && idbCached.length > 0) {
        currentItems = applyLocalWriteShieldToList(table, idbCached, options?.filters);
        updateMaxUpdatedIso(currentItems as any[]);
        try {
          onUpdate(currentItems);
        } catch {}
      }
    }

    if (!active) return;

    // 1. F5 dentro do TTL e sem invalidação Realtime: 0 requests ao Supabase!
    if (currentItems.length > 0 && isSyncReceiptFresh(table, receiptScopeId)) {
      hasAuthoritativeNetworkData = true;
      return;
    }

    // 1b. Tabela legitimamente vazia confirmada há menos de 30s: evita burst imediato sem nunca emitir `onUpdate([])` destrutivo
    if (currentItems.length === 0 && initialReceipt?.count === 0 && isSyncReceiptFresh(table, receiptScopeId) && Date.now() - Number(initialReceipt?.lastCheckedAt || 0) < 30_000) {
      hasAuthoritativeNetworkData = true;
      return;
    }

    // 2. Snapshot local existe + cursor salvo (TTL expirou ou houve Realtime): apenas delta `updated_at > cursor`!
    if (currentItems.length > 0 && lastPullUpdatedAtIso) {
      hasAuthoritativeNetworkData = true;
      await pull(false);
      return;
    }

    // 3. Arranque frio sem snapshot local: primeira carga controlada (sem limpar UI)
    await pull(true);
  };

  const unsubDeltaBus = subscribeTableDeltaBus(table, (delta) => {
    applyRealtimeDelta(delta);
  });

  const scheduleReconnect = () => {
    if (!active) return;
    isChannelSubscribed = false;
    wasDisconnected = true;
    if (reconnectAttempts >= MAX_REALTIME_RECONNECT_ATTEMPTS) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delayMs =
      REALTIME_RECONNECT_DELAYS_MS[Math.min(reconnectAttempts, REALTIME_RECONNECT_DELAYS_MS.length - 1)];
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      if (active) connectChannel();
    }, delayMs);
  };

  const connectChannel = () => {
    if (!active || !client) return;
    // Se o canal global já está ligado, evita abrir subscrição WebSocket duplicada para esta tabela
    if (isGlobalRealtimeConnected || globalRealtimeActiveCount > 0) {
      if (channel) {
        const oldChannel = channel;
        channel = null;
        try {
          void client.removeChannel(oldChannel);
        } catch {}
      }
      return;
    }
    if (channel) {
      const oldChannel = channel;
      channel = null;
      try {
        void client.removeChannel(oldChannel);
      } catch {}
    }

    const channelName = `sigre_rt_${table}_${Math.random().toString(36).slice(2, 8)}`;
    channel = client
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        (payload: any) => {
          applyRealtimeDelta(payload);
        }
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          isChannelSubscribed = true;
          reconnectAttempts = 0;
          if (wasDisconnected) {
            wasDisconnected = false;
            void pull(false);
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          scheduleReconnect();
        }
      });
  };

  // Carga orientada a recibo + reutilização do canal global sigre-sync (evita canais duplicados por tabela)
  const reuseGlobalChannel = globalRealtimeActiveCount > 0 || isGlobalRealtimeConnected;
  void bootstrapFromLocalAndReceipt();
  if (!reuseGlobalChannel) {
    connectChannel();
  }
  const stopPolling = attachVisibilityFallbackPolling(
    () => pull(false),
    () => active,
    SUPABASE_FALLBACK_POLL_MS,
    () => !isChannelSubscribed && !isGlobalRealtimeConnected
  );

  const onBrowserOnline = () => {
    if (!active) return;
    wasDisconnected = true;
    reconnectAttempts = 0;
    if (!reuseGlobalChannel && globalRealtimeActiveCount === 0 && !isGlobalRealtimeConnected) {
      connectChannel();
    }
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      void pull(false);
    }
  };

  const onForceSyncRefresh = (ev: Event) => {
    if (!active) return;
    const detail = (ev as CustomEvent)?.detail;
    const targetTables: string[] | null = Array.isArray(detail?.tables) ? detail.tables : null;
    if (targetTables && !targetTables.includes(table)) return;
    // Mesmo em refresh explícito, usa busca incremental se houver cursor (ZERO reset / ZERO tela vazia!)
    void pull(currentItems.length === 0 || !lastPullUpdatedAtIso);
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', onBrowserOnline);
    window.addEventListener('sigre-network-reconnected', onBrowserOnline);
    window.addEventListener(FORCE_SYNC_REFRESH_EVENT, onForceSyncRefresh);
  }

  return () => {
    active = false;
    unsubDeltaBus();
    if (reconnectTimer) clearTimeout(reconnectTimer);
    stopPolling();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('sigre-network-reconnected', onBrowserOnline);
      window.removeEventListener(FORCE_SYNC_REFRESH_EVENT, onForceSyncRefresh);
    }
    if (channel && client) {
      const currentChannel = channel;
      channel = null;
      try {
        void client.removeChannel(currentChannel);
      } catch {}
    }
  };
}

export function supabaseSubscribeSingleDoc<T = any>(
  colName: string,
  docId: string,
  onUpdate: (data: T) => void,
  onError?: (err: unknown) => void
): () => void {
  const client = getSupabaseClient();
  if (!client || !docId) return () => {};
  const table = resolveSupabaseTable(colName);
  let active = true;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let wasDisconnected = false;
  let channel: ReturnType<typeof client.channel> | null = null;

  const docSwrKey = buildSwrKey(table, { doc: docId });
  let isChannelSubscribed = false;
  let hasLocalDoc = false;

  const persistDocSnapshot = (item: T) => {
    hasLocalDoc = true;
    setCachedDocRead(table, docId, item);
    void setSwrCache(table, docSwrKey, item);
    if (!AUXILIARY_TELEMETRY_TABLES.has(table)) {
      const updatedIso =
        typeof (item as any)?.updatedAt === 'string'
          ? (item as any).updatedAt
          : typeof (item as any)?.updated_at === 'string'
          ? (item as any).updated_at
          : new Date().toISOString();
      recordSyncReceipt(table, {
        scopeId: docId,
        cursorUpdatedAt: updatedIso,
        count: 1,
      });
    }
  };

  const pull = async () => {
    if (!active) return;
    try {
      const item = await supabaseGetDoc<T>(colName, docId);
      if (active && item) {
        persistDocSnapshot(item);
        onUpdate(item);
      }
    } catch (err) {
      onError?.(err);
    }
  };

  const bootstrapSingleDoc = async () => {
    const l1Cached = getCachedDocRead<T>(table, docId);
    if (l1Cached.hit && l1Cached.data) {
      hasLocalDoc = true;
      try {
        onUpdate(l1Cached.data);
      } catch {}
    } else {
      const swrSyncHit = getSwrSync<T>(docSwrKey);
      if (swrSyncHit) {
        hasLocalDoc = true;
        setCachedDocRead(table, docId, swrSyncHit);
        try {
          onUpdate(swrSyncHit);
        } catch {}
      } else {
        const idbHit = await getSwrCache<T>(docSwrKey);
        if (!active) return;
        if (idbHit) {
          hasLocalDoc = true;
          setCachedDocRead(table, docId, idbHit);
          try {
            onUpdate(idbHit);
          } catch {}
        }
      }
    }

    if (!active) return;
    if (hasLocalDoc && isSyncReceiptFresh(table, docId)) {
      return;
    }
    await pull();
  };

  const scheduleReconnect = () => {
    if (!active) return;
    isChannelSubscribed = false;
    wasDisconnected = true;
    if (reconnectAttempts >= MAX_REALTIME_RECONNECT_ATTEMPTS) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delayMs =
      REALTIME_RECONNECT_DELAYS_MS[Math.min(reconnectAttempts, REALTIME_RECONNECT_DELAYS_MS.length - 1)];
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      if (active) connectChannel();
    }, delayMs);
  };

  const connectChannel = () => {
    if (!active) return;
    if (isGlobalRealtimeConnected || globalRealtimeActiveCount > 0) {
      if (channel) {
        const oldChannel = channel;
        channel = null;
        try {
          void client.removeChannel(oldChannel);
        } catch {}
      }
      return;
    }
    if (channel) {
      const oldChannel = channel;
      channel = null;
      try {
        void client.removeChannel(oldChannel);
      } catch {}
    }

    const channelName = `sigre_doc_${table}_${docId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)}_${Math.random().toString(36).slice(2, 6)}`;
    channel = client
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `id=eq.${docId}` },
        (payload: any) => {
          if (!active) return;
          const eventType = String(payload?.eventType || '').toUpperCase();
          if ((eventType === 'INSERT' || eventType === 'UPDATE') && payload?.new) {
            const item = extractSupabaseRecord<T>(payload.new);
            if (item) {
              persistDocSnapshot(item);
              onUpdate(item);
            }
          }
        }
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          isChannelSubscribed = true;
          reconnectAttempts = 0;
          if (wasDisconnected) {
            wasDisconnected = false;
            void pull();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          scheduleReconnect();
        }
      });
  };

  const unsubDeltaBus = subscribeTableDeltaBus(table, (delta) => {
    if (!active) return;
    const deltaId = String(delta.row?.id || delta.oldRow?.id || '').trim();
    if (deltaId !== docId) return;
    if ((delta.eventType === 'INSERT' || delta.eventType === 'UPDATE' || delta.eventType === 'UPSERT') && delta.row) {
      persistDocSnapshot(delta.row as T);
      onUpdate(delta.row as T);
    }
  });

  const reuseGlobalChannel = globalRealtimeActiveCount > 0 || isGlobalRealtimeConnected;
  void bootstrapSingleDoc();
  if (!reuseGlobalChannel) {
    connectChannel();
  }
  const stopPolling = attachVisibilityFallbackPolling(
    pull,
    () => active,
    SUPABASE_FALLBACK_POLL_MS,
    () => !isChannelSubscribed && !isGlobalRealtimeConnected
  );

  const onBrowserOnline = () => {
    if (!active) return;
    wasDisconnected = true;
    reconnectAttempts = 0;
    if (!reuseGlobalChannel && globalRealtimeActiveCount === 0 && !isGlobalRealtimeConnected) {
      connectChannel();
    } else if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      void pull();
    }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', onBrowserOnline);
    window.addEventListener('sigre-network-reconnected', onBrowserOnline);
  }

  return () => {
    active = false;
    unsubDeltaBus();
    if (reconnectTimer) clearTimeout(reconnectTimer);
    stopPolling();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('sigre-network-reconnected', onBrowserOnline);
    }
    if (channel) {
      const currentChannel = channel;
      channel = null;
      try {
        void client.removeChannel(currentChannel);
      } catch {}
    }
  };
}

const UNAVAILABLE_RPCS_STORAGE_KEY = 'sigre_unavailable_rpcs_v1';
const UNAVAILABLE_RPC_TTL_MS = 24 * 60 * 60_000; // 24h
const unavailableRpcsMemory = new Map<string, number>();

function isRpcMissingError(error: any): boolean {
  const msg = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '');
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist') ||
    msg.includes('404')
  );
}

export function isRpcMarkedUnavailable(rpcName: string): boolean {
  const now = Date.now();
  const memExp = unavailableRpcsMemory.get(rpcName);
  if (typeof memExp === 'number' && memExp > now) return true;
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(UNAVAILABLE_RPCS_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Record<string, number>;
    const exp = Number(parsed?.[rpcName] || 0);
    if (exp > now) {
      unavailableRpcsMemory.set(rpcName, exp);
      return true;
    }
  } catch {}
  return false;
}

export function markRpcUnavailable(rpcName: string): void {
  const exp = Date.now() + UNAVAILABLE_RPC_TTL_MS;
  unavailableRpcsMemory.set(rpcName, exp);
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(UNAVAILABLE_RPCS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    parsed[rpcName] = exp;
    localStorage.setItem(UNAVAILABLE_RPCS_STORAGE_KEY, JSON.stringify(parsed));
  } catch {}
}

export async function supabaseIncrementDashboardStats(deltas: Record<string, number>): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldUseServerSupabaseRelay();
  if ((!client && !relayMode) || TRIGGER_SCHEMA_MISMATCH_TABLES.has('stats')) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  try {
    const cleanDeltas: Record<string, number> = {};
    for (const [k, v] of Object.entries(deltas)) {
      if (typeof v === 'number' && v !== 0) {
        cleanDeltas[k] = v;
      }
    }
    if (Object.keys(cleanDeltas).length === 0) return;

    let shouldFallback = isRpcMarkedUnavailable('sigre_increment_dashboard_stats');
    if (!shouldFallback) {
      const { error } = await executeSupabaseRpc('sigre_increment_dashboard_stats', { deltas: cleanDeltas });
      if (error) {
        if (isUpdatedAtMsTriggerError(error)) {
          TRIGGER_SCHEMA_MISMATCH_TABLES.add('stats');
          return;
        }
        if (isRpcMissingError(error)) {
          markRpcUnavailable('sigre_increment_dashboard_stats');
          shouldFallback = true;
        } else {
          return;
        }
      }
    }

    if (shouldFallback) {
      const current = (await supabaseGetDoc<Record<string, any>>('stats', 'dashboard')) || {};
      const next: Record<string, any> = { ...current, updatedAt: new Date().toISOString() };
      for (const [k, v] of Object.entries(cleanDeltas)) {
        next[k] = Math.max(0, Number(next[k] || 0) + v);
      }
      await supabaseSetDoc('stats', 'dashboard', next, true);
    }
  } catch {
    // Non-fatal stats update
  }
}

export interface SigreBadgeCounts {
  escolas: number;
  directores: number;
  professores: number;
  alunos: number;
  homologacoes_pendentes: number;
  servicos_pendentes: number;
}

const BADGE_COUNT_TABLES = new Set([
  'schools',
  'directors',
  'teachers',
  'students',
  'applications',
  'quick_requests',
  'homologacoes',
]);

let cachedBadgeCounts: { value: SigreBadgeCounts; expiresAt: number } | null = null;
let inFlightBadgeCounts: Promise<SigreBadgeCounts | null> | null = null;

export function invalidateBadgeCountsCache(): void {
  cachedBadgeCounts = null;
}

export async function supabaseFetchBadgeCounts(force: boolean = false): Promise<SigreBadgeCounts | null> {
  if (isRpcMarkedUnavailable('get_sigre_badge_counts') || isBrowserOffline()) return null;
  if (isReadBackedOff('rpc::get_sigre_badge_counts')) return null;
  if (!force && cachedBadgeCounts && cachedBadgeCounts.expiresAt > Date.now()) {
    return cachedBadgeCounts.value;
  }
  if (inFlightBadgeCounts) return inFlightBadgeCounts;
  const client = getSupabaseClient();
  if (!client && !shouldUseServerSupabaseRelay() && !isExpressApiAvailable()) return null;

  inFlightBadgeCounts = (async () => {
    try {
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const { data, error } = await executeSupabaseRpc<any>('get_sigre_badge_counts');
      if (error) {
        if (isRpcMissingError(error)) {
          markRpcUnavailable('get_sigre_badge_counts');
        } else {
          markReadBackoff('rpc::get_sigre_badge_counts', error);
        }
        return null;
      }
      readErrorBackoffUntil.delete('rpc::get_sigre_badge_counts');
      if (!data || typeof data !== 'object') return null;
      const counts: SigreBadgeCounts = {
        escolas: Number((data as any).escolas || 0),
        directores: Number((data as any).directores || 0),
        professores: Number((data as any).professores || 0),
        alunos: Number((data as any).alunos || 0),
        homologacoes_pendentes: Number((data as any).homologacoes_pendentes || 0),
        servicos_pendentes: Number((data as any).servicos_pendentes || 0),
      };
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      trackSupabaseQuery('rpc:get_sigre_badge_counts', elapsed, 256);
      cachedBadgeCounts = { value: counts, expiresAt: Date.now() + 300_000 };
      return counts;
    } catch (err) {
      markReadBackoff('rpc::get_sigre_badge_counts', err);
      return null;
    } finally {
      inFlightBadgeCounts = null;
    }
  })();

  return inFlightBadgeCounts;
}

export async function supabaseLookupByEmail(
  table: string,
  emailCols: string[],
  cleanEmail: string
): Promise<any[]> {
  const client = getSupabaseClient();
  const { useRelay } = await ensureAuthenticatedSessionOrRelay(2500);
  if (!hasActiveSupabaseAuthSession()) return [];
  const safeEmail = String(cleanEmail || '')
    .trim()
    .replace(/[,()"'\\;]/g, '');
  if ((!client && !useRelay && !shouldUseServerSupabaseRelay()) || !safeEmail || !safeEmail.includes('@')) return [];
  const safeCols = emailCols.map((c) => c.replace(/[^a-zA-Z0-9_]/g, '')).filter(Boolean);
  if (safeCols.length === 0) return [];

  const cached = getCachedEmailLookup(table, safeEmail);
  if (cached) return cached;

  const dedupeKey = `email::${table}::${safeEmail.toLowerCase()}::${safeCols.join(',')}`;
  return dedupeInFlight(dedupeKey, async () => {
    try {
      const lookupViaRelay = async (): Promise<any[]> => {
        const res = await callSupabaseRelay<{ ok: boolean; data?: any[] }>('/api/supabase/query', {
          method: 'POST',
          body: { op: 'lookup_email', table, emailCols: safeCols, email: safeEmail },
        });
        if (!res?.ok || !Array.isArray(res.data)) return [];
        const rows = res.data.map((r) => extractSupabaseRecord(r)).filter(Boolean);
        setCachedEmailLookup(table, safeEmail, rows);
        return rows;
      };

      if (useRelay || shouldUseServerSupabaseRelay() || !client) {
        return await lookupViaRelay();
      }
      const collected = new Map<string, any>();
      const pushRows = (rawRows: any[] | null | undefined) => {
        if (!Array.isArray(rawRows)) return;
        for (const r of rawRows) {
          const rec = extractSupabaseRecord(r);
          if (!rec) continue;
          const rid = String(rec.id || r?.id || `row_${collected.size}`);
          if (!collected.has(rid)) collected.set(rid, rec);
        }
      };

      const orExpr = safeCols.map((col) => `${col}.ilike.${safeEmail}`).join(',');
      const { data, error } = await withSupabaseWriteTimeout(
        client.from(table).select('id, data, updated_at').or(orExpr).limit(10),
        SUPABASE_READ_TIMEOUT_MS
      );
      if (error && (await tryRecoverRelayForAuthError(error))) {
        return await lookupViaRelay();
      }
      if (!error && Array.isArray(data)) {
        pushRows(data);
      } else if (error && safeCols.length > 1 && safeCols.includes('email')) {
        // Coluna opcional (ex.: email_pessoal) pode não existir neste esquema — tentar coluna email isolada
        const singleRes = await withSupabaseWriteTimeout(
          client.from(table).select('id, data, updated_at').ilike('email', safeEmail).limit(10),
          SUPABASE_READ_TIMEOUT_MS
        ).catch(() => ({ data: null, error: null }));
        if (!singleRes.error && Array.isArray(singleRes.data)) {
          pushRows(singleRes.data);
        }
      }

      // Fallback JSONB: se o e-mail estiver apenas dentro de data->>'email' (coluna email vazia/nula)
      if (collected.size === 0) {
        const jsonbFilters = [`data->>email.ilike.${safeEmail}`];
        if (safeCols.includes('email_pessoal')) {
          jsonbFilters.push(`data->>emailPessoal.ilike.${safeEmail}`);
          jsonbFilters.push(`data->>email_pessoal.ilike.${safeEmail}`);
        }
        const jsonbRes = await withSupabaseWriteTimeout(
          client.from(table).select('id, data, updated_at').or(jsonbFilters.join(',')).limit(10),
          SUPABASE_READ_TIMEOUT_MS
        ).catch(() => ({ data: null, error: null }));
        if (!jsonbRes.error && Array.isArray(jsonbRes.data)) {
          pushRows(jsonbRes.data);
        }
      }

      const rows = Array.from(collected.values());
      if (rows.length > 0 || !error) {
        setCachedEmailLookup(table, safeEmail, rows);
      }
      return rows;
    } catch {
      return [];
    }
  });
}

/**
 * Consulta pública mínima de escolas (sem PII) via RPC sigre_public_list_schools_for_signup
 * para o ecrã de registo quando ainda não existe JWT autenticado.
 */
export async function supabaseFetchPublicSchoolsForSignup<T = Record<string, any>>(): Promise<T[]> {
  if (isRpcMarkedUnavailable('sigre_public_list_schools_for_signup') || isBrowserOffline()) return [];
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data, error } = await withSupabaseWriteTimeout(
        client.rpc('sigre_public_list_schools_for_signup'),
        SUPABASE_READ_TIMEOUT_MS
      );
      if (!error && Array.isArray(data) && data.length > 0) {
        return data
          .filter((row: any) => row && row.id && row.name)
          .map((row: any) => ({
            id: String(row.id),
            name: String(row.name),
            municipality: row.municipality ? String(row.municipality) : 'Quêssua',
            codigoSige: row.codigo_sige ? String(row.codigo_sige) : undefined,
            status: 'ativa',
          })) as T[];
      }
      if (error && isRpcMissingError(error)) {
        markRpcUnavailable('sigre_public_list_schools_for_signup');
      }
    } catch {
      // fall through to Express public schools endpoint if available
    }
  }
  if (isExpressApiAvailable()) {
    try {
      const res = await fetch(resolveApiUrl('/api/supabase/public-schools'), {
        method: 'GET',
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.ok && Array.isArray(json.schools)) {
          return json.schools as T[];
        }
      }
    } catch {}
  }
  return [];
}

export interface SigreRealtimeChangePayload {
  table: string;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE' | string;
  row?: any;
  oldRow?: any;
}

export interface SigreGlobalRealtimeOptions {
  onStatusChange?: (status: 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED' | string) => void;
  onReconnect?: () => void;
  onBackgroundPoll?: () => void;
  pollIntervalMs?: number;
}

/**
 * Subscrição global única do Supabase Realtime (`sigre-sync`) para todas as
 * tabelas do schema `public`, com monitorização de estado (SUBSCRIBED, CHANNEL_ERROR,
 * TIMED_OUT, CLOSED), reconexão automática + refetch imediato após queda em redes móveis,
 * e fallback silencioso a cada 20s enquanto o separador estiver visível.
 */
export function subscribeSigreGlobalRealtime(
  onChange: (payload: SigreRealtimeChangePayload) => void,
  options?: SigreGlobalRealtimeOptions
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  let active = true;
  globalRealtimeActiveCount += 1;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let wasDisconnected = false;
  let isChannelConnected = false;
  let channel: ReturnType<typeof client.channel> | null = null;

  const dispatchIncomingDelta = (rawDelta: SigreRealtimeChangePayload) => {
    if (!active || !rawDelta?.table) return;
    const resolvedTable = resolveSupabaseTable(rawDelta.table);
    if (GLOBAL_REALTIME_IGNORED_TABLES.has(resolvedTable)) return;
    if (isDuplicateRealtimeDelta(rawDelta)) return;

    const table = resolvedTable;
    const eventType = String(rawDelta.eventType || '').toUpperCase();
    const affectedId = String(rawDelta.row?.id || rawDelta.oldRow?.id || '');
    if (!affectedId || !wasEntityRecentlyCloudSynced(table, affectedId)) {
      if (eventType === 'DELETE' && affectedId) {
        deleteSwrRecord(table, affectedId);
      } else if ((eventType === 'INSERT' || eventType === 'UPDATE' || eventType === 'UPSERT') && rawDelta.row && affectedId) {
        upsertSwrRecord(table, rawDelta.row);
      } else {
        notifySyncReceiptRealtimeEvent(table, { appliedLocally: false });
      }
      if (BADGE_COUNT_TABLES.has(table)) {
        invalidateBadgeCountsCache();
      }
    }

    const normalized: SigreRealtimeChangePayload = {
      ...rawDelta,
      table,
      eventType: eventType === 'UPSERT' ? 'UPDATE' : eventType,
    };
    notifyTableDeltaListeners(normalized);
    onChange(normalized);
  };

  const scheduleReconnect = () => {
    if (!active) return;
    wasDisconnected = true;
    isChannelConnected = false;
    isGlobalRealtimeConnected = false;
    activeBroadcastChannelSender = null;
    if (reconnectAttempts >= MAX_REALTIME_RECONNECT_ATTEMPTS) return;
    if (retryTimer) clearTimeout(retryTimer);
    const delayMs =
      REALTIME_RECONNECT_DELAYS_MS[Math.min(reconnectAttempts, REALTIME_RECONNECT_DELAYS_MS.length - 1)];
    reconnectAttempts += 1;
    retryTimer = setTimeout(() => {
      if (active) connect();
    }, delayMs);
  };

  const connect = () => {
    if (!active) return;
    if (channel) {
      const oldChannel = channel;
      channel = null;
      activeBroadcastChannelSender = null;
      try {
        void client.removeChannel(oldChannel);
      } catch {}
    }

    const nextChannel = client
      .channel('sigre-sync', { config: { broadcast: { self: false } } })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public' },
        (payload: any) => {
          if (!active) return;
          const table = String(payload?.table || '');
          const eventType = String(payload?.eventType || '').toUpperCase();
          if (!table || GLOBAL_REALTIME_IGNORED_TABLES.has(resolveSupabaseTable(table))) return;
          const newRecord = payload?.new ? extractSupabaseRecord(payload.new) : undefined;
          const oldRecord = payload?.old
            ? {
                ...(extractSupabaseRecord(payload.old) || {}),
                id: payload.old.id ?? payload.old?.data?.id,
              }
            : undefined;
          dispatchIncomingDelta({
            table,
            eventType,
            row: newRecord,
            oldRow: oldRecord,
          });
        }
      )
      .on(
        'broadcast',
        { event: 'sigre_delta' },
        (envelope: any) => {
          if (!active) return;
          const delta = envelope?.payload as SigreRealtimeChangePayload | undefined;
          if (delta?.table) {
            dispatchIncomingDelta(delta);
          }
        }
      )
      .subscribe((status) => {
        if (!active) return;
        options?.onStatusChange?.(status);
        if (status === 'SUBSCRIBED') {
          reconnectAttempts = 0;
          isChannelConnected = true;
          isGlobalRealtimeConnected = true;
          activeBroadcastChannelSender = (deltaPayload) => {
            try {
              void nextChannel.send({
                type: 'broadcast',
                event: 'sigre_delta',
                payload: deltaPayload,
              });
            } catch {}
          };
          if (wasDisconnected) {
            wasDisconnected = false;
            options?.onReconnect?.();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          isChannelConnected = false;
          isGlobalRealtimeConnected = false;
          scheduleReconnect();
        }
      });

    channel = nextChannel;
  };

  connect();

  const unsubLocalBroadcast = subscribeSigreBroadcast((ev) => {
    if (!active) return;
    if (ev?.data?.type === 'SIGRE_REALTIME_DELTA' && ev.data?.payload?.table) {
      dispatchIncomingDelta(ev.data.payload);
    }
  });

  const stopPolling = options?.onBackgroundPoll
    ? attachVisibilityFallbackPolling(
        async () => {
          options.onBackgroundPoll?.();
        },
        () => active,
        options.pollIntervalMs ?? SUPABASE_FALLBACK_POLL_MS,
        () => !isChannelConnected
      )
    : null;

  const onBrowserOnline = () => {
    if (!active) return;
    wasDisconnected = true;
    isChannelConnected = false;
    isGlobalRealtimeConnected = false;
    reconnectAttempts = 0;
    connect();
    options?.onReconnect?.();
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', onBrowserOnline);
    window.addEventListener('sigre-network-reconnected', onBrowserOnline);
  }

  return () => {
    active = false;
    globalRealtimeActiveCount = Math.max(0, globalRealtimeActiveCount - 1);
    if (globalRealtimeActiveCount === 0) {
      isGlobalRealtimeConnected = false;
    }
    activeBroadcastChannelSender = null;
    unsubLocalBroadcast();
    if (retryTimer) clearTimeout(retryTimer);
    if (stopPolling) stopPolling();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('sigre-network-reconnected', onBrowserOnline);
    }
    if (channel) {
      const current = channel;
      channel = null;
      try {
        void client.removeChannel(current);
      } catch {}
    }
  };
}

/**
 * Revalida os dados frescos do Supabase sempre que o utilizador volta ao separador
 * do navegador (`visibilitychange` / `focus` / `online`).
 */
export function attachWindowFocusRevalidation(
  onRevalidate: () => void,
  minIntervalMs: number = 8_000,
  debounceMs: number = 200
): () => void {
  if (typeof window === 'undefined' && typeof document === 'undefined') {
    return () => {};
  }

  let lastRunAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const trigger = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastRunAt < minIntervalMs) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      lastRunAt = Date.now();
      onRevalidate();
    }, Math.max(100, debounceMs));
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('focus', trigger);
    window.addEventListener('online', trigger);
    window.addEventListener('sigre-network-reconnected', trigger);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', trigger);
  }

  return () => {
    if (timer) clearTimeout(timer);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('focus', trigger);
      window.removeEventListener('online', trigger);
      window.removeEventListener('sigre-network-reconnected', trigger);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', trigger);
    }
  };
}

const MIN_KEEP_ALIVE_COOLDOWN_MS = 10 * 60_000; // 10 minutos mínimos entre aquecimentos sob demanda
let lastKeepAliveWarmAt = 0;

/**
 * Aquecimento leve sob demanda da ligação TCP/TLS com o Supabase (cooldown >= 10 min).
 * Sem pings periódicos em setInterval e sem force em focus/visibilitychange, protegendo Egress e Log Ingestion.
 */
export function startSupabaseKeepAlive(intervalMs: number = MIN_KEEP_ALIVE_COOLDOWN_MS): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};

  let active = true;
  const cooldownMs = Math.max(MIN_KEEP_ALIVE_COOLDOWN_MS, intervalMs);

  const warmRestConnection = async () => {
    if (!active || isGlobalRealtimeConnected) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const currentClient = getSupabaseClient();
    if (!currentClient) return;
    const now = Date.now();
    if (lastKeepAliveWarmAt > 0 && now - lastKeepAliveWarmAt < cooldownMs) return;
    lastKeepAliveWarmAt = now;
    try {
      await currentClient.from('stats').select('id', { count: 'estimated', head: true }).limit(1);
    } catch {
      // Best-effort on-demand warm-up
    }
  };

  // Apenas aquecimento sob demanda ao recuperar rede ou hidratar cliente (respeitando cooldown >= 10 min)
  const onOnline = () => {
    if (!active) return;
    void warmRestConnection();
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('sigre-network-reconnected', onOnline);
  window.addEventListener('sigre-supabase-ready', onOnline);

  return () => {
    active = false;
    window.removeEventListener('online', onOnline);
    window.removeEventListener('sigre-network-reconnected', onOnline);
    window.removeEventListener('sigre-supabase-ready', onOnline);
  };
}

const OFFLINE_RESCUE_DONE_KEY = 'sigre_offline_rescue_v1_done';

const LEGACY_LOCAL_RESCUE_MAP: Array<{ table: string; keys: string[] }> = [
  { table: 'schools', keys: ['ucore_admin_schools'] },
  { table: 'directors', keys: ['ucore_admin_directors'] },
  { table: 'dme_staff', keys: ['ucore_dme_staff_list'] },
  { table: 'staff', keys: ['ucore_registered_staff_v1'] },
  {
    table: 'teachers',
    keys: ['ucore_admin_teachers', 'ucore_registered_teachers_v2', 'ucore_director_teachers_v1'],
  },
  {
    table: 'students',
    keys: ['ucore_admin_students', 'ucore_registered_students_v2', 'ucore_director_students'],
  },
  { table: 'users', keys: ['ucore_registered_users'] },
  { table: 'applications', keys: ['ucore_pending_applications'] },
  {
    table: 'quick_requests',
    keys: ['sigre_quick_services_local_cache', 'ucore_quick_service_requests_v1'],
  },
  { table: 'efectividade', keys: ['sigre_cadastramento_efectividade_v2'] },
  { table: 'declaracao_servico', keys: ['sigre_declaracao_servico_v1'] },
  { table: 'guias_ferias', keys: ['sigre_guias_ferias_records_v1'] },
  { table: 'guias_colocacao', keys: ['sigre_guias_colocacao_records_v1'] },
  { table: 'fichas_avaliacao', keys: ['sigre_fichas_avaliacao_records_v1'] },
  { table: 'cadastro_docente', keys: ['cadastro-docente-registos'] },
  { table: 'grades', keys: ['sigre_teacher_mini_pautas_v5_blank'] },
  { table: 'rooms', keys: ['ucore_director_rooms'] },
  { table: 'classes', keys: ['ucore_director_classes'] },
];

const LEGACY_PENDING_QUEUE_KEYS = [
  'sigre_offline_queue',
  'sigre_pending_sync_queue',
  'sigre_pending_firestore_sync',
  'sigre_pending_mutations_v1',
  'ucore_offline_queue',
  'ucore_pending_sync_v1',
];

function readLocalRecordsArray(storageKey: string): Array<{ id: string; data: Record<string, any> }> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list: any[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? Object.entries(parsed).map(([k, v]) =>
            v && typeof v === 'object' ? { id: (v as any).id || k, ...(v as any) } : null
          ).filter(Boolean)
        : [];
    const out: Array<{ id: string; data: Record<string, any> }> = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rawId = typeof item.id === 'string' ? item.id.trim() : '';
      if (!rawId || rawId.length > 200) continue;
      out.push({ id: rawId, data: { ...item, id: rawId } });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Rotina única de resgate: ao abrir o site pela primeira vez após a unificação,
 * envia para o Supabase quaisquer registos locais antigos que ainda não existam
 * no servidor (`.upsert(..., { onConflict: 'id' })`) e limpa filas offline antigas.
 */
export async function rescuePendingOfflineQueueToSupabase(): Promise<{
  ran: boolean;
  rescuedCount: number;
  tables: Record<string, number>;
}> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ran: false, rescuedCount: 0, tables: {} };
  }
  // Sempre tenta drenar a fila persistente sigre_pending_outbox ao arrancar
  void flushSigrePendingOutbox();
  if (localStorage.getItem(OFFLINE_RESCUE_DONE_KEY) === '1') {
    return { ran: false, rescuedCount: 0, tables: {} };
  }
  const hasAnyLegacyQueue = LEGACY_PENDING_QUEUE_KEYS.some((k) => {
    try {
      const raw = localStorage.getItem(k);
      return Boolean(raw && raw.trim() && raw.trim() !== '[]');
    } catch {
      return false;
    }
  });
  if (!hasAnyLegacyQueue) {
    // Sem filas offline legadas pendentes — não dispara 18 consultas de arranque ao Supabase
    try {
      localStorage.setItem(OFFLINE_RESCUE_DONE_KEY, '1');
    } catch {}
    return { ran: false, rescuedCount: 0, tables: {} };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { ran: false, rescuedCount: 0, tables: {} };
  }

  let rescuedCount = 0;
  const tables: Record<string, number> = {};
  let hadFatalError = false;

  try {
    // 1. Verificar filas offline antigas genéricas
    for (const qKey of LEGACY_PENDING_QUEUE_KEYS) {
      try {
        const raw = localStorage.getItem(qKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const grouped = new Map<string, Array<{ id: string; data: Record<string, any> }>>();
          for (const entry of parsed) {
            const col = String(entry?.table || entry?.collection || '').trim();
            const docId = String(entry?.id || entry?.docId || entry?.data?.id || '').trim();
            const dataObj = entry?.data && typeof entry.data === 'object' ? entry.data : entry;
            if (!col || !docId || !COLLECTION_TO_TABLE[col]) continue;
            const targetTable = resolveSupabaseTable(col);
            const list = grouped.get(targetTable) || [];
            list.push({ id: docId, data: { ...dataObj, id: docId } });
            grouped.set(targetTable, list);
          }
          for (const [targetTable, entries] of grouped.entries()) {
            const existingRows = await fetchAllRows<{ id: string }>(targetTable, { select: 'id' });
            const existingIds = new Set(existingRows.map((r) => r.id));
            const missing = entries.filter((e) => !existingIds.has(e.id));
            if (missing.length > 0) {
              const res = await supabaseBatchUpsertDetailed(targetTable, missing, {
                batchSize: 100,
                syncMeta: { syncSource: 'local', pendingFirestoreSync: false },
                confirmCount: false,
              });
              rescuedCount += res.upsertedCount;
              tables[targetTable] = (tables[targetTable] || 0) + res.upsertedCount;
              if (res.failedBatches > 0) hadFatalError = true;
            }
          }
        }
        localStorage.removeItem(qKey);
      } catch {
        // Ignore malformed legacy queue
      }
    }

    // 2. Resgatar em paralelo apenas registos locais ausentes no Supabase (Promise.all)
    await Promise.all(
      LEGACY_LOCAL_RESCUE_MAP.map(async (mapping) => {
        const localMap = new Map<string, { id: string; data: Record<string, any> }>();
        for (const key of mapping.keys) {
          for (const item of readLocalRecordsArray(key)) {
            if (!localMap.has(item.id)) {
              localMap.set(item.id, item);
            }
          }
        }
        if (localMap.size === 0) return;

        const existingRows = await fetchAllRows<{ id: string }>(mapping.table, { select: 'id' });
        const existingIds = new Set(existingRows.map((r) => r.id));
        const missing: Array<{ id: string; data: Record<string, any> }> = [];
        for (const entry of localMap.values()) {
          if (!existingIds.has(entry.id)) {
            missing.push(entry);
          }
        }

        if (missing.length > 0) {
          const res = await supabaseBatchUpsertDetailed(mapping.table, missing, {
            batchSize: 100,
            syncMeta: { syncSource: 'local', pendingFirestoreSync: false },
            confirmCount: false,
          });
          rescuedCount += res.upsertedCount;
          tables[mapping.table] = (tables[mapping.table] || 0) + res.upsertedCount;
          if (res.failedBatches > 0) hadFatalError = true;
        }
      })
    );

    if (!hadFatalError) {
      localStorage.setItem(OFFLINE_RESCUE_DONE_KEY, '1');
    }
  } catch (err) {
    console.warn('[Supabase] Resgate offline interrompido:', err);
  }

  return { ran: true, rescuedCount, tables };
}

// ============================================================================
// LOCAL-FIRST / WRITE-BEHIND INTEGRATION (Lote C)
// - Non-official editable drafts can coalesce via `supabaseStageDirtyEdit`
// - Official acts always bypass dirty_buffer and execute immediately with idempotencyKey
// ============================================================================
registerDirtyFlushExecutor(async (table, docId, payload) => {
  const res = await supabaseSetDocDetailed(table, docId, payload, true);
  return {
    ok: res.ok,
    data: res.data,
    error: res.error,
    noOp: res.noOp,
    queued: res.queued,
    offline: res.offline,
  };
});

export function supabaseStageDirtyEdit(options: {
  colName: string;
  docId: string;
  payload: Record<string, any>;
  baseSnapshot?: Record<string, any> | null;
  debounceMs?: number;
  maxWaitMs?: number;
}) {
  const table = resolveSupabaseTable(options.colName);
  const cleanId = sanitizeCleanDocId(options.docId);
  return stageDirtyEdit({
    table,
    docId: cleanId,
    payload: options.payload,
    baseSnapshot: options.baseSnapshot,
    debounceMs: options.debounceMs,
    maxWaitMs: options.maxWaitMs,
  });
}

export { flushAllDirtyEdits };

