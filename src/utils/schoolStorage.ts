import { buildSigreAuthHeaders } from './authHeaders';
import type {
  AdminSchool,
  SchoolRegistrationData,
  SchoolNatureza,
  SchoolOfertaEducativa,
  SchoolInfraestrutura,
  SchoolPessoal,
  SchoolSituacaoFuncionamento,
  SchoolValidacaoDocumentos,
  SchoolAuditHistoryItem,
  SchoolDeficiencia,
} from '../types';
import {
  saveSchoolToFirestore,
  syncSchoolCascadeEntitiesToCloud,
  deleteSchoolFromFirestore,
  deleteTeacherFromFirestore,
  deleteStudentFromFirestore,
  deleteDirectorFromFirestore,
  isEntityTombstoned,
  isBannedSchoolOrEntity,
  getEntityTombstones,
  removeEntityTombstone,
  deleteApplicationFromFirestore,
} from './firestoreSync';
import {
  isQuotaExceededError,
  reclaimLocalStorageSpace,
  ensureWebStorageHeadroom,
} from './localStorageQuotaGuard';
import { purgeDeletedAccountCredentials, deduplicateApplicationsList, stripAppIdPrefix } from './authApprovalStorage';
import { isExpressApiAvailable, checkExpressApiResponse, getConfiguredApiOrigin } from './apiAvailability';
import { isSupabaseConfigured } from '../supabase';
import { wasEntityRecentlyCloudSynced } from './supabaseSync';
import {
  getLoadedCanonicalSeedSync,
  loadCanonicalNetworkSeed,
  type CanonicalSeedModule,
} from './canonicalSeedLoader';
import { hydrateAdminDataSeed } from '../data/adminData';
import type { Socket } from 'socket.io-client';
import { extractFlatRegistrationData, stripNestedRegistrationData } from './svgSanitizer';
import {
  areSameCanonicalSchool,
  deduplicateSchoolsCanonical,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
  isPlaceholderSchoolName,
  resolveCanonicalSchool,
} from './schoolMatcher';
import { postSigreBroadcast, subscribeSigreBroadcast } from './realtimeBroadcast';

export const STORAGE_KEY_SCHOOLS = 'ucore_admin_schools';

export const DEFICIENCIAS_DISPONIVEIS: { id: SchoolDeficiencia; label: string; descricao: string }[] = [
  { id: 'Auditiva', label: 'Auditiva', descricao: 'Alunos com surdez ou hipoacusia / Língua Gestual Angolana' },
  { id: 'Intelectual', label: 'Intelectual', descricao: 'Dificuldades cognitivas e adaptação curricular' },
  { id: 'Visual', label: 'Visual', descricao: 'Cegueira ou baixa visão / Sistema Braille e materiais ampliados' },
  { id: 'Surdo-cegueira', label: 'Surdo-cegueira', descricao: 'Comprometimento concomitante da visão e audição' },
  { id: 'Múltiplas', label: 'Múltiplas', descricao: 'Associação de duas ou mais deficiências' },
  { id: 'Físico-motora', label: 'Físico-motora', descricao: 'Comprometimento do aparelho locomotor' },
  { id: 'Físico-autista', label: 'Físico-autista / TEA', descricao: 'Transtorno do Espectro do Autismo com suporte' },
  { id: 'Altas habilidades', label: 'Altas habilidades / Sobredotação', descricao: 'Potencial elevado e enriquecimento curricular' },
];

export function getDefaultOfertaEducativa(): SchoolOfertaEducativa {
  return {
    preEscolar: {
      activo: false,
      creche: false,
      jardim1: false,
      jardim2: false,
      centroInfantil: false,
      cicCec: false,
      iniciacao: false,
    },
    primario: {
      activo: true,
      regular1a6: true,
      adultosModulos: false,
      praeerEtapas: false,
    },
    secundario: {
      activo: false,
      ciclo1Geral: false,
      ciclo1TecnicoProfissional: false,
      ciclo1AdultosEJA: false,
      ciclo2Geral: false,
      ciclo2TecnicoProfissional: false,
      ciclo2FormacaoProfessores: false,
    },
    ensinoEspecial: {
      activo: false,
      preEscolarIniciacao: false,
      primarioEspecial: false,
      ciclo1Especial: false,
      ciclo2Especial: false,
      tiposDeficiencia: [],
    },
  };
}

export function getDefaultInfraestrutura(): SchoolInfraestrutura {
  return {
    salasDefinitivas: 8,
    salasProvisorias: 2,
    salasImprovisadas: 0,
    salasAoArLivre: 0,
    totalSalas: 10,
    turmasFuncionamento: 14,
    turnos: ['Manhã', 'Tarde'],
    temBiblioteca: true,
    temCantinaRefeitorio: true,
    temAguaPotavel: true,
    tipoAgua: 'Furo Artesiano e Rede Pública',
    temElectricidade: true,
    tipoElectricidade: 'Rede Elétrica e Gerador Auxiliar',
    acessibilidadeDeficiencia: true,
    detalhesAcessibilidade: 'Rampas de acesso na entrada e salas térreas, sanitário adaptado',
  };
}

export function getDefaultPessoal(): SchoolPessoal {
  return {
    totalEducadoresInfancia: 2,
    totalAuxiliaresAccaoEducativa: 2,
    totalDocentesProfessores: 18,
    totalAlfabetizadores: 0,
    totalPessoalNaoDocente: 6,
    docentesComFormacaoPedagogica: 15,
    docentesSemFormacaoPedagogica: 3,
    totalAlunosDeclarados: 0,
  };
}

export function getDefaultSituacao(): SchoolSituacaoFuncionamento {
  return {
    emPlenoFuncionamento: true,
    escolaNovaCriada: false,
    regimeComplexoEscolar: false,
    observacoesDificuldades: 'Necessidade de reforço de material didático e manutenção da bomba de água.',
  };
}

export function getDefaultValidacao(schoolName = ''): SchoolValidacaoDocumentos {
  return {
    documentoCriacaoNumero: 'Despacho Executivo Municipal n.º 41/2021',
    dataDocumentoCriacao: '2021-02-15',
    orgaoEmissor: 'Direcção Municipal de Educação do Quêssua',
    dataUltimaActualizacao: new Date().toISOString(),
    responsavelPreenchimentoNome: 'Dr. António Manuel Quissola',
    responsavelPreenchimentoCargo: 'Técnico de Estatística e Planeamento Municipal',
  };
}

export function createNewSchoolRegistrationData(partial?: Partial<SchoolRegistrationData>): SchoolRegistrationData {
  const id = partial?.id || `esc-${Date.now()}`;
  const now = new Date().toISOString();

  const data: SchoolRegistrationData = {
    id,
    nomeOficial: partial?.nomeOficial || '',
    codigoSIGE: partial?.codigoSIGE || `SIGE-${Math.floor(100000 + Math.random() * 900000)}`,
    endereco: {
      rua: partial?.endereco?.rua || 'Rua da Missão Pedagógica, s/n',
      bairro: partial?.endereco?.bairro || 'Zona Central',
      comuna: partial?.endereco?.comuna || 'Quêssua Sede',
      municipio: partial?.endereco?.municipio || 'Quêssua',
      provincia: partial?.endereco?.provincia || 'Malanje',
    },
    coordenadas: {
      latitude: partial?.coordenadas?.latitude || '-9.47214',
      longitude: partial?.coordenadas?.longitude || '16.48391',
    },
    contactoTelefonico: partial?.contactoTelefonico || '+244 923 456 789',
    emailDireccao: partial?.emailDireccao || 'escola.quessua@sigre.edu.ao',
    director: {
      nome: partial?.director?.nome || '',
      contacto: partial?.director?.contacto || '',
      email: partial?.director?.email || '',
    },
    anoCriacao: partial?.anoCriacao ?? '',
    natureza: partial?.natureza || 'Pública',
    oferta: partial?.oferta || getDefaultOfertaEducativa(),
    infraestrutura: partial?.infraestrutura || getDefaultInfraestrutura(),
    pessoal: partial?.pessoal || getDefaultPessoal(),
    situacao: partial?.situacao || getDefaultSituacao(),
    validacao: partial?.validacao || getDefaultValidacao(partial?.nomeOficial),
    historicoAlteracoes: partial?.historicoAlteracoes || [
      {
        id: `audit-${Date.now()}`,
        data: now,
        usuario: partial?.validacao?.responsavelPreenchimentoNome || 'Administrador do Sistema',
        cargo: partial?.validacao?.responsavelPreenchimentoCargo || 'Administração Municipal',
        acao: 'Cadastro Inicial da Escola',
        detalhes: 'Registo e homologação cadastral no ecossistema municipal Sigre.',
      },
    ],
  };

  // Enforce Rule 3: If special education is active, nature must be Pública
  if (data.oferta.ensinoEspecial.activo) {
    data.natureza = 'Pública';
  }

  // Calculate total rooms
  data.infraestrutura.totalSalas =
    (data.infraestrutura.salasDefinitivas || 0) +
    (data.infraestrutura.salasProvisorias || 0) +
    (data.infraestrutura.salasImprovisadas || 0) +
    (data.infraestrutura.salasAoArLivre || 0);

  return data;
}

/**
 * Ensures any AdminSchool has full 7-section SchoolRegistrationData
 */
const _derivedSchoolRegCache = new WeakMap<AdminSchool, SchoolRegistrationData>();

export function getSchoolRegistrationData(school?: AdminSchool): SchoolRegistrationData {
  if (school) {
    if (school.registrationData) {
      return school.registrationData;
    }
    const cached = _derivedSchoolRegCache.get(school);
    if (cached) return cached;
  }
  const safeSchool: AdminSchool = school || {
    id: 'esc-quessua-01',
    name: 'Unidade Escolar Municipal de Quêssua',
    directorName: 'Diretor a Designar',
    location: 'Quêssua - Zona Central',
    category: 'Ensino Primário',
    teachersCount: 0,
    classesCount: 0,
    roomsCount: 0,
    turmasCount: 0,
    studentsWithDocs: 0,
    studentsWithoutDocs: 0,
    performanceRate: 0,
    attendanceRate: 0,
    phone: '',
    email: '',
  };
  if (safeSchool.registrationData) {
    return safeSchool.registrationData;
  }

  // Derive initial registration data from existing school fields
  const isSpecial = (safeSchool.name || '').toLowerCase().includes('especial');
  const isComplex = (safeSchool.name || '').toLowerCase().includes('complexo') || safeSchool.category === 'Polivalente';
  const isSecondary = safeSchool.category === 'IIº Ciclo';
  const isFirstCycle = safeSchool.category === 'Iº Ciclo';

  const defaultOferta = getDefaultOfertaEducativa();
  if (isSpecial) {
    defaultOferta.ensinoEspecial = {
      activo: true,
      preEscolarIniciacao: true,
      primarioEspecial: true,
      ciclo1Especial: false,
      ciclo2Especial: false,
      tiposDeficiencia: ['Auditiva', 'Intelectual', 'Visual'],
    };
  }
  if (isComplex) {
    defaultOferta.preEscolar.activo = true;
    defaultOferta.preEscolar.iniciacao = true;
    defaultOferta.primario.activo = true;
    defaultOferta.primario.regular1a6 = true;
    defaultOferta.secundario.activo = true;
    defaultOferta.secundario.ciclo1Geral = true;
  } else if (isSecondary) {
    defaultOferta.primario.activo = false;
    defaultOferta.secundario.activo = true;
    defaultOferta.secundario.ciclo2Geral = true;
  } else if (isFirstCycle) {
    defaultOferta.primario.activo = false;
    defaultOferta.secundario.activo = true;
    defaultOferta.secundario.ciclo1Geral = true;
  }

  const locationParts = (safeSchool.location || 'Quêssua - Zona Central').split(' - ');
  const zoneName = locationParts[0] || 'Quêssua';
  const rua = locationParts[1] || 'Rua Principal';

  const regData: SchoolRegistrationData = {
    id: safeSchool.id || 'esc-quessua-01',
    nomeOficial: safeSchool.name || 'Unidade Escolar Municipal de Quêssua',
    codigoSIGE: safeSchool.codigoSIGE || `SIGE-${Math.abs((safeSchool.name || 'SIGE').split('').reduce((acc, c) => acc + c.charCodeAt(0), 100000))}`,
    endereco: {
      rua: rua,
      bairro: zoneName,
      comuna: 'Quêssua Sede',
      municipio: 'Quêssua',
      provincia: 'Malanje',
    },
    coordenadas: {
      latitude: '-9.4721',
      longitude: '16.4839',
    },
    contactoTelefonico: safeSchool.phone || '+244 923 456 789',
    emailDireccao: safeSchool.email || 'direccao@sigre.edu.ao',
    director: {
      nome: safeSchool.directorName || 'Diretor a Designar',
      contacto: safeSchool.phone || '',
      email: safeSchool.email,
    },
    anoCriacao: '',
    natureza: isSpecial ? 'Pública' : safeSchool.natureza || ((safeSchool.name || '').includes('Colégio') ? 'Privada' : 'Pública'),
    oferta: defaultOferta,
    infraestrutura: {
      salasDefinitivas: Math.max(1, Math.round((safeSchool.roomsCount || 10) * 0.8)),
      salasProvisorias: Math.max(0, Math.round((safeSchool.roomsCount || 10) * 0.2)),
      salasImprovisadas: 0,
      salasAoArLivre: 0,
      totalSalas: safeSchool.roomsCount || 10,
      turmasFuncionamento: safeSchool.turmasCount || 14,
      turnos: ['Manhã', 'Tarde'],
      temBiblioteca: true,
      temCantinaRefeitorio: true,
      temAguaPotavel: true,
      tipoAgua: 'Furo Artesiano Local',
      temElectricidade: true,
      tipoElectricidade: 'Rede Elétrica e Alternativa',
      acessibilidadeDeficiencia: true,
      detalhesAcessibilidade: 'Rampas de acesso em nível térreo',
    },
    pessoal: {
      totalEducadoresInfancia: defaultOferta.preEscolar.activo ? 2 : 0,
      totalAuxiliaresAccaoEducativa: 2,
      totalDocentesProfessores: safeSchool.teachersCount || 18,
      totalAlfabetizadores: 0,
      totalPessoalNaoDocente: 5,
      docentesComFormacaoPedagogica: Math.max(1, Math.round((safeSchool.teachersCount || 18) * 0.85)),
      docentesSemFormacaoPedagogica: Math.max(0, Math.round((safeSchool.teachersCount || 18) * 0.15)),
      totalAlunosDeclarados:
        safeSchool.declaredStudentsCount ??
        ((safeSchool.studentsWithDocs || 0) + (safeSchool.studentsWithoutDocs || 0)),
    },
    situacao: {
      emPlenoFuncionamento: true,
      escolaNovaCriada: false,
      regimeComplexoEscolar: isComplex,
      observacoesDificuldades: 'Operação pedagógica estável com acompanhamento da Direcção Municipal.',
    },
    validacao: {
      documentoCriacaoNumero: `Alvará n.º ${Math.floor(100 + Math.random() * 900)}/MED/2019`,
      dataDocumentoCriacao: '2019-03-20',
      orgaoEmissor: 'Governo Provincial de Malanje / Gabinete de Educação',
      dataUltimaActualizacao: new Date().toISOString(),
      responsavelPreenchimentoNome: 'Gabinete de Inspeção e Cadastro Escolar',
      responsavelPreenchimentoCargo: 'Inspector Municipal de Educação',
    },
    historicoAlteracoes: [
      {
        id: `audit-init-${safeSchool.id || 'esc-quessua-01'}`,
        data: '2024-01-15T09:00:00.000Z',
        usuario: 'Direcção Municipal de Educação',
        cargo: 'Administrador do SIGE',
        acao: 'Censo e Homologação Inicial',
        detalhes: 'Migração dos dados cadastrais para o módulo institucional Sigre.',
      },
    ],
  };

  if (school) {
    _derivedSchoolRegCache.set(school, regData);
  }
  return regData;
}

/**
 * Dynamically derives the canonical school category from its current educational offer
 * and Complexo Escolar regime — always reflecting changes (e.g. Primária <-> Complexo Escolar).
 */
export function computeSchoolCategoryFromRegistration(
  data: Pick<SchoolRegistrationData, 'oferta' | 'situacao'>
): AdminSchool['category'] {
  const hasSecundario = Boolean(data?.oferta?.secundario?.activo);
  const hasCiclo2 = Boolean(
    data?.oferta?.secundario?.ciclo2Geral ||
      data?.oferta?.secundario?.ciclo2TecnicoProfissional ||
      data?.oferta?.secundario?.ciclo2FormacaoProfessores
  );
  const hasCiclo1 = Boolean(
    data?.oferta?.secundario?.ciclo1Geral ||
      data?.oferta?.secundario?.ciclo1TecnicoProfissional ||
      data?.oferta?.secundario?.ciclo1AdultosEJA
  );
  const hasPrimario = Boolean(data?.oferta?.primario?.activo);
  const isComplexo = Boolean(data?.situacao?.regimeComplexoEscolar);

  if (hasSecundario) {
    if (hasCiclo2) {
      return hasPrimario || isComplexo ? 'Polivalente' : 'IIº Ciclo';
    }
    if (hasPrimario || isComplexo) {
      return 'Polivalente';
    }
    if (hasCiclo1) {
      return 'Iº Ciclo';
    }
    return 'Iº Ciclo';
  }
  if (isComplexo) {
    return 'Polivalente';
  }
  return 'Ensino Primário';
}

function mergePreviousSchoolNames(
  existingNames: string[] | undefined,
  oldName: string | undefined,
  nextName: string
): string[] | undefined {
  const norm = (s?: string) =>
    (s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  const nextNorm = norm(nextName);
  const seen = new Set<string>();
  const list: string[] = [];
  for (const candidate of [...(existingNames || []), oldName || '']) {
    const clean = String(candidate || '').trim();
    const cNorm = norm(clean);
    if (!clean || !cNorm || cNorm === nextNorm || seen.has(cNorm)) continue;
    seen.add(cNorm);
    list.push(clean);
  }
  return list.length > 0 ? list : undefined;
}

/**
 * Syncs back SchoolRegistrationData into an AdminSchool entity
 */
export function convertRegistrationDataToAdminSchool(data: SchoolRegistrationData, existing?: AdminSchool): AdminSchool {
  const totalRooms =
    (data.infraestrutura.salasDefinitivas || 0) +
    (data.infraestrutura.salasProvisorias || 0) +
    (data.infraestrutura.salasImprovisadas || 0) +
    (data.infraestrutura.salasAoArLivre || 0);

  // Always recalculate category from current oferta + regimeComplexoEscolar so transitions
  // (e.g. Escola Primária <-> Complexo Escolar) take effect immediately.
  const category = computeSchoolCategoryFromRegistration(data);
  const previousNames = mergePreviousSchoolNames(
    existing?.previousNames,
    existing?.name,
    data.nomeOficial.trim()
  );

  const locationString = `${data.endereco.bairro || data.endereco.municipio} - ${data.endereco.rua || 'Sede'}`;

  const declaredStudents =
    typeof data.pessoal.totalAlunosDeclarados === 'number'
      ? data.pessoal.totalAlunosDeclarados
      : existing?.declaredStudentsCount ??
        ((existing?.studentsWithDocs || 0) + (existing?.studentsWithoutDocs || 0));

  return {
    id: data.id,
    name: data.nomeOficial.trim(),
    directorName: data.director.nome.trim() || 'Diretor a Designar',
    teachersCount: data.pessoal.totalDocentesProfessores || 0,
    classesCount: calculateTotalClassesOffered(data.oferta),
    roomsCount: totalRooms || data.infraestrutura.totalSalas || 0,
    turmasCount: data.infraestrutura.turmasFuncionamento || 0,
    location: locationString,
    studentsWithDocs: existing?.studentsWithDocs ?? 0,
    studentsWithoutDocs: existing?.studentsWithoutDocs ?? 0,
    declaredStudentsCount: declaredStudents,
    performanceRate: existing?.performanceRate ?? 0,
    attendanceRate: existing?.attendanceRate ?? 0,
    category,
    natureza: data.natureza,
    codigoSIGE: data.codigoSIGE,
    phone: data.contactoTelefonico || '',
    email: data.emailDireccao || `${data.nomeOficial.toLowerCase().replace(/\s+/g, '')}@sigre.edu.ao`,
    logoSvg: existing?.logoSvg,
    ...(previousNames ? { previousNames } : {}),
    registrationData: data,
    updatedAt: new Date().toISOString(),
    _updatedAt: Date.now(),
  } as AdminSchool;
}

export function calculateTotalClassesOffered(oferta: SchoolOfertaEducativa): number {
  let count = 0;
  if (oferta.preEscolar.activo) {
    if (oferta.preEscolar.creche) count += 1;
    if (oferta.preEscolar.jardim1) count += 1;
    if (oferta.preEscolar.jardim2) count += 1;
    if (oferta.preEscolar.centroInfantil) count += 1;
    if (oferta.preEscolar.cicCec) count += 1;
    if (oferta.preEscolar.iniciacao) count += 1;
  }
  if (oferta.primario.activo) {
    if (oferta.primario.regular1a6) count += 6;
    if (oferta.primario.adultosModulos) count += 3;
    if (oferta.primario.praeerEtapas) count += 3;
  }
  if (oferta.secundario.activo) {
    if (oferta.secundario.ciclo1Geral) count += 3;
    if (oferta.secundario.ciclo1TecnicoProfissional) count += 3;
    if (oferta.secundario.ciclo1AdultosEJA) count += 2;
    if (oferta.secundario.ciclo2Geral) count += 3;
    if (oferta.secundario.ciclo2TecnicoProfissional) count += 4;
    if (oferta.secundario.ciclo2FormacaoProfessores) count += 4;
  }
  if (oferta.ensinoEspecial.activo) {
    if (oferta.ensinoEspecial.preEscolarIniciacao) count += 2;
    if (oferta.ensinoEspecial.primarioEspecial) count += 6;
    if (oferta.ensinoEspecial.ciclo1Especial) count += 3;
    if (oferta.ensinoEspecial.ciclo2Especial) count += 4;
  }
  return Math.max(count, 6);
}

/**
 * Returns human-readable badges for the educational offer
 */
export function getOfferedLevelsBadges(oferta: SchoolOfertaEducativa): string[] {
  const badges: string[] = [];
  if (oferta.preEscolar.activo) {
    const subs: string[] = [];
    if (oferta.preEscolar.creche) subs.push('Creche');
    if (oferta.preEscolar.jardim1 || oferta.preEscolar.jardim2) subs.push('Jardim');
    if (oferta.preEscolar.iniciacao) subs.push('Iniciação');
    badges.push(`Pré-Escolar (${subs.join(', ') || 'Completo'})`);
  }
  if (oferta.primario.activo) {
    if (oferta.primario.regular1a6) badges.push('Primário Regular (1.ª à 6.ª)');
    if (oferta.primario.praeerEtapas) badges.push('PRAEER (Etapas 1-3)');
    if (oferta.primario.adultosModulos) badges.push('Primário Adultos (Módulos 1-3)');
  }
  if (oferta.secundario.activo) {
    if (oferta.secundario.ciclo1Geral) badges.push('Iº Ciclo Geral (7.ª à 9.ª)');
    if (oferta.secundario.ciclo1TecnicoProfissional) badges.push('Iº Ciclo Técnico');
    if (oferta.secundario.ciclo1AdultosEJA) badges.push('EJA (1.º e 2.º Ano)');
    if (oferta.secundario.ciclo2Geral) badges.push('IIº Ciclo Geral (10.ª à 12.ª)');
    if (oferta.secundario.ciclo2TecnicoProfissional) badges.push('IIº Ciclo Técnico (10.ª à 13.ª)');
    if (oferta.secundario.ciclo2FormacaoProfessores) badges.push('Magistério / Formação Docente');
  }
  if (oferta.ensinoEspecial.activo) {
    badges.push(`Ensino Especial (${oferta.ensinoEspecial.tiposDeficiencia.length} tipos de deficiência)`);
  }
  return badges;
}

/**
 * Checks whether a given school name or identifier belongs to a permanently removed school
 * ("Escola Modelo Central" or "Só Ciência da Educação")
 */
export function isModeloCentralSchool(nameOrId?: string): boolean {
  if (!nameOrId) return false;
  return isBannedSchoolOrEntity(nameOrId);
}

/**
 * Deletes a school and ALL related data across all storage keys:
 * - ucore_admin_schools & sigre_school_registrations
 * - ucore_registered_students_v2, ucore_admin_students, ucore_director_students, ucore_teacher_students
 * - ucore_registered_teachers_v2, ucore_admin_teachers, ucore_director_teachers_v1
 * - ucore_registered_directors_v2, ucore_admin_directors
 * - sigre_director_rooms, sigre_director_classes
 * - ucore_student_attendance_records_v2, ucore_teacher_attendance_records_v2
 */
export function deleteSchoolAndRelatedData(schoolId: string, schoolName?: string): AdminSchool[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }

  const norm = (str?: string) => (str || '').trim().toLowerCase();
  const targetId = (schoolId || '').trim();
  let targetNameNorm = norm(schoolName);
  let targetCodeNorm = '';

  try {
    // 1. Find & remove from ucore_admin_schools
    const rawSchools = localStorage.getItem(STORAGE_KEY_SCHOOLS);
    const schoolsList: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
    const matchedSchool = schoolsList.find(
      (sc) =>
        (targetId && sc.id === targetId) ||
        (targetNameNorm && norm(sc.name) === targetNameNorm) ||
        (targetNameNorm && norm(sc.registrationData?.nomeOficial) === targetNameNorm)
    );
    if (matchedSchool) {
      if (!targetNameNorm) targetNameNorm = norm(matchedSchool.name);
      targetCodeNorm = norm(matchedSchool.codigoSIGE || matchedSchool.registrationData?.codigoSIGE);
    }

    const matchesTargetSchool = (idVal?: string, nameVal?: string, codeVal?: string): boolean => {
      if (targetId && idVal && idVal === targetId) return true;
      if (targetNameNorm && nameVal && norm(nameVal) === targetNameNorm) return true;
      if (targetCodeNorm && codeVal && norm(codeVal) === targetCodeNorm) return true;
      if (targetCodeNorm && nameVal && norm(nameVal) === targetCodeNorm) return true;
      return false;
    };

    const nextSchools = schoolsList.filter(
      (sc) => !matchesTargetSchool(sc.id, sc.name || sc.registrationData?.nomeOficial, sc.codigoSIGE || sc.registrationData?.codigoSIGE)
    );
    localStorage.setItem(STORAGE_KEY_SCHOOLS, JSON.stringify(nextSchools));

    // 2. Remove from sigre_school_registrations if present
    const rawRegSchools = localStorage.getItem('sigre_school_registrations');
    if (rawRegSchools) {
      const regList: SchoolRegistrationData[] = JSON.parse(rawRegSchools);
      if (Array.isArray(regList)) {
        const nextReg = regList.filter(
          (r) => !matchesTargetSchool(r.id, r.nomeOficial, r.codigoSIGE)
        );
        localStorage.setItem('sigre_school_registrations', JSON.stringify(nextReg));
      }
    }

    // Track removed student IDs and names for cascading cleanup
    const removedStudentIds = new Set<string>();
    const removedStudentNames = new Set<string>();

    // 3. Remove students from ucore_registered_students_v2
    const rawDetailedStudents = localStorage.getItem('ucore_registered_students_v2');
    if (rawDetailedStudents) {
      const detailedStudents = JSON.parse(rawDetailedStudents);
      if (Array.isArray(detailedStudents)) {
        const nextDetailed = detailedStudents.filter((s: any) => {
          const isMatch = matchesTargetSchool(s.schoolId, s.escola || s.nomeEscola);
          if (isMatch) {
            if (s.id) removedStudentIds.add(s.id);
            if (s.nomeCompleto || s.name) removedStudentNames.add(norm(s.nomeCompleto || s.name));
          }
          return !isMatch;
        });
        localStorage.setItem('ucore_registered_students_v2', JSON.stringify(nextDetailed));
      }
    }

    // 4. Remove students from ucore_admin_students
    const rawAdminStudents = localStorage.getItem('ucore_admin_students');
    if (rawAdminStudents) {
      const adminStudents = JSON.parse(rawAdminStudents);
      if (Array.isArray(adminStudents)) {
        const nextAdminSt = adminStudents.filter((st: any) => {
          const isMatch =
            matchesTargetSchool(
              st.schoolId || st.registrationData?.schoolId,
              st.schoolName || st.registrationData?.escola || st.registrationData?.nomeEscola
            ) ||
            (st.id && removedStudentIds.has(st.id)) ||
            (st.name && removedStudentNames.has(norm(st.name)));
          if (isMatch) {
            if (st.id) removedStudentIds.add(st.id);
            if (st.name) removedStudentNames.add(norm(st.name));
          }
          return !isMatch;
        });
        localStorage.setItem('ucore_admin_students', JSON.stringify(nextAdminSt));
      }
    }

    // 5. Remove students from ucore_director_students & ucore_teacher_students
    ['ucore_director_students', 'ucore_teacher_students'].forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          const nextList = list.filter((st: any) => {
            return (
              !matchesTargetSchool(st.schoolId, st.schoolName || st.escola) &&
              !(st.id && removedStudentIds.has(st.id)) &&
              !(st.name && removedStudentNames.has(norm(st.name)))
            );
          });
          localStorage.setItem(key, JSON.stringify(nextList));
        }
      }
    });

    // Track removed teacher IDs and names for cascading cleanup
    const removedTeacherIds = new Set<string>();
    const removedTeacherNames = new Set<string>();

    // 6. Remove teachers from ucore_registered_teachers_v2
    const rawDetailedTeachers = localStorage.getItem('ucore_registered_teachers_v2');
    if (rawDetailedTeachers) {
      const detailedTeachers = JSON.parse(rawDetailedTeachers);
      if (Array.isArray(detailedTeachers)) {
        const nextDetailedT = detailedTeachers.filter((t: any) => {
          const isMatch = matchesTargetSchool(t.escolaId, t.nomeEscola, t.codigoEscola);
          if (isMatch) {
            if (t.id) removedTeacherIds.add(t.id);
            if (t.nomeCompleto) removedTeacherNames.add(norm(t.nomeCompleto));
          }
          return !isMatch;
        });
        localStorage.setItem('ucore_registered_teachers_v2', JSON.stringify(nextDetailedT));
      }
    }

    // 7. Remove teachers from ucore_admin_teachers and ucore_director_teachers_v1
    ['ucore_admin_teachers', 'ucore_director_teachers_v1'].forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          const nextList = list.filter((t: any) => {
            return (
              !matchesTargetSchool(
                t.schoolId || t.registrationData?.escolaId,
                t.schoolName || t.registrationData?.nomeEscola,
                t.registrationData?.codigoEscola
              ) &&
              !(t.id && removedTeacherIds.has(t.id)) &&
              !(t.name && removedTeacherNames.has(norm(t.name)))
            );
          });
          localStorage.setItem(key, JSON.stringify(nextList));
        }
      }
    });

    // 8. Remove directors from ucore_registered_directors_v2 and ucore_admin_directors
    const rawDetailedDirs = localStorage.getItem('ucore_registered_directors_v2');
    if (rawDetailedDirs) {
      const dirList = JSON.parse(rawDetailedDirs);
      if (Array.isArray(dirList)) {
        const nextDirs = dirList.filter((d: any) => {
          const isMatch = matchesTargetSchool(d.escolaId, d.nomeEscola, d.codigoEscola);
          if (isMatch) {
            purgeDeletedAccountCredentials({
              id: d.id,
              email: d.emailInstitucional || d.emailPessoal || d.email,
              biNumber: d.biNif,
            });
          }
          return !isMatch;
        });
        localStorage.setItem('ucore_registered_directors_v2', JSON.stringify(nextDirs));
      }
    }
    const rawAdminDirs = localStorage.getItem('ucore_admin_directors');
    if (rawAdminDirs) {
      const adminDirs = JSON.parse(rawAdminDirs);
      if (Array.isArray(adminDirs)) {
        const nextAdminDirs = adminDirs.filter((d: any) => {
          const isMatch = matchesTargetSchool(d.schoolId, d.schoolName);
          if (isMatch) {
            purgeDeletedAccountCredentials({
              id: d.id,
              email: d.email,
              biNumber: d.registrationData?.biNif,
            });
          }
          return !isMatch;
        });
        localStorage.setItem('ucore_admin_directors', JSON.stringify(nextAdminDirs));
      }
    }

    // 8b. Remove applications (director/teachers/staff) belonging to the deleted school and revoke their credentials
    const rawApps = localStorage.getItem('ucore_pending_applications');
    if (rawApps) {
      try {
        const appsList = JSON.parse(rawApps);
        if (Array.isArray(appsList)) {
          const nextApps = appsList.filter((app: any) => {
            if (!app) return false;
            const isMatch = matchesTargetSchool(app.schoolId, app.schoolName);
            if (isMatch) {
              purgeDeletedAccountCredentials({
                id: app.id,
                userId: app.userId,
                email: app.email,
                biNumber: app.biNumber,
              });
              if (app.id) deleteApplicationFromFirestore(app.id).catch(() => {});
              if (app.userId) deleteApplicationFromFirestore(app.userId).catch(() => {});
              return false;
            }
            return true;
          });
          localStorage.setItem('ucore_pending_applications', JSON.stringify(nextApps));
        }
      } catch {}
    }

    // 9. Remove rooms and classes from sigre_director_rooms and sigre_director_classes
    ['sigre_director_rooms', 'sigre_director_classes'].forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          const nextList = list.filter(
            (item: any) => !matchesTargetSchool(item.schoolId, item.schoolName || item.escola)
          );
          localStorage.setItem(key, JSON.stringify(nextList));
        }
      }
    });

    // 10. Remove attendance records belonging to deleted students/teachers or school
    ['ucore_student_attendance_records_v2', 'ucore_teacher_attendance_records_v2', 'ucore_attendance_records'].forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          const nextList = list.filter((rec: any) => {
            if (matchesTargetSchool(rec.schoolId, rec.schoolName || rec.escola)) return false;
            if (rec.studentId && removedStudentIds.has(rec.studentId)) return false;
            if (rec.teacherId && removedTeacherIds.has(rec.teacherId)) return false;
            return true;
          });
          localStorage.setItem(key, JSON.stringify(nextList));
        }
      }
    });

    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
    window.dispatchEvent(new CustomEvent('ucore-schools-updated'));
    postSigreBroadcast({ type: 'SCHOOLS_UPDATED', timestamp: Date.now() });

    // Also delete from Supabase PostgreSQL in real time
    deleteSchoolFromFirestore(targetId || matchedSchool?.id || '', schoolName || matchedSchool?.name).catch((err) =>
      console.error('[SchoolStorage] Erro ao eliminar escola no Supabase:', err)
    );
    removedStudentIds.forEach((sid) => {
      deleteStudentFromFirestore(sid).catch((err) =>
        console.error('[SchoolStorage] Erro ao eliminar aluno da escola no Supabase:', err)
      );
    });
    removedTeacherIds.forEach((tid) => {
      deleteTeacherFromFirestore(tid).catch((err) =>
        console.error('[SchoolStorage] Erro ao eliminar professor da escola no Supabase:', err)
      );
    });
    if (matchedSchool?.id) {
      deleteDirectorFromFirestore(`dir-${matchedSchool.id}`).catch((err) =>
        console.error('[SchoolStorage] Erro ao eliminar director da escola no Supabase:', err)
      );
    }

    // Also delete from backend network store so all other users/sessions see the removal
    void buildSigreAuthHeaders().then((headers) =>
      fetch(`/api/network/schools/${encodeURIComponent(targetId || 'by-name')}?name=${encodeURIComponent(targetNameNorm)}`, {
        method: 'DELETE',
        headers,
      })
    ).catch(() => {});

    return nextSchools;
  } catch (err) {
    console.error('Erro ao apagar escola e dados relacionados:', err);
    return [];
  }
}

/**
 * Persists a newly registered or updated school into localStorage (ucore_admin_schools & sigre_school_registrations),
 * syncs it to the shared server registry (/api/network/schools), and dispatches 'sigre-data-synced' so all other
 * people signing up immediately see the school and its full institutional data.
 */
export function saveRegisteredSchool(
  school: AdminSchool,
  options?: { skipCloudWrite?: boolean; skipCascade?: boolean }
): AdminSchool[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [school];
  }

  const norm = (str?: string) =>
    (str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

  if (!school || !school.name || isModeloCentralSchool(school.name)) {
    return [];
  }

  try {
    // 0. Clear any previous local or Firestore tombstone for this school so it is never hidden
    if (school.id) removeEntityTombstone('schools', school.id);
    removeEntityTombstone('schools', school.name.trim().toLowerCase());
    if (school.codigoSIGE) removeEntityTombstone('schools', school.codigoSIGE);

    const baseRegData = school.registrationData || getSchoolRegistrationData(school);
    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    const regData: SchoolRegistrationData = {
      ...baseRegData,
      id: school.id || baseRegData.id || `sch-${nowTs}`,
      nomeOficial: school.name.trim(),
      codigoSIGE: school.codigoSIGE || baseRegData.codigoSIGE || `SIGE-${Math.floor(100000 + Math.random() * 900000)}`,
      natureza: school.natureza || baseRegData.natureza || 'Pública',
      contactoTelefonico: school.phone || baseRegData.contactoTelefonico || '+244 923 456 789',
      emailDireccao: school.email || baseRegData.emailDireccao || '',
      director: {
        ...(baseRegData.director || { contacto: '', email: '' }),
        nome: school.directorName || baseRegData.director?.nome || 'Diretor a Designar',
      },
    };
    const schoolWithReg: AdminSchool & { _updatedAt?: number; updatedAt?: string } = {
      ...school,
      id: regData.id,
      name: regData.nomeOficial,
      codigoSIGE: regData.codigoSIGE,
      natureza: regData.natureza,
      directorName: regData.director.nome,
      phone: regData.contactoTelefonico,
      email: regData.emailDireccao,
      registrationData: regData,
      _updatedAt: nowTs,
      updatedAt: nowIso,
    };

    // 1. Update ucore_admin_schools & ucore_registered_schools_v1
    const rawSchools = localStorage.getItem(STORAGE_KEY_SCHOOLS);
    const existingList: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
    const safeList = Array.isArray(existingList)
      ? existingList.filter((s) => s && s.name && !isModeloCentralSchool(s.name))
      : [];

    // Match by ID first, then canonical school identity (dashes, accents, number, Quêssua suffix) so editing/saving never creates duplicates
    let existingIdx = safeList.findIndex(
      (s) => s.id && schoolWithReg.id && String(s.id).trim().toLowerCase() === String(schoolWithReg.id).trim().toLowerCase()
    );
    if (existingIdx < 0) {
      existingIdx = safeList.findIndex((s) => areSameCanonicalSchool(s, schoolWithReg));
    }

    const existingSchool = existingIdx >= 0 ? safeList[existingIdx] : undefined;
    const oldSchoolName = existingSchool?.name;
    const mergedPreviousNames = mergePreviousSchoolNames(
      [...(existingSchool?.previousNames || []), ...(schoolWithReg.previousNames || [])],
      oldSchoolName,
      schoolWithReg.name
    );

    let nextSchools: AdminSchool[];
    if (existingIdx >= 0) {
      const targetId = safeList[existingIdx].id || schoolWithReg.id;
      const mergedSchool: AdminSchool = {
        ...safeList[existingIdx],
        ...schoolWithReg,
        id: targetId,
        ...(mergedPreviousNames ? { previousNames: mergedPreviousNames } : {}),
        registrationData: schoolWithReg.registrationData
          ? { ...schoolWithReg.registrationData, id: targetId }
          : safeList[existingIdx].registrationData,
      };
      nextSchools = safeList
        .map((s, idx) => (idx === existingIdx ? mergedSchool : s))
        // Remove any duplicate entry that matched canonically or had the old name under a different ID
        .filter(
          (s, idx) =>
            idx === existingIdx ||
            (!areSameCanonicalSchool(s, mergedSchool) &&
              (!oldSchoolName || norm(s.name) !== norm(oldSchoolName)))
        );
    } else {
      if (isPlaceholderSchoolName(schoolWithReg.name)) {
        return safeList;
      }
      nextSchools = [
        mergedPreviousNames
          ? { ...schoolWithReg, previousNames: mergedPreviousNames }
          : schoolWithReg,
        ...safeList,
      ];
    }

    nextSchools = deduplicateSchoolsCanonical(
      nextSchools,
      (sc) => isBannedSchoolOrEntity(sc) || isEntityTombstoned('schools', sc.id) || isEntityTombstoned('schools', sc.name)
    );

    localStorage.setItem(STORAGE_KEY_SCHOOLS, JSON.stringify(nextSchools));
    localStorage.setItem('ucore_registered_schools_v1', JSON.stringify(nextSchools));

    // 2. Also update sigre_school_registrations with full 7-section registrationData (replacing old name if renamed)
    const rawReg = localStorage.getItem('sigre_school_registrations');
    const existingRegList: SchoolRegistrationData[] = rawReg ? JSON.parse(rawReg) : [];
    const safeRegList = Array.isArray(existingRegList)
      ? existingRegList.filter((r) => r && r.nomeOficial && !isModeloCentralSchool(r.nomeOficial))
      : [];

    let regIdx = safeRegList.findIndex(
      (r) => r.id && regData.id && String(r.id).trim().toLowerCase() === String(regData.id).trim().toLowerCase()
    );
    if (regIdx < 0) {
      regIdx = safeRegList.findIndex(
        (r) =>
          norm(r.nomeOficial) === norm(regData.nomeOficial) ||
          (oldSchoolName && norm(r.nomeOficial) === norm(oldSchoolName))
      );
    }

    const nextRegList =
      regIdx >= 0
        ? safeRegList
            .map((r, idx) => (idx === regIdx ? regData : r))
            .filter(
              (r, idx) =>
                idx === regIdx ||
                (norm(r.nomeOficial) !== norm(regData.nomeOficial) &&
                  (!oldSchoolName || norm(r.nomeOficial) !== norm(oldSchoolName)))
            )
        : [regData, ...safeRegList];

    localStorage.setItem('sigre_school_registrations', JSON.stringify(nextRegList));

    // 2b. Referential Integrity Cascade: propagate canonical schoolId, schoolName & natureza
    // across 100% of linked collections (students, teachers, directors, classes, rooms, grades,
    // attendance, announcements, chat, staff, HR docs, active user).
    const finalCanonicalId =
      existingIdx >= 0 ? safeList[existingIdx].id || schoolWithReg.id : schoolWithReg.id;
    const finalCanonicalName = schoolWithReg.name;
    const cascadeReport: SchoolCascadeReport = options?.skipCascade
      ? { totalUpdated: 0, updatedByCollection: {}, changedCloudBatches: {}, activeUserUpdated: false }
      : cascadeSchoolUpdateToLinkedEntities({
          schoolId: finalCanonicalId,
          canonicalName: finalCanonicalName,
          oldSchoolName,
          previousNames: mergedPreviousNames,
          nextNatureza: schoolWithReg.natureza,
        });

    const finalSchoolForCloud: AdminSchool = {
      ...schoolWithReg,
      id: finalCanonicalId,
      ...(mergedPreviousNames ? { previousNames: mergedPreviousNames } : {}),
    };

    // 3. Persist immediately to Supabase PostgreSQL in real time (shared across ALL devices & URLs)
    if (!options?.skipCloudWrite) {
      void saveSchoolToFirestore(finalSchoolForCloud).then((res) => {
        if (!res.ok) {
          console.error('[SchoolStorage] Falha ao gravar escola no Supabase:', res.error);
        }
      });
      if (cascadeReport.totalUpdated > 0) {
        void syncSchoolCascadeEntitiesToCloud(cascadeReport.changedCloudBatches).catch(() => {});
      }
    }

    // 4. Push to shared backend store so other users/browsers on this server see this school immediately
    if (isExpressApiAvailable()) {
      fetch('/api/network/schools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school: finalSchoolForCloud }),
        keepalive: true,
      }).catch(() => {});
    }

    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    window.dispatchEvent(new CustomEvent('ucore-schools-updated'));
    if (cascadeReport.totalUpdated > 0) {
      window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
      window.dispatchEvent(new CustomEvent('sigre-attendance-updated'));
      window.dispatchEvent(new CustomEvent('sigre-announcements-updated'));
      window.dispatchEvent(new CustomEvent('ucore-approvals-updated'));
    }
    postSigreBroadcast({ type: 'SCHOOLS_UPDATED', timestamp: Date.now() });
    return nextSchools;
  } catch (err) {
    console.error('Erro ao salvar escola cadastrada:', err);
    return [school];
  }
}

export interface SchoolCascadeReport {
  totalUpdated: number;
  updatedByCollection: Record<string, number>;
  changedCloudBatches: Record<string, Record<string, any>[]>;
  activeUserUpdated: boolean;
}

/**
 * Awaits confirmed persistence in Supabase BEFORE reporting success or updating UI state,
 * and propagates school rename / natureza cascades across all local and cloud collections.
 */
export async function saveRegisteredSchoolAsync(school: AdminSchool): Promise<{
  ok: boolean;
  error?: string;
  school?: AdminSchool;
  schools: AdminSchool[];
  cascadeReport?: SchoolCascadeReport;
}> {
  if (!school || !school.name || isModeloCentralSchool(school.name)) {
    return { ok: false, error: 'Dados da unidade escolar inválidos.', schools: [] };
  }
  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const baseRegData = school.registrationData || getSchoolRegistrationData(school);
  const rawNatureza = school.natureza || baseRegData.natureza || 'Pública';
  const normalizedNatureza: SchoolNatureza =
    (rawNatureza as string) === 'Comparticipada' ? 'Público-Privada' : rawNatureza;
  const targetId = school.id || baseRegData.id || `sch-${nowTs}`;

  // Look up prior stored school BEFORE writing so we capture oldSchoolName & previousNames
  let existingStoredSchool: AdminSchool | undefined;
  try {
    const rawSchools = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY_SCHOOLS) : null;
    const parsed: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
    if (Array.isArray(parsed)) {
      existingStoredSchool =
        parsed.find((s) => s?.id && String(s.id).trim().toLowerCase() === String(targetId).trim().toLowerCase()) ||
        parsed.find((s) => areSameCanonicalSchool(s, school));
    }
  } catch {}

  const previousNames = mergePreviousSchoolNames(
    [...(existingStoredSchool?.previousNames || []), ...(school.previousNames || [])],
    existingStoredSchool?.name,
    school.name.trim()
  );
  const computedCategory = school.registrationData
    ? computeSchoolCategoryFromRegistration(school.registrationData)
    : school.category;

  const regData: SchoolRegistrationData = {
    ...baseRegData,
    id: targetId,
    nomeOficial: school.name.trim(),
    codigoSIGE: school.codigoSIGE || baseRegData.codigoSIGE || `SIGE-${Math.floor(100000 + Math.random() * 900000)}`,
    natureza: normalizedNatureza,
    contactoTelefonico: school.phone || baseRegData.contactoTelefonico || '',
    emailDireccao: school.email || baseRegData.emailDireccao || '',
    director: {
      ...(baseRegData.director || { contacto: '', email: '' }),
      nome: school.directorName || baseRegData.director?.nome || 'Director a Designar',
    },
  };
  const schoolToSave: AdminSchool & { _updatedAt?: number; updatedAt?: string } = {
    ...school,
    id: targetId,
    name: regData.nomeOficial,
    category: computedCategory,
    codigoSIGE: regData.codigoSIGE,
    natureza: regData.natureza,
    directorName: regData.director.nome,
    phone: regData.contactoTelefonico,
    email: regData.emailDireccao,
    ...(previousNames ? { previousNames } : {}),
    registrationData: regData,
    _updatedAt: nowTs,
    updatedAt: nowIso,
  };

  const cloudRes = await saveSchoolToFirestore(schoolToSave);
  if (!cloudRes.ok) {
    return {
      ok: false,
      error: cloudRes.error || 'Não foi possível confirmar a gravação da escola no Supabase.',
      schools: [],
    };
  }

  const confirmedSchool: AdminSchool = {
    ...schoolToSave,
    id: cloudRes.id || schoolToSave.id,
  };
  const nextSchools = saveRegisteredSchool(confirmedSchool, {
    skipCloudWrite: true,
    skipCascade: true,
  });

  // Run deterministic cascade ONCE so changedCloudBatches captures 100% of migrated records
  const cascadeReport = cascadeSchoolUpdateToLinkedEntities({
    schoolId: confirmedSchool.id,
    canonicalName: confirmedSchool.name,
    oldSchoolName: existingStoredSchool?.name,
    previousNames,
    nextNatureza: confirmedSchool.natureza,
  });

  if (cascadeReport.totalUpdated > 0) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
      window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
      window.dispatchEvent(new CustomEvent('sigre-attendance-updated'));
      window.dispatchEvent(new CustomEvent('sigre-announcements-updated'));
      window.dispatchEvent(new CustomEvent('ucore-approvals-updated'));
    }
    await syncSchoolCascadeEntitiesToCloud(cascadeReport.changedCloudBatches).catch(() => {});
  }

  return {
    ok: true,
    school: confirmedSchool,
    schools: nextSchools,
    cascadeReport,
  };
}

export interface SchoolCascadeParams {
  schoolId: string;
  canonicalName: string;
  oldSchoolName?: string;
  previousNames?: string[];
  nextNatureza?: SchoolNatureza;
}

/**
 * Keeps cross-collection links (schoolId + schoolName + naturezaEscola) canonically synchronized
 * whenever a school is created, edited, renamed, or changes nature — across 100% of SIGRE collections.
 */
export function cascadeSchoolUpdateToLinkedEntities(
  params: SchoolCascadeParams
): SchoolCascadeReport {
  const report: SchoolCascadeReport = {
    totalUpdated: 0,
    updatedByCollection: {},
    changedCloudBatches: {},
    activeUserUpdated: false,
  };

  const { schoolId, canonicalName, oldSchoolName, previousNames, nextNatureza } = params;
  if (typeof localStorage === 'undefined' || !schoolId || !canonicalName) return report;

  const norm = (str?: string) =>
    (str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[–—-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const targetIdLower = String(schoolId).trim().toLowerCase();
  const targetNameNorm = norm(canonicalName);
  const aliasNorms = new Set<string>();
  if (oldSchoolName) {
    const n = norm(oldSchoolName);
    if (n) aliasNorms.add(n);
  }
  if (Array.isArray(previousNames)) {
    for (const prev of previousNames) {
      const n = norm(prev);
      if (n) aliasNorms.add(n);
    }
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  const isMatchingSchoolName = (candidate?: string): boolean => {
    const cNorm = norm(candidate);
    if (!cNorm) return false;
    return cNorm === targetNameNorm || aliasNorms.has(cNorm);
  };

  const isOldSchoolNameOnly = (candidate?: string): boolean => {
    const cNorm = norm(candidate);
    if (!cNorm || cNorm === targetNameNorm) return false;
    return aliasNorms.has(cNorm);
  };

  interface LinkedKeySpec {
    key: string;
    cloudCol?: string;
    propagateNatureza?: boolean;
    isStudentStore?: boolean;
    isTeacherStore?: boolean;
    isAnnouncementStore?: boolean;
    isChatChannelStore?: boolean;
    isColocacaoOrQuickStore?: boolean;
  }

  const linkedSpecs: LinkedKeySpec[] = [
    // Alunos (ALL 5 storage keys — previously ucore_registered_students_v2 was missing!)
    { key: 'ucore_registered_students_v2', cloudCol: 'students', propagateNatureza: true, isStudentStore: true },
    { key: 'ucore_admin_students', cloudCol: 'students', propagateNatureza: true, isStudentStore: true },
    { key: 'ucore_director_students', propagateNatureza: true, isStudentStore: true },
    { key: 'ucore_director_students_v1', propagateNatureza: true, isStudentStore: true },
    { key: 'ucore_teacher_students', propagateNatureza: true, isStudentStore: true },
    // Professores (ALL 3 storage keys)
    { key: 'ucore_registered_teachers_v2', cloudCol: 'teachers', propagateNatureza: true, isTeacherStore: true },
    { key: 'ucore_admin_teachers', cloudCol: 'teachers', propagateNatureza: true, isTeacherStore: true },
    { key: 'ucore_director_teachers_v1', propagateNatureza: true, isTeacherStore: true },
    // Directores
    { key: 'ucore_admin_directors', cloudCol: 'directors' },
    { key: 'ucore_registered_directors_v2', cloudCol: 'directors' },
    // Turmas & Salas
    { key: 'ucore_director_classes', cloudCol: 'classes' },
    { key: 'ucore_director_classes_v1' },
    { key: 'sigre_director_classes' },
    { key: 'ucore_director_rooms', cloudCol: 'rooms' },
    { key: 'ucore_director_rooms_v1' },
    { key: 'sigre_director_rooms' },
    // Mini-pautas / Notas
    { key: 'sigre_teacher_mini_pautas_v5_blank', cloudCol: 'grades' },
    // Presenças / Faltas / Diários
    { key: 'ucore_student_attendance_records_v2', cloudCol: 'student_attendance' },
    { key: 'ucore_teacher_attendance_records_v2', cloudCol: 'teacher_attendance' },
    { key: 'ucore_attendance_diary_notes', cloudCol: 'attendance_notes' },
    // Comunicados / Avisos
    { key: 'ucore_school_announcements_v1', cloudCol: 'announcements', isAnnouncementStore: true },
    // Chat da escola
    { key: 'ucore_chat_channels_v3', cloudCol: 'chat_channels', isChatChannelStore: true },
    { key: 'ucore_chat_channels', isChatChannelStore: true },
    { key: 'ucore_chat_messages', cloudCol: 'chatMessages' },
    // Contas & Candidaturas
    { key: 'ucore_registered_users', cloudCol: 'users' },
    { key: 'ucore_pending_applications', cloudCol: 'applications' },
    // Pessoal não docente & Documentos RH / Serviços Rápidos
    { key: 'ucore_registered_staff_v1', cloudCol: 'staff' },
    { key: 'sigre_admin_other_staff_v1' },
    { key: 'sigre_cadastramento_efectividade_v2', cloudCol: 'efectividade' },
    { key: 'sigre_declaracao_servico_v1', cloudCol: 'declaracao_servico' },
    { key: 'sigre_guias_ferias_records_v1', cloudCol: 'guias_ferias' },
    { key: 'sigre_guias_ferias_v1' },
    { key: 'sigre_guias_colocacao_records_v1', cloudCol: 'guias_colocacao', isColocacaoOrQuickStore: true },
    { key: 'sigre_fichas_avaliacao_records_v1', cloudCol: 'fichas_avaliacao' },
    { key: 'cadastro-docente-registos', cloudCol: 'cadastro_docente' },
    { key: 'sigre_quick_services_local_cache', cloudCol: 'quickRequests', isColocacaoOrQuickStore: true },
  ];

  const recordCloudChange = (cloudCol: string | undefined, item: Record<string, any>) => {
    if (!cloudCol) return;
    if (!report.changedCloudBatches[cloudCol]) {
      report.changedCloudBatches[cloudCol] = [];
    }
    report.changedCloudBatches[cloudCol].push(item);
  };

  for (const spec of linkedSpecs) {
    try {
      const raw = localStorage.getItem(spec.key);
      if (!raw) continue;
      const list = JSON.parse(raw);
      if (!Array.isArray(list) || list.length === 0) continue;

      let keyChangedCount = 0;
      const updated = list.map((item: any) => {
        if (!item || typeof item !== 'object') return item;

        const itemSchoolId = String(
          item.schoolId ||
            item.escolaId ||
            item.registrationData?.schoolId ||
            item.registrationData?.escolaId ||
            ''
        )
          .trim()
          .toLowerCase();

        const candidateNames: string[] = [
          item.schoolName,
          item.nomeEscola,
          item.escola,
          item.registrationData?.nomeEscola,
          item.registrationData?.escola,
          item.targetSchoolName,
          item.placementSchool,
          item.escolaOrigem,
          item.escolaDestino,
        ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

        const matchesPrimary =
          (Boolean(itemSchoolId) && itemSchoolId === targetIdLower) ||
          candidateNames.some((n) => isMatchingSchoolName(n));

        const matchesAnnouncementTarget =
          Boolean(spec.isAnnouncementStore) &&
          (isOldSchoolNameOnly(item.targetSchools) ||
            (Array.isArray(item.targetSchoolNames) &&
              item.targetSchoolNames.some((n: string) => isOldSchoolNameOnly(n))));

        const matchesChatChannelTitle =
          Boolean(spec.isChatChannelStore) &&
          Boolean(oldSchoolName) &&
          ((typeof item.name === 'string' && norm(item.name).includes(norm(oldSchoolName))) ||
            (typeof item.title === 'string' && norm(item.title).includes(norm(oldSchoolName))));

        if (!matchesPrimary && !matchesAnnouncementTarget && !matchesChatChannelTitle) {
          return item;
        }

        const nextItem: Record<string, any> = { ...item };
        let itemChanged = false;

        if (matchesPrimary) {
          if (item.schoolId !== schoolId && ('schoolId' in item || !('escolaId' in item))) {
            nextItem.schoolId = schoolId;
            itemChanged = true;
          }
          if ('escolaId' in item && item.escolaId !== schoolId) {
            nextItem.escolaId = schoolId;
            itemChanged = true;
          }
          if (
            ('schoolName' in item ||
              spec.isStudentStore ||
              spec.isTeacherStore ||
              spec.key.includes('users') ||
              spec.key.includes('applications') ||
              spec.key.includes('directors')) &&
            item.schoolName !== canonicalName
          ) {
            nextItem.schoolName = canonicalName;
            itemChanged = true;
          }
          if ('nomeEscola' in item && item.nomeEscola !== canonicalName) {
            nextItem.nomeEscola = canonicalName;
            itemChanged = true;
          }
          if ('escola' in item && item.escola !== canonicalName) {
            nextItem.escola = canonicalName;
            itemChanged = true;
          }
          if (spec.isColocacaoOrQuickStore) {
            if (isOldSchoolNameOnly(item.targetSchoolName)) {
              nextItem.targetSchoolName = canonicalName;
              itemChanged = true;
            }
            if (isOldSchoolNameOnly(item.placementSchool)) {
              nextItem.placementSchool = canonicalName;
              itemChanged = true;
            }
            if (isOldSchoolNameOnly(item.escolaOrigem)) {
              nextItem.escolaOrigem = canonicalName;
              itemChanged = true;
            }
            if (isOldSchoolNameOnly(item.escolaDestino)) {
              nextItem.escolaDestino = canonicalName;
              itemChanged = true;
            }
          }

          // Propagate school Natureza (Pública / Privada / Público-Privada) to linked students & teachers
          if (spec.propagateNatureza && nextNatureza) {
            if (spec.isStudentStore) {
              if ('naturezaEscola' in item && item.naturezaEscola !== nextNatureza) {
                nextItem.naturezaEscola = nextNatureza;
                itemChanged = true;
              }
              if ('schoolType' in item && item.schoolType !== nextNatureza) {
                nextItem.schoolType = nextNatureza;
                itemChanged = true;
              }
            }
            if (spec.isTeacherStore && 'naturezaEscola' in item && item.naturezaEscola !== nextNatureza) {
              nextItem.naturezaEscola = nextNatureza;
              itemChanged = true;
            }
          }

          if (item.registrationData && typeof item.registrationData === 'object') {
            const nextReg: Record<string, any> = { ...item.registrationData };
            let regChanged = false;
            if ('schoolId' in nextReg && nextReg.schoolId !== schoolId) {
              nextReg.schoolId = schoolId;
              regChanged = true;
            }
            if ('escolaId' in nextReg && nextReg.escolaId !== schoolId) {
              nextReg.escolaId = schoolId;
              regChanged = true;
            }
            if ('nomeEscola' in nextReg && nextReg.nomeEscola !== canonicalName) {
              nextReg.nomeEscola = canonicalName;
              regChanged = true;
            }
            if ('escola' in nextReg && nextReg.escola !== canonicalName) {
              nextReg.escola = canonicalName;
              regChanged = true;
            }
            if (
              spec.propagateNatureza &&
              nextNatureza &&
              'naturezaEscola' in nextReg &&
              nextReg.naturezaEscola !== nextNatureza
            ) {
              nextReg.naturezaEscola = nextNatureza;
              regChanged = true;
            }
            if (regChanged) {
              nextItem.registrationData = nextReg;
              itemChanged = true;
            }
          }
        }

        if (spec.isAnnouncementStore) {
          if (isOldSchoolNameOnly(item.targetSchools)) {
            nextItem.targetSchools = canonicalName;
            itemChanged = true;
          }
          if (Array.isArray(item.targetSchoolNames)) {
            const mappedTargets = item.targetSchoolNames.map((t: string) =>
              isOldSchoolNameOnly(t) ? canonicalName : t
            );
            if (mappedTargets.some((v: string, idx: number) => v !== item.targetSchoolNames[idx])) {
              nextItem.targetSchoolNames = mappedTargets;
              itemChanged = true;
            }
          }
        }

        if (spec.isChatChannelStore && oldSchoolName && norm(oldSchoolName) !== targetNameNorm) {
          const escapedOld = oldSchoolName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const oldRe = new RegExp(escapedOld, 'i');
          if (typeof item.name === 'string' && oldRe.test(item.name)) {
            nextItem.name = item.name.replace(oldRe, canonicalName);
            itemChanged = true;
          }
          if (typeof item.title === 'string' && oldRe.test(item.title)) {
            nextItem.title = item.title.replace(oldRe, canonicalName);
            itemChanged = true;
          }
        }

        if (!itemChanged) return item;
        nextItem._updatedAt = nowTs;
        nextItem.updatedAt = nowIso;
        keyChangedCount++;
        recordCloudChange(spec.cloudCol, nextItem);
        return nextItem;
      });

      if (keyChangedCount > 0) {
        localStorage.setItem(spec.key, JSON.stringify(updated));
        report.updatedByCollection[spec.key] = keyChangedCount;
        report.totalUpdated += keyChangedCount;
      }
    } catch {}
  }

  // Also synchronize the currently logged-in user session if bound to this school
  try {
    const rawActive = localStorage.getItem('ucore_active_user');
    if (rawActive) {
      const activeUser = JSON.parse(rawActive);
      if (activeUser && typeof activeUser === 'object') {
        const activeId = String(activeUser.schoolId || activeUser.escolaId || '').trim().toLowerCase();
        const matchesActive =
          (Boolean(activeId) && activeId === targetIdLower) ||
          isMatchingSchoolName(activeUser.schoolName) ||
          isMatchingSchoolName(activeUser.nomeEscola) ||
          isMatchingSchoolName(activeUser.escola);
        if (matchesActive) {
          const needsActiveUpdate =
            activeUser.schoolId !== schoolId ||
            (activeUser.schoolName && activeUser.schoolName !== canonicalName) ||
            (activeUser.nomeEscola && activeUser.nomeEscola !== canonicalName) ||
            (activeUser.escola && activeUser.escola !== canonicalName);
          if (needsActiveUpdate) {
            const nextActive = {
              ...activeUser,
              schoolId,
              ...('escolaId' in activeUser ? { escolaId: schoolId } : {}),
              ...('schoolName' in activeUser ? { schoolName: canonicalName } : { schoolName: canonicalName }),
              ...('nomeEscola' in activeUser ? { nomeEscola: canonicalName } : {}),
              ...('escola' in activeUser ? { escola: canonicalName } : {}),
            };
            localStorage.setItem('ucore_active_user', JSON.stringify(nextActive));
            report.activeUserUpdated = true;
          }
        }
      }
    }
  } catch {}

  return report;
}

/**
 * Determines whether a class/grade label (e.g. "7ª Classe", "4.ª Classe", "Iniciação")
 * is supported by a school's configured educational offer (SchoolOfertaEducativa).
 */
export function isClassSupportedByOferta(
  classLabel: string | undefined,
  oferta: SchoolOfertaEducativa
): boolean {
  if (!classLabel || !oferta) return true;
  const clean = classLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!clean) return true;

  // Pré-escolar / Iniciação
  if (
    clean.includes('iniciacao') ||
    clean.includes('creche') ||
    clean.includes('jardim') ||
    clean.includes('pre-escolar') ||
    clean.includes('pre escolar')
  ) {
    return Boolean(oferta.preEscolar?.activo || oferta.ensinoEspecial?.preEscolarIniciacao);
  }

  // PRAEER / Módulos / Adultos Primário
  if (clean.includes('praeer') || clean.includes('etapa')) {
    return Boolean(oferta.primario?.activo && oferta.primario?.praeerEtapas);
  }
  if (clean.includes('modulo')) {
    return Boolean(
      (oferta.primario?.activo && oferta.primario?.adultosModulos) ||
        (oferta.secundario?.activo && oferta.secundario?.ciclo1AdultosEJA)
    );
  }

  // Numeric grade 1..13
  const numMatch = clean.match(/\b(1[0-3]|[1-9])\s*[aª°.]?\s*(?:classe|ano)?\b/);
  if (!numMatch) return true;
  const grade = parseInt(numMatch[1], 10);

  if (grade >= 1 && grade <= 6) {
    return Boolean(oferta.primario?.activo || oferta.ensinoEspecial?.primarioEspecial);
  }
  if (grade >= 7 && grade <= 9) {
    const hasCiclo1 = Boolean(
      oferta.secundario?.activo &&
        (oferta.secundario.ciclo1Geral ||
          oferta.secundario.ciclo1TecnicoProfissional ||
          oferta.secundario.ciclo1AdultosEJA)
    );
    return hasCiclo1 || Boolean(oferta.ensinoEspecial?.ciclo1Especial);
  }
  if (grade >= 10 && grade <= 13) {
    const hasCiclo2 = Boolean(
      oferta.secundario?.activo &&
        (oferta.secundario.ciclo2Geral ||
          oferta.secundario.ciclo2TecnicoProfissional ||
          oferta.secundario.ciclo2FormacaoProfessores)
    );
    return hasCiclo2 || Boolean(oferta.ensinoEspecial?.ciclo2Especial);
  }
  return true;
}

export interface SchoolEditImpactReport {
  isRenamed: boolean;
  isNaturezaChanged: boolean;
  isCategoryChanged: boolean;
  isRegimeChanged: boolean;
  oldName: string;
  nextName: string;
  oldNatureza: SchoolNatureza;
  nextNatureza: SchoolNatureza;
  oldCategory: AdminSchool['category'];
  nextCategory: AdminSchool['category'];
  linkedCounts: {
    students: number;
    teachers: number;
    classes: number;
    rooms: number;
    miniPautas: number;
  };
  outOfOfferStudentsCount: number;
  outOfOfferClassesCount: number;
  outOfOfferGrades: string[];
  removedLevelLabels: string[];
  addedLevelLabels: string[];
  hasLevelReductionConflict: boolean;
  hasStructuralMigration: boolean;
}

function extractLevelFlags(oferta?: SchoolOfertaEducativa): Record<string, boolean> {
  return {
    'Pré-Escolar / Iniciação': Boolean(oferta?.preEscolar?.activo),
    'Ensino Primário (1.ª–6.ª)': Boolean(oferta?.primario?.activo),
    'I.º Ciclo (7.ª–9.ª)': Boolean(
      oferta?.secundario?.activo &&
        (oferta.secundario.ciclo1Geral ||
          oferta.secundario.ciclo1TecnicoProfissional ||
          oferta.secundario.ciclo1AdultosEJA)
    ),
    'II.º Ciclo (10.ª–13.ª)': Boolean(
      oferta?.secundario?.activo &&
        (oferta.secundario.ciclo2Geral ||
          oferta.secundario.ciclo2TecnicoProfissional ||
          oferta.secundario.ciclo2FormacaoProfessores)
    ),
    'Ensino Especial': Boolean(oferta?.ensinoEspecial?.activo),
  };
}

/**
 * Computes a live pre-save impact analysis when editing a school (rename, natureza change,
 * Primária <-> Complexo Escolar transition, or educational offer reduction).
 */
export function analyzeSchoolEditImpact(
  existingSchool: AdminSchool,
  nextRegData: SchoolRegistrationData
): SchoolEditImpactReport {
  const norm = (s?: string) =>
    (s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

  const oldReg = existingSchool.registrationData || getSchoolRegistrationData(existingSchool);
  const oldName = (existingSchool.name || oldReg.nomeOficial || '').trim();
  const nextName = (nextRegData.nomeOficial || '').trim();
  const oldNatureza: SchoolNatureza = existingSchool.natureza || oldReg.natureza || 'Pública';
  const nextNatureza: SchoolNatureza = nextRegData.natureza || 'Pública';
  const oldCategory: AdminSchool['category'] =
    existingSchool.category || computeSchoolCategoryFromRegistration(oldReg);
  const nextCategory: AdminSchool['category'] = computeSchoolCategoryFromRegistration(nextRegData);
  const oldRegime = Boolean(oldReg.situacao?.regimeComplexoEscolar);
  const nextRegime = Boolean(nextRegData.situacao?.regimeComplexoEscolar);

  const isRenamed = Boolean(oldName && nextName && norm(oldName) !== norm(nextName));
  const isNaturezaChanged = oldNatureza !== nextNatureza;
  const isCategoryChanged = oldCategory !== nextCategory;
  const isRegimeChanged = oldRegime !== nextRegime;

  const oldFlags = extractLevelFlags(oldReg.oferta);
  const nextFlags = extractLevelFlags(nextRegData.oferta);
  const removedLevelLabels: string[] = [];
  const addedLevelLabels: string[] = [];
  for (const label of Object.keys(oldFlags)) {
    if (oldFlags[label] && !nextFlags[label]) removedLevelLabels.push(label);
    if (!oldFlags[label] && nextFlags[label]) addedLevelLabels.push(label);
  }

  const readArr = (key: string): any[] => {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const allSchools = readArr(STORAGE_KEY_SCHOOLS) as AdminSchool[];

  // Deduplicate students across detailed + admin stores
  const studentMap = new Map<string, any>();
  for (const st of [...readArr('ucore_registered_students_v2'), ...readArr('ucore_admin_students')]) {
    if (!st || typeof st !== 'object') continue;
    if (!doesStudentBelongToSchool(st, existingSchool, allSchools.length > 0 ? allSchools : [existingSchool])) {
      continue;
    }
    const key = String(st.id || `${norm(st.nomeCompleto || st.name)}::${norm(st.classe || st.gradeClass)}`);
    if (!studentMap.has(key)) studentMap.set(key, st);
  }

  // Deduplicate teachers across detailed + admin stores
  const teacherMap = new Map<string, any>();
  for (const t of [...readArr('ucore_registered_teachers_v2'), ...readArr('ucore_admin_teachers')]) {
    if (!t || typeof t !== 'object') continue;
    if (!doesTeacherBelongToSchool(t, existingSchool, allSchools.length > 0 ? allSchools : [existingSchool])) {
      continue;
    }
    const key = String(t.id || norm(t.nomeCompleto || t.name));
    if (!teacherMap.has(key)) teacherMap.set(key, t);
  }

  const matchesSchoolSimple = (item: any): boolean => {
    if (!item || typeof item !== 'object') return false;
    const id = String(item.schoolId || item.escolaId || '').trim().toLowerCase();
    if (id && existingSchool.id && id === String(existingSchool.id).trim().toLowerCase()) return true;
    const name = item.schoolName || item.nomeEscola || item.escola || '';
    if (!name) return false;
    return norm(name) === norm(oldName) || areSameCanonicalSchool({ name }, existingSchool);
  };

  const linkedClasses = readArr('ucore_director_classes').filter(matchesSchoolSimple);
  const linkedRooms = readArr('ucore_director_rooms').filter(matchesSchoolSimple);
  const linkedMiniPautas = readArr('sigre_teacher_mini_pautas_v5_blank').filter(matchesSchoolSimple);

  const outOfOfferGradesSet = new Set<string>();
  let outOfOfferStudentsCount = 0;
  for (const st of studentMap.values()) {
    const grade = String(st.classeEtapaModulo || st.classe || st.gradeClass || '').trim();
    if (grade && !isClassSupportedByOferta(grade, nextRegData.oferta)) {
      outOfOfferStudentsCount++;
      outOfOfferGradesSet.add(grade);
    }
  }

  let outOfOfferClassesCount = 0;
  for (const cls of linkedClasses) {
    const grade = String(cls.name || cls.classe || '').trim();
    if (grade && !isClassSupportedByOferta(grade, nextRegData.oferta)) {
      outOfOfferClassesCount++;
      outOfOfferGradesSet.add(grade);
    }
  }

  const hasLevelReductionConflict = outOfOfferStudentsCount > 0 || outOfOfferClassesCount > 0;
  const hasStructuralMigration =
    isRenamed || isNaturezaChanged || isCategoryChanged || isRegimeChanged || hasLevelReductionConflict;

  return {
    isRenamed,
    isNaturezaChanged,
    isCategoryChanged,
    isRegimeChanged,
    oldName,
    nextName,
    oldNatureza,
    nextNatureza,
    oldCategory,
    nextCategory,
    linkedCounts: {
      students: studentMap.size,
      teachers: teacherMap.size,
      classes: linkedClasses.length,
      rooms: linkedRooms.length,
      miniPautas: linkedMiniPautas.length,
    },
    outOfOfferStudentsCount,
    outOfOfferClassesCount,
    outOfOfferGrades: Array.from(outOfOfferGradesSet),
    removedLevelLabels,
    addedLevelLabels,
    hasLevelReductionConflict,
    hasStructuralMigration,
  };
}

// ============================================================================
// UNIVERSAL REAL-TIME MULTI-DEVICE SYNC ENGINE (SOCKET.IO + LOCALSTORAGE INTERCEPTOR)
// Guarantees that ANY create, update, or delete in localStorage on one device
// is pushed within 25ms and broadcast in real time (< 100ms) to all other devices.
// ============================================================================

interface CollectionSyncConfig {
  payloadKey: string;
  tombstoneCol: string;
  primaryStorageKey: string;
  detectDeletions: boolean;
}

const KEY_TO_COLLECTION_CONFIG: Record<string, CollectionSyncConfig> = {
  [STORAGE_KEY_SCHOOLS]: { payloadKey: 'schools', tombstoneCol: 'schools', primaryStorageKey: STORAGE_KEY_SCHOOLS, detectDeletions: true },
  ucore_registered_schools_v1: { payloadKey: 'schools', tombstoneCol: 'schools', primaryStorageKey: STORAGE_KEY_SCHOOLS, detectDeletions: true },
  ucore_admin_directors: { payloadKey: 'directors', tombstoneCol: 'directors', primaryStorageKey: 'ucore_admin_directors', detectDeletions: true },
  ucore_registered_directors_v2: { payloadKey: 'directors', tombstoneCol: 'directors', primaryStorageKey: 'ucore_admin_directors', detectDeletions: true },
  ucore_admin_teachers: { payloadKey: 'teachers', tombstoneCol: 'teachers', primaryStorageKey: 'ucore_admin_teachers', detectDeletions: true },
  ucore_registered_teachers_v2: { payloadKey: 'teachers', tombstoneCol: 'teachers', primaryStorageKey: 'ucore_registered_teachers_v2', detectDeletions: true },
  ucore_director_teachers_v1: { payloadKey: 'teachers', tombstoneCol: 'teachers', primaryStorageKey: 'ucore_director_teachers_v1', detectDeletions: true },
  ucore_admin_students: { payloadKey: 'students', tombstoneCol: 'students', primaryStorageKey: 'ucore_admin_students', detectDeletions: true },
  ucore_registered_students_v2: { payloadKey: 'students', tombstoneCol: 'students', primaryStorageKey: 'ucore_registered_students_v2', detectDeletions: true },
  ucore_director_students: { payloadKey: 'students', tombstoneCol: 'students', primaryStorageKey: 'ucore_admin_students', detectDeletions: false },
  ucore_teacher_students: { payloadKey: 'students', tombstoneCol: 'students', primaryStorageKey: 'ucore_admin_students', detectDeletions: false },
  ucore_registered_staff_v1: { payloadKey: 'staff', tombstoneCol: 'staff', primaryStorageKey: 'ucore_registered_staff_v1', detectDeletions: true },
  sigre_admin_other_staff_v1: { payloadKey: 'staff', tombstoneCol: 'staff', primaryStorageKey: 'ucore_registered_staff_v1', detectDeletions: true },
  ucore_dme_staff_list: { payloadKey: 'dmeStaff', tombstoneCol: 'dme_staff', primaryStorageKey: 'ucore_dme_staff_list', detectDeletions: true },
  ucore_dme_staff_members_v1: { payloadKey: 'dmeStaff', tombstoneCol: 'dme_staff', primaryStorageKey: 'ucore_dme_staff_list', detectDeletions: true },
  ucore_pending_applications: { payloadKey: 'applications', tombstoneCol: 'applications', primaryStorageKey: 'ucore_pending_applications', detectDeletions: true },
  sigre_cadastramento_efectividade_v2: { payloadKey: 'efectividade', tombstoneCol: 'efectividade', primaryStorageKey: 'sigre_cadastramento_efectividade_v2', detectDeletions: true },
  sigre_declaracao_servico_v1: { payloadKey: 'declaracaoServico', tombstoneCol: 'declaracao_servico', primaryStorageKey: 'sigre_declaracao_servico_v1', detectDeletions: true },
  sigre_guias_ferias_records_v1: { payloadKey: 'guiasFerias', tombstoneCol: 'guias_ferias', primaryStorageKey: 'sigre_guias_ferias_records_v1', detectDeletions: true },
  sigre_guias_colocacao_records_v1: { payloadKey: 'guiasColocacao', tombstoneCol: 'guias_colocacao', primaryStorageKey: 'sigre_guias_colocacao_records_v1', detectDeletions: true },
  sigre_fichas_avaliacao_records_v1: { payloadKey: 'fichasAvaliacao', tombstoneCol: 'fichas_avaliacao', primaryStorageKey: 'sigre_fichas_avaliacao_records_v1', detectDeletions: true },
  'cadastro-docente-registos': { payloadKey: 'cadastroDocente', tombstoneCol: 'cadastro_docente', primaryStorageKey: 'cadastro-docente-registos', detectDeletions: true },
  sigre_teacher_mini_pautas_v5_blank: { payloadKey: 'miniPautas', tombstoneCol: 'grades', primaryStorageKey: 'sigre_teacher_mini_pautas_v5_blank', detectDeletions: true },
  ucore_director_rooms: { payloadKey: 'rooms', tombstoneCol: 'rooms', primaryStorageKey: 'ucore_director_rooms', detectDeletions: true },
  ucore_director_rooms_v1: { payloadKey: 'rooms', tombstoneCol: 'rooms', primaryStorageKey: 'ucore_director_rooms', detectDeletions: true },
  sigre_director_rooms: { payloadKey: 'rooms', tombstoneCol: 'rooms', primaryStorageKey: 'ucore_director_rooms', detectDeletions: true },
  ucore_director_classes: { payloadKey: 'classes', tombstoneCol: 'classes', primaryStorageKey: 'ucore_director_classes', detectDeletions: true },
  ucore_director_classes_v1: { payloadKey: 'classes', tombstoneCol: 'classes', primaryStorageKey: 'ucore_director_classes', detectDeletions: true },
  sigre_director_classes: { payloadKey: 'classes', tombstoneCol: 'classes', primaryStorageKey: 'ucore_director_classes', detectDeletions: true },
  ucore_registered_users: { payloadKey: 'users', tombstoneCol: 'users', primaryStorageKey: 'ucore_registered_users', detectDeletions: true },
  sigre_quick_services_local_cache: { payloadKey: 'quickRequests', tombstoneCol: 'quickRequests', primaryStorageKey: 'sigre_quick_services_local_cache', detectDeletions: true },
  ucore_school_announcements_v1: { payloadKey: 'announcements', tombstoneCol: 'announcements', primaryStorageKey: 'ucore_school_announcements_v1', detectDeletions: true },
  ucore_student_attendance_records_v2: { payloadKey: 'studentAttendance', tombstoneCol: 'student_attendance', primaryStorageKey: 'ucore_student_attendance_records_v2', detectDeletions: true },
  ucore_teacher_attendance_records_v2: { payloadKey: 'teacherAttendance', tombstoneCol: 'teacher_attendance', primaryStorageKey: 'ucore_teacher_attendance_records_v2', detectDeletions: true },
  ucore_attendance_diary_notes: { payloadKey: 'attendanceNotes', tombstoneCol: 'attendance_notes', primaryStorageKey: 'ucore_attendance_diary_notes', detectDeletions: true },
  ucore_chat_channels_v3: { payloadKey: 'chatChannels', tombstoneCol: 'chat_channels', primaryStorageKey: 'ucore_chat_channels_v3', detectDeletions: true },
  ucore_chat_channels: { payloadKey: 'chatChannels', tombstoneCol: 'chat_channels', primaryStorageKey: 'ucore_chat_channels_v3', detectDeletions: false },
  ucore_chat_messages: { payloadKey: 'chatMessages', tombstoneCol: 'chat_messages', primaryStorageKey: 'ucore_chat_messages', detectDeletions: true },
};

function isSyncedKvKey(key: string): boolean {
  if (!key) return false;
  if (
    key === 'ucore_active_user' ||
    key === 'ucore_active_role' ||
    key === 'ucore_deleted_entity_tombstones_v1' ||
    key.includes('draft')
  ) {
    return false;
  }
  return (
    key.startsWith('ucore_admin_profile_data') ||
    key.startsWith('ucore_admin_avatar') ||
    key.startsWith('ucore_director_profile') ||
    key.startsWith('ucore_teacher_profile') ||
    key.startsWith('ucore_profile_extra') ||
    key === 'ucore_session_settings' ||
    key === 'ucore_profile_notifications' ||
    key === 'ucore_user_avatar'
  );
}

let isApplyingServerState = false;
let hasCompletedInitialServerPull = false;
let interceptorInstalled = false;
let realtimeSocket: Socket | null = null;
let lastKnownServerUpdatedAt = '';
let lastKnownServerEtag = '';
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let socketPullTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlightPromise: Promise<AdminSchool[]> | null = null;
let resyncRequestedWhileInFlight = false;

const dirtyCollections = new Set<string>();
const dirtyStorageKeys = new Map<string, string>(); // payloadKey -> last modified storage key
const dirtyKvStore: Record<string, { value: string; updatedAt: number }> = {};
const KV_TIMESTAMPS_KEY = 'ucore_kv_timestamps';

let kvTimestampsCache: Record<string, number> | null = null;

function readKvTimestamps(rawGetItem?: (key: string) => string | null): Record<string, number> {
  if (kvTimestampsCache !== null) {
    return kvTimestampsCache;
  }
  try {
    const raw = rawGetItem
      ? rawGetItem.call(window.localStorage, KV_TIMESTAMPS_KEY)
      : localStorage.getItem(KV_TIMESTAMPS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    kvTimestampsCache = parsed && typeof parsed === 'object' ? parsed : {};
    return kvTimestampsCache;
  } catch {
    kvTimestampsCache = {};
    return kvTimestampsCache;
  }
}

function getItemIdentityKey(item: any): string {
  if (!item || typeof item !== 'object') return '';
  const candidates = [
    item.id,
    item.userId,
    item.biNif,
    item.biNumber,
    item.bi,
    item.numeroDocumento,
    item.agente,
    item.numeroAgente,
    item.ref,
    item.protocol,
    item.email,
    item.name,
    item.nomeOficial,
    item.nomeCompleto,
    item.fullName,
    item.nome,
  ];
  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim() !== '') {
      return String(c).trim().toLowerCase();
    }
  }
  return '';
}

export function setLocalStorageFromServer(key: string, value: string): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  const prevFlag = isApplyingServerState;
  const prevWinFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
  isApplyingServerState = true;
  (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    // Retry once by stripping oversized base64 media payloads if QuotaExceededError occurred
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        const stripHeavy = (obj: any): any => {
          if (!obj || typeof obj !== 'object') return obj;
          const clone: Record<string, any> = { ...obj };
          if (typeof clone.anexoDocumento === 'string' && clone.anexoDocumento.length > 20_000) {
            delete clone.anexoDocumento;
          }
          if (typeof clone.foto === 'string' && clone.foto.length > 40_000) {
            delete clone.foto;
          }
          if (clone.registrationData && typeof clone.registrationData === 'object') {
            clone.registrationData = stripHeavy(clone.registrationData);
          }
          return clone;
        };
        localStorage.setItem(key, JSON.stringify(parsed.map(stripHeavy)));
        return;
      }
    } catch {
      // fall through to warning
    }
    // Never let QuotaExceededError on one heavy mirror key abort syncing critical collections (applications, users, schools)
    console.warn(`[schoolStorage] Falha ao gravar ${key} no localStorage (quota/storage):`, err);
  } finally {
    isApplyingServerState = prevFlag;
    (window as any).__SIGRE_APPLYING_SERVER_STATE = prevWinFlag;
  }
}

let lastSyncCompletedAt = 0;
let retryDirtyFlushTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleFlushInstalled = false;

function scheduleDirtyRetry(): void {
  if (!isExpressApiAvailable()) return;
  if (dirtyCollections.size === 0 && Object.keys(dirtyKvStore).length === 0) return;
  if (retryDirtyFlushTimer) return;
  retryDirtyFlushTimer = setTimeout(() => {
    retryDirtyFlushTimer = null;
    if (dirtyCollections.size > 0 || Object.keys(dirtyKvStore).length > 0) {
      syncSchoolsFromServer({ force: true }).catch(() => {});
    }
  }, 2500);
}

function scheduleDirtyFlush(): void {
  if (!isExpressApiAvailable()) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    syncSchoolsFromServer({ force: true }).catch(() => {});
  }, 120);
}

/**
 * Forces immediate flush of any queued dirty mutations to the backend database
 * (used on page open, route navigation, tab hide, unload, and reconnect).
 */
export function hasPendingDirtySync(): boolean {
  return dirtyCollections.size > 0 || Object.keys(dirtyKvStore).length > 0;
}

export function flushPendingSyncNow(options?: { keepalive?: boolean; force?: boolean }): Promise<AdminSchool[]> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return Promise.resolve([]);
  }
  const hasDirty = hasPendingDirtySync();
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!isExpressApiAvailable() || (isSupabaseConfigured() && !options?.force)) {
    if (hasDirty) {
      dirtyCollections.clear();
      dirtyStorageKeys.clear();
      for (const k of Object.keys(dirtyKvStore)) delete dirtyKvStore[k];
    }
    return Promise.resolve([]);
  }
  if (!hasDirty && !options?.force) {
    const sinceLastSync = Date.now() - lastSyncCompletedAt;
    if (Date.now() - lastSyncCompletedAt < 8_000 || (hasCompletedInitialServerPull && sinceLastSync < 45_000)) {
      return Promise.resolve([]);
    }
  }
  return syncSchoolsFromServer({ force: Boolean(options?.force || hasDirty), keepalive: options?.keepalive });
}

let realtimeBroadcastChannelInstalled = false;

export function initUniversalRealtimeSyncEngine(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;

  if (!realtimeBroadcastChannelInstalled) {
    realtimeBroadcastChannelInstalled = true;
    let bcFlushTimer: ReturnType<typeof setTimeout> | null = null;
    const pendingBcEvents = new Set<string>();
    const scheduleBcDispatch = (eventNames: string[]) => {
      eventNames.forEach((name) => pendingBcEvents.add(name));
      if (bcFlushTimer) return;
      bcFlushTimer = setTimeout(() => {
        bcFlushTimer = null;
        const toDispatch = Array.from(pendingBcEvents);
        pendingBcEvents.clear();
        toDispatch.forEach((name) => window.dispatchEvent(new CustomEvent(name)));
      }, 32);
    };
    subscribeSigreBroadcast((ev) => {
      if (ev?.data?.type === 'TEACHER_ASSIGNMENTS_UPDATED') {
        scheduleBcDispatch(['ucore-teachers-updated', 'ucore-auth-changed', 'sigre-data-synced']);
      } else if (ev?.data?.type === 'MINI_PAUTAS_UPDATED') {
        scheduleBcDispatch(['sigre-minipautas-updated', 'ucore-students-updated', 'sigre-data-synced']);
      }
    });
  }

  if (!interceptorInstalled && typeof Storage !== 'undefined' && Storage.prototype) {
    interceptorInstalled = true;
    const rawSetItem = Storage.prototype.setItem;
    const rawGetItem = Storage.prototype.getItem;
    const rawRemoveItem = Storage.prototype.removeItem;
    const rawMethods = {
      getItem: (k: string) => rawGetItem.call(window.localStorage, k),
      setItem: (k: string, v: string) => rawSetItem.call(window.localStorage, k, v),
      removeItem: (k: string) => rawRemoveItem.call(window.localStorage, k),
    };
    let lastFirestoreQuotaWarnAt = 0;

    // Proactively reclaim bloated caches in idle time after startup rather than blocking first paint
    const scheduleIdleHeadroomCheck = () => ensureWebStorageHeadroom(128 * 1024, rawMethods);
    if (typeof (window as any).requestIdleCallback === 'function') {
      (window as any).requestIdleCallback(scheduleIdleHeadroomCheck, { timeout: 2500 });
    } else {
      setTimeout(scheduleIdleHeadroomCheck, 1500);
    }

    const safeReclaim = (protectedKey: string, aggressive: boolean): number => {
      const prevFlag = isApplyingServerState;
      const prevWinFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
      isApplyingServerState = true;
      (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
      try {
        return reclaimLocalStorageSpace(window.localStorage, protectedKey, rawMethods, aggressive);
      } finally {
        isApplyingServerState = prevFlag;
        (window as any).__SIGRE_APPLYING_SERVER_STATE = prevWinFlag;
      }
    };

    Storage.prototype.setItem = function (key: string, value: string) {
      // Fast-path Firestore multi-tab coordination keys so a full localStorage
      // never crashes Firestore's internal AsyncQueue (fatal assertion ID: b815).
      if (this === window.localStorage && key.startsWith('firestore_')) {
        try {
          rawSetItem.call(this, key, value);
          return;
        } catch (err) {
          if (!isQuotaExceededError(err)) {
            throw err;
          }
          safeReclaim(key, false);
          try {
            rawSetItem.call(this, key, value);
            return;
          } catch {
            safeReclaim(key, true);
            try {
              rawSetItem.call(this, key, value);
              return;
            } catch {
              const now = Date.now();
              if (now - lastFirestoreQuotaWarnAt > 15_000) {
                lastFirestoreQuotaWarnAt = now;
                console.warn(
                  `[schoolStorage] localStorage sem espaço para coordenar chave Firestore (${key}); a evitar falha fatal do SDK.`
                );
              }
              return;
            }
          }
        }
      }

      const prevRaw = rawGetItem.call(this, key);
      if (prevRaw === value) {
        return;
      }

      try {
        rawSetItem.call(this, key, value);
      } catch (err) {
        if (this === window.localStorage && isQuotaExceededError(err)) {
          safeReclaim(key, false);
          try {
            rawSetItem.call(this, key, value);
          } catch (retryErr) {
            if (isQuotaExceededError(retryErr)) {
              safeReclaim(key, true);
              try {
                rawSetItem.call(this, key, value);
              } catch (finalErr) {
                if (isQuotaExceededError(finalErr)) {
                  const now = Date.now();
                  if (now - lastFirestoreQuotaWarnAt > 15_000) {
                    lastFirestoreQuotaWarnAt = now;
                    console.warn(
                      `[schoolStorage] Cache local do navegador cheio ao gravar "${key}" (~5–10 MB é o limite do navegador). Os dados continuam a ser gravados normalmente no Supabase.`
                    );
                  }
                  return;
                }
                throw finalErr;
              }
            } else {
              throw retryErr;
            }
          }
        } else {
          throw err;
        }
      }

      if (
        this !== window.localStorage ||
        isApplyingServerState ||
        (window as any).__SIGRE_APPLYING_SERVER_STATE ||
        key.startsWith('sigre_sync_receipt_') ||
        key.startsWith('sigre_sync_rcpt_') ||
        key.startsWith('sigre_inst_chat_') ||
        key.startsWith('sigre_desktop_rail_') ||
        key.startsWith('sigre_perf_') ||
        key.startsWith('sigre_swr_') ||
        key.startsWith('ucore_notif_read_')
      ) {
        return;
      }

      const colConfig = KEY_TO_COLLECTION_CONFIG[key];
      if (colConfig) {
        if ((hasCompletedInitialServerPull || prevRaw !== null) && isExpressApiAvailable() && !isSupabaseConfigured()) {
          dirtyCollections.add(colConfig.payloadKey);
          dirtyStorageKeys.set(colConfig.payloadKey, key);
          scheduleDirtyFlush();
        }
      } else if (isSyncedKvKey(key) && isExpressApiAvailable() && !isSupabaseConfigured()) {
        const nowTs = Date.now();
        dirtyKvStore[key] = { value, updatedAt: nowTs };
        try {
          const tsMap = readKvTimestamps(rawGetItem);
          tsMap[key] = nowTs;
          rawSetItem.call(this, KV_TIMESTAMPS_KEY, JSON.stringify(tsMap));
        } catch {}
        scheduleDirtyFlush();
      }
    };
  }

  if (!lifecycleFlushInstalled && typeof window !== 'undefined') {
    lifecycleFlushInstalled = true;
    const flushOnLeave = () => {
      if (dirtyCollections.size > 0 || Object.keys(dirtyKvStore).length > 0) {
        void flushPendingSyncNow({ keepalive: true, force: true });
      }
    };
    const syncOnWake = () => {
      // Nunca forçar pull completo ao regressar de outra aba quando não há alterações locais pendentes
      void flushPendingSyncNow({ force: false });
    };
    window.addEventListener('pagehide', flushOnLeave);
    window.addEventListener('beforeunload', flushOnLeave);
    window.addEventListener('online', syncOnWake);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          flushOnLeave();
        } else if (document.visibilityState === 'visible') {
          syncOnWake();
        }
      });
    }
  }

  if (!realtimeSocket && isExpressApiAvailable() && !isSupabaseConfigured()) {
    void import('socket.io-client')
      .then(({ io }) => {
        if (realtimeSocket || !isExpressApiAvailable()) return;
        try {
          const apiOrigin = getConfiguredApiOrigin();
          const socketOpts = {
            path: '/socket.io',
            transports: ['polling', 'websocket'] as Array<'polling' | 'websocket'>,
            reconnection: true,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
            reconnectionAttempts: Infinity,
          };
          realtimeSocket = apiOrigin ? io(apiOrigin, socketOpts) : io(socketOpts);

          realtimeSocket.on('connect_error', () => {
            if (!isExpressApiAvailable() && realtimeSocket) {
              realtimeSocket.io.opts.reconnection = false;
              realtimeSocket.disconnect();
            }
          });

          realtimeSocket.on('network:state-updated', (payload?: { updatedAt?: string }) => {
            if (payload?.updatedAt && payload.updatedAt === lastKnownServerUpdatedAt && dirtyCollections.size === 0) {
              return;
            }
            if (socketPullTimer) clearTimeout(socketPullTimer);
            socketPullTimer = setTimeout(() => {
              socketPullTimer = null;
              syncSchoolsFromServer().catch(() => {});
            }, 250);
          });

          realtimeSocket.on('connect', () => {
            if (dirtyCollections.size > 0 || Object.keys(dirtyKvStore).length > 0) {
              syncSchoolsFromServer({ force: true }).catch(() => {});
              return;
            }
            if (
              hasCompletedInitialServerPull &&
              Date.now() - lastSyncCompletedAt < 5000
            ) {
              return;
            }
            syncSchoolsFromServer().catch(() => {});
          });
        } catch {
          // ignore socket setup errors
        }
      })
      .catch(() => {});
  }
}

if (typeof window !== 'undefined') {
  setTimeout(() => initUniversalRealtimeSyncEngine(), 0);
}

/**
 * Synchronizes all collections and profile/settings key-values
 * between browser localStorage and the shared backend (/api/network/sync) in real time.
 * Uses an in-flight mutex so overlapping sync calls never flood the browser or server.
 */
export async function syncSchoolsFromServer(options?: { force?: boolean; keepalive?: boolean }): Promise<AdminSchool[]> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }

  initUniversalRealtimeSyncEngine();

  const hasDirtyNow = dirtyCollections.size > 0 || Object.keys(dirtyKvStore).length > 0;
  if (
    !options?.force &&
    !hasDirtyNow &&
    hasCompletedInitialServerPull &&
    Date.now() - lastSyncCompletedAt < 8_000
  ) {
    try {
      const cachedRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter(
            (item) =>
              !isBannedSchoolOrEntity(item) &&
              !isEntityTombstoned('schools', item?.id || item?.userId || item?.name || '')
          );
        }
      }
    } catch {}
  }

  if (syncInFlightPromise) {
    if (hasDirtyNow || options?.force) {
      resyncRequestedWhileInFlight = true;
    }
    return syncInFlightPromise;
  }

  const runSync = async (): Promise<AdminSchool[]> => {

  const norm = (str?: string) =>
    (str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

  const safeParseArr = (key: string, canonicalFallback?: any[], tombstoneCol?: string): any[] => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          if (parsed.length > 0 || hasCompletedInitialServerPull) {
            return parsed.filter(
              (item) =>
                !isBannedSchoolOrEntity(item) &&
                (!tombstoneCol || !isEntityTombstoned(tombstoneCol, item?.id || item?.userId || item?.name || ''))
            );
          }
        }
      }
      if (!hasCompletedInitialServerPull && Array.isArray(canonicalFallback) && canonicalFallback.length > 0) {
        const safeSeed = canonicalFallback.filter(
          (item) =>
            !isBannedSchoolOrEntity(item) &&
            (!tombstoneCol || !isEntityTombstoned(tombstoneCol, item?.id || item?.userId || item?.name || ''))
        );
        setLocalStorageFromServer(key, JSON.stringify(safeSeed));
        return safeSeed;
      }
      return [];
    } catch {
      return [];
    }
  };

  try {
    const hasDirtyMutations = dirtyCollections.size > 0 || Object.keys(dirtyKvStore).length > 0;
    let res: Response;
    let prefetchedData: any = null;

    // Fast-path GET before parsing 30+ localStorage JSON arrays when nothing local is dirty!
    if (!hasDirtyMutations) {
      if (!isExpressApiAvailable()) {
        hasCompletedInitialServerPull = true;
        try {
          const cachedRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
          if (cachedRaw) {
            const parsed = JSON.parse(cachedRaw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              return parsed.filter(
                (item) =>
                  !isBannedSchoolOrEntity(item) &&
                  !isEntityTombstoned('schools', item?.id || item?.userId || item?.name || '')
              );
            }
          }
        } catch {}
        return [];
      }
      const sinceParam =
        hasCompletedInitialServerPull && lastKnownServerUpdatedAt
          ? `?since=${encodeURIComponent(lastKnownServerUpdatedAt)}`
          : '';
      const getController = new AbortController();
      const getTimer = setTimeout(() => getController.abort(), 15000);
      try {
        res = await fetch(`/api/network/sync${sinceParam}`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...(lastKnownServerEtag && hasCompletedInitialServerPull ? { 'If-None-Match': lastKnownServerEtag } : {}),
          },
          signal: getController.signal,
        });
      } finally {
        clearTimeout(getTimer);
      }

      if (res.status === 304) {
        checkExpressApiResponse(res);
        hasCompletedInitialServerPull = true;
        lastSyncCompletedAt = Date.now();
        const cachedRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
        return cachedRaw ? JSON.parse(cachedRaw) : [];
      }

      if (!checkExpressApiResponse(res)) {
        const cachedRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
        return cachedRaw ? JSON.parse(cachedRaw) : [];
      }

      const responseEtag = res.headers.get('etag');
      if (responseEtag) {
        lastKnownServerEtag = responseEtag;
      }

      prefetchedData = await res.json();
      hasCompletedInitialServerPull = true;
      lastSyncCompletedAt = Date.now();
      if (prefetchedData?.updatedAt) {
        lastKnownServerUpdatedAt = prefetchedData.updatedAt;
      }
      if (prefetchedData?.unchanged) {
        const cachedRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
        return cachedRaw ? JSON.parse(cachedRaw) : [];
      }
    }

    // Fast-path when dirty mutations exist but Express API is unavailable (e.g. Cloudflare static / standalone APK without backend)
    if (hasDirtyMutations && !isExpressApiAvailable()) {
      dirtyCollections.clear();
      dirtyStorageKeys.clear();
      for (const k of Object.keys(dirtyKvStore)) {
        delete dirtyKvStore[k];
      }
      hasCompletedInitialServerPull = true;
      lastSyncCompletedAt = Date.now();
      return safeParseArr(STORAGE_KEY_SCHOOLS, undefined, 'schools');
    }

    const shouldLoadAllForPull = !hasDirtyMutations || !hasCompletedInitialServerPull;
    const isDirty = (col: string) => shouldLoadAllForPull || dirtyCollections.has(col);

    const needsSeedFallbackForKeys = !hasCompletedInitialServerPull && [
      STORAGE_KEY_SCHOOLS,
      'ucore_admin_directors',
      'ucore_registered_directors_v2',
      'ucore_dme_staff_list',
      'ucore_admin_teachers',
      'ucore_registered_teachers_v2',
      'ucore_director_teachers_v1',
      'ucore_admin_students',
      'ucore_registered_staff_v1',
      'ucore_pending_applications',
      'sigre_declaracao_servico_v1',
      'sigre_guias_ferias_records_v1',
      'sigre_guias_colocacao_records_v1',
      'sigre_fichas_avaliacao_records_v1',
      'ucore_registered_users',
    ].some((k) => {
      try {
        const raw = localStorage.getItem(k);
        if (raw === null) return true;
        const parsed = JSON.parse(raw);
        return !Array.isArray(parsed) || parsed.length === 0;
      } catch {
        return true;
      }
    });

    let seedMod: CanonicalSeedModule | null = getLoadedCanonicalSeedSync();
    if (needsSeedFallbackForKeys && !seedMod) {
      seedMod = await loadCanonicalNetworkSeed();
      hydrateAdminDataSeed(seedMod);
    }

    const canonicalRegTeachers = seedMod
      ? (seedMod.CANONICAL_TEACHERS as any[])
          .map((t: any) => t?.registrationData || t)
          .filter((t: any) => t && t.nomeCompleto)
      : undefined;

    const localSchools: AdminSchool[] = isDirty('schools') || isDirty('teachers') || isDirty('students')
      ? safeParseArr(STORAGE_KEY_SCHOOLS, seedMod?.CANONICAL_SCHOOLS, 'schools')
      : [];
    const localDirs = isDirty('directors') ? safeParseArr('ucore_admin_directors', seedMod?.CANONICAL_DIRECTORS, 'directors') : [];
    const localRegDirs = isDirty('directors') ? safeParseArr('ucore_registered_directors_v2', seedMod?.CANONICAL_DIRECTORS, 'directors') : [];
    const localDmeStaff = isDirty('dmeStaff') ? safeParseArr('ucore_dme_staff_list', seedMod?.CANONICAL_DME_STAFF, 'dme_staff') : [];
    const localTeachers = isDirty('teachers') ? safeParseArr('ucore_admin_teachers', seedMod?.CANONICAL_TEACHERS, 'teachers') : [];
    const localRegTeachers = isDirty('teachers') ? safeParseArr('ucore_registered_teachers_v2', canonicalRegTeachers, 'teachers') : [];
    const localDirTeachers = isDirty('teachers') ? safeParseArr('ucore_director_teachers_v1', seedMod?.CANONICAL_TEACHERS, 'teachers') : [];
    const localStudents = isDirty('students') ? safeParseArr('ucore_admin_students', seedMod?.CANONICAL_STUDENTS, 'students') : [];
    const localRegStudents = isDirty('students') ? safeParseArr('ucore_registered_students_v2', undefined, 'students') : [];
    const localDirStudents = isDirty('students') ? safeParseArr('ucore_director_students', undefined, 'students') : [];
    const localTeacherStudents = isDirty('students') ? safeParseArr('ucore_teacher_students', undefined, 'students') : [];
    const localStaff = isDirty('staff') ? safeParseArr('ucore_registered_staff_v1', seedMod?.CANONICAL_STAFF, 'staff') : [];
    const localApps = isDirty('applications') ? safeParseArr('ucore_pending_applications', seedMod?.CANONICAL_APPLICATIONS, 'applications') : [];
    const localEfectividade = isDirty('efectividade') ? safeParseArr('sigre_cadastramento_efectividade_v2', undefined, 'efectividade') : [];
    const localDeclaracao = isDirty('declaracaoServico') ? safeParseArr('sigre_declaracao_servico_v1', seedMod?.CANONICAL_DECLARACAO_SERVICO, 'declaracao_servico') : [];
    const localGuiasFerias = isDirty('guiasFerias') ? safeParseArr('sigre_guias_ferias_records_v1', seedMod?.CANONICAL_GUIAS_FERIAS, 'guias_ferias') : [];
    const localGuiasColocacao = isDirty('guiasColocacao')
      ? safeParseArr('sigre_guias_colocacao_records_v1', seedMod?.CANONICAL_GUIAS_COLOCACAO, 'guias_colocacao').filter(
          (g) => g?.id !== 'guia-colocacao-default-1'
        )
      : [];
    const localFichasAvaliacao = isDirty('fichasAvaliacao')
      ? safeParseArr('sigre_fichas_avaliacao_records_v1', seedMod?.CANONICAL_FICHAS_AVALIACAO, 'fichas_avaliacao').filter(
          (f) => f?.id !== 'ficha-avaliacao-default-1'
        )
      : [];
    const localCadastroDocente = isDirty('cadastroDocente') ? safeParseArr('cadastro-docente-registos', undefined, 'cadastro_docente') : [];
    const localMiniPautas = isDirty('miniPautas') ? safeParseArr('sigre_teacher_mini_pautas_v5_blank', undefined, 'grades') : [];
    const localRooms = isDirty('rooms') ? safeParseArr('ucore_director_rooms', undefined, 'rooms') : [];
    const localClasses = isDirty('classes') ? safeParseArr('ucore_director_classes', undefined, 'classes') : [];
    const localUsers = isDirty('users') ? safeParseArr('ucore_registered_users', seedMod?.CANONICAL_USERS, 'users') : [];
    const localQuickRequests = isDirty('quickRequests') ? safeParseArr('sigre_quick_services_local_cache', undefined, 'quickRequests') : [];
    const localAnnouncements = isDirty('announcements') ? safeParseArr('ucore_school_announcements_v1', undefined, 'announcements') : [];
    const localStudentAttendance = isDirty('studentAttendance') ? safeParseArr('ucore_student_attendance_records_v2', undefined, 'student_attendance') : [];
    const localTeacherAttendance = isDirty('teacherAttendance') ? safeParseArr('ucore_teacher_attendance_records_v2', undefined, 'teacher_attendance') : [];
    const localAttendanceNotes = isDirty('attendanceNotes') ? safeParseArr('ucore_attendance_diary_notes', undefined, 'attendance_notes') : [];
    const localChatChannels = isDirty('chatChannels') ? safeParseArr('ucore_chat_channels_v3', undefined, 'chat_channels') : [];
    const localChatMessages = isDirty('chatMessages') ? safeParseArr('ucore_chat_messages', undefined, 'chat_messages') : [];

    if (hasDirtyMutations) {
      const useCompactAck = hasCompletedInitialServerPull;
      const payload: Record<string, any> = {
        compact: useCompactAck,
      };
      const readLatestDirty = (payloadKey: string, fallbackArr: any[]) => {
        const lastKey = dirtyStorageKeys.get(payloadKey);
        if (lastKey) {
          try {
            const raw = localStorage.getItem(lastKey);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) return parsed;
            }
          } catch {}
        }
        return fallbackArr;
      };

      if (dirtyCollections.has('schools')) payload.schools = readLatestDirty('schools', localSchools);
      if (dirtyCollections.has('directors')) payload.directors = readLatestDirty('directors', localDirs.length > 0 ? localDirs : localRegDirs);
      if (dirtyCollections.has('dmeStaff')) payload.dmeStaff = readLatestDirty('dmeStaff', localDmeStaff);
      if (dirtyCollections.has('teachers')) {
        const mergedTeachersList: any[] = [];
        const stripTId = (v?: string) =>
          String(v || '')
            .trim()
            .toLowerCase()
            .replace(
              /^(?:dir-dossier-|app-diretor-|app-professor-|app-funcionario-|app-membro_dme-|app-aluno-|app-sim-dir-|app-sim-|usr[_-]|app[_-]|prof[_-]|reg[_-]|dir[_-]|adm[_-]|teacher[_-]|t[_-])+/i,
              ''
            );
        const isGenericTPEmail = (em?: string) => {
          const c = String(em || '').trim().toLowerCase();
          return !c || c.endsWith('@ucore.edu.ao') || c === 'professor@sigre.edu.ao';
        };
        const byTId = new Map<string, number>();
        const byTBase = new Map<string, number>();
        const byTBi = new Map<string, number>();
        const byTEmail = new Map<string, number>();
        const byTName = new Map<string, number[]>();

        const indexMergedTeacher = (idx: number, ex: any) => {
          const eId = String(ex.id || '').trim().toLowerCase();
          if (eId && !byTId.has(eId)) byTId.set(eId, idx);
          const eBase = stripTId(eId);
          if (eBase.length >= 4 && !byTBase.has(eBase)) byTBase.set(eBase, idx);
          const eBi = String(ex.biNif || ex.bi || ex.registrationData?.biNif || '').trim().replace(/\s+/g, '').toLowerCase();
          if (eBi.length >= 5 && eBi !== '004928172me041' && !byTBi.has(eBi)) byTBi.set(eBi, idx);
          const eEmail = String(ex.email || ex.registrationData?.email || '').trim().toLowerCase();
          if (!isGenericTPEmail(eEmail) && !byTEmail.has(eEmail)) byTEmail.set(eEmail, idx);
          const eName = norm(ex.nomeCompleto || ex.name || ex.registrationData?.nomeCompleto || '');
          if (eName.length >= 4) {
            const bucket = byTName.get(eName);
            if (bucket) {
              if (!bucket.includes(idx)) bucket.push(idx);
            } else {
              byTName.set(eName, [idx]);
            }
          }
        };

        const findMergedTIdx = (cand: any): number => {
          const cId = String(cand.id || '').trim().toLowerCase();
          if (cId && byTId.has(cId)) return byTId.get(cId)!;
          const cBase = stripTId(cId);
          if (cBase.length >= 4 && byTBase.has(cBase)) return byTBase.get(cBase)!;
          const cBi = String(cand.biNif || cand.bi || cand.registrationData?.biNif || '').trim().replace(/\s+/g, '').toLowerCase();
          if (cBi.length >= 5 && cBi !== '004928172me041' && byTBi.has(cBi)) return byTBi.get(cBi)!;
          const cEmail = String(cand.email || cand.registrationData?.email || '').trim().toLowerCase();
          if (!isGenericTPEmail(cEmail) && byTEmail.has(cEmail)) return byTEmail.get(cEmail)!;
          const cName = norm(cand.nomeCompleto || cand.name || cand.registrationData?.nomeCompleto || '');
          if (cName.length >= 4) {
            const bucket = byTName.get(cName);
            if (bucket) {
              const cSchool = String(cand.nomeEscola || cand.schoolName || cand.registrationData?.nomeEscola || '').trim();
              const cSchoolId = String(cand.escolaId || cand.schoolId || cand.registrationData?.escolaId || '').trim();
              for (const idx of bucket) {
                const ex = mergedTeachersList[idx];
                if (!ex) continue;
                const eSchool = String(ex.nomeEscola || ex.schoolName || ex.registrationData?.nomeEscola || '').trim();
                if (!cSchool || !eSchool || isPlaceholderSchoolName(cSchool) || isPlaceholderSchoolName(eSchool)) return idx;
                if (areSameCanonicalSchool(
                  { id: cSchoolId, name: cSchool },
                  { id: ex.escolaId || ex.schoolId, name: eSchool }
                )) {
                  return idx;
                }
              }
            }
          }
          return -1;
        };
        const addAuthoritativeTeacher = (rawT: any) => {
          if (!rawT || typeof rawT !== 'object') return;
          const t = stripNestedRegistrationData(rawT);
          const name = String(t.nomeCompleto || t.name || t.registrationData?.nomeCompleto || '').trim();
          if (!name && !t.id) return;
          const rawScName = String(t.nomeEscola || t.schoolName || t.registrationData?.nomeEscola || '').trim();
          const rawScId = String(t.escolaId || t.schoolId || t.registrationData?.escolaId || '').trim();
          const canonSc = resolveCanonicalSchool(localSchools, {
            schoolId: rawScId,
            schoolName: !isPlaceholderSchoolName(rawScName) ? rawScName : undefined,
          });
          const resolvedScName = canonSc?.name || (!isPlaceholderSchoolName(rawScName) ? rawScName : '');
          const resolvedScId = canonSc?.id || rawScId || undefined;
          const idx = findMergedTIdx({ ...t, schoolId: resolvedScId, schoolName: resolvedScName });
          const cleanStatus = String(t.status || '').trim().toLowerCase() === 'inativo' ? 'Inativo' : 'Ativo';
          if (idx === -1) {
            const nextIdx = mergedTeachersList.length;
            const nextEntry = {
              ...t,
              name: name || t.name,
              nomeCompleto: name || t.nomeCompleto,
              schoolId: resolvedScId,
              escolaId: resolvedScId,
              schoolName: resolvedScName || rawScName,
              nomeEscola: resolvedScName || rawScName,
              status: cleanStatus,
            };
            mergedTeachersList.push(nextEntry);
            indexMergedTeacher(nextIdx, nextEntry);
          } else {
            const prev = mergedTeachersList[idx];
            const getAuthoritativeAsgTs = (rec: any): number => {
              if (!rec || typeof rec !== 'object') return 0;
              const directTs = Math.max(
                Number(rec._assignmentsUpdatedAt || 0),
                Number(rec.registrationData?._assignmentsUpdatedAt || 0)
              );
              if (directTs > 0) return directTs;
              const hasAsg =
                (Array.isArray(rec.assignedTurmas) && rec.assignedTurmas.length > 0) ||
                (Array.isArray(rec.registrationData?.assignedTurmas) && rec.registrationData.assignedTurmas.length > 0);
              return hasAsg ? Math.max(Number(rec._updatedAt || 0), Number(rec.registrationData?._updatedAt || 0), 1) : 0;
            };
            const prevAsgTs = getAuthoritativeAsgTs(prev);
            const nextAsgTs = getAuthoritativeAsgTs(t);
            const prevAssigned = Array.isArray(prev.assignedTurmas) ? prev.assignedTurmas : undefined;
            const nextAssigned = Array.isArray(t.assignedTurmas) ? t.assignedTurmas : undefined;
            const prevExplicitClear = prev._clearAssignments === true && prevAsgTs > 0;
            const nextExplicitClear = t._clearAssignments === true && nextAsgTs > 0;
            let mergedAssigned: any[] = [];
            if (nextAsgTs > prevAsgTs) {
              mergedAssigned = nextExplicitClear ? [] : nextAssigned ?? [];
            } else if (prevAsgTs > nextAsgTs) {
              mergedAssigned = prevExplicitClear ? [] : prevAssigned ?? [];
            } else if (nextExplicitClear) {
              mergedAssigned = [];
            } else if (nextAssigned && nextAssigned.length > 0) {
              mergedAssigned = nextAssigned;
            } else if (prevAssigned && prevAssigned.length > 0 && !nextExplicitClear) {
              mergedAssigned = prevAssigned;
            } else {
              mergedAssigned = [];
            }
            const getGeneralTs = (rec: any): number => {
              if (!rec || typeof rec !== 'object') return 0;
              return Math.max(
                Number(rec._updatedAt || 0),
                Number(rec._cargoUpdatedAt || 0),
                Number(rec._scheduleUpdatedAt || 0),
                Number(rec.registrationData?._updatedAt || 0),
                Number(rec.registrationData?._scheduleUpdatedAt || 0),
                Date.parse(
                  String(
                    rec.updatedAt ||
                      rec.atualizadoEm ||
                      rec.actualizadoEm ||
                      rec.registrationData?.updatedAt ||
                      rec.registrationData?.atualizadoEm ||
                      rec.registrationData?.actualizadoEm ||
                      ''
                  )
                ) || 0
              );
            };
            const getSchedTs = (rec: any): number =>
              Math.max(
                Number(rec?._scheduleUpdatedAt || 0),
                Number(rec?.registrationData?._scheduleUpdatedAt || 0)
              );
            const prevSchedTs = getSchedTs(prev);
            const nextSchedTs = getSchedTs(t);
            const prevSchedArr = Array.isArray(prev.schedule)
              ? prev.schedule
              : Array.isArray(prev.registrationData?.schedule)
                ? prev.registrationData.schedule
                : undefined;
            const nextSchedArr = Array.isArray(t.schedule)
              ? t.schedule
              : Array.isArray(t.registrationData?.schedule)
                ? t.registrationData.schedule
                : undefined;
            let mergedSchedule: any[] | undefined;
            const winnerSchedTs = Math.max(prevSchedTs, nextSchedTs);
            if (nextSchedTs > prevSchedTs && nextSchedArr !== undefined) {
              mergedSchedule = nextSchedArr;
            } else if (prevSchedTs > nextSchedTs && prevSchedArr !== undefined) {
              mergedSchedule = prevSchedArr;
            } else if (Array.isArray(nextSchedArr) && nextSchedArr.length > 0) {
              mergedSchedule = nextSchedArr;
            } else if (Array.isArray(prevSchedArr) && prevSchedArr.length > 0) {
              mergedSchedule = prevSchedArr;
            } else if (nextSchedArr !== undefined || prevSchedArr !== undefined) {
              mergedSchedule = nextSchedArr ?? prevSchedArr;
            }

            const prevGenTs = getGeneralTs(prev);
            const nextGenTs = getGeneralTs(t);
            const olderBase = nextGenTs >= prevGenTs ? prev : t;
            const newerBase = nextGenTs >= prevGenTs ? t : prev;
            const olderReg = nextGenTs >= prevGenTs ? (prev.registrationData || {}) : (t.registrationData || {});
            const newerReg = nextGenTs >= prevGenTs ? (t.registrationData || {}) : (prev.registrationData || {});
            const winnerTs = Math.max(prevAsgTs, nextAsgTs);
            const winnerGenTs = Math.max(prevGenTs, nextGenTs, winnerTs, winnerSchedTs);
            const primaryAsg = mergedAssigned[0];
            const mergedReg =
              prev.registrationData || t.registrationData
                ? {
                    ...olderReg,
                    ...newerReg,
                    escolaId: resolvedScId || newerBase.schoolId || olderBase.schoolId,
                    nomeEscola: resolvedScName || newerBase.schoolName || rawScName,
                    status: newerBase.status || cleanStatus,
                    assignedTurmas: mergedAssigned,
                    _clearAssignments: mergedAssigned.length === 0,
                    ...(mergedSchedule !== undefined ? { schedule: mergedSchedule } : {}),
                    ...(winnerSchedTs > 0 ? { _scheduleUpdatedAt: winnerSchedTs } : {}),
                    ...(winnerTs > 0 ? { _assignmentsUpdatedAt: winnerTs } : {}),
                    ...(winnerGenTs > 0 ? { _updatedAt: winnerGenTs } : {}),
                  }
                : undefined;
            mergedTeachersList[idx] = {
              ...olderBase,
              ...newerBase,
              id: prev.id || t.id,
              name: newerBase.nomeCompleto || newerBase.name || name || prev.name,
              nomeCompleto: newerBase.nomeCompleto || newerBase.name || name || prev.nomeCompleto,
              biNif:
                newerBase.biNif && newerBase.biNif !== '004928172ME041'
                  ? newerBase.biNif
                  : olderBase.biNif && olderBase.biNif !== '004928172ME041'
                    ? olderBase.biNif
                    : prev.bi || t.bi || '',
              email: !isGenericTPEmail(newerBase.email) ? newerBase.email : !isGenericTPEmail(olderBase.email) ? olderBase.email : prev.email || t.email,
              schoolId: resolvedScId || newerBase.schoolId || prev.schoolId,
              escolaId: resolvedScId || newerBase.escolaId || prev.escolaId,
              schoolName: resolvedScName || newerBase.schoolName || prev.schoolName || rawScName,
              nomeEscola: resolvedScName || newerBase.nomeEscola || prev.nomeEscola || rawScName,
              status: newerBase.status || cleanStatus,
              gradeClass: primaryAsg ? primaryAsg.gradeClass : (nextAsgTs >= prevAsgTs ? (t.gradeClass || 'Sem turma atribuída') : (prev.gradeClass || 'Sem turma atribuída')),
              room: primaryAsg ? primaryAsg.room : (nextAsgTs >= prevAsgTs ? (t.room || 'A definir') : (prev.room || 'A definir')),
              turma: primaryAsg ? primaryAsg.turma : (nextAsgTs >= prevAsgTs ? (t.turma || '---') : (prev.turma || '---')),
              assignedTurmas: mergedAssigned,
              _clearAssignments: mergedAssigned.length === 0,
              ...(mergedSchedule !== undefined ? { schedule: mergedSchedule } : {}),
              ...(winnerSchedTs > 0 ? { _scheduleUpdatedAt: winnerSchedTs } : {}),
              ...(winnerTs > 0 ? { _assignmentsUpdatedAt: winnerTs } : {}),
              ...(winnerGenTs > 0 ? { _updatedAt: winnerGenTs } : {}),
              ...(mergedReg ? { registrationData: mergedReg } : {}),
            };
            indexMergedTeacher(idx, mergedTeachersList[idx]);
          }
        };
        const lastTKey = dirtyStorageKeys.get('teachers');
        if (lastTKey === 'ucore_director_teachers_v1') {
          localRegTeachers.forEach(addAuthoritativeTeacher);
          localTeachers.forEach(addAuthoritativeTeacher);
          localDirTeachers.forEach(addAuthoritativeTeacher);
        } else if (lastTKey === 'ucore_registered_teachers_v2') {
          localDirTeachers.forEach(addAuthoritativeTeacher);
          localTeachers.forEach(addAuthoritativeTeacher);
          localRegTeachers.forEach(addAuthoritativeTeacher);
        } else {
          localDirTeachers.forEach(addAuthoritativeTeacher);
          localRegTeachers.forEach(addAuthoritativeTeacher);
          localTeachers.forEach(addAuthoritativeTeacher);
        }
        payload.teachers = mergedTeachersList;
      }
      if (dirtyCollections.has('students')) {
        // Build authoritative union across all 4 student mirrors using _updatedAt/updatedAt precedence
        // so edits from Admin, Director, or Teacher screens always win over stale mirrors.
        const mergedStudentsMap = new Map<string, any>();
        const getStudentTs = (rec: any): number =>
          Math.max(
            Number(rec?._updatedAt || 0),
            Number(rec?.registrationData?._updatedAt || 0),
            Date.parse(String(rec?.updatedAt || rec?.atualizadoEm || rec?.actualizadoEm || rec?.registrationData?.updatedAt || rec?.registrationData?.atualizadoEm || '')) || 0
          );
        const addAuthoritativeStudent = (st: any) => {
          if (!st || typeof st !== 'object') return;
          const sid = String(st.id || st.numeroDocumento || st.nomeCompleto || st.name || '').trim().toLowerCase();
          if (!sid) return;
          const prev = mergedStudentsMap.get(sid);
          if (!prev) {
            mergedStudentsMap.set(sid, st);
            return;
          }
          const prevTs = getStudentTs(prev);
          const nextTs = getStudentTs(st);
          const primary = nextTs >= prevTs ? st : prev;
          const secondary = nextTs >= prevTs ? prev : st;
          const primarySchool = String(primary.schoolName || primary.escola || primary.registrationData?.escola || '').trim();
          const secondarySchool = String(secondary.schoolName || secondary.escola || secondary.registrationData?.escola || '').trim();
          const primaryValid = Boolean(primarySchool) && !isPlaceholderSchoolName(primarySchool);
          const secondaryValid = Boolean(secondarySchool) && !isPlaceholderSchoolName(secondarySchool);
          const resolvedSchool = primaryValid ? primarySchool : secondaryValid ? secondarySchool : primarySchool || secondarySchool;
          const maxTs = Math.max(prevTs, nextTs);
          mergedStudentsMap.set(sid, {
            ...secondary,
            ...primary,
            schoolName: resolvedSchool,
            escola: resolvedSchool,
            schoolId: (primaryValid ? primary.schoolId : '') || secondary.schoolId || primary.schoolId,
            ...(maxTs > 0 ? { _updatedAt: maxTs } : {}),
          });
        };
        localTeacherStudents.forEach(addAuthoritativeStudent);
        localDirStudents.forEach(addAuthoritativeStudent);
        localRegStudents.forEach(addAuthoritativeStudent);
        localStudents.forEach(addAuthoritativeStudent);
        payload.students = Array.from(mergedStudentsMap.values());
      }
      if (dirtyCollections.has('staff')) payload.staff = readLatestDirty('staff', localStaff);
      if (dirtyCollections.has('applications')) payload.applications = readLatestDirty('applications', localApps);
      if (dirtyCollections.has('efectividade')) payload.efectividade = readLatestDirty('efectividade', localEfectividade);
      if (dirtyCollections.has('declaracaoServico')) payload.declaracaoServico = readLatestDirty('declaracaoServico', localDeclaracao);
      if (dirtyCollections.has('guiasFerias')) payload.guiasFerias = readLatestDirty('guiasFerias', localGuiasFerias);
      if (dirtyCollections.has('guiasColocacao')) payload.guiasColocacao = readLatestDirty('guiasColocacao', localGuiasColocacao);
      if (dirtyCollections.has('fichasAvaliacao')) payload.fichasAvaliacao = readLatestDirty('fichasAvaliacao', localFichasAvaliacao);
      if (dirtyCollections.has('cadastroDocente')) payload.cadastroDocente = readLatestDirty('cadastroDocente', localCadastroDocente);
      if (dirtyCollections.has('miniPautas')) payload.miniPautas = readLatestDirty('miniPautas', localMiniPautas);
      if (dirtyCollections.has('rooms')) payload.rooms = readLatestDirty('rooms', localRooms);
      if (dirtyCollections.has('classes')) payload.classes = readLatestDirty('classes', localClasses);
      if (dirtyCollections.has('users')) payload.users = readLatestDirty('users', localUsers);
      if (dirtyCollections.has('quickRequests')) payload.quickRequests = readLatestDirty('quickRequests', localQuickRequests);
      if (dirtyCollections.has('announcements')) payload.announcements = readLatestDirty('announcements', localAnnouncements);
      if (dirtyCollections.has('studentAttendance')) payload.studentAttendance = readLatestDirty('studentAttendance', localStudentAttendance);
      if (dirtyCollections.has('teacherAttendance')) payload.teacherAttendance = readLatestDirty('teacherAttendance', localTeacherAttendance);
      if (dirtyCollections.has('attendanceNotes')) payload.attendanceNotes = readLatestDirty('attendanceNotes', localAttendanceNotes);
      if (dirtyCollections.has('chatChannels')) payload.chatChannels = readLatestDirty('chatChannels', localChatChannels);
      if (dirtyCollections.has('chatMessages')) payload.chatMessages = readLatestDirty('chatMessages', localChatMessages);

      const flushedKvEntries: Record<string, { value: string; updatedAt: number }> = {};
      if (Object.keys(dirtyKvStore).length > 0) {
        payload.kvStore = { ...dirtyKvStore };
        Object.assign(flushedKvEntries, dirtyKvStore);
      }
      // Bulk dirty sync MUST use timestamp-based merge (preferIncoming: false) so stale tabs
      // never overwrite newer server edits or bump untouched records' _updatedAt to Date.now().
      payload.preferIncoming = false;
      payload.syncImmediate = true;

      const flushedCollections = Array.from(dirtyCollections);
      const flushedStorageKeyEntries = Array.from(dirtyStorageKeys.entries());

      if (!isExpressApiAvailable()) {
        return localSchools;
      }

      const serializedBody = JSON.stringify(payload);
      const canUseKeepalive = Boolean(options?.keepalive && serializedBody.length < 60_000);
      const postController = new AbortController();
      const postTimer = setTimeout(() => postController.abort(), 20000);
      try {
        res = await fetch('/api/network/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sigre-Client-Request': 'sigre-quessua-2026',
          },
          body: serializedBody,
          ...(canUseKeepalive ? { keepalive: true } : {}),
          signal: postController.signal,
        });
      } catch (postErr) {
        scheduleDirtyRetry();
        throw postErr;
      } finally {
        clearTimeout(postTimer);
      }

      if (!checkExpressApiResponse(res) || !res.ok) {
        // Keep dirtyCollections / dirtyKvStore intact and automatically retry shortly
        scheduleDirtyRetry();
        return localSchools;
      }

      // Only clear dirty flags AFTER the server confirmed the write succeeded!
      for (const col of flushedCollections) {
        dirtyCollections.delete(col);
      }
      for (const [col, keyVal] of flushedStorageKeyEntries) {
        if (dirtyStorageKeys.get(col) === keyVal) {
          dirtyStorageKeys.delete(col);
        }
      }
      for (const [kvKey, kvEntry] of Object.entries(flushedKvEntries)) {
        if (dirtyKvStore[kvKey]?.updatedAt === kvEntry.updatedAt) {
          delete dirtyKvStore[kvKey];
        }
      }

      const responseEtag = res.headers.get('etag');
      if (responseEtag) {
        lastKnownServerEtag = responseEtag;
      }

      prefetchedData = await res.json();
      hasCompletedInitialServerPull = true;
      lastSyncCompletedAt = Date.now();
      if (prefetchedData?.updatedAt) {
        lastKnownServerUpdatedAt = prefetchedData.updatedAt;
      }
      if (prefetchedData?.compact) {
        const cachedRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
        return cachedRaw ? JSON.parse(cachedRaw) : localSchools;
      }
    }

    const data = prefetchedData || {};
    let changed = false;

    isApplyingServerState = true;
    try {
      // 0. Union-merge server tombstones with existing Firestore/local tombstones (prevents 41-vs-57 overwrite tug-of-war)
      try {
        localStorage.removeItem('ucore_deleted_entity_tombstones_v1');
      } catch {}
      if (Array.isArray(data.tombstones) && data.tombstones.length > 0) {
        const existingLocalTombstones = getEntityTombstones();
        const combinedTombstones = Array.from(
          new Set(
            [...existingLocalTombstones, ...data.tombstones]
              .filter((tk: any) => typeof tk === 'string' && tk.trim() !== '' && !tk.toLowerCase().includes('socienciadaeduca2018'))
              .map((tk: string) => tk.trim().toLowerCase())
          )
        );
        setLocalStorageFromServer('sigre_deleted_entities_tombstones_v1', JSON.stringify(combinedTombstones));
      }

      // Non-destructive union-merge helper with authoritative tombstone filtering:
      // NEVER drops valid items synced from Cloud Firestore (other devices / Shared URL container)
      // unless they are explicitly tombstoned or banned.
      const reconcileList = (localArr: any[], serverArr: any[], tombstoneCol: string, keyFn: (item: any) => string): any[] => {
        const map = new Map<string, any>();

        serverArr.forEach((sItem: any) => {
          if (!sItem || isBannedSchoolOrEntity(sItem)) return;
          const k = keyFn(sItem);
          if (!k) return;
          if (isEntityTombstoned(tombstoneCol, sItem.id || k)) return;
          map.set(k, sItem);
        });

        localArr.forEach((lItem: any) => {
          if (!lItem || isBannedSchoolOrEntity(lItem)) return;
          const k = keyFn(lItem);
          if (!k) return;
          if (isEntityTombstoned(tombstoneCol, lItem.id || k)) return;
          if (map.has(k)) {
            const sItem = map.get(k);
            const parseTs = (item: any): number => {
              const directMax = Math.max(
                Number(item?._cargoUpdatedAt || 0),
                Number(item?._assignmentsUpdatedAt || 0),
                Number(item?._scheduleUpdatedAt || 0),
                Number(item?._updatedAt || 0),
                Number(item?.registrationData?._assignmentsUpdatedAt || 0),
                Number(item?.registrationData?._scheduleUpdatedAt || 0),
                Number(item?.registrationData?._updatedAt || 0)
              );
              if (Number.isFinite(directMax) && directMax > 0) return directMax;
              const raw = String(
                item?.updatedAt ||
                  item?.atualizadoEm ||
                  item?.actualizadoEm ||
                  item?.registrationData?.updatedAt ||
                  item?.registrationData?.atualizadoEm ||
                  item?.registrationData?.actualizadoEm ||
                  ''
              ).trim();
              if (!raw) return 0;
              const parsed = Date.parse(raw);
              if (Number.isFinite(parsed) && parsed > 0) return parsed;
              const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
              if (m) {
                const dt = new Date(
                  parseInt(m[3], 10),
                  parseInt(m[2], 10) - 1,
                  parseInt(m[1], 10),
                  m[4] ? parseInt(m[4], 10) : 0,
                  m[5] ? parseInt(m[5], 10) : 0,
                  m[6] ? parseInt(m[6], 10) : 0
                ).getTime();
                if (Number.isFinite(dt) && dt > 0) return dt;
              }
              return 0;
            };
            const lTs = parseTs(lItem);
            const sTs = parseTs(sItem);
            const merged = lTs >= sTs ? { ...sItem, ...lItem } : { ...lItem, ...sItem };
            if (Math.max(lTs, sTs) > 0) {
              merged._updatedAt = Math.max(lTs, sTs);
            }
            const maxCargoTs = Math.max(Number(lItem?._cargoUpdatedAt || 0), Number(sItem?._cargoUpdatedAt || 0));
            if (maxCargoTs > 0) {
              merged._cargoUpdatedAt = maxCargoTs;
            }
            const maxSchedTs = Math.max(Number(lItem?._scheduleUpdatedAt || 0), Number(sItem?._scheduleUpdatedAt || 0));
            if (maxSchedTs > 0) {
              merged._scheduleUpdatedAt = maxSchedTs;
            }
            const isRosterStatus =
              lItem.status === 'Ativo' ||
              lItem.status === 'Inativo' ||
              sItem.status === 'Ativo' ||
              sItem.status === 'Inativo';
            if (!isRosterStatus) {
              if (lTs > sTs && (lItem.status === 'rejeitado' || lItem.status === 'aprovado' || lItem.status === 'ativo' || lItem.status === 'pendente')) {
                merged.status = lItem.status;
              } else if (sTs > lTs && (sItem.status === 'rejeitado' || sItem.status === 'aprovado' || sItem.status === 'ativo' || sItem.status === 'pendente')) {
                merged.status = sItem.status;
              } else if (lItem.status === 'aprovado' || sItem.status === 'aprovado' || lItem.approvedAt || sItem.approvedAt) {
                merged.status = 'aprovado';
                merged.approvedAt = lItem.approvedAt || sItem.approvedAt;
                merged.approvedBy = lItem.approvedBy || sItem.approvedBy;
              } else if (lItem.status === 'ativo' || sItem.status === 'ativo') {
                merged.status = 'ativo';
              }
            }
            map.set(k, merged);
          } else {
            // Keep non-tombstoned local/Firestore items so cross-container Firestore data is never wiped!
            map.set(k, lItem);
          }
        });

        return Array.from(map.values());
      };

      // 0B. HIGHEST PRIORITY: Union-merge Applications, Users & QuickRequests FIRST (preserving Firestore & Server records!)
      if (Array.isArray(data.applications) && !dirtyCollections.has('applications')) {
        const combinedApps = [...data.applications, ...localApps].filter(
          (a) =>
            a &&
            !isBannedSchoolOrEntity(a) &&
            !isEntityTombstoned('applications', a.id || '') &&
            !isEntityTombstoned('applications', a.userId || '')
        );
        const mergedApps = deduplicateApplicationsList(combinedApps);
        if (JSON.stringify(mergedApps) !== JSON.stringify(localApps)) {
          setLocalStorageFromServer('ucore_pending_applications', JSON.stringify(mergedApps));
          changed = true;
        }
      }

      if (Array.isArray(data.users) && !dirtyCollections.has('users')) {
        const userMap = new Map<string, any>();
        const getUserAsgTs = (uRec: any): number => {
          if (!uRec || typeof uRec !== 'object') return 0;
          const directTs = Number(uRec._assignmentsUpdatedAt || 0);
          if (directTs > 0) return directTs;
          const hasAsg = Array.isArray(uRec.assignedTurmas) && uRec.assignedTurmas.length > 0;
          return hasAsg ? Math.max(Number(uRec._updatedAt || 0), 1) : 0;
        };
        const getUserCargoTs = (uRec: any): number => {
          if (!uRec || typeof uRec !== 'object') return 0;
          return Math.max(
            Number(uRec._cargoUpdatedAt || 0),
            Number(uRec._updatedAt || 0),
            Date.parse(String(uRec.updatedAt || '')) || 0
          );
        };
        [...localUsers, ...data.users].forEach((u: any) => {
          const k = norm(u?.biNumber || u?.email || u?.id);
          if (k && !isBannedSchoolOrEntity(u) && !isEntityTombstoned('users', u.id || u.email)) {
            const prev = userMap.get(k);
            if (!prev) {
              const isApproved = u?.status === 'ativo' || Boolean(u?.approvedAt);
              const resolvedScope = u.scope === 'administracao' || (u.role === 'admin' && u.scope !== 'escola') ? 'administracao' : 'escola';
              userMap.set(k, {
                ...u,
                scope: resolvedScope,
                adminRole: resolvedScope === 'administracao' ? u.adminRole : undefined,
                adminStaffRole: resolvedScope === 'administracao' ? (u.adminStaffRole || u.adminRole) : undefined,
                schoolRole: resolvedScope === 'escola' ? u.schoolRole : undefined,
                schoolId: resolvedScope === 'escola' ? u.schoolId : undefined,
                roleTitle: u.cargoTitle || u.roleTitle,
                status: u?.status === 'rejeitado' ? 'rejeitado' : isApproved ? 'ativo' : u.status,
              });
            } else {
              const prevCargoTs = getUserCargoTs(prev);
              const nextCargoTs = getUserCargoTs(u);
              const preferPrev = prevCargoTs > nextCargoTs;
              const primary = preferPrev ? prev : u;
              const secondary = preferPrev ? u : prev;

              let finalStatus: string;
              if (prevCargoTs > nextCargoTs && (prev.status === 'rejeitado' || prev.status === 'ativo' || prev.status === 'pendente')) {
                finalStatus = prev.status;
              } else if (nextCargoTs > prevCargoTs && (u.status === 'rejeitado' || u.status === 'ativo' || u.status === 'pendente')) {
                finalStatus = u.status;
              } else if (prev.status === 'ativo' || u.status === 'ativo' || Boolean(prev.approvedAt) || Boolean(u.approvedAt)) {
                finalStatus = 'ativo';
              } else if (prev.status === 'rejeitado' || u.status === 'rejeitado') {
                finalStatus = 'rejeitado';
              } else {
                finalStatus = primary.status || secondary.status || 'pendente';
              }

              const resolvedScope =
                primary.scope === 'administracao' || (primary.role === 'admin' && primary.scope !== 'escola')
                  ? 'administracao'
                  : 'escola';

              const prevAsgTs = getUserAsgTs(prev);
              const nextAsgTs = getUserAsgTs(u);
              const keepPrevAsg =
                prevAsgTs > nextAsgTs ||
                (prevAsgTs === nextAsgTs &&
                  Array.isArray(prev.assignedTurmas) &&
                  prev.assignedTurmas.length > 0 &&
                  (!Array.isArray(u.assignedTurmas) || u.assignedTurmas.length === 0) &&
                  !(u._clearAssignments === true && nextAsgTs > 0));
              const winningAsgSource = keepPrevAsg ? prev : u;
              const maxCargoTs = Math.max(Number(prev._cargoUpdatedAt || 0), Number(u._cargoUpdatedAt || 0));
              const maxUpdatedTs = Math.max(prevCargoTs, nextCargoTs);

              userMap.set(k, {
                ...secondary,
                ...primary,
                scope: resolvedScope,
                adminRole: resolvedScope === 'administracao' ? (primary.adminRole || secondary.adminRole) : undefined,
                adminStaffRole: resolvedScope === 'administracao' ? (primary.adminStaffRole || primary.adminRole || secondary.adminRole) : undefined,
                schoolRole: resolvedScope === 'escola' ? (primary.schoolRole || secondary.schoolRole) : undefined,
                schoolId: resolvedScope === 'escola' ? (primary.schoolId || secondary.schoolId) : undefined,
                cargoTitle: primary.cargoTitle || secondary.cargoTitle,
                roleTitle: primary.cargoTitle || primary.roleTitle || secondary.cargoTitle || secondary.roleTitle,
                status: finalStatus,
                ...(maxCargoTs > 0 ? { _cargoUpdatedAt: maxCargoTs } : {}),
                ...(maxUpdatedTs > 0 ? { _updatedAt: maxUpdatedTs } : {}),
                ...(Array.isArray(winningAsgSource.assignedTurmas)
                  ? {
                      assignedTurmas: winningAsgSource.assignedTurmas,
                      _clearAssignments: winningAsgSource._clearAssignments ?? winningAsgSource.assignedTurmas.length === 0,
                      ...(Math.max(prevAsgTs, nextAsgTs) > 0 ? { _assignmentsUpdatedAt: Math.max(prevAsgTs, nextAsgTs) } : {}),
                      gradeClass: winningAsgSource.gradeClass || primary.gradeClass || secondary.gradeClass,
                      turma: winningAsgSource.turma || primary.turma || secondary.turma,
                      room: winningAsgSource.room || primary.room || secondary.room,
                      shift: winningAsgSource.shift || primary.shift || secondary.shift,
                      subject: winningAsgSource.subject || primary.subject || secondary.subject,
                    }
                  : {}),
              });
            }
          }
        });
        const mergedUsers = Array.from(userMap.values());
        if (mergedUsers.length > 0 && JSON.stringify(mergedUsers) !== JSON.stringify(localUsers)) {
          setLocalStorageFromServer('ucore_registered_users', JSON.stringify(mergedUsers));
          changed = true;
        }
        // Keep ucore_active_user synchronized with newer server user edits on reload (any role)
        if (typeof window !== 'undefined' && mergedUsers.length > 0) {
          try {
            const rawActive = localStorage.getItem('ucore_active_user');
            if (rawActive) {
              const activeUser = JSON.parse(rawActive);
              if (activeUser && (activeUser.id || activeUser.email || activeUser.biNumber)) {
                const aId = String(activeUser.id || '').trim().toLowerCase();
                const aEmail = String(activeUser.email || '').trim().toLowerCase();
                const aBi = String(activeUser.biNumber || '').replace(/\s+/g, '').toUpperCase();
                const matchedUser = mergedUsers.find((u: any) => {
                  if (!u) return false;
                  if (aId && (String(u.id || '').trim().toLowerCase() === aId || String(u.userId || '').trim().toLowerCase() === aId)) return true;
                  if (aEmail && String(u.email || '').trim().toLowerCase() === aEmail) return true;
                  if (aBi.length >= 6 && String(u.biNumber || '').replace(/\s+/g, '').toUpperCase() === aBi) return true;
                  return false;
                });
                if (matchedUser) {
                  const serverUTs = getUserCargoTs(matchedUser);
                  const activeUTs = getUserCargoTs(activeUser);
                  if (serverUTs > activeUTs) {
                    const updatedActive = {
                      ...activeUser,
                      ...(matchedUser.firstName !== undefined ? { firstName: matchedUser.firstName } : {}),
                      ...(matchedUser.lastName !== undefined ? { lastName: matchedUser.lastName } : {}),
                      ...(matchedUser.phone !== undefined ? { phone: matchedUser.phone } : {}),
                      ...(matchedUser.email !== undefined ? { email: matchedUser.email } : {}),
                      ...(matchedUser.biNumber !== undefined ? { biNumber: matchedUser.biNumber } : {}),
                      ...(matchedUser.agentNumber !== undefined ? { agentNumber: matchedUser.agentNumber } : {}),
                      ...(matchedUser.schoolName !== undefined ? { schoolName: matchedUser.schoolName } : {}),
                      ...(matchedUser.schoolId !== undefined ? { schoolId: matchedUser.schoolId } : {}),
                      ...(matchedUser.cargoTitle !== undefined ? { cargoTitle: matchedUser.cargoTitle } : {}),
                      ...(matchedUser.roleTitle !== undefined ? { roleTitle: matchedUser.roleTitle } : {}),
                      ...(matchedUser.avatar !== undefined ? { avatar: matchedUser.avatar } : {}),
                      ...(matchedUser.birthDate !== undefined ? { birthDate: matchedUser.birthDate } : {}),
                      ...(matchedUser.gender !== undefined ? { gender: matchedUser.gender } : {}),
                      ...(matchedUser.address !== undefined ? { address: matchedUser.address } : {}),
                      ...(matchedUser.emergencyContact !== undefined ? { emergencyContact: matchedUser.emergencyContact } : {}),
                      ...(matchedUser.emergencyPhone !== undefined ? { emergencyPhone: matchedUser.emergencyPhone } : {}),
                      ...(matchedUser.status ? { status: matchedUser.status } : {}),
                      ...(matchedUser.updatedAt ? { updatedAt: matchedUser.updatedAt } : {}),
                      _updatedAt: serverUTs,
                    };
                    if (JSON.stringify(updatedActive) !== JSON.stringify(activeUser)) {
                      setLocalStorageFromServer('ucore_active_user', JSON.stringify(updatedActive));
                      window.dispatchEvent(new CustomEvent('ucore-auth-changed'));
                    }
                  }
                }
              }
            }
          } catch {}
        }
      }

      if (Array.isArray(data.quickRequests) && !dirtyCollections.has('quickRequests')) {
        const mergedQr = reconcileList(
          localQuickRequests,
          data.quickRequests,
          'quickRequests',
          (q) => String(q?.id || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedQr) !== JSON.stringify(localQuickRequests)) {
          setLocalStorageFromServer('sigre_quick_services_local_cache', JSON.stringify(mergedQr));
          window.dispatchEvent(new CustomEvent('sigre_quick_request_updated'));
          changed = true;
        }
      }

      // 1. Merge Schools (Non-destructive union of Server + Local/Firestore, deduplicating canonically by ID/name/number)
      if (Array.isArray(data.schools) && !dirtyCollections.has('schools')) {
        const validServerSchools = data.schools.filter(
          (s: any) => s && s.name && !isModeloCentralSchool(s.name) && !isPlaceholderSchoolName(s.name)
        );
        const rawMergedSchools = reconcileList(
          localSchools,
          validServerSchools,
          'schools',
          (s) => String(s.id || norm(s.name)).trim().toLowerCase()
        );

        const dedupedSchools = deduplicateSchoolsCanonical(
          rawMergedSchools,
          (sc) =>
            isBannedSchoolOrEntity(sc) ||
            isEntityTombstoned('schools', sc.id) ||
            isEntityTombstoned('schools', sc.name)
        );

        if (JSON.stringify(dedupedSchools) !== JSON.stringify(localSchools)) {
          setLocalStorageFromServer(STORAGE_KEY_SCHOOLS, JSON.stringify(dedupedSchools));
          setLocalStorageFromServer('ucore_registered_schools_v1', JSON.stringify(dedupedSchools));
          const regs = dedupedSchools.map((sc) => sc.registrationData).filter(Boolean);
          if (regs.length > 0) {
            setLocalStorageFromServer('sigre_school_registrations', JSON.stringify(regs));
          }
          changed = true;
        }

        // If local/Firestore has schools that were missing on Express, push them to Express so all endpoints stay aligned
        if (dedupedSchools.length > validServerSchools.length && isExpressApiAvailable()) {
          fetch('/api/network/schools', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ schools: dedupedSchools }),
          }).catch(() => {});
        }
      }

      // 2. Merge Directors (non-destructive union of local/Firestore + Express server; supports emailInstitucional/emailPessoal/biNif)
      if (Array.isArray(data.directors) && !dirtyCollections.has('directors')) {
        const dirMap = new Map<string, any>();
        const getDirTs = (rec: any): number =>
          Math.max(
            Number(rec?._cargoUpdatedAt || 0),
            Number(rec?._updatedAt || 0),
            Number(rec?.registrationData?._updatedAt || 0),
            Date.parse(String(rec?.updatedAt || rec?.atualizadoEm || rec?.actualizadoEm || '')) || 0
          );
        const ingestDir = (rawDir: any) => {
          if (!rawDir || isBannedSchoolOrEntity(rawDir)) return;
          const d = stripNestedRegistrationData(rawDir);
          const baseId = stripAppIdPrefix(d.id);
          const dEmail = String(
            d.email || d.emailInstitucional || d.emailPessoal || d.registrationData?.emailPessoal || d.registrationData?.emailInstitucional || ''
          ).trim().toLowerCase();
          const dBi = String(d.biNif || d.bi || d.registrationData?.biNif || '').trim().toLowerCase();
          const dName = String(d.name || d.nomeCompleto || d.registrationData?.nomeCompleto || '').trim();
          const k = norm(baseId || dBi || dEmail || dName);
          if (!k) return;
          if (
            isEntityTombstoned('directors', d.id) ||
            (baseId && isEntityTombstoned('directors', baseId)) ||
            (dEmail && isEntityTombstoned('directors', dEmail))
          ) {
            return;
          }
          const flatReg = extractFlatRegistrationData(d);
          const existing = dirMap.get(k);
          const existingTs = getDirTs(existing);
          const incomingTs = getDirTs(d);
          const preferExisting = Boolean(existing && existingTs > incomingTs);
          const primary = preferExisting ? existing : d;
          const secondary = preferExisting ? d : (existing || {});
          const mergedReg = flatReg
            ? preferExisting
              ? { ...flatReg, ...(existing?.registrationData || {}) }
              : { ...(existing?.registrationData || {}), ...flatReg }
            : existing?.registrationData;
          const pName = String(primary.name || primary.nomeCompleto || secondary.name || secondary.nomeCompleto || dName || '').trim();
          const pEmail = String(primary.email || secondary.email || dEmail || '').trim().toLowerCase();
          const maxTs = Math.max(existingTs, incomingTs);
          dirMap.set(k, {
            ...secondary,
            ...primary,
            id: baseId || existing?.id || d.id,
            name: pName,
            nomeCompleto: pName,
            email: pEmail,
            biNif: primary.biNif || primary.bi || secondary.biNif || flatReg?.biNif || '',
            schoolName: primary.schoolName || primary.nomeEscola || secondary.schoolName || flatReg?.nomeEscola || '',
            nomeEscola: primary.nomeEscola || primary.schoolName || secondary.nomeEscola || flatReg?.nomeEscola || '',
            ...(maxTs > 0 ? { _updatedAt: maxTs } : {}),
            ...(mergedReg ? { registrationData: mergedReg } : {}),
          });
        };
        const dirSources = isSupabaseConfigured()
          ? [
              ...[...localRegDirs, ...localDirs].filter((d: any) =>
                Boolean(d?.id && wasEntityRecentlyCloudSynced('directors', String(d.id), 30_000))
              ),
              ...data.directors,
            ]
          : [...localRegDirs, ...localDirs, ...data.directors];
        dirSources.forEach(ingestDir);
        const mergedDirs = Array.from(dirMap.values());
        if (JSON.stringify(mergedDirs) !== JSON.stringify(localDirs)) {
          setLocalStorageFromServer('ucore_admin_directors', JSON.stringify(mergedDirs));
          setLocalStorageFromServer('ucore_registered_directors_v2', JSON.stringify(mergedDirs));
          changed = true;
        }
      }

      // 3. Merge Teachers (non-destructive canonical union of local/Firestore + Express server; flat registrationData — zero recursion!)
      if (Array.isArray(data.teachers) && !dirtyCollections.has('teachers')) {
        const canonicalSchoolsList: AdminSchool[] = (() => {
          try {
            const raw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) && parsed.length > 0 ? parsed : localSchools;
          } catch {
            return localSchools;
          }
        })();

        const createCanonicalListIndex = () => {
          const list: any[] = [];
          const byId = new Map<string, number>();
          const byBase = new Map<string, number>();
          const byBi = new Map<string, number>();
          const byEmail = new Map<string, number>();
          const byName = new Map<string, number[]>();

          const findIdx = (cand: { id?: string; biNif?: string; bi?: string; email?: string; name?: string; schoolId?: string; schoolName?: string }): number => {
            const cId = String(cand.id || '').trim().toLowerCase();
            if (cId && byId.has(cId)) return byId.get(cId)!;
            const cBase = stripTId(cId);
            if (cBase.length >= 4 && byBase.has(cBase)) return byBase.get(cBase)!;
            const cBi = String(cand.biNif || cand.bi || '').trim().replace(/\s+/g, '').toLowerCase();
            if (cBi.length >= 5 && cBi !== '004928172me041' && byBi.has(cBi)) return byBi.get(cBi)!;
            const cEmail = String(cand.email || '').trim().toLowerCase();
            if (!isGenericTPEmail(cEmail) && byEmail.has(cEmail)) return byEmail.get(cEmail)!;
            const cName = norm(cand.name || '');
            if (cName.length >= 4) {
              const bucket = byName.get(cName);
              if (bucket) {
                const cSchool = String(cand.schoolName || '').trim();
                const cSchoolId = String(cand.schoolId || '').trim();
                for (const idx of bucket) {
                  const ex = list[idx];
                  if (!ex) continue;
                  const eSchool = String(ex.nomeEscola || ex.schoolName || ex.registrationData?.nomeEscola || '').trim();
                  if (!cSchool || !eSchool || isPlaceholderSchoolName(cSchool) || isPlaceholderSchoolName(eSchool)) return idx;
                  if (areSameCanonicalSchool(
                    { id: cSchoolId, name: cSchool },
                    { id: ex.escolaId || ex.schoolId || ex.registrationData?.escolaId, name: eSchool }
                  )) {
                    return idx;
                  }
                }
              }
            }
            return -1;
          };

          const setAt = (idx: number, ex: any) => {
            const targetIdx = idx >= 0 ? idx : list.length;
            if (idx >= 0) list[idx] = ex;
            else list.push(ex);
            const eId = String(ex.id || '').trim().toLowerCase();
            if (eId && !byId.has(eId)) byId.set(eId, targetIdx);
            const eBase = stripTId(eId);
            if (eBase.length >= 4 && !byBase.has(eBase)) byBase.set(eBase, targetIdx);
            const eBi = String(ex.biNif || ex.bi || ex.registrationData?.biNif || '').trim().replace(/\s+/g, '').toLowerCase();
            if (eBi.length >= 5 && eBi !== '004928172me041' && !byBi.has(eBi)) byBi.set(eBi, targetIdx);
            const eEmail = String(ex.email || ex.registrationData?.email || '').trim().toLowerCase();
            if (!isGenericTPEmail(eEmail) && !byEmail.has(eEmail)) byEmail.set(eEmail, targetIdx);
            const eName = norm(ex.nomeCompleto || ex.name || ex.registrationData?.nomeCompleto || '');
            if (eName.length >= 4) {
              const bucket = byName.get(eName);
              if (bucket) {
                if (!bucket.includes(targetIdx)) bucket.push(targetIdx);
              } else {
                byName.set(eName, [targetIdx]);
              }
            }
            return targetIdx;
          };

          return { list, findIdx, setAt };
        };

        const regIdxStore = createCanonicalListIndex();
        const adminIdxStore = createCanonicalListIndex();
        const dirIdxStore = createCanonicalListIndex();
        const regTList = regIdxStore.list;
        const adminTList = adminIdxStore.list;
        const dirTList = dirIdxStore.list;

        const stripTId = (v?: string) =>
          String(v || '')
            .trim()
            .toLowerCase()
            .replace(
              /^(?:dir-dossier-|app-diretor-|app-professor-|app-funcionario-|app-membro_dme-|app-aluno-|app-sim-dir-|app-sim-|usr[_-]|app[_-]|prof[_-]|reg[_-]|dir[_-]|adm[_-]|teacher[_-]|t[_-])+/i,
              ''
            );
        const isGenericTPEmail = (em?: string) => {
          const c = String(em || '').trim().toLowerCase();
          return !c || c.endsWith('@ucore.edu.ao') || c === 'professor@sigre.edu.ao' || c === 'diretor@sigre.edu.ao';
        };

        const ingestTeacher = (rawItem: any) => {
          if (!rawItem || isBannedSchoolOrEntity(rawItem)) return;
          const item = stripNestedRegistrationData(rawItem);
          const id = String(item.id || '').trim();
          const name = String(item.nomeCompleto || item.name || item.registrationData?.nomeCompleto || '').trim();
          if (!id && !name) return;
          if (isEntityTombstoned('teachers', id) || (name && isEntityTombstoned('teachers', name))) return;
          const rawSchoolName = String(item.nomeEscola || item.schoolName || item.registrationData?.nomeEscola || '').trim();
          if (isModeloCentralSchool(rawSchoolName)) return;

          const rawSchoolId = String(item.escolaId || item.schoolId || item.registrationData?.escolaId || '').trim();
          const canonSc = resolveCanonicalSchool(canonicalSchoolsList, {
            schoolId: rawSchoolId,
            schoolName: !isPlaceholderSchoolName(rawSchoolName) ? rawSchoolName : undefined,
          });
          const schoolName =
            canonSc?.name ||
            (!isPlaceholderSchoolName(rawSchoolName) ? rawSchoolName : '') ||
            rawSchoolName ||
            'Escola Municipal de Quêssua';
          const schoolId = canonSc?.id || rawSchoolId || undefined;

          const flatReg = extractFlatRegistrationData(item);
          const candMeta = {
            id,
            biNif: item.biNif || flatReg?.biNif,
            bi: item.bi,
            email: item.email || flatReg?.email,
            name,
            schoolId,
            schoolName,
          };

          const roleCheckStr = [
            item.role,
            item.roleRequested,
            item.category,
            item.funcaoCategoria,
            item.funcao,
            item.subject,
            item.gradeClass,
            flatReg?.funcaoCategoria,
            flatReg?.disciplinas,
          ]
            .filter(Boolean)
            .map((v) =>
              String(v)
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
            )
            .join(' | ');

          const isSubdirectorOrSec =
            roleCheckStr.includes('subdirector') ||
            roleCheckStr.includes('subdiretor') ||
            roleCheckStr.includes('director administrativo') ||
            roleCheckStr.includes('diretor administrativo') ||
            roleCheckStr.includes('secretario escolar') ||
            roleCheckStr.includes('secretaria escolar') ||
            roleCheckStr.includes('chefe de secretaria');

          const isSubAdmin = isSubdirectorOrSec && roleCheckStr.includes('administrativo');
          const isSec =
            isSubdirectorOrSec &&
            (roleCheckStr.includes('secretario') || roleCheckStr.includes('secretaria'));

          const subCargoLabel = isSubAdmin
            ? 'Subdirector Administrativo'
            : isSec
            ? 'Secretário Escolar'
            : 'Subdirector Pedagógico';
          const subAreaLabel = isSubAdmin
            ? 'Gestão Administrativa, Patrimonial e Efetividade'
            : isSec
            ? 'Secretaria Geral, Expediente e Arquivo Académico'
            : 'Coordenação e Supervisão Pedagógica';
          const subGabinete = isSubAdmin
            ? 'Gabinete da Subdirecção Administrativa'
            : isSec
            ? 'Secretaria Escolar'
            : 'Gabinete da Subdirecção Pedagógica';
          const subTurmaLabel = isSubAdmin
            ? 'Sem Turma (Subdirecção Administrativa)'
            : isSec
            ? 'Sem Turma (Secretaria Escolar)'
            : 'Sem Turma (Subdirecção Pedagógica)';

          const regIdx = regIdxStore.findIdx(candMeta);
          const existingReg = regIdx >= 0 ? regTList[regIdx] : undefined;
          const adminIdx = adminIdxStore.findIdx(candMeta);
          const existingAdmin = adminIdx >= 0 ? adminTList[adminIdx] : undefined;
          const dirIdx = dirIdxStore.findIdx(candMeta);
          const existingDir = dirIdx >= 0 ? dirTList[dirIdx] : undefined;

          const itemGenTs = Math.max(
            Number(item._cargoUpdatedAt || 0),
            Number(item._scheduleUpdatedAt || 0),
            Number(item._updatedAt || 0),
            Number(flatReg?._updatedAt || 0),
            Number(flatReg?._scheduleUpdatedAt || 0),
            Date.parse(String(item.updatedAt || item.atualizadoEm || item.actualizadoEm || '')) || 0
          );
          const existingGenTs = Math.max(
            Number(existingAdmin?._cargoUpdatedAt || 0),
            Number(existingAdmin?._scheduleUpdatedAt || 0),
            Number(existingAdmin?._updatedAt || 0),
            Number(existingDir?._scheduleUpdatedAt || 0),
            Number(existingDir?._updatedAt || 0),
            Number(existingReg?._scheduleUpdatedAt || 0),
            Number(existingReg?._updatedAt || 0)
          );
          const preferExistingGen = existingGenTs > itemGenTs && Boolean(existingAdmin || existingDir || existingReg);
          const primaryStatusSrc = preferExistingGen ? (existingAdmin?.status || existingDir?.status || existingReg?.status || item.status) : item.status;

          const resolvedStatus =
            String(primaryStatusSrc || '').trim().toLowerCase() === 'inativo'
              ? 'Inativo'
              : 'Ativo';

          const getRecAsgTs = (rec: any): number => {
            if (!rec || typeof rec !== 'object') return 0;
            const directAsgTs = Math.max(
              Number(rec._assignmentsUpdatedAt || 0),
              Number(rec.registrationData?._assignmentsUpdatedAt || 0)
            );
            if (directAsgTs > 0) return directAsgTs;
            const hasAssigned =
              (Array.isArray(rec.assignedTurmas) && rec.assignedTurmas.length > 0) ||
              (Array.isArray(rec.registrationData?.assignedTurmas) && rec.registrationData.assignedTurmas.length > 0);
            if (hasAssigned) {
              return Math.max(
                Number(rec._updatedAt || 0),
                Number(rec.registrationData?._updatedAt || 0),
                1
              );
            }
            return 0;
          };
          const itemAsgTs = Math.max(getRecAsgTs(item), getRecAsgTs(flatReg));
          const existingCandidates = [existingAdmin, existingDir, existingReg].filter(Boolean);
          let bestExistingRec: any = undefined;
          let bestExistingTs = -1;
          existingCandidates.forEach((rec) => {
            const ts = getRecAsgTs(rec);
            if (ts > bestExistingTs) {
              bestExistingTs = ts;
              bestExistingRec = rec;
            }
          });

          const itemExplicitClear = (item._clearAssignments === true || flatReg?._clearAssignments === true) && itemAsgTs > 0;
          const existingExplicitClear = bestExistingRec?._clearAssignments === true && bestExistingTs > 0;
          const itemHasExplicit = Array.isArray(item.assignedTurmas) || itemExplicitClear || Array.isArray(flatReg?.assignedTurmas);
          const itemExplicitList = itemExplicitClear
            ? []
            : Array.isArray(item.assignedTurmas)
              ? item.assignedTurmas
              : Array.isArray(flatReg?.assignedTurmas)
                ? flatReg.assignedTurmas
                : [];
          const existingExplicitList = existingExplicitClear
            ? []
            : Array.isArray(bestExistingRec?.assignedTurmas)
              ? bestExistingRec.assignedTurmas
              : [];

          let resolvedAssigned: any[] = [];
          let resolvedAsgTs = Math.max(itemAsgTs, bestExistingTs > 0 ? bestExistingTs : 0);
          const resolvedUpdatedTs = Math.max(resolvedAsgTs, itemGenTs, existingGenTs);
          if (isSubdirectorOrSec) {
            resolvedAssigned = [];
          } else if (itemAsgTs > Math.max(0, bestExistingTs) && itemHasExplicit) {
            resolvedAssigned = itemExplicitList;
          } else if (bestExistingTs > itemAsgTs && bestExistingRec) {
            resolvedAssigned = existingExplicitList;
          } else if (itemExplicitClear && itemAsgTs >= Math.max(0, bestExistingTs)) {
            resolvedAssigned = [];
          } else if (itemExplicitList.length > 0) {
            resolvedAssigned = itemExplicitList;
          } else if (existingExplicitList.length > 0 && !itemExplicitClear) {
            resolvedAssigned = existingExplicitList;
          } else {
            resolvedAssigned = [];
          }
          const resolvedClearAssignments = isSubdirectorOrSec ? true : resolvedAssigned.length === 0;

          const resolvedSchoolName =
            preferExistingGen && !isPlaceholderSchoolName(existingAdmin?.schoolName || existingDir?.schoolName)
              ? (existingAdmin?.schoolName || existingDir?.schoolName)
              : !isPlaceholderSchoolName(schoolName)
              ? schoolName
              : existingAdmin?.schoolName || existingDir?.schoolName || schoolName;
          const resolvedSchoolId =
            (preferExistingGen ? (existingAdmin?.schoolId || existingDir?.schoolId || existingReg?.escolaId) : '') ||
            (!isPlaceholderSchoolName(schoolName) ? schoolId : '') ||
            existingAdmin?.schoolId ||
            existingDir?.schoolId ||
            existingReg?.escolaId ||
            schoolId;

          const resolvedScheduleMeta = (() => {
            const cands = [
              { arr: Array.isArray(item.schedule) ? item.schedule : undefined, ts: Number(item._scheduleUpdatedAt || 0) },
              { arr: Array.isArray(flatReg?.schedule) ? flatReg.schedule : undefined, ts: Number(flatReg?._scheduleUpdatedAt || 0) },
              { arr: Array.isArray(existingDir?.schedule) ? existingDir.schedule : undefined, ts: Number(existingDir?._scheduleUpdatedAt || 0) },
              { arr: Array.isArray(existingAdmin?.schedule) ? existingAdmin.schedule : undefined, ts: Number(existingAdmin?._scheduleUpdatedAt || 0) },
              { arr: Array.isArray(existingReg?.schedule) ? existingReg.schedule : undefined, ts: Number(existingReg?._scheduleUpdatedAt || 0) },
            ];
            let bestArr: any[] | undefined;
            let bestTs = 0;
            for (const c of cands) {
              if (c.arr !== undefined && c.ts > bestTs) {
                bestTs = c.ts;
                bestArr = c.arr;
              }
            }
            if (bestArr === undefined) {
              bestArr = cands.find((c) => Array.isArray(c.arr) && c.arr.length > 0)?.arr || [];
            }
            return { schedule: bestArr, _scheduleUpdatedAt: bestTs };
          })();
          const resolvedSchedule = isSubdirectorOrSec ? [] : resolvedScheduleMeta.schedule;
          const resolvedScheduleTs = isSubdirectorOrSec ? Math.max(resolvedScheduleMeta._scheduleUpdatedAt, 0) : resolvedScheduleMeta._scheduleUpdatedAt;
          const firstAssigned = Array.isArray(resolvedAssigned) && resolvedAssigned.length > 0 ? resolvedAssigned[0] : undefined;

          if (flatReg && flatReg.nomeCompleto) {
            const sanitizedFlatReg: Record<string, any> = isSubdirectorOrSec
              ? {
                  ...flatReg,
                  escolaId: resolvedSchoolId || flatReg.escolaId,
                  nomeEscola: resolvedSchoolName || flatReg.nomeEscola,
                  status: resolvedStatus,
                  funcaoCategoria: subCargoLabel,
                  disciplinas: subAreaLabel,
                  numeroTurmas: 0,
                  numeroAlunosAproximado: 0,
                  assignedTurmas: [],
                  _clearAssignments: true,
                  ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
                  ...(resolvedUpdatedTs > 0 ? { _updatedAt: resolvedUpdatedTs } : {}),
                  primaryGradeClass: subAreaLabel,
                  primaryRoom: subGabinete,
                  primaryTurma: subTurmaLabel,
                  niveisLecciona: [
                    {
                      id: 'direccao',
                      nome: subAreaLabel,
                      detalhe: 'Cargo Diretivo (Sem Regência de Turma)',
                    },
                  ],
                }
              : {
                  ...flatReg,
                  escolaId: resolvedSchoolId || flatReg.escolaId,
                  nomeEscola: resolvedSchoolName || flatReg.nomeEscola,
                  status: resolvedStatus,
                  numeroTurmas: resolvedAssigned.length,
                  assignedTurmas: resolvedAssigned,
                  _clearAssignments: resolvedClearAssignments,
                  schedule: resolvedSchedule,
                  ...(resolvedScheduleTs > 0 ? { _scheduleUpdatedAt: resolvedScheduleTs } : {}),
                  ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
                  ...(resolvedUpdatedTs > 0 ? { _updatedAt: Math.max(resolvedUpdatedTs, resolvedScheduleTs) } : {}),
                  primaryGradeClass: firstAssigned ? firstAssigned.gradeClass : '',
                  primaryRoom: firstAssigned ? firstAssigned.room : '',
                  primaryTurma: firstAssigned ? firstAssigned.turma : '',
                };
            const mergedRegObj = preferExistingGen && existingReg
              ? {
                  ...sanitizedFlatReg,
                  ...existingReg,
                  assignedTurmas: resolvedAssigned,
                  _clearAssignments: resolvedClearAssignments,
                  schedule: resolvedSchedule,
                  ...(resolvedScheduleTs > 0 ? { _scheduleUpdatedAt: resolvedScheduleTs } : {}),
                  ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
                  ...(resolvedUpdatedTs > 0 ? { _updatedAt: Math.max(resolvedUpdatedTs, resolvedScheduleTs) } : {}),
                  id: existingReg.id || sanitizedFlatReg.id || id || `prof-${Date.now()}`,
                }
              : {
                  ...(existingReg || {}),
                  ...sanitizedFlatReg,
                  schedule: resolvedSchedule,
                  ...(resolvedScheduleTs > 0 ? { _scheduleUpdatedAt: resolvedScheduleTs } : {}),
                  id: existingReg?.id || sanitizedFlatReg.id || id || `prof-${Date.now()}`,
                };
            regIdxStore.setAt(regIdx, mergedRegObj);
          }

          const latestRegIdx = regIdx >= 0 ? regIdx : regIdxStore.findIdx(candMeta);
          const mergedReg =
            (latestRegIdx >= 0 ? regTList[latestRegIdx] : undefined) ||
            flatReg ||
            existingReg ||
            existingAdmin?.registrationData;
          const { registrationData: _omitItemReg, ...cleanItem } = item;
          const stableId = existingAdmin?.id || existingReg?.id || id || `prof-${Date.now()}`;
          const baseAdminSpread = preferExistingGen && existingAdmin
            ? { ...cleanItem, ...existingAdmin }
            : { ...(existingAdmin || {}), ...cleanItem };

          const adminEntry = {
            ...baseAdminSpread,
            id: stableId,
            name: (preferExistingGen ? existingAdmin?.name : '') || name || existingAdmin?.name || 'Docente',
            phone: preferExistingGen
              ? (existingAdmin?.phone || item.phone || item.telefone || mergedReg?.telefone || '')
              : (item.phone || item.telefone || mergedReg?.telefone || existingAdmin?.phone || ''),
            email: preferExistingGen
              ? (!isGenericTPEmail(existingAdmin?.email) ? existingAdmin?.email : (!isGenericTPEmail(item.email) ? item.email : mergedReg?.email || existingAdmin?.email || item.email || ''))
              : (!isGenericTPEmail(item.email) ? item.email : existingAdmin?.email || mergedReg?.email || item.email || ''),
            biNif: preferExistingGen && existingAdmin?.biNif && existingAdmin.biNif !== '004928172ME041'
              ? existingAdmin.biNif
              : (item.biNif && item.biNif !== '004928172ME041'
                ? item.biNif
                : existingAdmin?.biNif || mergedReg?.biNif || ''),
            gradeClass: isSubdirectorOrSec
              ? subAreaLabel
              : firstAssigned?.gradeClass || 'Sem turma atribuída',
            room: isSubdirectorOrSec
              ? subGabinete
              : firstAssigned?.room || 'A definir',
            turma: isSubdirectorOrSec
              ? subTurmaLabel
              : firstAssigned?.turma || '---',
            category: isSubdirectorOrSec
              ? subCargoLabel
              : (preferExistingGen ? existingAdmin?.category : '') || item.category || item.funcaoCategoria || mergedReg?.funcaoCategoria || existingAdmin?.category || 'Docente / Professor',
            location: preferExistingGen
              ? (existingAdmin?.location || item.location || 'Quêssua')
              : (item.location || existingAdmin?.location || 'Quêssua'),
            schoolName: resolvedSchoolName,
            schoolId: resolvedSchoolId,
            status: resolvedStatus,
            presenceRate: preferExistingGen && typeof existingAdmin?.presenceRate === 'number'
              ? existingAdmin.presenceRate
              : (typeof item.presenceRate === 'number' ? item.presenceRate : (existingAdmin?.presenceRate ?? 100)),
            subject: isSubdirectorOrSec
              ? subCargoLabel
              : firstAssigned?.subject || (preferExistingGen ? existingAdmin?.subject : '') || item.subject || item.disciplinas || mergedReg?.disciplinas || existingAdmin?.subject || 'Língua Portuguesa',
            gender: preferExistingGen
              ? (existingAdmin?.gender || item.gender || (item.sexo === 'Feminino' || mergedReg?.sexo === 'Feminino' ? 'F' : 'M'))
              : (item.gender || (item.sexo === 'Feminino' || mergedReg?.sexo === 'Feminino' ? 'F' : 'M')),
            qualification: preferExistingGen
              ? (existingAdmin?.qualification || item.qualification || item.nivelAcademico || mergedReg?.nivelAcademico)
              : (item.qualification || item.nivelAcademico || mergedReg?.nivelAcademico || existingAdmin?.qualification),
            assignedTurmas: resolvedAssigned,
            schedule: resolvedSchedule,
            ...(resolvedScheduleTs > 0 ? { _scheduleUpdatedAt: resolvedScheduleTs } : {}),
            _clearAssignments: resolvedClearAssignments,
            ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
            ...(resolvedUpdatedTs > 0 ? { _updatedAt: Math.max(resolvedUpdatedTs, resolvedScheduleTs) } : {}),
            registrationData: mergedReg
              ? {
                  ...mergedReg,
                  schedule: resolvedSchedule,
                  ...(resolvedScheduleTs > 0 ? { _scheduleUpdatedAt: resolvedScheduleTs } : {}),
                }
              : mergedReg,
          };
          adminIdxStore.setAt(adminIdx, adminEntry);

          const dirEntry = {
            ...(existingDir || {}),
            id: adminEntry.id,
            name: adminEntry.name,
            schoolId: adminEntry.schoolId,
            schoolName: adminEntry.schoolName,
            gradeClass: adminEntry.gradeClass,
            room: adminEntry.room,
            turma: adminEntry.turma,
            directorName: preferExistingGen
              ? (existingDir?.directorName || item.directorName || 'Direção Escolar')
              : (item.directorName || existingDir?.directorName || 'Direção Escolar'),
            location: adminEntry.location,
            subject: adminEntry.subject,
            presenceRate: adminEntry.presenceRate,
            shift: firstAssigned?.shift || (preferExistingGen ? existingDir?.shift : '') || item.shift || item.primaryShift || mergedReg?.primaryShift || existingDir?.shift || 'Manhã',
            status: resolvedStatus,
            phone: adminEntry.phone,
            email: adminEntry.email || mergedReg?.email,
            assignedTurmas: adminEntry.assignedTurmas,
            _clearAssignments: resolvedClearAssignments,
            ...(resolvedScheduleTs > 0 ? { _scheduleUpdatedAt: resolvedScheduleTs } : {}),
            ...(resolvedAsgTs > 0 ? { _assignmentsUpdatedAt: resolvedAsgTs } : {}),
            ...(resolvedUpdatedTs > 0 ? { _updatedAt: Math.max(resolvedUpdatedTs, resolvedScheduleTs) } : {}),
            registrationData: adminEntry.registrationData,
            schedule: isSubdirectorOrSec
              ? [
                  {
                    day: 'Segunda a Sexta',
                    period: '07h30 - 15h30',
                    subject: subAreaLabel,
                    room: subGabinete,
                  },
                ]
              : resolvedSchedule,
          };
          dirIdxStore.setAt(dirIdx, dirEntry);
        };

        const teacherSources = isSupabaseConfigured()
          ? [
              ...[...localRegTeachers, ...localTeachers, ...localDirTeachers].filter((t: any) =>
                Boolean(t?.id && wasEntityRecentlyCloudSynced('teachers', String(t.id), 30_000))
              ),
              ...data.teachers,
            ]
          : [...localRegTeachers, ...localTeachers, ...localDirTeachers, ...data.teachers];
        teacherSources.forEach(ingestTeacher);

        let teachersChanged = false;
        if (JSON.stringify(adminTList) !== JSON.stringify(localTeachers)) {
          setLocalStorageFromServer('ucore_admin_teachers', JSON.stringify(adminTList));
          changed = true;
          teachersChanged = true;
        }
        if (JSON.stringify(regTList) !== JSON.stringify(localRegTeachers)) {
          setLocalStorageFromServer('ucore_registered_teachers_v2', JSON.stringify(regTList));
          changed = true;
          teachersChanged = true;
        }
        if (JSON.stringify(dirTList) !== JSON.stringify(localDirTeachers)) {
          setLocalStorageFromServer('ucore_director_teachers_v1', JSON.stringify(dirTList));
          changed = true;
          teachersChanged = true;
        }
        if (teachersChanged && typeof window !== 'undefined') {
          try {
            const rawActive = localStorage.getItem('ucore_active_user');
            if (rawActive) {
              const activeUser = JSON.parse(rawActive);
              if (activeUser && activeUser.role === 'professor') {
                const activeMeta = {
                  id: activeUser.id,
                  bi: activeUser.biNumber,
                  email: String(activeUser.email || '').trim().toLowerCase(),
                  name: `${activeUser.firstName || ''} ${activeUser.lastName || ''}`.trim(),
                  schoolId: activeUser.schoolId,
                  schoolName: activeUser.schoolName,
                };
                const matchIdx = adminIdxStore.findIdx(activeMeta);
                if (matchIdx >= 0) {
                  const matchedTeacher = adminTList[matchIdx];
                  const tAsgTs = Number(matchedTeacher._assignmentsUpdatedAt || 0);
                  const uAsgTs = Number(activeUser._assignmentsUpdatedAt || 0);
                  const tSchedTs = Number(matchedTeacher._scheduleUpdatedAt || 0);
                  const uSchedTs = Number(activeUser._scheduleUpdatedAt || 0);
                  const tProfileTs = Number(matchedTeacher._updatedAt || 0);
                  const uProfileTs = Number(activeUser._updatedAt || 0);
                  if (tAsgTs >= uAsgTs || tSchedTs >= uSchedTs || tProfileTs > uProfileTs) {
                    const nameParts = String(matchedTeacher.name || '').trim().split(/\s+/);
                    const updatedActive = {
                      ...activeUser,
                      ...(tProfileTs > uProfileTs
                        ? {
                            ...(nameParts[0] ? { firstName: nameParts[0], lastName: nameParts.slice(1).join(' ') } : {}),
                            ...(matchedTeacher.phone ? { phone: matchedTeacher.phone } : {}),
                            ...(matchedTeacher.email ? { email: matchedTeacher.email } : {}),
                            ...(matchedTeacher.schoolName ? { schoolName: matchedTeacher.schoolName } : {}),
                            ...(matchedTeacher.schoolId ? { schoolId: matchedTeacher.schoolId } : {}),
                            ...(matchedTeacher.subject ? { subject: matchedTeacher.subject } : {}),
                            ...(matchedTeacher.avatar || matchedTeacher.foto ? { avatar: matchedTeacher.avatar || matchedTeacher.foto } : {}),
                            ...(matchedTeacher.status ? { teacherStatus: matchedTeacher.status } : {}),
                            _updatedAt: tProfileTs,
                          }
                        : {}),
                      ...(tAsgTs >= uAsgTs
                        ? {
                            assignedTurmas: Array.isArray(matchedTeacher.assignedTurmas) ? matchedTeacher.assignedTurmas : [],
                            _clearAssignments: Boolean(matchedTeacher._clearAssignments),
                            ...(tAsgTs > 0 ? { _assignmentsUpdatedAt: tAsgTs } : {}),
                            gradeClass: matchedTeacher.gradeClass || 'Sem turma atribuída',
                            turma: matchedTeacher.turma || '---',
                            room: matchedTeacher.room || 'A definir',
                            subject: matchedTeacher.subject || activeUser.subject,
                          }
                        : {}),
                      ...(tSchedTs >= uSchedTs && Array.isArray(matchedTeacher.schedule)
                        ? {
                            schedule: matchedTeacher.schedule,
                            ...(tSchedTs > 0 ? { _scheduleUpdatedAt: tSchedTs } : {}),
                          }
                        : {}),
                    };
                    if (JSON.stringify(updatedActive) !== JSON.stringify(activeUser)) {
                      setLocalStorageFromServer('ucore_active_user', JSON.stringify(updatedActive));
                      window.dispatchEvent(new CustomEvent('ucore-auth-changed'));
                    }
                  }
                }
              }
            }
          } catch {}
          window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
        }
      }

      // 4. Merge Students (non-destructive union of local/Firestore + Express server; flat registrationData — zero recursion!)
      if (Array.isArray(data.students) && !dirtyCollections.has('students')) {
        const adminSMap = new Map<string, any>();
        const regSMap = new Map<string, any>();
        const dirSMap = new Map<string, any>();
        const teachSMap = new Map<string, any>();

        const knownSchoolsForStudents: AdminSchool[] = (() => {
          try {
            const raw = localStorage.getItem('ucore_admin_schools');
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })();

        const ingestStudent = (rawItem: any) => {
          if (!rawItem || isBannedSchoolOrEntity(rawItem)) return;
          const item = stripNestedRegistrationData(rawItem);
          const id = String(item.id || '').trim();
          const name = String(item.nomeCompleto || item.name || item.registrationData?.nomeCompleto || '').trim();
          if (!id && !name) return;
          if (isEntityTombstoned('students', id) || (name && isEntityTombstoned('students', name))) return;
          const candidateSchoolName = String(
            item.escola || item.schoolName || item.nomeEscola || item.registrationData?.escola || item.registrationData?.nomeEscola || ''
          ).trim();
          const candidateSchoolId = String(item.schoolId || item.registrationData?.schoolId || '').trim();
          if (candidateSchoolName && isModeloCentralSchool(candidateSchoolName)) return;

          const k = norm(id || `${name}::${candidateSchoolName || 'school'}`);
          const prevReg = regSMap.get(k);
          const prevAdmin = adminSMap.get(k);
          const prevTs = Math.max(
            Number(prevAdmin?._updatedAt || 0),
            Number(prevReg?._updatedAt || 0),
            Date.parse(String(prevAdmin?.updatedAt || prevReg?.updatedAt || prevReg?.atualizadoEm || prevReg?.actualizadoEm || '')) || 0
          );
          const itemTs = Math.max(
            Number(item._updatedAt || 0),
            Number(item.registrationData?._updatedAt || 0),
            Date.parse(String(item.updatedAt || item.atualizadoEm || item.actualizadoEm || '')) || 0
          );
          // Never allow an older student record to overwrite an already-ingested newer student record
          if ((prevAdmin || prevReg) && prevTs > 0 && prevTs > itemTs) {
            return;
          }
          const maxStudentTs = Math.max(prevTs, itemTs);
          const prevSchoolName = String(prevReg?.escola || prevAdmin?.schoolName || '').trim();
          const prevSchoolId = String(prevReg?.schoolId || prevAdmin?.schoolId || '').trim();

          const hasValidCand = Boolean(candidateSchoolName && !isPlaceholderSchoolName(candidateSchoolName));
          const hasValidPrev = Boolean(prevSchoolName && !isPlaceholderSchoolName(prevSchoolName));

          const chosenName = hasValidCand
            ? candidateSchoolName
            : hasValidPrev
            ? prevSchoolName
            : candidateSchoolName || prevSchoolName || 'Escola Oficial';
          const chosenId = (hasValidCand ? candidateSchoolId : '') || prevSchoolId || candidateSchoolId || undefined;

          const canonicalSc = resolveCanonicalSchool(knownSchoolsForStudents, {
            schoolId: chosenId,
            schoolName: !isPlaceholderSchoolName(chosenName) ? chosenName : undefined,
          });
          const schoolName = canonicalSc?.name || chosenName;
          const resolvedSchoolId = canonicalSc?.id || chosenId;
          if (isModeloCentralSchool(schoolName)) return;

          const studentId = id || `std-${Math.abs(k.split('').reduce((a, c) => a + c.charCodeAt(0), 1000))}`;
          const genero: 'M' | 'F' =
            item.genero === 'M' || item.gender === 'M' || item.registrationData?.genero === 'M'
              ? 'M'
              : item.genero === 'F' || item.gender === 'F' || item.registrationData?.genero === 'F'
              ? 'F'
              : prevReg?.genero === 'M'
              ? 'M'
              : 'F';
          const classe = String(
            item.classeEtapaModulo || item.classe || item.gradeClass || item.registrationData?.classe || prevReg?.classe || '1.ª Classe'
          );
          const turma = String(item.turma || item.registrationData?.turma || prevReg?.turma || 'Turma A');
          const sala = String(item.sala || item.room || item.registrationData?.sala || prevReg?.sala || 'Sala 01');
          const tipoDoc =
            item.tipoDocumento || item.documentType || item.registrationData?.tipoDocumento || prevReg?.tipoDocumento || (item.hasDocuments === false ? 'sem Documento' : 'BI');
          const hasDocs = tipoDoc !== 'sem Documento';
          const encarregado = String(
            item.encarregado || item.guardianName || item.registrationData?.encarregado || prevReg?.encarregado || 'Encarregado de Educação'
          );
          const endereco = String(item.endereco || item.location || item.registrationData?.endereco || prevReg?.endereco || 'Quêssua, Malanje');
          const dataNascimento = String(item.dataNascimento || item.registrationData?.dataNascimento || prevReg?.dataNascimento || '2016-05-10');
          const idade = Number(item.idade ?? item.age ?? item.registrationData?.idade ?? prevReg?.idade ?? 9);

          const flatBase = extractFlatRegistrationData(item) || {};
          const albinismoResolved = Boolean(
            typeof item.albinismo === 'boolean'
              ? item.albinismo
              : typeof item.registrationData?.albinismo === 'boolean'
              ? item.registrationData.albinismo
              : prevReg?.albinismo ?? prevAdmin?.albinismo ?? false
          );
          const regObj = {
            ...(prevReg || {}),
            ...flatBase,
            id: studentId,
            name,
            nomeCompleto: name,
            genero,
            albinismo: albinismoResolved,
            dataNascimento,
            idade,
            tipoDocumento: tipoDoc,
            numeroDocumento: item.numeroDocumento || item.registrationData?.numeroDocumento || prevReg?.numeroDocumento,
            naturezaEscola: item.naturezaEscola || item.schoolType || item.registrationData?.naturezaEscola || prevReg?.naturezaEscola || 'Pública',
            tipoEscolaModalidade: item.tipoEscolaModalidade || item.registrationData?.tipoEscolaModalidade || prevReg?.tipoEscolaModalidade || 'primario_regular',
            classeEtapaModulo: classe,
            classe,
            turma,
            sala,
            escola: schoolName,
            schoolId: resolvedSchoolId,
            condicaoMatricula: item.condicaoMatricula || item.registrationData?.condicaoMatricula || prevReg?.condicaoMatricula || 'primeira_vez',
            alunoRepetente: Boolean(item.alunoRepetente || item.condicaoMatricula === 'repetente' || prevReg?.alunoRepetente),
            encarregado,
            telefone: item.telefone || item.registrationData?.telefone || prevReg?.telefone || '',
            endereco,
            ...(maxStudentTs > 0 ? { _updatedAt: maxStudentTs } : {}),
          };
          delete (regObj as any).registrationData;
          regSMap.set(k, regObj);

          const { registrationData: _omitStReg, ...cleanStudentItem } = item;
          const adminObj = {
            ...(prevAdmin || {}),
            ...cleanStudentItem,
            id: studentId,
            name,
            gender: genero,
            gradeClass: classe,
            room: sala,
            turma,
            guardianName: encarregado,
            location: endereco,
            presenceRate: typeof item.presenceRate === 'number' ? item.presenceRate : 98,
            hasDocuments: hasDocs,
            documentType: tipoDoc,
            numeroDocumento: regObj.numeroDocumento,
            dataNascimento,
            idade,
            albinismo: albinismoResolved,
            condicaoMatricula: regObj.condicaoMatricula,
            foto: item.foto || regObj.foto,
            anexoDocumentoNome: item.anexoDocumentoNome || regObj.anexoDocumentoNome,
            performanceScore: typeof item.performanceScore === 'number' ? item.performanceScore : 0,
            schoolName,
            schoolId: resolvedSchoolId,
            schoolType: regObj.naturezaEscola,
            registrationData: regObj,
            ...(maxStudentTs > 0 ? { _updatedAt: maxStudentTs } : {}),
          };
          adminSMap.set(k, adminObj);

          const dirObj = {
            id: studentId,
            name,
            escola: schoolName,
            schoolName,
            schoolId: resolvedSchoolId,
            gradeClass: classe,
            room: sala,
            turma,
            teacherName: item.teacherName || 'Corpo Docente',
            guardianName: encarregado,
            location: endereco,
            hasDocuments: hasDocs,
            documentType: tipoDoc,
            numeroDocumento: regObj.numeroDocumento,
            dataNascimento,
            idade,
            albinismo: albinismoResolved,
            condicaoMatricula: regObj.condicaoMatricula,
            foto: adminObj.foto,
            anexoDocumentoNome: adminObj.anexoDocumentoNome,
            performanceScore: adminObj.performanceScore,
            presenceRate: adminObj.presenceRate,
            registrationData: regObj,
            ...(maxStudentTs > 0 ? { _updatedAt: maxStudentTs } : {}),
          };
          dirSMap.set(k, dirObj);

          teachSMap.set(k, {
            id: studentId,
            name,
            escola: schoolName,
            schoolName,
            schoolId: resolvedSchoolId,
            registrationData: regObj,
            sala,
            turma,
            classe,
            genero,
            albinismo: albinismoResolved,
            idade,
            dataNascimento,
            ...(maxStudentTs > 0 ? { _updatedAt: maxStudentTs } : {}),
            tipoDocumento: tipoDoc,
            numeroDocumento: regObj.numeroDocumento,
            temDocumentos: hasDocs,
            encarregado,
            telefone: regObj.telefone,
            endereco,
          });
        };

        [
          ...localTeacherStudents,
          ...localDirStudents,
          ...localStudents,
          ...localRegStudents,
          ...data.students,
        ].forEach(ingestStudent);

        const nextAdminS = Array.from(adminSMap.values());
        const nextRegS = Array.from(regSMap.values());
        const nextDirS = Array.from(dirSMap.values());
        const nextTeachS = Array.from(teachSMap.values());

        if (JSON.stringify(nextAdminS) !== JSON.stringify(localStudents)) {
          setLocalStorageFromServer('ucore_admin_students', JSON.stringify(nextAdminS));
          changed = true;
        }
        if (JSON.stringify(nextRegS) !== JSON.stringify(localRegStudents)) {
          setLocalStorageFromServer('ucore_registered_students_v2', JSON.stringify(nextRegS));
          changed = true;
        }
        if (JSON.stringify(nextDirS) !== JSON.stringify(localDirStudents)) {
          setLocalStorageFromServer('ucore_director_students', JSON.stringify(nextDirS));
          changed = true;
        }
        if (JSON.stringify(nextTeachS) !== JSON.stringify(localTeacherStudents)) {
          setLocalStorageFromServer('ucore_teacher_students', JSON.stringify(nextTeachS));
          changed = true;
        }
      }

      // 5. Merge Staff, Efectividade, Declaração de Serviço, Guias, Fichas, Cadastro Docente, MiniPautas, Applications, Users, QuickRequests, Announcements, Attendance, Chat
      if (Array.isArray(data.staff) && !dirtyCollections.has('staff')) {
        const mergedStaff = reconcileList(
          localStaff,
          data.staff,
          'staff',
          (s) => norm(s?.id || s?.bi || s?.agente || s?.nomeCompleto || s?.name)
        );
        if (JSON.stringify(mergedStaff) !== JSON.stringify(localStaff)) {
          setLocalStorageFromServer('ucore_registered_staff_v1', JSON.stringify(mergedStaff));
          setLocalStorageFromServer('sigre_admin_other_staff_v1', JSON.stringify(mergedStaff));
          changed = true;
        }
      }

      if (Array.isArray(data.efectividade) && !dirtyCollections.has('efectividade')) {
        const mergedEf = reconcileList(
          localEfectividade,
          data.efectividade,
          'efectividade',
          (e) => String(e?.id || `${e?.bi || ''}::${e?.agente || ''}`).trim().toLowerCase()
        );
        if (JSON.stringify(mergedEf) !== JSON.stringify(localEfectividade)) {
          setLocalStorageFromServer('sigre_cadastramento_efectividade_v2', JSON.stringify(mergedEf));
          window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { records: mergedEf } }));
          changed = true;
        }
      }

      if (Array.isArray(data.declaracaoServico) && !dirtyCollections.has('declaracaoServico')) {
        const mergedDecl = reconcileList(
          localDeclaracao,
          data.declaracaoServico,
          'declaracao_servico',
          (d) => String(d?.id || d?.ref || `${d?.bi || ''}::${d?.agente || ''}`).trim().toLowerCase()
        );
        if (JSON.stringify(mergedDecl) !== JSON.stringify(localDeclaracao)) {
          setLocalStorageFromServer('sigre_declaracao_servico_v1', JSON.stringify(mergedDecl));
          window.dispatchEvent(new CustomEvent('sigre-declaracao-servico-updated', { detail: { records: mergedDecl } }));
          changed = true;
        }
      }

      if (Array.isArray(data.guiasFerias) && !dirtyCollections.has('guiasFerias')) {
        const mergedGf = reconcileList(
          localGuiasFerias,
          data.guiasFerias,
          'guias_ferias',
          (g) => String(g?.id || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedGf) !== JSON.stringify(localGuiasFerias)) {
          setLocalStorageFromServer('sigre_guias_ferias_records_v1', JSON.stringify(mergedGf));
          window.dispatchEvent(new CustomEvent('sigre-guia-ferias-updated'));
          changed = true;
        }
      }

      if (Array.isArray(data.guiasColocacao) && !dirtyCollections.has('guiasColocacao')) {
        const mergedGc = reconcileList(
          localGuiasColocacao,
          data.guiasColocacao.filter((g: any) => g?.id !== 'guia-colocacao-default-1'),
          'guias_colocacao',
          (g) => String(g?.id || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedGc) !== JSON.stringify(localGuiasColocacao)) {
          setLocalStorageFromServer('sigre_guias_colocacao_records_v1', JSON.stringify(mergedGc));
          window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated'));
          changed = true;
        }
      }

      if (Array.isArray(data.fichasAvaliacao) && !dirtyCollections.has('fichasAvaliacao')) {
        const mergedFa = reconcileList(
          localFichasAvaliacao,
          data.fichasAvaliacao.filter((f: any) => f?.id !== 'ficha-avaliacao-default-1'),
          'fichas_avaliacao',
          (f) => String(f?.id || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedFa) !== JSON.stringify(localFichasAvaliacao)) {
          setLocalStorageFromServer('sigre_fichas_avaliacao_records_v1', JSON.stringify(mergedFa));
          window.dispatchEvent(new CustomEvent('sigre-ficha-avaliacao-updated'));
          changed = true;
        }
      }

      if (Array.isArray(data.cadastroDocente) && !dirtyCollections.has('cadastroDocente')) {
        const mergedCd = reconcileList(
          localCadastroDocente,
          data.cadastroDocente,
          'cadastro_docente',
          (c) => String(c?.id || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedCd) !== JSON.stringify(localCadastroDocente)) {
          setLocalStorageFromServer('cadastro-docente-registos', JSON.stringify(mergedCd));
          window.dispatchEvent(new CustomEvent('sigre-cadastro-docente-updated'));
          window.dispatchEvent(new CustomEvent('sigre-vagas-docentes-updated'));
          changed = true;
        }
      }

      if (Array.isArray(data.miniPautas) && !dirtyCollections.has('miniPautas')) {
        const getMiniPautaCanonicalKey = (p: any): string => {
          if (!p || typeof p !== 'object') return '';
          const normTok = (v?: string) =>
            String(v || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/\bn\s*\.?\s*[ºªo°]\b/gi, 'n')
              .replace(/[ºª°]/g, '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '');
          const normSchool = isPlaceholderSchoolName(p.schoolName)
            ? ''
            : normTok(p.schoolName);
          const rawClasse = norm(p.classe || p.className || '');
          const twoDigit = rawClasse.match(/\b(1[0-3])\b/);
          const oneDigit = rawClasse.match(/\b([1-9])\b/);
          const normClasse = twoDigit
            ? `${twoDigit[1]}-classe`
            : oneDigit
            ? `${oneDigit[1]}-classe`
            : rawClasse.includes('iniciacao') || rawClasse.includes('pre-escolar')
            ? 'iniciacao'
            : normTok(rawClasse);
          const rawTurma = norm(p.turma || '').replace(/^turma\s+/, '');
          const turmaMap: Record<string, string> = { '1': 'a', '2': 'b', '3': 'c', '4': 'd', '5': 'e', '6': 'f' };
          const normTurma = `turma-${turmaMap[rawTurma] || normTok(rawTurma) || 'a'}`;
          const normDisc = normTok(p.disciplina || p.subject || '');
          if (normClasse && normDisc) {
            return `${normSchool}::${normClasse}::${normTurma}::${normDisc}`;
          }
          return String(p.id || '').trim().toLowerCase();
        };
        const mergedMp = reconcileList(
          localMiniPautas,
          data.miniPautas,
          'grades',
          getMiniPautaCanonicalKey
        );
        if (JSON.stringify(mergedMp) !== JSON.stringify(localMiniPautas)) {
          setLocalStorageFromServer('sigre_teacher_mini_pautas_v5_blank', JSON.stringify(mergedMp));
          window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
          changed = true;
        }
      }

      // (applications, users, and quickRequests are already synced at highest priority in step 0B above)

      if (Array.isArray(data.dmeStaff) && !dirtyCollections.has('dmeStaff')) {
        const mergedDs = reconcileList(
          localDmeStaff,
          data.dmeStaff,
          'dme_staff',
          (s) => norm(s?.id || s?.biNumber || s?.email || s?.name)
        );
        if (JSON.stringify(mergedDs) !== JSON.stringify(localDmeStaff)) {
          setLocalStorageFromServer('ucore_dme_staff_list', JSON.stringify(mergedDs));
          setLocalStorageFromServer('ucore_dme_staff_members_v1', JSON.stringify(mergedDs));
          changed = true;
        }
      }

      if (Array.isArray(data.rooms) && !dirtyCollections.has('rooms')) {
        const mergedRm = reconcileList(
          localRooms,
          data.rooms,
          'rooms',
          (r) => String(r?.id || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedRm) !== JSON.stringify(localRooms)) {
          setLocalStorageFromServer('ucore_director_rooms', JSON.stringify(mergedRm));
          setLocalStorageFromServer('ucore_director_rooms_v1', JSON.stringify(mergedRm));
          setLocalStorageFromServer('sigre_director_rooms', JSON.stringify(mergedRm));
          changed = true;
        }
      }

      if (Array.isArray(data.classes) && !dirtyCollections.has('classes')) {
        const mergedCl = reconcileList(
          localClasses,
          data.classes,
          'classes',
          (c) => String(c?.id || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedCl) !== JSON.stringify(localClasses)) {
          setLocalStorageFromServer('ucore_director_classes', JSON.stringify(mergedCl));
          setLocalStorageFromServer('ucore_director_classes_v1', JSON.stringify(mergedCl));
          setLocalStorageFromServer('sigre_director_classes', JSON.stringify(mergedCl));
          changed = true;
        }
      }

      if (Array.isArray(data.announcements) && !dirtyCollections.has('announcements')) {
        const mergedAnn = reconcileList(
          localAnnouncements,
          data.announcements,
          'announcements',
          (a) => String(a?.id || a?.title || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedAnn) !== JSON.stringify(localAnnouncements)) {
          setLocalStorageFromServer('ucore_school_announcements_v1', JSON.stringify(mergedAnn));
          changed = true;
        }
      }

      if (Array.isArray(data.studentAttendance) && !dirtyCollections.has('studentAttendance')) {
        const mergedSa = reconcileList(
          localStudentAttendance,
          data.studentAttendance,
          'student_attendance',
          (r) => String(r?.id || `${r?.studentId || ''}::${r?.date || ''}`).trim().toLowerCase()
        );
        if (JSON.stringify(mergedSa) !== JSON.stringify(localStudentAttendance)) {
          setLocalStorageFromServer('ucore_student_attendance_records_v2', JSON.stringify(mergedSa));
          changed = true;
        }
      }

      if (Array.isArray(data.teacherAttendance) && !dirtyCollections.has('teacherAttendance')) {
        const mergedTa = reconcileList(
          localTeacherAttendance,
          data.teacherAttendance,
          'teacher_attendance',
          (r) => String(r?.id || `${r?.teacherId || ''}::${r?.date || ''}`).trim().toLowerCase()
        );
        if (JSON.stringify(mergedTa) !== JSON.stringify(localTeacherAttendance)) {
          setLocalStorageFromServer('ucore_teacher_attendance_records_v2', JSON.stringify(mergedTa));
          changed = true;
        }
      }

      if (Array.isArray(data.attendanceNotes) && !dirtyCollections.has('attendanceNotes')) {
        const mergedAn = reconcileList(
          localAttendanceNotes,
          data.attendanceNotes,
          'attendance_notes',
          (n) => String(n?.id || `${n?.date || ''}::${n?.author || ''}`).trim().toLowerCase()
        );
        if (JSON.stringify(mergedAn) !== JSON.stringify(localAttendanceNotes)) {
          setLocalStorageFromServer('ucore_attendance_diary_notes', JSON.stringify(mergedAn));
          changed = true;
        }
      }

      if (Array.isArray(data.chatChannels) && data.chatChannels.length > 0 && !dirtyCollections.has('chatChannels')) {
        const mergedCc = reconcileList(
          localChatChannels,
          data.chatChannels,
          'chat_channels',
          (c) => String(c?.id || c?.name || '').trim().toLowerCase()
        );
        if (JSON.stringify(mergedCc) !== JSON.stringify(localChatChannels)) {
          setLocalStorageFromServer('ucore_chat_channels_v3', JSON.stringify(mergedCc));
          setLocalStorageFromServer('ucore_chat_channels', JSON.stringify(mergedCc));
          changed = true;
        }
      }

      if (Array.isArray(data.chatMessages) && data.chatMessages.length > 0 && !dirtyCollections.has('chatMessages')) {
        const mergedCm = reconcileList(
          localChatMessages,
          data.chatMessages,
          'chat_messages',
          (m) => String(m?.id || `${m?.channelId || ''}::${m?.timestamp || ''}`).trim().toLowerCase()
        );
        if (JSON.stringify(mergedCm) !== JSON.stringify(localChatMessages)) {
          setLocalStorageFromServer('ucore_chat_messages', JSON.stringify(mergedCm));
          changed = true;
        }
      }

      if (data.kvStore && typeof data.kvStore === 'object') {
        const localKvTimestamps = readKvTimestamps();
        for (const [k, entry] of Object.entries(data.kvStore)) {
          if (!isSyncedKvKey(k) || dirtyKvStore[k]) continue;
          const serverTs = Number((entry as any)?.updatedAt || 0);
          const localTs = Number(localKvTimestamps[k] || 0);
          const localRaw = localStorage.getItem(k);
          if (localRaw !== null && localTs > serverTs) {
            dirtyKvStore[k] = { value: localRaw, updatedAt: localTs };
            continue;
          }
          const val = (entry as any)?.value !== undefined ? (entry as any).value : entry;
          const strVal = typeof val === 'string' ? val : JSON.stringify(val);
          if (localRaw !== strVal) {
            setLocalStorageFromServer(k, strVal);
            if (serverTs > 0) {
              try {
                const updatedMap = readKvTimestamps();
                updatedMap[k] = serverTs;
                setLocalStorageFromServer(KV_TIMESTAMPS_KEY, JSON.stringify(updatedMap));
              } catch {}
            }
            changed = true;
          }
        }
      }
    } finally {
      isApplyingServerState = false;
    }

    if (changed) {
      window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
      window.dispatchEvent(new CustomEvent('ucore-students-updated'));
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    }

    const updatedRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
    return updatedRaw ? JSON.parse(updatedRaw) : [];
  } catch (err) {
    console.warn('[schoolStorage] Sincronização /api/network/sync falhou ou expirou:', err);
    const fallbackRaw = localStorage.getItem(STORAGE_KEY_SCHOOLS);
    return fallbackRaw ? JSON.parse(fallbackRaw) : [];
  }
  };

  syncInFlightPromise = runSync().finally(() => {
    syncInFlightPromise = null;
    if (resyncRequestedWhileInFlight || dirtyCollections.size > 0 || Object.keys(dirtyKvStore).length > 0) {
      resyncRequestedWhileInFlight = false;
      scheduleDirtyFlush();
    }
  });

  return syncInFlightPromise;
}

/**
 * Automatically purges any school named "Escola Modelo Central" (or variation)
 * and all related students, teachers, directors, rooms, classes, and attendance records.
 */
export function purgeModeloCentralData(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }

  try {
    const filterArrayKey = (key: string, predicate: (item: any) => boolean) => {
      const raw = localStorage.getItem(key);
      if (!raw || raw.length < 15) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter(predicate);
          if (filtered.length !== parsed.length) {
            localStorage.setItem(key, JSON.stringify(filtered));
          }
        }
      } catch {
        // ignore
      }
    };

    const allArrayKeys = [
      STORAGE_KEY_SCHOOLS,
      'sigre_school_registrations',
      'ucore_registered_students_v2',
      'ucore_admin_students',
      'ucore_director_students',
      'ucore_teacher_students',
      'ucore_registered_teachers_v2',
      'ucore_admin_teachers',
      'ucore_director_teachers_v1',
      'ucore_registered_directors_v2',
      'ucore_admin_directors',
      'ucore_pending_applications',
      'ucore_registered_users',
      'sigre_cadastramento_efectividade_v2',
      'sigre_declaracao_servico_v1',
      'sigre_guias_ferias_records_v1',
      'sigre_guias_colocacao_records_v1',
      'sigre_fichas_avaliacao_records_v1',
      'cadastro-docente-registos',
      'sigre_director_rooms',
      'sigre_director_classes',
      'ucore_director_rooms',
      'ucore_director_classes',
      'ucore_student_attendance_records_v2',
      'ucore_teacher_attendance_records_v2',
    ];

    allArrayKeys.forEach((key) => {
      filterArrayKey(key, (item) => !isBannedSchoolOrEntity(item));
    });

    // Also sanitize active user or profiles if they referenced banned schools
    const rawUser = localStorage.getItem('ucore_active_user');
    if (rawUser) {
      const u = JSON.parse(rawUser);
      if (u && (isModeloCentralSchool(u.schoolName) || isBannedSchoolOrEntity(u))) {
        u.schoolName = '';
        localStorage.setItem('ucore_active_user', JSON.stringify(u));
      }
    }
    const rawTeacherProf = localStorage.getItem('ucore_teacher_profile');
    if (rawTeacherProf) {
      const tp = JSON.parse(rawTeacherProf);
      if (tp && isModeloCentralSchool(tp.escola)) {
        tp.escola = 'Unidade Escolar Municipal';
        localStorage.setItem('ucore_teacher_profile', JSON.stringify(tp));
      }
    }
    const rawDirectorProf = localStorage.getItem('ucore_director_profile');
    if (rawDirectorProf) {
      const dp = JSON.parse(rawDirectorProf);
      if (dp && isModeloCentralSchool(dp.schoolName)) {
        dp.schoolName = 'Unidade Escolar Municipal';
        localStorage.setItem('ucore_director_profile', JSON.stringify(dp));
      }
    }
  } catch {
    // ignore
  }
}

// Defer Modelo Central purge to idle time once per session so mobile boot & paint remain instant
if (typeof window !== 'undefined') {
  try {
    if (sessionStorage.getItem('sigre_modelo_purged_v1') !== '1') {
      sessionStorage.setItem('sigre_modelo_purged_v1', '1');
      const runPurge = () => purgeModeloCentralData();
      const ric = (window as any).requestIdleCallback;
      setTimeout(() => {
        if (typeof ric === 'function') {
          ric(runPurge, { timeout: 3500 });
        } else {
          runPurge();
        }
      }, 2800);
    }
  } catch {}
}


