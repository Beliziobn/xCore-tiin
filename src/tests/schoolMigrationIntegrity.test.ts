import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AdminSchool, SchoolRegistrationData } from '../types';

function installBrowserMocks() {
  const store = new Map<string, string>();
  const dispatchedEvents: string[] = [];
  const fetchCalls: Array<{ url: string; method: string; body: any }> = [];

  class MemoryStorage {
    get length() {
      return store.size;
    }
    clear() {
      store.clear();
    }
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    }
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    }
    removeItem(key: string) {
      store.delete(key);
    }
    setItem(key: string, value: string) {
      store.set(key, String(value));
    }
  }

  const mockStorage: Storage = new MemoryStorage() as unknown as Storage;
  (globalThis as any).Storage = MemoryStorage;
  (globalThis as any).localStorage = mockStorage;
  (globalThis as any).CustomEvent = class MockCustomEvent {
    type: string;
    detail?: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  (globalThis as any).window = {
    localStorage: mockStorage,
    dispatchEvent: (ev: { type?: string }) => {
      if (ev?.type) dispatchedEvents.push(ev.type);
      return true;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    location: { origin: 'http://localhost:3000', hostname: 'localhost' },
  };
  (globalThis as any).fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = String(init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    fetchCalls.push({ url, method, body });
    return new Response(
      JSON.stringify({ ok: true, id: body?.school?.id || body?.id || 'mock-id', count: body?.items?.length || 1 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  return { store, dispatchedEvents, fetchCalls };
}

const mocks = installBrowserMocks();

const {
  createNewSchoolRegistrationData,
  convertRegistrationDataToAdminSchool,
  computeSchoolCategoryFromRegistration,
  saveRegisteredSchool,
  saveRegisteredSchoolAsync,
  analyzeSchoolEditImpact,
  isClassSupportedByOferta,
} = await import('../utils/schoolStorage');

const { doesStudentBelongToSchool, doesTeacherBelongToSchool } = await import('../utils/schoolMatcher');

function buildBaseSchool(overrides?: Partial<AdminSchool>, regOverrides?: Partial<SchoolRegistrationData>): AdminSchool {
  const reg = createNewSchoolRegistrationData({
    id: 'sch-mig-1',
    nomeOficial: 'Escola Primária n.º 12 - Aurora',
    natureza: 'Pública',
    codigoSIGE: 'SIGE-120012',
    ...regOverrides,
  });
  return {
    ...convertRegistrationDataToAdminSchool(reg),
    ...overrides,
    registrationData: reg,
  };
}

describe('SIGRE: Motor de Migração & Integridade Referencial de Escolas', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.dispatchedEvents.length = 0;
    mocks.fetchCalls.length = 0;
  });

  test('recalcula automaticamente a categoria ao mudar de Escola Primária para Complexo Escolar e vice-versa', () => {
    const primarySchool = buildBaseSchool();
    assert.equal(primarySchool.category, 'Ensino Primário');

    // Promover para Complexo Escolar (Primário + Iº Ciclo + regimeComplexoEscolar)
    const complexReg: SchoolRegistrationData = {
      ...primarySchool.registrationData!,
      nomeOficial: 'Complexo Escolar n.º 88 - Nova Esperança',
      oferta: {
        ...primarySchool.registrationData!.oferta,
        primario: { ...primarySchool.registrationData!.oferta.primario, activo: true, regular1a6: true },
        secundario: {
          ...primarySchool.registrationData!.oferta.secundario,
          activo: true,
          ciclo1Geral: true,
        },
      },
      situacao: {
        ...primarySchool.registrationData!.situacao,
        regimeComplexoEscolar: true,
      },
    };

    const promoted = convertRegistrationDataToAdminSchool(complexReg, primarySchool);
    assert.equal(promoted.category, 'Polivalente');
    assert.deepEqual(promoted.previousNames, ['Escola Primária n.º 12 - Aurora']);

    // Reverter Complexo Escolar para Escola Primária pura
    const backToPrimaryReg: SchoolRegistrationData = {
      ...complexReg,
      nomeOficial: 'Escola Primária n.º 88 - Nova Esperança',
      oferta: {
        ...complexReg.oferta,
        secundario: {
          ...complexReg.oferta.secundario,
          activo: false,
          ciclo1Geral: false,
        },
      },
      situacao: {
        ...complexReg.situacao,
        regimeComplexoEscolar: false,
      },
    };

    const reverted = convertRegistrationDataToAdminSchool(backToPrimaryReg, promoted);
    assert.equal(reverted.category, 'Ensino Primário');
    assert.equal(computeSchoolCategoryFromRegistration(backToPrimaryReg), 'Ensino Primário');
    assert.equal(reverted.previousNames?.includes('Complexo Escolar n.º 88 - Nova Esperança'), true);
    assert.equal(reverted.previousNames?.includes('Escola Primária n.º 12 - Aurora'), true);
  });

  test('propaga renomeação completa e mudança de natureza para 100% das colecções ligadas (incluindo alunos detalhados, turmas, salas, mini-pautas, presenças, avisos, chat e sessão activa) sem afectar outras escolas', async () => {
    const schoolA = buildBaseSchool();
    const schoolB = buildBaseSchool(
      { id: 'sch-other-2', name: 'Escola Primária n.º 99 - Outra' },
      { id: 'sch-other-2', nomeOficial: 'Escola Primária n.º 99 - Outra', natureza: 'Pública' }
    );

    localStorage.setItem('ucore_admin_schools', JSON.stringify([schoolA, schoolB]));

    // Seed linked entities across ALL collections
    localStorage.setItem(
      'ucore_registered_students_v2',
      JSON.stringify([
        {
          id: 'std-a1',
          nomeCompleto: 'Ana Maria',
          schoolId: schoolA.id,
          escola: schoolA.name,
          naturezaEscola: 'Pública',
          classe: '4ª Classe',
        },
        {
          id: 'std-b1',
          nomeCompleto: 'João Outro',
          schoolId: schoolB.id,
          escola: schoolB.name,
          naturezaEscola: 'Pública',
          classe: '3ª Classe',
        },
      ])
    );
    localStorage.setItem(
      'ucore_admin_students',
      JSON.stringify([
        {
          id: 'std-a1',
          name: 'Ana Maria',
          schoolId: schoolA.id,
          schoolName: schoolA.name,
          schoolType: 'Pública',
          gradeClass: '4ª Classe',
          registrationData: {
            schoolId: schoolA.id,
            escola: schoolA.name,
            naturezaEscola: 'Pública',
          },
        },
      ])
    );
    localStorage.setItem(
      'ucore_director_students',
      JSON.stringify([{ id: 'std-a1', name: 'Ana Maria', schoolId: schoolA.id, schoolName: schoolA.name, escola: schoolA.name }])
    );
    localStorage.setItem(
      'ucore_teacher_students',
      JSON.stringify([{ id: 'std-a1', name: 'Ana Maria', schoolId: schoolA.id, schoolName: schoolA.name, escola: schoolA.name }])
    );
    localStorage.setItem(
      'ucore_registered_teachers_v2',
      JSON.stringify([
        { id: 'prof-a1', nomeCompleto: 'Prof. Domingos', escolaId: schoolA.id, nomeEscola: schoolA.name, naturezaEscola: 'Pública' },
      ])
    );
    localStorage.setItem(
      'ucore_director_classes',
      JSON.stringify([{ id: 'cls-a1', name: '4ª Classe', schoolId: schoolA.id, schoolName: schoolA.name }])
    );
    localStorage.setItem(
      'ucore_director_rooms',
      JSON.stringify([{ id: 'room-a1', name: 'Sala 01', schoolId: schoolA.id, schoolName: schoolA.name }])
    );
    localStorage.setItem(
      'sigre_teacher_mini_pautas_v5_blank',
      JSON.stringify([{ id: 'mp-a1', schoolId: schoolA.id, schoolName: schoolA.name, classe: '4ª Classe', turma: 'Turma A' }])
    );
    localStorage.setItem(
      'ucore_student_attendance_records_v2',
      JSON.stringify([{ id: 'att-a1', schoolId: schoolA.id, schoolName: schoolA.name, date: '2026-05-01' }])
    );
    localStorage.setItem(
      'ucore_school_announcements_v1',
      JSON.stringify([
        {
          id: 'ann-a1',
          schoolId: schoolA.id,
          schoolName: schoolA.name,
          targetSchools: schoolA.name,
          targetSchoolNames: [schoolA.name, schoolB.name],
        },
      ])
    );
    localStorage.setItem(
      'ucore_chat_channels_v3',
      JSON.stringify([{ id: 'ch-a1', schoolId: schoolA.id, schoolName: schoolA.name, name: `Canal ${schoolA.name}` }])
    );
    localStorage.setItem(
      'sigre_guias_colocacao_records_v1',
      JSON.stringify([{ id: 'gc-a1', schoolId: schoolA.id, escola: schoolA.name, escolaDestino: schoolA.name }])
    );
    localStorage.setItem(
      'ucore_active_user',
      JSON.stringify({ id: 'dir-user-1', role: 'director', schoolId: schoolA.id, schoolName: schoolA.name })
    );

    const newName = 'Complexo Escolar n.º 88 - Nova Esperança';
    const updatedReg: SchoolRegistrationData = {
      ...schoolA.registrationData!,
      nomeOficial: newName,
      natureza: 'Privada',
      oferta: {
        ...schoolA.registrationData!.oferta,
        secundario: {
          ...schoolA.registrationData!.oferta.secundario,
          activo: true,
          ciclo1Geral: true,
        },
      },
      situacao: {
        ...schoolA.registrationData!.situacao,
        regimeComplexoEscolar: true,
      },
    };
    const updatedSchool = convertRegistrationDataToAdminSchool(updatedReg, schoolA);

    const res = await saveRegisteredSchoolAsync(updatedSchool);
    assert.equal(res.ok, true);
    assert.equal(res.school?.category, 'Polivalente');
    assert.ok((res.cascadeReport?.totalUpdated || 0) >= 12);
    assert.equal(res.cascadeReport?.activeUserUpdated, true);

    // Verify ALL detailed student stores + naturezaEscola migrated while School B stayed untouched
    const regStudents = JSON.parse(localStorage.getItem('ucore_registered_students_v2') || '[]');
    assert.equal(regStudents[0].escola, newName);
    assert.equal(regStudents[0].schoolName, newName);
    assert.equal(regStudents[0].naturezaEscola, 'Privada');
    assert.equal(regStudents[1].escola, schoolB.name);
    assert.equal(regStudents[1].naturezaEscola, 'Pública');

    const adminStudents = JSON.parse(localStorage.getItem('ucore_admin_students') || '[]');
    assert.equal(adminStudents[0].schoolName, newName);
    assert.equal(adminStudents[0].schoolType, 'Privada');
    assert.equal(adminStudents[0].registrationData.escola, newName);
    assert.equal(adminStudents[0].registrationData.naturezaEscola, 'Privada');

    const dirStudents = JSON.parse(localStorage.getItem('ucore_director_students') || '[]');
    assert.equal(dirStudents[0].escola, newName);

    const teacherStudents = JSON.parse(localStorage.getItem('ucore_teacher_students') || '[]');
    assert.equal(teacherStudents[0].escola, newName);

    // Verify teachers, classes, rooms, mini-pautas, attendance, announcements, chat, RH, active user
    const regTeachers = JSON.parse(localStorage.getItem('ucore_registered_teachers_v2') || '[]');
    assert.equal(regTeachers[0].nomeEscola, newName);
    assert.equal(regTeachers[0].naturezaEscola, 'Privada');

    const classes = JSON.parse(localStorage.getItem('ucore_director_classes') || '[]');
    assert.equal(classes[0].schoolName, newName);

    const rooms = JSON.parse(localStorage.getItem('ucore_director_rooms') || '[]');
    assert.equal(rooms[0].schoolName, newName);

    const miniPautas = JSON.parse(localStorage.getItem('sigre_teacher_mini_pautas_v5_blank') || '[]');
    assert.equal(miniPautas[0].schoolName, newName);

    const attendance = JSON.parse(localStorage.getItem('ucore_student_attendance_records_v2') || '[]');
    assert.equal(attendance[0].schoolName, newName);

    const announcements = JSON.parse(localStorage.getItem('ucore_school_announcements_v1') || '[]');
    assert.equal(announcements[0].targetSchools, newName);
    assert.deepEqual(announcements[0].targetSchoolNames, [newName, schoolB.name]);

    const chatChannels = JSON.parse(localStorage.getItem('ucore_chat_channels_v3') || '[]');
    assert.equal(chatChannels[0].schoolName, newName);
    assert.equal(chatChannels[0].name, `Canal ${newName}`);

    const guiasColocacao = JSON.parse(localStorage.getItem('sigre_guias_colocacao_records_v1') || '[]');
    assert.equal(guiasColocacao[0].escolaDestino, newName);

    const activeUser = JSON.parse(localStorage.getItem('ucore_active_user') || '{}');
    assert.equal(activeUser.schoolName, newName);

    // Verify reactive events dispatched
    assert.equal(mocks.dispatchedEvents.includes('sigre-minipautas-updated'), true);
    assert.equal(mocks.dispatchedEvents.includes('sigre-attendance-updated'), true);
    assert.equal(mocks.dispatchedEvents.includes('sigre-announcements-updated'), true);
  });

  test('schoolMatcher mantém vínculo seguro por previousNames/schoolId em renomeação mas bloqueia contaminação cruzada entre escolas distintas', () => {
    const renamedSchoolA = buildBaseSchool({
      id: 'sch-mig-1',
      name: 'Complexo Escolar n.º 88 - Nova Esperança',
      previousNames: ['Escola Primária n.º 12 - Aurora'],
    });
    const schoolB = buildBaseSchool(
      { id: 'sch-other-2', name: 'Escola Primária n.º 99 - Outra' },
      { id: 'sch-other-2', nomeOficial: 'Escola Primária n.º 99 - Outra' }
    );
    const allSchools = [renamedSchoolA, schoolB];

    // 1) Aluno com cache antiga (nome antigo + mesmo schoolId) CONTINUA vinculado a School A
    const staleCacheStudent = {
      schoolId: 'sch-mig-1',
      escola: 'Escola Primária n.º 12 - Aurora',
    };
    assert.equal(doesStudentBelongToSchool(staleCacheStudent, renamedSchoolA, allSchools), true);
    assert.equal(doesStudentBelongToSchool(staleCacheStudent, schoolB, allSchools), false);

    // 2) Aluno com nome antigo SEM previousNames mas que não pertence a nenhuma outra escola em allSchools
    const schoolWithoutAliases = { ...renamedSchoolA, previousNames: undefined };
    assert.equal(doesStudentBelongToSchool(staleCacheStudent, schoolWithoutAliases, [schoolWithoutAliases, schoolB]), true);

    // 3) Protecção anti-contaminação: aluno de School B com schoolId errado ("sch-mig-1") é REJEITADO em School A!
    const crossSchoolStudent = {
      schoolId: 'sch-mig-1',
      escola: 'Escola Primária n.º 99 - Outra',
    };
    assert.equal(doesStudentBelongToSchool(crossSchoolStudent, renamedSchoolA, allSchools), false);
    assert.equal(doesStudentBelongToSchool(crossSchoolStudent, schoolB, allSchools), true);

    // 4) Docente com cache antiga também se mantém vinculado sem contaminação
    const staleTeacher = {
      escolaId: 'sch-mig-1',
      nomeEscola: 'Escola Primária n.º 12 - Aurora',
    };
    assert.equal(doesTeacherBelongToSchool(staleTeacher, renamedSchoolA, allSchools), true);
    assert.equal(doesTeacherBelongToSchool({ escolaId: 'sch-mig-1', nomeEscola: schoolB.name }, renamedSchoolA, allSchools), false);
  });

  test('analyzeSchoolEditImpact detecta conflito exacto de alunos e turmas ao reduzir de Complexo Escolar para Escola Primária', () => {
    const complexReg = createNewSchoolRegistrationData({
      id: 'sch-cplx-1',
      nomeOficial: 'Complexo Escolar n.º 50 - Esperança',
      natureza: 'Pública',
    });
    complexReg.oferta.primario.activo = true;
    complexReg.oferta.primario.regular1a6 = true;
    complexReg.oferta.secundario.activo = true;
    complexReg.oferta.secundario.ciclo1Geral = true;
    complexReg.situacao.regimeComplexoEscolar = true;

    const complexSchool = convertRegistrationDataToAdminSchool(complexReg);
    saveRegisteredSchool(complexSchool, { skipCloudWrite: true });

    localStorage.setItem(
      'ucore_registered_students_v2',
      JSON.stringify([
        { id: 'st-1', nomeCompleto: 'Aluno 4ª', schoolId: complexSchool.id, escola: complexSchool.name, classe: '4ª Classe' },
        { id: 'st-2', nomeCompleto: 'Aluno 7ª', schoolId: complexSchool.id, escola: complexSchool.name, classe: '7ª Classe' },
        { id: 'st-3', nomeCompleto: 'Aluno 9ª', schoolId: complexSchool.id, escola: complexSchool.name, classe: '9ª Classe' },
      ])
    );
    localStorage.setItem(
      'ucore_director_classes',
      JSON.stringify([
        { id: 'cl-4', name: '4ª Classe', schoolId: complexSchool.id, schoolName: complexSchool.name },
        { id: 'cl-7', name: '7ª Classe', schoolId: complexSchool.id, schoolName: complexSchool.name },
      ])
    );

    // Simular redução para Escola Primária (desactivando Iº Ciclo)
    const downgradedReg: SchoolRegistrationData = {
      ...complexReg,
      nomeOficial: 'Escola Primária n.º 50 - Esperança',
      oferta: {
        ...complexReg.oferta,
        secundario: {
          ...complexReg.oferta.secundario,
          activo: false,
          ciclo1Geral: false,
        },
      },
      situacao: {
        ...complexReg.situacao,
        regimeComplexoEscolar: false,
      },
    };

    const impact = analyzeSchoolEditImpact(complexSchool, downgradedReg);
    assert.equal(impact.isRenamed, true);
    assert.equal(impact.isCategoryChanged, true);
    assert.equal(impact.oldCategory, 'Polivalente');
    assert.equal(impact.nextCategory, 'Ensino Primário');
    assert.equal(impact.linkedCounts.students, 3);
    assert.equal(impact.linkedCounts.classes, 2);
    assert.equal(impact.hasLevelReductionConflict, true);
    assert.equal(impact.outOfOfferStudentsCount, 2);
    assert.equal(impact.outOfOfferClassesCount, 1);
    assert.deepEqual(impact.outOfOfferGrades.sort(), ['7ª Classe', '9ª Classe']);
    assert.equal(impact.removedLevelLabels.includes('I.º Ciclo (7.ª–9.ª)'), true);
    assert.equal(isClassSupportedByOferta('4ª Classe', downgradedReg.oferta), true);
    assert.equal(isClassSupportedByOferta('7ª Classe', downgradedReg.oferta), false);
  });
});
