/**
 * SIGRE — Serviço Unificado de Salas Físicas Reais, Turmas Reais,
 * Limite 45+ Editável, Reconciliação de Docentes e Controlo Transaccional de Vagas.
 *
 * Regras estruturais:
 * - Uma mesma sala física (salaId) pode alojar várias classes e várias turmas,
 *   inclusive no mesmo turno (Manhã, Tarde, Noite) — PROIBIDO bloquear partilha de sala.
 * - Unicidade garantida exclusivamente na identidade da TURMA:
 *   (escola, anoLectivo, modalidade, classe, curso, designacao, turno).
 * - Limite padrão = 45 alunos por turma. Apenas Director/Subdirector/Admin podem aumentar
 *   acima de 45, com justificação curta e registo de auditoria.
 * - Reconciliação idempotente cria turmas APENAS para docentes reais da escola que já
 *   tenham turmas atribuídas/registadas — nunca materializa todas as turmas declaradas.
 */

import { getSupabaseClient, isSupabaseConfigured } from '../supabase';
import {
  fetchAllRows,
  isRpcMarkedUnavailable,
  markEntityCloudSynced,
  markRpcUnavailable,
  supabaseDeleteConfirmed,
  supabaseSetDocDetailed,
} from '../utils/supabaseSync';
import { markScopeWriteConfirmed, idbDeleteRecord, idbUpsertRecord } from './idbCache';
import { deleteSwrRecord, upsertSwrRecord } from '../utils/swrCache';
import { isExpressApiAvailable, checkExpressApiResponse } from '../utils/apiAvailability';
import { buildSigreAuthHeaders } from '../utils/authHeaders';
import { canManageSchoolStructureAndPautas } from '../utils/roleCargoService';
import {
  areSameCanonicalSchool,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
  isPlaceholderSchoolName,
  resolveCanonicalSchool,
} from '../utils/schoolMatcher';
import {
  getEffectiveTeacherAssignments,
  getStoredTeachers,
  isSubdirectorOrNonTeachingRole,
} from '../utils/teacherStorage';
import { getRegisteredSchoolsFromStorage, getStoredStudents } from '../utils/studentStorage';
import { normalizeClasseName, normalizeTurmaName } from '../utils/turmaStudentsService';
import type {
  AdminSchool,
  AdminStudent,
  DirectorRoom,
  StudentModalidadeKey,
  StudentRegistrationData,
  UserAccount,
} from '../types';
import {
  getDisciplinasFor5And6ByRegime,
  inferSchoolDefaultRegime56,
  isFifthOrSixthClass,
  normalizeRegimePedagogico,
  type EducationLevelId,
  type RegimePedagogico,
} from '../data/educationStructure';

export const DEFAULT_TURMA_CAPACITY = 45;
export const DEFAULT_ANO_LECTIVO = '2026/2027';

export const REAL_ROOMS_STORAGE_KEY = 'sigre_real_rooms_v1';
export const REAL_TURMAS_STORAGE_KEY = 'sigre_real_turmas_v1';

export type RealTurno = 'Manhã' | 'Tarde' | 'Noite';

export interface RealSchoolRoom {
  id: string;
  schoolId?: string;
  schoolName: string;
  anoLectivo: string;
  nome: string; // Ex.: "Sala 2" ou "Sala por definir — 1.ª Classe A"
  numero: string;
  tipo: 'Regular' | 'Laboratório' | 'Recursos Multifuncionais (AEE)' | 'Biblioteca' | 'Informática' | 'Multiusos';
  salaPendenteConfirmacao: boolean;
  estado: 'activa' | 'manutencao' | 'inactiva';
  createdAt: string;
  updatedAt: string;
  _updatedAt: number;
}

export interface TurmaCapacityAuditEntry {
  anterior: number;
  novo: number;
  alteradoPor: string;
  cargo: string;
  motivo: string;
  alteradoEm: string;
}

export interface RealSchoolTurma {
  id: string;
  schoolId?: string;
  schoolName: string;
  anoLectivo: string;
  salaId: string;
  salaNome: string;
  /** Identificador canónico dos 8 níveis de ensino (retro-compatível por inferência) */
  nivelEnsino?: EducationLevelId;
  /** Opção seleccionada do nível (ex.: 1.ª Classe, Módulo 1, 1.ª Etapa, curso do II.º Ciclo) */
  opcaoNivel?: string;
  /** Regime pedagógico obrigatório na 5.ª e 6.ª Classes ('REGIME_REGULAR' | 'MONODOCENCIA_ASSISTIDA') */
  regimePedagogico?: RegimePedagogico;
  regime_pedagogico?: RegimePedagogico;
  /** Disciplinas oficiais vinculadas à turma conforme (classe, regimePedagogico) */
  disciplinas?: string[];
  modalidade: StudentModalidadeKey;
  classe: string;
  curso: string; // Obrigatório apenas para II Ciclo (se aplicável)
  designacao: string; // Ex.: "A", "B", "C"
  nome: string; // Ex.: "Turma A"
  turno: RealTurno;
  horarioOpcional?: string;
  capacidadeMaxima: number;
  capacidadeAlteradaPor?: string;
  capacidadeMotivo?: string;
  capacidadeAlteradaEm?: string;
  capacidadeHistorico?: TurmaCapacityAuditEntry[];
  origemReconciliacao: boolean;
  teacherIds: string[];
  teacherNames: string[];
  status: 'Ativa' | 'Inativa';
  createdAt: string;
  updatedAt: string;
  _updatedAt: number;
}

export interface RealTurmaWithOccupancy {
  turma: RealSchoolTurma;
  room: RealSchoolRoom | null;
  activeCount: number;
  maxCapacity: number;
  remaining: number;
  isFull: boolean;
}

export interface TurmaConflictResult {
  hasConflict: boolean;
  existingTurma?: RealSchoolTurma;
  existingRoom?: RealSchoolRoom | null;
  teacherName?: string;
  message?: string;
}

export interface ReconciliationSummary {
  reconciledCount: number;
  createdTurmas: RealSchoolTurma[];
  createdPendingRooms: RealSchoolRoom[];
  mappedTeachers: Array<{
    teacherId: string;
    teacherName: string;
    turmaLabel: string;
    roomLabel: string;
    pendingRoom: boolean;
  }>;
  remoteSyncErrors: string[];
}

export interface StructureWriteResult<T = any> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export { canManageSchoolStructureAndPautas };

// ---------------------------------------------------------------------------
// Normalização & Chaves Canónicas
// ---------------------------------------------------------------------------

function normSlug(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ºª°]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normCompare(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.\sºª°_-]+/g, '')
    .toLowerCase()
    .trim();
}

function normClasseCompare(value?: string): string {
  const clean = String(value || '').trim();
  if (!clean) return '';
  return normCompare(normalizeClasseName(clean) || clean);
}

export function normalizeTurno(raw?: string): RealTurno {
  const low = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (low.includes('tarde') || low.includes('vespert')) return 'Tarde';
  if (low.includes('noite') || low.includes('noturn')) return 'Noite';
  return 'Manhã';
}

export function normalizeDesignacao(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean || clean === '---') return 'A';
  const stripped = clean.replace(/^turma\s+/i, '').trim();
  if (!stripped) return 'A';
  if (stripped.length === 1) return stripped.toUpperCase();
  if (/^unica$/i.test(stripped) || /^única$/i.test(stripped)) return 'Única';
  return stripped.toUpperCase();
}

export function formatTurmaDisplayName(designacao: string): string {
  const d = normalizeDesignacao(designacao);
  return /^turma\s+/i.test(d) ? d : `Turma ${d}`;
}

export function inferModalidadeFromClasse(classeRaw?: string): StudentModalidadeKey {
  const norm = String(classeRaw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (norm.includes('iniciacao') || norm.includes('pre-escolar') || norm.includes('pre escolar')) {
    return 'pre_escolar';
  }
  if (norm.includes('praeer') || norm.includes('etapa')) {
    return 'praeer';
  }
  if (norm.includes('modulo')) {
    return 'primario_adultos';
  }
  if (norm.includes('10') || norm.includes('11') || norm.includes('12') || norm.includes('13')) {
    return 'ciclo2_geral';
  }
  if (norm.includes('eja')) {
    return 'ciclo1_adultos_eja';
  }
  if (norm.includes('7') || norm.includes('8') || norm.includes('9')) {
    return 'ciclo1_geral';
  }
  return 'primario_regular';
}

export function normalizeClassForDisplay(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const canonical = normalizeClasseName(clean);
  if (/^\d+ª Classe$/i.test(canonical)) {
    return canonical.replace(/(\d+)ª/, '$1.ª');
  }
  return canonical;
}

/**
 * Normaliza grafias livres de turma atribuída (ex.: "1ª A", "1.ª Classe - A", "1ª Classe A", "Turma B")
 * sem inventar turmas para rótulos administrativos ou vazios.
 */
export function parseTeacherTurmaReference(
  gradeClassRaw?: string,
  turmaRaw?: string
): { classe: string; designacao: string; modalidade: StudentModalidadeKey } | null {
  const gc = String(gradeClassRaw || '').trim();
  const tm = String(turmaRaw || '').trim();

  const invalidPattern =
    /^(sem turma|a definir|definir|direc[cç][aã]o|administra[cç][aã]o|secretaria|---|n\/a|nenhuma)$/i;
  if (!gc || invalidPattern.test(gc) || /direc[cç][aã]o\s*\/\s*administra/i.test(gc)) {
    return null;
  }

  let extractedClass = gc;
  let extractedDesig = tm;

  const isSpecialStageOrModule = /\b(praeer|praaer|etapa|m[oó]dulo|eja)\b/i.test(gc);
  if (isSpecialStageOrModule) {
    const endsWithStageNumber = /\b(?:etapa|m[oó]dulo)\s*[1-3]$/i.test(gc);
    const specialTurmaMatch = gc.match(
      /^(.+?)\s*[-–—/ ]+\s*(?:turma\s+)?([A-Fa-f1-6]|[ÚU]nica)$/i
    );
    if (specialTurmaMatch && !endsWithStageNumber) {
      extractedClass = specialTurmaMatch[1].trim();
      if (!extractedDesig || invalidPattern.test(extractedDesig)) {
        extractedDesig = specialTurmaMatch[2];
      }
    }
  } else {
    // Padrões como "1ª A", "1.ª Classe - A", "4ª Classe B", "7ªC"
    const compactMatch = gc.match(
      /^(\d{1,2})\s*\.?\s*[ªa°]?\s*(?:classe)?\s*[-–—/ ]+\s*(?:turma\s+)?([A-Za-z0-9]{1,3}|[ÚU]nica)$/i
    );
    if (compactMatch) {
      extractedClass = `${compactMatch[1]}.ª Classe`;
      if (!extractedDesig || invalidPattern.test(extractedDesig)) {
        extractedDesig = compactMatch[2];
      }
    } else {
      const gluedMatch = gc.match(/^(\d{1,2})\s*\.?\s*[ªa°]\s*([A-F])$/i);
      if (gluedMatch) {
        extractedClass = `${gluedMatch[1]}.ª Classe`;
        if (!extractedDesig || invalidPattern.test(extractedDesig)) {
          extractedDesig = gluedMatch[2];
        }
      }
    }
  }

  const normalizedClass = normalizeClassForDisplay(extractedClass);
  if (!normalizedClass || invalidPattern.test(normalizedClass)) return null;

  const validDesig =
    extractedDesig && !invalidPattern.test(extractedDesig)
      ? normalizeDesignacao(extractedDesig)
      : 'A';

  return {
    classe: normalizedClass,
    designacao: validDesig,
    modalidade: inferModalidadeFromClasse(normalizedClass),
  };
}

function resolveExplicitRegimeFor56(params: {
  classe?: string;
  regimePedagogico?: RegimePedagogico | string | null;
  regime_pedagogico?: RegimePedagogico | string | null;
  nivelEnsino?: EducationLevelId | string | null;
}): RegimePedagogico | undefined {
  if (!isFifthOrSixthClass(params.classe || '')) return undefined;
  const raw = params.regimePedagogico ?? params.regime_pedagogico;
  if (raw) return normalizeRegimePedagogico(raw, 'REGIME_REGULAR');
  if (params.nivelEnsino === 'primario_monodocencia_assistida') {
    return 'MONODOCENCIA_ASSISTIDA';
  }
  if (params.nivelEnsino === 'primario_regular') {
    return 'REGIME_REGULAR';
  }
  return undefined;
}

export function resolveTurmaOwnRegime(turma: {
  classe?: string;
  regimePedagogico?: RegimePedagogico | string | null;
  regime_pedagogico?: RegimePedagogico | string | null;
  nivelEnsino?: EducationLevelId | string | null;
}): RegimePedagogico {
  return (
    resolveExplicitRegimeFor56(turma) ||
    'REGIME_REGULAR'
  );
}

export function buildTurmaIdentityKey(params: {
  schoolId?: string;
  schoolName?: string;
  anoLectivo?: string;
  modalidade?: string;
  classe: string;
  curso?: string;
  designacao: string;
  turno?: string;
  regimePedagogico?: RegimePedagogico | string | null;
  nivelEnsino?: EducationLevelId | string | null;
}): string {
  const schoolKey = normSlug(params.schoolId || params.schoolName || 'escola');
  const anoKey = normSlug(params.anoLectivo || DEFAULT_ANO_LECTIVO);
  const modKey = normSlug(params.modalidade || inferModalidadeFromClasse(params.classe));
  const clsKey = normClasseCompare(params.classe);
  const cursoKey = normCompare(params.curso || '');
  const desigKey = normCompare(normalizeDesignacao(params.designacao));
  const turnoKey = normSlug(normalizeTurno(params.turno));
  const baseKey = `${schoolKey}::${anoKey}::${modKey}::${clsKey}::${cursoKey}::${desigKey}::${turnoKey}`;
  const regime56 = resolveExplicitRegimeFor56(params);
  return regime56 === 'MONODOCENCIA_ASSISTIDA'
    ? `${baseKey}::monodocencia_assistida`
    : baseKey;
}

export function buildDeterministicTurmaId(params: {
  schoolId?: string;
  schoolName?: string;
  anoLectivo?: string;
  modalidade?: string;
  classe: string;
  curso?: string;
  designacao: string;
  turno?: string;
  regimePedagogico?: RegimePedagogico | string | null;
  nivelEnsino?: EducationLevelId | string | null;
}): string {
  const raw = buildTurmaIdentityKey(params).replace(/::/g, '_');
  return `turma_${normSlug(raw).slice(0, 120)}`;
}

export function buildDeterministicRoomId(
  schoolId: string | undefined,
  schoolName: string,
  anoLectivo: string,
  roomLabel: string
): string {
  const sKey = normSlug(schoolId || schoolName || 'escola').slice(0, 36);
  const aKey = normSlug(anoLectivo || DEFAULT_ANO_LECTIVO);
  const rKey = normSlug(roomLabel || 'sala').slice(0, 48);
  return `room_${sKey}_${aKey}_${rKey}`;
}

// ---------------------------------------------------------------------------
// Armazenamento Local + Sincronização Confirmada Supabase
// ---------------------------------------------------------------------------

let lastStructureFetchAt = 0;
let inFlightStructureFetch: Promise<void> | null = null;
const STRUCTURE_FETCH_TTL_MS = 30_000;

function emitStructureUpdated(detail?: any): void {
  lastStructureFetchAt = 0;
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('sigre-school-structure-updated', { detail }));
    window.dispatchEvent(new CustomEvent('sigre-structure-updated', { detail }));
    window.dispatchEvent(new CustomEvent('sigre-data-synced', { detail }));
  } catch {}
}

let _cachedRoomsRaw: string | null = null;
let _cachedLegacyRoomsRaw: string | null = null;
let _cachedRoomsAll: RealSchoolRoom[] | null = null;

let _cachedTurmasRaw: string | null = null;
let _cachedTurmasAll: RealSchoolTurma[] | null = null;

let _cachedActiveStudentsRawAdmin: string | null = null;
let _cachedActiveStudentsStoredRef: StudentRegistrationData[] | null = null;
let _cachedActiveStudentsList: any[] | null = null;

function invalidateStructureReadCaches(): void {
  _cachedRoomsRaw = null;
  _cachedLegacyRoomsRaw = null;
  _cachedRoomsAll = null;
  _cachedTurmasRaw = null;
  _cachedTurmasAll = null;
}

function getAllCachedRealRoomsInternal(fallbackSchoolName?: string): RealSchoolRoom[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(REAL_ROOMS_STORAGE_KEY);
  const legacyRaw = localStorage.getItem('ucore_director_rooms');

  if (
    _cachedRoomsAll !== null &&
    raw === _cachedRoomsRaw &&
    legacyRaw === _cachedLegacyRoomsRaw
  ) {
    return _cachedRoomsAll;
  }

  const list: RealSchoolRoom[] = [];
  const seenIds = new Set<string>();
  try {
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const r of parsed) {
          if (r && r.id && !seenIds.has(r.id)) {
            seenIds.add(r.id);
            list.push(r);
          }
        }
      }
    }
  } catch {}

  // Incluir também salas já gravadas no formato legado ucore_director_rooms que ainda não estejam no cache novo
  try {
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (Array.isArray(legacyParsed)) {
        for (const lr of legacyParsed) {
          if (!lr || !lr.id || seenIds.has(lr.id)) continue;
          const rName = String(lr.roomNumber || lr.nome || lr.name || '').trim();
          if (!rName) continue;
          seenIds.add(lr.id);
          list.push({
            id: lr.id,
            schoolId: lr.schoolId,
            schoolName: lr.schoolName || fallbackSchoolName || '',
            anoLectivo: lr.anoLectivo || DEFAULT_ANO_LECTIVO,
            nome: lr.nome || lr.roomNumber || lr.name || rName,
            numero: lr.numero || lr.roomNumber || rName,
            tipo: lr.tipo || lr.type || 'Regular',
            salaPendenteConfirmacao: Boolean(lr.salaPendenteConfirmacao),
            estado: lr.estado === 'manutencao' || lr.status === 'Manutenção' ? 'manutencao' : 'activa',
            createdAt: lr.createdAt || new Date().toISOString(),
            updatedAt: lr.updatedAt || new Date().toISOString(),
            _updatedAt: Number(lr._updatedAt || Date.now()),
          });
        }
      }
    }
  } catch {}

  _cachedRoomsRaw = raw;
  _cachedLegacyRoomsRaw = legacyRaw;
  _cachedRoomsAll = list;
  return list;
}

export function getCachedRealRooms(schoolId?: string, schoolName?: string): RealSchoolRoom[] {
  const list = getAllCachedRealRoomsInternal(schoolName);
  if (!schoolId && !schoolName) return list;
  return list.filter((r) => matchesSchoolScope(r.schoolId, r.schoolName, schoolId, schoolName));
}

export function getCachedRealTurmas(
  schoolId?: string,
  schoolName?: string,
  anoLectivo: string = DEFAULT_ANO_LECTIVO
): RealSchoolTurma[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(REAL_TURMAS_STORAGE_KEY);
  let list: RealSchoolTurma[];

  if (_cachedTurmasAll !== null && raw === _cachedTurmasRaw) {
    list = _cachedTurmasAll;
  } else {
    list = [];
    try {
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      }
    } catch {}
    _cachedTurmasRaw = raw;
    _cachedTurmasAll = list;
  }

  return list.filter((t) => {
    if (!t || t.status === 'Inativa') return false;
    if (anoLectivo && t.anoLectivo && t.anoLectivo !== anoLectivo) return false;
    if (!schoolId && !schoolName) return true;
    return matchesSchoolScope(t.schoolId, t.schoolName, schoolId, schoolName);
  });
}

function matchesSchoolScope(
  recSchoolId?: string,
  recSchoolName?: string,
  targetSchoolId?: string,
  targetSchoolName?: string
): boolean {
  if (!targetSchoolId && !targetSchoolName) return true;
  if (targetSchoolId && recSchoolId && String(targetSchoolId).trim() === String(recSchoolId).trim()) {
    return true;
  }
  if (
    targetSchoolName &&
    recSchoolName &&
    !isPlaceholderSchoolName(targetSchoolName) &&
    !isPlaceholderSchoolName(recSchoolName) &&
    areSameCanonicalSchool({ name: recSchoolName }, { name: targetSchoolName })
  ) {
    return true;
  }
  return false;
}

function writeRoomsLocal(allRooms: RealSchoolRoom[]): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(allRooms);
    localStorage.setItem(REAL_ROOMS_STORAGE_KEY, serialized);
    _cachedRoomsRaw = serialized;
    _cachedRoomsAll = null; // will rebuild cleanly on next read with legacy merge
    // Defer legacy mirror writes so UI paint stays <16ms
    window.setTimeout(() => {
      try {
        const legacy: DirectorRoom[] = allRooms.map((r) => ({
          id: r.id,
          roomNumber: r.numero || r.nome,
          name: r.nome,
          turmasCount: 0,
          turmas: [],
          period: 'Manhã / Tarde',
          classes: [],
          teachers: [],
          capacity: DEFAULT_TURMA_CAPACITY,
          currentStudents: 0,
          status: r.estado === 'manutencao' ? 'Manutenção' : 'Ativa',
          type:
            r.tipo === 'Laboratório' ||
            r.tipo === 'Biblioteca' ||
            r.tipo === 'Recursos Multifuncionais (AEE)'
              ? r.tipo
              : 'Regular',
          ...(r.schoolId ? { schoolId: r.schoolId } : {}),
          ...(r.schoolName ? { schoolName: r.schoolName } : {}),
          ...(r.salaPendenteConfirmacao ? { salaPendenteConfirmacao: true } : {}),
        })) as any;
        const legacyStr = JSON.stringify(legacy);
        localStorage.setItem('ucore_director_rooms', legacyStr);
        localStorage.setItem('sigre_director_rooms', legacyStr);
        invalidateStructureReadCaches();
      } catch {}
    }, 0);
  } catch {}
}

function writeTurmasLocal(allTurmas: RealSchoolTurma[]): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(allTurmas);
    localStorage.setItem(REAL_TURMAS_STORAGE_KEY, serialized);
    _cachedTurmasRaw = serialized;
    _cachedTurmasAll = allTurmas;
    window.setTimeout(() => {
      try {
        localStorage.setItem('sigre_turmas_cache_v1', serialized);
      } catch {}
    }, 0);
  } catch {}
}

function normalizeRemoteRoom(raw: any): RealSchoolRoom | null {
  if (!raw || !raw.id) return null;
  const nome = String(raw.nome || raw.roomNumber || raw.name || '').trim();
  if (!nome) return null;
  return {
    id: String(raw.id),
    schoolId: raw.schoolId || raw.school_id,
    schoolName: String(raw.schoolName || raw.school_name || ''),
    anoLectivo: String(raw.anoLectivo || raw.ano_lectivo || DEFAULT_ANO_LECTIVO),
    nome,
    numero: String(raw.numero || raw.roomNumber || nome),
    tipo: raw.tipo || raw.type || 'Regular',
    salaPendenteConfirmacao: Boolean(raw.salaPendenteConfirmacao ?? raw.sala_pendente_confirmacao),
    estado: raw.estado || (raw.status === 'Manutenção' ? 'manutencao' : 'activa'),
    createdAt: raw.createdAt || raw.created_at || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.updated_at || new Date().toISOString(),
    _updatedAt: Number(raw._updatedAt || raw.updated_at_ms || Date.now()),
  };
}

function normalizeRemoteTurma(raw: any): RealSchoolTurma | null {
  if (!raw || !raw.id) return null;
  const classe = normalizeClassForDisplay(raw.classe || raw.gradeClass || '');
  if (!classe) return null;
  const designacao = normalizeDesignacao(raw.designacao || raw.nome || raw.turma || 'A');
  const turno = normalizeTurno(raw.turno || raw.periodo);
  const capRaw = Number(raw.capacidadeMaxima ?? raw.capacidade_maxima ?? raw.capacidade ?? DEFAULT_TURMA_CAPACITY);
  const capacidadeMaxima = Number.isFinite(capRaw) && capRaw >= 1 ? capRaw : DEFAULT_TURMA_CAPACITY;
  const teacherIds: string[] = Array.isArray(raw.teacherIds)
    ? raw.teacherIds.filter(Boolean)
    : Array.isArray(raw.teacher_ids)
      ? raw.teacher_ids.filter(Boolean)
      : raw.teacherId || raw.teacher_id
        ? [String(raw.teacherId || raw.teacher_id)]
        : [];
  const teacherNames: string[] = Array.isArray(raw.teacherNames)
    ? raw.teacherNames.filter(Boolean)
    : Array.isArray(raw.teacher_names)
      ? raw.teacher_names.filter(Boolean)
      : raw.teacherName || raw.teacher_name
        ? [String(raw.teacherName || raw.teacher_name)]
        : [];

  const is5Or6 = isFifthOrSixthClass(classe);
  const rawRegime = raw.regimePedagogico || raw.regime_pedagogico;
  const nivelEnsino = raw.nivelEnsino || raw.nivel_ensino || undefined;
  const inferredRegime: RegimePedagogico | undefined = is5Or6
    ? normalizeRegimePedagogico(
        rawRegime ||
          (nivelEnsino === 'primario_monodocencia_assistida'
            ? 'MONODOCENCIA_ASSISTIDA'
            : undefined),
        'REGIME_REGULAR'
      )
    : undefined;
  const normalizedDisciplinas: string[] | undefined = is5Or6 && inferredRegime
    ? getDisciplinasFor5And6ByRegime(inferredRegime)
    : Array.isArray(raw.disciplinas)
      ? raw.disciplinas.filter(Boolean)
      : undefined;

  return {
    id: String(raw.id),
    schoolId: raw.schoolId || raw.school_id,
    schoolName: String(raw.schoolName || raw.school_name || ''),
    anoLectivo: String(raw.anoLectivo || raw.ano_lectivo || DEFAULT_ANO_LECTIVO),
    salaId: String(raw.salaId || raw.sala_id || ''),
    salaNome: String(raw.salaNome || raw.sala || 'Sala por definir'),
    nivelEnsino,
    opcaoNivel: raw.opcaoNivel || raw.opcao_nivel || undefined,
    ...(inferredRegime
      ? {
          regimePedagogico: inferredRegime,
          regime_pedagogico: inferredRegime,
        }
      : {}),
    ...(normalizedDisciplinas ? { disciplinas: normalizedDisciplinas } : {}),
    modalidade: (raw.modalidade || inferModalidadeFromClasse(classe)) as StudentModalidadeKey,
    classe,
    curso: String(raw.curso || ''),
    designacao,
    nome: formatTurmaDisplayName(designacao),
    turno,
    horarioOpcional: raw.horarioOpcional || raw.horario_opcional || '',
    capacidadeMaxima,
    capacidadeAlteradaPor: raw.capacidadeAlteradaPor || raw.capacidade_alterada_por,
    capacidadeMotivo: raw.capacidadeMotivo || raw.capacidade_motivo,
    capacidadeAlteradaEm: raw.capacidadeAlteradaEm || raw.capacidade_alterada_em,
    capacidadeHistorico: Array.isArray(raw.capacidadeHistorico) ? raw.capacidadeHistorico : [],
    origemReconciliacao: Boolean(raw.origemReconciliacao ?? raw.origem_reconciliacao),
    teacherIds: Array.from(new Set(teacherIds)),
    teacherNames: Array.from(new Set(teacherNames)),
    status: String(raw.status || 'Ativa').toLowerCase() === 'inativa' ? 'Inativa' : 'Ativa',
    createdAt: raw.createdAt || raw.created_at || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.updated_at || new Date().toISOString(),
    _updatedAt: Number(raw._updatedAt || raw.updated_at_ms || Date.now()),
  };
}

/**
 * Resolve o regime pedagógico activo ('REGIME_REGULAR' | 'MONODOCENCIA_ASSISTIDA')
 * para uma turma da 5.ª ou 6.ª Classe com base no cadastro real da escola.
 */
export function resolveTurmaRegimePedagogico(params: {
  schoolId?: string;
  schoolName?: string;
  classe: string;
  turma?: string;
  turmaId?: string;
  preferredRegime?: RegimePedagogico | string | null;
  anoLectivo?: string;
  turmasPool?: RealSchoolTurma[];
  fallback?: RegimePedagogico;
}): RegimePedagogico | undefined {
  if (!isFifthOrSixthClass(params.classe)) return undefined;
  const fallback: RegimePedagogico = params.fallback || 'REGIME_REGULAR';
  if (params.preferredRegime) {
    return normalizeRegimePedagogico(params.preferredRegime, fallback);
  }
  const pool =
    params.turmasPool ??
    getCachedRealTurmas(params.schoolId, params.schoolName, params.anoLectivo || DEFAULT_ANO_LECTIVO);
  const targetClasse = normCompare(params.classe);
  const targetDesig = params.turma ? normCompare(normalizeDesignacao(params.turma)) : '';

  const exactById = params.turmaId
    ? pool.find((t) => t && t.status !== 'Inativa' && t.id === params.turmaId)
    : undefined;

  const exactMatch =
    exactById ||
    pool.find((t) => {
      if (!t || t.status === 'Inativa') return false;
      if (normCompare(t.classe) !== targetClasse) return false;
      if (targetDesig && normCompare(normalizeDesignacao(t.designacao || t.nome)) !== targetDesig) {
        return false;
      }
      return true;
    });

  const matched =
    exactMatch ||
    pool.find((t) => t && t.status !== 'Inativa' && normCompare(t.classe) === targetClasse);

  if (matched) {
    if (matched.regimePedagogico || matched.regime_pedagogico) {
      return normalizeRegimePedagogico(
        matched.regimePedagogico || matched.regime_pedagogico,
        fallback
      );
    }
    if (matched.nivelEnsino === 'primario_monodocencia_assistida') {
      return 'MONODOCENCIA_ASSISTIDA';
    }
    if (matched.nivelEnsino === 'primario_regular') {
      return 'REGIME_REGULAR';
    }
  }
  if (!params.fallback || params.fallback === 'REGIME_REGULAR') {
    try {
      const schools = getRegisteredSchoolsFromStorage();
      if (Array.isArray(schools) && schools.length > 0) {
        const matchedSchool = resolveCanonicalSchool(schools, {
          schoolId: params.schoolId || undefined,
          schoolName:
            params.schoolName && !isPlaceholderSchoolName(params.schoolName)
              ? params.schoolName
              : undefined,
        });
        const inferredFromSchool = matchedSchool
          ? inferSchoolDefaultRegime56(matchedSchool, params.classe)
          : undefined;
        if (inferredFromSchool) return inferredFromSchool;
      }
    } catch {}
  }
  return fallback;
}

/**
 * Carrega salas e turmas reais sincronizadas com o Supabase e actualiza cache local.
 */
export async function fetchRealRoomsAndTurmas(
  schoolId?: string,
  schoolName?: string,
  anoLectivo: string = DEFAULT_ANO_LECTIVO,
  options?: { force?: boolean }
): Promise<{ rooms: RealSchoolRoom[]; turmas: RealSchoolTurma[] }> {
  const localRoomsAll = getCachedRealRooms();
  const localTurmasAll = getCachedRealTurmas(undefined, undefined, '');

  const isWarm =
    !options?.force &&
    lastStructureFetchAt > 0 &&
    Date.now() - lastStructureFetchAt < STRUCTURE_FETCH_TTL_MS &&
    (localRoomsAll.length > 0 || localTurmasAll.length > 0);

  if (isWarm) {
    return {
      rooms: getCachedRealRooms(schoolId, schoolName),
      turmas: getCachedRealTurmas(schoolId, schoolName, anoLectivo),
    };
  }

  const mergeRemoteRoomsAndTurmas = (remoteRoomsRaw: any[], remoteTurmasRaw: any[]) => {
    const curRooms = getCachedRealRooms();
    const curTurmas = getCachedRealTurmas(undefined, undefined, '');

    const mergedRooms = new Map<string, RealSchoolRoom>();
    curRooms.forEach((r) => mergedRooms.set(r.id, r));
    remoteRoomsRaw.forEach((raw) => {
      const parsed = normalizeRemoteRoom(raw);
      if (!parsed) return;
      const prev = mergedRooms.get(parsed.id);
      if (!prev || parsed._updatedAt >= prev._updatedAt) {
        mergedRooms.set(parsed.id, parsed);
      }
    });
    writeRoomsLocal(Array.from(mergedRooms.values()));

    const mergedTurmas = new Map<string, RealSchoolTurma>();
    curTurmas.forEach((t) => mergedTurmas.set(t.id, t));
    remoteTurmasRaw.forEach((raw) => {
      const parsed = normalizeRemoteTurma(raw);
      if (!parsed) return;
      const prev = mergedTurmas.get(parsed.id);
      if (!prev || parsed._updatedAt >= prev._updatedAt) {
        mergedTurmas.set(parsed.id, parsed);
      }
    });
    writeTurmasLocal(Array.from(mergedTurmas.values()));
    lastStructureFetchAt = Date.now();
  };

  if (isSupabaseConfigured()) {
    try {
      if (!inFlightStructureFetch) {
        inFlightStructureFetch = (async () => {
          const [remoteRoomsRaw, remoteTurmasRaw] = await Promise.all([
            fetchAllRows<any>('rooms', { maxItems: 250, orderField: 'updatedAt', orderDirection: 'desc' }),
            fetchAllRows<any>('turmas', { maxItems: 300, orderField: 'updatedAt', orderDirection: 'desc' }),
          ]);
          mergeRemoteRoomsAndTurmas(remoteRoomsRaw, remoteTurmasRaw);
        })().finally(() => {
          inFlightStructureFetch = null;
        });
      }

      await inFlightStructureFetch;
    } catch (err) {
      console.warn('[SchoolStructure] Falha ao sincronizar salas/turmas do Supabase, a usar servidor/cache local:', err);
    }
  } else if (isExpressApiAvailable() && typeof fetch === 'function') {
    try {
      if (!inFlightStructureFetch) {
        inFlightStructureFetch = (async () => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          try {
            const res = await fetch('/api/structure/rooms-turmas', {
              headers: { Accept: 'application/json' },
              signal: controller.signal,
            });
            if (checkExpressApiResponse(res)) {
              const json = await res.json();
              const remoteRoomsRaw = Array.isArray(json?.rooms) ? json.rooms : [];
              const remoteTurmasRaw = Array.isArray(json?.turmas) ? json.turmas : [];

              // Push any locally cached rooms/turmas missing from the server so nothing created earlier is lost
              const remoteRoomIds = new Set(remoteRoomsRaw.map((r: any) => String(r?.id || '').toLowerCase()));
              const remoteTurmaIds = new Set(remoteTurmasRaw.map((t: any) => String(t?.id || '').toLowerCase()));
              const localOnlyRooms = getCachedRealRooms().filter((r) => !remoteRoomIds.has(r.id.toLowerCase()));
              const localOnlyTurmas = getCachedRealTurmas(undefined, undefined, '').filter(
                (t) => !remoteTurmaIds.has(t.id.toLowerCase())
              );

              mergeRemoteRoomsAndTurmas(remoteRoomsRaw, remoteTurmasRaw);

              if (localOnlyRooms.length > 0) {
                void fetch('/api/structure/rooms', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ rooms: localOnlyRooms }),
                }).catch(() => undefined);
              }
              if (localOnlyTurmas.length > 0) {
                void fetch('/api/structure/turmas', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ turmas: localOnlyTurmas }),
                }).catch(() => undefined);
              }
            }
          } finally {
            clearTimeout(timeoutId);
          }
        })().finally(() => {
          inFlightStructureFetch = null;
        });
      }

      await inFlightStructureFetch;
    } catch (err) {
      console.warn('[SchoolStructure] Falha ao sincronizar salas/turmas com o servidor local:', err);
    }
  }

  return {
    rooms: getCachedRealRooms(schoolId, schoolName),
    turmas: getCachedRealTurmas(schoolId, schoolName, anoLectivo),
  };
}

/**
 * Grava uma sala física real com confirmação obrigatória no Supabase.
 * Nunca retorna ok=true falso quando o Supabase recusa a escrita.
 */
export async function saveRealRoomConfirmed(
  roomInput: Omit<RealSchoolRoom, 'createdAt' | 'updatedAt' | '_updatedAt'> & {
    createdAt?: string;
  }
): Promise<StructureWriteResult<RealSchoolRoom>> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const record: RealSchoolRoom = {
    ...roomInput,
    anoLectivo: roomInput.anoLectivo || DEFAULT_ANO_LECTIVO,
    createdAt: roomInput.createdAt || nowIso,
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  if (isSupabaseConfigured()) {
    const res = await supabaseSetDocDetailed('rooms', record.id, {
      ...record,
      roomNumber: record.numero || record.nome,
      name: record.nome,
      type: record.tipo,
      status: record.estado === 'manutencao' ? 'Manutenção' : 'Ativa',
    });
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Erro ao gravar sala no Supabase.',
        code: res.code,
      };
    }
    markScopeWriteConfirmed('rooms');
    upsertSwrRecord('rooms', record);
    idbUpsertRecord('rooms', record);
  }

  if (isExpressApiAvailable() && typeof fetch === 'function') {
    try {
      const serverRes = await fetch('/api/structure/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ room: record }),
      });
      const ok = checkExpressApiResponse(serverRes);
      if (!ok && !isSupabaseConfigured()) {
        return {
          ok: false,
          error: `Erro HTTP ${serverRes.status} ao gravar sala na base de dados.`,
        };
      }
    } catch (err: any) {
      if (!isSupabaseConfigured()) {
        return {
          ok: false,
          error: err?.message || 'Erro de rede ao gravar sala na base de dados.',
        };
      }
      console.warn('[SchoolStructure] Aviso ao persistir sala no servidor:', err);
    }
  }

  const all = getCachedRealRooms();
  const next = [record, ...all.filter((r) => r.id !== record.id)];
  writeRoomsLocal(next);
  emitStructureUpdated({ type: 'ROOM_SAVED', room: record });
  return { ok: true, data: record };
}

/**
 * Detecção obrigatória de duplicação pela identidade da TURMA (nunca pela sala!).
 */
export function findDuplicateRealTurma(params: {
  schoolId?: string;
  schoolName: string;
  anoLectivo?: string;
  modalidade?: StudentModalidadeKey;
  classe: string;
  curso?: string;
  designacao: string;
  turno: RealTurno;
  regimePedagogico?: RegimePedagogico | string | null;
  nivelEnsino?: EducationLevelId | string | null;
  excludeTurmaId?: string;
  turmasPool?: RealSchoolTurma[];
  roomsPool?: RealSchoolRoom[];
}): TurmaConflictResult {
  const pool =
    params.turmasPool ??
    getCachedRealTurmas(params.schoolId, params.schoolName, params.anoLectivo || DEFAULT_ANO_LECTIVO);
  const rooms = params.roomsPool ?? getCachedRealRooms(params.schoolId, params.schoolName);

  const targetKey = buildTurmaIdentityKey({
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    anoLectivo: params.anoLectivo || DEFAULT_ANO_LECTIVO,
    modalidade: params.modalidade || inferModalidadeFromClasse(params.classe),
    classe: params.classe,
    curso: params.curso || '',
    designacao: params.designacao,
    turno: params.turno,
    regimePedagogico: params.regimePedagogico,
    nivelEnsino: params.nivelEnsino,
  });

  const existing = pool.find((t) => {
    if (t.status === 'Inativa') return false;
    if (params.excludeTurmaId && t.id === params.excludeTurmaId) return false;
    const key = buildTurmaIdentityKey({
      schoolId: t.schoolId || params.schoolId,
      schoolName: t.schoolName || params.schoolName,
      anoLectivo: t.anoLectivo,
      modalidade: t.modalidade,
      classe: t.classe,
      curso: t.curso,
      designacao: t.designacao,
      turno: t.turno,
      regimePedagogico: t.regimePedagogico || t.regime_pedagogico,
      nivelEnsino: t.nivelEnsino,
    });
    return key === targetKey;
  });

  if (!existing) return { hasConflict: false };

  const existingRoom = rooms.find((r) => r.id === existing.salaId) || null;
  const teacherName = existing.teacherNames[0] || '';
  const clsLabel = existing.classe;
  const desigLabel = existing.designacao;
  const regimeSuffix = isFifthOrSixthClass(clsLabel)
    ? resolveTurmaOwnRegime(existing) === 'MONODOCENCIA_ASSISTIDA'
      ? ' (Monodocência Assistida)'
      : ' (Regime Regular)'
    : '';
  const message = teacherName
    ? `Já existe ${clsLabel} ${desigLabel}${regimeSuffix} atribuída ao Prof. ${teacherName} — abrir para confirmar a sala?`
    : `Já existe ${clsLabel} ${desigLabel}${regimeSuffix} nesta escola — abrir para editar?`;

  return {
    hasConflict: true,
    existingTurma: existing,
    existingRoom,
    teacherName: teacherName || undefined,
    message,
  };
}

/**
 * Nota informativa NÃO-bloqueante quando uma sala já tem outra turma no mesmo turno.
 */
export function getSharedRoomNotice(params: {
  salaId: string;
  turno: RealTurno;
  excludeTurmaId?: string;
  schoolId?: string;
  schoolName?: string;
  turmasPool?: RealSchoolTurma[];
  roomsPool?: RealSchoolRoom[];
}): string | null {
  if (!params.salaId) return null;
  const pool =
    params.turmasPool ?? getCachedRealTurmas(params.schoolId, params.schoolName, DEFAULT_ANO_LECTIVO);
  const rooms = params.roomsPool ?? getCachedRealRooms(params.schoolId, params.schoolName);
  const room = rooms.find((r) => r.id === params.salaId);

  const peers = pool.filter(
    (t) =>
      t.status !== 'Inativa' &&
      t.salaId === params.salaId &&
      t.turno === params.turno &&
      (!params.excludeTurmaId || t.id !== params.excludeTurmaId)
  );
  if (peers.length === 0) return null;

  const first = peers[0];
  const roomName = room?.nome || first.salaNome || 'Esta sala';
  const extra = peers.length > 1 ? ` e mais ${peers.length - 1}` : '';
  return `${roomName} já tem ${first.classe} ${first.designacao}${extra} (${first.turno}) — partilha permitida`;
}

/**
 * Converte índice 0-based em letra lógica de turma: 0 -> A, 1 -> B, ..., 25 -> Z, 26 -> AA...
 */
export function indexToTurmaLetter(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let result = '';
  do {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

/**
 * Gera automaticamente a próxima designação lógica de turma (A -> B -> C -> ... -> Z -> AA)
 * para a classe/curso na escola actual:
 * - Se for a primeira turma da classe, gera 'A' (Turma A).
 * - Se 'A' já existir (ex.: atingiu o limite de alunos), gera 'B' (Turma B), e assim sucessivamente.
 */
export function getNextLogicalTurmaDesignacao(params: {
  schoolId?: string;
  schoolName: string;
  anoLectivo?: string;
  modalidade?: StudentModalidadeKey;
  classe: string;
  curso?: string;
  regimePedagogico?: RegimePedagogico | string | null;
  nivelEnsino?: EducationLevelId | string | null;
  turmasPool?: RealSchoolTurma[];
}): {
  nextDesignacao: string;
  nextTurmaName: string;
  existingForClass: RealSchoolTurma[];
  isFirstTurma: boolean;
} {
  const anoLectivo = params.anoLectivo || DEFAULT_ANO_LECTIVO;
  const allTurmas =
    params.turmasPool ?? getCachedRealTurmas(params.schoolId, params.schoolName, anoLectivo);

  const targetClassNorm = params.classe ? normClasseCompare(params.classe) : '';
  const targetCursoNorm = params.curso ? normCompare(params.curso) : '';
  const targetRegime56 = resolveExplicitRegimeFor56({
    classe: params.classe,
    regimePedagogico: params.regimePedagogico,
    nivelEnsino: params.nivelEnsino,
  });

  const existingForClass = allTurmas.filter((t) => {
    if (t.status === 'Inativa') return false;
    if (params.modalidade && t.modalidade && t.modalidade !== params.modalidade) {
      if (!targetClassNorm || normClasseCompare(t.classe) !== targetClassNorm) return false;
    }
    if (targetClassNorm && normClasseCompare(t.classe) !== targetClassNorm) return false;
    if (targetCursoNorm && t.curso && normCompare(t.curso) !== targetCursoNorm) return false;
    if (targetRegime56 && resolveTurmaOwnRegime(t) !== targetRegime56) return false;
    return true;
  });

  const usedLetters = new Set(
    existingForClass.map((t) => normalizeDesignacao(t.designacao || t.nome || '').toUpperCase())
  );

  let idx = 0;
  let candidate = 'A';
  while (idx < 702) {
    candidate = indexToTurmaLetter(idx);
    if (!usedLetters.has(candidate)) break;
    idx += 1;
  }

  return {
    nextDesignacao: candidate,
    nextTurmaName: formatTurmaDisplayName(candidate),
    existingForClass,
    isFirstTurma: existingForClass.length === 0,
  };
}

/**
 * Grava uma turma real com confirmação obrigatória no Supabase.
 * Valida unicidade da turma (e nunca bloqueia partilha da mesma sala).
 */
export async function saveRealTurmaConfirmed(
  turmaInput: Omit<RealSchoolTurma, 'createdAt' | 'updatedAt' | '_updatedAt' | 'nome'> & {
    createdAt?: string;
    nome?: string;
  },
  options?: { allowOverwriteExistingId?: boolean }
): Promise<StructureWriteResult<RealSchoolTurma> & { conflict?: TurmaConflictResult }> {
  const designacao = normalizeDesignacao(turmaInput.designacao);
  const classe = normalizeClassForDisplay(turmaInput.classe);
  const turno = normalizeTurno(turmaInput.turno);
  const modalidade = turmaInput.modalidade || inferModalidadeFromClasse(classe);
  const anoLectivo = turmaInput.anoLectivo || DEFAULT_ANO_LECTIVO;

  const is5Or6 = isFifthOrSixthClass(classe);
  const resolvedRegimePedagogico: RegimePedagogico | undefined = is5Or6
    ? normalizeRegimePedagogico(
        turmaInput.regimePedagogico ||
          turmaInput.regime_pedagogico ||
          (turmaInput.nivelEnsino === 'primario_monodocencia_assistida'
            ? 'MONODOCENCIA_ASSISTIDA'
            : undefined),
        'REGIME_REGULAR'
      )
    : undefined;
  const resolvedDisciplinas =
    is5Or6 && resolvedRegimePedagogico
      ? getDisciplinasFor5And6ByRegime(resolvedRegimePedagogico)
      : Array.isArray(turmaInput.disciplinas)
        ? turmaInput.disciplinas
        : undefined;
  const resolvedNivelEnsino =
    is5Or6 && resolvedRegimePedagogico
      ? resolvedRegimePedagogico === 'MONODOCENCIA_ASSISTIDA'
        ? 'primario_monodocencia_assistida'
        : turmaInput.nivelEnsino || 'primario_regular'
      : turmaInput.nivelEnsino;

  const conflict = findDuplicateRealTurma({
    schoolId: turmaInput.schoolId,
    schoolName: turmaInput.schoolName,
    anoLectivo,
    modalidade,
    classe,
    curso: turmaInput.curso || '',
    designacao,
    turno,
    regimePedagogico: resolvedRegimePedagogico,
    nivelEnsino: resolvedNivelEnsino,
    excludeTurmaId: options?.allowOverwriteExistingId ? turmaInput.id : undefined,
  });

  if (conflict.hasConflict) {
    return {
      ok: false,
      error: conflict.message,
      code: 'TURMA_DUPLICADA',
      conflict,
    };
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const record: RealSchoolTurma = {
    ...turmaInput,
    classe,
    modalidade,
    ...(resolvedNivelEnsino ? { nivelEnsino: resolvedNivelEnsino } : {}),
    ...(resolvedRegimePedagogico
      ? {
          regimePedagogico: resolvedRegimePedagogico,
          regime_pedagogico: resolvedRegimePedagogico,
        }
      : {}),
    ...(resolvedDisciplinas ? { disciplinas: resolvedDisciplinas } : {}),
    curso: turmaInput.curso || '',
    designacao,
    nome: formatTurmaDisplayName(designacao),
    turno,
    anoLectivo,
    capacidadeMaxima: Math.max(1, Number(turmaInput.capacidadeMaxima) || DEFAULT_TURMA_CAPACITY),
    teacherIds: Array.from(new Set(turmaInput.teacherIds || [])),
    teacherNames: Array.from(new Set(turmaInput.teacherNames || [])),
    status: turmaInput.status || 'Ativa',
    createdAt: turmaInput.createdAt || nowIso,
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  if (isSupabaseConfigured()) {
    const res = await supabaseSetDocDetailed('turmas', record.id, {
      ...record,
      ...(resolvedRegimePedagogico ? { regime_pedagogico: resolvedRegimePedagogico } : {}),
      periodo: record.turno,
      sala: record.salaNome,
      capacidade: record.capacidadeMaxima,
      teacherId: record.teacherIds[0] || null,
      teacherName: record.teacherNames[0] || null,
    });
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Erro ao gravar turma no Supabase.',
        code: res.code,
      };
    }
    markScopeWriteConfirmed('turmas');
    upsertSwrRecord('turmas', record);
    idbUpsertRecord('turmas', record);
  }

  if (isExpressApiAvailable() && typeof fetch === 'function') {
    try {
      const serverRes = await fetch('/api/structure/turmas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ turma: record }),
      });
      const ok = checkExpressApiResponse(serverRes);
      if (!ok && !isSupabaseConfigured()) {
        return {
          ok: false,
          error: `Erro HTTP ${serverRes.status} ao gravar turma na base de dados.`,
        };
      }
    } catch (err: any) {
      if (!isSupabaseConfigured()) {
        return {
          ok: false,
          error: err?.message || 'Erro de rede ao gravar turma na base de dados.',
        };
      }
      console.warn('[SchoolStructure] Aviso ao persistir turma no servidor:', err);
    }
  }

  const all = getCachedRealTurmas(undefined, undefined, '');
  const next = [record, ...all.filter((t) => t.id !== record.id)];
  writeTurmasLocal(next);
  emitStructureUpdated({ type: 'TURMA_SAVED', turma: record });
  return { ok: true, data: record };
}

/**
 * Permite a Director, Subdirector ou Admin/DME ajustar a capacidade máxima de uma turma
 * (incluindo acima de 45), com justificação curta e auditoria persistida.
 */
export async function updateTurmaCapacityConfirmed(params: {
  turmaId: string;
  newCapacity: number;
  reason: string;
  user: UserAccount | null | undefined;
}): Promise<StructureWriteResult<RealSchoolTurma>> {
  if (!canManageSchoolStructureAndPautas(params.user)) {
    return {
      ok: false,
      error: 'Apenas o Director, Subdirector ou Administração podem alterar o limite de alunos da turma.',
      code: 'FORBIDDEN',
    };
  }

  const nextCap = Math.round(Number(params.newCapacity));
  if (!Number.isFinite(nextCap) || nextCap < 1 || nextCap > 300) {
    return { ok: false, error: 'Informe um limite válido entre 1 e 300 alunos.' };
  }

  const cleanReason = String(params.reason || '').trim();
  if (nextCap > DEFAULT_TURMA_CAPACITY && cleanReason.length < 4) {
    return {
      ok: false,
      error: 'Indique uma justificação curta para aumentar a lotação acima de 45 alunos.',
    };
  }

  const all = getCachedRealTurmas(undefined, undefined, '');
  const target = all.find((t) => t.id === params.turmaId);
  if (!target) {
    return { ok: false, error: 'Turma não encontrada.' };
  }

  const authorName =
    `${params.user?.firstName || ''} ${params.user?.lastName || ''}`.trim() ||
    params.user?.email ||
    'Direcção Escolar';
  const authorCargo =
    params.user?.cargoTitle ||
    (params.user?.schoolRole === 'subdiretor_pedagogico'
      ? 'Subdirector Pedagógico'
      : params.user?.schoolRole === 'subdiretor_administrativo'
        ? 'Subdirector Administrativo'
        : params.user?.role === 'admin'
          ? 'Administração DME'
          : 'Director de Escola');
  const nowIso = new Date().toISOString();

  const auditEntry: TurmaCapacityAuditEntry = {
    anterior: target.capacidadeMaxima,
    novo: nextCap,
    alteradoPor: authorName,
    cargo: authorCargo,
    motivo: cleanReason || 'Ajuste administrativo de lotação',
    alteradoEm: nowIso,
  };

  const updated: RealSchoolTurma = {
    ...target,
    capacidadeMaxima: nextCap,
    capacidadeAlteradaPor: `${authorName} (${authorCargo})`,
    capacidadeMotivo: auditEntry.motivo,
    capacidadeAlteradaEm: nowIso,
    capacidadeHistorico: [auditEntry, ...(target.capacidadeHistorico || [])].slice(0, 20),
    updatedAt: nowIso,
    _updatedAt: Date.now(),
  };

  return saveRealTurmaConfirmed(updated, { allowOverwriteExistingId: true });
}

export interface TurmaDeletionDependencies {
  studentCount: number;
  teacherCount: number;
  teacherNames: string[];
  miniPautaCount: number;
}

/**
 * Calcula as dependências activas de uma turma antes da eliminação:
 * alunos matriculados, docentes atribuídos e mini-pautas existentes.
 */
export function getTurmaDeletionDependencies(params: {
  turmaId?: string;
  schoolId?: string;
  schoolName?: string;
  classe: string;
  turmaName: string;
}): TurmaDeletionDependencies {
  const targetId = String(params.turmaId || '').trim().toLowerCase();
  const targetCls = normCompare(normalizeClasseName(params.classe));
  const targetTm = normCompare(normalizeDesignacao(params.turmaName));

  // Alunos matriculados activos
  let studentCount = 0;
  try {
    const students = getStoredStudents();
    const seen = new Set<string>();
    for (const st of students) {
      if (!st || !isStudentEnrollmentActive(st)) continue;
      const stKey = String(st.id || (st as any).bi || st.numeroDocumento || st.nomeCompleto || '')
        .trim()
        .toLowerCase();
      if (!stKey || seen.has(stKey)) continue;
      const stTurmaId = String((st as any).turmaId || (st as any).turma_id || (st as any).registrationData?.turmaId || '')
        .trim()
        .toLowerCase();
      const byId = Boolean(targetId && stTurmaId && stTurmaId === targetId);
      const byMatch = Boolean(
        doesStudentBelongToSchool(st, { id: params.schoolId, name: params.schoolName }) &&
          normCompare(normalizeClasseName(st.classeEtapaModulo || st.classe || '')) === targetCls &&
          normCompare(normalizeDesignacao(st.turma || '')) === targetTm
      );
      if (byId || byMatch) {
        seen.add(stKey);
        studentCount += 1;
      }
    }
  } catch {}

  // Professores atribuídos
  const teacherNames: string[] = [];
  try {
    const teachers = getStoredTeachers();
    for (const t of teachers) {
      if (!t || isSubdirectorOrNonTeachingRole(t)) continue;
      const tSchoolId = (t as any).schoolId || (t as any).school_id;
      const tSchoolName = (t as any).schoolName || (t as any).escola;
      if (!matchesSchoolScope(tSchoolId, tSchoolName, params.schoolId, params.schoolName)) continue;
      const hasAssignment = getEffectiveTeacherAssignments(t).some(
        (a) =>
          normCompare(normalizeClasseName(a.gradeClass || '')) === targetCls &&
          normCompare(normalizeDesignacao(a.turma || '')) === targetTm
      );
      const tName = String((t as any).name || t.nomeCompleto || '').trim();
      if (hasAssignment && tName) {
        teacherNames.push(tName);
      }
    }
  } catch {}

  // Mini-pautas gravadas localmente
  let miniPautaCount = 0;
  if (typeof localStorage !== 'undefined') {
    try {
      const rawMp = localStorage.getItem('sigre_teacher_mini_pautas_v1') || localStorage.getItem('ucore_mini_pautas_v1');
      if (rawMp) {
        const arr = JSON.parse(rawMp);
        if (Array.isArray(arr)) {
          miniPautaCount = arr.filter((mp: any) => {
            if (!mp) return false;
            const sameCls = normCompare(normalizeClasseName(mp.classe || '')) === targetCls;
            const sameTm = normCompare(normalizeDesignacao(mp.turma || '')) === targetTm;
            if (!sameCls || !sameTm) return false;
            if (!params.schoolName || isPlaceholderSchoolName(params.schoolName)) return true;
            return areSameCanonicalSchool(
              { id: mp.schoolId, name: mp.schoolName },
              { id: params.schoolId, name: params.schoolName }
            );
          }).length;
        }
      }
    } catch {}
  }

  return {
    studentCount,
    teacherCount: teacherNames.length,
    teacherNames: Array.from(new Set(teacherNames)),
    miniPautaCount,
  };
}

/**
 * Elimina uma turma de forma segura e persistida (servidor Express + Supabase + cache local),
 * desvinculando professores e (quando confirmado) alunos sem nunca apagar alunos nem notas.
 */
export async function deleteRealTurmaConfirmed(params: {
  turmaId: string;
  schoolId?: string;
  schoolName?: string;
  classe: string;
  turmaName: string;
  unlinkStudents?: boolean;
  user: UserAccount | null | undefined;
}): Promise<
  StructureWriteResult<{
    deletedId: string;
    affectedTeachers: number;
    affectedStudents: number;
  }>
> {
  if (!canManageSchoolStructureAndPautas(params.user)) {
    return {
      ok: false,
      error: 'Apenas o Director, Subdirector ou Administração podem apagar turmas.',
      code: 'FORBIDDEN',
    };
  }

  const targetId = String(params.turmaId || '').trim();
  if (!targetId) {
    return { ok: false, error: 'Identificador da turma inválido.' };
  }

  const normClsTarget = normCompare(normalizeClasseName(params.classe));
  const normTmTarget = normCompare(normalizeDesignacao(params.turmaName));
  const targetIdLow = targetId.toLowerCase();

  if (isSupabaseConfigured()) {
    const res = await supabaseDeleteConfirmed('turmas', targetId, { recordTombstone: true });
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Erro ao apagar turma na base de dados.',
      };
    }
    deleteSwrRecord('turmas', targetId);
    idbDeleteRecord('turmas', targetId);
  }

  let serverAffectedTeachers = 0;
  let serverAffectedStudents = 0;
  if (isExpressApiAvailable() && typeof fetch === 'function') {
    try {
      const qs = new URLSearchParams();
      if (params.classe) qs.set('classe', params.classe);
      if (params.turmaName) qs.set('turmaName', params.turmaName);
      if (params.schoolId) qs.set('schoolId', params.schoolId);
      if (params.schoolName) qs.set('schoolName', params.schoolName);
      if (params.unlinkStudents) qs.set('unlinkStudents', '1');
      const headers = await buildSigreAuthHeaders({ Accept: 'application/json' });
      const serverRes = await fetch(
        `/api/structure/turmas/${encodeURIComponent(targetId)}?${qs.toString()}`,
        {
          method: 'DELETE',
          headers,
        }
      );
      const ok = checkExpressApiResponse(serverRes);
      if (!ok && !isSupabaseConfigured()) {
        let errText = `Erro HTTP ${serverRes.status} ao apagar turma no servidor.`;
        try {
          const data = await serverRes.json();
          if (data?.error) errText = String(data.error);
        } catch {}
        return { ok: false, error: errText };
      }
      if (ok) {
        try {
          const data = await serverRes.json();
          serverAffectedTeachers = Number(data?.affectedTeachers || 0);
          serverAffectedStudents = Number(data?.affectedStudents || 0);
        } catch {}
      }
    } catch (err: any) {
      if (!isSupabaseConfigured()) {
        return {
          ok: false,
          error: err?.message || 'Erro de rede ao apagar turma no servidor.',
        };
      }
      console.warn('[SchoolStructure] Aviso ao eliminar turma no servidor:', err);
    }
  }

  // 1) Remover do cache local sigre_real_turmas_v1
  const allTurmas = getCachedRealTurmas(undefined, undefined, '');
  const nextTurmas = allTurmas.filter((t) => String(t.id || '').trim().toLowerCase() !== targetIdLow);
  writeTurmasLocal(nextTurmas);

  // 2) Remover referência em ucore_director_classes
  if (typeof window !== 'undefined') {
    try {
      const rawClasses = localStorage.getItem('ucore_director_classes');
      if (rawClasses) {
        const parsed = JSON.parse(rawClasses);
        if (Array.isArray(parsed)) {
          let changed = false;
          const cleaned = parsed.map((cls: any) => {
            if (!cls || typeof cls !== 'object') return cls;
            if (!matchesSchoolScope(cls.schoolId, cls.schoolName, params.schoolId, params.schoolName)) {
              return cls;
            }
            if (normCompare(normalizeClasseName(cls.name || cls.classe || '')) !== normClsTarget) {
              return cls;
            }
            const nextList = Array.isArray(cls.turmas)
              ? cls.turmas.filter((tn: any) => normCompare(normalizeDesignacao(String(tn || ''))) !== normTmTarget)
              : cls.turmas;
            const nextDetails = Array.isArray(cls.turmasDetails)
              ? cls.turmasDetails.filter(
                  (td: any) => normCompare(normalizeDesignacao(String(td?.name || td?.turma || ''))) !== normTmTarget
                )
              : cls.turmasDetails;
            const diff =
              (Array.isArray(cls.turmas) && nextList.length !== cls.turmas.length) ||
              (Array.isArray(cls.turmasDetails) && nextDetails.length !== cls.turmasDetails.length);
            if (!diff) return cls;
            changed = true;
            return {
              ...cls,
              turmas: nextList,
              turmasDetails: nextDetails,
            };
          });
          if (changed) {
            localStorage.setItem('ucore_director_classes', JSON.stringify(cleaned));
          }
        }
      }
    } catch {}

    // 3) Desvincular professores atribuídos localmente (nunca apaga docentes)
    let localAffectedTeachers = 0;
    try {
      const teacherKeys = ['ucore_director_teachers_v1', 'ucore_admin_teachers'];
      for (const key of teacherKeys) {
        const rawT = localStorage.getItem(key);
        if (!rawT) continue;
        const arr = JSON.parse(rawT);
        if (!Array.isArray(arr)) continue;
        let changed = false;
        const nextArr = arr.map((t: any) => {
          if (!t || !matchesSchoolScope(t.schoolId || t.school_id, t.schoolName || t.escola, params.schoolId, params.schoolName)) {
            return t;
          }
          const asg = Array.isArray(t.assignedTurmas) ? t.assignedTurmas : null;
          if (!asg || asg.length === 0) return t;
          const filtered = asg.filter(
            (a: any) =>
              !(
                normCompare(normalizeClasseName(a?.gradeClass || a?.classe || '')) === normClsTarget &&
                normCompare(normalizeDesignacao(a?.turma || '')) === normTmTarget
              )
          );
          if (filtered.length === asg.length) return t;
          changed = true;
          localAffectedTeachers += 1;
          return {
            ...t,
            assignedTurmas: filtered,
            _updatedAt: Date.now(),
          };
        });
        if (changed) {
          localStorage.setItem(key, JSON.stringify(nextArr));
        }
      }
      if (localAffectedTeachers > 0) {
        window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
      }
    } catch {}

    // 4) Desvincular alunos localmente quando confirmado (nunca apaga alunos)
    let localAffectedStudents = 0;
    if (params.unlinkStudents) {
      ['ucore_registered_students_v2', 'ucore_admin_students', 'ucore_director_students'].forEach((key) => {
        try {
          const rawS = localStorage.getItem(key);
          if (!rawS) return;
          const arr = JSON.parse(rawS);
          if (!Array.isArray(arr)) return;
          let changed = false;
          const nextArr = arr.map((st: any) => {
            if (!st) return st;
            const stTurmaId = String(st.turmaId || st.turma_id || st.registrationData?.turmaId || '')
              .trim()
              .toLowerCase();
            const byId = Boolean(targetIdLow && stTurmaId && stTurmaId === targetIdLow);
            const byName = Boolean(
              doesStudentBelongToSchool(st, { id: params.schoolId, name: params.schoolName }) &&
                normCompare(normalizeClasseName(st.classeEtapaModulo || st.classe || '')) === normClsTarget &&
                normCompare(normalizeDesignacao(st.turma || '')) === normTmTarget
            );
            if (!byId && !byName) return st;
            changed = true;
            localAffectedStudents += 1;
            return {
              ...st,
              turmaId: '',
              turma: 'Sem turma',
              registrationData: st.registrationData
                ? { ...st.registrationData, turmaId: '', turma: 'Sem turma' }
                : st.registrationData,
              _updatedAt: Date.now(),
            };
          });
          if (changed) {
            localStorage.setItem(key, JSON.stringify(nextArr));
          }
        } catch {}
      });
      if (localAffectedStudents > 0) {
        window.dispatchEvent(new CustomEvent('ucore-students-updated'));
      }
    }

    emitStructureUpdated({
      type: 'TURMA_DELETED',
      turmaId: targetId,
      classe: params.classe,
      turmaName: params.turmaName,
    });

    return {
      ok: true,
      data: {
        deletedId: targetId,
        affectedTeachers: Math.max(serverAffectedTeachers, localAffectedTeachers),
        affectedStudents: Math.max(serverAffectedStudents, localAffectedStudents),
      },
    };
  }

  return {
    ok: true,
    data: {
      deletedId: targetId,
      affectedTeachers: serverAffectedTeachers,
      affectedStudents: serverAffectedStudents,
    },
  };
}

/**
 * Confirma ou renomeia uma sala física (incluindo salas pendentes criadas na reconciliação)
 * e actualiza o nome da sala em todas as turmas ligadas sem perder professores nem alunos.
 */
export async function confirmOrRenameRoomConfirmed(params: {
  roomId: string;
  newRoomNumber: string;
  newRoomName?: string;
  tipo?: RealSchoolRoom['tipo'];
  user: UserAccount | null | undefined;
}): Promise<StructureWriteResult<RealSchoolRoom>> {
  if (!canManageSchoolStructureAndPautas(params.user)) {
    return {
      ok: false,
      error: 'Apenas o Director, Subdirector ou Administração podem confirmar ou editar salas.',
      code: 'FORBIDDEN',
    };
  }

  const cleanNum = String(params.newRoomNumber || '').trim();
  if (!cleanNum) {
    return { ok: false, error: 'Informe o número ou nome da sala (ex.: Sala 2).' };
  }

  const allRooms = getCachedRealRooms();
  const targetRoom = allRooms.find((r) => r.id === params.roomId);
  if (!targetRoom) {
    return { ok: false, error: 'Sala não encontrada.' };
  }

  const formattedNum = /^sala\s+/i.test(cleanNum) ? cleanNum : `Sala ${cleanNum}`;
  const formattedName = String(params.newRoomName || '').trim() || formattedNum;

  const saveRes = await saveRealRoomConfirmed({
    ...targetRoom,
    numero: formattedNum,
    nome: formattedName,
    tipo: params.tipo || targetRoom.tipo,
    salaPendenteConfirmacao: false,
    estado: 'activa',
  });

  if (!saveRes.ok || !saveRes.data) return saveRes;

  // Propagar novo nome da sala para todas as turmas ligadas à salaId
  const allTurmas = getCachedRealTurmas(undefined, undefined, '');
  const linked = allTurmas.filter((t) => t.salaId === params.roomId);
  for (const turma of linked) {
    await saveRealTurmaConfirmed(
      {
        ...turma,
        salaNome: formattedName,
      },
      { allowOverwriteExistingId: true }
    );
  }

  // Propagar nome derivado da sala para alunos ligados a essas turmas em localStorage
  if (linked.length > 0 && typeof window !== 'undefined') {
    const linkedTurmaIds = new Set(linked.map((t) => t.id));
    ['ucore_registered_students_v2', 'ucore_admin_students', 'ucore_director_students'].forEach((key) => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return;
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return;
        let changed = false;
        const nextArr = arr.map((st: any) => {
          const stTurmaId = st?.turmaId || st?.turma_id || st?.registrationData?.turmaId;
          if (stTurmaId && linkedTurmaIds.has(stTurmaId)) {
            changed = true;
            return {
              ...st,
              sala: formattedName,
              room: formattedName,
              salaId: params.roomId,
              registrationData: st.registrationData
                ? { ...st.registrationData, sala: formattedName, salaId: params.roomId }
                : st.registrationData,
            };
          }
          return st;
        });
        if (changed) localStorage.setItem(key, JSON.stringify(nextArr));
      } catch {}
    });
  }

  return saveRes;
}

// ---------------------------------------------------------------------------
// Lotação Real das Turmas (apenas matrículas activas contam!)
// ---------------------------------------------------------------------------

export function isStudentEnrollmentActive(st: any): boolean {
  if (!st) return false;
  const state = String(
    st.estadoMatricula ||
      st.estado_matricula ||
      st.statusAcademico ||
      st.registrationData?.estadoMatricula ||
      st.registrationData?.statusAcademico ||
      st.status ||
      'activa'
  )
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (
    state.includes('transferid') ||
    state.includes('desistent') ||
    state.includes('inativ') ||
    state.includes('cancelad') ||
    state.includes('anulad')
  ) {
    return false;
  }
  return true;
}

function getAllActiveStudentsForOccupancy(allStudentsProp?: Array<AdminStudent | StudentRegistrationData>): any[] {
  const storedStudents = getStoredStudents();
  const rawAdmin = typeof window !== 'undefined' ? localStorage.getItem('ucore_admin_students') : null;

  if (
    !allStudentsProp &&
    _cachedActiveStudentsList !== null &&
    _cachedActiveStudentsStoredRef === storedStudents &&
    _cachedActiveStudentsRawAdmin === rawAdmin
  ) {
    return _cachedActiveStudentsList;
  }

  const byId = new Map<string, any>();
  if (Array.isArray(allStudentsProp)) {
    for (const s of allStudentsProp as any[]) {
      if (s?.id) byId.set(s.id, s);
    }
  }
  for (const s of storedStudents) {
    if (s?.id && !byId.has(s.id)) byId.set(s.id, s);
  }
  if (rawAdmin) {
    try {
      const parsed = JSON.parse(rawAdmin);
      if (Array.isArray(parsed)) {
        for (const s of parsed) {
          if (s?.id && !byId.has(s.id)) byId.set(s.id, s);
        }
      }
    } catch {}
  }

  const active = Array.from(byId.values()).filter(isStudentEnrollmentActive);
  if (!allStudentsProp) {
    _cachedActiveStudentsStoredRef = storedStudents;
    _cachedActiveStudentsRawAdmin = rawAdmin;
    _cachedActiveStudentsList = active;
  }
  return active;
}

export function getRealTurmasWithOccupancy(params: {
  schoolId?: string;
  schoolName?: string;
  anoLectivo?: string;
  modalidade?: StudentModalidadeKey;
  classe?: string;
  curso?: string;
  regimePedagogico?: RegimePedagogico | string | null;
  nivelEnsino?: EducationLevelId | string | null;
  allStudents?: Array<AdminStudent | StudentRegistrationData>;
  excludeStudentId?: string;
  turmasPool?: RealSchoolTurma[];
  roomsPool?: RealSchoolRoom[];
}): RealTurmaWithOccupancy[] {
  const anoLectivo = params.anoLectivo || DEFAULT_ANO_LECTIVO;
  const rooms = params.roomsPool ?? getCachedRealRooms(params.schoolId, params.schoolName);
  const allTurmas =
    params.turmasPool ?? getCachedRealTurmas(params.schoolId, params.schoolName, anoLectivo);

  const targetClassNorm = params.classe ? normClasseCompare(params.classe) : '';
  const targetCursoNorm = params.curso ? normCompare(params.curso) : '';
  const targetRegime56 = params.classe
    ? resolveExplicitRegimeFor56({
        classe: params.classe,
        regimePedagogico: params.regimePedagogico,
        nivelEnsino: params.nivelEnsino,
      })
    : undefined;

  const filteredTurmas = allTurmas.filter((t) => {
    if (t.status === 'Inativa') return false;
    if (params.modalidade && t.modalidade && t.modalidade !== params.modalidade) {
      // Tolerar diferença de modalidade apenas quando a classe bate exacto (ex.: turmas reconciliadas)
      if (!targetClassNorm || normClasseCompare(t.classe) !== targetClassNorm) return false;
    }
    if (targetClassNorm && normClasseCompare(t.classe) !== targetClassNorm) return false;
    if (targetCursoNorm && t.curso && normCompare(t.curso) !== targetCursoNorm) return false;
    if (targetRegime56 && resolveTurmaOwnRegime(t) !== targetRegime56) return false;
    return true;
  });

  if (filteredTurmas.length === 0) return [];

  const roomById = new Map<string, RealSchoolRoom>();
  for (const r of rooms) {
    roomById.set(r.id, r);
  }

  const activeStudents = getAllActiveStudentsForOccupancy(params.allStudents);
  const allSchools = getRegisteredSchoolsFromStorage();

  const targetSchoolObj =
    params.schoolId || params.schoolName
      ? resolveCanonicalSchool(allSchools, {
          schoolId: params.schoolId,
          schoolName: params.schoolName,
        }) || ({ id: params.schoolId || '', name: params.schoolName || '' } as AdminSchool)
      : null;

  // Saber se a escola tem ambos os regimes na mesma (classe, designação) para evitar dupla contagem legada
  const regimesPerBaseKey = new Map<string, Set<RegimePedagogico>>();
  for (const t of allTurmas) {
    if (!t || t.status === 'Inativa' || !isFifthOrSixthClass(t.classe)) continue;
    const bk = `${normCompare(t.classe)}::${normCompare(t.designacao)}`;
    const set = regimesPerBaseKey.get(bk) || new Set<RegimePedagogico>();
    set.add(resolveTurmaOwnRegime(t));
    regimesPerBaseKey.set(bk, set);
  }

  // Single O(S) pass to bucket counts by turmaId + legacy fallback keys (isolados por regime na 5.ª/6.ª)
  const countByTurmaId = new Map<string, number>();
  const countByFallbackWithTurno = new Map<string, number>();
  const countByFallbackNoTurno = new Map<string, number>();

  for (const st of activeStudents) {
    if (params.excludeStudentId && st.id === params.excludeStudentId) continue;
    if (targetSchoolObj && targetSchoolObj.name && !doesStudentBelongToSchool(st, targetSchoolObj, allSchools)) {
      continue;
    }
    const stTurmaId = st.turmaId || st.turma_id || st.registrationData?.turmaId;
    if (stTurmaId) {
      countByTurmaId.set(stTurmaId, (countByTurmaId.get(stTurmaId) || 0) + 1);
      continue;
    }
    const stCls = normClasseCompare(st.classeEtapaModulo || st.classe || st.gradeClass || '');
    const stDesig = normCompare(normalizeDesignacao(st.turma || st.registrationData?.turma || ''));
    if (!stCls || !stDesig) continue;
    const baseKey = `${stCls}::${stDesig}`;
    const stRegimeToken = resolveExplicitRegimeFor56({
      classe: st.classeEtapaModulo || st.classe || st.gradeClass || '',
      regimePedagogico: st.regimePedagogico || st.regime_pedagogico || st.registrationData?.regimePedagogico,
      nivelEnsino: st.nivelEnsino || st.registrationData?.nivelEnsino,
    }) || 'ANY';
    const stTurnoRaw = st.turno || st.periodo || st.registrationData?.turno || st.registrationData?.periodo;
    if (stTurnoRaw) {
      const tKey = `${baseKey}::${stRegimeToken}::${normalizeTurno(stTurnoRaw)}`;
      countByFallbackWithTurno.set(tKey, (countByFallbackWithTurno.get(tKey) || 0) + 1);
    } else {
      const nKey = `${baseKey}::${stRegimeToken}`;
      countByFallbackNoTurno.set(nKey, (countByFallbackNoTurno.get(nKey) || 0) + 1);
    }
  }

  return filteredTurmas.map((turma) => {
    const room = roomById.get(turma.salaId) || null;
    const derivedTurma: RealSchoolTurma = room
      ? { ...turma, salaNome: room.nome }
      : turma;

    const baseKey = `${normClasseCompare(turma.classe)}::${normCompare(turma.designacao)}`;
    const turmaRegime = isFifthOrSixthClass(turma.classe) ? resolveTurmaOwnRegime(turma) : 'ANY';
    const allowAnyFallback =
      turmaRegime === 'ANY' ||
      turmaRegime === 'REGIME_REGULAR' ||
      (regimesPerBaseKey.get(baseKey)?.size || 0) <= 1;

    const fallbackWithTurno =
      (countByFallbackWithTurno.get(`${baseKey}::${turmaRegime}::${turma.turno}`) || 0) +
      (allowAnyFallback && turmaRegime !== 'ANY'
        ? countByFallbackWithTurno.get(`${baseKey}::ANY::${turma.turno}`) || 0
        : 0);
    const fallbackNoTurno =
      (countByFallbackNoTurno.get(`${baseKey}::${turmaRegime}`) || 0) +
      (allowAnyFallback && turmaRegime !== 'ANY'
        ? countByFallbackNoTurno.get(`${baseKey}::ANY`) || 0
        : 0);

    const count = (countByTurmaId.get(turma.id) || 0) + fallbackWithTurno + fallbackNoTurno;

    const maxCapacity = Math.max(1, Number(turma.capacidadeMaxima) || DEFAULT_TURMA_CAPACITY);
    return {
      turma: derivedTurma,
      room,
      activeCount: count,
      maxCapacity,
      remaining: Math.max(0, maxCapacity - count),
      isFull: count >= maxCapacity,
    };
  });
}

/**
 * Números declarados no registo da escola vs. salas/turmas reais criadas.
 * Deixa explícito que os números declarados NÃO geram turmas seleccionáveis.
 */
export function getSchoolDeclaredVsRealCounts(
  school: AdminSchool | null | undefined,
  realRooms: RealSchoolRoom[],
  realTurmas: RealSchoolTurma[]
): {
  declaredRooms: number | null;
  declaredTurmas: number | null;
  createdRooms: number;
  createdTurmas: number;
  pendingRoomsCount: number;
} {
  const infra = school?.registrationData?.infraestrutura;
  const declaredRoomsRaw =
    (infra?.salasDefinitivas || 0) + (infra?.salasProvisorias || 0) ||
    Number((school as any)?.totalRooms || 0);
  const declaredTurmasRaw = Number(
    (school as any)?.declaredTurmas ||
      (school as any)?.turmasPrevistas ||
      (school?.registrationData as any)?.turmasPrevistas ||
      0
  );

  return {
    declaredRooms: declaredRoomsRaw > 0 ? declaredRoomsRaw : null,
    declaredTurmas: declaredTurmasRaw > 0 ? declaredTurmasRaw : null,
    createdRooms: realRooms.filter((r) => !r.salaPendenteConfirmacao).length,
    createdTurmas: realTurmas.filter((t) => t.status !== 'Inativa').length,
    pendingRoomsCount: realRooms.filter((r) => r.salaPendenteConfirmacao).length,
  };
}

// ---------------------------------------------------------------------------
// Reconciliação Idempotente APENAS das Turmas de Professores Já Existentes
// ---------------------------------------------------------------------------

export async function reconcileExistingTeacherTurmas(
  schoolId: string | undefined,
  schoolName: string,
  anoLectivo: string = DEFAULT_ANO_LECTIVO
): Promise<ReconciliationSummary> {
  const summary: ReconciliationSummary = {
    reconciledCount: 0,
    createdTurmas: [],
    createdPendingRooms: [],
    mappedTeachers: [],
    remoteSyncErrors: [],
  };

  if (!schoolName || isPlaceholderSchoolName(schoolName)) {
    return summary;
  }

  let allSchools: AdminSchool[] = [];
  if (typeof window !== 'undefined') {
    try {
      const rawSc = localStorage.getItem('ucore_admin_schools');
      if (rawSc) {
        const parsed = JSON.parse(rawSc);
        if (Array.isArray(parsed)) allSchools = parsed;
      }
    } catch {}
  }

  const targetSchoolObj: AdminSchool =
    resolveCanonicalSchool(allSchools, { schoolId, schoolName }) ||
    ({ id: schoolId || '', name: schoolName } as AdminSchool);

  const canonicalSchoolId = targetSchoolObj.id || schoolId;
  const canonicalSchoolName = targetSchoolObj.name || schoolName;

  // Recolher todos os docentes reais desta escola (sem duplicar e excluindo subdirectores/secretários)
  const teacherCandidates = new Map<string, any>();
  const addCandidate = (t: any) => {
    if (!t) return;
    if (isSubdirectorOrNonTeachingRole(t)) return;
    if (String(t.status || 'Ativo').toLowerCase() === 'inativo') return;
    if (!doesTeacherBelongToSchool(t, targetSchoolObj, allSchools.length > 0 ? allSchools : undefined)) {
      return;
    }
    const key = String(t.id || t.email || t.nomeCompleto || t.name || '').trim().toLowerCase();
    if (!key) return;
    if (!teacherCandidates.has(key)) teacherCandidates.set(key, t);
  };

  getStoredTeachers().forEach(addCandidate);
  if (typeof window !== 'undefined') {
    ['ucore_director_teachers_v1', 'ucore_admin_teachers'].forEach((k) => {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) parsed.forEach(addCandidate);
      } catch {}
    });
  }

  // Agrupar docentes pela chave canónica da turma (vários professores na mesma turma -> UMA única turma real)
  interface GroupedTurmaSeed {
    identityKey: string;
    classe: string;
    designacao: string;
    modalidade: StudentModalidadeKey;
    turno: RealTurno;
    rawRoom: string;
    teacherIds: string[];
    teacherNames: string[];
  }

  const grouped = new Map<string, GroupedTurmaSeed>();

  teacherCandidates.forEach((teacher) => {
    const teacherId = String(teacher.id || '').trim();
    const teacherName = String(teacher.nomeCompleto || teacher.name || 'Professor').trim();
    const effectiveAssignments = getEffectiveTeacherAssignments(teacher);

    const refs: Array<{ gradeClass: string; turma: string; room?: string; shift?: string }> = [];
    if (effectiveAssignments.length > 0) {
      effectiveAssignments.forEach((a) => {
        refs.push({
          gradeClass: a.gradeClass,
          turma: a.turma,
          room: a.room,
          shift: a.shift,
        });
      });
    } else if (teacher.gradeClass) {
      refs.push({
        gradeClass: teacher.gradeClass,
        turma: teacher.turma || '',
        room: teacher.room,
        shift: teacher.shift || teacher.primaryShift,
      });
    }

    refs.forEach((ref) => {
      const parsed = parseTeacherTurmaReference(ref.gradeClass, ref.turma);
      if (!parsed) return;
      const turno = normalizeTurno(ref.shift);
      const identityKey = buildTurmaIdentityKey({
        schoolId: canonicalSchoolId,
        schoolName: canonicalSchoolName,
        anoLectivo,
        modalidade: parsed.modalidade,
        classe: parsed.classe,
        curso: '',
        designacao: parsed.designacao,
        turno,
      });

      const cleanRoom = String(ref.room || '').trim();
      const validRoom =
        cleanRoom && !/^(a definir|definir|por definir|---|n\/a)$/i.test(cleanRoom)
          ? cleanRoom
          : '';

      const existing = grouped.get(identityKey);
      if (existing) {
        if (teacherId && !existing.teacherIds.includes(teacherId)) existing.teacherIds.push(teacherId);
        if (teacherName && !existing.teacherNames.includes(teacherName)) existing.teacherNames.push(teacherName);
        if (!existing.rawRoom && validRoom) existing.rawRoom = validRoom;
      } else {
        grouped.set(identityKey, {
          identityKey,
          classe: parsed.classe,
          designacao: parsed.designacao,
          modalidade: parsed.modalidade,
          turno,
          rawRoom: validRoom,
          teacherIds: teacherId ? [teacherId] : [],
          teacherNames: teacherName ? [teacherName] : [],
        });
      }
    });
  });

  if (grouped.size === 0) return summary;

  // Carregar estado actual (incluindo Supabase) para garantir idempotência total (zero duplicação ao dar F5)
  const { rooms: currentRooms, turmas: currentTurmas } = await fetchRealRoomsAndTurmas(
    canonicalSchoolId,
    canonicalSchoolName,
    anoLectivo
  );

  const roomsWorking = [...currentRooms];
  const turmasWorking = [...currentTurmas];

  for (const seed of grouped.values()) {
    const existingTurma = turmasWorking.find(
      (t) =>
        buildTurmaIdentityKey({
          schoolId: t.schoolId || canonicalSchoolId,
          schoolName: t.schoolName || canonicalSchoolName,
          anoLectivo: t.anoLectivo,
          modalidade: t.modalidade,
          classe: t.classe,
          curso: t.curso,
          designacao: t.designacao,
          turno: t.turno,
          regimePedagogico: t.regimePedagogico || t.regime_pedagogico,
          nivelEnsino: t.nivelEnsino,
        }) === seed.identityKey
    );

    if (existingTurma) {
      // Se já existe a turma, apenas enriquecer teacherIds/teacherNames se faltar algum professor
      const mergedIds = Array.from(new Set([...existingTurma.teacherIds, ...seed.teacherIds]));
      const mergedNames = Array.from(new Set([...existingTurma.teacherNames, ...seed.teacherNames]));
      const changed =
        mergedIds.length !== existingTurma.teacherIds.length ||
        mergedNames.length !== existingTurma.teacherNames.length;
      if (changed) {
        const upd = await saveRealTurmaConfirmed(
          {
            ...existingTurma,
            teacherIds: mergedIds,
            teacherNames: mergedNames,
          },
          { allowOverwriteExistingId: true }
        );
        if (!upd.ok && upd.error) summary.remoteSyncErrors.push(upd.error);
      }
      continue;
    }

    // Resolver ou criar sala física (ou sala pendente de confirmação se professor não tinha sala)
    let targetRoom: RealSchoolRoom | undefined;
    let isPendingRoom = false;

    if (seed.rawRoom) {
      targetRoom = roomsWorking.find(
        (r) => normCompare(r.nome) === normCompare(seed.rawRoom) || normCompare(r.numero) === normCompare(seed.rawRoom)
      );
      if (!targetRoom) {
        const roomLabel = /^sala\s+/i.test(seed.rawRoom) ? seed.rawRoom : `Sala ${seed.rawRoom}`;
        const roomRes = await saveRealRoomConfirmed({
          id: buildDeterministicRoomId(canonicalSchoolId, canonicalSchoolName, anoLectivo, roomLabel),
          schoolId: canonicalSchoolId,
          schoolName: canonicalSchoolName,
          anoLectivo,
          nome: roomLabel,
          numero: roomLabel,
          tipo: 'Regular',
          salaPendenteConfirmacao: false,
          estado: 'activa',
        });
        if (roomRes.ok && roomRes.data) {
          targetRoom = roomRes.data;
          roomsWorking.push(roomRes.data);
        } else if (roomRes.error) {
          summary.remoteSyncErrors.push(roomRes.error);
          continue;
        }
      }
    } else {
      isPendingRoom = true;
      const pendingLabel = `Sala por definir — ${seed.classe} ${seed.designacao}`;
      const pendingId = buildDeterministicRoomId(
        canonicalSchoolId,
        canonicalSchoolName,
        anoLectivo,
        `pendente-${seed.classe}-${seed.designacao}-${seed.turno}`
      );
      targetRoom = roomsWorking.find((r) => r.id === pendingId);
      if (!targetRoom) {
        const roomRes = await saveRealRoomConfirmed({
          id: pendingId,
          schoolId: canonicalSchoolId,
          schoolName: canonicalSchoolName,
          anoLectivo,
          nome: pendingLabel,
          numero: 'Por definir',
          tipo: 'Regular',
          salaPendenteConfirmacao: true,
          estado: 'activa',
        });
        if (roomRes.ok && roomRes.data) {
          targetRoom = roomRes.data;
          roomsWorking.push(roomRes.data);
          summary.createdPendingRooms.push(roomRes.data);
        } else if (roomRes.error) {
          summary.remoteSyncErrors.push(roomRes.error);
          continue;
        }
      }
    }

    if (!targetRoom) continue;

    const turmaId = buildDeterministicTurmaId({
      schoolId: canonicalSchoolId,
      schoolName: canonicalSchoolName,
      anoLectivo,
      modalidade: seed.modalidade,
      classe: seed.classe,
      curso: '',
      designacao: seed.designacao,
      turno: seed.turno,
    });

    const turmaRes = await saveRealTurmaConfirmed({
      id: turmaId,
      schoolId: canonicalSchoolId,
      schoolName: canonicalSchoolName,
      anoLectivo,
      salaId: targetRoom.id,
      salaNome: targetRoom.nome,
      modalidade: seed.modalidade,
      classe: seed.classe,
      curso: '',
      designacao: seed.designacao,
      turno: seed.turno,
      capacidadeMaxima: DEFAULT_TURMA_CAPACITY,
      origemReconciliacao: true,
      teacherIds: seed.teacherIds,
      teacherNames: seed.teacherNames,
      status: 'Ativa',
    });

    if (turmaRes.ok && turmaRes.data) {
      turmasWorking.push(turmaRes.data);
      summary.createdTurmas.push(turmaRes.data);
      summary.reconciledCount += 1;
      seed.teacherNames.forEach((tn, idx) => {
        summary.mappedTeachers.push({
          teacherId: seed.teacherIds[idx] || '',
          teacherName: tn,
          turmaLabel: `${seed.classe} ${seed.designacao} (${seed.turno})`,
          roomLabel: targetRoom!.nome,
          pendingRoom: isPendingRoom,
        });
      });
    } else if (turmaRes.error) {
      summary.remoteSyncErrors.push(turmaRes.error);
    }
  }

  return summary;
}

// ---------------------------------------------------------------------------
// Matrícula Transaccional com Verificação de Limite no Servidor
// ---------------------------------------------------------------------------

export async function enrollStudentWithCapacityGuard(params: {
  studentId: string;
  turmaId: string;
  payload: Record<string, any>;
  isEditing: boolean;
}): Promise<StructureWriteResult<{ activeCount?: number; maxCapacity?: number; salaNome?: string }>> {
  const { studentId, turmaId, payload, isEditing } = params;
  if (!turmaId) {
    return {
      ok: false,
      error: 'Seleccione uma turma real antes de concluir a matrícula.',
      code: 'TURMA_OBRIGATORIA',
    };
  }

  // 1. Tentar RPC transaccional anti-race condition no Supabase (matricular_aluno_com_limite)
  if (isSupabaseConfigured() && !isRpcMarkedUnavailable('matricular_aluno_com_limite')) {
    const client = getSupabaseClient();
    if (client) {
      try {
        const { data, error } = await client.rpc('matricular_aluno_com_limite', {
          p_student_id: studentId,
          p_turma_id: turmaId,
          p_payload: payload,
          p_is_editing: isEditing,
        });
        if (!error && data?.ok) {
          markScopeWriteConfirmed('students');
          markScopeWriteConfirmed('turmas');
          markEntityCloudSynced('students', studentId);
          const confirmedStudent = { id: studentId, ...(data.data || payload) };
          upsertSwrRecord('students', confirmedStudent);
          idbUpsertRecord('students', confirmedStudent);
          return {
            ok: true,
            data: {
              activeCount: Number(data.active_count || 0),
              maxCapacity: Number(data.capacidade_maxima || DEFAULT_TURMA_CAPACITY),
              salaNome: data.sala_nome,
            },
          };
        }
        if (error) {
          const msg = String(error.message || '');
          // Se a RPC recusou por lotação real, parar imediatamente!
          if (msg.includes('TURMA_LOTADA')) {
            return {
              ok: false,
              error: msg.replace(/^.*TURMA_LOTADA:\s*/i, '') || 'Esta turma atingiu o limite máximo de alunos.',
              code: 'TURMA_LOTADA',
            };
          }
          // Se a RPC ainda não existe no Supabase (migração SQL ainda não aplicada), memorizar por 24h em localStorage e usar escrita directa
          const isMissingRpc =
            error.code === '42883' ||
            error.code === 'PGRST202' ||
            msg.toLowerCase().includes('could not find the function') ||
            msg.toLowerCase().includes('does not exist');
          if (isMissingRpc) {
            markRpcUnavailable('matricular_aluno_com_limite');
          } else {
            return {
              ok: false,
              error: `Erro ao confirmar matrícula no Supabase: ${msg}`,
              code: error.code,
            };
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (msg.includes('TURMA_LOTADA')) {
          return { ok: false, error: msg, code: 'TURMA_LOTADA' };
        }
      }
    }
  }

  // 2. Fallback controlado com verificação de lotação actualizada (nunca permite ultrapassar limite)
  const turmas = getCachedRealTurmas(undefined, undefined, '');
  const targetTurma = turmas.find((t) => t.id === turmaId);
  if (!targetTurma) {
    return {
      ok: false,
      error: 'A turma seleccionada não foi encontrada. Actualize a lista de turmas.',
      code: 'TURMA_NAO_ENCONTRADA',
    };
  }

  const occupancyList = getRealTurmasWithOccupancy({
    schoolId: targetTurma.schoolId,
    schoolName: targetTurma.schoolName,
    anoLectivo: targetTurma.anoLectivo,
    excludeStudentId: isEditing ? studentId : undefined,
    turmasPool: [targetTurma],
  });
  const occ = occupancyList[0];
  if (occ && occ.isFull) {
    return {
      ok: false,
      error: `A turma ${targetTurma.nome} atingiu o limite máximo (${occ.activeCount}/${occ.maxCapacity}).`,
      code: 'TURMA_LOTADA',
    };
  }

  const prevPayloadTs = Math.max(
    Number(payload?._updatedAt || 0),
    Date.parse(String(payload?.updatedAt || '')) || 0
  );
  const nowEnrollTs = prevPayloadTs > 1_000_000_000_000 ? Math.max(prevPayloadTs + 1000, Date.now()) : Date.now();
  const nowEnrollIso = new Date(nowEnrollTs).toISOString();
  const enrolledPayload = {
    ...payload,
    id: studentId,
    turmaId,
    salaId: targetTurma.salaId,
    sala: occ?.room?.nome || targetTurma.salaNome,
    room: occ?.room?.nome || targetTurma.salaNome,
    estadoMatricula: payload.estadoMatricula || 'activa',
    _updatedAt: nowEnrollTs,
    updatedAt: nowEnrollIso,
  };

  if (isSupabaseConfigured()) {
    const res = await supabaseSetDocDetailed('students', studentId, enrolledPayload);
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Erro ao guardar matrícula no Supabase.',
        code: res.code,
      };
    }
    markScopeWriteConfirmed('students');
    markEntityCloudSynced('students', studentId);
    const savedStudent = { ...enrolledPayload, id: studentId };
    upsertSwrRecord('students', savedStudent);
    idbUpsertRecord('students', savedStudent);
  } else if (isExpressApiAvailable() && typeof fetch === 'function') {
    try {
      const serverRes = await fetch('/api/network/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Sigre-Client-Request': 'sigre-quessua-2026',
        },
        body: JSON.stringify({ students: [enrolledPayload], preferIncoming: true, syncImmediate: true }),
      });
      if (!checkExpressApiResponse(serverRes)) {
        return {
          ok: false,
          error: `Erro HTTP ${serverRes.status} ao guardar matrícula na base de dados.`,
        };
      }
      markScopeWriteConfirmed('students');
      markEntityCloudSynced('students', studentId);
      upsertSwrRecord('students', enrolledPayload);
      idbUpsertRecord('students', enrolledPayload);
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Erro de rede ao guardar matrícula na base de dados.',
      };
    }
  }

  return {
    ok: true,
    data: {
      activeCount: (occ?.activeCount || 0) + 1,
      maxCapacity: occ?.maxCapacity || targetTurma.capacidadeMaxima,
      salaNome: occ?.room?.nome || targetTurma.salaNome,
    },
  };
}
