import type {
  AdminSchool,
  AdminTeacher,
  AdminDirector,
  AdminStudent,
} from '../types';
import { getStoredTeachers } from './teacherStorage';
import { getStoredStudents, getRegisteredSchoolsFromStorage } from './studentStorage';
import { schoolsMatch } from './authApprovalStorage';
import {
  areSameCanonicalSchool,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
  resolveCanonicalSchool,
} from './schoolMatcher';
import {
  initialAdminSchools,
  initialAdminDirectors,
  initialAdminTeachers,
  initialAdminStudents,
} from '../data/adminData';

/**
 * Interface representing all compiled data across the system
 */
export interface SystemDataset {
  schools: AdminSchool[];
  teachers: AdminTeacher[];
  directors: AdminDirector[];
  students: AdminStudent[];
}

function normStr(val?: string): string {
  return (val || '').trim().toLowerCase();
}

/**
 * Generates the official standardized SIGE 2026/2027 file name according to the user profile:
 * - Nível Macro (Diretor Municipal): Relatório_Oficial_Estatistica_SIGE_2026_2027.xlsx
 * - Nível Micro (Diretor de Escola): Relatório_Estatistico_Escola_[Nome_da_Escola]_SIGE_2026_2027.xlsx
 */
export function getOfficialSigeFileName(
  dataset?: Partial<SystemDataset>,
  options?: {
    isSchoolDirector?: boolean;
    schoolName?: string;
    extension?: 'xlsx' | 'html';
  }
): string {
  const ext = options?.extension || 'xlsx';
  const isSchoolScope =
    Boolean(options?.isSchoolDirector) ||
    Boolean(options?.schoolName && options.schoolName.trim().length > 0);

  if (isSchoolScope) {
    const rawSchoolName = (
      options?.schoolName ||
      dataset?.schools?.[0]?.name ||
      'Instituicao_Escolar'
    ).trim();
    const safeSchoolName = rawSchoolName
      .replace(/[\\/:*?"<>|–—-]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    return `Relatório_Estatistico_Escola_${safeSchoolName || 'Unidade_Escolar'}_SIGE_2026_2027.${ext}`;
  }

  return `Relatório_Oficial_Estatistica_SIGE_2026_2027.${ext}`;
}

interface UnifiedDatasetCache {
  overrideSchoolsRef: AdminSchool[] | undefined;
  overrideTeachersRef: AdminTeacher[] | undefined;
  overrideDirectorsRef: AdminDirector[] | undefined;
  overrideStudentsRef: AdminStudent[] | undefined;
  rawSchools: string | null;
  rawAdminTeachers: string | null;
  rawRegTeachers: string | null;
  rawDirTeachers: string | null;
  rawUsers: string | null;
  rawApps: string | null;
  rawDirectors: string | null;
  rawAdminStudents: string | null;
  rawRegStudents: string | null;
  rawTombstones: string | null;
  result: SystemDataset;
}

let _unifiedDatasetCache: UnifiedDatasetCache | null = null;

/**
 * Gathers the most up-to-date and complete dataset from the unified central database (Fonte Única da Verdade).
 * Lightweight zero-Excel-dependency module so main entry bundle never eagerly loads xlsx/exceljs.
 * Memoized in O(1) by override references + raw localStorage snapshots so route switches never stall the main thread.
 */
export function getUnifiedSystemDataset(override?: Partial<SystemDataset>): SystemDataset {
  const hasStorage = typeof window !== 'undefined' && typeof localStorage !== 'undefined';
  const rawSchools = hasStorage ? localStorage.getItem('ucore_admin_schools') : null;
  const rawAdminTeachers = hasStorage ? localStorage.getItem('ucore_admin_teachers') : null;
  const rawRegTeachers = hasStorage ? localStorage.getItem('ucore_registered_teachers_v2') : null;
  const rawDirTeachers = hasStorage ? localStorage.getItem('ucore_director_teachers_v1') : null;
  const rawUsers = hasStorage ? localStorage.getItem('ucore_registered_users') : null;
  const rawApps = hasStorage ? localStorage.getItem('ucore_pending_applications') : null;
  const rawDirectors = hasStorage ? localStorage.getItem('ucore_admin_directors') : null;
  const rawAdminStudents = hasStorage ? localStorage.getItem('ucore_admin_students') : null;
  const rawRegStudents = hasStorage ? localStorage.getItem('ucore_registered_students_v2') : null;
  const rawTombstones = hasStorage ? localStorage.getItem('sigre_deleted_entities_tombstones_v1') : null;

  if (
    _unifiedDatasetCache &&
    _unifiedDatasetCache.overrideSchoolsRef === override?.schools &&
    _unifiedDatasetCache.overrideTeachersRef === override?.teachers &&
    _unifiedDatasetCache.overrideDirectorsRef === override?.directors &&
    _unifiedDatasetCache.overrideStudentsRef === override?.students &&
    _unifiedDatasetCache.rawSchools === rawSchools &&
    _unifiedDatasetCache.rawAdminTeachers === rawAdminTeachers &&
    _unifiedDatasetCache.rawRegTeachers === rawRegTeachers &&
    _unifiedDatasetCache.rawDirTeachers === rawDirTeachers &&
    _unifiedDatasetCache.rawUsers === rawUsers &&
    _unifiedDatasetCache.rawApps === rawApps &&
    _unifiedDatasetCache.rawDirectors === rawDirectors &&
    _unifiedDatasetCache.rawAdminStudents === rawAdminStudents &&
    _unifiedDatasetCache.rawRegStudents === rawRegStudents &&
    _unifiedDatasetCache.rawTombstones === rawTombstones
  ) {
    return _unifiedDatasetCache.result;
  }

  // 1. Escolas
  let schools: AdminSchool[] = override?.schools ? [...override.schools] : [];
  if (schools.length === 0) {
    try {
      schools = rawSchools ? JSON.parse(rawSchools) : [...initialAdminSchools];
    } catch {
      schools = [...initialAdminSchools];
    }
  }

  // 2. Professores (unificando adminTeachers + teacherStorage + ucore_director_teachers_v1)
  let baseTeachers: AdminTeacher[] = override?.teachers ? [...override.teachers] : [];
  if (baseTeachers.length === 0) {
    try {
      const saved = localStorage.getItem('ucore_admin_teachers');
      baseTeachers = saved ? JSON.parse(saved) : [...initialAdminTeachers];
    } catch {
      baseTeachers = [...initialAdminTeachers];
    }
  }

  const unifiedTeachers: AdminTeacher[] = [];
  const stripTId = (id?: string) =>
    String(id || '')
      .trim()
      .toLowerCase()
      .replace(/^(usr-|app-|prof-|reg-|dir-|adm-)/i, '');

  // O(1) lookup maps eliminate O(N²) findIndex scans across thousands of teacher records
  const idxById = new Map<string, number>();
  const idxByBaseId = new Map<string, number>();
  const idxByBi = new Map<string, number>();
  const idxByEmail = new Map<string, number>();
  const idxByNameSchool = new Map<string, number>();
  const idxByName = new Map<string, number>();

  const registerTeacherIndex = (t: AdminTeacher, idx: number) => {
    const uId = String(t.id || '').trim().toLowerCase();
    if (uId && !idxById.has(uId)) idxById.set(uId, idx);
    const uBase = stripTId(uId);
    if (uBase.length >= 4 && !idxByBaseId.has(uBase)) idxByBaseId.set(uBase, idx);
    const uBi = String(t.registrationData?.biNif || '').trim().replace(/\s+/g, '').toUpperCase();
    if (uBi.length >= 5 && uBi !== '004928172ME041' && !idxByBi.has(uBi)) idxByBi.set(uBi, idx);
    const uEmail = String(t.registrationData?.email || '').trim().toLowerCase();
    if (uEmail && !uEmail.endsWith('@ucore.edu.ao') && !idxByEmail.has(uEmail)) idxByEmail.set(uEmail, idx);
    const uName = normStr(t.name);
    const uSchool = normStr(t.schoolName || t.registrationData?.nomeEscola);
    if (uName.length >= 4) {
      if (uSchool) {
        const nsKey = `${uName}::${uSchool}`;
        if (!idxByNameSchool.has(nsKey)) idxByNameSchool.set(nsKey, idx);
      }
      if (!idxByName.has(uName)) idxByName.set(uName, idx);
    }
  };

  const findMatchingTeacherIndex = (cand: {
    id?: string;
    name?: string;
    biNif?: string;
    email?: string;
    schoolName?: string;
    schoolId?: string;
  }): number => {
    const cId = String(cand.id || '').trim().toLowerCase();
    if (cId) {
      const hit = idxById.get(cId);
      if (hit !== undefined) return hit;
    }
    const cBase = stripTId(cId);
    if (cBase.length >= 4) {
      const hit = idxByBaseId.get(cBase);
      if (hit !== undefined) return hit;
    }
    const cBi = String(cand.biNif || '').trim().replace(/\s+/g, '').toUpperCase();
    if (cBi.length >= 5 && cBi !== '004928172ME041') {
      const hit = idxByBi.get(cBi);
      if (hit !== undefined) return hit;
    }
    const cEmail = String(cand.email || '').trim().toLowerCase();
    if (cEmail && !cEmail.endsWith('@ucore.edu.ao')) {
      const hit = idxByEmail.get(cEmail);
      if (hit !== undefined) return hit;
    }
    const cName = normStr(cand.name);
    if (cName.length >= 4) {
      const cSchool = normStr(cand.schoolName);
      if (cSchool) {
        const hitNs = idxByNameSchool.get(`${cName}::${cSchool}`);
        if (hitNs !== undefined) return hitNs;
      }
      const hitName = idxByName.get(cName);
      if (hitName !== undefined) {
        const ut = unifiedTeachers[hitName];
        const uSchool = normStr(ut.schoolName || ut.registrationData?.nomeEscola);
        if (!cSchool || !uSchool || cSchool === uSchool || (Boolean(cand.schoolId && ut.schoolId) && cand.schoolId === ut.schoolId)) {
          return hitName;
        }
      }
    }
    return -1;
  };

  baseTeachers.forEach((bt) => {
    if (!bt || !bt.name) return;
    const idx = findMatchingTeacherIndex({
      id: bt.id,
      name: bt.name,
      biNif: bt.registrationData?.biNif,
      email: bt.registrationData?.email,
      schoolName: bt.schoolName || bt.registrationData?.nomeEscola,
      schoolId: bt.schoolId || bt.registrationData?.escolaId,
    });
    if (idx === -1) {
      const nextTeacher: AdminTeacher = {
        ...bt,
        schoolId: bt.schoolId || bt.registrationData?.escolaId,
        status: bt.status || bt.registrationData?.status || 'Ativo',
      };
      const newIdx = unifiedTeachers.push(nextTeacher) - 1;
      registerTeacherIndex(nextTeacher, newIdx);
    }
  });

  // Merge rich teachers from teacherStorage (ucore_registered_teachers_v2)
  try {
    const storedDetailedTeachers = getStoredTeachers();
    storedDetailedTeachers.forEach((dt) => {
      const tSchool = dt.nomeEscola || '';
      const existingIdx = findMatchingTeacherIndex({
        id: dt.id,
        name: dt.nomeCompleto,
        biNif: dt.biNif,
        email: dt.email,
        schoolName: tSchool,
        schoolId: dt.escolaId,
      });
      if (existingIdx >= 0) {
        const prev = unifiedTeachers[existingIdx];
        const mergedPhoto = dt.avatar || dt.avatarUrl || dt.foto || prev.avatar || prev.avatarUrl || prev.foto;
        const merged: AdminTeacher = {
          ...prev,
          name: dt.nomeCompleto || prev.name,
          schoolName: tSchool || prev.schoolName,
          schoolId: dt.escolaId || prev.schoolId,
          phone: dt.telefone || prev.phone,
          secondaryPhone: dt.telefoneAlternativo || prev.secondaryPhone,
          email: dt.email || prev.email,
          ...(mergedPhoto ? { avatar: mergedPhoto, foto: mergedPhoto } : {}),
          subject: dt.disciplinas || prev.subject,
          category: dt.funcaoCategoria || prev.category,
          status: dt.status || prev.status || 'Ativo',
          assignedTurmas:
            Array.isArray(dt.assignedTurmas) && dt.assignedTurmas.length > 0
              ? dt.assignedTurmas
              : prev.assignedTurmas,
          schedule: Array.isArray(dt.schedule) ? dt.schedule : prev.schedule,
          _scheduleUpdatedAt: dt._scheduleUpdatedAt || prev._scheduleUpdatedAt,
          registrationData: dt,
        };
        unifiedTeachers[existingIdx] = merged;
        registerTeacherIndex(merged, existingIdx);
      } else {
        const dtPhoto = dt.avatar || dt.avatarUrl || dt.foto;
        const added: AdminTeacher = {
          id: dt.id,
          name: dt.nomeCompleto,
          phone: dt.telefone || '',
          secondaryPhone: dt.telefoneAlternativo,
          email: dt.email,
          ...(dtPhoto ? { avatar: dtPhoto, foto: dtPhoto } : {}),
          subject: dt.disciplinas || 'Ensino Geral',
          gradeClass: dt.primaryGradeClass || dt.niveisLecciona?.[0]?.detalhe || dt.niveisLecciona?.[0]?.nome || 'Ensino Primário',
          room: dt.primaryRoom || 'Sala 01',
          turma: dt.primaryTurma || 'Turma A',
          schoolName: tSchool,
          schoolId: dt.escolaId,
          status: dt.status || 'Ativo',
          location: dt.municipioEscola || 'Quêssua',
          category: dt.funcaoCategoria || 'Professor Efectivo',
          presenceRate: 98.5,
          assignedTurmas: dt.assignedTurmas,
          schedule: Array.isArray(dt.schedule) ? dt.schedule : undefined,
          _scheduleUpdatedAt: dt._scheduleUpdatedAt,
          registrationData: dt,
        };
        const newIdx = unifiedTeachers.push(added) - 1;
        registerTeacherIndex(added, newIdx);
      }
    });
  } catch {}

  // Merge teachers registered in DirectorTeachersPage (ucore_director_teachers_v1)
  try {
    const rawDirTeachers = localStorage.getItem('ucore_director_teachers_v1');
    if (rawDirTeachers) {
      const dirTeachers = JSON.parse(rawDirTeachers);
      if (Array.isArray(dirTeachers)) {
        dirTeachers.forEach((dt: any) => {
          if (!dt || !dt.name) return;
          const tSchool = dt.schoolName || dt.registrationData?.nomeEscola || schools[0]?.name || '';
          const existingIdx = findMatchingTeacherIndex({
            id: dt.id,
            name: dt.name,
            biNif: dt.biNif || dt.registrationData?.biNif,
            email: dt.email || dt.registrationData?.email,
            schoolName: tSchool,
            schoolId: dt.schoolId || dt.escolaId || dt.registrationData?.escolaId,
          });
          if (existingIdx < 0) {
            const added: AdminTeacher = {
              id: dt.id || `prof-${Date.now()}`,
              name: dt.name,
              phone: dt.phone || '',
              subject: dt.subject || 'Ensino Geral',
              gradeClass: dt.gradeClass || 'Ensino Primário',
              room: dt.room || 'Sala 01',
              turma: dt.turma || 'Turma A',
              schoolName: tSchool,
              schoolId: dt.schoolId || dt.escolaId || dt.registrationData?.escolaId,
              status: dt.status || 'Ativo',
              location: dt.location || 'Quêssua',
              category: 'Professor Primário Efetivo',
              presenceRate: dt.presenceRate ?? 98.5,
              assignedTurmas: dt.assignedTurmas,
              schedule: Array.isArray(dt.schedule) ? dt.schedule : undefined,
              _scheduleUpdatedAt: dt._scheduleUpdatedAt,
              registrationData: dt.registrationData,
            };
            const newIdx = unifiedTeachers.push(added) - 1;
            registerTeacherIndex(added, newIdx);
          } else {
            const existing = unifiedTeachers[existingIdx];
            const dirSchedTs = Number(dt._scheduleUpdatedAt || 0);
            const exSchedTs = Number(existing._scheduleUpdatedAt || 0);
            const shouldTakeSchedule =
              Array.isArray(dt.schedule) &&
              (dirSchedTs > exSchedTs || (!Array.isArray(existing.schedule) || existing.schedule.length === 0));
            const shouldTakeAsg =
              Array.isArray(dt.assignedTurmas) && dt.assignedTurmas.length > 0 && !existing.assignedTurmas?.length;
            if (shouldTakeAsg || shouldTakeSchedule) {
              unifiedTeachers[existingIdx] = {
                ...existing,
                ...(shouldTakeAsg ? { assignedTurmas: dt.assignedTurmas } : {}),
                ...(shouldTakeSchedule ? { schedule: dt.schedule, _scheduleUpdatedAt: dirSchedTs || existing._scheduleUpdatedAt } : {}),
                schoolId: existing.schoolId || dt.schoolId || dt.escolaId,
              };
            }
          }
        });
      }
    }
  } catch {}

  // 3. Diretores
  let directors: AdminDirector[] = override?.directors ? [...override.directors] : [];
  if (directors.length === 0) {
    try {
      const saved = localStorage.getItem('ucore_admin_directors');
      directors = saved ? JSON.parse(saved) : [...initialAdminDirectors];
    } catch {
      directors = [...initialAdminDirectors];
    }
  }

  // 4. Alunos (unificando adminStudents + studentStorage respeitando escopo explícito de escola)
  const hasExplicitStudentsOverride = override?.students !== undefined;
  const hasExplicitSchoolsSubset = Boolean(override?.schools && override.schools.length === 1);
  let baseStudents: AdminStudent[] = hasExplicitStudentsOverride ? [...(override!.students || [])] : [];
  if (!hasExplicitStudentsOverride && baseStudents.length === 0) {
    try {
      const saved = localStorage.getItem('ucore_admin_students');
      baseStudents = saved ? JSON.parse(saved) : [...initialAdminStudents];
    } catch {
      baseStudents = [...initialAdminStudents];
    }
  }

  const unifiedStudents: AdminStudent[] = [...baseStudents];
  const seenStudentIds = new Set(unifiedStudents.map((s) => s.id));
  const seenStudentKeys = new Set(
    unifiedStudents.map((s) => `${normStr(s.name)}::${normStr(s.schoolName || s.registrationData?.escola)}`)
  );

  try {
    const storedDetailedStudents = getStoredStudents();
    const allKnownSchools: AdminSchool[] = (() => {
      const cachedSc = getRegisteredSchoolsFromStorage();
      return cachedSc.length > 0 ? cachedSc : schools;
    })();

    storedDetailedStudents.forEach((ds) => {
      const sName = ds.nomeCompleto || ds.name || '';
      const sSchool = ds.escola || ds.nomeEscola || '';
      if (!sName) return;
      if (hasExplicitSchoolsSubset && override?.schools) {
        const belongsToSubset = override.schools.some((sc) =>
          doesStudentBelongToSchool(ds, sc, allKnownSchools.length > 0 ? allKnownSchools : schools)
        );
        if (!belongsToSubset) return;
      }
      const key = `${normStr(sName)}::${normStr(sSchool)}`;
      if (!seenStudentIds.has(ds.id || '') && !seenStudentKeys.has(key)) {
        unifiedStudents.push({
          id: ds.id || `std-${Date.now()}`,
          name: sName,
          gender: ds.genero === 'F' ? 'F' : 'M',
          age: ds.idadeCalculada ?? ds.idade,
          birthDate: ds.dataNascimento,
          gradeClass: ds.classeEtapaModulo || ds.classe || '1ª Classe',
          room: ds.sala || 'Sala 01',
          turma: ds.turma || 'Turma A',
          guardianName: ds.encarregado || 'Encarregado de Educação',
          location: ds.municipio || 'Quêssua',
          presenceRate: ds.attendanceRate ?? 96,
          performanceScore: ds.averageGrade ?? 15,
          schoolName: sSchool,
          schoolId: ds.schoolId,
          hasDocuments: ds.possuiDocumento ?? (ds.tipoDocumento !== 'sem Documento'),
          documentType: ds.documentType || ds.tipoDocumento || 'Cédula Pessoal',
          attendanceRate: ds.attendanceRate ?? 96,
          averageGrade: ds.averageGrade ?? 15,
          status: ds.statusAcademico || 'Aprovado',
          registrationData: ds,
        });
        if (ds.id) seenStudentIds.add(ds.id);
        seenStudentKeys.add(key);
      }
    });
  } catch {}

  const result: SystemDataset = {
    schools: schools || [],
    teachers: unifiedTeachers || [],
    directors: directors || [],
    students: unifiedStudents || [],
  };

  _unifiedDatasetCache = {
    overrideSchoolsRef: override?.schools,
    overrideTeachersRef: override?.teachers,
    overrideDirectorsRef: override?.directors,
    overrideStudentsRef: override?.students,
    rawSchools: hasStorage ? localStorage.getItem('ucore_admin_schools') : null,
    rawAdminTeachers: hasStorage ? localStorage.getItem('ucore_admin_teachers') : null,
    rawRegTeachers: hasStorage ? localStorage.getItem('ucore_registered_teachers_v2') : null,
    rawDirTeachers: hasStorage ? localStorage.getItem('ucore_director_teachers_v1') : null,
    rawUsers: hasStorage ? localStorage.getItem('ucore_registered_users') : null,
    rawApps: hasStorage ? localStorage.getItem('ucore_pending_applications') : null,
    rawDirectors: hasStorage ? localStorage.getItem('ucore_admin_directors') : null,
    rawAdminStudents: hasStorage ? localStorage.getItem('ucore_admin_students') : null,
    rawRegStudents: hasStorage ? localStorage.getItem('ucore_registered_students_v2') : null,
    rawTombstones: hasStorage ? localStorage.getItem('sigre_deleted_entities_tombstones_v1') : null,
    result,
  };

  return result;
}

/**
 * Isolamento de Dados (Privacidade — Nível Micro / Diretor de Escola)
 */
export function filterDatasetForSchoolDirector(
  dataset: SystemDataset,
  schoolId?: string,
  schoolName?: string
): SystemDataset {
  const cleanId = (schoolId || '').trim();
  const cleanName = (schoolName || '').trim();

  if (!cleanId && !cleanName) {
    const firstSchool = dataset.schools[0];
    if (!firstSchool) return dataset;
    return filterDatasetForSchoolDirector(dataset, firstSchool.id, firstSchool.name);
  }

  const canonicalMatch = resolveCanonicalSchool(dataset.schools, {
    schoolId: cleanId,
    schoolName: cleanName,
  });

  let matchedSchools = canonicalMatch
    ? dataset.schools.filter((sc) => areSameCanonicalSchool(sc, canonicalMatch))
    : dataset.schools.filter(
        (sc) =>
          schoolsMatch(sc.name, cleanName, sc.id, cleanId) ||
          (sc.codigoSIGE && cleanId && normStr(sc.codigoSIGE) === normStr(cleanId))
      );

  if (matchedSchools.length === 0 && cleanName) {
    matchedSchools = [
      {
        id: cleanId || 'sch-local-dir',
        name: cleanName,
        directorName: 'Direção da Escola',
        location: 'Quêssua, Malanje',
        studentsWithDocs: 0,
        studentsWithoutDocs: 0,
        teachersCount: 0,
        roomsCount: 8,
        classesCount: 6,
        turmasCount: 8,
        performanceRate: 86,
        attendanceRate: 95,
        category: 'Ensino Primário',
        natureza: 'Pública',
        phone: '',
        email: 'escola@quessua.med.gov.ao',
      },
    ];
  }

  const targetSchool = matchedSchools[0];
  const targetName = targetSchool?.name || cleanName;
  const targetId = targetSchool?.id || cleanId;

  const filteredTeachers = dataset.teachers.filter((t) =>
    targetSchool
      ? doesTeacherBelongToSchool(t, targetSchool, dataset.schools)
      : schoolsMatch(
          t.schoolName || t.registrationData?.nomeEscola || '',
          targetName,
          t.registrationData?.escolaId || '',
          targetId
        )
  );

  const filteredStudents = dataset.students.filter((s) =>
    targetSchool
      ? doesStudentBelongToSchool(s, targetSchool, dataset.schools)
      : schoolsMatch(
          s.schoolName || s.registrationData?.escola || s.registrationData?.nomeEscola || '',
          targetName,
          s.schoolId || s.registrationData?.schoolId || '',
          targetId
        )
  );

  const filteredDirectors = dataset.directors.filter((d) =>
    schoolsMatch(d.schoolName, targetName, undefined, targetId)
  );

  return {
    schools: matchedSchools.slice(0, 1),
    teachers: filteredTeachers,
    directors: filteredDirectors,
    students: filteredStudents,
  };
}
