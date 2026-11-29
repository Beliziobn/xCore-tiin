import type {
  AdminSchool,
  AdminTeacher,
  DirectorClass,
  DirectorTeacher,
  TeacherRegistrationData,
  TeacherTurmaAssignment,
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
import {
  saveTeacherToFirestore,
  deleteTeacherFromFirestore,
  clearAllTeachersFromFirestore,
  saveClassToFirestore,
  deleteApplicationFromFirestore,
  isBannedSchoolOrEntity,
  isEntityTombstoned,
} from './firestoreSync';
import { purgeDeletedAccountCredentials } from './authApprovalStorage';
import { CANONICAL_TEACHERS } from '../data/canonicalNetworkSeed';
import { doesTeacherBelongToSchool, resolveCanonicalSchool } from './schoolMatcher';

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
    nome: 'Ensino Primário (1.ª a 6.ª classe)',
    tipoDetalhe: 'classe',
    opcoesDetalhe: ['1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe', '5ª Classe', '6ª Classe'],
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
  const base = raw?.registrationData && typeof raw.registrationData === 'object'
    ? { ...raw, ...raw.registrationData }
    : { ...(raw || {}) };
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

  return {
    ...base,
    id: String(base.id || `prof-${nomeCompleto.toLowerCase().replace(/\s+/g, '-')}`),
    nomeCompleto,
    biNif: String(base.biNif || base.bi || base.biNumber || ''),
    sexo: base.sexo === 'Feminino' || base.gender === 'F' ? 'Feminino' : base.sexo === 'Outro' ? 'Outro' : 'Masculino',
    dataNascimento,
    faixaEtaria: base.faixaEtaria || calculateFaixaEtaria(dataNascimento),
    telefone: String(base.telefone || base.phone || '+244 923 000 000'),
    email: String(base.email || ''),
    morada: String(base.morada || 'Quêssua Sede'),
    provinciaResidencia: String(base.provinciaResidencia || 'Malanje'),
    municipioResidencia: String(base.municipioResidencia || 'Quêssua'),
    escolaId: base.escolaId || base.schoolId,
    naturezaEscola: (base.naturezaEscola || 'Pública') as TeacherNaturezaEscola,
    nomeEscola: String(base.nomeEscola || base.schoolName || ''),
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
    numeroTurmas: roleProfile.isNonTeaching
      ? 0
      : typeof base.numeroTurmas === 'number'
        ? base.numeroTurmas
        : 1,
    numeroAlunosAproximado: roleProfile.isNonTeaching
      ? 0
      : typeof base.numeroAlunosAproximado === 'number'
        ? base.numeroAlunosAproximado
        : 40,
    assignedTurmas: roleProfile.isNonTeaching
      ? []
      : Array.isArray(base.assignedTurmas)
        ? base.assignedTurmas
        : undefined,
    primaryGradeClass: roleProfile.isNonTeaching
      ? roleProfile.areaAtuacao
      : base.primaryGradeClass,
    primaryRoom: roleProfile.isNonTeaching
      ? roleProfile.gabinete
      : base.primaryRoom,
    primaryTurma: roleProfile.isNonTeaching
      ? roleProfile.turmaLabel
      : base.primaryTurma,
    turnos,
    historicoAlteracoes: Array.isArray(base.historicoAlteracoes) ? base.historicoAlteracoes : [],
    criadoEm: String(base.criadoEm || new Date().toISOString()),
    atualizadoEm: String(base.atualizadoEm || new Date().toISOString()),
  };
}

// Initial Seed Data with rich profiles from canonical network baseline
export const initialTeachersList: TeacherRegistrationData[] = (CANONICAL_TEACHERS as any[])
  .filter((t: any) => t && (t.nomeCompleto || t.name || t.registrationData?.nomeCompleto))
  .map((t: any) => normalizeTeacherRegistrationRecord(t));

// LocalStorage Management
export function getStoredTeachers(): TeacherRegistrationData[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return initialTeachersList;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TEACHERS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify(initialTeachersList));
      return initialTeachersList;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const filtered = parsed
        .filter(
          (t: any) =>
            t &&
            (t.nomeCompleto || t.name || t.registrationData?.nomeCompleto) &&
            !isBannedSchoolOrEntity(t) &&
            !isEntityTombstoned('teachers', t.id)
        )
        .map((t: any) => normalizeTeacherRegistrationRecord(t));
      if (filtered.length > 0) {
        const hadStaleSubdirectorTurma = parsed.some(
          (p: any) =>
            isSubdirectorOrNonTeachingRole(p) &&
            (p.numeroTurmas > 0 || p.turma === 'Turma A' || p.primaryTurma === 'Turma A' || p.room === 'Sala 01')
        );
        if (filtered.length !== parsed.length || hadStaleSubdirectorTurma) {
          localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify(filtered));
        }
        return filtered;
      }
    }
    localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify(initialTeachersList));
    return initialTeachersList;
  } catch {
    return initialTeachersList;
  }
}

export function saveTeacher(
  rawTeacher: TeacherRegistrationData,
  authorName: string = 'Administrador'
): TeacherRegistrationData[] {
  let teacher: TeacherRegistrationData = { ...rawTeacher };
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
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
  const existingIndex = current.findIndex((t) => t.id === teacher.id);
  const now = new Date().toISOString().replace('T', ' ').substring(0, 16);

  let updatedList: TeacherRegistrationData[];

  if (existingIndex >= 0) {
    const existing = current[existingIndex];
    const newLog: TeacherAuditLog = {
      id: `log-${Date.now()}`,
      data: now,
      autor: authorName,
      acao: 'Atualização',
      detalhes: 'Dados cadastrais e habilitações atualizados no sistema Sigre.',
    };

    const updatedTeacher: TeacherRegistrationData = {
      ...teacher,
      faixaEtaria: calculateFaixaEtaria(teacher.dataNascimento),
      classificacaoPedagogica: computeClassificacaoPedagogica(
        teacher.temFormacaoPedagogica,
        teacher.temMagisterioCompleto,
        teacher.temImneCompleto,
        teacher.temOutraFormacaoPedagogica
      ),
      historicoAlteracoes: [newLog, ...(existing.historicoAlteracoes || [])],
      atualizadoEm: new Date().toISOString(),
    };

    updatedList = [...current];
    updatedList[existingIndex] = updatedTeacher;
  } else {
    const newLog: TeacherAuditLog = {
      id: `log-${Date.now()}`,
      data: now,
      autor: authorName,
      acao: 'Criação',
      detalhes: 'Homologação e registro cadastral inicial do docente.',
    };

    const newTeacher: TeacherRegistrationData = {
      ...teacher,
      faixaEtaria: calculateFaixaEtaria(teacher.dataNascimento),
      classificacaoPedagogica: computeClassificacaoPedagogica(
        teacher.temFormacaoPedagogica,
        teacher.temMagisterioCompleto,
        teacher.temImneCompleto,
        teacher.temOutraFormacaoPedagogica
      ),
      historicoAlteracoes: [newLog],
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
    };

    updatedList = [newTeacher, ...current];
  }

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_TEACHERS, JSON.stringify(updatedList));

      const savedRecord = updatedList.find((t) => t.id === teacher.id) || updatedList[0];

      // 1) Sincronizar com ucore_admin_teachers
      const rawAdminTeachers = localStorage.getItem('ucore_admin_teachers');
      const adminTeachers: AdminTeacher[] = rawAdminTeachers ? JSON.parse(rawAdminTeachers) : [];
      const existingAdminIdx = adminTeachers.findIndex(
        (at) =>
          at.id === savedRecord.id ||
          at.name.trim().toLowerCase() === savedRecord.nomeCompleto.trim().toLowerCase()
      );
      const prevAdmin = existingAdminIdx >= 0 ? adminTeachers[existingAdminIdx] : undefined;

      // 2) Ler ucore_director_teachers_v1 para preservar turmas distribuídas pelo Diretor
      const rawDirTeachers = localStorage.getItem('ucore_director_teachers_v1');
      const dirTeachers: DirectorTeacher[] = rawDirTeachers ? JSON.parse(rawDirTeachers) : [];
      const existingDirIdx = dirTeachers.findIndex(
        (dt) =>
          dt.id === savedRecord.id ||
          dt.name.trim().toLowerCase() === savedRecord.nomeCompleto.trim().toLowerCase()
      );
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
        : savedRecord.assignedTurmas ||
          prevDir?.assignedTurmas ||
          prevAdmin?.assignedTurmas ||
          [];
      const firstAssigned = assignedTurmas[0];

      const resolvedGradeClass = roleProfile.isNonTeaching
        ? roleProfile.areaAtuacao
        : savedRecord.primaryGradeClass ||
          firstAssigned?.gradeClass ||
          prevDir?.gradeClass ||
          prevAdmin?.gradeClass ||
          savedRecord.niveisLecciona?.[0]?.nome ||
          'Ensino Primário';
      const resolvedRoom = roleProfile.isNonTeaching
        ? roleProfile.gabinete
        : savedRecord.primaryRoom ||
          firstAssigned?.room ||
          prevDir?.room ||
          prevAdmin?.room ||
          'Sala 01';
      const resolvedTurma = roleProfile.isNonTeaching
        ? roleProfile.turmaLabel
        : savedRecord.primaryTurma ||
          firstAssigned?.turma ||
          prevDir?.turma ||
          prevAdmin?.turma ||
          'Turma A';
      const resolvedShift: 'Manhã' | 'Tarde' | 'Integral' =
        savedRecord.primaryShift ||
        firstAssigned?.shift ||
        prevDir?.shift ||
        (savedRecord.turnos?.[0] === 'Tarde' ? 'Tarde' : 'Manhã');

      const adminEntry: AdminTeacher = {
        id: savedRecord.id,
        name: savedRecord.nomeCompleto,
        phone: savedRecord.telefone || '+244 923 000 000',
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
        gender: savedRecord.sexo === 'Feminino' ? 'F' : 'M',
        qualification: savedRecord.nivelAcademico,
        assignedTurmas: assignedTurmas.length > 0 ? assignedTurmas : undefined,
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

      const dirEntry: DirectorTeacher = {
        id: savedRecord.id,
        name: savedRecord.nomeCompleto,
        schoolName: savedRecord.nomeEscola,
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
        phone: savedRecord.telefone,
        email: savedRecord.email,
        assignedTurmas: assignedTurmas.length > 0 ? assignedTurmas : undefined,
        registrationData: savedRecord,
        schedule: roleProfile.isNonTeaching
          ? [
              {
                day: 'Segunda a Sexta',
                period: '07h30 - 15h30',
                subject: roleProfile.areaAtuacao,
                room: resolvedRoom,
              },
            ]
          : prevDir?.schedule || [
              {
                day: 'Segunda',
                period: resolvedShift === 'Tarde' ? '13h00 - 17h15' : '07h30 - 12h00',
                subject: savedRecord.disciplinas || 'Língua Portuguesa & Matemática',
                room: resolvedRoom,
              },
            ],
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

      // 3) Persist immediately to Firebase Firestore and backend network store
      saveTeacherToFirestore(savedRecord).catch(() => {});
      fetch('/api/network/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teachers: adminTeachers }),
      }).catch(() => {});

      window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    } catch (e) {
      console.error('Failed to persist teachers to localStorage', e);
    }
  }

  return updatedList;
}

export function checkDuplicateTeacherBI(
  biNif: string,
  excludeId?: string
): { isDuplicate: boolean; existingName?: string; existingRole?: string } {
  const normBi = (biNif || '').trim().toUpperCase();
  if (!normBi || normBi.length < 5) return { isDuplicate: false };

  const currentTeachers = getStoredTeachers();
  for (const t of currentTeachers) {
    if (excludeId && t.id === excludeId) continue;
    if ((t.biNif || '').trim().toUpperCase() === normBi) {
      return {
        isDuplicate: true,
        existingName: t.nomeCompleto,
        existingRole: `Professor(a) (${t.nomeEscola || 'Quadro Docente'})`,
      };
    }
  }

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      // Check ucore_director_teachers_v1
      const rawDir = localStorage.getItem('ucore_director_teachers_v1');
      if (rawDir) {
        const dirList = JSON.parse(rawDir);
        if (Array.isArray(dirList)) {
          for (const dt of dirList) {
            if (excludeId && dt.id === excludeId) continue;
            const dtBi = (dt.bi || dt.registrationData?.biNif || '').trim().toUpperCase();
            if (dtBi && dtBi === normBi) {
              return {
                isDuplicate: true,
                existingName: dt.name,
                existingRole: `Professor(a) (${dt.schoolName || 'Quadro da Escola'})`,
              };
            }
          }
        }
      }

      // Check ucore_admin_teachers
      const rawAdmin = localStorage.getItem('ucore_admin_teachers');
      if (rawAdmin) {
        const adminList = JSON.parse(rawAdmin);
        if (Array.isArray(adminList)) {
          for (const at of adminList) {
            if (excludeId && at.id === excludeId) continue;
            const atBi = (at.registrationData?.biNif || '').trim().toUpperCase();
            if (atBi && atBi === normBi) {
              return {
                isDuplicate: true,
                existingName: at.name,
                existingRole: `Professor(a) (${at.schoolName || 'Rede Municipal'})`,
              };
            }
          }
        }
      }

      // Check ucore_pending_applications
      const rawApps = localStorage.getItem('ucore_pending_applications');
      if (rawApps) {
        const appsList = JSON.parse(rawApps);
        if (Array.isArray(appsList)) {
          for (const app of appsList) {
            if (!app || app.status === 'rejeitado') continue;
            if (excludeId && (app.id === excludeId || app.userId === excludeId)) continue;
            const appBi = (app.biNumber || '').trim().toUpperCase();
            if (appBi && appBi === normBi) {
              return {
                isDuplicate: true,
                existingName: app.fullName,
                existingRole: app.roleRequested || 'Conta Registada',
              };
            }
          }
        }
      }

      // Check ucore_registered_directors_v2
      const rawDirectors = localStorage.getItem('ucore_registered_directors_v2');
      if (rawDirectors) {
        const dirDossiers = JSON.parse(rawDirectors);
        if (Array.isArray(dirDossiers)) {
          for (const d of dirDossiers) {
            if (excludeId && d.id === excludeId) continue;
            if ((d.biNif || '').trim().toUpperCase() === normBi) {
              return {
                isDuplicate: true,
                existingName: d.nomeCompleto,
                existingRole: `Director(a) (${d.nomeEscola || 'Direcção Escolar'})`,
              };
            }
          }
        }
      }
    } catch {
      // ignore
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
        deleteApplicationFromFirestore(appId).catch(() => {});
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

      // Remover do Firestore e sincronizar servidor em tempo real pelo ID canónico
      deleteTeacherFromFirestore(id).catch(() => {});
      if (removed?.id && removed.id !== id) {
        deleteTeacherFromFirestore(removed.id).catch(() => {});
      }
      fetch('/api/network/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teachers: filteredAdmin }),
      }).catch(() => {});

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
      clearAllTeachersFromFirestore().catch(() => {});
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

export function getSchoolTeacherQuotaStatus(
  school: AdminSchool,
  overrideAdminTeachers?: AdminTeacher[]
): SchoolTeacherQuotaStatus {
  const allDetailed = getStoredTeachers();
  const normSchoolName = (school.name || '').trim().toLowerCase();
  const normCodigoSige = (school.codigoSIGE || school.registrationData?.codigoSIGE || '').trim().toLowerCase();

  // Também verificar ucore_admin_teachers caso haja docentes registados apenas lá
  let adminList: AdminTeacher[] = Array.isArray(overrideAdminTeachers) ? overrideAdminTeachers : [];
  if (adminList.length === 0 && typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem('ucore_admin_teachers');
      if (raw) adminList = JSON.parse(raw);
    } catch {
      // ignore
    }
  }

  const unifiedMap = new Map<string, TeacherRegistrationData>();
  allDetailed.forEach((t) => {
    unifiedMap.set(t.id, t);
  });
  adminList.forEach((at) => {
    if (!at || (!at.name && !(at as any).nomeCompleto)) return;
    const atName = String(at.name || (at as any).nomeCompleto || '').trim().toLowerCase();
    const alreadyByName = Array.from(unifiedMap.values()).some(
      (t) => (t.nomeCompleto || '').trim().toLowerCase() === atName
    );
    if (!unifiedMap.has(at.id) && !alreadyByName) {
      if (at.registrationData) {
        unifiedMap.set(at.id, normalizeTeacherRegistrationRecord(at.registrationData));
      } else {
        unifiedMap.set(
          at.id,
          getRegistrationDataFromDirectorTeacher(
            {
              id: at.id,
              name: at.name,
              schoolName: at.schoolName,
              gradeClass: at.gradeClass,
              room: at.room,
              turma: at.turma,
              subject: at.subject,
              phone: at.phone,
            },
            at.schoolName
          )
        );
      }
    }
  });

  let allSchools: AdminSchool[] = [school];
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const rawSc = localStorage.getItem('ucore_admin_schools');
      if (rawSc) {
        const parsedSc = JSON.parse(rawSc);
        if (Array.isArray(parsedSc) && parsedSc.length > 0) {
          allSchools = parsedSc;
        }
      }
    } catch {}
  }

  const matchedTeachers = Array.from(unifiedMap.values()).filter((t) =>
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
  const found = stored.find(
    (t) => t.id === dt.id || t.nomeCompleto.toLowerCase() === dt.name.toLowerCase()
  );
  if (found) {
    return found;
  }

  const shiftToTurno = dt.shift === 'Integral' ? 'Manhã' : (dt.shift || 'Manhã');
  const roleProfile = getSubdirectorRoleProfile(dt);

  return {
    id: dt.id,
    nomeCompleto: dt.name,
    biNif: '004928172ME041',
    sexo: 'Masculino',
    dataNascimento: '1988-05-14',
    faixaEtaria: '35-39',
    telefone: dt.phone || '+244 923 000 000',
    email: dt.email || `${dt.name.toLowerCase().replace(/\s+/g, '.')}@ucore.edu.ao`,
    morada: 'Bairro Central',
    provinciaResidencia: 'Malanje',
    municipioResidencia: 'Quêssua',
    naturezaEscola: 'Pública',
    nomeEscola: dt.schoolName || defaultSchoolName,
    codigoEscola: 'EMC-042',
    provinciaEscola: 'Malanje',
    municipioEscola: 'Quêssua',
    tipoInstituicao: 'Escola com classe de Iniciação',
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

/**
 * Sincroniza a distribuição/redefinição de turmas de um professor com todas as coleções:
 * - ucore_director_teachers_v1
 * - ucore_registered_teachers_v2
 * - ucore_admin_teachers
 * - ucore_director_classes (lista de professores da classe + responsável em turmasDetails)
 * - Firestore (teachers & classes)
 */
export function distributeTeacherTurmas(
  updatedTeacher: DirectorTeacher,
  authorName: string = 'Diretor de Escola'
): DirectorTeacher {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return updatedTeacher;
  }

  const norm = (s?: string) => (s || '').trim().toLowerCase();
  const roleProfile = getSubdirectorRoleProfile(updatedTeacher);
  const isSubdirector = roleProfile.isNonTeaching;

  // Subdirectores de escola não podem ter turmas atribuídas
  const normalizedAssignments: TeacherTurmaAssignment[] = isSubdirector
    ? []
    : Array.isArray(updatedTeacher.assignedTurmas) && updatedTeacher.assignedTurmas.length > 0
      ? updatedTeacher.assignedTurmas
      : [
          {
            id: `asg-${updatedTeacher.id}-primary`,
            gradeClass: updatedTeacher.gradeClass || '4ª Classe',
            turma: updatedTeacher.turma || 'Turma A',
            room: updatedTeacher.room || 'Sala 01',
            shift: updatedTeacher.shift || 'Manhã',
            subject: updatedTeacher.subject || 'Regente (Todas as Disciplinas)',
            isClassRegent: true,
          },
        ];

  const primaryAssignment = normalizedAssignments[0];
  const finalTeacher: DirectorTeacher = isSubdirector
    ? {
        ...updatedTeacher,
        gradeClass: roleProfile.areaAtuacao,
        turma: roleProfile.turmaLabel,
        room: roleProfile.gabinete,
        shift: updatedTeacher.shift || 'Manhã',
        subject: roleProfile.cargoLabel,
        assignedTurmas: [],
      }
    : {
        ...updatedTeacher,
        gradeClass: primaryAssignment.gradeClass || updatedTeacher.gradeClass,
        turma: primaryAssignment.turma || updatedTeacher.turma,
        room: primaryAssignment.room || updatedTeacher.room,
        shift: primaryAssignment.shift || updatedTeacher.shift,
        subject: updatedTeacher.subject || primaryAssignment.subject,
        assignedTurmas: normalizedAssignments,
      };

  try {
    // 1. Atualizar ucore_director_teachers_v1
    const rawDir = localStorage.getItem('ucore_director_teachers_v1');
    const dirList: DirectorTeacher[] = rawDir ? JSON.parse(rawDir) : [];
    const dirIdx = dirList.findIndex(
      (dt) => dt.id === finalTeacher.id || norm(dt.name) === norm(finalTeacher.name)
    );
    if (dirIdx >= 0) {
      dirList[dirIdx] = { ...dirList[dirIdx], ...finalTeacher };
    } else {
      dirList.unshift(finalTeacher);
    }
    localStorage.setItem('ucore_director_teachers_v1', JSON.stringify(dirList));

    // 2. Atualizar ucore_registered_teachers_v2 via saveTeacher
    const baseReg = getRegistrationDataFromDirectorTeacher(
      finalTeacher,
      finalTeacher.schoolName,
      authorName
    );
    const uniqueTurnos = Array.from(
      new Set(
        normalizedAssignments.map((a) => (a.shift === 'Tarde' ? 'Tarde' : 'Manhã'))
      )
    ) as ('Manhã' | 'Tarde' | 'Noite')[];
    const uniqueSubjects = Array.from(
      new Set(normalizedAssignments.map((a) => a.subject).filter(Boolean))
    ).join(', ');
    const turmasSummary = normalizedAssignments
      .map(
        (a) =>
          `${a.gradeClass} - ${a.turma} (${a.room}, ${a.shift}${a.isClassRegent ? ', Regente' : ''})`
      )
      .join(' | ');

    const updatedReg: TeacherRegistrationData = {
      ...baseReg,
      nomeCompleto: finalTeacher.name,
      nomeEscola: finalTeacher.schoolName || baseReg.nomeEscola,
      telefone: finalTeacher.phone || baseReg.telefone,
      email: finalTeacher.email || baseReg.email,
      disciplinas: isSubdirector
        ? roleProfile.areaAtuacao
        : uniqueSubjects || finalTeacher.subject || baseReg.disciplinas,
      numeroTurmas: isSubdirector ? 0 : normalizedAssignments.length,
      numeroAlunosAproximado: isSubdirector ? 0 : normalizedAssignments.length * 42,
      turnos: uniqueTurnos.length > 0 ? uniqueTurnos : ['Manhã'],
      assignedTurmas: isSubdirector ? [] : normalizedAssignments,
      primaryGradeClass: finalTeacher.gradeClass,
      primaryTurma: finalTeacher.turma,
      primaryRoom: finalTeacher.room,
      primaryShift: finalTeacher.shift,
      observacoes: isSubdirector
        ? roleProfile.funcoesResumo
        : `Turmas atribuídas pelo Diretor: ${turmasSummary}.`,
    };

    saveTeacher(updatedReg, authorName);

    // 3. Sincronizar com ucore_director_classes (Minhas Classes)
    const rawClasses = localStorage.getItem('ucore_director_classes');
    if (rawClasses) {
      const classesList: DirectorClass[] = JSON.parse(rawClasses);
      let classesChanged = false;

      const updatedClasses = classesList.map((cls) => {
        const matchesThisTeacherClass = normalizedAssignments.filter(
          (a) => norm(a.gradeClass) === norm(cls.name)
        );
        const teacherSet = new Set(
          (cls.teachers || []).filter((tName) => norm(tName) !== norm(finalTeacher.name))
        );
        if (matchesThisTeacherClass.length > 0) {
          teacherSet.add(finalTeacher.name);
        }

        const nextTurmasDetails = (cls.turmasDetails || []).map((td) => {
          const matchedTurma = matchesThisTeacherClass.find(
            (a) => norm(a.turma) === norm(td.name)
          );
          if (matchedTurma) {
            classesChanged = true;
            return {
              ...td,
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
            classesChanged = true;
            return {
              ...td,
              responsibleTeacherId: undefined,
              responsibleTeacherName: undefined,
              responsibleSubject: undefined,
            };
          }
          return td;
        });

        const nextTeachers = Array.from(teacherSet);
        if (nextTeachers.length !== (cls.teachers || []).length) {
          classesChanged = true;
        }

        const updatedCls: DirectorClass = {
          ...cls,
          teachers: nextTeachers,
          turmasDetails: nextTurmasDetails,
        };
        if (classesChanged) {
          saveClassToFirestore(updatedCls).catch(() => {});
        }
        return updatedCls;
      });

      if (classesChanged) {
        localStorage.setItem('ucore_director_classes', JSON.stringify(updatedClasses));
      }
    }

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

  const norm = (s?: string) => (s || '').trim().toLowerCase();
  const updatedList: DirectorTeacher[] = [];

  for (const teacher of allSchoolTeachers) {
    if (teacher.id === newTeacherId && isSubdirectorOrNonTeachingRole(teacher)) {
      // Bloquear atribuição de turma a Subdirectores de Escola
      updatedList.push(teacher);
      continue;
    }

    const currentAssignments: TeacherTurmaAssignment[] =
      Array.isArray(teacher.assignedTurmas) && teacher.assignedTurmas.length > 0
        ? [...teacher.assignedTurmas]
        : [
            {
              id: `asg-${teacher.id}-init`,
              gradeClass: teacher.gradeClass || '4ª Classe',
              turma: teacher.turma || 'Turma A',
              room: teacher.room || 'Sala 01',
              shift: teacher.shift || 'Manhã',
              subject: teacher.subject || 'Regente (Todas as Disciplinas)',
              isClassRegent: true,
            },
          ];

    if (teacher.id === newTeacherId) {
      // Adicionar ou atualizar esta Classe + Turma nas turmas atribuídas deste professor
      const existingIdx = currentAssignments.findIndex(
        (a) => norm(a.gradeClass) === norm(gradeClass) && norm(a.turma) === norm(turma)
      );
      const newAssignment: TeacherTurmaAssignment = {
        id: existingIdx >= 0 ? currentAssignments[existingIdx].id : `asg-${teacher.id}-${Date.now()}`,
        gradeClass,
        turma,
        room: room || teacher.room || 'Sala 01',
        shift: shift || teacher.shift || 'Manhã',
        subject: subject || teacher.subject || 'Regente (Todas as Disciplinas)',
        isClassRegent: true,
      };

      if (existingIdx >= 0) {
        currentAssignments[existingIdx] = newAssignment;
      } else {
        currentAssignments.unshift(newAssignment);
      }

      const saved = distributeTeacherTurmas(
        {
          ...teacher,
          gradeClass: currentAssignments[0].gradeClass,
          turma: currentAssignments[0].turma,
          room: currentAssignments[0].room,
          shift: currentAssignments[0].shift,
          assignedTurmas: currentAssignments,
        },
        authorName
      );
      updatedList.push(saved);
    } else {
      // Se outro professor tinha regência exatamente desta Classe + Turma como única ou secundária
      const hadThisTurma = currentAssignments.some(
        (a) => norm(a.gradeClass) === norm(gradeClass) && norm(a.turma) === norm(turma) && a.isClassRegent !== false
      );
      if (hadThisTurma && currentAssignments.length > 1) {
        const filtered = currentAssignments.filter(
          (a) => !(norm(a.gradeClass) === norm(gradeClass) && norm(a.turma) === norm(turma))
        );
        const saved = distributeTeacherTurmas(
          {
            ...teacher,
            gradeClass: filtered[0].gradeClass,
            turma: filtered[0].turma,
            room: filtered[0].room,
            shift: filtered[0].shift,
            assignedTurmas: filtered,
          },
          authorName
        );
        updatedList.push(saved);
      } else {
        updatedList.push(teacher);
      }
    }
  }

  return updatedList;
}


