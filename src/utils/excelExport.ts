import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import type { 
  AdminSchool, 
  AdminTeacher, 
  AdminDirector, 
  AdminStudent,
  TeacherRegistrationData,
  StudentRegistrationData
} from '../types';
import { getStoredTeachers, isSubdirectorOrNonTeachingRole } from './teacherStorage';
import { getStoredStudents } from './studentStorage';
import { schoolsMatch } from './authApprovalStorage';
import {
  areSameCanonicalSchool,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
  resolveCanonicalSchool,
} from './schoolMatcher';
import { initialAdminSchools, initialAdminDirectors, initialAdminTeachers, initialAdminStudents } from '../data/adminData';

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

/**
 * Gathers the most up-to-date and complete dataset from the unified central database (Fonte Única da Verdade).
 * Any teacher, student, or class/turma registered at the school level is automatically merged into the dataset.
 */
export function getUnifiedSystemDataset(override?: Partial<SystemDataset>): SystemDataset {
  // 1. Escolas
  let schools: AdminSchool[] = override?.schools ? [...override.schools] : [];
  if (schools.length === 0) {
    try {
      const saved = localStorage.getItem('ucore_admin_schools');
      schools = saved ? JSON.parse(saved) : [...initialAdminSchools];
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

  const findMatchingTeacherIndex = (cand: {
    id?: string;
    name?: string;
    biNif?: string;
    email?: string;
    schoolName?: string;
    schoolId?: string;
  }): number => {
    const cId = String(cand.id || '').trim().toLowerCase();
    const cBase = stripTId(cId);
    const cBi = String(cand.biNif || '').trim().replace(/\s+/g, '').toUpperCase();
    const cEmail = String(cand.email || '').trim().toLowerCase();
    const cName = normStr(cand.name);
    const cSchool = normStr(cand.schoolName);

    return unifiedTeachers.findIndex((ut) => {
      const uId = String(ut.id || '').trim().toLowerCase();
      if (cId && uId && cId === uId) return true;
      const uBase = stripTId(uId);
      if (cBase && uBase && cBase.length >= 4 && cBase === uBase) return true;
      const uBi = String(ut.registrationData?.biNif || '').trim().replace(/\s+/g, '').toUpperCase();
      if (cBi.length >= 5 && uBi.length >= 5 && cBi !== '004928172ME041' && uBi !== '004928172ME041' && cBi === uBi) {
        return true;
      }
      const uEmail = String(ut.registrationData?.email || '').trim().toLowerCase();
      if (cEmail && uEmail && !cEmail.endsWith('@ucore.edu.ao') && !uEmail.endsWith('@ucore.edu.ao') && cEmail === uEmail) {
        return true;
      }
      const uName = normStr(ut.name);
      const uSchool = normStr(ut.schoolName || ut.registrationData?.nomeEscola);
      if (cName.length >= 4 && cName === uName) {
        if (!cSchool || !uSchool) return true;
        return cSchool === uSchool || (Boolean(cand.schoolId && ut.schoolId) && cand.schoolId === ut.schoolId);
      }
      return false;
    });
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
      unifiedTeachers.push({
        ...bt,
        schoolId: bt.schoolId || bt.registrationData?.escolaId,
        status: bt.status || bt.registrationData?.status || 'Ativo',
      });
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
        unifiedTeachers[existingIdx] = {
          ...prev,
          name: dt.nomeCompleto || prev.name,
          schoolName: tSchool || prev.schoolName,
          schoolId: dt.escolaId || prev.schoolId,
          phone: dt.telefone || prev.phone,
          subject: dt.disciplinas || prev.subject,
          category: dt.funcaoCategoria || prev.category,
          status: dt.status || prev.status || 'Ativo',
          assignedTurmas:
            Array.isArray(dt.assignedTurmas) && dt.assignedTurmas.length > 0
              ? dt.assignedTurmas
              : prev.assignedTurmas,
          registrationData: dt,
        };
      } else {
        unifiedTeachers.push({
          id: dt.id,
          name: dt.nomeCompleto,
          phone: dt.telefone || '+244 923 000 000',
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
          registrationData: dt,
        });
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
            unifiedTeachers.push({
              id: dt.id || `prof-${Date.now()}`,
              name: dt.name,
              phone: dt.phone || '+244 923 000 000',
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
              registrationData: dt.registrationData,
            });
          } else if (Array.isArray(dt.assignedTurmas) && dt.assignedTurmas.length > 0 && !unifiedTeachers[existingIdx].assignedTurmas?.length) {
            unifiedTeachers[existingIdx] = {
              ...unifiedTeachers[existingIdx],
              assignedTurmas: dt.assignedTurmas,
              schoolId: unifiedTeachers[existingIdx].schoolId || dt.schoolId || dt.escolaId,
            };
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
      try {
        const savedSc = localStorage.getItem('ucore_admin_schools');
        const parsedSc = savedSc ? JSON.parse(savedSc) : [];
        if (Array.isArray(parsedSc) && parsedSc.length > 0) return parsedSc;
      } catch {}
      return schools;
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

  return {
    schools: schools || [],
    teachers: unifiedTeachers || [],
    directors: directors || [],
    students: unifiedStudents || [],
  };
}

/**
 * Isolamento de Dados (Privacidade — Nível Micro / Diretor de Escola):
 * Filtra o dataset unificado exclusivamente para a escola associada ao login do Diretor de Escola.
 * O Diretor da Escola A nunca visualiza nem exporta dados da Escola B.
 * Garante Fonte Única da Verdade: o relatório da escola é um recorte exato do relatório municipal.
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
        phone: '+244 923 000 000',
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

/**
 * Formats a date string nicely (YYYY-MM-DD or DD/MM/YYYY)
 */
function formatDate(dateStr?: string): string {
  if (!dateStr) return 'Não informada';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('pt-PT');
  } catch {
    return dateStr;
  }
}

/**
 * Calculates optimal column widths for an XLSX worksheet
 */
function calculateColumnWidths(data: Record<string, any>[]): { wch: number }[] {
  if (!data || data.length === 0) return [];
  const keys = Object.keys(data[0]);
  return keys.map((key) => {
    let maxLen = key.length;
    for (const row of data) {
      const val = row[key];
      const strVal = val !== undefined && val !== null ? String(val) : '';
      if (strVal.length > maxLen) {
        maxLen = strVal.length;
      }
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 48) };
  });
}

/**
 * Builds the Executive Summary Sheet
 */
export function buildExecutiveSummarySheet(dataset: SystemDataset): Record<string, any>[] {
  const totalSchools = dataset.schools.length;
  const totalTeachers = dataset.teachers.filter((t) => !isSubdirectorOrNonTeachingRole(t)).length;
  const totalDirectors = dataset.directors.length;
  const totalStudents = dataset.students.length;
  const studentsWithDocs = dataset.students.filter((s) => s.hasDocuments).length;
  const studentsWithoutDocs = totalStudents - studentsWithDocs;
  const docPercent = totalStudents > 0 ? ((studentsWithDocs / totalStudents) * 100).toFixed(1) + '%' : '0%';

  return [
    { 'INDICADOR / MÉTRICA': 'Sistema / Entidade', 'VALOR / DADOS': 'Sigre - Rede de Gestão Escolar de Quêssua', 'OBSERVAÇÕES': 'Sistema Municipal Unificado' },
    { 'INDICADOR / MÉTRICA': 'Data e Hora da Emissão', 'VALOR / DADOS': new Date().toLocaleString('pt-PT'), 'OBSERVAÇÕES': 'Gerado pelo Administrador Geral' },
    { 'INDICADOR / MÉTRICA': 'Total de Escolas Registadas', 'VALOR / DADOS': totalSchools, 'OBSERVAÇÕES': 'Unidades da Rede Municipal de Ensino' },
    { 'INDICADOR / MÉTRICA': 'Total de Directores Homologados', 'VALOR / DADOS': totalDirectors, 'OBSERVAÇÕES': 'Gestores titulares das instituições' },
    { 'INDICADOR / MÉTRICA': 'Total de Professores Cadastrados', 'VALOR / DADOS': totalTeachers, 'OBSERVAÇÕES': 'Quadro docente ativo' },
    { 'INDICADOR / MÉTRICA': 'Total de Alunos Matriculados', 'VALOR / DADOS': totalStudents, 'OBSERVAÇÕES': 'Estudantes matriculados' },
    { 'INDICADOR / MÉTRICA': 'Alunos com Documentos Regularizados', 'VALOR / DADOS': studentsWithDocs, 'OBSERVAÇÕES': `${docPercent} da população discente` },
    { 'INDICADOR / MÉTRICA': 'Alunos sem Documentos (Apoio SIGE)', 'VALOR / DADOS': studentsWithoutDocs, 'OBSERVAÇÕES': 'Em processo de emissão de cédula/BI' },
    { 'INDICADOR / MÉTRICA': 'Estrutura do Documento Excel', 'VALOR / DADOS': 'Abas separadas e organizadas', 'OBSERVAÇÕES': '1. Resumo | 2. Professores | 3. Diretores | 4. Alunos | 5. Escolas' },
  ];
}

/**
 * Builds the Teachers Spreadsheet Data (Planilha de Professores)
 */
export function buildTeachersSheetData(teachers: AdminTeacher[]): Record<string, any>[] {
  const detailedList = getStoredTeachers();
  const detailedMap = new Map<string, TeacherRegistrationData>();
  detailedList.forEach((t) => {
    detailedMap.set(t.id, t);
    detailedMap.set(t.nomeCompleto.toLowerCase(), t);
  });

  const teachingOnly = teachers.filter((t) => !isSubdirectorOrNonTeachingRole(t));
  return teachingOnly.map((t, index) => {
    const detailed = t.registrationData || detailedMap.get(t.id) || detailedMap.get(t.name.toLowerCase());

    const niveis = detailed?.niveisLecciona?.map((n) => n.nome + (n.detalhe ? ` (${n.detalhe})` : '')).join('; ') || t.gradeClass || 'Ensino Primário';

    return {
      'Nº de Ordem': index + 1,
      'Nº Registo / ID': t.id,
      'Nome Completo': detailed?.nomeCompleto || t.name,
      'BI / NIF': detailed?.biNif || '00' + (100000000 + index) + 'ME042',
      'Gênero': detailed?.sexo || (index % 2 === 0 ? 'Feminino' : 'Masculino'),
      'Data de Nascimento': formatDate(detailed?.dataNascimento || '1985-05-15'),
      'Idade': detailed ? calculateAge(detailed.dataNascimento) : 38,
      'Faixa Etária': detailed?.faixaEtaria || '35-39',
      'Telefone de Contacto': detailed?.telefone || t.phone || '+244 923 000 000',
      'E-mail': detailed?.email || `${t.name.toLowerCase().replace(/\s+/g, '.')}@ucore.edu.ao`,
      'Escola / Instituição': detailed?.nomeEscola || t.schoolName || '',
      'Município': detailed?.municipioEscola || 'Quêssua',
      'Província': detailed?.provinciaEscola || 'Malanje',
      'Natureza da Escola': detailed?.naturezaEscola || 'Pública',
      'Função / Categoria': detailed?.funcaoCategoria || t.category || 'Professor Primário Efetivo',
      'Regime de Trabalho': detailed?.regimeTrabalho || 'Efectivo',
      'Nível Académico': detailed?.nivelAcademico || 'Licenciado',
      'Formação Pedagógica': detailed?.temFormacaoPedagogica ? 'Sim' : 'Não',
      'Classificação Pedagógica': detailed?.classificacaoPedagogica || 'Com magistério completo',
      'Disciplinas Leccionadas': detailed?.disciplinas || t.subject || 'Língua Portuguesa & Matemática',
      'Classes / Níveis Atendidos': niveis,
      'Sala de Aula': t.room || 'Sala 01',
      'Turma Atribuída': t.turma || 'Turma A',
      'Taxa de Presença (%)': (t.presenceRate || 98.5).toFixed(1) + '%',
      'Data de Cadastro': formatDate(detailed?.criadoEm || '2025-02-01'),
      'Situação no Sistema': 'Ativo / Homologado',
    };
  });
}

function calculateAge(birthDate?: string): number {
  if (!birthDate) return 35;
  const b = new Date(birthDate);
  if (isNaN(b.getTime())) return 35;
  const ageDiff = new Date().getFullYear() - b.getFullYear();
  return ageDiff > 0 ? ageDiff : 35;
}

/**
 * Builds the Directors Spreadsheet Data (Planilha de Diretores)
 */
export function buildDirectorsSheetData(directors: AdminDirector[]): Record<string, any>[] {
  return directors.map((d, index) => {
    return {
      'Nº de Ordem': index + 1,
      'Nº Registo / ID': d.id,
      'Nome Completo do Director(a)': d.name,
      'E-mail Institucional': d.email || `${d.name.toLowerCase().replace(/\s+/g, '.')}@ucore.edu.ao`,
      'Telefone': d.phone || '+244 923 000 000',
      'Escola sob Direcção': d.schoolName,
      'Localização da Escola': d.location || 'Quêssua Central',
      'Ano de Nomeação / Posse': d.appointmentYear || 2024,
      'Professores sob Gestão': d.teachersCount || 20,
      'Alunos sob Gestão': d.studentsCount || 400,
      'Avaliação de Desempenho (%)': (d.performanceRating || 85) + '%',
      'Data de Cadastro / Posse': 'Janeiro de ' + (d.appointmentYear || 2024),
      'Situação Funcional': d.status || 'Ativo',
    };
  });
}

/**
 * Builds the Students Spreadsheet Data (Planilha de Alunos)
 */
export function buildStudentsSheetData(students: AdminStudent[]): Record<string, any>[] {
  const detailedList = getStoredStudents();
  const detailedMap = new Map<string, StudentRegistrationData>();
  detailedList.forEach((s) => {
    detailedMap.set(s.id || '', s);
    detailedMap.set(s.name.toLowerCase(), s);
  });

  return students.map((st, index) => {
    const detailed = st.registrationData || detailedMap.get(st.id) || detailedMap.get(st.name.toLowerCase());

    const temDoc = st.hasDocuments || (detailed?.tipoDocumento && detailed.tipoDocumento !== 'sem Documento');
    const docTipo = detailed?.tipoDocumento || st.documentType || (temDoc ? 'BI' : 'sem Documento');
    const docNum = detailed?.numeroDocumento || st.numeroDocumento || (temDoc ? `00${20000000 + index}LA041` : 'Pendente de Registo');

    return {
      'Nº de Ordem': index + 1,
      'Nº Processo / Matrícula': detailed?.codigoMatricula || `MAT-${st.id}`,
      'Nome Completo do Aluno(a)': detailed?.nomeCompleto || st.name,
      'Gênero': st.gender === 'F' ? 'Feminino' : 'Masculino',
      'Data de Nascimento': formatDate(detailed?.dataNascimento || st.dataNascimento || '2015-06-10'),
      'Idade': detailed?.idade || st.idade || 9,
      'Tipo de Documento': docTipo,
      'Número do Documento': docNum,
      'Documentação Regularizada': temDoc ? 'Sim (Regular)' : 'Não (Sem Documento)',
      'Condição da Matrícula': (st.condicaoMatricula || detailed?.condicaoMatricula) === 'repetente' ? 'Repetente' : '1ª Vez',
      'Escola Alocada': st.schoolName || detailed?.escola || '',
      'Classe / Grau': detailed?.classe || st.gradeClass || '4ª Classe',
      'Turma': detailed?.turma || st.turma || 'Turma A',
      'Turno / Período': detailed?.turno || detailed?.periodo || 'Manhã',
      'Sala de Aula': detailed?.sala || st.room || 'Sala 03',
      'Encarregado de Educação': detailed?.encarregado || st.guardianName || 'Encarregado de Educação',
      'Grau de Parentesco': detailed?.parentescoEncarregado || 'Pais / Guardiões Legais',
      'Telefone do Encarregado': detailed?.telefone || '+244 923 000 000',
      'Telefone Alternativo': detailed?.telefoneAlternativo || 'Não informado',
      'Morada / Residência': detailed?.endereco || st.location || 'Quêssua',
      'Município': detailed?.municipio || 'Quêssua',
      'Província': detailed?.provincia || 'Malanje',
      'Necessidades Especiais': detailed?.isEnsinoEspecial || detailed?.temNecessidadesEspeciais ? 'Sim' : 'Não',
      'Taxa de Presença (%)': (st.presenceRate || 97.0).toFixed(1) + '%',
      'Desempenho / Média': (st.performanceScore || 8.5).toFixed(1) + ' / 10',
      'Data de Matrícula': formatDate(detailed?.dataCadastro || '2025-02-01'),
      'Situação da Matrícula': 'Ativa / Confirmada',
    };
  });
}

/**
 * Builds the Schools Spreadsheet Data (Planilha de Escolas)
 */
export function buildSchoolsSheetData(schools: AdminSchool[]): Record<string, any>[] {
  return schools.map((s, index) => {
    const totalStudents = (s.studentsWithDocs || 0) + (s.studentsWithoutDocs || 0);
    return {
      'Nº de Ordem': index + 1,
      'Código / ID': s.id,
      'Nome da Escola': s.name,
      'Director(a) Titular': s.directorName,
      'Categoria / Nível': s.category,
      'Natureza Jurídica': s.natureza || 'Pública',
      'Localização': s.location,
      'Telefone': s.phone,
      'E-mail': s.email,
      'Salas de Aula': s.roomsCount,
      'Turmas Ativas': s.turmasCount,
      'Professores Alocados': s.teachersCount,
      'Alunos c/ Documentos': s.studentsWithDocs,
      'Alunos s/ Documentos': s.studentsWithoutDocs,
      'Total Geral de Alunos': totalStudents,
      'Taxa de Desempenho (%)': s.performanceRate + '%',
      'Taxa de Presença (%)': s.attendanceRate + '%',
    };
  });
}

/**
 * Helper to add a styled sheet with pinned frozen header, autoFilter, auto-column widths,
 * zebra stripes, and clean numeric formatting.
 */
function appendExcelJsSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  data: Record<string, any>[],
  options?: { enableFilter?: boolean; tabColor?: string; headerBg?: string }
): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(sheetName, {
    properties: options?.tabColor ? { tabColor: { argb: options.tabColor } } : undefined,
    views: [{ state: 'frozen', ySplit: 1, showGridLines: true }],
  });

  if (!data || data.length === 0) {
    ws.addRow(['Sem registos disponíveis']);
    return ws;
  }

  const columns = Object.keys(data[0]);

  // Set columns and auto widths
  ws.columns = columns.map((col) => {
    let maxLen = col.length;
    for (const row of data) {
      const val = row[col];
      const strVal = val !== undefined && val !== null ? String(val) : '';
      if (strVal.length > maxLen) {
        maxLen = strVal.length;
      }
    }
    return {
      header: col,
      key: col,
      width: Math.min(Math.max(maxLen + 4, 12), 48),
    };
  });

  // Header Row styling (Linha 1) - Estilo Institucional
  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: options?.headerBg || 'FF0B3D5C' },
    };
    cell.font = {
      name: 'Segoe UI',
      size: 10,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: false,
    };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0E7490' } },
      bottom: { style: 'medium', color: { argb: 'FF0E7490' } },
      left: { style: 'thin', color: { argb: 'FF0B3D5C' } },
      right: { style: 'thin', color: { argb: 'FF0B3D5C' } },
    };
  });

  // Add rows with zebra styling & borders
  data.forEach((rowData, idx) => {
    const row = ws.addRow(rowData);
    row.height = 22;
    const isEven = idx % 2 === 1;

    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = {
        name: 'Segoe UI',
        size: 9.5,
        color: { argb: 'FF1E293B' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isEven ? 'FFF8FAFC' : 'FFFFFFFF' },
      };

      const val = cell.value;
      const strVal = String(val ?? '').trim();

      if (typeof val === 'number') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = Number.isInteger(val) ? '#,##0' : '#,##0.0';
      } else if (strVal.endsWith('%')) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });
  });

  // Apply native Excel AutoFilter cleanly from row 1 to last row
  if (options?.enableFilter !== false && ws.actualRowCount > 1 && columns.length > 0) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: ws.actualRowCount, column: columns.length },
    };
  }

  return ws;
}

/**
 * Triggers native browser download for an ExcelJS workbook
 */
async function triggerWorkbookDownload(wb: ExcelJS.Workbook, filename: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * EXPORT 1: Full Consolidated Multi-Tab Workbook (.xlsx)
 * Exports all data into a single, perfectly structured Excel document with separate tabs:
 * 1. Resumo Geral
 * 2. Professores (c/ auto-filtros)
 * 3. Diretores (c/ auto-filtros)
 * 4. Alunos (c/ auto-filtros)
 * 5. Escolas da Rede (c/ auto-filtros)
 */
export async function exportConsolidatedExcel(
  dataset?: Partial<SystemDataset>, 
  customFileName?: string
): Promise<void> {
  const unified = getUnifiedSystemDataset(dataset);
  const dateTag = new Date().toISOString().substring(0, 10);
  const filename = customFileName || `Sigre_Relatorio_Geral_Consolidado_${dateTag}.xlsx`;

  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sigre';
    wb.lastModifiedBy = 'Administrador Municipal';
    wb.created = new Date();

    // 1. Resumo Executivo
    const summaryData = buildExecutiveSummarySheet(unified);
    appendExcelJsSheet(wb, 'Resumo Geral', summaryData, { enableFilter: false, tabColor: 'FF0B3D5C' });

    // 2. Professores
    const teachersData = buildTeachersSheetData(unified.teachers);
    appendExcelJsSheet(wb, 'Professores', teachersData, { enableFilter: true, tabColor: 'FF0E7490' });

    // 3. Diretores
    const directorsData = buildDirectorsSheetData(unified.directors);
    appendExcelJsSheet(wb, 'Diretores', directorsData, { enableFilter: true, tabColor: 'FF0E7490' });

    // 4. Alunos
    const studentsData = buildStudentsSheetData(unified.students);
    appendExcelJsSheet(wb, 'Alunos', studentsData, { enableFilter: true, tabColor: 'FF0891B2' });

    // 5. Escolas da Rede
    const schoolsData = buildSchoolsSheetData(unified.schools);
    appendExcelJsSheet(wb, 'Escolas da Rede', schoolsData, { enableFilter: true, tabColor: 'FF0B3D5C' });

    await triggerWorkbookDownload(wb, filename);
  } catch (err) {
    console.warn('Fallback para XLSX SheetJS na exportação consolidada:', err);
    const wb = XLSX.utils.book_new();

    const summaryData = buildExecutiveSummarySheet(unified);
    const wsSummary = XLSX.utils.json_to_sheet(summaryData);
    wsSummary['!cols'] = calculateColumnWidths(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo Geral');

    const teachersData = buildTeachersSheetData(unified.teachers);
    const wsTeachers = XLSX.utils.json_to_sheet(teachersData);
    wsTeachers['!cols'] = calculateColumnWidths(teachersData);
    if (wsTeachers['!ref']) wsTeachers['!autofilter'] = { ref: wsTeachers['!ref'] };
    XLSX.utils.book_append_sheet(wb, wsTeachers, 'Professores');

    const directorsData = buildDirectorsSheetData(unified.directors);
    const wsDirectors = XLSX.utils.json_to_sheet(directorsData);
    wsDirectors['!cols'] = calculateColumnWidths(directorsData);
    if (wsDirectors['!ref']) wsDirectors['!autofilter'] = { ref: wsDirectors['!ref'] };
    XLSX.utils.book_append_sheet(wb, wsDirectors, 'Diretores');

    const studentsData = buildStudentsSheetData(unified.students);
    const wsStudents = XLSX.utils.json_to_sheet(studentsData);
    wsStudents['!cols'] = calculateColumnWidths(studentsData);
    if (wsStudents['!ref']) wsStudents['!autofilter'] = { ref: wsStudents['!ref'] };
    XLSX.utils.book_append_sheet(wb, wsStudents, 'Alunos');

    const schoolsData = buildSchoolsSheetData(unified.schools);
    const wsSchools = XLSX.utils.json_to_sheet(schoolsData);
    wsSchools['!cols'] = calculateColumnWidths(schoolsData);
    if (wsSchools['!ref']) wsSchools['!autofilter'] = { ref: wsSchools['!ref'] };
    XLSX.utils.book_append_sheet(wb, wsSchools, 'Escolas da Rede');

    XLSX.writeFile(wb, filename);
  }
}

/**
 * EXPORT 2: Single Sheet Export for Teachers (.xlsx) with auto-filter enabled
 */
export async function exportTeachersExcel(teachers?: AdminTeacher[], customFileName?: string): Promise<void> {
  const unified = getUnifiedSystemDataset({ teachers });
  const dateTag = new Date().toISOString().substring(0, 10);
  const filename = customFileName || `Sigre_Planilha_Professores_${dateTag}.xlsx`;

  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sigre';
    wb.created = new Date();
    const teachersData = buildTeachersSheetData(unified.teachers);
    appendExcelJsSheet(wb, 'Professores Cadastrados', teachersData, { enableFilter: true, tabColor: 'FF0E7490' });
    await triggerWorkbookDownload(wb, filename);
  } catch (err) {
    console.warn('Fallback para XLSX SheetJS:', err);
    const wb = XLSX.utils.book_new();
    const teachersData = buildTeachersSheetData(unified.teachers);
    const ws = XLSX.utils.json_to_sheet(teachersData);
    ws['!cols'] = calculateColumnWidths(teachersData);
    if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws, 'Professores Cadastrados');
    XLSX.writeFile(wb, filename);
  }
}

/**
 * EXPORT 3: Single Sheet Export for Directors (.xlsx) with auto-filter enabled
 */
export async function exportDirectorsExcel(directors?: AdminDirector[], customFileName?: string): Promise<void> {
  const unified = getUnifiedSystemDataset({ directors });
  const dateTag = new Date().toISOString().substring(0, 10);
  const filename = customFileName || `Sigre_Planilha_Diretores_${dateTag}.xlsx`;

  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sigre';
    wb.created = new Date();
    const directorsData = buildDirectorsSheetData(unified.directors);
    appendExcelJsSheet(wb, 'Diretores Homologados', directorsData, { enableFilter: true, tabColor: 'FF0E7490' });
    await triggerWorkbookDownload(wb, filename);
  } catch (err) {
    console.warn('Fallback para XLSX SheetJS:', err);
    const wb = XLSX.utils.book_new();
    const directorsData = buildDirectorsSheetData(unified.directors);
    const ws = XLSX.utils.json_to_sheet(directorsData);
    ws['!cols'] = calculateColumnWidths(directorsData);
    if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws, 'Diretores Homologados');
    XLSX.writeFile(wb, filename);
  }
}

/**
 * EXPORT 4: Single Sheet Export for Students (.xlsx) with auto-filter enabled
 */
export async function exportStudentsExcel(students?: AdminStudent[], customFileName?: string): Promise<void> {
  const unified = getUnifiedSystemDataset({ students });
  const dateTag = new Date().toISOString().substring(0, 10);
  const filename = customFileName || `Sigre_Planilha_Alunos_${dateTag}.xlsx`;

  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sigre';
    wb.created = new Date();
    const studentsData = buildStudentsSheetData(unified.students);
    appendExcelJsSheet(wb, 'Alunos Matriculados', studentsData, { enableFilter: true, tabColor: 'FF0891B2' });
    await triggerWorkbookDownload(wb, filename);
  } catch (err) {
    console.warn('Fallback para XLSX SheetJS:', err);
    const wb = XLSX.utils.book_new();
    const studentsData = buildStudentsSheetData(unified.students);
    const ws = XLSX.utils.json_to_sheet(studentsData);
    ws['!cols'] = calculateColumnWidths(studentsData);
    if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws, 'Alunos Matriculados');
    XLSX.writeFile(wb, filename);
  }
}

/**
 * EXPORT 5: Single Sheet Export for Schools (.xlsx) with auto-filter enabled
 */
export async function exportSchoolsExcel(schools?: AdminSchool[], customFileName?: string): Promise<void> {
  const unified = getUnifiedSystemDataset({ schools });
  const dateTag = new Date().toISOString().substring(0, 10);
  const filename = customFileName || `Sigre_Planilha_Escolas_${dateTag}.xlsx`;

  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sigre';
    wb.created = new Date();
    const schoolsData = buildSchoolsSheetData(unified.schools);
    appendExcelJsSheet(wb, 'Escolas Municipais', schoolsData, { enableFilter: true, tabColor: 'FF0B3D5C' });
    await triggerWorkbookDownload(wb, filename);
  } catch (err) {
    console.warn('Fallback para XLSX SheetJS:', err);
    const wb = XLSX.utils.book_new();
    const schoolsData = buildSchoolsSheetData(unified.schools);
    const ws = XLSX.utils.json_to_sheet(schoolsData);
    ws['!cols'] = calculateColumnWidths(schoolsData);
    if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws, 'Escolas Municipais');
    XLSX.writeFile(wb, filename);
  }
}

// Re-export official ministerial SIGE statistical export functions
export {
  exportOfficialSigeExcel,
  exportStandaloneSigeHtml,
  aggregateSigeDataset,
  buildOfficialSigeSheetDefinitions,
  buildSigeJsonPayload,
} from './sigeAggregation';
export type { SigeAggregatedReport } from './sigeAggregation';
