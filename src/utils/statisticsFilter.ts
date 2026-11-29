import type { AdminSchool, AdminTeacher, AdminStudent, AdminDirector } from '../types';
import type { AdvancedFilterCriteria } from '../types/filterTypes';
import {
  areSameCanonicalSchool,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
} from './schoolMatcher';
import { getSubdirectorRoleProfile } from './teacherStorage';

export interface FilterResultStats {
  filteredSchools: AdminSchool[];
  filteredTeachers: AdminTeacher[];
  filteredStudents: AdminStudent[];
  filteredDirectors: AdminDirector[];
  uniqueTurmasCount: number;
  totalStudents: number;
  totalTeachers: number;
  totalSchools: number;
  totalDirectors: number;
  contextLabel: string;
  feedbackText: string;
  activeFilterCount: number;
  activeChips: { key: keyof AdvancedFilterCriteria | string; label: string; value: string }[];
}

/**
 * Normalizes class strings so "1ª Classe", "1.ª Classe", "1ª classe" compare identically.
 */
export function normalizeClassLabel(val?: string): string {
  return (val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[º°]/g, 'ª')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Canonical display label for class (e.g., turns "1.ª Classe" into "1ª Classe")
 */
export function canonicalDisplayClass(val?: string): string {
  const clean = (val || '').trim();
  if (!clean) return '';
  return clean.replace(/(\d+)\.ª/gi, '$1ª').replace(/(\d+)\.º/gi, '$1º');
}

/**
 * Normalizes a student's performanceScore or averageGrade (which may be on 0–10, 0–20, or 0–100 scale)
 * to a consistent 0–100 percentage.
 * Fixes the critical bug where 15 (on a 0–20 scale = 75%) was divided by 10 to 1.5 and treated as < 5.0 (Reprovação).
 */
export function normalizeScoreToPercent(rawScore?: number): number {
  const s = Number(rawScore);
  if (!Number.isFinite(s) || s <= 0) return 75;
  if (s <= 10) return Math.min(100, Math.round(s * 10));
  if (s <= 20) return Math.min(100, Math.round((s / 20) * 100));
  return Math.min(100, Math.round(s));
}

/**
 * Normalizes a student's score to a 0–20 scale for pedagogical display (pauta angolana).
 */
export function normalizeScoreTo20(rawScore?: number): number {
  const pct = normalizeScoreToPercent(rawScore);
  return Number(((pct / 100) * 20).toFixed(1));
}

/**
 * Resolves a student's real age from all possible fields (`age`, `idade`, `registrationData`, `birthDate`, `dataNascimento`).
 */
export function resolveStudentAge(student: AdminStudent): number {
  const explicitAge =
    Number((student as any).age) ||
    Number(student.idade) ||
    Number((student.registrationData as any)?.idadeCalculada) ||
    Number(student.registrationData?.idade);
  if (Number.isFinite(explicitAge) && explicitAge > 0 && explicitAge < 100) {
    return explicitAge;
  }

  const dob =
    (student as any).birthDate ||
    student.dataNascimento ||
    student.registrationData?.dataNascimento;
  if (dob) {
    const parsedYear = new Date(dob).getFullYear();
    const curYear = new Date().getFullYear();
    if (Number.isFinite(parsedYear) && parsedYear > 1940 && parsedYear <= curYear) {
      return Math.max(3, curYear - parsedYear);
    }
  }
  return 9;
}

/**
 * Checks whether a student has valid civil identification documents.
 */
export function resolveStudentHasDocs(student: AdminStudent): boolean {
  if (typeof student.hasDocuments === 'boolean') {
    return student.hasDocuments && student.documentType !== 'sem Documento';
  }
  const bi = String(
    (student as any).biNumber ||
      student.numeroDocumento ||
      student.registrationData?.numeroDocumento ||
      ''
  ).trim();
  return Boolean(bi && bi.length >= 4 && bi !== '—' && bi.toLowerCase() !== 'sem documento');
}

/**
 * Checks if a given student matches the criteria using strict canonical school & normalized field matching
 */
export function matchesStudent(
  student: AdminStudent,
  filters: AdvancedFilterCriteria,
  selectedSchools: AdminSchool[],
  allSchools: AdminSchool[]
): boolean {
  // 1. Escola (Strict Canonical School Isolation)
  if (filters.schools.length > 0 && !filters.schools.includes('all')) {
    const belongsToAnySelected = selectedSchools.some((sc) =>
      doesStudentBelongToSchool(student as any, sc, allSchools)
    );
    if (!belongsToAnySelected) return false;
  }

  // 2. Classe (Normalized comparison so "1ª Classe" matches "1.ª Classe")
  if (filters.gradeClass !== 'all') {
    const sClass = normalizeClassLabel(student.gradeClass || student.registrationData?.classe || '');
    const fClass = normalizeClassLabel(filters.gradeClass);
    if (!sClass || (sClass !== fClass && !sClass.includes(fClass) && !fClass.includes(sClass))) {
      return false;
    }
  }

  // 3. Turma
  if (filters.turma !== 'all') {
    const sTurma = (student.turma || student.registrationData?.turma || '').trim().toLowerCase();
    const fTurma = filters.turma.trim().toLowerCase();
    if (sTurma !== fTurma) return false;
  }

  // 4. Turno
  if (filters.shift !== 'all') {
    const sTurno = (
      (student as any).shift ||
      student.registrationData?.turno ||
      student.registrationData?.periodo ||
      'Manhã'
    )
      .trim()
      .toLowerCase();
    const fTurno = filters.shift.trim().toLowerCase();
    if (!sTurno.includes(fTurno)) return false;
  }

  // 5. Género
  if (filters.gender !== 'all') {
    const g = (student.gender || '').toUpperCase();
    const normalizedG = g.startsWith('F') ? 'F' : 'M';
    if (normalizedG !== filters.gender) return false;
  }

  // 6. Faixa Etária
  if (filters.ageRange !== 'all') {
    const age = resolveStudentAge(student);
    if (filters.ageRange === '<6' && age >= 6) return false;
    if (filters.ageRange === '6-11' && (age < 6 || age > 11)) return false;
    if (filters.ageRange === '12-14' && (age < 12 || age > 14)) return false;
    if (filters.ageRange === '15-17' && (age < 15 || age > 17)) return false;
    if (filters.ageRange === '18+' && age < 18) return false;
  }

  // 7. Estado da matrícula
  if (filters.enrollmentStatus !== 'all') {
    const statusRaw = String((student as any).status || student.condicaoMatricula || student.registrationData?.condicaoMatricula || 'Ativo').toLowerCase();
    const isTransferido = Boolean(student.registrationData?.transferido || statusRaw.includes('transfer'));
    const isConcluido = statusRaw.includes('conclu');
    const isInativo = statusRaw.includes('inativ') || statusRaw.includes('pendent') || statusRaw.includes('desistent');

    if (filters.enrollmentStatus === 'transferido' && !isTransferido) return false;
    if (filters.enrollmentStatus === 'concluido' && !isConcluido) return false;
    if (filters.enrollmentStatus === 'inativo' && !isInativo) return false;
    if (filters.enrollmentStatus === 'ativo' && (isTransferido || isConcluido || isInativo)) return false;
  }

  // 8. Situação documental
  if (filters.documentStatus !== 'all') {
    const hasDoc = resolveStudentHasDocs(student);
    if (filters.documentStatus === 'com_documento' && !hasDoc) return false;
    if (filters.documentStatus === 'sem_documento' && hasDoc) return false;
    if (filters.documentStatus === 'pendente' && hasDoc) return false;
  }

  // 9. Situação de desempenho (Normalized 0-100%)
  if (filters.performanceStatus !== 'all') {
    const rawScore = student.performanceScore ?? (student as any).averageGrade ?? 15;
    const pct = normalizeScoreToPercent(rawScore);
    if (filters.performanceStatus === 'aprovacao' && pct < 50) return false;
    if (filters.performanceStatus === 'em_risco' && (pct < 40 || pct >= 55)) return false;
    if (filters.performanceStatus === 'reprovacao' && pct >= 50) return false;
  }

  // 10. Faixa de assiduidade
  if (filters.attendanceRange !== 'all') {
    const att = Number(student.presenceRate ?? (student as any).attendanceRate ?? 95);
    if (filters.attendanceRange === '95-100' && att < 95) return false;
    if (filters.attendanceRange === '85-94' && (att < 85 || att >= 95)) return false;
    if (filters.attendanceRange === '75-84' && (att < 75 || att >= 85)) return false;
    if (filters.attendanceRange === '<75' && att >= 75) return false;
  }

  return true;
}

/**
 * Checks if a teacher matches the criteria using strict canonical school & normalized field matching
 */
export function matchesTeacher(
  teacher: AdminTeacher,
  filters: AdvancedFilterCriteria,
  selectedSchools: AdminSchool[],
  allSchools: AdminSchool[]
): boolean {
  // Directores, Subdirectores, Director Administrativo e Secretários Escolares NÃO contam como Docentes
  const subdirProfile = getSubdirectorRoleProfile(teacher);
  if (subdirProfile.isNonTeaching) return false;

  // 1. Escola (Strict Canonical School Isolation)
  if (filters.schools.length > 0 && !filters.schools.includes('all')) {
    const belongsToAnySelected = selectedSchools.some((sc) =>
      doesTeacherBelongToSchool(teacher as any, sc, allSchools)
    );
    if (!belongsToAnySelected) return false;
  }

  const regAny = (teacher.registrationData || {}) as any;
  const assignedList = Array.isArray((teacher as any).assignedTurmas)
    ? (teacher as any).assignedTurmas
    : Array.isArray(regAny.assignedTurmas)
    ? regAny.assignedTurmas
    : [];

  // 2. Classe
  if (filters.gradeClass !== 'all') {
    const fClass = normalizeClassLabel(filters.gradeClass);
    const tClass = normalizeClassLabel(teacher.gradeClass || '');
    const primaryMatch = Boolean(tClass && (tClass === fClass || tClass.includes(fClass) || fClass.includes(tClass)));
    const assignedMatch = assignedList.some((a: any) => {
      const aClass = normalizeClassLabel(a?.gradeClass || a?.classe || '');
      return Boolean(aClass && (aClass === fClass || aClass.includes(fClass) || fClass.includes(aClass)));
    });
    const classesLecionadas: string[] = Array.isArray(regAny.classesLecionadas)
      ? regAny.classesLecionadas
      : [];
    const lecionadasMatch = classesLecionadas.some((c) => {
      const cNorm = normalizeClassLabel(c);
      return Boolean(cNorm && (cNorm === fClass || cNorm.includes(fClass) || fClass.includes(cNorm)));
    });
    if (!primaryMatch && !assignedMatch && !lecionadasMatch) return false;
  }

  // 3. Turma
  if (filters.turma !== 'all') {
    if (subdirProfile.isNonTeaching) return false;
    const fTurma = filters.turma.trim().toLowerCase();
    const tTurma = (teacher.turma || '').trim().toLowerCase();
    const primaryMatch = tTurma === fTurma;
    const assignedMatch = assignedList.some(
      (a: any) => String(a?.turma || '').trim().toLowerCase() === fTurma
    );
    const turmasAlocadas: string[] = Array.isArray(regAny.turmasAlocadas)
      ? regAny.turmasAlocadas
      : [];
    const alocadasMatch = turmasAlocadas.some((t) => String(t || '').trim().toLowerCase() === fTurma);
    if (!primaryMatch && !assignedMatch && !alocadasMatch) return false;
  }

  // 4. Turno
  if (filters.shift !== 'all') {
    const fTurno = filters.shift.trim().toLowerCase();
    const primaryShift = String((teacher as any).shift || regAny.primaryShift || '').trim().toLowerCase();
    const turnosArr: string[] = Array.isArray(teacher.registrationData?.turnos)
      ? teacher.registrationData!.turnos
      : [];
    const hasExplicitShifts = Boolean(primaryShift || turnosArr.length > 0 || assignedList.length > 0);

    if (!hasExplicitShifts) {
      // Teachers without an explicit shift default to Manhã
      if (fTurno !== 'manhã' && fTurno !== 'manha') return false;
    } else {
      const matchesPrimary = primaryShift.includes(fTurno);
      const matchesTurnosArr = turnosArr.some((t) => String(t || '').toLowerCase().includes(fTurno));
      const matchesAssigned = assignedList.some((a: any) =>
        String(a?.shift || a?.turno || '').toLowerCase().includes(fTurno)
      );
      if (!matchesPrimary && !matchesTurnosArr && !matchesAssigned) return false;
    }
  }

  // 5. Género (if specified on teacher)
  if (filters.gender !== 'all') {
    const tGender = String((teacher as any).gender || regAny.genero || '').toUpperCase();
    if (tGender) {
      const normG = tGender.startsWith('F') ? 'F' : 'M';
      if (normG !== filters.gender) return false;
    }
  }

  // 6. Faixa de assiduidade
  if (filters.attendanceRange !== 'all') {
    const att = Number(teacher.presenceRate ?? 98);
    if (filters.attendanceRange === '95-100' && att < 95) return false;
    if (filters.attendanceRange === '85-94' && (att < 85 || att >= 95)) return false;
    if (filters.attendanceRange === '75-84' && (att < 75 || att >= 85)) return false;
    if (filters.attendanceRange === '<75' && att >= 75) return false;
  }

  return true;
}

/**
 * Checks if a label is a non-teaching administrative placeholder rather than a real turma/class
 */
export function isNonTeachingTurmaOrClassLabel(label?: string): boolean {
  const norm = (label || '').trim().toLowerCase();
  if (!norm || norm === '—' || norm === '-') return true;
  return (
    norm.includes('sem turma') ||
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
 * Applies all advanced filters across the system dataset
 */
export function applyAdvancedFilters(
  schools: AdminSchool[],
  teachers: AdminTeacher[],
  students: AdminStudent[],
  directors: AdminDirector[],
  filters: AdvancedFilterCriteria
): FilterResultStats {
  const schoolNameMap = new Map<string, string>();
  schools.forEach((s) => {
    schoolNameMap.set(s.id, s.name);
    schoolNameMap.set(s.name, s.name);
  });

  // 1. Filtered Schools (Canonical matching)
  let filteredSchools = schools;
  if (filters.schools.length > 0 && !filters.schools.includes('all')) {
    filteredSchools = schools.filter((s) =>
      filters.schools.some(
        (selId) =>
          s.id === selId ||
          s.name === selId ||
          areSameCanonicalSchool(s, { id: selId, name: schoolNameMap.get(selId) || selId })
      )
    );
  }

  // 2. Filtered Students
  const filteredStudents =
    filters.userType === 'professores' || filters.userType === 'diretores'
      ? []
      : students.filter((st) => matchesStudent(st, filters, filteredSchools, schools));

  // 3. Filtered Teachers
  const filteredTeachers =
    filters.userType === 'alunos' || filters.userType === 'diretores'
      ? []
      : teachers.filter((tch) => matchesTeacher(tch, filters, filteredSchools, schools));

  // 4. Filtered Directors (Canonical matching)
  let filteredDirectors =
    filters.userType === 'alunos' || filters.userType === 'professores' ? [] : directors;
  if (filteredDirectors.length > 0 && filters.schools.length > 0 && !filters.schools.includes('all')) {
    filteredDirectors = filteredDirectors.filter((d) =>
      filteredSchools.some((sc) =>
        areSameCanonicalSchool(sc, { id: (d as any).schoolId, name: d.schoolName })
      )
    );
  }

  // 5. Turmas únicas encontradas (Real reconciliation without fake Math.ceil(students / 28))
  const turmasSet = new Set<string>();
  filteredStudents.forEach((st) => {
    const tName = (st.turma || st.registrationData?.turma || '').trim();
    const cName = canonicalDisplayClass(st.gradeClass || st.registrationData?.classe || '');
    if (tName && !isNonTeachingTurmaOrClassLabel(tName)) {
      turmasSet.add(`${(st.schoolName || 'Escola').trim().toLowerCase()}::${cName.toLowerCase()}::${tName.toLowerCase()}`);
    }
  });

  filteredTeachers.forEach((t) => {
    if (getSubdirectorRoleProfile(t).isNonTeaching) return;
    const tName = (t.turma || '').trim();
    const cName = canonicalDisplayClass(t.gradeClass || '');
    if (tName && !isNonTeachingTurmaOrClassLabel(tName) && !isNonTeachingTurmaOrClassLabel(cName)) {
      turmasSet.add(`${(t.schoolName || 'Escola').trim().toLowerCase()}::${cName.toLowerCase()}::${tName.toLowerCase()}`);
    }
    const assigned = Array.isArray((t as any).assignedTurmas) ? (t as any).assignedTurmas : [];
    assigned.forEach((a: any) => {
      const aTurma = String(a?.turma || '').trim();
      const aClass = canonicalDisplayClass(a?.gradeClass || a?.classe || '');
      if (aTurma && !isNonTeachingTurmaOrClassLabel(aTurma)) {
        turmasSet.add(`${(t.schoolName || 'Escola').trim().toLowerCase()}::${aClass.toLowerCase()}::${aTurma.toLowerCase()}`);
      }
    });
  });

  // Has sub-school narrowing filter?
  const hasSubSchoolFilter =
    filters.gradeClass !== 'all' ||
    filters.turma !== 'all' ||
    filters.shift !== 'all' ||
    filters.gender !== 'all' ||
    filters.ageRange !== 'all' ||
    filters.enrollmentStatus !== 'all' ||
    filters.documentStatus !== 'all' ||
    filters.performanceStatus !== 'all' ||
    filters.attendanceRange !== 'all';

  const schoolsDeclaredTurmas = hasSubSchoolFilter
    ? 0
    : filteredSchools.reduce((acc, s) => acc + (Number(s.turmasCount) || 0), 0);

  const uniqueTurmasCount = Math.max(turmasSet.size, schoolsDeclaredTurmas);

  // Active filter count & chips
  const activeChips: { key: string; label: string; value: string }[] = [];

  if (filters.schools.length > 0 && !filters.schools.includes('all')) {
    const schoolLabels = filters.schools
      .map((id) => schoolNameMap.get(id) || id)
      .slice(0, 2)
      .join(', ');
    const extraCount = filters.schools.length > 2 ? ` (+${filters.schools.length - 2})` : '';
    activeChips.push({
      key: 'schools',
      label: 'Escola',
      value: `${schoolLabels}${extraCount}`,
    });
  }

  if (filters.academicYear && filters.academicYear !== '2026/2027' && filters.academicYear !== '2026') {
    activeChips.push({ key: 'academicYear', label: 'Ano Letivo', value: filters.academicYear });
  }

  if (filters.periodType !== 'anual') {
    activeChips.push({ key: 'periodType', label: 'Período', value: filters.periodDetail || filters.periodType });
  }

  if (filters.gradeClass !== 'all') {
    activeChips.push({ key: 'gradeClass', label: 'Classe', value: filters.gradeClass });
  }

  if (filters.turma !== 'all') {
    activeChips.push({ key: 'turma', label: 'Turma', value: filters.turma });
  }

  if (filters.shift !== 'all') {
    activeChips.push({ key: 'shift', label: 'Turno', value: filters.shift });
  }

  if (filters.userType !== 'all') {
    activeChips.push({ key: 'userType', label: 'Utilizador', value: filters.userType.toUpperCase() });
  }

  if (filters.gender !== 'all') {
    activeChips.push({ key: 'gender', label: 'Género', value: filters.gender === 'F' ? 'Feminino' : 'Masculino' });
  }

  if (filters.ageRange !== 'all') {
    activeChips.push({ key: 'ageRange', label: 'Faixa Etária', value: filters.ageRange + (filters.ageRange === '<6' ? '' : ' anos') });
  }

  if (filters.enrollmentStatus !== 'all') {
    activeChips.push({ key: 'enrollmentStatus', label: 'Matrícula', value: filters.enrollmentStatus });
  }

  if (filters.documentStatus !== 'all') {
    activeChips.push({
      key: 'documentStatus',
      label: 'Documentos',
      value: filters.documentStatus === 'com_documento' ? 'Com Documento' : filters.documentStatus === 'sem_documento' ? 'Sem Documento' : 'Pendentes',
    });
  }

  if (filters.performanceStatus !== 'all') {
    activeChips.push({
      key: 'performanceStatus',
      label: 'Desempenho',
      value: filters.performanceStatus === 'aprovacao' ? 'Aprovação (≥50%)' : filters.performanceStatus === 'em_risco' ? 'Em Risco' : 'Reprovação',
    });
  }

  if (filters.attendanceRange !== 'all') {
    activeChips.push({
      key: 'attendanceRange',
      label: 'Assiduidade',
      value: `${filters.attendanceRange}%`,
    });
  }

  // Human-readable Context Label for Cards
  const contextParts: string[] = [];
  if (filters.schools.length > 0 && !filters.schools.includes('all')) {
    if (filters.schools.length === 1) {
      const scName = schoolNameMap.get(filters.schools[0]) || filters.schools[0];
      contextParts.push(scName);
    } else {
      contextParts.push(`${filters.schools.length} Escolas`);
    }
  } else {
    contextParts.push('Toda a Rede');
  }

  if (filters.gradeClass !== 'all') {
    contextParts.push(filters.gradeClass);
  }
  if (filters.turma !== 'all') {
    contextParts.push(filters.turma);
  }
  if (filters.shift !== 'all') {
    contextParts.push(filters.shift);
  }

  const contextLabel = contextParts.join(' · ');

  // Human-readable feedback
  const schoolCount = filteredSchools.length;
  const feedbackText = `${filteredStudents.length.toLocaleString('pt-PT')} aluno${filteredStudents.length === 1 ? '' : 's'}, ${filteredTeachers.length.toLocaleString('pt-PT')} professor${filteredTeachers.length === 1 ? '' : 'es'} e ${uniqueTurmasCount} turma${uniqueTurmasCount === 1 ? '' : 's'} em ${schoolCount} escola${schoolCount === 1 ? '' : 's'}`;

  return {
    filteredSchools,
    filteredTeachers,
    filteredStudents,
    filteredDirectors,
    uniqueTurmasCount,
    totalStudents: filteredStudents.length,
    totalTeachers: filteredTeachers.length,
    totalSchools: filteredSchools.length,
    totalDirectors: filteredDirectors.length,
    contextLabel,
    feedbackText,
    activeFilterCount: activeChips.length,
    activeChips,
  };
}
