/**
 * Serviço Pedagógico & Estrutural 100% Supabase
 * Persiste e sincroniza em tempo real todas as tabelas pedagógicas e de homologação:
 * - classes (classes/níveis)
 * - periodos (turnos: manhã, tarde, noite)
 * - turmas (ligadas a escola, classe e período)
 * - notas_alunos (notas individuais por aluno, disciplina e trimestre)
 * - mini_pautas_trimestrais (mini-pautas de cada trimestre)
 * - mini_pautas_disciplinas (mini-pautas por disciplina e por escola)
 * - pautas_finais (pauta final anual e estado de homologação)
 * - homologacoes (espelho indexado por classe, escola, perfil e estado)
 */

import { isSupabaseConfigured } from '../supabase';
import {
  fetchAllRows,
  supabaseBatchUpsertDetailed,
  supabaseDeleteConfirmed,
  supabaseSetDocDetailed,
  supabaseUpdateDoc,
} from '../utils/supabaseSync';
import {
  inferRegime56FromDiscipline,
  isFifthOrSixthClass,
  normalizeRegimePedagogico,
  type RegimePedagogico,
} from '../data/educationStructure';

export interface SupabasePeriodoRecord {
  id: string;
  schoolId?: string;
  schoolName?: string;
  nome: string;
  codigo: string;
  horarioInicio?: string;
  horarioFim?: string;
  status: string;
  updatedAt?: string;
  _updatedAt?: number;
}

export interface SupabaseTurmaRecord {
  id: string;
  schoolId?: string;
  schoolName?: string;
  classeId?: string;
  classe: string;
  periodoId?: string;
  periodo: string;
  nome: string;
  sala?: string;
  teacherId?: string;
  teacherName?: string;
  capacidade?: number;
  anoLectivo?: string;
  status: string;
  updatedAt?: string;
  _updatedAt?: number;
}

export interface SupabaseNotaAlunoRecord {
  id: string;
  schoolId?: string;
  schoolName?: string;
  studentId: string;
  studentName?: string;
  turmaId?: string;
  turma: string;
  classe: string;
  disciplina: string;
  trimestre: string;
  mac?: number | null;
  npt?: number | null;
  mt?: number | null;
  mfd?: number | null;
  observacao?: string;
  teacherId?: string;
  anoLectivo?: string;
  regimePedagogico?: RegimePedagogico | string;
  regime_pedagogico?: string;
  nivelEnsino?: string;
  regimeClasse?: string;
  status: string;
  updatedAt?: string;
  _updatedAt?: number;
}

export interface SupabaseMiniPautaTrimestralRecord {
  id: string;
  schoolId?: string;
  schoolName?: string;
  turmaId?: string;
  turma: string;
  classe: string;
  periodo?: string;
  disciplina: string;
  trimestre: string;
  teacherId?: string;
  teacherName?: string;
  anoLectivo?: string;
  regimePedagogico?: RegimePedagogico | string;
  regime_pedagogico?: string;
  nivelEnsino?: string;
  regimeClasse?: string;
  status: string;
  students?: any[];
  updatedAt?: string;
  _updatedAt?: number;
}

export interface SupabaseMiniPautaDisciplinaRecord {
  id: string;
  schoolId?: string;
  schoolName?: string;
  turmaId?: string;
  turma: string;
  classe: string;
  disciplina: string;
  teacherId?: string;
  teacherName?: string;
  anoLectivo?: string;
  regimePedagogico?: RegimePedagogico | string;
  regime_pedagogico?: string;
  nivelEnsino?: string;
  regimeClasse?: string;
  status: string;
  submittedTrimesters?: any;
  students?: any[];
  updatedAt?: string;
  _updatedAt?: number;
}

export interface SupabasePautaFinalRecord {
  id: string;
  schoolId?: string;
  schoolName?: string;
  turmaId?: string;
  turma: string;
  classe: string;
  periodo?: string;
  anoLectivo?: string;
  regimePedagogico?: RegimePedagogico | string;
  regime_pedagogico?: string;
  nivelEnsino?: string;
  status: 'pendente' | 'homologada' | 'rejeitada' | string;
  homologadaPor?: string;
  homologadaEm?: string;
  stats?: Record<string, any>;
  updatedAt?: string;
  _updatedAt?: number;
}

export const PEDAGOGICAL_STORAGE_KEYS = {
  periodos: 'sigre_periodos_cache_v1',
  turmas: 'sigre_turmas_cache_v1',
  pautasFinais: 'sigre_pautas_finais_cache_v1',
};

function normSlug(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bn\s*\.?\s*[ºªo°]\b/gi, 'n')
    .replace(/[ºª°]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toSafeNumberOrNull(v: any): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function resolveRegime56ForSync(
  classe: string,
  source?: {
    regimePedagogico?: string | null;
    regime_pedagogico?: string | null;
    nivelEnsino?: string | null;
    regimeClasse?: string | null;
    disciplina?: string | null;
    subject?: string | null;
    id?: string | null;
  }
): RegimePedagogico | undefined {
  if (!isFifthOrSixthClass(classe)) return undefined;
  const raw = source?.regimePedagogico || source?.regime_pedagogico;
  if (raw) return normalizeRegimePedagogico(raw, 'REGIME_REGULAR');
  if (
    source?.nivelEnsino === 'primario_monodocencia_assistida' ||
    source?.regimeClasse === 'monodocencia_coadjuvada'
  ) {
    return 'MONODOCENCIA_ASSISTIDA';
  }
  if (source?.nivelEnsino === 'primario_regular') {
    return 'REGIME_REGULAR';
  }
  const idLow = String(source?.id || '').toLowerCase();
  if (idLow.includes('monodocencia-assistida') || idLow.includes('monodocencia_assistida')) {
    return 'MONODOCENCIA_ASSISTIDA';
  }
  return inferRegime56FromDiscipline(source?.disciplina || source?.subject);
}

function emitEvent(name: string, detail?: any): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {}
}

function emitCloudWriteError(table: string, message: string, code?: string, details?: string): void {
  const parts = [message || `Erro ao gravar na tabela "${table}" no Supabase.`];
  if (code && !parts[0].includes(code)) parts.push(`[${code}]`);
  if (details && !parts[0].includes(details)) parts.push(`Detalhes: ${details}`);
  const full = parts.join(' ');
  if (code === 'AUTH_REQUIRED') {
    console.warn(`[PedagogicalSupabase] Sessão SIGRE em restauro automático para ${table}:`, { code, message: full });
  } else {
    console.error(`[PedagogicalSupabase] Falha em ${table}:`, { code, message: full, details });
  }
  emitEvent('sigre-cloud-write-error', {
    collection: table,
    message: full,
    code,
    details,
    timestamp: Date.now(),
  });
}

function ensureSafeId(raw: string, prefix: string): string {
  const cleaned = normSlug(raw).slice(0, 110);
  if (cleaned) return cleaned;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// ============================================================================
// PERÍODOS (MANHÃ, TARDE, NOITE)
// ============================================================================

export const DEFAULT_PERIODOS_BASE: Array<Omit<SupabasePeriodoRecord, 'id' | 'schoolId' | 'schoolName'>> = [
  { nome: 'Manhã', codigo: 'MANHA', horarioInicio: '07:30', horarioFim: '12:30', status: 'Ativo' },
  { nome: 'Tarde', codigo: 'TARDE', horarioInicio: '13:00', horarioFim: '17:45', status: 'Ativo' },
  { nome: 'Noite', codigo: 'NOITE', horarioInicio: '18:00', horarioFim: '22:00', status: 'Ativo' },
];

export async function fetchPeriodosFromSupabase(schoolId?: string): Promise<SupabasePeriodoRecord[]> {
  if (!isSupabaseConfigured()) return [];
  const filters = schoolId ? [{ field: 'schoolId', value: schoolId }] : undefined;
  return fetchAllRows<SupabasePeriodoRecord>('periodos', {
    filters,
    maxItems: 50,
    orderField: 'updatedAt',
    orderDirection: 'asc',
  });
}

export async function savePeriodoToSupabase(
  record: Partial<SupabasePeriodoRecord> & { nome: string }
): Promise<{ ok: boolean; data?: SupabasePeriodoRecord; error?: string }> {
  if (!isSupabaseConfigured()) {
    console.warn('[PedagogicalSupabase] Servidor central não configurado ao gravar período.');
    return {
      ok: false,
      error: 'O servidor central do SIGRE está indisponível neste momento. Os dados locais continuam protegidos.',
    };
  }
  const nowIso = new Date().toISOString();
  const nowTs = Date.now();
  const schoolSlug = record.schoolId ? normSlug(record.schoolId) : 'global';
  const codigo = String(record.codigo || normSlug(record.nome).toUpperCase()).trim() || 'MANHA';
  const id = ensureSafeId(record.id || `per-${schoolSlug}-${codigo}`, 'per');
  const payload: SupabasePeriodoRecord = {
    id,
    schoolId: record.schoolId || undefined,
    schoolName: record.schoolName || undefined,
    nome: String(record.nome).trim(),
    codigo,
    horarioInicio: record.horarioInicio || undefined,
    horarioFim: record.horarioFim || undefined,
    status: record.status || 'Ativo',
    updatedAt: nowIso,
    _updatedAt: nowTs,
  };
  const res = await supabaseSetDocDetailed('periodos', id, payload, false);
  if (!res.ok) {
    console.warn(`[PedagogicalSupabase] Falha ao gravar período "${payload.nome}":`, res.error, res.code, res.details);
    const errMsg = `Não foi possível confirmar a gravação do período "${payload.nome}" agora. Os seus dados locais continuam protegidos.`;
    emitCloudWriteError('periodos', errMsg, res.code, res.details);
    return { ok: false, error: errMsg };
  }
  emitEvent('sigre-periodos-updated', { record: payload });
  return { ok: true, data: payload };
}

export async function deletePeriodoFromSupabase(id: string): Promise<{ ok: boolean; error?: string }> {
  const res = await supabaseDeleteConfirmed('periodos', id, { recordTombstone: true });
  if (res.ok) {
    emitEvent('sigre-periodos-updated', { deletedId: id });
  } else {
    console.warn('[PedagogicalSupabase] Falha ao eliminar período:', res.error);
    emitCloudWriteError('periodos', 'Não foi possível confirmar a eliminação do período agora. Tente novamente em instantes.');
  }
  return res;
}

// ============================================================================
// TURMAS (LIGADAS A ESCOLA, CLASSE E PERÍODO)
// ============================================================================

export async function fetchTurmasFromSupabase(schoolId?: string): Promise<SupabaseTurmaRecord[]> {
  if (!isSupabaseConfigured()) return [];
  const filters = schoolId ? [{ field: 'schoolId', value: schoolId }] : undefined;
  return fetchAllRows<SupabaseTurmaRecord>('turmas', {
    filters,
    maxItems: 250,
    orderField: 'updatedAt',
    orderDirection: 'desc',
  });
}

export async function saveTurmaToSupabase(
  record: Partial<SupabaseTurmaRecord> & { nome: string; classe: string }
): Promise<{ ok: boolean; data?: SupabaseTurmaRecord; error?: string }> {
  if (!isSupabaseConfigured()) {
    console.warn('[PedagogicalSupabase] Servidor central não configurado ao gravar turma.');
    return {
      ok: false,
      error: 'O servidor central do SIGRE está indisponível neste momento. Os dados locais continuam protegidos.',
    };
  }
  const nowIso = new Date().toISOString();
  const nowTs = Date.now();
  const schoolSlug = record.schoolId || record.schoolName ? normSlug(record.schoolId || record.schoolName) : 'global';
  const id = ensureSafeId(
    record.id || `turma-${schoolSlug}-${record.classe}-${record.nome}-${record.anoLectivo || '2025-2026'}`,
    'turma'
  );
  const payload: SupabaseTurmaRecord = {
    id,
    schoolId: record.schoolId || undefined,
    schoolName: record.schoolName || undefined,
    classeId: record.classeId || undefined,
    classe: String(record.classe).trim(),
    periodoId: record.periodoId || undefined,
    periodo: String(record.periodo || 'Manhã').trim(),
    nome: String(record.nome).trim(),
    sala: record.sala || undefined,
    teacherId: record.teacherId || undefined,
    teacherName: record.teacherName || undefined,
    capacidade: typeof record.capacidade === 'number' ? record.capacidade : undefined,
    anoLectivo: record.anoLectivo || '2025/2026',
    status: record.status || 'Ativa',
    updatedAt: nowIso,
    _updatedAt: nowTs,
  };
  const res = await supabaseSetDocDetailed('turmas', id, payload, false);
  if (!res.ok) {
    console.warn(`[PedagogicalSupabase] Falha ao gravar turma "${payload.nome}":`, res.error, res.code, res.details);
    const errMsg = `Não foi possível confirmar a gravação da turma "${payload.nome}" agora. Os seus dados locais continuam protegidos.`;
    emitCloudWriteError('turmas', errMsg, res.code, res.details);
    return { ok: false, error: errMsg };
  }
  emitEvent('sigre-turmas-updated', { record: payload });
  return { ok: true, data: payload };
}

export async function updateTurmaInSupabase(
  id: string,
  patch: Partial<SupabaseTurmaRecord>
): Promise<{ ok: boolean; data?: SupabaseTurmaRecord | null; error?: string }> {
  const res = await supabaseUpdateDoc<SupabaseTurmaRecord>('turmas', id, patch);
  if (res.ok) {
    emitEvent('sigre-turmas-updated', { record: res.data });
  } else {
    console.warn('[PedagogicalSupabase] Falha ao atualizar turma:', res.error);
    emitCloudWriteError('turmas', 'Não foi possível confirmar a atualização da turma agora. Os seus dados locais continuam protegidos.');
  }
  return res;
}

export async function deleteTurmaFromSupabase(id: string): Promise<{ ok: boolean; error?: string }> {
  const res = await supabaseDeleteConfirmed('turmas', id, { recordTombstone: true });
  if (res.ok) {
    emitEvent('sigre-turmas-updated', { deletedId: id });
  } else {
    console.warn('[PedagogicalSupabase] Falha ao eliminar turma:', res.error);
    emitCloudWriteError('turmas', 'Não foi possível confirmar a eliminação da turma agora. Tente novamente em instantes.');
  }
  return res;
}

// ============================================================================
// PAUTAS FINAIS (ANO LECTIVO / HOMOLOGAÇÃO DE TURMA)
// ============================================================================

export async function fetchPautasFinaisFromSupabase(schoolId?: string): Promise<SupabasePautaFinalRecord[]> {
  if (!isSupabaseConfigured()) return [];
  const filters = schoolId ? [{ field: 'schoolId', value: schoolId }] : undefined;
  return fetchAllRows<SupabasePautaFinalRecord>('pautas_finais', {
    filters,
    maxItems: 150,
    orderField: 'updatedAt',
    orderDirection: 'desc',
  });
}

export function buildPautaFinalId(
  schoolName: string,
  classe: string,
  turma: string,
  anoLectivo: string = '2025/2026',
  regimePedagogico?: RegimePedagogico | string | null
): string {
  const isAssistida56 =
    isFifthOrSixthClass(classe) &&
    Boolean(regimePedagogico) &&
    normalizeRegimePedagogico(regimePedagogico, 'REGIME_REGULAR') === 'MONODOCENCIA_ASSISTIDA';
  const suffix = isAssistida56 ? '-monodocencia-assistida' : '';
  return ensureSafeId(`pf-${schoolName || 'escola'}-${classe}-${turma}-${anoLectivo}${suffix}`, 'pf');
}

export async function savePautaFinalToSupabase(
  record: Partial<SupabasePautaFinalRecord> & { classe: string; turma: string }
): Promise<{
  ok: boolean;
  data?: SupabasePautaFinalRecord;
  error?: string;
  offline?: boolean;
  queued?: boolean;
}> {
  if (!isSupabaseConfigured()) {
    console.warn('[SIGRE PautaFinal] Sincronização central ainda não configurada ao gravar pauta final.');
    return {
      ok: false,
      error: 'A sincronização com o servidor central está temporariamente indisponível — os seus dados locais continuam protegidos.',
    };
  }
  const nowIso = new Date().toISOString();
  const nowTs = Date.now();
  const anoLectivo = record.anoLectivo || '2025/2026';
  const resolvedRegime56 = resolveRegime56ForSync(record.classe, record);
  const id = ensureSafeId(
    record.id ||
      buildPautaFinalId(
        record.schoolName || record.schoolId || 'escola',
        record.classe,
        record.turma,
        anoLectivo,
        resolvedRegime56
      ),
    'pf'
  );
  const payload: SupabasePautaFinalRecord = {
    id,
    schoolId: record.schoolId || undefined,
    schoolName: record.schoolName || undefined,
    turmaId: record.turmaId || undefined,
    turma: record.turma,
    classe: record.classe,
    periodo: record.periodo || undefined,
    anoLectivo,
    regimePedagogico: resolvedRegime56 || undefined,
    regime_pedagogico: resolvedRegime56 || undefined,
    nivelEnsino:
      resolvedRegime56 === 'MONODOCENCIA_ASSISTIDA'
        ? 'primario_monodocencia_assistida'
        : resolvedRegime56 === 'REGIME_REGULAR'
          ? 'primario_regular'
          : record.nivelEnsino || undefined,
    status: record.status || 'pendente',
    homologadaPor: record.homologadaPor || undefined,
    homologadaEm: record.homologadaEm || undefined,
    stats: record.stats || undefined,
    updatedAt: nowIso,
    _updatedAt: nowTs,
  };
  const res = await supabaseSetDocDetailed('pautas_finais', id, payload, false);
  if (!res.ok) {
    console.warn('[SIGRE PautaFinal] Falha técnica ao gravar pauta final:', {
      classe: payload.classe,
      turma: payload.turma,
      code: res.code,
      error: res.error,
      details: res.details,
    });
    const friendlyErr = `Não foi possível confirmar a gravação da pauta final (${payload.classe} ${payload.turma}) agora — os seus dados locais continuam protegidos.`;
    emitCloudWriteError('pautas_finais', friendlyErr, res.code, res.details);
    return { ok: false, error: friendlyErr };
  }
  emitEvent('sigre-pautas-finais-updated', { record: payload });
  return {
    ok: true,
    data: payload,
    offline: Boolean(res.offline),
    queued: Boolean(res.queued),
  };
}

export async function deletePautaFinalFromSupabase(id: string): Promise<{ ok: boolean; error?: string }> {
  const res = await supabaseDeleteConfirmed('pautas_finais', id, { recordTombstone: true });
  if (res.ok) {
    emitEvent('sigre-pautas-finais-updated', { deletedId: id });
  } else {
    console.warn('[SIGRE PautaFinal] Falha técnica ao eliminar pauta final:', {
      id,
      code: res.code,
      error: res.error,
    });
    emitCloudWriteError(
      'pautas_finais',
      'Não foi possível concluir a eliminação da pauta final no servidor central agora — tente novamente em instantes.'
    );
  }
  return res;
}

// ============================================================================
// MINI-PAUTAS TRIMESTRAIS, POR DISCIPLINA E NOTAS INDIVIDUAIS
// ============================================================================

function buildMiniPautaBundleEntries(record: Record<string, any>): {
  discEntry: { id: string; data: Record<string, any> };
  trimEntries: Array<{ id: string; data: Record<string, any> }>;
  notaEntries: Array<{ id: string; data: Record<string, any> }>;
} {
  const nowIso = new Date().toISOString();
  const nowTs = Date.now();
  const schoolName = String(record.schoolName || record.escola || 'Escola Geral').trim();
  const schoolId = record.schoolId || undefined;
  const schoolSlug = normSlug(schoolName || schoolId || 'escola-geral');
  const classe = String(record.classe || record.className || 'Geral').trim();
  const turma = String(record.turma || 'Turma A').trim();
  const disciplina = String(record.disciplina || record.subject || 'Disciplina').trim();
  const periodo = String(record.periodo || record.turno || '').trim() || undefined;
  const anoLectivo = String(record.anoLectivo || record.academicYear || '2025/2026').trim();
  const teacherId = record.teacherId || undefined;
  const teacherName = record.teacherName || undefined;
  const submitted = record.submittedTrimesters || {};
  const submittedList: string[] = Array.isArray(record.trimestresSubmetidos) ? record.trimestresSubmetidos : [];
  const isTrimSubmitted = (key: 't1' | 't2' | 't3', roman: 'I' | 'II' | 'III') =>
    Boolean(submitted?.[key]?.submitted || submittedList.includes(roman));
  // Suporta tanto `record.students` como `record.rows` (formato TeacherMiniPautaRecord)
  const students: any[] =
    Array.isArray(record.students) && record.students.length > 0
      ? record.students
      : Array.isArray(record.rows)
      ? record.rows
      : [];

  const resolvedRegime56 = resolveRegime56ForSync(classe, {
    ...record,
    disciplina,
  });
  const regimeSuffix =
    resolvedRegime56 === 'MONODOCENCIA_ASSISTIDA' ? '-monodocencia-assistida' : '';
  const regimePayloadMeta = resolvedRegime56
    ? {
        regimePedagogico: resolvedRegime56,
        regime_pedagogico: resolvedRegime56,
        nivelEnsino:
          resolvedRegime56 === 'MONODOCENCIA_ASSISTIDA'
            ? 'primario_monodocencia_assistida'
            : 'primario_regular',
        regimeClasse:
          resolvedRegime56 === 'MONODOCENCIA_ASSISTIDA'
            ? 'monodocencia_coadjuvada'
            : 'pluridocente',
      }
    : {};

  const discId = ensureSafeId(
    `mpd-${schoolSlug}-${classe}-${turma}-${disciplina}-${anoLectivo}${regimeSuffix}`,
    'mpd'
  );
  const s1 = isTrimSubmitted('t1', 'I');
  const s2 = isTrimSubmitted('t2', 'II');
  const s3 = isTrimSubmitted('t3', 'III');
  const discStatus =
    s1 && s2 && s3 ? 'concluida' : s1 || s2 || s3 ? 'em_andamento' : 'em_preenchimento';

  const discEntry = {
    id: discId,
    data: {
      id: discId,
      schoolId,
      schoolName,
      turmaId: record.turmaId || undefined,
      turma,
      classe,
      disciplina,
      teacherId,
      teacherName,
      anoLectivo,
      ...regimePayloadMeta,
      status: discStatus,
      submittedTrimesters: submitted,
      students,
      updatedAt: nowIso,
      _updatedAt: nowTs,
    },
  };

  const trimEntries: Array<{ id: string; data: Record<string, any> }> = [];
  const trimDefs: Array<{ key: 't1' | 't2' | 't3'; label: string; roman: 'I' | 'II' | 'III' }> = [
    { key: 't1', label: '1', roman: 'I' },
    { key: 't2', label: '2', roman: 'II' },
    { key: 't3', label: '3', roman: 'III' },
  ];
  for (const t of trimDefs) {
    const tSubmitted = isTrimSubmitted(t.key, t.roman);
    const hasGrades = students.some((st) => {
      const g = st?.grades?.[t.key] || st?.[t.key];
      if (!g) return false;
      const mac = toSafeNumberOrNull(g.mac ?? g.ac ?? g.MAC);
      const nt = toSafeNumberOrNull(g.npt ?? g.nt ?? g.npp ?? g.NPT ?? g.NPP);
      const mt = toSafeNumberOrNull(g.mt ?? g.MT);
      return (mac !== null && mac > 0) || (nt !== null && nt > 0) || (mt !== null && mt > 0);
    });
    if (!tSubmitted && !hasGrades) continue;
    const tId = ensureSafeId(
      `mpt-${schoolSlug}-${classe}-${turma}-${disciplina}-t${t.label}-${anoLectivo}${regimeSuffix}`,
      'mpt'
    );
    trimEntries.push({
      id: tId,
      data: {
        id: tId,
        schoolId,
        schoolName,
        turmaId: record.turmaId || undefined,
        turma,
        classe,
        periodo,
        disciplina,
        trimestre: t.label,
        teacherId,
        teacherName,
        anoLectivo,
        ...regimePayloadMeta,
        status: tSubmitted ? 'submetida' : 'em_preenchimento',
        students: students.map((st) => ({
          id: st.id || st.studentId || '',
          name: st.name || st.nomeCompleto || st.fullName || '',
          grades: st?.grades?.[t.key] || st?.[t.key] || {},
        })),
        updatedAt: nowIso,
        _updatedAt: nowTs,
      },
    });
  }

  const notaEntries: Array<{ id: string; data: Record<string, any> }> = [];
  for (const st of students) {
    const studentId = String(st?.studentId || st?.id || '').trim();
    const studentName = String(st?.nomeCompleto || st?.name || st?.fullName || '').trim();
    if (!studentId && !studentName) continue;
    const stSlug = normSlug(studentId || studentName).slice(0, 32);

    for (const t of trimDefs) {
      const g = st?.grades?.[t.key] || st?.[t.key] || {};
      const mac = toSafeNumberOrNull(g.mac ?? g.ac ?? g.MAC);
      const npt = toSafeNumberOrNull(g.npt ?? g.nt ?? g.npp ?? g.NPT ?? g.NPP);
      const mt = toSafeNumberOrNull(g.mt ?? g.MT ?? g[`mt${t.label}`]);
      const mfd = toSafeNumberOrNull(st?.mfd ?? st?.grades?.mfd ?? g.mfd);
      if (mac === null && npt === null && mt === null && mfd === null) continue;
      if (mac === 0 && npt === 0 && mt === 0 && !isTrimSubmitted(t.key, t.roman)) continue;

      const notaId = ensureSafeId(
        `nota-${schoolSlug}-${classe}-${turma}-${disciplina}-${stSlug}-t${t.label}-${anoLectivo}${regimeSuffix}`,
        'nota'
      );
      notaEntries.push({
        id: notaId,
        data: {
          id: notaId,
          schoolId,
          schoolName,
          studentId: studentId || stSlug,
          studentName,
          turmaId: record.turmaId || undefined,
          turma,
          classe,
          disciplina,
          trimestre: t.label,
          mac,
          npt,
          mt,
          mfd,
          observacao: g.observacao || st?.observacao || undefined,
          teacherId,
          anoLectivo,
          ...regimePayloadMeta,
          status: isTrimSubmitted(t.key, t.roman) ? 'homologada' : 'lancada',
          updatedAt: nowIso,
          _updatedAt: nowTs,
        },
      });
    }
  }

  return { discEntry, trimEntries, notaEntries };
}

/**
 * Grava em LOTE ÚNICO paralelo (1 pedido por tabela: mini_pautas_disciplinas,
 * mini_pautas_trimestrais e notas_alunos) para múltiplos registos de mini-pauta.
 */
export async function syncMiniPautaBundlesBatchToSupabase(records: Record<string, any>[]): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!isSupabaseConfigured()) {
    console.warn('[PedagogicalSupabase] Servidor central não configurado ao sincronizar mini-pautas.');
    return {
      ok: false,
      error: 'O servidor central do SIGRE está indisponível neste momento. As mini-pautas locais continuam protegidas.',
    };
  }
  if (!Array.isArray(records) || records.length === 0) {
    return { ok: true };
  }

  const discEntries: Array<{ id: string; data: Record<string, any> }> = [];
  const trimEntries: Array<{ id: string; data: Record<string, any> }> = [];
  const notaEntries: Array<{ id: string; data: Record<string, any> }> = [];

  for (const rec of records) {
    if (!rec || typeof rec !== 'object') continue;
    const bundle = buildMiniPautaBundleEntries(rec);
    discEntries.push(bundle.discEntry);
    trimEntries.push(...bundle.trimEntries);
    notaEntries.push(...bundle.notaEntries);
  }

  const errors: string[] = [];
  const tasks: Array<Promise<void>> = [];

  const isMissingOptionalTable = (errText: string) =>
    /42P01|PGRST205|does not exist|schema cache/i.test(errText);

  if (discEntries.length > 0) {
    tasks.push(
      supabaseBatchUpsertDetailed('mini_pautas_disciplinas', discEntries, {
        batchSize: 100,
        confirmCount: false,
      }).then((res) => {
        if (res.errors.length > 0) {
          const firstErr = res.errors[0];
          if (isMissingOptionalTable(firstErr)) {
            console.warn('[PedagogicalSupabase] Tabela opcional mini_pautas_disciplinas indisponível:', firstErr);
          } else {
            console.warn('[PedagogicalSupabase] Falha em mini_pautas_disciplinas:', firstErr);
            errors.push('Não foi possível sincronizar o resumo por disciplina.');
            emitCloudWriteError(
              'mini_pautas_disciplinas',
              'Não foi possível sincronizar todas as mini-pautas por disciplina agora. Os seus dados locais continuam protegidos.'
            );
          }
        }
      })
    );
  }

  if (trimEntries.length > 0) {
    tasks.push(
      supabaseBatchUpsertDetailed('mini_pautas_trimestrais', trimEntries, {
        batchSize: 100,
        confirmCount: false,
      }).then((res) => {
        if (res.errors.length > 0) {
          const firstErr = res.errors[0];
          if (isMissingOptionalTable(firstErr)) {
            console.warn('[PedagogicalSupabase] Tabela opcional mini_pautas_trimestrais indisponível:', firstErr);
          } else {
            console.warn('[PedagogicalSupabase] Falha em mini_pautas_trimestrais:', firstErr);
            errors.push('Não foi possível sincronizar as mini-pautas trimestrais.');
            emitCloudWriteError(
              'mini_pautas_trimestrais',
              'Não foi possível sincronizar as mini-pautas trimestrais agora. Os seus dados locais continuam protegidos.'
            );
          }
        }
      })
    );
  }

  if (notaEntries.length > 0) {
    tasks.push(
      supabaseBatchUpsertDetailed('notas_alunos', notaEntries, {
        batchSize: 100,
        confirmCount: false,
      }).then((res) => {
        if (res.errors.length > 0) {
          const firstErr = res.errors[0];
          if (isMissingOptionalTable(firstErr)) {
            console.warn('[PedagogicalSupabase] Tabela opcional notas_alunos indisponível:', firstErr);
          } else {
            console.warn('[PedagogicalSupabase] Falha em notas_alunos:', firstErr);
            errors.push('Não foi possível sincronizar as notas individuais dos alunos.');
            emitCloudWriteError(
              'notas_alunos',
              'Não foi possível confirmar o envio das notas dos alunos agora. Tudo continua protegido localmente.'
            );
          }
        }
      })
    );
  }

  await Promise.all(tasks);

  return errors.length === 0 ? { ok: true } : { ok: false, error: errors.join(' | ') };
}

export async function syncMiniPautaBundleToSupabase(record: Record<string, any>): Promise<{
  ok: boolean;
  error?: string;
}> {
  return syncMiniPautaBundlesBatchToSupabase([record]);
}

export async function deleteMiniPautaBundleFromSupabase(
  legacyDocId: string,
  meta?: { schoolName?: string; classe?: string; turma?: string; disciplina?: string; anoLectivo?: string }
): Promise<{ ok: boolean; error?: string }> {
  const res = await supabaseDeleteConfirmed('grades', legacyDocId, { recordTombstone: true });
  if (!res.ok) {
    console.warn('[PedagogicalSupabase] Falha ao eliminar mini-pauta:', res.error);
    emitCloudWriteError('grades', 'Não foi possível confirmar a eliminação da mini-pauta agora. Tente novamente em instantes.');
  }
  if (meta?.classe && meta?.turma && meta?.disciplina) {
    const schoolSlug = normSlug(meta.schoolName || 'escola-geral');
    const anoLectivo = meta.anoLectivo || '2025/2026';
    const discId = ensureSafeId(
      `mpd-${schoolSlug}-${meta.classe}-${meta.turma}-${meta.disciplina}-${anoLectivo}`,
      'mpd'
    );
    const discDel = await supabaseDeleteConfirmed('mini_pautas_disciplinas', discId, { recordTombstone: true });
    if (!discDel.ok) {
      console.error('[PedagogicalSupabase] Falha ao eliminar mini_pautas_disciplinas:', discDel.error);
      emitCloudWriteError('mini_pautas_disciplinas', `Erro ao eliminar mini-pauta por disciplina: ${discDel.error || 'falha desconhecida'}`);
    }
  }
  return res;
}

// ============================================================================
// HOMOLOGAÇÕES (ESPELHO INDEXADO POR CLASSE, ESCOLA, PERFIL E ESTADO)
// ============================================================================

export async function mirrorApplicationToHomologacoes(
  docId: string,
  payload: Record<string, any>
): Promise<boolean> {
  if (!isSupabaseConfigured() || !docId) return false;
  const normalizedStatus = String(payload.status || 'pendente').toLowerCase();
  const res = await supabaseSetDocDetailed(
    'homologacoes',
    docId,
    {
      ...payload,
      id: docId,
      perfil: payload.perfil || payload.role || payload.type || 'professor',
      classe:
        payload.classe ||
        payload.gradeClass ||
        payload.registrationData?.classe ||
        payload.registrationData?.classes?.[0] ||
        null,
      schoolId: payload.schoolId || payload.registrationData?.schoolId || null,
      schoolName: payload.schoolName || payload.registrationData?.schoolName || null,
      status: normalizedStatus,
      updatedAt: payload.updatedAt || new Date().toISOString(),
      _updatedAt: payload._updatedAt || Date.now(),
    },
    false
  );
  if (!res.ok) {
    const errCode = String(res.code || '').toUpperCase();
    const errMsg = String(res.error || '').toLowerCase();
    const isOptionalMissingTable =
      errCode === '42P01' || errCode === 'PGRST205' || errMsg.includes('schema cache') || errMsg.includes('does not exist');
    if (isOptionalMissingTable) {
      return true;
    }
    console.warn('[PedagogicalSupabase] Falha ao sincronizar homologação:', res.error, res.code, res.details);
    if (res.code !== 'AUTH_REQUIRED') {
      emitCloudWriteError('homologacoes', res.error || 'Não foi possível sincronizar a homologação com o servidor central agora. Os dados locais continuam protegidos.', res.code, res.details);
    }
  }
  return res.ok;
}

export async function deleteHomologacaoFromSupabase(docId: string): Promise<{ ok: boolean; error?: string; code?: string }> {
  const res = await supabaseDeleteConfirmed('homologacoes', docId, { recordTombstone: true });
  if (!res.ok) {
    const errCode = String(res.code || '').toUpperCase();
    const errMsg = String(res.error || '').toLowerCase();
    const isOptionalMissingTable =
      errCode === '42P01' || errCode === 'PGRST205' || errMsg.includes('schema cache') || errMsg.includes('does not exist');
    if (isOptionalMissingTable) {
      return { ok: true };
    }
    console.warn('[PedagogicalSupabase] Falha ao eliminar homologação:', res.error, res.code);
    if (res.code !== 'AUTH_REQUIRED') {
      emitCloudWriteError('homologacoes', res.error || 'Não foi possível confirmar a eliminação da homologação agora. Tente novamente em instantes.', res.code);
    }
  }
  return res;
}

// ============================================================================
// HIDRATAÇÃO CONSOLIDADA DO MÓDULO PEDAGÓGICO
// ============================================================================

export async function hydratePedagogicalDataFromSupabase(schoolId?: string): Promise<{
  periodos: SupabasePeriodoRecord[];
  turmas: SupabaseTurmaRecord[];
  miniPautasTrimestrais: SupabaseMiniPautaTrimestralRecord[];
  miniPautasDisciplinas: SupabaseMiniPautaDisciplinaRecord[];
  notasAlunos: SupabaseNotaAlunoRecord[];
  pautasFinais: SupabasePautaFinalRecord[];
}> {
  if (!isSupabaseConfigured()) {
    return {
      periodos: [],
      turmas: [],
      miniPautasTrimestrais: [],
      miniPautasDisciplinas: [],
      notasAlunos: [],
      pautasFinais: [],
    };
  }
  const filters = schoolId ? [{ field: 'schoolId', value: schoolId }] : undefined;
  const [periodos, turmas, miniPautasTrimestrais, miniPautasDisciplinas, notasAlunos, pautasFinais] =
    await Promise.all([
      fetchAllRows<SupabasePeriodoRecord>('periodos', { filters, maxItems: 50, orderField: 'updatedAt', orderDirection: 'asc' }),
      fetchAllRows<SupabaseTurmaRecord>('turmas', { filters, maxItems: 250, orderField: 'updatedAt', orderDirection: 'desc' }),
      fetchAllRows<SupabaseMiniPautaTrimestralRecord>('mini_pautas_trimestrais', {
        filters,
        maxItems: 150,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      }),
      fetchAllRows<SupabaseMiniPautaDisciplinaRecord>('mini_pautas_disciplinas', {
        filters,
        maxItems: 200,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      }),
      fetchAllRows<SupabaseNotaAlunoRecord>('notas_alunos', {
        filters,
        maxItems: 500,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      }),
      fetchAllRows<SupabasePautaFinalRecord>('pautas_finais', {
        filters,
        maxItems: 150,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      }),
    ]);

  return {
    periodos,
    turmas,
    miniPautasTrimestrais,
    miniPautasDisciplinas,
    notasAlunos,
    pautasFinais,
  };
}
