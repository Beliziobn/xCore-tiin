import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_DISCIPLINES_LABEL,
  getAssignedDisciplinasForTeacherTurma,
  saveTeacherMiniPauta,
  consolidateTurmaPauta,
} from '../utils/miniPautaStorage';
import {
  distributeTeacherTurmas,
  getStoredTeachers,
} from '../utils/teacherStorage';
import type { DirectorTeacher } from '../types';

function installMockBrowserStorage() {
  const prevWindow = (globalThis as any).window;
  const prevStorage = (globalThis as any).localStorage;
  const store = new Map<string, string>();
  const localStorageMock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  (globalThis as any).localStorage = localStorageMock;
  (globalThis as any).window = {
    dispatchEvent: () => true,
    localStorage: localStorageMock,
  };
  return () => {
    (globalThis as any).window = prevWindow;
    (globalThis as any).localStorage = prevStorage;
  };
}

describe('Professores com Múltiplas Disciplinas (Atribuição, Lançamento e Consolidação)', () => {
  describe('getAssignedDisciplinasForTeacherTurma — parsing preciso sem falsos positivos', () => {
    test('Física não desbloqueia Educação Física nem Educação Física e Artística', () => {
      const result7 = getAssignedDisciplinasForTeacherTurma('Física', undefined, '7ª Classe');
      assert.deepEqual(result7, ['Física']);
      assert.equal(result7.includes('Educação Física'), false);

      const result5 = getAssignedDisciplinasForTeacherTurma('Física', undefined, '5ª Classe');
      assert.equal(result5.includes('Educação Física'), false);
    });

    test('Separa combinações com " e " como "Língua Portuguesa e Matemática" preservando compostas oficiais', () => {
      const splitResult = getAssignedDisciplinasForTeacherTurma(
        'Língua Portuguesa e Matemática',
        undefined,
        '4ª Classe'
      );
      assert.deepEqual(splitResult, ['Língua Portuguesa', 'Matemática']);

      const compoundEmp = getAssignedDisciplinasForTeacherTurma(
        'Educação Manual e Plástica',
        undefined,
        '4ª Classe'
      );
      assert.deepEqual(compoundEmp, ['Educação Manual e Plástica']);

      const compoundMeio = getAssignedDisciplinasForTeacherTurma(
        'Meio Físico e Social',
        undefined,
        'Iniciação'
      );
      assert.deepEqual(compoundMeio, ['Meio Físico e Social']);

      const compoundCidadania = getAssignedDisciplinasForTeacherTurma(
        'Cidadania e Desenvolvimento',
        undefined,
        '10ª Classe'
      );
      assert.deepEqual(compoundCidadania, ['Cidadania e Desenvolvimento']);
    });

    test('Marcador de zero disciplinas devolve lista vazia mesmo com fallback legado', () => {
      const empty = getAssignedDisciplinasForTeacherTurma(
        NO_DISCIPLINES_LABEL,
        'Matemática, Física',
        '7ª Classe'
      );
      assert.deepEqual(empty, []);
    });
  });

  describe('distributeTeacherTurmas — gravação de múltiplas disciplinas e co-docência', () => {
    test('Gravar 3 ou mais disciplinas preserva todas em subject, assignedTurmas e registrationData.disciplinas', () => {
      const restore = installMockBrowserStorage();
      try {
        const schoolName = 'Complexo Escolar n.º 21 de Luanda';
        localStorage.setItem(
          'ucore_admin_schools',
          JSON.stringify([{ id: 'sch-21', name: schoolName, province: 'Luanda', municipality: 'Luanda' }])
        );

        const inputTeacher: DirectorTeacher = {
          id: 'prof-multi-1',
          name: 'Prof. Manuel Pedro',
          directorName: 'Director Geral',
          email: 'manuel.pedro@escola.ao',
          phone: '923000111',
          subject: 'Física',
          gradeClass: '7ª Classe',
          turma: 'Turma A',
          room: 'Sala 02',
          shift: 'Manhã',
          location: 'Luanda',
          presenceRate: 100,
          schedule: [],
          status: 'Activo',
          schoolId: 'sch-21',
          schoolName,
          assignedTurmas: [
            {
              id: 'asg-multi-1',
              gradeClass: '7ª Classe',
              turma: 'Turma A',
              room: 'Sala 02',
              shift: 'Manhã',
              subject: 'Física, Química, Matemática',
              isClassRegent: false,
            },
          ],
          registrationData: {
            nomeCompleto: 'Prof. Manuel Pedro',
            disciplinas: 'Física',
          } as any,
        };

        const saved = distributeTeacherTurmas(inputTeacher, 'Director Geral');

        assert.equal(saved.subject, 'Física, Química, Matemática');
        assert.equal(saved.assignedTurmas?.length, 1);
        assert.equal(saved.assignedTurmas?.[0].subject, 'Física, Química, Matemática');
        assert.equal(saved.registrationData?.disciplinas, 'Física, Química, Matemática');

        const persisted = getStoredTeachers().find((t) => t.id === 'prof-multi-1');
        assert.ok(persisted);
        assert.equal(persisted.disciplinas, 'Física, Química, Matemática');

        const resolvedDiscs = getAssignedDisciplinasForTeacherTurma(
          persisted.assignedTurmas?.[0]?.subject,
          persisted.disciplinas,
          '7ª Classe'
        );
        assert.deepEqual(resolvedDiscs, ['Matemática', 'Física', 'Química']);
      } finally {
        restore();
      }
    });

    test('Co-docência na 7ª Classe: gravar outro docente com Matemática na mesma turma não remove Física/Química do docente anterior', () => {
      const restore = installMockBrowserStorage();
      try {
        const schoolName = 'Liceu n.º 5 de Benguela';
        localStorage.setItem(
          'ucore_admin_schools',
          JSON.stringify([{ id: 'sch-bg-5', name: schoolName, province: 'Benguela', municipality: 'Benguela' }])
        );

        const teacher1: DirectorTeacher = {
          id: 'prof-co-1',
          name: 'Prof. Ana Lopes',
          directorName: 'Director Geral',
          email: 'ana.lopes@escola.ao',
          phone: '923111222',
          subject: 'Física, Química',
          gradeClass: '7ª Classe',
          turma: 'Turma A',
          room: 'Sala 05',
          shift: 'Manhã',
          location: 'Benguela',
          presenceRate: 100,
          schedule: [],
          status: 'Activo',
          schoolId: 'sch-bg-5',
          schoolName,
          assignedTurmas: [
            {
              id: 'asg-co-1',
              gradeClass: '7ª Classe',
              turma: 'Turma A',
              room: 'Sala 05',
              shift: 'Manhã',
              subject: 'Física, Química',
              isClassRegent: false,
            },
          ],
        };

        const teacher2: DirectorTeacher = {
          id: 'prof-co-2',
          name: 'Prof. João Mateus',
          directorName: 'Director Geral',
          email: 'joao.mateus@escola.ao',
          phone: '923333444',
          subject: 'Matemática, Biologia',
          gradeClass: '7ª Classe',
          turma: 'Turma A',
          room: 'Sala 05',
          shift: 'Manhã',
          location: 'Benguela',
          presenceRate: 100,
          schedule: [],
          status: 'Activo',
          schoolId: 'sch-bg-5',
          schoolName,
          assignedTurmas: [
            {
              id: 'asg-co-2',
              gradeClass: '7ª Classe',
              turma: 'Turma A',
              room: 'Sala 05',
              shift: 'Manhã',
              subject: 'Matemática, Biologia',
              isClassRegent: false,
            },
          ],
        };

        distributeTeacherTurmas(teacher1, 'Director Geral');
        distributeTeacherTurmas(teacher2, 'Director Geral');

        const stored = getStoredTeachers();
        const storedT1 = stored.find((t) => t.id === 'prof-co-1');
        const storedT2 = stored.find((t) => t.id === 'prof-co-2');

        assert.ok(storedT1);
        assert.ok(storedT2);
        assert.equal(storedT1.assignedTurmas?.length, 1);
        assert.equal(storedT1.assignedTurmas?.[0].subject, 'Física, Química');
        assert.equal(storedT2.assignedTurmas?.length, 1);
        assert.equal(storedT2.assignedTurmas?.[0].subject, 'Matemática, Biologia');
      } finally {
        restore();
      }
    });
  });

  describe('consolidateTurmaPauta — multi-disciplinas e professores canónicos', () => {
    test('Consolida mini-pautas de várias disciplinas do mesmo docente e agrega todas sem duplicar professor', () => {
      const restore = installMockBrowserStorage();
      try {
        const schoolName = 'Colégio n.º 9 do Lubango';
        localStorage.setItem(
          'ucore_admin_schools',
          JSON.stringify([{ id: 'sch-lb-9', name: schoolName, province: 'Huíla', municipality: 'Lubango' }])
        );
        localStorage.setItem(
          'ucore_registered_students_v2',
          JSON.stringify([
            {
              id: 'stu-lb-1',
              nomeCompleto: 'Paulo César Neto',
              genero: 'M',
              classeEtapaModulo: '7ª Classe',
              turma: 'Turma A',
              sala: 'Sala 01',
              escola: schoolName,
              schoolId: 'sch-lb-9',
            },
          ])
        );

        saveTeacherMiniPauta(
          {
            id: 'mp-lb-mat',
            teacherId: 'prof-lb-1',
            teacherName: 'Prof. Carla Tavares',
            schoolName,
            classe: '7ª Classe',
            turma: 'Turma A',
            sala: 'Sala 01',
            turno: 'Manhã',
            anoLectivo: '2026',
            regimeClasse: 'pluridocente',
            disciplina: 'Matemática',
            trimestresSubmetidos: ['I'],
            status: 'submetida',
            updatedAt: '2026-04-10T09:00:00.000Z',
            rows: [
              {
                studentId: 'stu-lb-1',
                numero: 1,
                codigo: 'AL-101',
                nomeCompleto: 'Paulo César Neto',
                genero: 'M',
                t1: { mac: 14, nt: 16, npt: 16, mt: 15 },
                t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 15,
                observacao: 'Transita',
              },
            ],
          },
          { activeTrimestre: 'I' }
        );

        saveTeacherMiniPauta(
          {
            id: 'mp-lb-fis',
            teacherId: 'prof-lb-1',
            teacherName: 'Prof. Carla Tavares',
            schoolName,
            classe: '7ª Classe',
            turma: 'Turma A',
            sala: 'Sala 01',
            turno: 'Manhã',
            anoLectivo: '2026',
            regimeClasse: 'pluridocente',
            disciplina: 'Física',
            trimestresSubmetidos: ['I'],
            status: 'submetida',
            updatedAt: '2026-04-10T11:30:00.000Z',
            rows: [
              {
                studentId: 'stu-lb-1',
                numero: 1,
                codigo: 'AL-101',
                nomeCompleto: 'Paulo César Neto',
                genero: 'M',
                t1: { mac: 12, nt: 14, npt: 14, mt: 13 },
                t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 13,
                observacao: 'Transita',
              },
            ],
          },
          { activeTrimestre: 'I' }
        );

        const pauta = consolidateTurmaPauta('7ª Classe', 'Turma A', schoolName, undefined, 'sch-lb-9');
        const stuRow = pauta.students.find((s) => s.nomeCompleto === 'Paulo César Neto');
        assert.ok(stuRow);
        assert.equal(stuRow.byDiscipline['Matemática']?.t1.mt, 15);
        assert.equal(stuRow.byDiscipline['Física']?.t1.mt, 13);

        const carlaEntries = pauta.contributingTeachers.filter((ct) =>
          ct.teacherName.includes('Carla Tavares')
        );
        assert.equal(carlaEntries.length, 1);
        assert.ok(carlaEntries[0].disciplinas.includes('Matemática'));
        assert.ok(carlaEntries[0].disciplinas.includes('Física'));
      } finally {
        restore();
      }
    });
  });
});
