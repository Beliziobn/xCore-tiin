import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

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
}

installBrowserMocks();

import { normalizeClasseName, getStudentsForTurma } from '../utils/turmaStudentsService';
import {
  buildTurmaIdentityKey,
  findDuplicateRealTurma,
  getNextLogicalTurmaDesignacao,
  getRealTurmasWithOccupancy,
  normalizeClassForDisplay,
  parseTeacherTurmaReference,
  type RealSchoolRoom,
  type RealSchoolTurma,
} from '../services/schoolStructureService';
import {
  allowsMultipleTeachersInTurma,
  getEvaluationRule,
  normalizeLegacyEducationLevel,
} from '../data/educationStructure';
import { findTurmaAssignmentConflict } from '../utils/teacherStorage';
import {
  consolidateTurmaPauta,
  getAssignableDisciplinasForClass,
  getDisciplinasForClass,
  getGradingScaleForClass,
  saveTeacherMiniPauta,
} from '../utils/miniPautaStorage';
import { getCurricularSubjects } from '../utils/boletimGenerator';
import { aggregateSigeDatasetWithSchoolAttribution } from '../utils/sigeSchoolAggregation';
import { buildSigeConsolidadoRows } from '../utils/sigeAggregation';

describe('Integridade Completa do Subsistema PRAEER (Normalização, Turmas, Professores, Pautas e SIGE)', () => {
  beforeEach(() => {
    installBrowserMocks();
  });

  test('normalizeClasseName e normalizeClassForDisplay nunca convertem Etapas PRAEER em 1ª/2ª/3ª Classe', () => {
    const etapa1Variants = ['1.ª Etapa', '1ª Etapa', 'Etapa 1', 'PRAEER Etapa 1', 'PRAEER - Etapa 1', 'PRAEER 1ª Etapa', '1.ª Etapa - Turma B'];
    const etapa2Variants = ['2.ª Etapa', '2ª Etapa', 'Etapa 2', 'PRAEER Etapa 2', 'PRAEER - Etapa 2', 'PRAEER 2ª Etapa'];
    const etapa3Variants = ['3.ª Etapa', '3ª Etapa', 'Etapa 3', 'PRAEER Etapa 3', 'PRAEER - Etapa 3', 'PRAEER 3ª Etapa'];

    for (const v of etapa1Variants) {
      assert.equal(normalizeClasseName(v), 'PRAEER Etapa 1');
    }
    for (const v of etapa2Variants) {
      assert.equal(normalizeClasseName(v), 'PRAEER Etapa 2');
    }
    for (const v of etapa3Variants) {
      assert.equal(normalizeClasseName(v), 'PRAEER Etapa 3');
    }

    assert.equal(normalizeClassForDisplay('1.ª Etapa'), 'PRAEER Etapa 1');
    assert.equal(normalizeClassForDisplay('2.ª Etapa'), 'PRAEER Etapa 2');
    assert.equal(normalizeClassForDisplay('3.ª Etapa'), 'PRAEER Etapa 3');

    // Regular classes and Módulos remain accurate
    assert.equal(normalizeClasseName('1.ª Classe'), '1ª Classe');
    assert.equal(normalizeClasseName('2.ª Classe'), '2ª Classe');
    assert.equal(normalizeClasseName('3.ª Classe'), '3ª Classe');
    assert.equal(normalizeClasseName('Módulo 2'), 'Módulo 2');
  });

  test('parseTeacherTurmaReference e schoolStructureService reconhecem turmas PRAEER em qualquer grafia', () => {
    const ref1 = parseTeacherTurmaReference('1.ª Etapa - Turma B');
    assert.ok(ref1);
    assert.equal(ref1.classe, 'PRAEER Etapa 1');
    assert.equal(ref1.designacao, 'B');
    assert.equal(ref1.modalidade, 'praeer');

    const ref2 = parseTeacherTurmaReference('PRAEER - Etapa 2', 'Turma A');
    assert.ok(ref2);
    assert.equal(ref2.classe, 'PRAEER Etapa 2');
    assert.equal(ref2.designacao, 'A');
    assert.equal(ref2.modalidade, 'praeer');

    const keyFromPicker = buildTurmaIdentityKey({
      schoolId: 'sch-1',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      modalidade: 'praeer',
      classe: '1.ª Etapa',
      designacao: 'A',
      turno: 'Tarde',
    });
    const keyFromCanonical = buildTurmaIdentityKey({
      schoolId: 'sch-1',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      modalidade: 'praeer',
      classe: 'PRAEER Etapa 1',
      designacao: 'Turma A',
      turno: 'Tarde',
    });
    assert.equal(keyFromPicker, keyFromCanonical);

    const room: RealSchoolRoom = {
      id: 'room-1',
      schoolId: 'sch-1',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      anoLectivo: '2026/2027',
      numero: 'Sala 03',
      nome: 'Sala 03',
      tipo: 'Regular',
      salaPendenteConfirmacao: false,
      estado: 'activa',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      _updatedAt: 1000,
    };

    const realPraeerTurma: RealSchoolTurma = {
      id: 'turma-praeer-1a',
      schoolId: 'sch-1',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      anoLectivo: '2026/2027',
      salaId: 'room-1',
      salaNome: 'Sala 03',
      modalidade: 'praeer',
      nivelEnsino: 'praeer',
      classe: 'PRAEER Etapa 1',
      curso: '',
      designacao: 'A',
      nome: 'Turma A',
      turno: 'Tarde',
      capacidadeMaxima: 45,
      origemReconciliacao: false,
      teacherIds: [],
      teacherNames: [],
      status: 'Ativa',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      _updatedAt: 1000,
    };

    const dup = findDuplicateRealTurma({
      schoolId: 'sch-1',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      modalidade: 'praeer',
      classe: '1.ª Etapa',
      designacao: 'A',
      turno: 'Tarde',
      turmasPool: [realPraeerTurma],
      roomsPool: [room],
    });
    assert.equal(dup.hasConflict, true);

    const nextDesig = getNextLogicalTurmaDesignacao({
      schoolId: 'sch-1',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      modalidade: 'praeer',
      classe: '1.ª Etapa',
      turmasPool: [realPraeerTurma],
    });
    assert.equal(nextDesig.nextDesignacao, 'B');

    const occList = getRealTurmasWithOccupancy({
      schoolId: 'sch-1',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      modalidade: 'praeer',
      classe: '1.ª Etapa',
      turmasPool: [realPraeerTurma],
      roomsPool: [room],
      allStudents: [
        {
          id: 'st-p1',
          name: 'Ana PRAEER',
          gender: 'F',
          age: 10,
          gradeClass: '1.ª Etapa',
          room: 'Sala 03',
          turma: 'Turma A',
          guardianName: 'Maria',
          location: 'Quêssua',
          presenceRate: 95,
          performanceScore: 7,
          schoolId: 'sch-1',
          schoolName: 'Escola Primária N.º 1 do Quêssua',
          registrationData: {
            id: 'st-p1',
            nomeCompleto: 'Ana PRAEER',
            genero: 'F',
            escola: 'Escola Primária N.º 1 do Quêssua',
            schoolId: 'sch-1',
            modalidadeKey: 'praeer',
            classeEtapaModulo: '1.ª Etapa',
            turma: 'Turma A',
            turno: 'Tarde',
          } as any,
        } as any,
      ],
    });
    assert.equal(occList.length, 1);
    assert.equal(occList[0].activeCount, 1);
  });

  test('Atribuição de professores e isolamento de alunos PRAEER não colidem com 1ª Classe regular', () => {
    const teacherPraeer = {
      id: 'prof-p1',
      name: 'Professor PRAEER',
      schoolId: 'sch-1',
      schoolName: 'Escola N.º 1',
      status: 'Ativo',
      assignedTurmas: [
        {
          id: 'asg-1',
          gradeClass: '1.ª Etapa',
          turma: 'Turma A',
          room: 'Sala 03',
          shift: 'Tarde',
          subject: 'Língua Portuguesa, Matemática',
        },
      ],
    } as any;

    const conflictSamePraeer = findTurmaAssignmentConflict({
      gradeClass: 'PRAEER Etapa 1',
      turma: 'Turma A',
      schoolId: 'sch-1',
      schoolName: 'Escola N.º 1',
      excludeTeacherId: 'prof-outro',
      allSchoolTeachers: [teacherPraeer],
    });
    assert.equal(conflictSamePraeer.hasConflict, true);

    const conflictRegular1 = findTurmaAssignmentConflict({
      gradeClass: '1.ª Classe',
      turma: 'Turma A',
      schoolId: 'sch-1',
      schoolName: 'Escola N.º 1',
      excludeTeacherId: 'prof-outro',
      allSchoolTeachers: [teacherPraeer],
    });
    assert.equal(conflictRegular1.hasConflict, false);

    assert.equal(allowsMultipleTeachersInTurma({ classe: '1.ª Etapa' }), false);
    assert.equal(allowsMultipleTeachersInTurma({ classe: 'PRAEER Etapa 3' }), false);

    const roster = getStudentsForTurma({
      schoolName: 'Escola N.º 1',
      gradeClass: 'PRAEER Etapa 1',
      turma: 'Turma A',
      extraStudents: [
        {
          id: 'st-praeer',
          nomeCompleto: 'Carlos PRAEER',
          escola: 'Escola N.º 1',
          classeEtapaModulo: '1.ª Etapa',
          turma: 'Turma A',
          genero: 'M',
        },
        {
          id: 'st-regular',
          nomeCompleto: 'Beto Regular',
          escola: 'Escola N.º 1',
          classeEtapaModulo: '1.ª Classe',
          turma: 'Turma A',
          genero: 'M',
        },
      ],
    });
    assert.equal(roster.students.length, 1);
    assert.equal(roster.students[0].nomeCompleto, 'Carlos PRAEER');
  });

  test('Escala (0–10), disciplinas atribuíveis, mini-pautas e pauta consolidada funcionam para PRAEER Etapas 1–3', () => {
    for (const c of ['1.ª Etapa', '2.ª Etapa', '3.ª Etapa', 'PRAEER Etapa 1', 'PRAEER Etapa 2', 'PRAEER Etapa 3']) {
      const rule = getEvaluationRule({ classe: c });
      const scale = getGradingScaleForClass(c);
      assert.equal(rule.mode, 'quantitativa_0_10');
      assert.equal(scale.type, 'escala_0_10');
      assert.equal(scale.maxNumeric, 10);
      assert.equal(scale.passingScore, 5);
      assert.equal(scale.showQualitative, false);

      const assignable = getAssignableDisciplinasForClass(c);
      assert.ok(assignable.length >= 7, `Esperava >= 7 disciplinas atribuíveis para ${c}`);
    }

    assert.equal(getDisciplinasForClass('1.ª Etapa').length, 6);
    assert.equal(getDisciplinasForClass('2.ª Etapa').length, 6);
    assert.equal(getDisciplinasForClass('3.ª Etapa').length, 9);
    assert.equal(getCurricularSubjects('3.ª Etapa').length, 9);

    localStorage.setItem(
      'ucore_admin_students',
      JSON.stringify([
        {
          id: 'st-pr-1',
          codigoMatricula: 'PR-001',
          nomeCompleto: 'João PRAEER',
          genero: 'M',
          escola: 'Escola N.º 1',
          schoolName: 'Escola N.º 1',
          modalidadeKey: 'praeer',
          classeEtapaModulo: '1.ª Etapa',
          turma: 'Turma A',
          sala: 'Sala 03',
          turno: 'Tarde',
          status: 'Matriculado',
        },
      ])
    );

    saveTeacherMiniPauta({
      id: 'mp-praeer-lp',
      teacherId: 'prof-p1',
      teacherName: 'Docente PRAEER',
      schoolName: 'Escola N.º 1',
      classe: '1.ª Etapa',
      turma: 'Turma A',
      sala: 'Sala 03',
      turno: 'Tarde',
      anoLectivo: '2026/2027',
      regimeClasse: 'monodocente',
      disciplina: 'Língua Portuguesa',
      trimestresSubmetidos: ['I'],
      status: 'submetida',
      updatedAt: new Date().toISOString(),
      rows: [
        {
          studentId: 'st-pr-1',
          numero: 1,
          codigo: 'PR-001',
          nomeCompleto: 'João PRAEER',
          genero: 'M',
          sala: 'Sala 03',
          t1: { mac: 7, nt: 8, npt: 8, mt: 8 },
          t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
          t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
          mfd: 8,
          observacao: 'Transita',
        },
      ],
    });

    const pauta = consolidateTurmaPauta('PRAEER Etapa 1', 'Turma A', 'Escola N.º 1');
    assert.equal(pauta.disciplinas.length, 6);
    assert.equal(pauta.students.length, 1);
    assert.equal(pauta.students[0].nomeCompleto, 'João PRAEER');
    assert.equal(pauta.students[0].byDiscipline['Língua Portuguesa']?.t1.mt, 8);
  });

  test('Agregação SIGE contabiliza alunos PRAEER (1.ª–3.ª Etapa) no subsistema Ensino Primário - PRAEER', () => {
    const report = aggregateSigeDatasetWithSchoolAttribution({
      schools: [
        {
          id: 'sch-praeer-1',
          name: 'Escola Primária N.º 2 do Quêssua',
          natureza: 'Pública',
          category: 'Ensino Primário',
          location: 'Quêssua, Malanje',
          roomsCount: 4,
          classesCount: 6,
          turmasCount: 4,
          teachersCount: 4,
          performanceRate: 88,
          attendanceRate: 92,
          directorName: 'Director',
          phone: '',
          email: 'esc2@med.ao',
          studentsWithDocs: 1,
          studentsWithoutDocs: 0,
          registrationData: {
            oferta: {
              primario: { iniciacao: false, primeiraASexta: true, praeerEtapas: true },
            },
          } as any,
        },
      ],
      directors: [],
      teachers: [],
      students: [
        {
          id: 'stu-pr-sige-1',
          name: 'Domingos PRAEER',
          gender: 'F',
          age: 11,
          gradeClass: '2.ª Etapa',
          room: 'Sala 02',
          turma: 'Turma A',
          guardianName: 'Mãe',
          location: 'Quêssua',
          presenceRate: 95,
          performanceScore: 7,
          schoolId: 'sch-praeer-1',
          schoolName: 'Escola Primária N.º 2 do Quêssua',
          status: 'Aprovado',
          registrationData: {
            id: 'stu-pr-sige-1',
            nomeCompleto: 'Domingos PRAEER',
            genero: 'F',
            idadeCalculada: 11,
            escola: 'Escola Primária N.º 2 do Quêssua',
            schoolId: 'sch-praeer-1',
            classeEtapaModulo: '2.ª Etapa',
          } as any,
        } as any,
      ],
    });

    const praeerEtapa2 = report.alunosMatriculados.find(
      (r) => r.nivel === 'Ensino Primário - PRAEER' && r.classe === 'PRAEER Etapa 2'
    );
    assert.ok(praeerEtapa2, 'Deve existir linha SIGE para PRAEER Etapa 2');
    assert.equal(praeerEtapa2.total.mf, 1);
    assert.equal(praeerEtapa2.total.f, 1);

    const consolidado = buildSigeConsolidadoRows(report);
    const praeerRow = consolidado.find((r) => r['SUBSISTEMA / NÍVEL DE ENSINO'] === '3. Ensino Primário - PRAEER');
    assert.ok(praeerRow);
    assert.equal(praeerRow['ALUNOS MATRICULADOS (MF)'], 1);
    assert.match(String(praeerRow['DETALHE / ABRANGÊNCIA']), /Etapas 1, 2 e 3/);
  });

  test('normalizeLegacyEducationLevel mapeia variantes PRAEER consistentemente', () => {
    const r = normalizeLegacyEducationLevel({ classe: 'PRAEER Etapa 2' });
    assert.equal(r.levelId, 'praeer');
    assert.equal(r.modalidadeKey, 'praeer');
    assert.equal(r.classe, '2.ª Etapa');
  });
});
