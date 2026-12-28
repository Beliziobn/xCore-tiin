import type {
  AdminSchool,
  AdminTeacher,
  DirectorClass,
  DirectorTeacher,
  TeacherRegistrationData,
  TeacherScheduleItem,
  TeacherTurmaAssignment,
  TurmaDetail,
  TeacherFaixaEtaria,
  TeacherNaturezaEscola,
  TeacherTipoInstituicao,
  TeacherFuncaoCategoria,
  TeacherClassificacaoPedagogica,
  TeacherNivelAcademico,
  TeacherRegimeTrabalho,
  TeacherTeachingLevel,
  TeacherAuditLog,
} from '../types';
import { normalizeTeacherSchedule } from './teacherSchedule';
import {
  saveTeacherToFirestore,
  deleteTeacherFromFirestore,
  clearAllTeachersFromFirestore,
  saveClassToFirestore,
  saveUserToFirestore,
  updateApplicationInFirestore,
  deleteApplicationFromFirestore,
  isBannedSchoolOrEntity,
  isEntityTombstoned,
} from './firestoreSync';
import { purgeDeletedAccountCredentials } from './authApprovalStorage';
import { getLoadedCanonicalSeedSync } from './canonicalSeedLoader';
import { directorClassesData } from '../data/directorData';
import {
  areSameCanonicalSchool,
  doesTeacherBelongToSchool,
  isPlaceholderSchoolName,
  resolveCanonicalSchool,
} from './schoolMatcher';
import { normalizeClasseName, normalizeTurmaName } from './turmaStudentsService';
import { getStoredStudents, getRegisteredSchoolsFromStorage } from './studentStorage';
import { safeReadLocalStorageArray } from './gradeDataSanitizer';
import { isExpressApiAvailable } from './apiAvailability';
import {
  computeTeacherProfileCompleteness,
  hasLinkedLoginAccount,
  mergeTeacherRecords,
} from './teacherIdentity';
import { allowsMultipleTeachersInTurma } from '../data/educationStructure';

function splitCleanSubjectsList(raw?: string): string[] {
  const s = String(raw || '').trim();
  if (!s) return [];
  const norm = s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (
    norm === 'sem disciplinas atribuidas' ||
    norm === 'sem disciplinas' ||
    norm === 'sem disciplina' ||
    norm === 'nenhuma' ||
    norm === 'nenhuma disciplina' ||
    norm === '0 disciplinas'
  ) {
    return [];
  }
  return Array.from(
    new Set(
      s
        .split(/[,;|]+/)
        .map((p) => p.trim())
        .filter(Boolean)
    )
  );
}

export const STORAGE_KEY_TEACHERS = 'ucore_registered_teachers_v2';

/**
 * Identifica se um registo ou utilizador corresponde a Subdirector de Escola
 * (Subdirector Pedagógico, Subdirector Administrativo / Director Administrativo)
 * ou membro não-docente da secretaria a quem NÃO deve ser atribuída regência de turma.
 */
export function isSubdirectorOrNonTeachingRole(entity: any): boolean {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.type === 'funcionario' || entity.type === 'diretor') return true;
  const rawRole = String(entity.role || '').trim().toLowerCase();
  if (rawRole === 'diretor' || rawRole === 'director') return true;

  const schoolRole = String(entity.schoolRole || entity.registrationData?.schoolRole || '')
    .trim()
    .toLowerCase();
  if (
    schoolRole === 'subdiretor_pedagogico' ||
    schoolRole === 'subdiretor_administrativo' ||
    schoolRole === 'secretario_escolar' ||
    schoolRole === 'diretor_geral' ||
    schoolRole === 'director_geral' ||
    schoolRole === 'diretor_administrativo' ||
    schoolRole === 'director_administrativo'
  ) {
    return true;
  }

  const combinedText = [
    entity.role,
    entity.roleRequested,
    entity.category,
    entity.funcaoCategoria,
    entity.cargo,
    entity.subject,
    entity.gradeClass,
    entity.registrationData?.funcaoCategoria,
    entity.registrationData?.cargo,
    entity.registrationData?.disciplinas,
  ]
    .filter(Boolean)
    .map((v) =>
      String(v)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
    )
    .join(' | ');

  if (
    combinedText.includes('subdirector') ||
    combinedText.includes('subdiretor') ||
    combinedText.includes('sub-director') ||
    combinedText.includes('sub-diretor') ||
    combinedText.includes('director administrativo') ||
    combinedText.includes('diretor administrativo') ||
    combinedText.includes('director de escola') ||
    combinedText.includes('diretor de escola') ||
    combinedText.includes('director geral') ||
    combinedText.includes('diretor geral') ||
    combinedText.includes('director(a)') ||
    combinedText.includes('diretor(a)') ||
    combinedText.includes('secretario escolar') ||
    combinedText.includes('secretaria escolar') ||
    combinedText.includes('chefe de secretaria') ||
    combinedText.includes('auxiliar de accao educativa')
  ) {
    return true;
  }

  return false;
}

export interface SubdirectorRoleProfile {
  isNonTeaching: boolean;
  roleType: 'subdiretor_pedagogico' | 'subdiretor_administrativo' | 'secretario_escolar' | null;
  cargoLabel: string;
  areaAtuacao: string;
  gabinete: string;
  turmaLabel: string;
  funcoesResumo: string;
  atribuicoesList: string[];
}

/**
 * Retorna o perfil funcional institucional dos Subdirectores e Secretários Escolares
 * segundo o regulamento das escolas (MED / SIGRE), garantindo que nunca recebam turmas.
 */
export function getSubdirectorRoleProfile(entity: any): SubdirectorRoleProfile {
  if (!isSubdirectorOrNonTeachingRole(entity)) {
    return {
      isNonTeaching: false,
      roleType: null,
      cargoLabel: 'Docente / Professor',
      areaAtuacao: 'Ensino Geral',
      gabinete: 'Sala 01',
      turmaLabel: 'Turma A',
      funcoesResumo: '',
      atribuicoesList: [],
    };
  }

  const schoolRole = String(entity?.schoolRole || entity?.registrationData?.schoolRole || '')
    .trim()
    .toLowerCase();
  const combinedText = [
    entity?.role,
    entity?.roleRequested,
    entity?.category,
    entity?.funcaoCategoria,
    entity?.cargo,
    entity?.subject,
    entity?.gradeClass,
    entity?.registrationData?.funcaoCategoria,
    entity?.registrationData?.cargo,
    entity?.registrationData?.disciplinas,
  ]
    .filter(Boolean)
    .map((v) =>
      String(v)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
    )
    .join(' | ');

  if (
    schoolRole === 'subdiretor_administrativo' ||
    combinedText.includes('administrativo')
  ) {
    return {
      isNonTeaching: true,
      roleType: 'subdiretor_administrativo',
      cargoLabel: 'Subdirector Administrativo',
      areaAtuacao: 'Gestão Administrativa, Patrimonial e Efetividade',
      gabinete: 'Gabinete da Subdirecção Administrativa',
      turmaLabel: 'Sem Turma (Subdirecção Administrativa)',
      funcoesResumo:
        'Gestão administrativa, financeira e patrimonial da escola, controlo de assiduidade, livro de ponto e declaração de efetividade do pessoal.',
      atribuicoesList: [
        'Controlo de Assiduidade e Efetividade Mensal',
        'Gestão Administrativa, Financeira e Patrimonial',
        'Logística Escolar, Conservação e Recursos Humanos',
      ],
    };
  }

  if (
    schoolRole === 'secretario_escolar' ||
    combinedText.includes('secretario') ||
    combinedText.includes('secretaria')
  ) {
    return {
      isNonTeaching: true,
      roleType: 'secretario_escolar',
      cargoLabel: 'Secretário Escolar',
      areaAtuacao: 'Secretaria Geral, Expediente e Arquivo Académico',
      gabinete: 'Secretaria Escolar',
      turmaLabel: 'Sem Turma (Secretaria Escolar)',
      funcoesResumo:
        'Gestão do expediente geral, matrículas, processos individuais de alunos e funcionários, emissão de certidões/declarações e arquivo académico.',
      atribuicoesList: [
        'Gestão de Matrículas e Processos Individuais',
        'Expediente Geral e Emissão de Documentos',
        'Arquivo Académico e Estatística Escolar',
      ],
    };
  }

  return {
    isNonTeaching: true,
    roleType: 'subdiretor_pedagogico',
    cargoLabel: 'Subdirector Pedagógico',
    areaAtuacao: 'Coordenação e Supervisão Pedagógica',
    gabinete: 'Gabinete da Subdirecção Pedagógica',
    turmaLabel: 'Sem Turma (Subdirecção Pedagógica)',
    funcoesResumo:
      'Coordenação pedagógica e metodológica, supervisão curricular, acompanhamento de mini-pautas, pautas gerais e avaliação do rendimento escolar.',
    atribuicoesList: [
      'Supervisão Curricular e Planificação Pedagógica',
      'Coordenação de Mini-Pautas, Pautas e Avaliações',
      'Acompanhamento Metodológico do Corpo Docente',
    ],
  };
}

/**
 * Identifica se um texto de classe/turma/sala representa um valor vazio ou "a atribuir"
 * (isto é, professor ainda sem turma atribuída pelos superiores).
 */
export function isUnassignedTurmaValue(value?: string): boolean {
  const clean = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!clean) return true;
  return (
    clean === '---' ||
    clean === '-' ||
    clean === 'n/a' ||
    clean === 'a definir' ||
    clean === 'a atribuir' ||
    clean === 'sem turma' ||
    clean === 'sem turma atribuida' ||
    clean === 'nenhuma' ||
    clean === 'pendente' ||
    clean === 'aguardando atribuicao' ||
    clean.startsWith('sem turma')
  );
}

export function isUnassignedGradeValue(value?: string): boolean {
  if (isUnassignedTurmaValue(value)) return true;
  const clean = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  return (
    clean === 'ensino primario' ||
    clean === 'ensino geral' ||
    clean === 'ensino regular' ||
    clean === 'educacao geral' ||
    clean === 'direccao / administracao'
  );
}

/**
 * Extrai a lista efetiva e autoritativa de turmas atribuídas a um docente.
 * Nunca inventa turmas pré-definidas para docentes recém-cadastrados.
 */
export function getEffectiveTeacherAssignments(teacher: any): TeacherTurmaAssignment[] {
  if (!teacher || typeof teacher !== 'object') return [];
  if (isSubdirectorOrNonTeachingRole(teacher)) return [];

  const topTs = Number(teacher._assignmentsUpdatedAt || teacher._updatedAt || 0);
  const regTs = Number(
    teacher.registrationData?._assignmentsUpdatedAt ||
      teacher.registrationData?._updatedAt ||
      0
  );
  const topHasExplicit =
    Array.isArray(teacher.assignedTurmas) || typeof teacher._clearAssignments === 'boolean';
  const regHasExplicit =
    Boolean(teacher.registrationData && typeof teacher.registrationData === 'object') &&
    (Array.isArray(teacher.registrationData.assignedTurmas) ||
      typeof teacher.registrationData._clearAssignments === 'boolean');

  const source =
    regHasExplicit && (!topHasExplicit || regTs > topTs)
      ? teacher.registrationData
      : teacher;

  if (source._clearAssignments === true) return [];

  if (Array.isArray(source.assignedTurmas)) {
    return source.assignedTurmas.filter(
      (a: any) =>
        a &&
        !isUnassignedGradeValue(a.gradeClass) &&
        !isUnassignedTurmaValue(a.turma)
    );
  }
  if (
    source !== teacher.registrationData &&
    teacher._clearAssignments !== true &&
    Array.isArray(teacher.registrationData?.assignedTurmas) &&
    teacher.registrationData?._clearAssignments !== true
  ) {
    return teacher.registrationData.assignedTurmas.filter(
      (a: any) =>
        a &&
        !isUnassignedGradeValue(a.gradeClass) &&
        !isUnassignedTurmaValue(a.turma)
    );
  }

  return [];
}

/**
 * Resolve o timestamp mais recente de atualização de turmas de um registo de professor.
 * Prioriza estritamente `_assignmentsUpdatedAt` para que sincronizações genéricas (`_updatedAt`)
 * de registos sem turma nunca sobreponham uma atribuição ou limpeza explícita feita pelo Diretor.
 */
export function getTeacherAssignmentTimestamp(record: any): number {
  if (!record || typeof record !== 'object') return 0;
  const explicit = Math.max(
    Number(record._assignmentsUpdatedAt || 0),
    Number(record.registrationData?._assignmentsUpdatedAt || 0)
  );
  if (explicit > 0) return explicit;

  const hasNonEmptyAssigned =
    (Array.isArray(record.assignedTurmas) &&
      record.assignedTurmas.some(
        (a: any) => a && !isUnassignedGradeValue(a.gradeClass) && !isUnassignedTurmaValue(a.turma)
      )) ||
    (Array.isArray(record.registrationData?.assignedTurmas) &&
      record.registrationData.assignedTurmas.some(
        (a: any) => a && !isUnassignedGradeValue(a.gradeClass) && !isUnassignedTurmaValue(a.turma)
      ));

  if (hasNonEmptyAssigned) {
    const updated = Math.max(
      Number(record._updatedAt || 0),
      Number(record.registrationData?._updatedAt || 0)
    );
    if (updated > 0) return updated;
    const iso = Date.parse(
      String(
        record.atualizadoEm ||
          record.updatedAt ||
          record.registrationData?.atualizadoEm ||
          ''
      )
    );
    return Number.isFinite(iso) && iso > 0 ? iso : 1;
  }

  return 0;
}

/**
 * Resolve qual lista de `assignedTurmas` deve prevalecer ao fundir dois registos do mesmo professor,
 * respeitando timestamps de atribuição (`_assignmentsUpdatedAt`) e limpezas explícitas.
 */
export function resolveLatestAssignedTurmas(
  prev: any,
  next: any
): {
  assignedTurmas: TeacherTurmaAssignment[];
  _assignmentsUpdatedAt: number;
  _clearAssignments: boolean;
} {
  const prevTs = getTeacherAssignmentTimestamp(prev);
  const nextTs = getTeacherAssignmentTimestamp(next);
  const prevList = getEffectiveTeacherAssignments(prev);
  const nextList = getEffectiveTeacherAssignments(next);
  const prevExplicitClear =
    (prev?._clearAssignments === true || prev?.registrationData?._clearAssignments === true) &&
    (prevTs > 0 || prevList.length === 0);
  const nextExplicitClear =
    (next?._clearAssignments === true || next?.registrationData?._clearAssignments === true) &&
    (nextTs > 0 || nextList.length === 0);

  if (nextTs > prevTs) {
    return {
      assignedTurmas: nextList,
      _assignmentsUpdatedAt: nextTs,
      _clearAssignments: nextList.length === 0 && (nextTs > 0 || nextExplicitClear),
    };
  }
  if (prevTs > nextTs) {
    return {
      assignedTurmas: prevList,
      _assignmentsUpdatedAt: prevTs,
      _clearAssignments: prevList.length === 0 && (prevTs > 0 || prevExplicitClear),
    };
  }
  if (nextExplicitClear && !prevExplicitClear && nextTs >= prevTs && (nextTs > 0 || prevList.length === 0)) {
    return {
      assignedTurmas: [],
      _assignmentsUpdatedAt: Math.max(prevTs, nextTs),
      _clearAssignments: true,
    };
  }
  if (nextList.length > 0) {
    return {
      assignedTurmas: nextList,
      _assignmentsUpdatedAt: Math.max(prevTs, nextTs, 1),
      _clearAssignments: false,
    };
  }
  if (prevList.length > 0 && !(nextExplicitClear && nextTs > 0 && nextTs >= prevTs)) {
    return {
      assignedTurmas: prevList,
      _assignmentsUpdatedAt: Math.max(prevTs, nextTs, 1),
      _clearAssignments: false,
    };
  }
  return {
    assignedTurmas: [],
    _assignmentsUpdatedAt: Math.max(prevTs, nextTs),
    _clearAssignments: Boolean(nextExplicitClear || prevExplicitClear),
  };
}

/**
 * Verifica se uma combinação (Classe + Turma) já está atribuída a OUTRO professor ativo
 * na mesma escola. Regra oficial: apenas um único professor pode deter a mesma turma da mesma classe.
 */
export function findTurmaAssignmentConflict(params: {
  gradeClass: string;
  turma: string;
  schoolName?: string;
  schoolId?: string;
  excludeTeacherId?: string;
  excludeTeacher?: any;
  allSchoolTeachers?: DirectorTeacher[];
}): { hasConflict: boolean; ownerTeacher?: DirectorTeacher; ownerName?: string } {
  const normClasse = normalizeClasseName(params.gradeClass);
  const normTurma = normalizeTurmaName(params.turma);
  if (!normClasse || !normTurma || isUnassignedGradeValue(normClasse) || isUnassignedTurmaValue(normTurma)) {
    return { hasConflict: false };
  }

  let candidates: any[] = [];
  if (Array.isArray(params.allSchoolTeachers) && params.allSchoolTeachers.length > 0) {
    candidates = params.allSchoolTeachers;
  } else if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    const map = new Map<string, any>();
    try {
      const parsedDir = safeReadLocalStorageArray<any>('ucore_director_teachers_v1');
      const seenTeacherIds = new Set<string>();
      const seenBiNifs = new Set<string>();
      const seenEmails = new Set<string>();
      parsedDir.forEach((t: any) => {
        if (!t?.id) return;
        map.set(t.id, t);
        seenTeacherIds.add(String(t.id).trim().toLowerCase());
        const bi = String(t.biNif || t.bi || t.registrationData?.biNif || '').trim().replace(/\s+/g, '').toLowerCase();
        if (bi.length >= 5) seenBiNifs.add(bi);
        const em = String(t.email || t.registrationData?.email || '').trim().toLowerCase();
        if (em) seenEmails.add(em);
      });
      getStoredTeachers().forEach((dt) => {
        if (!dt?.id) return;
        const dtId = String(dt.id).trim().toLowerCase();
        const dtBi = String(dt.biNif || '').trim().replace(/\s+/g, '').toLowerCase();
        const dtEm = String(dt.email || '').trim().toLowerCase();
        if (
          seenTeacherIds.has(dtId) ||
          (dtBi.length >= 5 && seenBiNifs.has(dtBi)) ||
          (dtEm && seenEmails.has(dtEm))
        ) {
          return;
        }
        map.set(dt.id, {
          id: dt.id,
          name: dt.nomeCompleto,
          schoolName: dt.nomeEscola,
          schoolId: dt.escolaId,
          email: dt.email,
          biNif: dt.biNif,
          status: dt.status,
          assignedTurmas: dt.assignedTurmas,
          _assignmentsUpdatedAt: dt._assignmentsUpdatedAt,
          _clearAssignments: dt._clearAssignments,
          registrationData: dt,
        });
      });
    } catch {}
    candidates = Array.from(map.values());
  }

  const allSchools: AdminSchool[] = getRegisteredSchoolsFromStorage();

  const targetSchoolObj: AdminSchool | undefined =
    params.schoolName || params.schoolId
      ? resolveCanonicalSchool(allSchools, {
          schoolId: params.schoolId,
          schoolName: params.schoolName,
        }) || ({ id: params.schoolId || '', name: params.schoolName || '' } as AdminSchool)
      : undefined;

  for (const t of candidates) {
    if (!t || isSubdirectorOrNonTeachingRole(t)) continue;
    if (String(t.status || 'Ativo').trim().toLowerCase() === 'inativo') continue;
    if (params.excludeTeacherId && t.id === params.excludeTeacherId) continue;
    if (params.excludeTeacher && isSameCanonicalTeacher(t, params.excludeTeacher)) continue;

    if (
      targetSchoolObj &&
      targetSchoolObj.name &&
      !isPlaceholderSchoolName(targetSchoolObj.name) &&
      !doesTeacherBelongToSchool(t, targetSchoolObj, allSchools.length > 0 ? allSchools : undefined)
    ) {
      continue;
    }

    const effective = getEffectiveTeacherAssignments(t);
    const conflictMatch = effective.some(
      (a) =>
        normalizeClasseName(a.gradeClass) === normClasse &&
        normalizeTurmaName(a.turma) === normTurma
    );
    if (conflictMatch) {
      return {
        hasConflict: true,
        ownerTeacher: t as DirectorTeacher,
        ownerName: t.name || t.nomeCompleto || 'Outro Professor',
      };
    }
  }

  return { hasConflict: false };
}

// 1. Calculate Age and Age Bracket (Faixa Etária)
export function calculateAge(birthDateString: string): number {
  if (!birthDateString) return 30;
  const birth = new Date(birthDateString);
  if (isNaN(birth.getTime())) return 30;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

export function calculateFaixaEtaria(birthDateString: string): TeacherFaixaEtaria {
  const age = calculateAge(birthDateString);
  if (age < 18) return 'menor de 18';
  if (age <= 19) return '18-19';
  if (age <= 24) return '20-24';
  if (age <= 29) return '25-29';
  if (age <= 34) return '30-34';
  if (age <= 39) return '35-39';
  return 'mais de 39 anos';
}

// 2. Cascade Pedagogical Classification
export function computeClassificacaoPedagogica(
  temFormacao: boolean,
  temMagisterio: boolean,
  temImne: boolean,
  temOutra: boolean
): TeacherClassificacaoPedagogica {
  if (!temFormacao) {
    return 'Sem Magistério e sem Formação pedagógica';
  }
  if (temMagisterio || temImne) {
    return 'Com magistério e com IMNE completo';
  }
  if (temOutra) {
    return 'Sem Magistério e com formação Pedagógica';
  }
  return 'Sem Magistério e sem Formação pedagógica';
}

// Standard Teaching Level Definitions
export const TEACHING_LEVELS_CATALOG: {
  id: string;
  nome: string;
  tipoDetalhe?: 'etapa' | 'modulo' | 'ano_eja' | 'texto' | 'classe';
  opcoesDetalhe?: string[];
}[] = [
  { id: 'pre_escola', nome: 'Pré-escola / Classe de Iniciação' },
  {
    id: 'primario',
    nome: 'Ensino Primário — Monodocência (1.ª a 4.ª classe)',
    tipoDetalhe: 'classe',
    opcoesDetalhe: ['1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe'],
  },
  {
    id: 'monodocencia_coadjuvada',
    nome: 'Monodocência Coadjuvada / Assistida (5.ª e 6.ª classe)',
    tipoDetalhe: 'classe',
    opcoesDetalhe: ['5ª Classe', '6ª Classe'],
  },
  { id: 'praeer', nome: 'PRAEER', tipoDetalhe: 'etapa', opcoesDetalhe: ['Etapa 1', 'Etapa 2', 'Etapa 3'] },
  { id: 'primario_adultos', nome: 'Ensino Primário de Adultos' },
  { id: 'alfabetizacao', nome: 'Alfabetização', tipoDetalhe: 'modulo', opcoesDetalhe: ['Módulo 1', 'Módulo 2', 'Módulo 3'] },
  { id: 'eja', nome: 'EJA', tipoDetalhe: 'ano_eja', opcoesDetalhe: ['Módulo 1', 'Módulo 2', 'Módulo 3'] },
  {
    id: 'i_ciclo_geral',
    nome: 'I Ciclo do Ensino Secundário Geral (7.ª a 9.ª classe)',
    tipoDetalhe: 'classe',
    opcoesDetalhe: ['7ª Classe', '8ª Classe', '9ª Classe'],
  },
  {
    id: 'i_ciclo_tecnico',
    nome: 'I Ciclo do Ensino Secundário Técnico-Profissional',
    tipoDetalhe: 'classe',
    opcoesDetalhe: ['7ª Classe', '8ª Classe', '9ª Classe'],
  },
  { id: 'ii_ciclo_geral', nome: 'II Ciclo do Ensino Secundário Geral' },
  { id: 'ii_ciclo_tecnico', nome: 'II Ciclo do Ensino Secundário Técnico-Profissional' },
  { id: 'ii_ciclo_formacao_prof', nome: 'II Ciclo do Ensino Secundário de Formação de Professores' },
  { id: 'outro', nome: 'Outro', tipoDetalhe: 'texto' },
];

export const NATUREZA_OPTIONS: TeacherNaturezaEscola[] = ['Pública', 'Público-Privada', 'Privada'];

export const TIPO_INSTITUICAO_OPTIONS: TeacherTipoInstituicao[] = [
  'Creche',
  'Jardim de infância',
  'Centro infantil',
  'CIC / CEC',
  'Escola com classe de Iniciação',
  'Outro',
];

export const FUNCAO_CATEGORIA_OPTIONS: TeacherFuncaoCategoria[] = [
  'Educador(a) de Infância',
  'Auxiliar de Acção Educativa',
  'Docente / Professor',
  'Alfabetizador(a)',
  'Outro',
];

export const NIVEL_ACADEMICO_OPTIONS: TeacherNivelAcademico[] = [
  'Até à 6.ª classe',
  '7.ª a 8.ª classe',
  '9.ª a 10.ª classe',
  '11.ª a 12.ª classe',
  'Bacharelato',
  'Licenciado',
  'Pós-licenciado (mestrado / doutoramento)',
  'Outro',
];

export const REGIME_TRABALHO_OPTIONS: TeacherRegimeTrabalho[] = [
  'Efectivo',
  'Contratado',
  'Voluntário',
  'Colaborador',
  'Outro',
];

export function normalizeTeacherRegistrationRecord(raw: any): TeacherRegistrationData {
  const reg =
    raw?.registrationData && typeof raw.registrationData === 'object'
      ? raw.registrationData
      : undefined;
  const { registrationData: _omitReg, ...topLevel } =
    raw && typeof raw === 'object' ? raw : {};
  const latestAsg = reg
    ? resolveLatestAssignedTurmas(reg, topLevel)
    : {
        assignedTurmas: getEffectiveTeacherAssignments(topLevel),
        _assignmentsUpdatedAt: getTeacherAssignmentTimestamp(topLevel),
        _clearAssignments:
          typeof topLevel._clearAssignments === 'boolean'
            ? topLevel._clearAssignments
            : getEffectiveTeacherAssignments(topLevel).length === 0,
      };
  const base: Record<string, any> = reg ? { ...reg, ...topLevel } : { ...topLevel };
  delete base.registrationData;
  base.assignedTurmas = latestAsg.assignedTurmas;
  base._clearAssignments = latestAsg._clearAssignments;
  if (latestAsg._assignmentsUpdatedAt > 0) {
    base._assignmentsUpdatedAt = latestAsg._assignmentsUpdatedAt;
  }
  const nomeCompleto = String(base.nomeCompleto || base.name || 'Docente').trim();
  const dataNascimento = String(base.dataNascimento || '1988-05-14').trim();
  const temFormacaoPedagogica =
    typeof base.temFormacaoPedagogica === 'boolean' ? base.temFormacaoPedagogica : true;
  const temMagisterioCompleto =
    typeof base.temMagisterioCompleto === 'boolean' ? base.temMagisterioCompleto : true;
  const temImneCompleto =
    typeof base.temImneCompleto === 'boolean' ? base.temImneCompleto : false;
  const temOutraFormacaoPedagogica =
    typeof base.temOutraFormacaoPedagogica === 'boolean' ? base.temOutraFormacaoPedagogica : false;

  const roleProfile = getSubdirectorRoleProfile(base);

  const niveisLecciona: TeacherTeachingLevel[] = roleProfile.isNonTeaching
    ? [
        {
          id: 'direccao',
          nome: roleProfile.areaAtuacao,
          detalhe: 'Cargo Diretivo (Sem Regência de Turma)',
        },
      ]
    : Array.isArray(base.niveisLecciona) && base.niveisLecciona.length > 0
      ? base.niveisLecciona.map((nl: any) => ({
          id: String(nl?.id || 'primario'),
          nome: String(nl?.nome || base.gradeClass || 'Ensino Primário (1.ª a 6.ª classe)'),
          ...(nl?.detalhe ? { detalhe: String(nl.detalhe) } : {}),
        }))
      : [
          {
            id: 'primario',
            nome: String(base.gradeClass || base.primaryGradeClass || 'Ensino Primário (1.ª a 6.ª classe)'),
          },
        ];

  const turnos: ('Manhã' | 'Tarde' | 'Noite')[] =
    Array.isArray(base.turnos) && base.turnos.length > 0
      ? base.turnos
      : [base.shift === 'Tarde' || base.primaryShift === 'Tarde' ? 'Tarde' : 'Manhã'];

  const normalizedStatusRaw = String(base.status || 'Ativo').trim();
  const normalizedStatus =
    normalizedStatusRaw.toLowerCase() === 'inativo' || normalizedStatusRaw.toLowerCase() === 'rejeitado'
      ? 'Inativo'
      : 'Ativo';

  let resolvedEscolaId = base.escolaId || base.schoolId;
  let resolvedNomeEscola = String(base.nomeEscola || base.schoolName || '').trim();
  const schoolsList = getRegisteredSchoolsFromStorage();
  if (schoolsList.length > 0) {
    const canonicalSc = resolveCanonicalSchool(schoolsList, {
      schoolId: resolvedEscolaId,
      schoolName: resolvedNomeEscola,
    });
    if (canonicalSc) {
      resolvedEscolaId = canonicalSc.id;
      resolvedNomeEscola = canonicalSc.name;
    }
  }

  return {
    ...base,
    id: String(base.id || `prof-${nomeCompleto.toLowerCase().replace(/\s+/g, '-')}`),
    nomeCompleto,
    biNif: String(base.biNif || base.bi || base.biNumber || '').trim(),
    sexo: base.sexo === 'Feminino' || base.gender === 'F' ? 'Feminino' : base.sexo === 'Outro' ? 'Outro' : 'Masculino',
    dataNascimento,
    faixaEtaria: base.faixaEtaria || calculateFaixaEtaria(dataNascimento),
    telefone: String(base.telefone || base.phone || ''),
    email: String(base.email || ''),
    morada: String(base.morada || 'Quêssua Sede'),
    provinciaResidencia: String(base.provinciaResidencia || 'Malanje'),
    municipioResidencia: String(base.municipioResidencia || 'Quêssua'),
    escolaId: resolvedEscolaId,
    naturezaEscola: (base.naturezaEscola || 'Pública') as TeacherNaturezaEscola,
    nomeEscola: resolvedNomeEscola,
    codigoEscola: String(base.codigoEscola || ''),
    provinciaEscola: String(base.provinciaEscola || 'Malanje'),
    municipioEscola: String(base.municipioEscola || 'Quêssua'),
    tipoInstituicao: (base.tipoInstituicao || 'Escola com classe de Iniciação') as TeacherTipoInstituicao,
    niveisLecciona,
    funcaoCategoria: (roleProfile.isNonTeaching
      ? roleProfile.cargoLabel
      : base.funcaoCategoria || base.category || 'Docente / Professor') as TeacherFuncaoCategoria,
    temFormacaoPedagogica,
    temMagisterioCompleto,
    temImneCompleto,
    temOutraFormacaoPedagogica,
    classificacaoPedagogica:
      base.classificacaoPedagogica ||
      computeClassificacaoPedagogica(
        temFormacaoPedagogica,
        temMagisterioCompleto,
        temImneCompleto,
        temOutraFormacaoPedagogica
      ),
    nivelAcademico: (base.nivelAcademico || base.qualification || 'Licenciado') as TeacherNivelAcademico,
    regimeTrabalho: (base.regimeTrabalho || 'Efectivo') as TeacherRegimeTrabalho,
    anosServico: typeof base.anosServico === 'number' ? base.anosServico : 5,
    disciplinas: roleProfile.isNonTeaching
      ? roleProfile.areaAtuacao
      : String(base.disciplinas || base.subject || 'Ensino Geral'),
    possuiValidacaoHabilitacoes:
      typeof base.possuiValidacaoHabilitacoes === 'boolean' ? base.possuiValidacaoHabilitacoes : true,
    observacoes: roleProfile.isNonTeaching
      ? String(base.observacoes || roleProfile.funcoesResumo)
      : String(base.observacoes || ''),
    documentosAnexos: Array.isArray(base.documentosAnexos) ? base.documentosAnexos : [],
    ...(() => {
      const normalizedAssigned: TeacherTurmaAssignment[] = roleProfile.isNonTeaching
        ? []
        : Array.isArray(base.assignedTurmas)
          ? base.assignedTurmas.filter(
              (a: any) =>
                a &&
                !isUnassignedGradeValue(a.gradeClass) &&
                !isUnassignedTurmaValue(a.turma)
            )
          : [];
      const firstAsg = normalizedAssigned[0];
      return {
        numeroTurmas: roleProfile.isNonTeaching ? 0 : normalizedAssigned.length,
        numeroAlunosAproximado: roleProfile.isNonTeaching
          ? 0
          : normalizedAssigned.length > 0 && typeof base.numeroAlunosAproximado === 'number'
            ? base.numeroAlunosAproximado
            : 0,
        assignedTurmas: normalizedAssigned,
        _clearAssignments: roleProfile.isNonTeaching ? true : normalizedAssigned.length === 0,
        ...(typeof base._assignmentsUpdatedAt === 'number'
          ? { _assignmentsUpdatedAt: base._assignmentsUpdatedAt }
          : {}),
        ...(typeof base._updatedAt === 'number' ? { _updatedAt: base._updatedAt } : {}),
        primaryGradeClass: roleProfile.isNonTeaching
          ? roleProfile.areaAtuacao
          : firstAsg?.gradeClass || '',
        primaryRoom: roleProfile.isNonTeaching
          ? roleProfile.gabinete
          : firstAsg?.room || '',
        primaryTurma: roleProfile.isNonTeaching
          ? roleProfile.turmaLabel
          : firstAsg?.turma || '',
        primaryShift: firstAsg?.shift || base.primaryShift || base.shift || (turnos[0] === 'Tarde' ? 'Tarde' : 'Manhã'),
      };
    })(),
    status: normalizedStatus,
    turnos,
    historicoAlteracoes: Array.isArray(base.historicoAlteracoes) ? base.historicoAlteracoes : [],
    criadoEm: String(base.criadoEm || new Date().toISOString()),
    atualizadoEm: String(base.atualizadoEm || new Date().toISOString()),
  };
}

export function stripTeacherIdPrefix(id?: string): string {
  return String(id || '')
    .trim()
    .toLowerCase()
    .replace(
      /^(?:dir-dossier-|app-diretor-|app-professor-|app-funcionario-|app-membro_dme-|app-aluno-|app-sim-dir-|app-sim-|usr[_-]|app[_-]|prof[_-]|reg[_-]|dir[_-]|adm[_-]|teacher[_-]|t[_-])+/i,
      ''
    );
}

function isGenericTeacherPlaceholderEmail(email?: string): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return true;
  return (
    clean.endsWith('@ucore.edu.ao') ||
    clean === 'professor@sigre.edu.ao' ||
    clean === 'diretor@sigre.edu.ao'
  );
}

export function isSameCanonicalTeacher(a: any, b: any): boolean {
  if (!a || !b) return false;
  const idA = String(a.id || '').trim().toLowerCase();
  const idB = String(b.id || '').trim().toLowerCase();
  if (idA && idB && idA === idB) return true;

  const baseIdA = stripTeacherIdPrefix(idA);
  const baseIdB = stripTeacherIdPrefix(idB);
  if (baseIdA && baseIdB && baseIdA.length >= 4 && baseIdA === baseIdB) return true;

  const biA = String(a.biNif || a.bi || a.biNumber || a.registrationData?.biNif || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
  const biB = String(b.biNif || b.bi || b.biNumber || b.registrationData?.biNif || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
  if (biA.length >= 5 && biB.length >= 5 && biA !== '004928172ME041' && biB !== '004928172ME041' && biA === biB) {
    return true;
  }

  const emA = String(a.email || a.registrationData?.email || '').trim().toLowerCase();
  const emB = String(b.email || b.registrationData?.email || '').trim().toLowerCase();
  if (!isGenericTeacherPlaceholderEmail(emA) && !isGenericTeacherPlaceholderEmail(emB) && emA === emB) {
    return true;
  }

  const nameA = String(a.nomeCompleto || a.name || a.registrationData?.nomeCompleto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  const nameB = String(b.nomeCompleto || b.name || b.registrationData?.nomeCompleto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (nameA.length >= 4 && nameA === nameB) {
    const schA = String(a.nomeEscola || a.schoolName || a.registrationData?.nomeEscola || '').trim();
    const schB = String(b.nomeEscola || b.schoolName || b.registrationData?.nomeEscola || '').trim();
    if (!schA || !schB || isPlaceholderSchoolName(schA) || isPlaceholderSchoolName(schB)) return true;
    return areSameCanonicalSchool(
      { id: a.escolaId || a.schoolId, name: schA },
      { id: b.escolaId || b.schoolId, name: schB }
    );
  }
  return false;
}

let _cachedMergedTeachersKey: {
  rawReg: string | null;
  rawAdmin: string | null;
  rawDir: string | null;
  rawUsers: string | null;
  rawApps: string | null;
  rawTomb: string | null;
  overrideRef?: AdminTeacher[];
  result: TeacherRegistrationData[];
} | null = null;

export function mergeUnifiedDetailedTeachers(overrideAdminTeachers?: AdminTeacher[]): TeacherRegistrationData[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    const seedTeachers = (getLoadedCanonicalSeedSync()?.CANONICAL_TEACHERS as any[]) || [];
    const source = seedTeachers.length > 0 ? seedTeachers : initialTeachersList;
    return source
      .filter((t: any) => t && (t.nomeCompleto || t.name || t.registrationData?.nomeCompleto))
      .map((t: any) => normalizeTeacherRegistrationRecord(t));
  }

  const rawReg = localStorage.getItem(STORAGE_KEY_TEACHERS);
  const rawAdmin = Array.isArray(overrideAdminTeachers) ? null : localStorage.getItem('ucore_admin_teachers');
  const rawDir = localStorage.getItem('ucore_director_teachers_v1');
  const rawUsers = localStorage.getItem('ucore_registered_users');
  const rawApps = localStorage.getItem('ucore_pending_applications');
  const rawTomb = localStorage.getItem('sigre_deleted_entities_tombstones_v1');

  if (
    _cachedMergedTeachersKey &&
    _cachedMergedTeachersKey.rawReg === rawReg &&
    _cachedMergedTeachersKey.rawAdmin === rawAdmin &&
    _cachedMergedTeachersKey.rawDir === rawDir &&
    _cachedMergedTeachersKey.rawUsers === rawUsers &&
    _cachedMergedTeachersKey.rawApps === rawApps &&
    _cachedMergedTeachersKey.rawTomb === rawTomb &&
    _cachedMergedTeachersKey.overrideRef === overrideAdminTeachers
  ) {
    return _cachedMergedTeachersKey.result;
  }

  const result: TeacherRegistrationData[] = [];
  const idxById = new Map<string, number>();
  const idxByBaseId = new Map<string, number>();
  const idxByBi = new Map<string, number>();
  const idxByEmail = new Map<string, number>();
  const idxByName = new Map<string, number[]>();

  const extractTeacherKeys = (t: any) => {
    const id = String(t.id || '').trim().toLowerCase();
    const baseId = stripTeacherIdPrefix(id);
    const bi = String(t.biNif || t.bi || t.biNumber || t.registrationData?.biNif || '')
      .trim()
      .replace(/\s+/g, '')
      .toUpperCase();
    const validBi = bi.length >= 5 && bi !== '004928172ME041' ? bi : '';
    const em = String(t.email || t.registrationData?.email || '').trim().toLowerCase();
    const validEmail = !isGenericTeacherPlaceholderEmail(em) ? em : '';
    const name = String(t.nomeCompleto || t.name || t.registrationData?.nomeCompleto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
    return { id, baseId: baseId.length >= 4 ? baseId : '', validBi, validEmail, name: name.length >= 4 ? name : '' };
  };

  const registerIndex = (t: TeacherRegistrationData, idx: number) => {
    const keys = extractTeacherKeys(t);
    if (keys.id) idxById.set(keys.id, idx);
    if (keys.baseId) idxByBaseId.set(keys.baseId, idx);
    if (keys.validBi) idxByBi.set(keys.validBi, idx);
    if (keys.validEmail) idxByEmail.set(keys.validEmail, idx);
    if (keys.name) {
      const bucket = idxByName.get(keys.name);
      if (bucket) {
        if (!bucket.includes(idx)) bucket.push(idx);
      } else {
        idxByName.set(keys.name, [idx]);
      }
    }
  };

  const findExistingIndexFast = (normalized: TeacherRegistrationData): number => {
    const keys = extractTeacherKeys(normalized);
    if (keys.id) {
      const hit = idxById.get(keys.id);
      if (hit !== undefined) return hit;
    }
    if (keys.baseId) {
      const hit = idxByBaseId.get(keys.baseId);
      if (hit !== undefined) return hit;
    }
    if (keys.validBi) {
      const hit = idxByBi.get(keys.validBi);
      if (hit !== undefined) return hit;
    }
    if (keys.validEmail) {
      const hit = idxByEmail.get(keys.validEmail);
      if (hit !== undefined) return hit;
    }
    if (keys.name) {
      const bucket = idxByName.get(keys.name);
      if (bucket) {
        for (const candidateIdx of bucket) {
          if (isSameCanonicalTeacher(result[candidateIdx], normalized)) {
            return candidateIdx;
          }
        }
      }
    }
    return -1;
  };

  const ingestCandidate = (rawItem: any) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const rawName = String(rawItem.nomeCompleto || rawItem.name || rawItem.registrationData?.nomeCompleto || '').trim();
    if (!rawName) return;
    if (isBannedSchoolOrEntity(rawItem) || isEntityTombstoned('teachers', rawItem.id) || isEntityTombstoned('teachers', rawName)) {
      return;
    }
    const normalized = normalizeTeacherRegistrationRecord(rawItem);
    const existingIdx = findExistingIndexFast(normalized);
    if (existingIdx < 0) {
      const nextIdx = result.length;
      result.push(normalized);
      registerIndex(normalized, nextIdx);
    } else {
      const prev = result[existingIdx];
      const latestAssignments = resolveLatestAssignedTurmas(prev, normalized);
      const mergedStatus =
        prev.status === 'Inativo' && normalized.status !== 'Inativo'
          ? normalized.status
          : normalized.status === 'Inativo'
            ? 'Inativo'
            : 'Ativo';
      const mergedRecord = normalizeTeacherRegistrationRecord({
        ...prev,
        ...normalized,
        id: prev.id || normalized.id,
        biNif: prev.biNif && prev.biNif !== '004928172ME041' ? prev.biNif : normalized.biNif,
        email: !isGenericTeacherPlaceholderEmail(prev.email) ? prev.email : normalized.email || prev.email,
        escolaId: normalized.escolaId || prev.escolaId,
        nomeEscola:
          normalized.nomeEscola && !isPlaceholderSchoolName(normalized.nomeEscola)
            ? normalized.nomeEscola
            : prev.nomeEscola,
        assignedTurmas: latestAssignments.assignedTurmas,
        _assignmentsUpdatedAt: latestAssignments._assignmentsUpdatedAt,
        _clearAssignments: latestAssignments._clearAssignments,
        status: mergedStatus,
        userId: prev.userId || normalized.userId,
        hasAccount: Boolean(
          hasLinkedLoginAccount(prev) || hasLinkedLoginAccount(normalized)
        ),
        numeroAgente: prev.numeroAgente || normalized.numeroAgente,
        profileStatus:
          normalized.profileStatus === 'completa' || prev.profileStatus === 'completa'
            ? 'completa'
            : normalized.profileStatus || prev.profileStatus,
        profileCompleteness:
          typeof normalized.profileCompleteness === 'number' && typeof prev.profileCompleteness === 'number'
            ? Math.max(normalized.profileCompleteness, prev.profileCompleteness)
            : normalized.profileCompleteness ?? prev.profileCompleteness,
        historicoAlteracoes:
          Array.isArray(prev.historicoAlteracoes) && prev.historicoAlteracoes.length >= (normalized.historicoAlteracoes?.length || 0)
            ? prev.historicoAlteracoes
            : normalized.historicoAlteracoes,
      });
      result[existingIdx] = mergedRecord;
      registerIndex(mergedRecord, existingIdx);
    }
  };

  try {
    const parsedReg = rawReg ? JSON.parse(rawReg) : null;
    if (Array.isArray(parsedReg)) {
      parsedReg.forEach(ingestCandidate);
    } else if (rawReg === null && rawAdmin === null && rawDir === null && !Array.isArray(overrideAdminTeachers)) {
      const seedTeachers = (getLoadedCanonicalSeedSync()?.CANONICAL_TEACHERS as any[]) || initialTeachersList;
      seedTeachers.forEach(ingestCandidate);
    }
  } catch {
    if (rawAdmin === null && rawDir === null && !Array.isArray(overrideAdminTeachers)) {
      const seedTeachers = (getLoadedCanonicalSeedSync()?.CANONICAL_TEACHERS as any[]) || initialTeachersList;
      seedTeachers.forEach(ingestCandidate);
    }
  }

  try {
    const adminList = Array.isArray(overrideAdminTeachers)
      ? overrideAdminTeachers
      : (() => {
          const parsed = rawAdmin ? JSON.parse(rawAdmin) : [];
          return Array.isArray(parsed) ? parsed : [];
        })();
    adminList.forEach(ingestCandidate);
  } catch {}

  try {
    if (rawDir) {
      const parsedDir = JSON.parse(rawDir);
      if (Array.isArray(parsedDir)) {
        parsedDir.forEach(ingestCandidate);
      }
    }
  } catch {}

  // Garantir que todo professor homologado/ativo em ucore_registered_users ou ucore_pending_applications também esteja visível no quadro docente
  try {
    if (rawUsers) {
      const parsedUsers = JSON.parse(rawUsers);
      if (Array.isArray(parsedUsers)) {
        parsedUsers.forEach((u: any) => {
          if (!u || u.role !== 'professor' || u.status !== 'ativo') return;
          const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim() || String(u.fullName || u.name || '').trim();
          if (!fullName) return;
          const uAssigned = Array.isArray(u.assignedTurmas) ? u.assignedTurmas : [];
          ingestCandidate({
            id: stripTeacherIdPrefix(u.id) || u.id,
            userId: u.id,
            hasAccount: true,
            nomeCompleto: fullName,
            biNif: u.biNumber || u.biNif || '',
            email: u.email || '',
            telefone: u.phone || '',
            numeroAgente: u.numeroAgente || u.agentNumber,
            escolaId: u.schoolId,
            nomeEscola: u.schoolName || '',
            disciplinas: u.subject || 'Ensino Geral',
            status: 'Ativo',
            assignedTurmas: uAssigned,
            _clearAssignments: uAssigned.length === 0,
            ...(typeof u._assignmentsUpdatedAt === 'number' ? { _assignmentsUpdatedAt: u._assignmentsUpdatedAt } : {}),
          });
        });
      }
    }
  } catch {}

  try {
    if (rawApps) {
      const parsedApps = JSON.parse(rawApps);
      if (Array.isArray(parsedApps)) {
        parsedApps.forEach((appItem: any) => {
          if (!appItem || appItem.type !== 'professor' || appItem.status !== 'aprovado') return;
          const fullName = String(
            appItem.fullName || `${appItem.firstName || ''} ${appItem.lastName || ''}`
          ).trim();
          if (!fullName) return;
          const aAssigned = Array.isArray(appItem.assignedTurmas) ? appItem.assignedTurmas : [];
          ingestCandidate({
            id: stripTeacherIdPrefix(appItem.userId || appItem.id) || appItem.userId || appItem.id,
            userId: appItem.userId || undefined,
            hasAccount: Boolean(appItem.userId),
            nomeCompleto: fullName,
            biNif: appItem.biNumber || '',
            email: appItem.email || '',
            telefone: appItem.phone || '',
            numeroAgente: appItem.numeroAgente,
            escolaId: appItem.schoolId,
            nomeEscola: appItem.schoolName || '',
            disciplinas: appItem.subject || 'Ensino Geral',
            nivelAcademico: appItem.nivelAcademico || 'Licenciado',
            status: 'Ativo',
            assignedTurmas: aAssigned,
            _clearAssignments: aAssigned.length === 0,
            ...(typeof appItem._assignmentsUpdatedAt === 'number'
              ? { _assignmentsUpdatedAt: appItem._assignmentsUpdatedAt }
              : {}),
          });
        });
      }
    }
  } catch {}

  _cachedMergedTeachersKey = {
    rawReg,
    rawAdmin,
    rawDir,
    rawUsers,
    rawApps,
    rawTomb,
    overrideRef: overrideAdminTeachers,
    result,
  };

  return result;
}

// Initial Seed Data hydrated dynamically only when fallback seed is requested
export const initialTeachersList: TeacherRegistrationData[] = [];

export function hydrateTeacherSeedList(rawSeedTeachers: any[]): void {
  if (initialTeachersList.length > 0 || !Array.isArray(rawSeedTeachers)) return;
  const normalized = rawSeedTeachers
    .filter((t: any) => t && (t.nomeCompleto || t.name || t.registrationData?.nomeCompleto))
    .map((t: any) => normalizeTeacherRegistrationRecord(t));
  initialTeachersList.push(...normalized);
}

// LocalStorage Management
export function getStoredTeachers(): TeacherRegistrationData[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return initialTeachersList;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TEACHERS);
    if (raw === null && initialTeachersList.length > 0) {
      localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify(initialTeachersList));
    }
    const merged = mergeUnifiedDetailedTeachers();
    if (merged.length > 0) {
      return merged;
    }
    if (raw === null) {
      return initialTeachersList;
    }
    return [];
  } catch {
    return initialTeachersList;
  }
}

export function saveTeacher(
  rawTeacher: TeacherRegistrationData,
  authorName: string = 'Administrador',
  options?: { skipRemoteSync?: boolean }
): TeacherRegistrationData[] {
  let teacher: TeacherRegistrationData = normalizeTeacherRegistrationRecord(rawTeacher);
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      // Rigorous school boundary: non-admin school users can only register teachers in their own school
      try {
        const rawActiveUser = localStorage.getItem('ucore_active_user');
        if (rawActiveUser) {
          const activeUser = JSON.parse(rawActiveUser);
          if (
            activeUser &&
            activeUser.role !== 'admin' &&
            (activeUser.schoolId ||
              (activeUser.schoolName && !isPlaceholderSchoolName(activeUser.schoolName)))
          ) {
            teacher = {
              ...teacher,
              escolaId: activeUser.schoolId ? String(activeUser.schoolId).trim() : teacher.escolaId,
              nomeEscola:
                activeUser.schoolName && !isPlaceholderSchoolName(activeUser.schoolName)
                  ? String(activeUser.schoolName).trim()
                  : teacher.nomeEscola,
            };
          }
        }
      } catch {}

      const rawSchools = localStorage.getItem('ucore_admin_schools');
      const schoolsList: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
      if (Array.isArray(schoolsList) && schoolsList.length > 0) {
        const canonicalSc = resolveCanonicalSchool(schoolsList, {
          schoolId: teacher.escolaId,
          schoolName: teacher.nomeEscola,
        });
        if (canonicalSc) {
          teacher = {
            ...teacher,
            escolaId: canonicalSc.id,
            nomeEscola: canonicalSc.name,
            codigoEscola:
              canonicalSc.codigoSIGE ||
              canonicalSc.registrationData?.codigoSIGE ||
              teacher.codigoEscola,
          };
        }
      }
    } catch {}
  }

  const current = getStoredTeachers();
  const existingIndex = current.findIndex((t) => isSameCanonicalTeacher(t, teacher));
  const now = new Date().toISOString().replace('T', ' ').substring(0, 16);

  let updatedList: TeacherRegistrationData[];
  const resolvedId = existingIndex >= 0 ? (current[existingIndex].id || teacher.id) : teacher.id;

  const existingRecord = existingIndex >= 0 ? current[existingIndex] : undefined;
  const prevKnownTs = Math.max(
    Number((existingRecord as any)?._updatedAt || 0),
    Date.parse(String((existingRecord as any)?.updatedAt || (existingRecord as any)?.atualizadoEm || '')) || 0,
    Number((rawTeacher as any)?._updatedAt || 0),
    Date.parse(String((rawTeacher as any)?.updatedAt || (rawTeacher as any)?.atualizadoEm || '')) || 0
  );
  const monotonicNowTs = prevKnownTs > 1_000_000_000_000 ? Math.max(prevKnownTs + 1000, Date.now()) : Date.now();
  const monotonicNowIso = new Date(monotonicNowTs).toISOString();

  if (existingIndex >= 0) {
    const existing = current[existingIndex];
    const nowTs = monotonicNowTs;
    const newLog: TeacherAuditLog = {
      id: `log-${nowTs}`,
      data: now,
      autor: authorName,
      acao: 'Atualização',
      detalhes: 'Dados cadastrais e habilitações atualizados no sistema Sigre.',
    };

    const hasIncomingAssignments =
      Array.isArray(rawTeacher.assignedTurmas) || rawTeacher._clearAssignments === true;
    const resolvedAssignments = hasIncomingAssignments
      ? rawTeacher._clearAssignments === true
        ? []
        : getEffectiveTeacherAssignments(rawTeacher)
      : getEffectiveTeacherAssignments(existing);
    const resolvedAssignTs =
      typeof rawTeacher._assignmentsUpdatedAt === 'number'
        ? rawTeacher._assignmentsUpdatedAt
        : hasIncomingAssignments
          ? nowTs
          : getTeacherAssignmentTimestamp(existing);

    const updatedTeacher: TeacherRegistrationData = normalizeTeacherRegistrationRecord({
      ...existing,
      ...teacher,
      id: resolvedId,
      biNif: teacher.biNif && teacher.biNif !== '004928172ME041' ? teacher.biNif : existing.biNif,
      email: !isGenericTeacherPlaceholderEmail(teacher.email) ? teacher.email : existing.email || teacher.email,
      status: rawTeacher.status || existing.status || 'Ativo',
      assignedTurmas: resolvedAssignments,
      _assignmentsUpdatedAt: resolvedAssignTs,
      _clearAssignments: resolvedAssignments.length === 0,
      _updatedAt: nowTs,
      updatedAt: monotonicNowIso,
      faixaEtaria: calculateFaixaEtaria(teacher.dataNascimento),
      classificacaoPedagogica: computeClassificacaoPedagogica(
        teacher.temFormacaoPedagogica,
        teacher.temMagisterioCompleto,
        teacher.temImneCompleto,
        teacher.temOutraFormacaoPedagogica
      ),
      historicoAlteracoes: [newLog, ...(existing.historicoAlteracoes || [])],
      atualizadoEm: monotonicNowIso,
    });

    updatedList = [...current];
    updatedList[existingIndex] = updatedTeacher;
  } else {
    const nowTs = monotonicNowTs;
    const newLog: TeacherAuditLog = {
      id: `log-${nowTs}`,
      data: now,
      autor: authorName,
      acao: 'Criação',
      detalhes: 'Homologação e registro cadastral inicial do docente.',
    };

    const initialAssigned = getEffectiveTeacherAssignments(rawTeacher);
    const newTeacher: TeacherRegistrationData = normalizeTeacherRegistrationRecord({
      ...teacher,
      id: resolvedId,
      status: rawTeacher.status || 'Ativo',
      assignedTurmas: initialAssigned,
      _assignmentsUpdatedAt:
        typeof rawTeacher._assignmentsUpdatedAt === 'number'
          ? rawTeacher._assignmentsUpdatedAt
          : nowTs,
      _clearAssignments: initialAssigned.length === 0,
      _updatedAt: nowTs,
      faixaEtaria: calculateFaixaEtaria(teacher.dataNascimento),
      classificacaoPedagogica: computeClassificacaoPedagogica(
        teacher.temFormacaoPedagogica,
        teacher.temMagisterioCompleto,
        teacher.temImneCompleto,
        teacher.temOutraFormacaoPedagogica
      ),
      historicoAlteracoes: [newLog],
      criadoEm: new Date(nowTs).toISOString(),
      atualizadoEm: new Date(nowTs).toISOString(),
    });

    updatedList = [newTeacher, ...current];
  }

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify(updatedList));

      const savedRecord = updatedList.find((t) => isSameCanonicalTeacher(t, teacher) || t.id === resolvedId) || updatedList[0];

      // 1) Sincronizar com ucore_admin_teachers
      const rawAdminTeachers = localStorage.getItem('ucore_admin_teachers');
      const adminTeachers: AdminTeacher[] = rawAdminTeachers ? JSON.parse(rawAdminTeachers) : [];
      const existingAdminIdx = adminTeachers.findIndex((at) => isSameCanonicalTeacher(at, savedRecord));
      const prevAdmin = existingAdminIdx >= 0 ? adminTeachers[existingAdminIdx] : undefined;

      // 2) Ler ucore_director_teachers_v1 para preservar turmas distribuídas pelo Diretor
      const rawDirTeachers = localStorage.getItem('ucore_director_teachers_v1');
      const dirTeachers: DirectorTeacher[] = rawDirTeachers ? JSON.parse(rawDirTeachers) : [];
      const existingDirIdx = dirTeachers.findIndex((dt) => isSameCanonicalTeacher(dt, savedRecord));
      const prevDir = existingDirIdx >= 0 ? dirTeachers[existingDirIdx] : undefined;

      const roleProfile = getSubdirectorRoleProfile(savedRecord);
      if (roleProfile.isNonTeaching) {
        savedRecord.numeroTurmas = 0;
        savedRecord.numeroAlunosAproximado = 0;
        savedRecord.assignedTurmas = [];
        savedRecord.primaryGradeClass = roleProfile.areaAtuacao;
        savedRecord.primaryRoom = roleProfile.gabinete;
        savedRecord.primaryTurma = roleProfile.turmaLabel;
      }

      const assignedTurmas: TeacherTurmaAssignment[] = roleProfile.isNonTeaching
        ? []
        : getEffectiveTeacherAssignments(savedRecord);
      const firstAssigned = assignedTurmas[0];
      const assignUpdatedAt =
        savedRecord._assignmentsUpdatedAt || getTeacherAssignmentTimestamp(savedRecord) || monotonicNowTs;
      const mirrorMaxPrevTs = Math.max(
        monotonicNowTs,
        Number((prevAdmin as any)?._updatedAt || 0) + 1000,
        Number((prevDir as any)?._updatedAt || 0) + 1000
      );
      const nowSyncTs = Math.max(Date.now(), mirrorMaxPrevTs);
      const nowSyncIso = new Date(nowSyncTs).toISOString();
      (savedRecord as any)._updatedAt = nowSyncTs;
      (savedRecord as any).updatedAt = nowSyncIso;
      savedRecord.atualizadoEm = nowSyncIso;

      const resolvedGradeClass = roleProfile.isNonTeaching
        ? roleProfile.areaAtuacao
        : firstAssigned?.gradeClass || 'Sem turma atribuída';
      const resolvedRoom = roleProfile.isNonTeaching
        ? roleProfile.gabinete
        : firstAssigned?.room || 'A definir';
      const resolvedTurma = roleProfile.isNonTeaching
        ? roleProfile.turmaLabel
        : firstAssigned?.turma || '---';
      const resolvedShift: 'Manhã' | 'Tarde' | 'Integral' =
        firstAssigned?.shift ||
        savedRecord.primaryShift ||
        prevDir?.shift ||
        (savedRecord.turnos?.[0] === 'Tarde' ? 'Tarde' : 'Manhã');
      const resolvedStatus = savedRecord.status || prevAdmin?.status || prevDir?.status || 'Ativo';
      const resolvedSchedule: TeacherScheduleItem[] = Array.isArray(savedRecord.schedule)
        ? normalizeTeacherSchedule(savedRecord.schedule)
        : Array.isArray(prevDir?.schedule)
          ? normalizeTeacherSchedule(prevDir.schedule)
          : Array.isArray(prevAdmin?.schedule)
            ? normalizeTeacherSchedule(prevAdmin.schedule)
            : [];
      const resolvedScheduleUpdatedAt =
        savedRecord._scheduleUpdatedAt ||
        prevDir?._scheduleUpdatedAt ||
        prevAdmin?._scheduleUpdatedAt ||
        nowSyncTs;

      savedRecord.schedule = resolvedSchedule;
      savedRecord._scheduleUpdatedAt = resolvedScheduleUpdatedAt;

      const adminEntry: AdminTeacher & { updatedAt?: string } = {
        id: savedRecord.id,
        name: savedRecord.nomeCompleto,
        phone: savedRecord.telefone || '',
        ...(savedRecord.email ? { email: savedRecord.email } : {}),
        gradeClass: resolvedGradeClass,
        room: resolvedRoom,
        turma: resolvedTurma,
        category: roleProfile.isNonTeaching
          ? roleProfile.cargoLabel
          : savedRecord.funcaoCategoria || 'Docente / Professor',
        location: `${savedRecord.municipioEscola || 'Quêssua'} (${savedRecord.provinciaEscola || 'Malanje'})`,
        schoolName: savedRecord.nomeEscola,
        schoolId: savedRecord.escolaId,
        presenceRate: prevAdmin?.presenceRate ?? 99.0,
        subject: roleProfile.isNonTeaching
          ? roleProfile.cargoLabel
          : savedRecord.disciplinas || firstAssigned?.subject || 'Língua Portuguesa & Matemática',
        status: resolvedStatus,
        gender: savedRecord.sexo === 'Feminino' ? 'F' : 'M',
        qualification: savedRecord.nivelAcademico,
        assignedTurmas,
        schedule: resolvedSchedule,
        _scheduleUpdatedAt: resolvedScheduleUpdatedAt,
        _assignmentsUpdatedAt: assignUpdatedAt,
        _clearAssignments: assignedTurmas.length === 0,
        _updatedAt: nowSyncTs,
        updatedAt: nowSyncIso,
        registrationData: savedRecord,
      };
      if (existingAdminIdx >= 0) {
        adminTeachers[existingAdminIdx] = {
          ...adminTeachers[existingAdminIdx],
          ...adminEntry,
        };
      } else {
        adminTeachers.unshift(adminEntry);
      }
      localStorage.setItem('ucore_admin_teachers', JSON.stringify(adminTeachers));

      const dirEntry: DirectorTeacher & { updatedAt?: string } = {
        id: savedRecord.id,
        name: savedRecord.nomeCompleto,
        schoolName: savedRecord.nomeEscola,
        schoolId: savedRecord.escolaId,
        gradeClass: resolvedGradeClass,
        room: resolvedRoom,
        turma: resolvedTurma,
        directorName: prevDir?.directorName || authorName,
        location: `${savedRecord.municipioEscola || 'Quêssua'}`,
        subject: roleProfile.isNonTeaching
          ? roleProfile.cargoLabel
          : savedRecord.disciplinas || firstAssigned?.subject || 'Língua Portuguesa & Matemática',
        presenceRate: prevDir?.presenceRate ?? 100,
        shift: resolvedShift,
        status: resolvedStatus,
        phone: savedRecord.telefone,
        email: savedRecord.email,
        assignedTurmas,
        _assignmentsUpdatedAt: assignUpdatedAt,
        _clearAssignments: assignedTurmas.length === 0,
        _scheduleUpdatedAt: resolvedScheduleUpdatedAt,
        _updatedAt: nowSyncTs,
        updatedAt: nowSyncIso,
        registrationData: savedRecord,
        schedule: resolvedSchedule,
      };
      if (existingDirIdx >= 0) {
        dirTeachers[existingDirIdx] = {
          ...dirTeachers[existingDirIdx],
          ...dirEntry,
        };
      } else {
        dirTeachers.unshift(dirEntry);
      }
      localStorage.setItem('ucore_director_teachers_v1', JSON.stringify(dirTeachers));
      localStorage.setItem('ucore_teachers_sync_ping', String(nowSyncTs));

      // 2b) Atualizar ucore_active_user imediatamente (objeto único leve)
      try {
        const rawActiveUser = localStorage.getItem('ucore_active_user');
        if (rawActiveUser) {
          const activeUser = JSON.parse(rawActiveUser);
          if (activeUser && activeUser.role === 'professor') {
            const activeCand = {
              id: activeUser.id,
              biNif: activeUser.biNumber || activeUser.biNif,
              email: activeUser.email,
              name: `${activeUser.firstName || ''} ${activeUser.lastName || ''}`.trim(),
              schoolId: activeUser.schoolId,
              schoolName: activeUser.schoolName,
            };
            if (isSameCanonicalTeacher(activeCand, savedRecord)) {
              const updatedActiveUser = {
                ...activeUser,
                schoolId: savedRecord.escolaId || activeUser.schoolId,
                schoolName: savedRecord.nomeEscola || activeUser.schoolName,
                gradeClass: resolvedGradeClass,
                turma: resolvedTurma,
                room: resolvedRoom,
                shift: resolvedShift,
                subject: adminEntry.subject,
                assignedTurmas,
                schedule: resolvedSchedule,
                _scheduleUpdatedAt: resolvedScheduleUpdatedAt,
                _assignmentsUpdatedAt: assignUpdatedAt,
                _clearAssignments: assignedTurmas.length === 0,
                _updatedAt: nowSyncTs,
              };
              localStorage.setItem('ucore_active_user', JSON.stringify(updatedActiveUser));
              window.dispatchEvent(new CustomEvent('ucore-auth-changed'));
            }
          }
        }
      } catch {}

      // 3) Persist immediately to Supabase/Express (unless caller already confirmed remote write via saveTeacherAsync)
      (window as any).__SIGRE_LAST_TEACHER_ASSIGNMENT_TS = nowSyncTs;
      if (!options?.skipRemoteSync) {
        saveTeacherToFirestore({
          ...savedRecord,
          gradeClass: resolvedGradeClass,
          room: resolvedRoom,
          turma: resolvedTurma,
          shift: resolvedShift,
          assignedTurmas,
          schedule: resolvedSchedule,
          _scheduleUpdatedAt: resolvedScheduleUpdatedAt,
          _assignmentsUpdatedAt: assignUpdatedAt,
          _clearAssignments: assignedTurmas.length === 0,
          _updatedAt: nowSyncTs,
          updatedAt: nowSyncIso,
        }).catch(() => {});
      }

      const scheduleTeacherDeferred =
        typeof window !== 'undefined' && typeof window.setTimeout === 'function'
          ? window.setTimeout.bind(window)
          : globalThis.setTimeout;
      scheduleTeacherDeferred(() => {
        const changedUsersPayload: any[] = [];
        try {
          const rawUsers = localStorage.getItem('ucore_registered_users');
          if (rawUsers) {
            const usersList: any[] = JSON.parse(rawUsers);
            if (Array.isArray(usersList)) {
              let usersChanged = false;
              const updatedUsers = usersList.map((u) => {
                if (!u || u.role !== 'professor') return u;
                const uCand = {
                  id: u.id,
                  biNif: u.biNumber || u.biNif,
                  email: u.email,
                  name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.fullName || u.name,
                  schoolId: u.schoolId,
                  schoolName: u.schoolName,
                };
                if (!isSameCanonicalTeacher(uCand, savedRecord)) return u;
                usersChanged = true;
                const nextUser = {
                  ...u,
                  schoolId: savedRecord.escolaId || u.schoolId,
                  schoolName: savedRecord.nomeEscola || u.schoolName,
                  gradeClass: resolvedGradeClass,
                  turma: resolvedTurma,
                  room: resolvedRoom,
                  shift: resolvedShift,
                  subject: adminEntry.subject,
                  assignedTurmas,
                  schedule: resolvedSchedule,
                  _scheduleUpdatedAt: resolvedScheduleUpdatedAt,
                  _assignmentsUpdatedAt: assignUpdatedAt,
                  _clearAssignments: assignedTurmas.length === 0,
                  _updatedAt: nowSyncTs,
                  updatedAt: nowSyncIso,
                };
                changedUsersPayload.push(nextUser);
                saveUserToFirestore(nextUser).catch(() => {});
                return nextUser;
              });
              if (usersChanged) {
                localStorage.setItem('ucore_registered_users', JSON.stringify(updatedUsers));
              }
            }
          }
        } catch {}

        const changedAppsPayload: any[] = [];
        try {
          const rawApps = localStorage.getItem('ucore_pending_applications');
          if (rawApps) {
            const appsList: any[] = JSON.parse(rawApps);
            if (Array.isArray(appsList)) {
              let appsChanged = false;
              const updatedApps = appsList.map((a) => {
                if (!a || a.type !== 'professor') return a;
                const aCand = {
                  id: a.userId || a.id,
                  biNif: a.biNumber,
                  email: a.email,
                  name: a.fullName || `${a.firstName || ''} ${a.lastName || ''}`.trim(),
                  schoolId: a.schoolId,
                  schoolName: a.schoolName,
                };
                if (!isSameCanonicalTeacher(aCand, savedRecord)) return a;
                appsChanged = true;
                const nextApp = {
                  ...a,
                  schoolId: savedRecord.escolaId || a.schoolId,
                  schoolName: savedRecord.nomeEscola || a.schoolName,
                  gradeClass: resolvedGradeClass,
                  turma: resolvedTurma,
                  room: resolvedRoom,
                  subject: adminEntry.subject,
                  assignedTurmas,
                  schedule: resolvedSchedule,
                  _scheduleUpdatedAt: resolvedScheduleUpdatedAt,
                  _assignmentsUpdatedAt: assignUpdatedAt,
                  _clearAssignments: assignedTurmas.length === 0,
                  _updatedAt: nowSyncTs,
                  updatedAt: nowSyncIso,
                };
                changedAppsPayload.push(nextApp);
                if (a.id) {
                  updateApplicationInFirestore(a.id, {
                    gradeClass: resolvedGradeClass,
                    turma: resolvedTurma,
                    room: resolvedRoom,
                    subject: adminEntry.subject,
                    assignedTurmas,
                    schedule: resolvedSchedule,
                    _scheduleUpdatedAt: resolvedScheduleUpdatedAt,
                    _assignmentsUpdatedAt: assignUpdatedAt,
                    _clearAssignments: assignedTurmas.length === 0,
                    _updatedAt: nowSyncTs,
                  } as any).catch(() => {});
                }
                return nextApp;
              });
              if (appsChanged) {
                localStorage.setItem('ucore_pending_applications', JSON.stringify(updatedApps));
              }
            }
          }
        } catch {}

        if (isExpressApiAvailable()) {
          fetch('/api/network/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Sigre-Client-Request': 'sigre-quessua-2026',
            },
            body: JSON.stringify({
              teachers: [adminEntry],
              preferIncoming: true,
              syncImmediate: true,
              ...(changedUsersPayload.length > 0 ? { users: changedUsersPayload } : {}),
              ...(changedAppsPayload.length > 0 ? { applications: changedAppsPayload } : {}),
            }),
          }).catch(() => {});
        }
      }, 0);

      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('sigre_realtime_channel');
          bc.postMessage({
            type: 'TEACHER_ASSIGNMENTS_UPDATED',
            teacherId: savedRecord.id,
            timestamp: nowSyncTs,
          });
          bc.close();
        }
      } catch {}

      window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    } catch (e) {
      console.error('Failed to persist teachers to localStorage', e);
    }
  }

  return updatedList;
}

export interface TeacherDuplicateExcludeContext {
  id?: string;
  applicationId?: string;
  userId?: string;
  originalBiNif?: string;
  nomeCompleto?: string;
  email?: string;
  isEditing?: boolean;
}

interface IndexedTeacherBiEntry {
  bi: string;
  id?: string;
  applicationId?: string;
  userId?: string;
  name?: string;
  nomeCompleto?: string;
  fullName?: string;
  email?: string;
  emailPessoal?: string;
  emailInstitucional?: string;
  existingName?: string;
  existingRole?: string;
}

let cachedTeacherBiSig = '';
let cachedTeacherBiMap: Map<string, IndexedTeacherBiEntry[]> = new Map();

function buildTeacherBiIndex(normDoc: (val?: string) => string): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  const r0 = localStorage.getItem(STORAGE_KEY_TEACHERS) || '';
  const r1 = localStorage.getItem('ucore_director_teachers_v1') || '';
  const r2 = localStorage.getItem('ucore_admin_teachers') || '';
  const r3 = localStorage.getItem('ucore_pending_applications') || '';
  const r4 = localStorage.getItem('ucore_registered_directors_v2') || '';
  const sig = `${r0.length}:${r1.length}:${r2.length}:${r3.length}:${r4.length}:${r0.slice(0, 48)}:${r2.slice(0, 48)}`;
  if (sig === cachedTeacherBiSig && (cachedTeacherBiMap.size > 0 || (r0.length === 0 && r2.length === 0))) {
    return;
  }

  const nextMap = new Map<string, IndexedTeacherBiEntry[]>();
  const pushBi = (bi: string, entry: IndexedTeacherBiEntry) => {
    if (!bi || bi.length < 5) return;
    const bucket = nextMap.get(bi);
    if (bucket) bucket.push(entry);
    else nextMap.set(bi, [entry]);
  };

  try {
    const currentTeachers = getStoredTeachers();
    for (const t of currentTeachers) {
      const bi = normDoc(t.biNif);
      pushBi(bi, {
        bi,
        id: t.id,
        applicationId: (t as any).applicationId,
        userId: t.userId,
        nomeCompleto: t.nomeCompleto,
        email: t.email,
        existingName: t.nomeCompleto,
        existingRole: `Professor(a) (${t.nomeEscola || 'Quadro Docente'})`,
      });
    }
  } catch {}

  const parseArr = (raw: string): any[] => {
    if (!raw) return [];
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  };

  for (const dt of parseArr(r1)) {
    const merged = { ...(dt?.registrationData || {}), ...dt };
    const bi = normDoc(dt?.bi || dt?.registrationData?.biNif);
    pushBi(bi, {
      bi,
      id: merged.id,
      applicationId: merged.applicationId,
      userId: merged.userId,
      name: merged.name,
      nomeCompleto: merged.nomeCompleto,
      email: merged.email,
      existingName: dt?.name,
      existingRole: `Professor(a) (${dt?.schoolName || 'Quadro da Escola'})`,
    });
  }

  for (const at of parseArr(r2)) {
    const merged = { ...(at?.registrationData || {}), ...at };
    const bi = normDoc(at?.registrationData?.biNif || at?.biNumber);
    pushBi(bi, {
      bi,
      id: merged.id,
      applicationId: merged.applicationId,
      userId: merged.userId,
      name: merged.name,
      nomeCompleto: merged.nomeCompleto,
      email: merged.email,
      existingName: at?.name,
      existingRole: `Professor(a) (${at?.schoolName || 'Rede Municipal'})`,
    });
  }

  for (const app of parseArr(r3)) {
    if (!app || app.status === 'rejeitado') continue;
    const bi = normDoc(app.biNumber);
    pushBi(bi, {
      bi,
      id: app.id,
      applicationId: app.applicationId,
      userId: app.userId,
      fullName: app.fullName,
      email: app.email,
      existingName: app.fullName,
      existingRole: app.roleRequested || 'Conta Registada',
    });
  }

  for (const d of parseArr(r4)) {
    if (!d) continue;
    const bi = normDoc(d.biNif);
    pushBi(bi, {
      bi,
      id: d.id,
      userId: d.userId,
      nomeCompleto: d.nomeCompleto,
      email: d.email,
      emailPessoal: d.emailPessoal,
      emailInstitucional: d.emailInstitucional,
      existingName: d.nomeCompleto,
      existingRole: `Director(a) (${d.nomeEscola || 'Direcção Escolar'})`,
    });
  }

  cachedTeacherBiSig = sig;
  cachedTeacherBiMap = nextMap;
}

export function checkDuplicateTeacherBI(
  biNif: string,
  excludeIdOrContext?: string | TeacherDuplicateExcludeContext
): { isDuplicate: boolean; existingName?: string; existingRole?: string } {
  const normDoc = (val?: string) => (val || '').replace(/[\s./-]+/g, '').trim().toUpperCase();
  const normName = (val?: string) =>
    String(val || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  const normEmail = (val?: string) => String(val || '').trim().toLowerCase();

  const normBi = normDoc(biNif);
  if (!normBi || normBi.length < 5) return { isDuplicate: false };

  const ctx: TeacherDuplicateExcludeContext =
    typeof excludeIdOrContext === 'string'
      ? { id: excludeIdOrContext, isEditing: Boolean(excludeIdOrContext) }
      : excludeIdOrContext || {};

  const excludeIds = new Set<string>();
  [ctx.id, ctx.applicationId, ctx.userId].forEach((raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    excludeIds.add(clean);
    excludeIds.add(clean.toLowerCase());
    if (clean.startsWith('prof-')) excludeIds.add(clean.slice(5));
    if (clean.startsWith('dir-')) excludeIds.add(clean.slice(4));
  });

  const normOrigBi = normDoc(ctx.originalBiNif);
  const normOrigName = normName(ctx.nomeCompleto);
  const normOrigEmail = normEmail(ctx.email);
  const isEditing = Boolean(ctx.isEditing || excludeIds.size > 0 || normOrigBi);

  if (isEditing && normOrigBi && normBi === normOrigBi) {
    return { isDuplicate: false };
  }

  const isSameEditedRecord = (rec: IndexedTeacherBiEntry) => {
    const candidateIds = [rec.id, rec.applicationId, rec.userId]
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    if (candidateIds.some((cid) => excludeIds.has(cid) || excludeIds.has(cid.toLowerCase()))) {
      return true;
    }
    if (isEditing) {
      const recName = normName(rec.nomeCompleto || rec.name || rec.fullName);
      if (normOrigName && recName && recName === normOrigName) {
        return true;
      }
      const recEmails = [rec.email, rec.emailPessoal, rec.emailInstitucional]
        .map(normEmail)
        .filter(Boolean);
      if (normOrigEmail && recEmails.includes(normOrigEmail)) {
        return true;
      }
    }
    return false;
  };

  buildTeacherBiIndex(normDoc);
  const matches = cachedTeacherBiMap.get(normBi);
  if (matches) {
    for (const rec of matches) {
      if (isSameEditedRecord(rec)) continue;
      return {
        isDuplicate: true,
        existingName: rec.existingName,
        existingRole: rec.existingRole,
      };
    }
  }

  return { isDuplicate: false };
}

export function deleteTeacher(
  id: string,
  teacherName?: string,
  teacherBi?: string
): TeacherRegistrationData[] {
  const normTargetName = (teacherName || '').trim().toLowerCase();
  const current = getStoredTeachers();
  const removed = current.find(
    (t) =>
      t.id === id ||
      (normTargetName && t.nomeCompleto.trim().toLowerCase() === normTargetName)
  );
  const targetName = normTargetName || (removed?.nomeCompleto || '').trim().toLowerCase();
  const targetBi = (teacherBi || removed?.biNif || '').trim().toUpperCase();
  const targetEmail = (removed?.email || '').trim().toLowerCase();

  const updated = current.filter(
    (t) =>
      t.id !== id &&
      (!targetName || t.nomeCompleto.trim().toLowerCase() !== targetName) &&
      (!targetBi || (t.biNif || '').trim().toUpperCase() !== targetBi)
  );
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify(updated));

      // Remover de ucore_admin_teachers
      const rawAdmin = localStorage.getItem('ucore_admin_teachers');
      let filteredAdmin: AdminTeacher[] = [];
      if (rawAdmin) {
        const adminList: AdminTeacher[] = JSON.parse(rawAdmin);
        filteredAdmin = adminList.filter(
          (at) =>
            at.id !== id &&
            (!targetName || at.name.trim().toLowerCase() !== targetName) &&
            (!targetBi || (at.registrationData?.biNif || '').trim().toUpperCase() !== targetBi)
        );
        localStorage.setItem('ucore_admin_teachers', JSON.stringify(filteredAdmin));
      }

      // Remover de ucore_director_teachers_v1
      const rawDir = localStorage.getItem('ucore_director_teachers_v1');
      if (rawDir) {
        const dirList: DirectorTeacher[] = JSON.parse(rawDir);
        const filteredDir = dirList.filter(
          (dt) =>
            dt.id !== id &&
            (!targetName || dt.name.trim().toLowerCase() !== targetName) &&
            (!targetBi || (dt.registrationData?.biNif || '').trim().toUpperCase() !== targetBi)
        );
        localStorage.setItem('ucore_director_teachers_v1', JSON.stringify(filteredDir));
      }

      // Libertar registo vinculado em ucore_pending_applications e revogar credenciais de acesso da conta apagada
      const removedAppIds: string[] = [];
      let matchedAppEmail = targetEmail;
      const rawApps = localStorage.getItem('ucore_pending_applications');
      if (rawApps) {
        const appsList = JSON.parse(rawApps);
        if (Array.isArray(appsList)) {
          const filteredApps = appsList.filter((app: any) => {
            if (!app) return false;
            const isMatch =
              app.id === id ||
              app.userId === id ||
              (targetBi && (app.biNumber || '').trim().toUpperCase() === targetBi) ||
              (targetEmail && (app.email || '').trim().toLowerCase() === targetEmail) ||
              (targetName && (app.fullName || '').trim().toLowerCase() === targetName && app.type === 'professor');
            if (isMatch) {
              if (app.id) removedAppIds.push(app.id);
              if (app.userId) removedAppIds.push(app.userId);
              if (app.email && !matchedAppEmail) matchedAppEmail = app.email.trim().toLowerCase();
              purgeDeletedAccountCredentials({
                id: app.id,
                userId: app.userId,
                email: app.email,
                biNumber: app.biNumber,
              });
              return false;
            }
            return true;
          });
          localStorage.setItem('ucore_pending_applications', JSON.stringify(filteredApps));
        }
      }

      purgeDeletedAccountCredentials({
        id,
        email: matchedAppEmail,
        biNumber: targetBi,
      });
      removedAppIds.forEach((appId) => {
        deleteApplicationFromFirestore(appId).catch((err) =>
          console.error('[teacherStorage] Erro ao eliminar candidatura ligada ao docente:', err)
        );
      });

      // Remover referências de regência em ucore_director_classes
      const rawClasses = localStorage.getItem('ucore_director_classes');
      if (rawClasses) {
        const classesList: DirectorClass[] = JSON.parse(rawClasses);
        if (Array.isArray(classesList)) {
          const cleanedClasses = classesList.map((cls) => ({
            ...cls,
            teachers: (cls.teachers || []).filter(
              (tName) => !targetName || tName.trim().toLowerCase() !== targetName
            ),
            turmasDetails: (cls.turmasDetails || []).map((td) => {
              if (
                td.responsibleTeacherId === id ||
                (targetName && (td.responsibleTeacherName || '').trim().toLowerCase() === targetName)
              ) {
                return {
                  ...td,
                  responsibleTeacherId: undefined,
                  responsibleTeacherName: undefined,
                  responsibleSubject: undefined,
                };
              }
              return td;
            }),
          }));
          localStorage.setItem('ucore_director_classes', JSON.stringify(cleanedClasses));
        }
      }

      // Remover do Supabase e sincronizar servidor em tempo real pelo ID canónico
      deleteTeacherFromFirestore(id).catch((err) =>
        console.error('[teacherStorage] Erro ao eliminar docente no Supabase:', err)
      );
      if (removed?.id && removed.id !== id) {
        deleteTeacherFromFirestore(removed.id).catch((err) =>
          console.error('[teacherStorage] Erro ao eliminar registo duplicado de docente no Supabase:', err)
        );
      }
      if (isExpressApiAvailable()) {
        fetch('/api/network/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teachers: filteredAdmin }),
        }).catch((err) => console.error('[teacherStorage] Erro ao espelhar lista de docentes:', err));
      }

      window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    } catch (e) {
      console.error('Failed to delete teacher from localStorage', e);
    }
  }
  return updated;
}

export function deleteAllTeachers(): void {
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify([]));
      localStorage.setItem('ucore_admin_teachers', JSON.stringify([]));
      localStorage.setItem('ucore_director_teachers_v1', JSON.stringify([]));
      clearAllTeachersFromFirestore().catch((err) =>
        console.error('[teacherStorage] Erro ao limpar docentes no Supabase:', err)
      );
      window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    } catch (e) {
      console.error('Failed to clear all teachers', e);
    }
  }
}

export interface SchoolTeacherQuotaStatus {
  schoolId: string;
  schoolName: string;
  declaredTotal: number;
  registeredCount: number;
  pendingCount: number;
  progressPercent: number;
  declaredComFormacao: number;
  declaredSemFormacao: number;
  registeredComFormacao: number;
  registeredSemFormacao: number;
  declaredNaoDocentes: number;
  registeredNaoDocentes: number;
  pendingNaoDocentes: number;
  registeredTeachers: TeacherRegistrationData[];
}

let _cachedQuotaSchoolsRaw: string | null = null;
let _cachedQuotaSchoolsList: AdminSchool[] | null = null;

export function getSchoolTeacherQuotaStatus(
  school: AdminSchool,
  overrideAdminTeachers?: AdminTeacher[],
  preloaded?: {
    allUnified?: TeacherRegistrationData[];
    allSchools?: AdminSchool[];
  }
): SchoolTeacherQuotaStatus {
  const allUnified = preloaded?.allUnified ?? mergeUnifiedDetailedTeachers(overrideAdminTeachers);

  let allSchools: AdminSchool[] = preloaded?.allSchools ?? [school];
  if (!preloaded?.allSchools && typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const rawSc = localStorage.getItem('ucore_admin_schools');
      if (rawSc) {
        if (rawSc === _cachedQuotaSchoolsRaw && _cachedQuotaSchoolsList) {
          allSchools = _cachedQuotaSchoolsList;
        } else {
          const parsedSc = JSON.parse(rawSc);
          if (Array.isArray(parsedSc) && parsedSc.length > 0) {
            _cachedQuotaSchoolsRaw = rawSc;
            _cachedQuotaSchoolsList = parsedSc;
            allSchools = parsedSc;
          }
        }
      }
    } catch {}
  }

  const matchedTeachers = allUnified.filter(
    (t) =>
      String(t.status || 'Ativo').toLowerCase() !== 'inativo' &&
      doesTeacherBelongToSchool(t, school, allSchools)
  );

  // Separar rigorosamente pessoal docente efetivo vs cargos diretivos/não-docentes (Directores, Subdirectores, Director Administrativo, Secretários e Auxiliares)
  const docentesCadastradosList = matchedTeachers.filter(
    (t) => !isSubdirectorOrNonTeachingRole(t)
  );
  const naoDocentesCadastradosList = matchedTeachers.filter(
    (t) => isSubdirectorOrNonTeachingRole(t)
  );

  // Apenas docentes efetivos contam como professores/docentes cadastrados na escola
  const effectiveRegisteredTeachers = docentesCadastradosList;

  const declaredTotal =
    school.registrationData?.pessoal?.totalDocentesProfessores ??
    school.teachersCount ??
    0;

  const registeredCount = effectiveRegisteredTeachers.length;
  // Se o diretor declarou 32 docentes, começa com 32 pendentes; cadastrou 1 -> 31 pendentes; cadastrou 2 -> 30 pendentes...
  const pendingCount = Math.max(0, declaredTotal - registeredCount);

  const declaredComFormacao =
    school.registrationData?.pessoal?.docentesComFormacaoPedagogica ??
    Math.round(declaredTotal * 0.85);
  const declaredSemFormacao =
    school.registrationData?.pessoal?.docentesSemFormacaoPedagogica ??
    Math.max(0, declaredTotal - declaredComFormacao);

  const registeredComFormacao = effectiveRegisteredTeachers.filter(
    (t) => t.temFormacaoPedagogica
  ).length;
  const registeredSemFormacao = Math.max(0, registeredCount - registeredComFormacao);

  const declaredNaoDocentes =
    (school.registrationData?.pessoal?.totalPessoalNaoDocente || 0) +
    (school.registrationData?.pessoal?.totalAuxiliaresAccaoEducativa || 0);
  const registeredNaoDocentes = naoDocentesCadastradosList.length;
  const pendingNaoDocentes = Math.max(0, declaredNaoDocentes - registeredNaoDocentes);

  const progressPercent =
    declaredTotal > 0
      ? Math.min(100, Math.round((registeredCount / declaredTotal) * 100))
      : registeredCount > 0
      ? 100
      : 0;

  return {
    schoolId: school.id,
    schoolName: school.name,
    declaredTotal,
    registeredCount,
    pendingCount,
    progressPercent,
    declaredComFormacao,
    declaredSemFormacao,
    registeredComFormacao,
    registeredSemFormacao,
    declaredNaoDocentes,
    registeredNaoDocentes,
    pendingNaoDocentes,
    registeredTeachers: effectiveRegisteredTeachers,
  };
}

// Analytical Cross-Tabulation Matrix
export interface AnalyticalMatrixResult {
  totalTeachers: number;
  byNaturezaAndClassificacao: {
    natureza: TeacherNaturezaEscola;
    comMagisterioImne: number;
    semMagisterioComFormacao: number;
    semMagisterioSemFormacao: number;
    total: number;
  }[];
  byFaixaEtariaAndNivelAcademico: {
    faixa: TeacherFaixaEtaria;
    ate6: number;
    setimaOitava: number;
    nonaDecima: number;
    decimaPrimeiraSegunda: number;
    bacharelato: number;
    licenciado: number;
    posLicenciado: number;
    outro: number;
    total: number;
  }[];
  byNivelEnsino: {
    nivelNome: string;
    count: number;
    percent: number;
  }[];
  byRegimeTrabalho: {
    regime: TeacherRegimeTrabalho;
    count: number;
    validados: number;
    naoValidados: number;
  }[];
}

export function generateAnalyticalMatrix(rawTeachers: TeacherRegistrationData[]): AnalyticalMatrixResult {
  const teachers = rawTeachers.filter((t) => !isSubdirectorOrNonTeachingRole(t));
  const total = teachers.length || 1;

  // 1. Natureza × Formação Pedagógica
  const naturezas: TeacherNaturezaEscola[] = ['Pública', 'Público-Privada', 'Privada'];
  const byNaturezaAndClassificacao = naturezas.map((nat) => {
    const filtered = teachers.filter((t) => t.naturezaEscola === nat);
    const comMagisterioImne = filtered.filter(
      (t) => t.classificacaoPedagogica === 'Com magistério e com IMNE completo'
    ).length;
    const semMagisterioComFormacao = filtered.filter(
      (t) => t.classificacaoPedagogica === 'Sem Magistério e com formação Pedagógica'
    ).length;
    const semMagisterioSemFormacao = filtered.filter(
      (t) => t.classificacaoPedagogica === 'Sem Magistério e sem Formação pedagógica'
    ).length;

    return {
      natureza: nat,
      comMagisterioImne,
      semMagisterioComFormacao,
      semMagisterioSemFormacao,
      total: filtered.length,
    };
  });

  // 2. Faixa Etária × Nível Académico
  const faixas: TeacherFaixaEtaria[] = [
    '18-19',
    '20-24',
    '25-29',
    '30-34',
    '35-39',
    'mais de 39 anos',
    'menor de 18',
  ];

  const byFaixaEtariaAndNivelAcademico = faixas.map((fx) => {
    const list = teachers.filter((t) => t.faixaEtaria === fx);
    return {
      faixa: fx,
      ate6: list.filter((t) => t.nivelAcademico === 'Até à 6.ª classe').length,
      setimaOitava: list.filter((t) => t.nivelAcademico === '7.ª a 8.ª classe').length,
      nonaDecima: list.filter((t) => t.nivelAcademico === '9.ª a 10.ª classe').length,
      decimaPrimeiraSegunda: list.filter((t) => t.nivelAcademico === '11.ª a 12.ª classe').length,
      bacharelato: list.filter((t) => t.nivelAcademico === 'Bacharelato').length,
      licenciado: list.filter((t) => t.nivelAcademico === 'Licenciado').length,
      posLicenciado: list.filter((t) => t.nivelAcademico === 'Pós-licenciado (mestrado / doutoramento)').length,
      outro: list.filter((t) => t.nivelAcademico === 'Outro').length,
      total: list.length,
    };
  });

  // 3. Nível de Ensino / Modalidade
  const levelCounts: Record<string, number> = {};
  teachers.forEach((t) => {
    (t.niveisLecciona || []).forEach((nl) => {
      const key = (nl?.nome || 'Ensino Primário') + (nl?.detalhe ? ` (${nl.detalhe})` : '');
      levelCounts[key] = (levelCounts[key] || 0) + 1;
    });
  });

  const byNivelEnsino = Object.entries(levelCounts).map(([nivelNome, count]) => ({
    nivelNome,
    count,
    percent: Math.round((count / total) * 100),
  }));

  // 4. Regime de Trabalho & Validação
  const regimes: TeacherRegimeTrabalho[] = ['Efectivo', 'Contratado', 'Voluntário', 'Colaborador', 'Outro'];
  const byRegimeTrabalho = regimes.map((reg) => {
    const list = teachers.filter((t) => t.regimeTrabalho === reg);
    const validados = list.filter((t) => t.possuiValidacaoHabilitacoes).length;
    return {
      regime: reg,
      count: list.length,
      validados,
      naoValidados: list.length - validados,
    };
  });

  return {
    totalTeachers: teachers.length,
    byNaturezaAndClassificacao,
    byFaixaEtariaAndNivelAcademico,
    byNivelEnsino,
    byRegimeTrabalho,
  };
}

// CSV Export Generator
export function generateTeachersCSV(teachers: TeacherRegistrationData[]): string {
  const headers = [
    'ID',
    'Nome Completo',
    'BI/NIF',
    'Sexo',
    'Data Nascimento',
    'Faixa Etária',
    'Telefone',
    'E-mail',
    'Província Residência',
    'Município Residência',
    'Morada',
    'Natureza Escola',
    'Nome Escola',
    'Código Escola',
    'Tipo Instituição',
    'Níveis / Modalidades',
    'Função / Categoria',
    'Tem Formação Pedagógica',
    'Magistério Completo',
    'IMNE Completo',
    'Classificação Pedagógica',
    'Nível Académico',
    'Regime de Trabalho',
    'Anos de Serviço',
    'Disciplinas',
    'Habilitações Validadas',
    'Nº Turmas',
    'Nº Alunos Aproximado',
    'Turnos',
    'Data Cadastro',
  ];

  const rows = teachers.map((t) => [
    t.id,
    `"${(t.nomeCompleto || '').replace(/"/g, '""')}"`,
    t.biNif || '',
    t.sexo || '',
    t.dataNascimento || '',
    t.faixaEtaria || '',
    t.telefone || '',
    t.email || '',
    t.provinciaResidencia || '',
    t.municipioResidencia || '',
    `"${(t.morada || '').replace(/"/g, '""')}"`,
    t.naturezaEscola || '',
    `"${(t.nomeEscola || '').replace(/"/g, '""')}"`,
    t.codigoEscola || '',
    t.tipoInstituicao || '',
    `"${(t.niveisLecciona || []).map((n) => (n?.nome || '') + (n?.detalhe ? ` [${n.detalhe}]` : '')).join('; ')}"`,
    t.funcaoCategoria || '',
    t.temFormacaoPedagogica ? 'Sim' : 'Não',
    t.temMagisterioCompleto ? 'Sim' : 'Não',
    t.temImneCompleto ? 'Sim' : 'Não',
    `"${t.classificacaoPedagogica || ''}"`,
    `"${t.nivelAcademico || ''}"`,
    t.regimeTrabalho || '',
    t.anosServico ?? 0,
    `"${(t.disciplinas || '').replace(/"/g, '""')}"`,
    t.possuiValidacaoHabilitacoes ? 'Sim' : 'Não',
    t.numeroTurmas ?? 1,
    t.numeroAlunosAproximado ?? 40,
    `"${(t.turnos || []).join(', ')}"`,
    t.criadoEm ? t.criadoEm.substring(0, 10) : '',
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Converte ou localiza os dados de registro ministerial (TeacherRegistrationData)
 * a partir de um objeto simplificado de professor da direção (DirectorTeacher).
 */
export function getRegistrationDataFromDirectorTeacher(
  dt: {
    id: string;
    name: string;
    schoolName?: string;
    gradeClass?: string;
    room?: string;
    turma?: string;
    directorName?: string;
    location?: string;
    subject?: string;
    shift?: 'Manhã' | 'Tarde' | 'Integral';
    phone?: string;
    email?: string;
    registrationData?: TeacherRegistrationData;
  },
  defaultSchoolName: string = '',
  defaultDirectorName: string = 'Diretor de Escola'
): TeacherRegistrationData {
  if (dt.registrationData) {
    return normalizeTeacherRegistrationRecord(dt.registrationData);
  }

  const stored = getStoredTeachers();
  const found = stored.find((t) => isSameCanonicalTeacher(t, dt));
  if (found) {
    return found;
  }

  const shiftToTurno = dt.shift === 'Integral' ? 'Manhã' : (dt.shift || 'Manhã');
  const roleProfile = getSubdirectorRoleProfile(dt);

  return {
    id: dt.id,
    nomeCompleto: dt.name,
    biNif: String((dt as any).biNif || (dt as any).bi || '').trim(),
    sexo: 'Masculino',
    dataNascimento: '1988-05-14',
    faixaEtaria: '35-39',
    telefone: dt.phone || '',
    email: dt.email || `${dt.name.toLowerCase().replace(/\s+/g, '.')}@ucore.edu.ao`,
    morada: 'Bairro Central',
    provinciaResidencia: 'Malanje',
    municipioResidencia: 'Quêssua',
    escolaId: (dt as any).escolaId || (dt as any).schoolId,
    naturezaEscola: 'Pública',
    nomeEscola: dt.schoolName || defaultSchoolName,
    codigoEscola: 'EMC-042',
    provinciaEscola: 'Malanje',
    municipioEscola: 'Quêssua',
    tipoInstituicao: 'Escola com classe de Iniciação',
    status: (dt as any).status || 'Ativo',
    niveisLecciona: roleProfile.isNonTeaching
      ? [
          {
            id: 'direccao',
            nome: roleProfile.areaAtuacao,
            detalhe: 'Cargo Diretivo (Sem Regência de Turma)',
          },
        ]
      : [
          { id: 'primario', nome: dt.gradeClass || 'Ensino Primário (1.ª a 6.ª classe)' },
        ],
    funcaoCategoria: (roleProfile.isNonTeaching
      ? roleProfile.cargoLabel
      : 'Docente / Professor') as TeacherFuncaoCategoria,
    temFormacaoPedagogica: true,
    temMagisterioCompleto: true,
    temImneCompleto: false,
    temOutraFormacaoPedagogica: false,
    classificacaoPedagogica: 'Com magistério e com IMNE completo',
    nivelAcademico: 'Licenciado',
    regimeTrabalho: 'Efectivo',
    anosServico: 8,
    disciplinas: roleProfile.isNonTeaching ? roleProfile.areaAtuacao : (dt.subject || 'Língua Portuguesa'),
    possuiValidacaoHabilitacoes: true,
    observacoes: roleProfile.isNonTeaching
      ? roleProfile.funcoesResumo
      : `Alocado(a) à ${dt.room || 'Sala 01'}, ${dt.turma || 'Turma A'}, Turno ${dt.shift || 'Manhã'}. Direção de ${dt.directorName || defaultDirectorName}.`,
    numeroTurmas: roleProfile.isNonTeaching ? 0 : 1,
    numeroAlunosAproximado: roleProfile.isNonTeaching ? 0 : 45,
    assignedTurmas: roleProfile.isNonTeaching ? [] : undefined,
    primaryGradeClass: roleProfile.isNonTeaching ? roleProfile.areaAtuacao : dt.gradeClass,
    primaryRoom: roleProfile.isNonTeaching ? roleProfile.gabinete : dt.room,
    primaryTurma: roleProfile.isNonTeaching ? roleProfile.turmaLabel : dt.turma,
    turnos: [shiftToTurno as 'Manhã' | 'Tarde' | 'Noite'],
    historicoAlteracoes: [
      {
        id: `log-init-${dt.id}`,
        data: new Date().toISOString().replace('T', ' ').substring(0, 16),
        autor: dt.directorName || defaultDirectorName,
        acao: 'Criação',
        detalhes: 'Dossiê inicial importado do quadro docente da escola.',
      },
    ],
    criadoEm: new Date().toISOString(),
    atualizadoEm: new Date().toISOString(),
  };
}

function slugifySchoolKey(name?: string): string {
  return (name || 'escola')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'escola';
}

function buildNormalizedTurmasDetails(cls: DirectorClass): TurmaDetail[] {
  const existingDetails = Array.isArray(cls.turmasDetails) ? cls.turmasDetails : [];
  const turmaNames =
    existingDetails.length > 0
      ? existingDetails.map((td) => normalizeTurmaName(td.name))
      : Array.isArray(cls.turmas) && cls.turmas.length > 0
        ? cls.turmas.map((t) => normalizeTurmaName(t))
        : ['Turma A'];

  const uniqueNames = Array.from(new Set(turmaNames));
  return uniqueNames.map((tName, idx) => {
    const prev = existingDetails.find((td) => normalizeTurmaName(td.name) === tName);
    const defaultShift =
      cls.period === 'Tarde' ? 'Tarde' : cls.period === 'Noite' ? 'Noite' : idx % 2 === 0 ? 'Manhã' : 'Tarde';
    return {
      name: tName,
      studentCount: prev?.studentCount ?? 0,
      maxCapacity: prev?.maxCapacity ?? 45,
      shift: prev?.shift || defaultShift,
      room: prev?.room || cls.room || `Sala 0${idx + 1}`,
      isFull: prev?.isFull ?? false,
      responsibleTeacherId: prev?.responsibleTeacherId,
      responsibleTeacherName: prev?.responsibleTeacherName,
      responsibleSubject: prev?.responsibleSubject,
    };
  });
}

function doesClassBelongToSchool(cls: DirectorClass, targetSchoolName?: string): boolean {
  const target = (targetSchoolName || '').trim();
  if (!target || isPlaceholderSchoolName(target)) {
    return !cls.schoolName || isPlaceholderSchoolName(cls.schoolName);
  }
  if (!cls.schoolName || isPlaceholderSchoolName(cls.schoolName)) {
    return false;
  }
  return areSameCanonicalSchool({ name: cls.schoolName }, { name: target });
}

/**
 * Obtém ou inicializa as classes reais e detalhes de turmas isolados por escola,
 * cruzando alunos matriculados e professores registados da respetiva escola.
 */
export function getOrInitializeSchoolClasses(schoolName?: string): DirectorClass[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return directorClassesData;
  }

  const cleanSchool = (schoolName || '').trim();
  const hasRealSchool = Boolean(cleanSchool && !isPlaceholderSchoolName(cleanSchool));

  let allClasses: DirectorClass[] = [];
  try {
    const raw = localStorage.getItem('ucore_director_classes');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        allClasses = parsed.filter(Boolean);
      }
    }
  } catch {
    allClasses = [];
  }

  // Contar alunos reais desta escola por (classe, turma)
  const studentCounts = new Map<string, number>();
  const discoveredTurmas = new Map<string, { classe: string; turmas: Set<string>; sala?: string; turno?: string }>();

  const collectStudent = (st: any) => {
    if (!st) return;
    const stSchool = (
      st.escola ||
      st.schoolName ||
      st.nomeEscola ||
      st.registrationData?.escola ||
      ''
    ).trim();
    if (hasRealSchool) {
      if (!stSchool || isPlaceholderSchoolName(stSchool)) return;
      if (!areSameCanonicalSchool({ name: stSchool }, { name: cleanSchool })) return;
    }
    const clsName = normalizeClasseName(
      st.classeEtapaModulo || st.classe || st.gradeClass || st.registrationData?.classeEtapaModulo || ''
    );
    const turmaName = normalizeTurmaName(st.turma || st.registrationData?.turma || 'Turma A');
    if (!clsName) return;
    const key = `${clsName.toLowerCase()}::${turmaName.toLowerCase()}`;
    studentCounts.set(key, (studentCounts.get(key) || 0) + 1);
    if (!discoveredTurmas.has(clsName)) {
      discoveredTurmas.set(clsName, {
        classe: clsName,
        turmas: new Set([turmaName]),
        sala: st.sala || st.room || st.registrationData?.sala,
        turno: st.periodo || st.turno || st.registrationData?.periodo,
      });
    } else {
      discoveredTurmas.get(clsName)!.turmas.add(turmaName);
    }
  };

  try {
    getStoredStudents().forEach(collectStudent);
    const rawAdminStudents = localStorage.getItem('ucore_admin_students');
    if (rawAdminStudents) {
      const parsedAdmin = JSON.parse(rawAdminStudents);
      if (Array.isArray(parsedAdmin)) {
        // Only count admin students not already present in registered students by id
        const registeredIds = new Set(getStoredStudents().map((s) => s.id));
        parsedAdmin.forEach((ast: any) => {
          if (ast && !registeredIds.has(ast.id)) {
            collectStudent(ast);
          }
        });
      }
    }
  } catch {
    // ignore
  }

  // Descobrir professores reais desta escola e as suas turmas atribuídas
  const schoolTeachersMap = new Map<string, DirectorTeacher>();
  const addTeacherCandidate = (t: any) => {
    if (!t || (!t.id && !t.name && !t.nomeCompleto) || isSubdirectorOrNonTeachingRole(t)) return;
    if (String(t.status || 'Ativo').trim().toLowerCase() === 'inativo') return;
    const tSchool = (t.schoolName || t.nomeEscola || t.registrationData?.nomeEscola || '').trim();
    if (hasRealSchool) {
      if (!tSchool || isPlaceholderSchoolName(tSchool)) return;
      if (!areSameCanonicalSchool({ name: tSchool }, { name: cleanSchool })) return;
    }
    const existingEntry = Array.from(schoolTeachersMap.entries()).find(([, ex]) =>
      isSameCanonicalTeacher(ex, t)
    );
    const effectiveAssigned = getEffectiveTeacherAssignments(t);
    const firstAsg = effectiveAssigned[0];
    if (existingEntry) {
      const [existingKey, existing] = existingEntry;
      const latest = resolveLatestAssignedTurmas(existing, t);
      const latestFirst = latest.assignedTurmas[0];
      schoolTeachersMap.set(existingKey, {
        ...existing,
        assignedTurmas: latest.assignedTurmas,
        _assignmentsUpdatedAt: latest._assignmentsUpdatedAt,
        _clearAssignments: latest._clearAssignments,
        gradeClass: latestFirst?.gradeClass || 'Sem turma atribuída',
        room: latestFirst?.room || 'A definir',
        turma: latestFirst?.turma || '---',
      });
      return;
    }
    const canonicalKey = stripTeacherIdPrefix(t.id) || String(t.id || t.name || t.nomeCompleto);
    const normalizedItem: DirectorTeacher = {
      id: t.id || canonicalKey,
      name: t.name || t.nomeCompleto,
      schoolName: tSchool || cleanSchool,
      schoolId: t.schoolId || t.escolaId,
      gradeClass: firstAsg?.gradeClass || 'Sem turma atribuída',
      room: firstAsg?.room || 'A definir',
      turma: firstAsg?.turma || '---',
      directorName: t.directorName || 'Diretor de Escola',
      location: t.location || t.municipioEscola || 'Quêssua',
      subject: t.subject || t.disciplinas || 'Ensino Geral',
      presenceRate: t.presenceRate ?? 99,
      shift: firstAsg?.shift || t.shift || t.primaryShift || 'Manhã',
      assignedTurmas: effectiveAssigned,
      _assignmentsUpdatedAt: getTeacherAssignmentTimestamp(t),
      _clearAssignments: effectiveAssigned.length === 0,
      schedule: Array.isArray(t.schedule) ? t.schedule : [],
    };
    schoolTeachersMap.set(canonicalKey, normalizedItem);
  };

  try {
    const rawDirTeachers = localStorage.getItem('ucore_director_teachers_v1');
    if (rawDirTeachers) {
      const parsedDir = JSON.parse(rawDirTeachers);
      if (Array.isArray(parsedDir)) parsedDir.forEach(addTeacherCandidate);
    }
    getStoredTeachers().forEach((dt) => addTeacherCandidate(dt));
  } catch {
    // ignore
  }

  const schoolTeachersList = Array.from(schoolTeachersMap.values());
  schoolTeachersList.forEach((t) => {
    const assignments = getEffectiveTeacherAssignments(t);
    assignments.forEach((a) => {
      const cName = normalizeClasseName(a.gradeClass);
      const tName = normalizeTurmaName(a.turma);
      if (!cName || isUnassignedGradeValue(cName) || isUnassignedTurmaValue(tName)) return;
      if (!discoveredTurmas.has(cName)) {
        discoveredTurmas.set(cName, {
          classe: cName,
          turmas: new Set([tName]),
          sala: a.room,
          turno: a.shift,
        });
      } else {
        discoveredTurmas.get(cName)!.turmas.add(tName);
      }
    });
  });

  // Unificar com as turmas e salas reais criadas em "Minhas Salas" / "Matrícula" (sigre_real_turmas_v1)
  const realTurmaMetaMap = new Map<
    string,
    { room?: string; shift?: string; maxCapacity?: number; teacherIds?: string[]; teacherNames?: string[] }
  >();
  try {
    const roomsById = new Map<string, string>();
    const rawRealRooms = localStorage.getItem('sigre_real_rooms_v1');
    if (rawRealRooms) {
      const parsedRooms = JSON.parse(rawRealRooms);
      if (Array.isArray(parsedRooms)) {
        parsedRooms.forEach((rm: any) => {
          if (rm && rm.id && rm.nome) {
            roomsById.set(String(rm.id), String(rm.nome));
          }
        });
      }
    }

    const rawRealTurmas = localStorage.getItem('sigre_real_turmas_v1');
    if (rawRealTurmas) {
      const parsedRealTurmas = JSON.parse(rawRealTurmas);
      if (Array.isArray(parsedRealTurmas)) {
        parsedRealTurmas.forEach((rt: any) => {
          if (!rt || rt.status === 'Inativa') return;
          const rtSchool = String(rt.schoolName || '').trim();
          if (hasRealSchool) {
            if (!rtSchool || isPlaceholderSchoolName(rtSchool)) return;
            if (!areSameCanonicalSchool({ name: rtSchool }, { name: cleanSchool })) return;
          }
          const cName = normalizeClasseName(rt.classe || '');
          const tName = normalizeTurmaName(rt.nome || rt.designacao || 'Turma A');
          if (!cName || isUnassignedGradeValue(cName) || isUnassignedTurmaValue(tName)) return;
          const resolvedRoom =
            (rt.salaId && roomsById.get(String(rt.salaId))) ||
            (typeof rt.salaNome === 'string' && rt.salaNome.trim()) ||
            undefined;
          const resolvedShift = typeof rt.turno === 'string' && rt.turno.trim() ? rt.turno.trim() : undefined;
          const resolvedCap = Math.max(1, Number(rt.capacidadeMaxima) || 45);
          const metaKey = `${cName.toLowerCase()}::${tName.toLowerCase()}`;
          realTurmaMetaMap.set(metaKey, {
            room: resolvedRoom,
            shift: resolvedShift,
            maxCapacity: resolvedCap,
            teacherIds: Array.isArray(rt.teacherIds) ? rt.teacherIds : undefined,
            teacherNames: Array.isArray(rt.teacherNames) ? rt.teacherNames : undefined,
          });
          if (!discoveredTurmas.has(cName)) {
            discoveredTurmas.set(cName, {
              classe: cName,
              turmas: new Set([tName]),
              sala: resolvedRoom,
              turno: resolvedShift,
            });
          } else {
            const entry = discoveredTurmas.get(cName)!;
            entry.turmas.add(tName);
            if (!entry.sala && resolvedRoom) entry.sala = resolvedRoom;
            if (!entry.turno && resolvedShift) entry.turno = resolvedShift;
          }
        });
      }
    }
  } catch {
    // ignore corrupted real structure cache
  }

  let schoolClasses = hasRealSchool
    ? allClasses.filter((c) => doesClassBelongToSchool(c, cleanSchool))
    : allClasses.filter((c) => !c.schoolName || isPlaceholderSchoolName(c.schoolName));

  let mutated = false;
  const schoolSlug = hasRealSchool ? slugifySchoolKey(cleanSchool) : 'geral';

  // Se ainda não há classes inicializadas para esta escola, semear catálogo limpo (sem professores fictícios)
  if (schoolClasses.length === 0) {
    schoolClasses = directorClassesData.map((template) => {
      const normName = normalizeClasseName(template.name) || template.name;
      const seeded: DirectorClass = {
        ...template,
        id: hasRealSchool ? `${schoolSlug}-${template.id}` : template.id,
        name: normName,
        schoolName: hasRealSchool ? cleanSchool : undefined,
        teachers: [],
        studentCount: 0,
        turmas: (template.turmas || ['Turma A']).map((tn) => normalizeTurmaName(tn)),
      };
      seeded.turmasDetails = buildNormalizedTurmasDetails(seeded);
      return seeded;
    });
    mutated = true;
  }

  // Garantir que classes/turmas descobertas nos alunos/professores/salas reais existam no catálogo da escola
  discoveredTurmas.forEach((info, clsName) => {
    const existingClsIdx = schoolClasses.findIndex(
      (c) => normalizeClasseName(c.name) === clsName
    );
    if (existingClsIdx < 0) {
      const turmasArr = Array.from(info.turmas).sort();
      const newCls: DirectorClass = {
        id: `${schoolSlug}-cls-${slugifySchoolKey(clsName)}`,
        name: clsName,
        schoolName: hasRealSchool ? cleanSchool : undefined,
        category: clsName.startsWith('Módulo')
          ? 'modulo'
          : clsName.startsWith('PRAEER')
            ? 'praeer'
            : 'regular',
        period: info.turno || 'Manhã',
        room: info.sala || 'Sala 01',
        studentCount: 0,
        teachers: [],
        turmas: turmasArr,
      };
      newCls.turmasDetails = buildNormalizedTurmasDetails(newCls);
      schoolClasses.push(newCls);
      mutated = true;
    } else {
      const existing = schoolClasses[existingClsIdx];
      const existingTurmaSet = new Set(
        (existing.turmas || []).map((tn) => normalizeTurmaName(tn))
      );
      let addedTurma = false;
      info.turmas.forEach((tn) => {
        if (!existingTurmaSet.has(tn)) {
          existingTurmaSet.add(tn);
          addedTurma = true;
        }
      });
      if (addedTurma) {
        const nextTurmas = Array.from(existingTurmaSet).sort();
        const details = buildNormalizedTurmasDetails({ ...existing, turmas: nextTurmas });
        nextTurmas.forEach((tn) => {
          if (!details.some((d) => normalizeTurmaName(d.name) === tn)) {
            const rtMeta = realTurmaMetaMap.get(`${clsName.toLowerCase()}::${tn.toLowerCase()}`);
            details.push({
              name: tn,
              studentCount: 0,
              maxCapacity: rtMeta?.maxCapacity || 45,
              shift: rtMeta?.shift || info.turno || 'Manhã',
              room: rtMeta?.room || info.sala || existing.room || 'Sala 01',
              isFull: false,
            });
          }
        });
        schoolClasses[existingClsIdx] = {
          ...existing,
          turmas: nextTurmas,
          turmasDetails: details,
        };
        mutated = true;
      }
    }
  });

  // Reconciliar contagens reais de alunos, capacidade real (Minhas Salas) e regentes em cada TurmaDetail
  const reconciledSchoolClasses = schoolClasses.map((cls) => {
    const normClsName = normalizeClasseName(cls.name) || cls.name;
    const baseDetails = buildNormalizedTurmasDetails(cls);
    const teacherNamesSet = new Set<string>();

    const nextDetails = baseDetails.map((td) => {
      const normTurma = normalizeTurmaName(td.name);
      const metaKey = `${normClsName.toLowerCase()}::${normTurma.toLowerCase()}`;
      const liveCount = studentCounts.get(metaKey) || 0;
      const rtMeta = realTurmaMetaMap.get(metaKey);
      const resolvedMaxCap = rtMeta?.maxCapacity || td.maxCapacity || 45;
      const resolvedRoom =
        rtMeta?.room && rtMeta.room !== 'A definir'
          ? rtMeta.room
          : td.room || cls.room || 'A definir';
      const resolvedShift = rtMeta?.shift || td.shift || 'Manhã';

      // Resolver professor responsável: estritamente pelo vínculo real em assignedTurmas (único professor por Classe+Turma)
      let matchedTeacher = schoolTeachersList.find((t) => {
        const eff = getEffectiveTeacherAssignments(t);
        return eff.some(
          (a) =>
            normalizeClasseName(a.gradeClass) === normClsName &&
            normalizeTurmaName(a.turma) === normTurma
        );
      });

      if (!matchedTeacher && td.responsibleTeacherId) {
        const candidateById = schoolTeachersList.find((t) => t.id === td.responsibleTeacherId);
        if (candidateById) {
          const eff = getEffectiveTeacherAssignments(candidateById);
          if (
            eff.some(
              (a) =>
                normalizeClasseName(a.gradeClass) === normClsName &&
                normalizeTurmaName(a.turma) === normTurma
            )
          ) {
            matchedTeacher = candidateById;
          }
        }
      }

      if (matchedTeacher) {
        teacherNamesSet.add(matchedTeacher.name);
      }

      return {
        ...td,
        name: normTurma,
        room: resolvedRoom,
        shift: resolvedShift,
        maxCapacity: resolvedMaxCap,
        studentCount: liveCount,
        isFull: liveCount >= resolvedMaxCap,
        responsibleTeacherId: matchedTeacher?.id,
        responsibleTeacherName: matchedTeacher?.name,
        responsibleSubject: matchedTeacher
          ? td.responsibleSubject || matchedTeacher.subject
          : undefined,
      };
    });

    const totalClassStudents = nextDetails.reduce((acc, d) => acc + (d.studentCount || 0), 0);
    const nextTeachers = Array.from(teacherNamesSet);
    const resolvedClassRoom =
      (!cls.room || cls.room === 'A definir' || cls.room === 'Sala 01') &&
      nextDetails[0]?.room &&
      nextDetails[0].room !== 'A definir'
        ? nextDetails[0].room
        : cls.room;

    const updated: DirectorClass = {
      ...cls,
      name: normClsName,
      room: resolvedClassRoom,
      schoolName: hasRealSchool ? cleanSchool : cls.schoolName,
      studentCount: totalClassStudents,
      teachers: nextTeachers,
      turmas: nextDetails.map((d) => d.name),
      turmasDetails: nextDetails,
    };

    if (
      JSON.stringify(cls.turmasDetails || []) !== JSON.stringify(updated.turmasDetails) ||
      JSON.stringify(cls.teachers || []) !== JSON.stringify(updated.teachers) ||
      cls.studentCount !== updated.studentCount ||
      cls.room !== updated.room
    ) {
      mutated = true;
    }
    return updated;
  });

  if (mutated) {
    try {
      const otherClasses = hasRealSchool
        ? allClasses.filter((c) => !doesClassBelongToSchool(c, cleanSchool))
        : allClasses.filter((c) => Boolean(c.schoolName && !isPlaceholderSchoolName(c.schoolName)));
      const mergedAll = [...reconciledSchoolClasses, ...otherClasses];
      localStorage.setItem('ucore_director_classes', JSON.stringify(mergedAll));
      localStorage.setItem('sigre_director_classes', JSON.stringify(mergedAll));
    } catch {
      // ignore
    }
  }

  return reconciledSchoolClasses;
}

/**
 * Sincroniza a distribuição/redefinição de turmas de um professor com todas as coleções:
 * - ucore_director_teachers_v1
 * - ucore_registered_teachers_v2
 * - ucore_admin_teachers
 * - ucore_director_classes (lista de professores da classe + responsável em turmasDetails)
 * - Firestore (teachers & classes)
 */
export function distributeTeacherTurmas(
  updatedTeacher: DirectorTeacher & { _clearAssignments?: boolean; _skipUniquenessSweep?: boolean },
  authorName: string = 'Diretor de Escola'
): DirectorTeacher {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return updatedTeacher;
  }

  const norm = (s?: unknown) => String(s || '').trim().toLowerCase();
  const roleProfile = getSubdirectorRoleProfile(updatedTeacher);
  const isSubdirector = roleProfile.isNonTeaching;
  const nowTs = Date.now();

  const isExplicitlyUnassigned =
    Boolean(updatedTeacher._clearAssignments) ||
    isUnassignedGradeValue(updatedTeacher.gradeClass) ||
    isUnassignedTurmaValue(updatedTeacher.turma) ||
    (Array.isArray(updatedTeacher.assignedTurmas) && updatedTeacher.assignedTurmas.length === 0);

  // Subdirectores de escola não podem ter turmas; professores sem turmas explícitas ficam sem turmas (nunca inventar Turma A)
  const rawAssignments: TeacherTurmaAssignment[] =
    isSubdirector
      ? []
      : Array.isArray(updatedTeacher.assignedTurmas)
        ? updatedTeacher.assignedTurmas.filter(
            (a) => a && !isUnassignedGradeValue(a.gradeClass) && !isUnassignedTurmaValue(a.turma)
          )
        : isExplicitlyUnassigned
          ? []
          : [
              {
                id: `asg-${updatedTeacher.id}-primary`,
                gradeClass: updatedTeacher.gradeClass,
                turma: updatedTeacher.turma,
                room: updatedTeacher.room || 'Sala 01',
                shift: updatedTeacher.shift || 'Manhã',
                subject: updatedTeacher.subject || 'Regente (Todas as Disciplinas)',
                isClassRegent: true,
              },
            ];

  // Deduplicar pares (Classe, Turma) dentro do próprio docente
  const seenKeys = new Set<string>();
  const normalizedAssignments: TeacherTurmaAssignment[] = [];
  rawAssignments.forEach((a) => {
    const normC = normalizeClasseName(a.gradeClass) || a.gradeClass.trim();
    const normT = normalizeTurmaName(a.turma);
    if (!normC || !normT || isUnassignedGradeValue(normC) || isUnassignedTurmaValue(normT)) return;
    const key = `${normC.toLowerCase()}::${normT.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    normalizedAssignments.push({
      ...a,
      gradeClass: normC,
      turma: normT,
      room: String(a.room || updatedTeacher.room || 'Sala 01').trim(),
      shift: a.shift || updatedTeacher.shift || 'Manhã',
      subject: String(a.subject || updatedTeacher.subject || 'Regente (Todas as Disciplinas)').trim(),
    });
  });

  const primaryAssignment = normalizedAssignments[0];
  const allAssignmentsSubjectsLabel = Array.from(
    new Set(normalizedAssignments.flatMap((a) => splitCleanSubjectsList(a.subject)))
  ).join(', ');
  const {
    _clearAssignments: _ignoredFlag,
    _skipUniquenessSweep: skipSweep,
    ...cleanUpdatedTeacher
  } = updatedTeacher;

  const normalizedSchedule = normalizeTeacherSchedule(cleanUpdatedTeacher.schedule);
  const scheduleUpdatedAt = cleanUpdatedTeacher._scheduleUpdatedAt || nowTs;

  const finalTeacher: DirectorTeacher = isSubdirector
    ? {
        ...cleanUpdatedTeacher,
        gradeClass: roleProfile.areaAtuacao,
        turma: roleProfile.turmaLabel,
        room: roleProfile.gabinete,
        shift: cleanUpdatedTeacher.shift || 'Manhã',
        subject: roleProfile.cargoLabel,
        assignedTurmas: [],
        schedule: normalizedSchedule,
        _assignmentsUpdatedAt: nowTs,
        _clearAssignments: true,
        _scheduleUpdatedAt: scheduleUpdatedAt,
        _updatedAt: nowTs,
      }
    : normalizedAssignments.length === 0
      ? {
          ...cleanUpdatedTeacher,
          gradeClass: 'Sem turma atribuída',
          turma: '---',
          room: 'A definir',
          shift: cleanUpdatedTeacher.shift || 'Manhã',
          assignedTurmas: [],
          schedule: normalizedSchedule,
          _assignmentsUpdatedAt: nowTs,
          _clearAssignments: true,
          _scheduleUpdatedAt: scheduleUpdatedAt,
          _updatedAt: nowTs,
        }
      : {
          ...cleanUpdatedTeacher,
          gradeClass: primaryAssignment.gradeClass,
          turma: primaryAssignment.turma,
          room: primaryAssignment.room,
          shift: primaryAssignment.shift,
          subject:
            allAssignmentsSubjectsLabel ||
            cleanUpdatedTeacher.subject ||
            primaryAssignment.subject,
          assignedTurmas: normalizedAssignments,
          schedule: normalizedSchedule,
          _assignmentsUpdatedAt: nowTs,
          _clearAssignments: false,
          _scheduleUpdatedAt: scheduleUpdatedAt,
          _updatedAt: nowTs,
        };

  try {
    const teacherSchool = (finalTeacher.schoolName || finalTeacher.registrationData?.nomeEscola || '').trim();

    // 0. Garantir exclusividade estrita em monodocência (Iniciação–4.ª) e evitar sobreposição da mesma disciplina em classes multi-docente (5.ª–12.ª)
    if (!skipSweep && normalizedAssignments.length > 0 && teacherSchool && !isPlaceholderSchoolName(teacherSchool)) {
      const incomingByPair = new Map<string, TeacherTurmaAssignment>();
      normalizedAssignments.forEach((a) => {
        const k = `${normalizeClasseName(a.gradeClass).toLowerCase()}::${normalizeTurmaName(a.turma).toLowerCase()}`;
        incomingByPair.set(k, a);
      });

      const rawDirAll = localStorage.getItem('ucore_director_teachers_v1');
      const dirAll: DirectorTeacher[] = rawDirAll ? JSON.parse(rawDirAll) : [];

      const hasTurmaOrSubjectConflict = (oa: TeacherTurmaAssignment): boolean => {
        const pairKey = `${normalizeClasseName(oa.gradeClass).toLowerCase()}::${normalizeTurmaName(oa.turma).toLowerCase()}`;
        const incomingAsg = incomingByPair.get(pairKey);
        if (!incomingAsg) return false;
        if (!allowsMultipleTeachersInTurma({ classe: oa.gradeClass })) {
          return true;
        }
        const oaShift = String(oa.shift || 'Manhã').trim().toLowerCase();
        const inShift = String(incomingAsg.shift || 'Manhã').trim().toLowerCase();
        if (oaShift !== inShift) return false;
        const inDiscs = new Set(splitCleanSubjectsList(incomingAsg.subject).map((d) => d.toLowerCase()));
        if (inDiscs.size === 0) return false;
        const oaDiscs = splitCleanSubjectsList(oa.subject).map((d) => d.toLowerCase());
        return oaDiscs.some((d) => inDiscs.has(d));
      };

      const conflictingOthers = dirAll.filter((other) => {
        if (!other || isSameCanonicalTeacher(other, finalTeacher) || isSubdirectorOrNonTeachingRole(other)) return false;
        const otherSchool = (other.schoolName || other.registrationData?.nomeEscola || '').trim();
        if (!otherSchool || !areSameCanonicalSchool({ name: otherSchool }, { name: teacherSchool })) return false;
        const otherAssigned = getEffectiveTeacherAssignments(other);
        return otherAssigned.some((oa) => hasTurmaOrSubjectConflict(oa));
      });

      conflictingOthers.forEach((other) => {
        const remaining: TeacherTurmaAssignment[] = [];
        for (const oa of getEffectiveTeacherAssignments(other)) {
          if (!hasTurmaOrSubjectConflict(oa)) {
            remaining.push(oa);
            continue;
          }
          if (allowsMultipleTeachersInTurma({ classe: oa.gradeClass })) {
            const pairKey = `${normalizeClasseName(oa.gradeClass).toLowerCase()}::${normalizeTurmaName(oa.turma).toLowerCase()}`;
            const incomingAsg = incomingByPair.get(pairKey);
            const inDiscs = new Set(
              splitCleanSubjectsList(incomingAsg?.subject).map((d) => d.toLowerCase())
            );
            const keptDiscs = splitCleanSubjectsList(oa.subject).filter(
              (d) => !inDiscs.has(d.toLowerCase())
            );
            if (keptDiscs.length > 0) {
              remaining.push({ ...oa, subject: keptDiscs.join(', ') });
            }
          }
        }
        distributeTeacherTurmas(
          remaining.length > 0
            ? {
                ...other,
                gradeClass: remaining[0].gradeClass,
                turma: remaining[0].turma,
                room: remaining[0].room,
                shift: remaining[0].shift,
                assignedTurmas: remaining,
                _skipUniquenessSweep: true,
              }
            : {
                ...other,
                gradeClass: 'Sem turma atribuída',
                turma: '---',
                room: 'A definir',
                assignedTurmas: [],
                _clearAssignments: true,
                _skipUniquenessSweep: true,
              },
          authorName
        );
      });
    }

    // 1. Preparar registrationData atualizado ANTES de persistir para nunca propagar registrationData obsoleto
    const baseReg = getRegistrationDataFromDirectorTeacher(
      finalTeacher,
      finalTeacher.schoolName,
      authorName
    );
    const uniqueTurnos = Array.from(
      new Set(
        normalizedAssignments.map((a) => {
          const sh = String(a.shift || '').trim();
          return sh === 'Tarde' ? 'Tarde' : sh === 'Noite' ? 'Noite' : 'Manhã';
        })
      )
    ) as ('Manhã' | 'Tarde' | 'Noite')[];
    const uniqueSubjects = allAssignmentsSubjectsLabel;
    const turmasSummary = normalizedAssignments
      .map(
        (a) =>
          `${a.gradeClass} - ${a.turma} (${a.room}, ${a.shift}${a.isClassRegent ? ', Regente' : ''})`
      )
      .join(' | ');

    const updatedReg: TeacherRegistrationData = normalizeTeacherRegistrationRecord({
      ...baseReg,
      nomeCompleto: finalTeacher.name,
      nomeEscola: finalTeacher.schoolName || baseReg.nomeEscola,
      escolaId: finalTeacher.schoolId || baseReg.escolaId,
      telefone: finalTeacher.phone || baseReg.telefone,
      email: finalTeacher.email || baseReg.email,
      disciplinas: isSubdirector
        ? roleProfile.areaAtuacao
        : uniqueSubjects || finalTeacher.subject || baseReg.disciplinas,
      numeroTurmas: isSubdirector ? 0 : normalizedAssignments.length,
      numeroAlunosAproximado: isSubdirector ? 0 : normalizedAssignments.length > 0 ? normalizedAssignments.length * 42 : 0,
      turnos: uniqueTurnos.length > 0 ? uniqueTurnos : ['Manhã'],
      assignedTurmas: isSubdirector ? [] : normalizedAssignments,
      schedule: normalizedSchedule,
      _assignmentsUpdatedAt: nowTs,
      _clearAssignments: isSubdirector || normalizedAssignments.length === 0,
      _scheduleUpdatedAt: scheduleUpdatedAt,
      _updatedAt: nowTs,
      primaryGradeClass: isSubdirector ? roleProfile.areaAtuacao : primaryAssignment?.gradeClass || '',
      primaryTurma: isSubdirector ? roleProfile.turmaLabel : primaryAssignment?.turma || '',
      primaryRoom: isSubdirector ? roleProfile.gabinete : primaryAssignment?.room || '',
      primaryShift: finalTeacher.shift,
      observacoes: isSubdirector
        ? roleProfile.funcoesResumo
        : normalizedAssignments.length > 0
          ? `Turmas atribuídas pela Direção: ${turmasSummary}.`
          : 'Aguardando atribuição de turma pela Direção da Escola.',
    });

    finalTeacher.registrationData = updatedReg;

    // 2. Atualizar ucore_director_teachers_v1, ucore_registered_teachers_v2, ucore_admin_teachers, ucore_registered_users e Firestore
    const rawDir = localStorage.getItem('ucore_director_teachers_v1');
    const dirList: DirectorTeacher[] = rawDir ? JSON.parse(rawDir) : [];
    const dirIdx = dirList.findIndex(
      (dt) => isSameCanonicalTeacher(dt, finalTeacher)
    );
    if (dirIdx >= 0) {
      dirList[dirIdx] = { ...dirList[dirIdx], ...finalTeacher, registrationData: updatedReg };
    } else {
      dirList.unshift(finalTeacher);
    }
    localStorage.setItem('ucore_director_teachers_v1', JSON.stringify(dirList));

    saveTeacher(updatedReg, authorName);

    // 3. Garantir e sincronizar com ucore_director_classes (Minhas Classes) para a escola do docente
    const resolvedSchoolForClasses = (finalTeacher.schoolName || updatedReg.nomeEscola || '').trim();
    getOrInitializeSchoolClasses(resolvedSchoolForClasses);

    const rawClasses = localStorage.getItem('ucore_director_classes');
    if (rawClasses) {
      const classesList: DirectorClass[] = JSON.parse(rawClasses);
      const schoolSlug = slugifySchoolKey(resolvedSchoolForClasses);
      let anyGlobalChange = false;

      // Garantir que todas as classes/turmas atribuídas ao professor existam na escola
      normalizedAssignments.forEach((asg) => {
        const existsCls = classesList.find(
          (c) =>
            doesClassBelongToSchool(c, resolvedSchoolForClasses) &&
            normalizeClasseName(c.name) === normalizeClasseName(asg.gradeClass)
        );
        if (!existsCls) {
          const newCls: DirectorClass = {
            id: `${schoolSlug}-cls-${slugifySchoolKey(asg.gradeClass)}`,
            name: normalizeClasseName(asg.gradeClass) || asg.gradeClass,
            schoolName:
              resolvedSchoolForClasses && !isPlaceholderSchoolName(resolvedSchoolForClasses) ? resolvedSchoolForClasses : undefined,
            category: asg.gradeClass.startsWith('Módulo')
              ? 'modulo'
              : asg.gradeClass.startsWith('PRAEER')
                ? 'praeer'
                : 'regular',
            period: asg.shift || 'Manhã',
            room: asg.room || 'Sala 01',
            studentCount: 0,
            teachers: [],
            turmas: [normalizeTurmaName(asg.turma)],
            turmasDetails: [
              {
                name: normalizeTurmaName(asg.turma),
                studentCount: 0,
                maxCapacity: 45,
                shift: asg.shift || 'Manhã',
                room: asg.room || 'Sala 01',
                isFull: false,
              },
            ],
          };
          classesList.unshift(newCls);
          anyGlobalChange = true;
        } else {
          const baseDetails = buildNormalizedTurmasDetails(existsCls);
          const normAsgTurma = normalizeTurmaName(asg.turma);
          if (!baseDetails.some((td) => normalizeTurmaName(td.name) === normAsgTurma)) {
            baseDetails.push({
              name: normAsgTurma,
              studentCount: 0,
              maxCapacity: 45,
              shift: asg.shift || 'Manhã',
              room: asg.room || existsCls.room || 'Sala 01',
              isFull: false,
            });
            existsCls.turmas = baseDetails.map((d) => d.name);
            existsCls.turmasDetails = baseDetails;
            anyGlobalChange = true;
          }
        }
      });

      const updatedClasses = classesList.map((cls) => {
        if (!doesClassBelongToSchool(cls, resolvedSchoolForClasses)) {
          return cls;
        }

        const normClsName = normalizeClasseName(cls.name) || cls.name;
        const matchesThisTeacherClass = normalizedAssignments.filter(
          (a) => normalizeClasseName(a.gradeClass) === normClsName
        );
        const baseDetails = buildNormalizedTurmasDetails(cls);

        const nextTurmasDetails = baseDetails.map((td) => {
          const normTdName = normalizeTurmaName(td.name);
          const matchedTurma = matchesThisTeacherClass.find(
            (a) => normalizeTurmaName(a.turma) === normTdName
          );
          if (matchedTurma) {
            return {
              ...td,
              name: normTdName,
              room: matchedTurma.room || td.room,
              shift: matchedTurma.shift || td.shift,
              responsibleTeacherId: finalTeacher.id,
              responsibleTeacherName: finalTeacher.name,
              responsibleSubject: matchedTurma.subject,
            };
          }
          // Se o professor era responsável por esta turma mas foi removido na redefinição
          if (
            td.responsibleTeacherId === finalTeacher.id ||
            norm(td.responsibleTeacherName) === norm(finalTeacher.name)
          ) {
            return {
              ...td,
              name: normTdName,
              responsibleTeacherId: undefined,
              responsibleTeacherName: undefined,
              responsibleSubject: undefined,
            };
          }
          return { ...td, name: normTdName };
        });

        const teacherSet = new Set(
          (cls.teachers || []).filter((tName) => norm(tName) !== norm(finalTeacher.name))
        );
        if (matchesThisTeacherClass.length > 0) {
          teacherSet.add(finalTeacher.name);
        }
        nextTurmasDetails.forEach((td) => {
          if (td.responsibleTeacherName) {
            teacherSet.add(td.responsibleTeacherName);
          }
        });

        const nextTeachers = Array.from(teacherSet);
        const prevSorted = [...(cls.teachers || [])].sort().join('|');
        const nextSorted = [...nextTeachers].sort().join('|');
        const detailsChanged =
          JSON.stringify(cls.turmasDetails || []) !== JSON.stringify(nextTurmasDetails);
        const clsChanged = detailsChanged || prevSorted !== nextSorted;

        const updatedCls: DirectorClass = {
          ...cls,
          name: normClsName,
          teachers: nextTeachers,
          turmas: nextTurmasDetails.map((d) => d.name),
          turmasDetails: nextTurmasDetails,
        };
        if (clsChanged) {
          anyGlobalChange = true;
          saveClassToFirestore(updatedCls).catch((err) =>
            console.error('[teacherStorage] Erro ao atualizar classe no Supabase:', err)
          );
        }
        return updatedCls;
      });

      if (anyGlobalChange) {
        localStorage.setItem('ucore_director_classes', JSON.stringify(updatedClasses));
        localStorage.setItem('sigre_director_classes', JSON.stringify(updatedClasses));
        if (isExpressApiAvailable()) {
          fetch('/api/network/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ classes: updatedClasses }),
          }).catch(() => {});
        }
      }
    }

    localStorage.setItem('ucore_teachers_sync_ping', String(Date.now()));
    window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  } catch (err) {
    console.warn('Erro ao distribuir turmas do professor:', err);
  }

  return finalTeacher;
}

/**
 * Redefine diretamente qual professor é responsável por uma determinada Classe + Turma
 * (usado na Matriz de Distribuição de Turmas e em Minhas Classes).
 * Se `newTeacherId` for vazio, desvincula o professor atual deixando a turma livre.
 */
export function assignResponsibleTeacherToClassTurma(params: {
  gradeClass: string;
  turma: string;
  room: string;
  shift: 'Manhã' | 'Tarde' | 'Integral';
  subject?: string;
  newTeacherId: string;
  allSchoolTeachers: DirectorTeacher[];
  authorName?: string;
}): DirectorTeacher[] {
  const {
    gradeClass,
    turma,
    room,
    shift,
    subject,
    newTeacherId,
    allSchoolTeachers,
    authorName = 'Diretor de Escola',
  } = params;

  const targetTeacher = newTeacherId
    ? allSchoolTeachers.find(
        (t) =>
          t.id === newTeacherId ||
          stripTeacherIdPrefix(t.id) === stripTeacherIdPrefix(newTeacherId)
      )
    : undefined;
  if (newTeacherId && (!targetTeacher || isSubdirectorOrNonTeachingRole(targetTeacher))) {
    return allSchoolTeachers;
  }

  const normTargetClasse = normalizeClasseName(gradeClass) || gradeClass.trim();
  const normTargetTurma = normalizeTurmaName(turma);

  const isSameTurma = (aGrade?: string, aTurma?: string) =>
    normalizeClasseName(aGrade || '') === normTargetClasse &&
    normalizeTurmaName(aTurma || '') === normTargetTurma;

  const updatedById = new Map<string, DirectorTeacher>();

  // 1. Em monodocência (Iniciação–4.ª), remover esta turma de qualquer OUTRO professor que a detinha
  const isTargetMultiTeacher = allowsMultipleTeachersInTurma({ classe: normTargetClasse });
  for (const teacher of allSchoolTeachers) {
    if (targetTeacher && isSameCanonicalTeacher(teacher, targetTeacher)) continue;

    if (isSubdirectorOrNonTeachingRole(teacher)) {
      updatedById.set(teacher.id, teacher);
      continue;
    }

    const currentAssignments = getEffectiveTeacherAssignments(teacher);
    const hadThisTurma = !isTargetMultiTeacher && currentAssignments.some((a) => isSameTurma(a.gradeClass, a.turma));
    if (hadThisTurma) {
      const filtered = currentAssignments.filter((a) => !isSameTurma(a.gradeClass, a.turma));
      const savedPrev = distributeTeacherTurmas(
        filtered.length > 0
          ? {
              ...teacher,
              gradeClass: filtered[0].gradeClass,
              turma: filtered[0].turma,
              room: filtered[0].room,
              shift: filtered[0].shift,
              assignedTurmas: filtered,
              _skipUniquenessSweep: true,
            }
          : {
              ...teacher,
              gradeClass: 'Sem turma atribuída',
              turma: '---',
              room: 'A definir',
              assignedTurmas: [],
              _clearAssignments: true,
              _skipUniquenessSweep: true,
            },
        authorName
      );
      updatedById.set(teacher.id, savedPrev);
    } else {
      updatedById.set(teacher.id, teacher);
    }
  }

  // 2. Se foi escolhido um novo professor, atribuir-lhe esta Classe + Turma (preservando disciplinas já atribuídas nessa turma)
  if (targetTeacher) {
    const targetCurrentAssignments = [...getEffectiveTeacherAssignments(targetTeacher)];

    const existingIdx = targetCurrentAssignments.findIndex((a) =>
      isSameTurma(a.gradeClass, a.turma)
    );
    const existingEntry = existingIdx >= 0 ? targetCurrentAssignments[existingIdx] : undefined;
    const newAssignment: TeacherTurmaAssignment = {
      id: existingEntry ? existingEntry.id : `asg-${targetTeacher.id}-${Date.now()}`,
      gradeClass: normTargetClasse,
      turma: normTargetTurma,
      room: room || (targetTeacher.room && !isUnassignedTurmaValue(targetTeacher.room) ? targetTeacher.room : 'Sala 01'),
      shift: shift || targetTeacher.shift || 'Manhã',
      subject:
        existingEntry?.subject ||
        subject ||
        targetTeacher.subject ||
        'Regente (Todas as Disciplinas)',
      isClassRegent: existingEntry?.isClassRegent ?? true,
    };

    if (existingIdx >= 0) {
      targetCurrentAssignments[existingIdx] = newAssignment;
    } else {
      targetCurrentAssignments.unshift(newAssignment);
    }

    const savedTarget = distributeTeacherTurmas(
      {
        ...targetTeacher,
        gradeClass: targetCurrentAssignments[0].gradeClass,
        turma: targetCurrentAssignments[0].turma,
        room: targetCurrentAssignments[0].room,
        shift: targetCurrentAssignments[0].shift,
        assignedTurmas: targetCurrentAssignments,
      },
      authorName
    );
    updatedById.set(targetTeacher.id, savedTarget);
  }

  return allSchoolTeachers.map((t) => updatedById.get(t.id) || t);
}

export interface MergeDuplicateTeacherResult {
  master: TeacherRegistrationData;
  removedIds: string[];
}

function dedupeTurmaAssignments(list: TeacherTurmaAssignment[]): TeacherTurmaAssignment[] {
  const seen = new Set<string>();
  const out: TeacherTurmaAssignment[] = [];
  for (const item of list) {
    if (!item) continue;
    const key = [
      normalizeClasseName(item.gradeClass || ''),
      normalizeTurmaName(item.turma || ''),
      String(item.room || '').trim().toLowerCase(),
      String(item.shift || '').trim().toLowerCase(),
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Unifica de forma segura um grupo de registos duplicados do mesmo docente.
 * - Mantém o ID do registo principal (escolhido pelo utilizador ou o mais completo).
 * - Preserva ligação de conta (`userId`/`hasAccount`), histórico de auditoria e todas as turmas atribuídas.
 * - Remove APENAS os IDs secundários exactos (nunca apaga por nome/BI/e-mail) e actualiza as referências nas turmas.
 */
export function mergeDuplicateTeacherGroup(
  records: Array<TeacherRegistrationData | DirectorTeacher | AdminTeacher>,
  preferredMasterId?: string,
  actorName: string = 'Direcção'
): MergeDuplicateTeacherResult | null {
  if (!Array.isArray(records) || records.length < 2) return null;

  const normalizedGroup: TeacherRegistrationData[] = records.map((raw: any) => {
    if (raw && typeof raw.nomeCompleto === 'string' && raw.nomeCompleto.trim()) {
      return normalizeTeacherRegistrationRecord(raw);
    }
    return normalizeTeacherRegistrationRecord(getRegistrationDataFromDirectorTeacher(raw));
  });

  let masterIdx = preferredMasterId
    ? normalizedGroup.findIndex((r, i) => r.id === preferredMasterId || (records[i] as any)?.id === preferredMasterId)
    : -1;

  if (masterIdx < 0) {
    masterIdx = 0;
    let bestScore = -1;
    normalizedGroup.forEach((rec, idx) => {
      const comp = computeTeacherProfileCompleteness(rec);
      const acctBonus = hasLinkedLoginAccount(rec) ? 0.5 : 0;
      const score = comp.filledCount + acctBonus;
      if (score > bestScore) {
        bestScore = score;
        masterIdx = idx;
      }
    });
  }

  const masterBase = normalizedGroup[masterIdx];
  const secondaryRawIds = new Set<string>();
  const allTurmas: TeacherTurmaAssignment[] = [...getEffectiveTeacherAssignments(masterBase)];
  let merged: any = { ...masterBase };

  normalizedGroup.forEach((sec, idx) => {
    if (idx === masterIdx) return;
    const rawId = String((records[idx] as any)?.id || '').trim();
    if (sec.id && sec.id !== masterBase.id) secondaryRawIds.add(sec.id);
    if (rawId && rawId !== masterBase.id) secondaryRawIds.add(rawId);

    allTurmas.push(...getEffectiveTeacherAssignments(sec));
    const secHasAccount = hasLinkedLoginAccount(sec);
    const mergedHasAccount = hasLinkedLoginAccount(merged);

    merged = mergeTeacherRecords(merged, sec, {
      mode: secHasAccount && !mergedHasAccount ? 'account_link' : 'director_update',
      preserveAssignedTurmas: true,
    });
  });

  const combinedTurmas = dedupeTurmaAssignments(allTurmas);
  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 16);
  const removedIds = Array.from(secondaryRawIds).filter((id) => id && id !== merged.id);

  const auditLog: TeacherAuditLog = {
    id: `log-merge-${Date.now()}`,
    data: nowStr,
    autor: actorName,
    acao: 'Atualização',
    detalhes: `Fusão de duplicados: unificados ${removedIds.length} registo(s) duplicado(s) nesta ficha principal.`,
  };

  merged.assignedTurmas = combinedTurmas;
  merged._clearAssignments = combinedTurmas.length === 0;
  merged._assignmentsUpdatedAt = Date.now();
  merged.historicoAlteracoes = [
    auditLog,
    ...(Array.isArray(merged.historicoAlteracoes) ? merged.historicoAlteracoes : []),
  ];

  // 1) Remover APENAS os IDs secundários exactos dos 3 repositórios locais (nunca por nome/BI/e-mail!)
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && removedIds.length > 0) {
    const removeSet = new Set(removedIds);
    const stripById = (storageKey: string) => {
      try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;
        const filtered = parsed.filter((item: any) => !removeSet.has(String(item?.id || '').trim()));
        if (filtered.length !== parsed.length) {
          localStorage.setItem(storageKey, JSON.stringify(filtered));
        }
      } catch {}
    };

    stripById(STORAGE_KEY_TEACHERS);
    stripById('ucore_admin_teachers');
    stripById('ucore_director_teachers_v1');

    // 2) Re-apontar referências de regência em turmas para o ID principal
    try {
      const rawClasses = localStorage.getItem('ucore_director_classes');
      if (rawClasses) {
        const classesList: DirectorClass[] = JSON.parse(rawClasses);
        if (Array.isArray(classesList)) {
          let changed = false;
          const updatedClasses = classesList.map((cls) => ({
            ...cls,
            turmasDetails: (cls.turmasDetails || []).map((td) => {
              if (td.responsibleTeacherId && removeSet.has(String(td.responsibleTeacherId).trim())) {
                changed = true;
                return {
                  ...td,
                  responsibleTeacherId: merged.id,
                  responsibleTeacherName: merged.nomeCompleto || td.responsibleTeacherName,
                };
              }
              return td;
            }),
          }));
          if (changed) {
            localStorage.setItem('ucore_director_classes', JSON.stringify(updatedClasses));
          }
        }
      }
    } catch {}

    // 3) Eliminar apenas os IDs secundários na nuvem (assíncrono)
    removedIds.forEach((secId) => {
      deleteTeacherFromFirestore(secId).catch((err) =>
        console.error('[teacherStorage] Erro ao remover duplicado na nuvem:', err)
      );
    });
  }

  // 4) Gravar ficha principal unificada nos 3 repositórios, Supabase e servidor
  saveTeacher(merged as TeacherRegistrationData, actorName);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  }

  return { master: merged as TeacherRegistrationData, removedIds };
}



