import type { AdminSchool, AdminStudent, AdminTeacher } from '../types';
import { getSupabaseClient, hasActiveSupabaseAuthSession, isSupabaseFirebaseJwtEnabled } from '../supabase';
import {
  ensureRelaySessionIfExpress,
  isAnonOrJwtAuthError,
  shouldRelayViaSigreServer,
  supabaseFetchCollectionCount,
  type SupabaseFilter,
} from './supabaseSync';
import { getSubdirectorRoleProfile } from './teacherStorage';
import { doesStudentBelongToSchool, doesTeacherBelongToSchool, resolveCanonicalSchool } from './schoolMatcher';
import { buildStudentAttendanceStatsMap } from './attendanceStorage';

/**
 * Checks whether a turma or grade-class string is a placeholder or administrative role
 * rather than a real active turma / class.
 */
export function isPlaceholderTurmaOrClass(label?: string): boolean {
  const norm = (label || '').trim().toLowerCase();
  if (!norm || norm === '—' || norm === '-' || norm === '--' || norm === '---' || norm === 'n/a') {
    return true;
  }
  return (
    norm.includes('sem turma') ||
    norm.includes('sem classe') ||
    norm.includes('a definir') ||
    norm.includes('por atribuir') ||
    norm.includes('coordenacao') ||
    norm.includes('coordenação') ||
    norm.includes('administracao') ||
    norm.includes('administração') ||
    norm.includes('direcao') ||
    norm.includes('direcção') ||
    norm.includes('financas') ||
    norm.includes('finanças') ||
    norm.includes('secretaria')
  );
}

/**
 * Normalizes a class label (e.g. "1ª Classe", "1.ª Classe", "1a") into a canonical key.
 */
function normalizeClassKey(raw?: string): string {
  const s = (raw || '').trim();
  if (!s || isPlaceholderTurmaOrClass(s)) return '';
  const lower = s.toLowerCase();
  if (lower.includes('inicia') || lower.includes('pré') || lower.includes('pre')) {
    return 'iniciacao';
  }
  const m = lower.match(/(\d{1,2})/);
  if (m) return `${m[1]}a-classe`;
  return lower.replace(/\s+/g, ' ');
}

/**
 * Normalizes a turma label (e.g. "Turma A", "A", "turma a") into a canonical key.
 */
function normalizeTurmaKey(raw?: string): string {
  const s = (raw || '').trim();
  if (!s || isPlaceholderTurmaOrClass(s)) return '';
  const stripped = s.replace(/^turma\s+/i, '').trim().toLowerCase();
  if (!stripped || isPlaceholderTurmaOrClass(stripped)) return '';
  return stripped;
}

/**
 * Resolves a canonical school key so slight school-name variations never double-count the same turma.
 */
function resolveSchoolKey(
  schoolId?: string,
  schoolName?: string,
  schools?: AdminSchool[]
): string {
  if (schools && schools.length > 0 && (schoolId || schoolName)) {
    const matched = resolveCanonicalSchool(schools, { schoolId, schoolName });
    if (matched) return (matched.id || matched.name).trim().toLowerCase();
  }
  return (schoolId || schoolName || 'rede').trim().toLowerCase();
}

/**
 * Filters a teacher list down to real active teaching professors only
 * (excludes Subdirectores Pedagógicos/Administrativos, Secretários Escolares, and Inativos).
 */
export function getRealActiveTeachingProfessors(teachers: AdminTeacher[]): AdminTeacher[] {
  return (teachers || []).filter((t) => {
    if (!t) return false;
    if (String(t.status || 'Ativo').toLowerCase() === 'inativo') return false;
    return !getSubdirectorRoleProfile(t).isNonTeaching;
  });
}

/**
 * Counts real active teaching professors only.
 */
export function countRealActiveTeachers(teachers: AdminTeacher[]): number {
  return getRealActiveTeachingProfessors(teachers).length;
}

/**
 * Single Source of Truth for counting canonical schools across all dashboards and admin pages.
 */
export function countCanonicalSchools(schools: AdminSchool[]): number {
  const seen = new Set<string>();
  (schools || []).forEach((s) => {
    if (!s) return;
    const key = (s.id || s.name || '').trim().toLowerCase();
    if (key) seen.add(key);
  });
  return seen.size;
}

/**
 * Single Source of Truth for counting canonical directors across all dashboards and admin pages.
 * Counts unique active/registered directors from the directors list; falls back to schools with assigned directorName only if directors list is empty.
 */
export function countCanonicalDirectors(
  directors?: Array<{ id?: string; name?: string; email?: string; schoolName?: string }>,
  schools?: AdminSchool[]
): number {
  if (Array.isArray(directors) && directors.length > 0) {
    const seen = new Set<string>();
    directors.forEach((d) => {
      if (!d) return;
      const key = (d.id || d.email || `${d.name || ''}::${d.schoolName || ''}`).trim().toLowerCase();
      if (key) seen.add(key);
    });
    return seen.size;
  }
  if (Array.isArray(schools) && schools.length > 0) {
    return schools.filter((s) => Boolean(s?.directorName && s.directorName.trim() && s.directorName.trim().toLowerCase() !== 'a designar')).length;
  }
  return 0;
}

/**
 * Single Source of Truth for counting canonical registered students across all dashboards and admin pages.
 */
export function countCanonicalStudents(students: AdminStudent[]): number {
  const seen = new Set<string>();
  (students || []).forEach((st, idx) => {
    if (!st) return;
    const key = (st.id || `${st.name || ''}::${st.schoolName || ''}::${idx}`).trim().toLowerCase();
    if (key) seen.add(key);
  });
  return seen.size;
}

export interface CanonicalStudentsCountFilters {
  schoolId?: string;
  schoolName?: string;
  classe?: string;
  turma?: string;
  status?: string;
}

/**
 * Exact server-side Supabase student count using `.select('*', { count: 'exact', head: true })`
 * without downloading rows. Falls back to `null` if Supabase is unavailable or errors.
 */
export async function fetchCanonicalStudentsCountFromSupabase(
  filters?: CanonicalStudentsCountFilters
): Promise<number | null> {
  const buildFilterArr = (): SupabaseFilter[] => {
    const arr: SupabaseFilter[] = [];
    if (filters?.schoolId) arr.push({ field: 'schoolId', op: '==', value: filters.schoolId.trim() });
    if (filters?.schoolName) arr.push({ field: 'schoolName', op: '==', value: filters.schoolName.trim() });
    if (filters?.classe) arr.push({ field: 'classe', op: '==', value: filters.classe.trim() });
    if (filters?.turma) arr.push({ field: 'turma', op: '==', value: filters.turma.trim() });
    if (filters?.status) arr.push({ field: 'status', op: '==', value: filters.status.trim() });
    return arr;
  };
  await ensureRelaySessionIfExpress(2000);
  if (shouldRelayViaSigreServer()) {
    const count = await supabaseFetchCollectionCount('students', buildFilterArr(), { returnNegativeOnError: true });
    return count >= 0 ? count : null;
  }
  if (isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) {
    return null;
  }
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    let query = client.from('students').select('id', { count: 'exact', head: true });
    if (filters?.schoolId) query = query.eq('school_id', filters.schoolId.trim());
    if (filters?.schoolName) query = query.eq('school_name', filters.schoolName.trim());
    if (filters?.classe) query = query.eq('classe', filters.classe.trim());
    if (filters?.turma) query = query.eq('turma', filters.turma.trim());
    if (filters?.status) query = query.eq('status', filters.status.trim());
    const { count, error } = await query;
    if (error) {
      if (isAnonOrJwtAuthError(error)) {
        const relayCnt = await supabaseFetchCollectionCount('students', buildFilterArr(), { returnNegativeOnError: true });
        return relayCnt >= 0 ? relayCnt : null;
      }
      if (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV) {
        console.error('[networkCounts] Falha ao contar alunos no Supabase:', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
      }
      return null;
    }
    return Number(count ?? 0);
  } catch (err: any) {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV) {
      console.error('[networkCounts] Erro inesperado ao contar alunos no Supabase:', err?.message || err);
    }
    return null;
  }
}

export interface RealTurmasBreakdown {
  activeTurmasCount: number;
  activeClassesCount: number;
  declaredTurmasCount: number;
  turmasSet: Set<string>;
  classesSet: Set<string>;
  turmasByShift: { manha: number; tarde: number; noite: number };
}

/**
 * Single Source of Truth for counting REAL active turmas in the system.
 *
 * Counts ONLY turmas that actually exist via:
 * 1) Real active teaching professors with assigned turmas (`assignedTurmas` or valid legacy `turma`).
 * 2) Real registered students enrolled in a valid non-placeholder turma.
 *
 * NEVER inflates the active count with `school.turmasCount` (which is only the declared SIGE census capacity).
 * Declared capacity is returned separately as `declaredTurmasCount` for transparent progress display.
 */
export function countRealActiveTurmas(
  teachers: AdminTeacher[],
  students: AdminStudent[],
  options?: {
    schools?: AdminSchool[];
    allKnownSchools?: AdminSchool[];
  }
): RealTurmasBreakdown {
  const schools = options?.schools || [];
  const lookupSchools = options?.allKnownSchools || schools;
  const turmasSet = new Set<string>();
  const classesSet = new Set<string>();
  const shiftMap = new Map<string, 'manha' | 'tarde' | 'noite'>();

  const normalizeShift = (raw?: string): 'manha' | 'tarde' | 'noite' => {
    const s = (raw || '').trim().toLowerCase();
    if (s.includes('noit') || s.includes('pós') || s.includes('pos')) return 'noite';
    if (s.includes('tard') || s.includes('vesp')) return 'tarde';
    return 'manha';
  };

  const registerTurma = (
    schoolKey: string,
    rawClass?: string,
    rawTurma?: string,
    rawShift?: string
  ) => {
    const tKey = normalizeTurmaKey(rawTurma);
    if (!tKey) return;
    const cKey = normalizeClassKey(rawClass);
    if (cKey) {
      classesSet.add(cKey);
    }
    const fullKey = `${schoolKey}::${cKey || 'geral'}::${tKey}`;
    turmasSet.add(fullKey);
    if (!shiftMap.has(fullKey)) {
      shiftMap.set(fullKey, normalizeShift(rawShift));
    }
  };

  // 1. Real active teaching professors
  const activeTeachers = getRealActiveTeachingProfessors(teachers);
  activeTeachers.forEach((tch) => {
    const sKey = resolveSchoolKey(
      tch.schoolId || tch.registrationData?.escolaId,
      tch.schoolName || tch.registrationData?.nomeEscola,
      lookupSchools
    );
    const assigned = Array.isArray(tch.assignedTurmas) ? tch.assignedTurmas : [];
    const explicitlyCleared = Boolean((tch as any)._clearAssignments);

    const teacherShift = (tch as any).shift || (tch.registrationData as any)?.primaryShift;
    if (assigned.length > 0) {
      assigned.forEach((at) => {
        if (!at) return;
        registerTurma(
          sKey,
          at.gradeClass || (at as any).classe,
          at.turma,
          at.shift || (at as any).turno || teacherShift
        );
      });
    } else if (!explicitlyCleared) {
      const legacyTurma = (tch.turma || '').trim();
      const legacyClass = (tch.gradeClass || '').trim();
      if (
        legacyTurma &&
        !isPlaceholderTurmaOrClass(legacyTurma) &&
        !isPlaceholderTurmaOrClass(legacyClass)
      ) {
        registerTurma(sKey, legacyClass, legacyTurma, teacherShift);
      }
    }
  });

  // 2. Real registered students
  (students || []).forEach((st) => {
    if (!st) return;
    const rawTurma = (st.turma || st.registrationData?.turma || '').trim();
    const rawClass = (
      st.gradeClass ||
      st.registrationData?.classeEtapaModulo ||
      st.registrationData?.classe ||
      ''
    ).trim();
    if (!rawTurma || isPlaceholderTurmaOrClass(rawTurma)) return;

    const sKey = resolveSchoolKey(
      st.schoolId || st.registrationData?.schoolId,
      st.schoolName || st.registrationData?.escola || st.registrationData?.nomeEscola,
      lookupSchools
    );
    const rawShift =
      (st as any).shift ||
      (st.registrationData as any)?.turno ||
      (st.registrationData as any)?.periodo;
    registerTurma(sKey, rawClass, rawTurma, rawShift);
  });

  const turmasByShift = { manha: 0, tarde: 0, noite: 0 };
  shiftMap.forEach((sh) => {
    turmasByShift[sh]++;
  });

  const declaredTurmasCount = schools.reduce((acc, s) => acc + (Number(s.turmasCount) || 0), 0);

  return {
    activeTurmasCount: turmasSet.size,
    activeClassesCount: classesSet.size,
    declaredTurmasCount,
    turmasSet,
    classesSet,
    turmasByShift,
  };
}

/**
 * Counts real active turmas and teachers for a single school, using canonical school matching.
 */
export function getSchoolRealOperationalCounts(
  school: AdminSchool,
  teachers: AdminTeacher[],
  students: AdminStudent[],
  allKnownSchools: AdminSchool[]
) {
  const scTeachers = getRealActiveTeachingProfessors(teachers).filter((t) =>
    doesTeacherBelongToSchool(t as any, school, allKnownSchools)
  );
  const scStudents = (students || []).filter((st) =>
    doesStudentBelongToSchool(st as any, school, allKnownSchools)
  );
  const turmas = countRealActiveTurmas(scTeachers, scStudents, {
    schools: [school],
    allKnownSchools,
  });

  return {
    activeTeachersCount: scTeachers.length,
    declaredTeachersCount:
      Number(school.registrationData?.pessoal?.totalDocentesProfessores) ||
      Number(school.teachersCount) ||
      0,
    activeStudentsCount: scStudents.length,
    declaredStudentsCount:
      Number(school.registrationData?.pessoal?.totalAlunosDeclarados) ||
      Number(school.declaredStudentsCount) ||
      0,
    activeTurmasCount: turmas.activeTurmasCount,
    declaredTurmasCount: turmas.declaredTurmasCount,
    activeClassesCount: turmas.activeClassesCount,
    roomsCount: Number(school.roomsCount) || Number(school.registrationData?.infraestrutura?.totalSalas) || 0,
    scTeachers,
    scStudents,
    turmasByShift: turmas.turmasByShift,
  };
}

/**
 * Resolves whether a student actually possesses a civil identification document.
 */
export function hasValidStudentDocument(student: AdminStudent): boolean {
  const regAny = (student.registrationData || {}) as any;
  const docType = String(student.documentType || regAny.tipoDocumento || '').trim().toLowerCase();
  if (docType.includes('sem documento') || docType === 'nenhum' || docType === 'pendente') {
    return false;
  }
  if (typeof student.hasDocuments === 'boolean') return student.hasDocuments;
  if (typeof regAny.possuiDocumento === 'boolean') return regAny.possuiDocumento;
  if (docType.length > 0) return true;
  const docNum = String(student.numeroDocumento || regAny.numeroDocumento || '').trim();
  return docNum.length > 0 && docNum !== '—' && docNum !== '-';
}

/**
 * Counts real civil documentation statistics directly from registered students.
 */
export function countRealStudentDocuments(students: AdminStudent[]) {
  let withDocs = 0;
  let withoutDocs = 0;
  let withDocsFemale = 0;
  let withDocsMale = 0;
  let withoutDocsFemale = 0;
  let withoutDocsMale = 0;

  (students || []).forEach((s) => {
    const isF = String(s.gender || (s.registrationData as any)?.genero || '')
      .trim()
      .toUpperCase()
      .startsWith('F');
    if (hasValidStudentDocument(s)) {
      withDocs++;
      if (isF) withDocsFemale++;
      else withDocsMale++;
    } else {
      withoutDocs++;
      if (isF) withoutDocsFemale++;
      else withoutDocsMale++;
    }
  });

  const total = withDocs + withoutDocs;
  const rate = total > 0 ? Math.round((withDocs / total) * 100) : 0;

  return {
    total,
    withDocs,
    withoutDocs,
    female: withDocsFemale + withoutDocsFemale,
    male: withDocsMale + withoutDocsMale,
    withDocsFemale,
    withDocsMale,
    withoutDocsFemale,
    withoutDocsMale,
    rate,
  };
}

/**
 * Computes honest approval rate (%) from real students (or real non-zero school records, never fake 85%).
 */
export function computeRealApprovalRate(
  students: AdminStudent[],
  schools: AdminSchool[] = []
): number {
  if (students && students.length > 0) {
    const passing = students.filter((s) => {
      const raw = Number(s.performanceScore ?? (s as any).averageGrade ?? 0);
      if (!Number.isFinite(raw) || raw <= 0) return false;
      const pct = raw <= 10 ? raw * 10 : raw <= 20 ? raw * 5 : raw;
      return pct >= 50;
    }).length;
    const evaluated = students.filter((s) => {
      const raw = Number(s.performanceScore ?? (s as any).averageGrade ?? 0);
      return Number.isFinite(raw) && raw > 0;
    }).length;
    if (evaluated > 0) {
      return Math.round((passing / evaluated) * 100);
    }
    return 0;
  }

  const schoolsWithData = (schools || []).filter((s) => Number(s.performanceRate) > 0);
  if (schoolsWithData.length > 0) {
    return Math.round(
      schoolsWithData.reduce((acc, s) => acc + Number(s.performanceRate), 0) /
        schoolsWithData.length
    );
  }
  return 0;
}

/**
 * Computes honest attendance rate (%) from real students (or real non-zero school records, never fake 95%).
 */
export function computeRealAttendanceRate(
  students: AdminStudent[],
  schools: AdminSchool[] = []
): number {
  if (students && students.length > 0) {
    const attMap = buildStudentAttendanceStatsMap();
    const resolveRate = (s: AdminStudent): number | null => {
      const byId = s.id ? attMap.byId.get(s.id) : undefined;
      if (byId && byId.rate !== null) return byId.rate;
      const nk = String(s.name || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');
      const byName = nk ? attMap.byName.get(nk) : undefined;
      if (byName && byName.rate !== null) return byName.rate;
      const fallback = Number(s.presenceRate ?? (s as any).attendanceRate ?? 0);
      return Number.isFinite(fallback) && fallback > 0 ? fallback : null;
    };

    let sum = 0;
    let count = 0;
    for (const s of students) {
      const r = resolveRate(s);
      if (r !== null) {
        sum += r;
        count++;
      }
    }
    if (count > 0) {
      return Number((sum / count).toFixed(1));
    }
    return 0;
  }

  const schoolsWithData = (schools || []).filter((s) => Number(s.attendanceRate) > 0);
  if (schoolsWithData.length > 0) {
    const sum = schoolsWithData.reduce((acc, s) => acc + Number(s.attendanceRate), 0);
    return Number((sum / schoolsWithData.length).toFixed(1));
  }
  return 0;
}
