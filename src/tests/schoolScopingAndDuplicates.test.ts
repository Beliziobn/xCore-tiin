import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AdminSchool, StudentRegistrationData, TeacherRegistrationData } from '../types';

function installBrowserMocks() {
  const store = new Map<string, string>();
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
  (globalThis as any).window = {
    localStorage: mockStorage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    location: { origin: 'http://localhost:3000' },
  };
  (globalThis as any).CustomEvent = class MockCustomEvent {
    type: string;
    detail?: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  (globalThis as any).fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

  return store;
}

installBrowserMocks();

const {
  checkDuplicateStudentByIdentification,
  normalizeStudentIdentificationNumber,
  saveStudent,
  getStoredStudents,
} = await import('../utils/studentStorage');

const {
  saveTeacher,
  getStoredTeachers,
  checkDuplicateTeacherBI,
} = await import('../utils/teacherStorage');

const SCHOOL_A: AdminSchool = {
  id: 'sch-quessua-01',
  name: 'Escola Primária Nº 1 do Quêssua',
  directorName: 'Director Escola A',
  teachersCount: 12,
  classesCount: 6,
  roomsCount: 8,
  turmasCount: 10,
  location: 'Quêssua',
  studentsWithDocs: 100,
  studentsWithoutDocs: 10,
  performanceRate: 85,
  attendanceRate: 92,
  category: 'Ensino Primário',
  phone: '+244 923 000 001',
  email: 'escola1@sigre.edu.ao',
};

const SCHOOL_B: AdminSchool = {
  id: 'sch-quessua-02',
  name: 'Complexo Escolar do Bairro Azul',
  directorName: 'Director Escola B',
  teachersCount: 15,
  classesCount: 9,
  roomsCount: 12,
  turmasCount: 14,
  location: 'Bairro Azul - Quêssua',
  studentsWithDocs: 150,
  studentsWithoutDocs: 5,
  performanceRate: 88,
  attendanceRate: 94,
  category: 'Iº Ciclo',
  phone: '+244 923 000 002',
  email: 'escola2@sigre.edu.ao',
};

function makeStudent(overrides: Partial<StudentRegistrationData>): StudentRegistrationData {
  return {
    id: `std-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Maria João Manuel',
    nomeCompleto: 'Maria João Manuel',
    genero: 'F',
    albinismo: false,
    dataNascimento: '2016-04-12',
    idade: 10,
    faixaEtariaCalculada: '10 anos',
    tipoDocumento: 'BI',
    numeroDocumento: '008942125ME041',
    naturezaEscola: 'Pública',
    tipoEscolaModalidade: 'primario_regular',
    classeEtapaModulo: '4.ª Classe',
    classe: '4.ª Classe',
    turma: 'Turma A',
    periodo: 'Manhã',
    turno: 'Manhã',
    sala: 'Sala 03',
    escola: SCHOOL_A.name,
    schoolId: SCHOOL_A.id,
    condicaoMatricula: 'primeira_vez',
    encarregado: 'João Manuel',
    telefone: '+244 923 111 222',
    endereco: 'Quêssua Centro',
    provincia: 'Malanje',
    municipio: 'Quéssua',
    ...overrides,
  };
}

function makeTeacher(overrides: Partial<TeacherRegistrationData>): TeacherRegistrationData {
  return {
    id: `prof-${Math.random().toString(36).slice(2, 8)}`,
    nomeCompleto: 'António Carlos Silva',
    biNif: '007654321ME042',
    sexo: 'Masculino',
    dataNascimento: '1988-07-19',
    faixaEtaria: '35-39',
    telefone: '+244 923 333 444',
    email: 'antonio.silva@ucore.edu.ao',
    morada: 'Bairro Quêssua',
    provinciaResidencia: 'Malanje',
    municipioResidencia: 'Quéssua',
    escolaId: SCHOOL_A.id,
    naturezaEscola: 'Pública',
    nomeEscola: SCHOOL_A.name,
    codigoEscola: 'EP-001',
    provinciaEscola: 'Malanje',
    municipioEscola: 'Quéssua',
    tipoInstituicao: 'Escola com classe de Iniciação',
    niveisLecciona: [{ id: 'primario', nome: 'Ensino Primário', detalhe: '4ª Classe' }],
    funcaoCategoria: 'Docente / Professor',
    temFormacaoPedagogica: true,
    temMagisterioCompleto: true,
    temImneCompleto: false,
    temOutraFormacaoPedagogica: false,
    classificacaoPedagogica: 'Com magistério e com IMNE completo',
    nivelAcademico: 'Licenciado',
    regimeTrabalho: 'Efectivo',
    anosServico: 8,
    disciplinas: 'Língua Portuguesa',
    possuiValidacaoHabilitacoes: true,
    documentosAnexos: [],
    numeroTurmas: 1,
    numeroAlunosAproximado: 38,
    turnos: ['Manhã'],
    historicoAlteracoes: [],
    criadoEm: '2026-01-01T08:00:00.000Z',
    atualizadoEm: '2026-01-01T08:00:00.000Z',
    ...overrides,
  };
}

describe('SIGRE: Isolamento de Escolas (Escola vs Admin) & Duplicação por Identificação', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('ucore_admin_schools', JSON.stringify([SCHOOL_A, SCHOOL_B]));
  });

  test('permite matricular dois alunos com o mesmo nome e data de nascimento quando possuem documentos distintos', () => {
    localStorage.setItem(
      'ucore_active_user',
      JSON.stringify({ id: 'adm-1', role: 'admin', email: 'admin@sigre.ao' })
    );

    const aluna1 = saveStudent(
      makeStudent({
        id: 'std-homonimo-1',
        name: 'Maria João Manuel',
        nomeCompleto: 'Maria João Manuel',
        dataNascimento: '2016-04-12',
        numeroDocumento: '008942125ME041',
        codigoMatricula: 'MAT-2026-1001',
        escola: SCHOOL_A.name,
        schoolId: SCHOOL_A.id,
      })
    );

    const checkAluna2 = checkDuplicateStudentByIdentification({
      numeroDocumento: '008942125ME999',
      tipoDocumento: 'BI',
      codigoMatricula: 'MAT-2026-1002',
    });
    assert.equal(checkAluna2.isDuplicate, false);

    const aluna2 = saveStudent(
      makeStudent({
        id: 'std-homonimo-2',
        name: 'Maria João Manuel',
        nomeCompleto: 'Maria João Manuel',
        dataNascimento: '2016-04-12',
        numeroDocumento: '008942125ME999',
        codigoMatricula: 'MAT-2026-1002',
        escola: SCHOOL_A.name,
        schoolId: SCHOOL_A.id,
      })
    );

    assert.equal(aluna1.id, 'std-homonimo-1');
    assert.equal(aluna2.id, 'std-homonimo-2');

    const stored = getStoredStudents();
    assert.equal(stored.length, 2);

    const adminMirrors = JSON.parse(localStorage.getItem('ucore_admin_students') || '[]');
    const dirMirrors = JSON.parse(localStorage.getItem('ucore_director_students') || '[]');
    const teacherMirrors = JSON.parse(localStorage.getItem('ucore_teacher_students') || '[]');
    assert.equal(adminMirrors.length, 2);
    assert.equal(dirMirrors.length, 2);
    assert.equal(teacherMirrors.length, 2);
  });

  test('bloqueia matrícula e gera notificação quando o documento de identificação já existe (mesmo com outro nome ou formatação diferente)', () => {
    localStorage.setItem(
      'ucore_active_user',
      JSON.stringify({ id: 'adm-1', role: 'admin', email: 'admin@sigre.ao' })
    );

    saveStudent(
      makeStudent({
        id: 'std-orig-1',
        name: 'Teresa Domingos',
        nomeCompleto: 'Teresa Domingos',
        numeroDocumento: '008942125-ME-041',
        escola: SCHOOL_B.name,
        schoolId: SCHOOL_B.id,
      })
    );

    assert.equal(normalizeStudentIdentificationNumber('008942125-ME-041'), '008942125ME041');

    const dup = checkDuplicateStudentByIdentification({
      numeroDocumento: '008942125 me 041',
      tipoDocumento: 'BI',
    });

    assert.equal(dup.isDuplicate, true);
    assert.equal(dup.conflictStudentId, 'std-orig-1');
    assert.equal(dup.conflictStudentName, 'Teresa Domingos');
    assert.equal(dup.conflictSchoolName, SCHOOL_B.name);
    assert.ok(dup.notificationTitle && dup.notificationTitle.length > 0);
    assert.ok(dup.notificationMessage?.includes('Teresa Domingos'));
    assert.ok(dup.notificationMessage?.includes(SCHOOL_B.name));
  });

  test('impede que usuário de escola (director) matricule aluno ou cadastre professor em outra escola', () => {
    localStorage.setItem(
      'ucore_active_user',
      JSON.stringify({
        id: 'dir-escola-a',
        role: 'diretor',
        schoolId: SCHOOL_A.id,
        schoolName: SCHOOL_A.name,
      })
    );

    const savedStudent = saveStudent(
      makeStudent({
        id: 'std-forcar-escola-b',
        escola: SCHOOL_B.name,
        schoolId: SCHOOL_B.id,
        numeroDocumento: '001122334ME055',
      })
    );

    assert.equal(savedStudent.schoolId, SCHOOL_A.id);
    assert.equal(savedStudent.escola, SCHOOL_A.name);

    saveTeacher(
      makeTeacher({
        id: 'prof-forcar-escola-b',
        escolaId: SCHOOL_B.id,
        nomeEscola: SCHOOL_B.name,
        biNif: '009988776ME055',
      }),
      'Director Escola A'
    );

    const teachers = getStoredTeachers();
    const savedTeacher = teachers.find((t) => t.id === 'prof-forcar-escola-b');
    assert.ok(savedTeacher);
    assert.equal(savedTeacher.escolaId, SCHOOL_A.id);
    assert.equal(savedTeacher.nomeEscola, SCHOOL_A.name);
  });

  test('permite que Admin escolha qualquer escola de destino para aluno e vários professores e reflete corretamente na escola escolhida', () => {
    localStorage.setItem(
      'ucore_active_user',
      JSON.stringify({ id: 'adm-1', role: 'admin', email: 'admin@sigre.ao' })
    );

    const adminStudentInB = saveStudent(
      makeStudent({
        id: 'std-admin-target-b',
        name: 'Paulo Pedro Quêssua',
        nomeCompleto: 'Paulo Pedro Quêssua',
        numeroDocumento: '004455667ME010',
        escola: SCHOOL_B.name,
        schoolId: SCHOOL_B.id,
      })
    );

    assert.equal(adminStudentInB.schoolId, SCHOOL_B.id);
    assert.equal(adminStudentInB.escola, SCHOOL_B.name);

    const adminMirrors = JSON.parse(localStorage.getItem('ucore_admin_students') || '[]');
    assert.equal(adminMirrors[0].schoolId, SCHOOL_B.id);
    assert.equal(adminMirrors[0].schoolName, SCHOOL_B.name);

    saveTeacher(
      makeTeacher({
        id: 'prof-admin-b-1',
        nomeCompleto: 'Docente Um B',
        biNif: '005544332ME021',
        escolaId: SCHOOL_B.id,
        nomeEscola: SCHOOL_B.name,
      }),
      'Administrador Geral'
    );

    saveTeacher(
      makeTeacher({
        id: 'prof-admin-b-2',
        nomeCompleto: 'Docente Dois B',
        biNif: '005544332-ME-022',
        escolaId: SCHOOL_B.id,
        nomeEscola: SCHOOL_B.name,
      }),
      'Administrador Geral'
    );

    const teachers = getStoredTeachers();
    assert.equal(teachers.filter((t) => t.escolaId === SCHOOL_B.id && t.nomeEscola === SCHOOL_B.name).length, 2);

    const teacherBiDup = checkDuplicateTeacherBI('005544332ME022');
    assert.equal(teacherBiDup.isDuplicate, true);
    assert.equal(teacherBiDup.existingName, 'Docente Dois B');
  });

  test('permite editar professor existente ou proveniente de candidatura sem acusar BI já cadastrado, mas bloqueia outro professor com o mesmo BI', () => {
    localStorage.setItem(
      'ucore_active_user',
      JSON.stringify({ id: 'adm-1', role: 'admin', email: 'admin@sigre.ao' })
    );

    saveTeacher(
      makeTeacher({
        id: 'prof-candidatura-101',
        nomeCompleto: 'Beatriz António Ndala',
        biNif: '009182736LA044',
        email: 'beatriz.ndala@sigre.ao',
        escolaId: SCHOOL_A.id,
        nomeEscola: SCHOOL_A.name,
      }),
      'Administrador Geral'
    );

    // Simular candidatura aprovada/pendente espelhada com id app-professor-...
    localStorage.setItem(
      'ucore_pending_applications',
      JSON.stringify([
        {
          id: 'app-professor-101',
          fullName: 'Beatriz António Ndala',
          email: 'beatriz.ndala@sigre.ao',
          biNumber: '009182736LA044',
          roleRequested: 'Professor',
          status: 'aprovado',
        },
      ])
    );

    // Ao editar o próprio registo (mesmo mantendo BI original e alterando outros campos), NÃO deve bloquear
    const selfEditCheck = checkDuplicateTeacherBI('009182736LA044', {
      id: 'prof-candidatura-101',
      applicationId: 'app-professor-101',
      originalBiNif: '009182736LA044',
      nomeCompleto: 'Beatriz António Ndala',
      email: 'beatriz.ndala@sigre.ao',
      isEditing: true,
    });
    assert.equal(selfEditCheck.isDuplicate, false);

    // Mesmo quando applicationId não veio no initialData (caso de registos antigos), deve excluir pela candidatura/nome/BI original
    const legacyEditCheck = checkDuplicateTeacherBI('009182736LA044', {
      id: 'prof-outro-id-antigo',
      originalBiNif: '009182736LA044',
      nomeCompleto: 'Beatriz António Ndala',
      email: 'beatriz.ndala@sigre.ao',
      isEditing: true,
    });
    assert.equal(legacyEditCheck.isDuplicate, false);

    // Se editar e tentar usar o BI de OUTRO professor já registado, deve continuar a bloquear
    saveTeacher(
      makeTeacher({
        id: 'prof-terceiro-202',
        nomeCompleto: 'Mateus Kiala',
        biNif: '008877665ME099',
        email: 'mateus.kiala@sigre.ao',
        escolaId: SCHOOL_A.id,
        nomeEscola: SCHOOL_A.name,
      }),
      'Administrador Geral'
    );

    const crossTeacherConflict = checkDuplicateTeacherBI('008877665ME099', {
      id: 'prof-candidatura-101',
      applicationId: 'app-professor-101',
      originalBiNif: '009182736LA044',
      nomeCompleto: 'Beatriz António Ndala',
      email: 'beatriz.ndala@sigre.ao',
      isEditing: true,
    });
    assert.equal(crossTeacherConflict.isDuplicate, true);
    assert.equal(crossTeacherConflict.existingName, 'Mateus Kiala');

    // Novo cadastro sem contexto de edição continua bloqueando BI já existente
    const newSignupConflict = checkDuplicateTeacherBI('009182736LA044');
    assert.equal(newSignupConflict.isDuplicate, true);
  });
});

