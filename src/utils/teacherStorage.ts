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
  if (entity.type === 'funcionario') return true;
  const schoolRole = String(entity.schoolRole || entity.registrationData?.schoolRole || '')
    .trim()
    .toLowerCase();
  if (
    schoolRole === 'subdiretor_pedagogico' ||
    schoolRole === 'subdiretor_administrativo' ||
    schoolRole === 'secretario_escolar'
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
    combinedText.includes('secretario escolar') ||
    combinedText.includes('secretaria escolar') ||
    combinedText.includes('chefe de secretaria')
  ) {
    return true;
  }

  return false;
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

// Initial Seed Data with rich profiles from canonical network baseline
export const initialTeachersList: TeacherRegistrationData[] = (CANONICAL_TEACHERS as any[])
  .map((t: any) => t?.registrationData || t)
  .filter((t: any) => t && t.nomeCompleto);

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
      const filtered = parsed.filter(
        (t: TeacherRegistrationData) =>
          t &&
          !isBannedSchoolOrEntity(t) &&
          !isEntityTombstoned('teachers', t.id)
      );
      if (filtered.length > 0) {
        if (filtered.length !== parsed.length) {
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

      const assignedTurmas: TeacherTurmaAssignment[] =
        savedRecord.assignedTurmas ||
        prevDir?.assignedTurmas ||
        prevAdmin?.assignedTurmas ||
        [];
      const firstAssigned = assignedTurmas[0];

      const resolvedGradeClass =
        savedRecord.primaryGradeClass ||
        firstAssigned?.gradeClass ||
        prevDir?.gradeClass ||
        prevAdmin?.gradeClass ||
        savedRecord.niveisLecciona?.[0]?.nome ||
        'Ensino Primário';
      const resolvedRoom =
        savedRecord.primaryRoom ||
        firstAssigned?.room ||
        prevDir?.room ||
        prevAdmin?.room ||
        'Sala 01';
      const resolvedTurma =
        savedRecord.primaryTurma ||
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
        category: savedRecord.funcaoCategoria || 'Docente / Professor',
        location: `${savedRecord.municipioEscola || 'Quêssua'} (${savedRecord.provinciaEscola || 'Malanje'})`,
        schoolName: savedRecord.nomeEscola,
        schoolId: savedRecord.escolaId,
        presenceRate: prevAdmin?.presenceRate ?? 99.0,
        subject: savedRecord.disciplinas || firstAssigned?.subject || 'Língua Portuguesa & Matemática',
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
        subject: savedRecord.disciplinas || firstAssigned?.subject || 'Língua Portuguesa & Matemática',
        presenceRate: prevDir?.presenceRate ?? 100,
        shift: resolvedShift,
        phone: savedRecord.telefone,
        email: savedRecord.email,
        assignedTurmas: assignedTurmas.length > 0 ? assignedTurmas : undefined,
        registrationData: savedRecord,
        schedule: prevDir?.schedule || [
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
    const alreadyByName = Array.from(unifiedMap.values()).some(
      (t) => t.nomeCompleto.trim().toLowerCase() === at.name.trim().toLowerCase()
    );
    if (!unifiedMap.has(at.id) && !alreadyByName) {
      if (at.registrationData) {
        unifiedMap.set(at.id, at.registrationData);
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

  // Separar pessoal docente vs não-docente/auxiliar se necessário, ou contabilizar todos os docentes cadastrados para a escola
  const docentesCadastradosList = matchedTeachers.filter(
    (t) => t.funcaoCategoria !== 'Auxiliar de Acção Educativa'
  );
  const naoDocentesCadastradosList = matchedTeachers.filter(
    (t) => t.funcaoCategoria === 'Auxiliar de Acção Educativa'
  );

  // Caso o utilizador cadastre todos pelo formulário de professor esperando abater da meta de docentes:
  const effectiveRegisteredTeachers = matchedTeachers;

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

export function generateAnalyticalMatrix(teachers: TeacherRegistrationData[]): AnalyticalMatrixResult {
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
    t.niveisLecciona.forEach((nl) => {
      const key = nl.nome + (nl.detalhe ? ` (${nl.detalhe})` : '');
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
    `"${t.nomeCompleto.replace(/"/g, '""')}"`,
    t.biNif,
    t.sexo,
    t.dataNascimento,
    t.faixaEtaria,
    t.telefone,
    t.email,
    t.provinciaResidencia,
    t.municipioResidencia,
    `"${t.morada.replace(/"/g, '""')}"`,
    t.naturezaEscola,
    `"${t.nomeEscola.replace(/"/g, '""')}"`,
    t.codigoEscola || '',
    t.tipoInstituicao,
    `"${t.niveisLecciona.map((n) => n.nome + (n.detalhe ? ` [${n.detalhe}]` : '')).join('; ')}"`,
    t.funcaoCategoria,
    t.temFormacaoPedagogica ? 'Sim' : 'Não',
    t.temMagisterioCompleto ? 'Sim' : 'Não',
    t.temImneCompleto ? 'Sim' : 'Não',
    `"${t.classificacaoPedagogica}"`,
    `"${t.nivelAcademico}"`,
    t.regimeTrabalho,
    t.anosServico,
    `"${t.disciplinas.replace(/"/g, '""')}"`,
    t.possuiValidacaoHabilitacoes ? 'Sim' : 'Não',
    t.numeroTurmas,
    t.numeroAlunosAproximado,
    `"${t.turnos.join(', ')}"`,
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
    return dt.registrationData;
  }

  const stored = getStoredTeachers();
  const found = stored.find(
    (t) => t.id === dt.id || t.nomeCompleto.toLowerCase() === dt.name.toLowerCase()
  );
  if (found) {
    return found;
  }

  const shiftToTurno = dt.shift === 'Integral' ? 'Manhã' : (dt.shift || 'Manhã');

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
    niveisLecciona: [
      { id: 'primario', nome: dt.gradeClass || 'Ensino Primário (1.ª a 6.ª classe)' },
    ],
    funcaoCategoria: 'Docente / Professor',
    temFormacaoPedagogica: true,
    temMagisterioCompleto: true,
    temImneCompleto: false,
    temOutraFormacaoPedagogica: false,
    classificacaoPedagogica: 'Com magistério e com IMNE completo',
    nivelAcademico: 'Licenciado',
    regimeTrabalho: 'Efectivo',
    anosServico: 8,
    disciplinas: dt.subject || 'Língua Portuguesa',
    possuiValidacaoHabilitacoes: true,
    observacoes: `Alocado(a) à ${dt.room || 'Sala 01'}, ${dt.turma || 'Turma A'}, Turno ${dt.shift || 'Manhã'}. Direção de ${dt.directorName || defaultDirectorName}.`,
    numeroTurmas: 1,
    numeroAlunosAproximado: 45,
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
  const isSubdirector = isSubdirectorOrNonTeachingRole(updatedTeacher);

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
        gradeClass: 'Coordenação / Subdirecção',
        turma: 'Sem Turma (Cargo Diretivo)',
        room: updatedTeacher.room || 'Gabinete da Subdirecção',
        shift: updatedTeacher.shift || 'Manhã',
        subject: updatedTeacher.subject || 'Subdirecção Escolar',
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
      disciplinas: uniqueSubjects || finalTeacher.subject || baseReg.disciplinas,
      numeroTurmas: normalizedAssignments.length,
      numeroAlunosAproximado: normalizedAssignments.length * 42,
      turnos: uniqueTurnos.length > 0 ? uniqueTurnos : ['Manhã'],
      assignedTurmas: normalizedAssignments,
      primaryGradeClass: finalTeacher.gradeClass,
      primaryTurma: finalTeacher.turma,
      primaryRoom: finalTeacher.room,
      primaryShift: finalTeacher.shift,
      observacoes: `Turmas atribuídas pelo Diretor: ${turmasSummary}.`,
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


