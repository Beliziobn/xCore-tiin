import { getSupabaseClient, isSupabaseConfigured } from '../supabase';
import { sanitizeOversizedBase64InRecord, stripHeavyFieldsForList } from './imageCompressor';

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
  rag_documents: 'rag_documents',
  meetings: 'meetings',
  meeting_participants: 'meeting_participants',
  meeting_signals: 'meeting_signals',
  meeting_chat: 'meeting_chat',
  system_health: 'system_health',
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

function sanitizeJsonValue(val: any): any {
  if (val === undefined) return null;
  if (val === null || typeof val !== 'object' || val instanceof Date) return val;
  if (Array.isArray(val)) return val.filter((v) => v !== undefined).map(sanitizeJsonValue);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (v !== undefined) out[k] = sanitizeJsonValue(v);
  }
  return out;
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
  const updatedAtIso = toIsoSafe(rawData.updatedAt || rawData.updated_at || rawData._updatedAt || rawData.updated_at_ms);
  const updatedAtMs = toMsSafe(rawData._updatedAt || rawData.updated_at_ms || updatedAtIso);
  const cleanData = sanitizeOversizedBase64InRecord(
    sanitizeJsonValue({
      ...rawData,
      id: rawData.id || id,
      updatedAt: updatedAtIso,
      _updatedAt: updatedAtMs,
    })
  );

  const row: Record<string, any> = {
    id,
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
    row.numero_documento = cleanData.numeroDocumento ? String(cleanData.numeroDocumento).trim().toUpperCase() : null;
    row.bi = cleanData.bi ? String(cleanData.bi).trim().toUpperCase() : null;
    row.turma = cleanData.turma || null;
    row.classe = cleanData.classe || cleanData.gradeClass || null;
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
  } else if (table === 'turmas') {
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.classe_id = cleanData.classeId || null;
    row.classe = cleanData.classe || cleanData.gradeClass || null;
    row.periodo_id = cleanData.periodoId || null;
    row.periodo = cleanData.periodo || cleanData.shift || null;
    row.nome = cleanData.nome || cleanData.name || cleanData.turma || null;
    row.sala = cleanData.sala || cleanData.roomName || null;
    row.teacher_id = cleanData.teacherId || null;
    row.teacher_name = cleanData.teacherName || null;
    row.capacidade = typeof cleanData.capacidade === 'number' ? Math.round(cleanData.capacidade) : null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.academicYear || null;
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
    row.school_id = cleanData.schoolId || null;
    row.school_name = cleanData.schoolName || null;
    row.turma_id = cleanData.turmaId || null;
    row.turma = cleanData.turma || cleanData.turmaName || null;
    row.classe = cleanData.classe || null;
    row.periodo = cleanData.periodo || null;
    row.disciplina = cleanData.disciplina || cleanData.subject || null;
    row.trimestre = cleanData.trimestre || null;
    row.teacher_id = cleanData.teacherId || null;
    row.teacher_name = cleanData.teacherName || null;
    row.ano_lectivo = cleanData.anoLectivo || cleanData.academicYear || null;
    row.status = cleanData.status || 'em_preenchimento';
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
    row.actor = String(cleanData.actor || 'beliziodos20@gmail.com').slice(0, 180);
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
    if ('schoolId' in cleanData) row.school_id = cleanData.schoolId || null;
    if ('schoolName' in cleanData) row.school_name = cleanData.schoolName || null;
    if ('teacherId' in cleanData) row.teacher_id = cleanData.teacherId || null;
    if ('studentId' in cleanData) row.student_id = cleanData.studentId || null;
    if ('turmaId' in cleanData) row.turma_id = cleanData.turmaId || null;
    if ('status' in cleanData) row.status = cleanData.status || null;
    if ('bi' in cleanData) row.bi = cleanData.bi || null;
    if ('roomId' in cleanData) row.room_id = cleanData.roomId || null;
    if ('senderId' in cleanData) row.sender_id = cleanData.senderId || null;
    row.updated_at = updatedAtIso;
    row.updated_at_ms = updatedAtMs;
  }

  // Sincronização bidirecional estrita: garantir que o JSONB `data` espelha sempre
  // os valores normalizados gravados nas colunas tipadas do Postgres.
  const syncedData: Record<string, any> = { ...cleanData, id: cleanData.id || id };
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

  return row;
}

export function extractSupabaseRecord<T = any>(row: any): T | null {
  if (!row) return null;
  if (row.data && typeof row.data === 'object') {
    const base: Record<string, any> = { ...row.data };
    // Sincronizar colunas tipadas do Postgres de volta no objeto JS para que
    // edições diretas nas colunas nunca fiquem invisíveis na UI.
    base.id = base.id || row.id;
    if (row.status != null && (base.status == null || base.status === '')) base.status = row.status;
    if (row.email != null && !base.email) base.email = row.email;
    if (row.school_id != null && !base.schoolId) base.schoolId = row.school_id;
    if (row.escola_id != null && !base.escolaId) base.escolaId = row.escola_id;
    if (row.school_name != null && !base.schoolName) base.schoolName = row.school_name;
    if (row.nome_escola != null && !base.nomeEscola) base.nomeEscola = row.nome_escola;
    if (row.escola != null && !base.escola) base.escola = row.escola;
    if (row.teacher_id != null && !base.teacherId) base.teacherId = row.teacher_id;
    if (row.student_id != null && !base.studentId) base.studentId = row.student_id;
    if (row.turma_id != null && !base.turmaId) base.turmaId = row.turma_id;
    if (row.turma != null && !base.turma) base.turma = row.turma;
    if (row.classe != null && !base.classe) base.classe = row.classe;
    if (row.periodo != null && !base.periodo) base.periodo = row.periodo;
    if (row.disciplina != null && !base.disciplina) base.disciplina = row.disciplina;
    if (row.trimestre != null && !base.trimestre) base.trimestre = row.trimestre;
    if (row.mac != null && base.mac == null) base.mac = Number(row.mac);
    if (row.npt != null && base.npt == null) base.npt = Number(row.npt);
    if (row.mt != null && base.mt == null) base.mt = Number(row.mt);
    if (row.mfd != null && base.mfd == null) base.mfd = Number(row.mfd);
    if (row.perfil != null && !base.perfil) base.perfil = row.perfil;
    if (row.app_type != null && !base.type) base.type = row.app_type;
    if (row.updated_at != null && !base.updatedAt) base.updatedAt = row.updated_at;
    if (row.updated_at_ms != null && !base._updatedAt) base._updatedAt = Number(row.updated_at_ms);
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

function applySupabaseFilter(q: any, table: string, f: SupabaseFilter): any {
  const map = FIELD_TO_COLUMN_BY_TABLE[table];
  const col = map?.[f.field];
  if (col) {
    if (f.op === 'in' && Array.isArray(f.value)) {
      return q.in(col, f.value);
    }
    if (f.op === 'ilike') {
      return q.ilike(col, `%${String(f.value || '').trim()}%`);
    }
    if (col === 'email' || col === 'email_pessoal') {
      return q.ilike(col, String(f.value || '').trim());
    }
    return q.eq(col, f.value);
  }
  // Filter inside JSONB column via PostgREST filter syntax
  const safeField = f.field.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeField) return q;
  if (f.op === 'in' && Array.isArray(f.value)) {
    return q.in(`data->>${safeField}`, f.value.map(String));
  }
  if (f.op === 'ilike') {
    return q.ilike(`data->>${safeField}`, `%${String(f.value || '').trim()}%`);
  }
  return q.eq(`data->>${safeField}`, String(f.value ?? ''));
}

export async function supabaseGetDoc<T = any>(colName: string, docId: string): Promise<T | null> {
  const client = getSupabaseClient();
  if (!client || !docId) return null;
  const table = resolveSupabaseTable(colName);
  try {
    const { data, error } = await client.from(table).select('*').eq('id', docId).maybeSingle();
    if (error || !data) return null;
    return extractSupabaseRecord<T>(data);
  } catch {
    return null;
  }
}

export async function supabaseDocExists(colName: string, docId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !docId) return false;
  const table = resolveSupabaseTable(colName);
  try {
    const { count, error } = await client
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('id', docId);
    if (error) return false;
    return Number(count || 0) > 0;
  } catch {
    return false;
  }
}

export interface SupabaseWriteResult {
  ok: boolean;
  error?: string;
  code?: string;
}

export async function supabaseSetDocDetailed(
  colName: string,
  docId: string,
  payload: Record<string, any>,
  merge: boolean = true
): Promise<SupabaseWriteResult> {
  const client = getSupabaseClient();
  if (!client || !docId) {
    return { ok: false, error: 'Cliente Supabase não inicializado ou ID do registo inválido.' };
  }
  const table = resolveSupabaseTable(colName);
  try {
    let finalPayload = payload;
    // Gravação direta e rápida: só consulta o registo existente em patches parciais muito pequenos (<= 4 campos).
    // Gravações completas de formulários/modais vão em 1 único upsert direto por `id` (metade da latência).
    const payloadKeyCount = payload && typeof payload === 'object' ? Object.keys(payload).length : 0;
    if (merge && payloadKeyCount > 0 && payloadKeyCount <= 4) {
      const existing = await supabaseGetDoc<Record<string, any>>(colName, docId);
      if (existing) {
        finalPayload = { ...existing, ...payload };
      }
    }
    const row = buildSupabaseRow(table, docId, finalPayload);
    const { error } = await client.from(table).upsert(row, { onConflict: 'id' });
    if (error) {
      console.error(`[Supabase] Falha ao gravar em ${table}/${docId}:`, error.message, error.code || '');
      return { ok: false, error: error.message, code: error.code };
    }
    return { ok: true };
  } catch (err: any) {
    const message = err?.message || String(err) || 'Erro desconhecido ao gravar no Supabase.';
    console.error(`[Supabase] Erro ao gravar em ${table}/${docId}:`, message);
    return { ok: false, error: message, code: err?.code };
  }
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
  patch: Record<string, any>
): Promise<{ ok: boolean; data?: T | null; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !docId) {
    return { ok: false, error: 'Cliente Supabase não inicializado ou ID inválido.' };
  }
  const table = resolveSupabaseTable(colName);
  try {
    const existing = (await supabaseGetDoc<Record<string, any>>(colName, docId)) || {};
    const merged = {
      ...existing,
      ...patch,
      id: existing.id || docId,
      updatedAt: patch.updatedAt || new Date().toISOString(),
      _updatedAt: typeof patch._updatedAt === 'number' ? patch._updatedAt : Date.now(),
    };
    const row = buildSupabaseRow(table, docId, merged);
    const { data, error } = await client
      .from(table)
      .update(row)
      .eq('id', docId)
      .select('*')
      .maybeSingle();

    if (error) {
      console.warn(`[Supabase] Falha ao atualizar ${table}/${docId}:`, error.message);
      return { ok: false, error: error.message };
    }
    if (!data) {
      // Se ainda não existir, executa upsert explícito para não perder a alteração
      const { data: upserted, error: upsertErr } = await client
        .from(table)
        .upsert(row, { onConflict: 'id' })
        .select('*')
        .maybeSingle();
      if (upsertErr) {
        return { ok: false, error: upsertErr.message };
      }
      return { ok: true, data: extractSupabaseRecord<T>(upserted) };
    }
    return { ok: true, data: extractSupabaseRecord<T>(data) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao atualizar registo no Supabase.' };
  }
}

export async function supabaseDeleteConfirmed(
  colName: string,
  docId: string,
  options?: { recordTombstone?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !docId) {
    return { ok: false, error: 'Cliente Supabase não inicializado ou ID inválido.' };
  }
  const table = resolveSupabaseTable(colName);
  try {
    const { error } = await client.from(table).delete().eq('id', docId);
    if (error) {
      console.warn(`[Supabase] Falha ao remover em ${table}/${docId}:`, error.message);
      return { ok: false, error: error.message };
    }
    // Registar na tabela tombstones apenas APÓS a confirmação real do DELETE no Supabase
    if (options?.recordTombstone !== false && table !== 'tombstones') {
      const cleanId = String(docId).trim().toLowerCase().replace(/[^a-z0-9._:-]/g, '_');
      const tombKey = `${colName}::${cleanId}`;
      const tombId = `${table}__${cleanId}`.slice(0, 120);
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      try {
        await client.from('tombstones').upsert(
          buildSupabaseRow('tombstones', tombId, {
            id: tombId,
            key: tombKey,
            col: colName,
            table,
            entityId: docId,
            deletedAt: nowIso,
            updatedAt: nowIso,
            _updatedAt: nowMs,
          }),
          { onConflict: 'id' }
        );
      } catch {
        // Tombstone best-effort após DELETE confirmado no Supabase
      }
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao remover registo no Supabase.' };
  }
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
  if (!client) {
    return {
      table,
      attemptedCount: 0,
      upsertedCount: 0,
      batches: 0,
      failedBatches: 1,
      confirmedCount: null,
      errors: ['Cliente Supabase não inicializado.'],
    };
  }

  // Deduplicate by exact document ID to guarantee zero duplicate rows in conflict batch
  const deduped = new Map<string, { id: string; data: Record<string, any> }>();
  for (const entry of entries || []) {
    const cleanId = typeof entry?.id === 'string' ? entry.id.trim() : '';
    if (!cleanId) continue;
    deduped.set(cleanId, { id: cleanId, data: entry.data || {} });
  }

  const uniqueEntries = Array.from(deduped.values());
  const chunkSize = Math.min(Math.max(options?.batchSize ?? 100, 1), 100);
  const totalBatches = Math.ceil(uniqueEntries.length / chunkSize);
  let upsertedCount = 0;
  let failedBatches = 0;
  const errors: string[] = [];

  for (let i = 0; i < uniqueEntries.length; i += chunkSize) {
    const batchIndex = Math.floor(i / chunkSize) + 1;
    const chunk = uniqueEntries.slice(i, i + chunkSize);
    const rows = chunk.map((e) => buildSupabaseRow(table, e.id, e.data, options?.syncMeta));

    let batchError: string | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const { error } = await client.from(table).upsert(rows, { onConflict: 'id' });
        if (!error) {
          batchError = null;
          break;
        }
        batchError = error.message || `Falha no lote ${batchIndex}`;
        // Retry only on transient network or timeout failures
        if (attempt === 1 && /network|timeout|fetch|502|503|504/i.test(batchError)) {
          await new Promise((r) => setTimeout(r, 450));
          continue;
        }
        break;
      } catch (err: any) {
        batchError = err?.message || `Exceção no lote ${batchIndex}`;
        if (attempt === 1) {
          await new Promise((r) => setTimeout(r, 450));
          continue;
        }
      }
    }

    if (batchError) {
      failedBatches += 1;
      errors.push(`${table} lote ${batchIndex}/${totalBatches}: ${batchError}`);
      console.warn(`[Supabase] Erro batch upsert em ${table} (${batchIndex}/${totalBatches}):`, batchError);
    } else {
      upsertedCount += rows.length;
    }

    options?.onBatchProgress?.(batchIndex, totalBatches, upsertedCount);
  }

  let confirmedCount: number | null = null;
  if (options?.confirmCount !== false) {
    try {
      const { count, error } = await client.from(table).select('id', { count: 'exact', head: true });
      if (!error && typeof count === 'number') {
        confirmedCount = count;
      }
    } catch {
      confirmedCount = null;
    }
  }

  return {
    table,
    attemptedCount: uniqueEntries.length,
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
    return { ok: false, error: 'Cliente Supabase não inicializado.' };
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
  if (!client) return [];
  const table = resolveSupabaseTable(colName);
  try {
    let q = client.from(table).select('id,data').limit(500);
    if (filters && filters.length > 0) {
      for (const f of filters) {
        q = applySupabaseFilter(q, table, f);
      }
    }
    const { data, error } = await q;
    if (error || !data || data.length === 0) return [];
    const ids = data.map((r: any) => r.id).filter(Boolean);
    if (ids.length > 0) {
      await client.from(table).delete().in('id', ids);
    }
    return data.map((r: any) => ({ id: r.id, data: extractSupabaseRecord(r) }));
  } catch {
    return [];
  }
}

export async function supabaseFetchCollectionCount(
  colName: string,
  filters?: SupabaseFilter[]
): Promise<number> {
  const client = getSupabaseClient();
  if (!client) return 0;
  const table = resolveSupabaseTable(colName);
  try {
    let q = client.from(table).select('*', { count: 'exact', head: true });
    if (filters && filters.length > 0) {
      for (const f of filters) {
        q = applySupabaseFilter(q, table, f);
      }
    }
    const { count, error } = await q;
    if (error) return 0;
    return Number(count || 0);
  } catch {
    return 0;
  }
}

export async function supabaseFetchCollectionPage<T = any>(
  colName: string,
  options?: SupabasePageOptions
): Promise<SupabasePageResult<T>> {
  const client = getSupabaseClient();
  if (!client) {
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

  try {
    let q = client.from(table).select('*');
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
    const { data, error } = await q;
    if (error) {
      console.warn(`[Supabase] Erro ao listar ${table}:`, error.message);
      return { items: [], lastDoc: null, hasMore: false, ok: false, quotaExhausted: false };
    }
    const rows = Array.isArray(data) ? data : [];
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
}

export interface FetchAllRowsOptions {
  pageSize?: number;
  maxItems?: number;
  filters?: SupabaseFilter[];
  orderField?: string;
  orderDirection?: 'asc' | 'desc';
  select?: string;
}

/**
 * Busca 100% dos registos de uma tabela no Supabase em blocos paginados de 1.000
 * (.range(from, to)), contornando o limite padrão de 1.000 linhas do PostgREST.
 */
export async function fetchAllRows<T = any>(
  colNameOrTable: string,
  options?: FetchAllRowsOptions
): Promise<T[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const table = resolveSupabaseTable(colNameOrTable);
  const pageSize = Math.min(Math.max(options?.pageSize ?? 1000, 1), 1000);
  const maxItems =
    typeof options?.maxItems === 'number' && options.maxItems > 0 ? options.maxItems : Infinity;
  const selectCols = options?.select || '*';
  const orderCol = options?.orderField
    ? getOrderColumn(table, options.orderField)
    : selectCols === 'id'
      ? 'id'
      : getOrderColumn(table, undefined);
  const ascending = options?.orderField ? options.orderDirection === 'asc' : selectCols === 'id';

  const seenIds = new Set<string>();
  const allItems: T[] = [];
  let from = 0;

  try {
    while (allItems.length < maxItems) {
      const remaining = Number.isFinite(maxItems) ? maxItems - allItems.length : pageSize;
      const batchLen = Math.min(pageSize, remaining);
      const to = from + batchLen - 1;

      let q = client.from(table).select(selectCols);
      if (options?.filters && options.filters.length > 0) {
        for (const f of options.filters) {
          q = applySupabaseFilter(q, table, f);
        }
      }
      q = q.order(orderCol, { ascending });
      if (orderCol !== 'id') {
        q = q.order('id', { ascending: true });
      }
      q = q.range(from, to);

      const { data, error } = await q;
      if (error || !Array.isArray(data)) {
        if (error) {
          console.warn(`[Supabase] Falha na paginação de ${table} (${from}-${to}):`, error.message);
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
          if (parsed) allItems.push(parsed);
        }
        if (allItems.length >= maxItems) break;
      }

      if (data.length < batchLen) {
        break;
      }
      from += data.length;
    }
  } catch (err) {
    console.warn(`[Supabase] Erro ao paginar ${table}:`, err);
  }

  return allItems;
}

export async function supabaseFetchCollectionPaginated<T = any>(
  colName: string,
  options?: {
    pageSize?: number;
    maxItems?: number;
    filters?: SupabaseFilter[];
    orderField?: string;
    orderDirection?: 'asc' | 'desc';
  }
): Promise<T[]> {
  return fetchAllRows<T>(colName, {
    pageSize: Math.min(Math.max(options?.pageSize ?? 1000, 1), 1000),
    maxItems: options?.maxItems,
    filters: options?.filters,
    orderField: options?.orderField,
    orderDirection: options?.orderDirection,
  });
}

/**
 * Intervalo padrão de fallback de segurança em segundo plano (60 segundos enquanto o separador estiver visível).
 * Evita tempestades de requisições durante edição de formulários; só dispara quando necessário.
 */
export const SUPABASE_FALLBACK_POLL_MS = 60_000;

const LIGHTWEIGHT_LIST_TABLES = new Set([
  'students',
  'teachers',
  'users',
  'applications',
  'directors',
  'staff',
  'dme_staff',
]);

function matchesLocalFilters(record: any, filters?: SupabaseFilter[]): boolean {
  if (!record || !filters || filters.length === 0) return true;
  return filters.every((f) => {
    const actual = record[f.field];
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

  const safePull = () => {
    if (!isActive()) return;
    if (shouldPoll && !shouldPoll()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void pull();
  };

  timer = setInterval(safePull, intervalMs);

  const onVisibilityOrOnline = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(safePull, 2500);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', onVisibilityOrOnline);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityOrOnline);
  }

  return () => {
    if (timer) clearInterval(timer);
    if (debounceTimer) clearTimeout(debounceTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onVisibilityOrOnline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityOrOnline);
    }
  };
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
  if (!client) return () => {};
  const table = resolveSupabaseTable(colName);
  const shouldFetchAll = Boolean(options?.fetchAll) || !options?.limitCount || options.limitCount >= 500;
  const maxItems = shouldFetchAll ? undefined : Math.max(options.limitCount!, 1);

  const useLightProjection = LIGHTWEIGHT_LIST_TABLES.has(table);
  let active = true;
  let currentItems: T[] = [];
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let wasDisconnected = false;
  let isChannelSubscribed = false;
  let channel: ReturnType<typeof client.channel> | null = null;

  const normalizeForList = (item: T): T =>
    useLightProjection ? stripHeavyFieldsForList(item) : item;

  const pull = async () => {
    if (!active) return;
    try {
      const rawItems = await fetchAllRows<T>(colName, {
        maxItems,
        filters: options?.filters,
        orderField: options?.orderField,
        orderDirection: options?.orderDirection,
      });
      if (active) {
        currentItems = useLightProjection ? rawItems.map(normalizeForList) : rawItems;
        onUpdate(currentItems);
      }
    } catch (err) {
      onError?.(err);
    }
  };

  const applyRealtimeDelta = (payload: any) => {
    if (!active) return;
    const eventType = String(payload?.eventType || '').toUpperCase();
    if (eventType === 'INSERT') {
      const rawInserted = extractSupabaseRecord<T>(payload?.new);
      const inserted = rawInserted ? normalizeForList(rawInserted) : null;
      const insertedId = String((inserted as any)?.id || payload?.new?.id || '');
      if (!inserted || !insertedId) return;
      if (!matchesLocalFilters(inserted, options?.filters)) return;
      const idx = currentItems.findIndex((it: any) => String(it?.id || '') === insertedId);
      let next: T[];
      if (idx >= 0) {
        next = [...currentItems];
        next[idx] = inserted;
      } else {
        next = options?.orderDirection === 'asc' ? [...currentItems, inserted] : [inserted, ...currentItems];
        if (maxItems && next.length > maxItems) {
          next = next.slice(0, maxItems);
        }
      }
      currentItems = next;
      onUpdate(next);
      return;
    }

    if (eventType === 'UPDATE') {
      const rawUpdated = extractSupabaseRecord<T>(payload?.new);
      const updated = rawUpdated ? normalizeForList(rawUpdated) : null;
      const updatedId = String((updated as any)?.id || payload?.new?.id || '');
      if (!updated || !updatedId) return;
      const matches = matchesLocalFilters(updated, options?.filters);
      const idx = currentItems.findIndex((it: any) => String(it?.id || '') === updatedId);
      let next: T[];
      if (!matches) {
        if (idx < 0) return;
        next = currentItems.filter((it: any) => String(it?.id || '') !== updatedId);
      } else if (idx >= 0) {
        next = [...currentItems];
        next[idx] = updated;
      } else {
        next = options?.orderDirection === 'asc' ? [...currentItems, updated] : [updated, ...currentItems];
        if (maxItems && next.length > maxItems) {
          next = next.slice(0, maxItems);
        }
      }
      currentItems = next;
      onUpdate(next);
      return;
    }

    if (eventType === 'DELETE') {
      const deletedId = String(payload?.old?.id || payload?.old?.data?.id || '');
      if (!deletedId) {
        void pull();
        return;
      }
      const next = currentItems.filter((it: any) => String(it?.id || '') !== deletedId);
      if (next.length !== currentItems.length) {
        currentItems = next;
        onUpdate(next);
      }
    }
  };

  const scheduleReconnect = () => {
    if (!active) return;
    isChannelSubscribed = false;
    wasDisconnected = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delayMs = Math.min(3000 * Math.pow(2, reconnectAttempts), SUPABASE_FALLBACK_POLL_MS);
    reconnectAttempts = Math.min(reconnectAttempts + 1, 4);
    reconnectTimer = setTimeout(() => {
      if (active) connectChannel();
    }, delayMs);
  };

  const connectChannel = () => {
    if (!active) return;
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
            void pull();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          scheduleReconnect();
        }
      });
  };

  // Carga inicial sob demanda + Realtime cirúrgico + fallback 60s apenas se WebSocket estiver desconectado/bloqueado
  void pull();
  connectChannel();
  const stopPolling = attachVisibilityFallbackPolling(
    pull,
    () => active,
    SUPABASE_FALLBACK_POLL_MS,
    () => !isChannelSubscribed
  );

  const onBrowserOnline = () => {
    if (!active) return;
    wasDisconnected = true;
    connectChannel();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onBrowserOnline);
  }

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    stopPolling();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onBrowserOnline);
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

  let isChannelSubscribed = false;
  const pull = async () => {
    if (!active) return;
    try {
      const item = await supabaseGetDoc<T>(colName, docId);
      if (active && item) onUpdate(item);
    } catch (err) {
      onError?.(err);
    }
  };

  const scheduleReconnect = () => {
    if (!active) return;
    isChannelSubscribed = false;
    wasDisconnected = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delayMs = Math.min(3000 * Math.pow(2, reconnectAttempts), SUPABASE_FALLBACK_POLL_MS);
    reconnectAttempts = Math.min(reconnectAttempts + 1, 4);
    reconnectTimer = setTimeout(() => {
      if (active) connectChannel();
    }, delayMs);
  };

  const connectChannel = () => {
    if (!active) return;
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
            if (item) onUpdate(item);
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

  void pull();
  connectChannel();
  const stopPolling = attachVisibilityFallbackPolling(
    pull,
    () => active,
    SUPABASE_FALLBACK_POLL_MS,
    () => !isChannelSubscribed
  );

  const onBrowserOnline = () => {
    if (!active) return;
    wasDisconnected = true;
    connectChannel();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onBrowserOnline);
  }

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    stopPolling();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onBrowserOnline);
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

export async function supabaseIncrementDashboardStats(deltas: Record<string, number>): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const cleanDeltas: Record<string, number> = {};
    for (const [k, v] of Object.entries(deltas)) {
      if (typeof v === 'number' && v !== 0) {
        cleanDeltas[k] = v;
      }
    }
    if (Object.keys(cleanDeltas).length === 0) return;
    const { error } = await client.rpc('sigre_increment_dashboard_stats', { deltas: cleanDeltas });
    if (error) {
      // Fallback read-modify-write if RPC isn't present yet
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

export async function supabaseLookupByEmail(
  table: string,
  emailCols: string[],
  cleanEmail: string
): Promise<any[]> {
  const client = getSupabaseClient();
  if (!client || !cleanEmail) return [];
  try {
    const orExpr = emailCols.map((col) => `${col}.ilike.${cleanEmail}`).join(',');
    const { data, error } = await client.from(table).select('*').or(orExpr).limit(5);
    if (error || !Array.isArray(data)) return [];
    return data.map((r) => extractSupabaseRecord(r)).filter(Boolean);
  } catch {
    return [];
  }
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
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let wasDisconnected = false;
  let channel: ReturnType<typeof client.channel> | null = null;

  const scheduleReconnect = () => {
    if (!active) return;
    wasDisconnected = true;
    if (retryTimer) clearTimeout(retryTimer);
    const delayMs = Math.min(3000 * Math.pow(2, reconnectAttempts), SUPABASE_FALLBACK_POLL_MS);
    reconnectAttempts = Math.min(reconnectAttempts + 1, 4);
    retryTimer = setTimeout(() => {
      if (active) connect();
    }, delayMs);
  };

  const connect = () => {
    if (!active) return;
    if (channel) {
      const oldChannel = channel;
      channel = null;
      try {
        void client.removeChannel(oldChannel);
      } catch {}
    }

    channel = client
      .channel('sigre-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public' },
        (payload: any) => {
          if (!active) return;
          const table = String(payload?.table || '');
          const eventType = String(payload?.eventType || '').toUpperCase();
          if (!table) return;
          const newRecord = payload?.new ? extractSupabaseRecord(payload.new) : undefined;
          const oldRecord = payload?.old
            ? {
                ...(extractSupabaseRecord(payload.old) || {}),
                id: payload.old.id ?? payload.old?.data?.id,
              }
            : undefined;
          onChange({
            table,
            eventType,
            row: newRecord,
            oldRow: oldRecord,
          });
        }
      )
      .subscribe((status) => {
        if (!active) return;
        options?.onStatusChange?.(status);
        if (status === 'SUBSCRIBED') {
          reconnectAttempts = 0;
          if (wasDisconnected) {
            wasDisconnected = false;
            options?.onReconnect?.();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          scheduleReconnect();
        }
      });
  };

  connect();

  const stopPolling = options?.onBackgroundPoll
    ? attachVisibilityFallbackPolling(
        async () => {
          options.onBackgroundPoll?.();
        },
        () => active,
        options.pollIntervalMs ?? SUPABASE_FALLBACK_POLL_MS
      )
    : null;

  const onBrowserOnline = () => {
    if (!active) return;
    wasDisconnected = true;
    connect();
    options?.onReconnect?.();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onBrowserOnline);
  }

  return () => {
    active = false;
    if (retryTimer) clearTimeout(retryTimer);
    if (stopPolling) stopPolling();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onBrowserOnline);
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
  minIntervalMs: number = 15_000,
  debounceMs: number = 2_500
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
    }, Math.max(2000, debounceMs));
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', trigger);
    window.addEventListener('online', trigger);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', trigger);
  }

  return () => {
    if (timer) clearTimeout(timer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', trigger);
      window.removeEventListener('online', trigger);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', trigger);
    }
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

    // 2. Resgatar apenas registos locais ausentes no Supabase (ex.: criados offline antes da unificação)
    for (const mapping of LEGACY_LOCAL_RESCUE_MAP) {
      const localMap = new Map<string, { id: string; data: Record<string, any> }>();
      for (const key of mapping.keys) {
        for (const item of readLocalRecordsArray(key)) {
          if (!localMap.has(item.id)) {
            localMap.set(item.id, item);
          }
        }
      }
      if (localMap.size === 0) continue;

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
    }

    if (!hadFatalError) {
      localStorage.setItem(OFFLINE_RESCUE_DONE_KEY, '1');
    }
  } catch (err) {
    console.warn('[Supabase] Resgate offline interrompido:', err);
  }

  return { ran: true, rescuedCount, tables };
}
