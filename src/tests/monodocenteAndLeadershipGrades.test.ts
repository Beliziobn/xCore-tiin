import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_DISCIPLINES_LABEL,
  isZeroDisciplinesMarker,
  getDisciplinasForClass,
  getAssignableDisciplinasForClass,
  getAssignedDisciplinasForTeacherTurma,
  canDirectorOrSubdirectorLaunchGrades,
  saveTeacherMiniPauta,
  getStoredMiniPautas,
  getExistingMiniPautaRecord,
  isTeacherOwnerOfMiniPautaRecord,
  consolidateTurmaPauta,
} from '../utils/miniPautaStorage';

function installMockStorage() {
  const prevWindow = (globalThis as any).window;
  const prevStorage = (globalThis as any).localStorage;
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  (globalThis as any).window = {
    dispatchEvent: () => true,
  };
  return () => {
    (globalThis as any).window = prevWindow;
    (globalThis as any).localStorage = prevStorage;
  };
}

describe('Monodocentes (0, 3, 4, 5 até 7+ disciplinas) e Lançamento de Notas pela Direcção por Turma', () => {
  describe('Atribuição flexível de disciplinas em turmas monodocentes', () => {
    test('getAssignableDisciplinasForClass oferece pelo menos 7 disciplinas atribuíveis para todas as classes monodocentes sem alterar getDisciplinasForClass', () => {
      const monoClasses = [
        'Iniciação',
        '1ª Classe',
        '2ª Classe',
        '3ª Classe',
        '4ª Classe',
        '5ª Classe',
        '6ª Classe',
        'PRAEER 1ª Etapa',
        'PRAEER 2ª Etapa',
        'PRAEER 3ª Etapa',
      ];

      for (const classe of monoClasses) {
        const assignable = getAssignableDisciplinasForClass(classe);
        assert.ok(
          assignable.length >= 7,
          `Esperado >= 7 disciplinas atribuíveis para ${classe}, obtido ${assignable.length}`
        );
      }

      // Grelha oficial INIDE/MED para 1ª–4ª Classe continua intocada (6 disciplinas oficiais)
      assert.equal(getDisciplinasForClass('1ª Classe').length, 6);
      assert.equal(getDisciplinasForClass('Iniciação').length, 6);
    });

    test('getAssignedDisciplinasForTeacherTurma suporta 0 disciplinas (Sem disciplinas atribuídas)', () => {
      assert.equal(isZeroDisciplinesMarker(NO_DISCIPLINES_LABEL), true);
      assert.equal(isZeroDisciplinesMarker('Sem disciplinas atribuídas'), true);
      assert.equal(isZeroDisciplinesMarker('Nenhuma'), true);
      assert.equal(isZeroDisciplinesMarker('Matemática'), false);

      assert.deepEqual(
        getAssignedDisciplinasForTeacherTurma(NO_DISCIPLINES_LABEL, 'Língua Portuguesa', '1ª Classe'),
        []
      );
      assert.deepEqual(
        getAssignedDisciplinasForTeacherTurma('', NO_DISCIPLINES_LABEL, '4ª Classe'),
        []
      );
    });

    test('getAssignedDisciplinasForTeacherTurma suporta exactamente 3, 4, 5 e 7 disciplinas num docente monodocente', () => {
      const three = getAssignedDisciplinasForTeacherTurma(
        'Língua Portuguesa, Matemática, Estudo do Meio',
        undefined,
        '1ª Classe'
      );
      assert.equal(three.length, 3);
      assert.deepEqual(three, ['Língua Portuguesa', 'Matemática', 'Estudo do Meio']);

      const four = getAssignedDisciplinasForTeacherTurma(
        'Língua Portuguesa, Matemática, Estudo do Meio, Educação Física',
        undefined,
        '2ª Classe'
      );
      assert.equal(four.length, 4);

      const five = getAssignedDisciplinasForTeacherTurma(
        'Língua Portuguesa, Matemática, Estudo do Meio, Educação Musical, Educação Física',
        undefined,
        '3ª Classe'
      );
      assert.equal(five.length, 5);

      const allSeven = getAssignableDisciplinasForClass('4ª Classe');
      assert.equal(allSeven.length, 7);
      const seven = getAssignedDisciplinasForTeacherTurma(
        allSeven.join(', '),
        undefined,
        '4ª Classe'
      );
      assert.equal(seven.length, 7);
      assert.ok(seven.includes('Educação Moral e Cívica'));
    });
  });

  describe('Permissões e lançamento de notas por Directores e Subdirectores em turmas específicas', () => {
    test('canDirectorOrSubdirectorLaunchGrades permite apenas Director Geral e Subdirector Pedagógico (perfis com canApprovePautas)', () => {
      assert.equal(
        canDirectorOrSubdirectorLaunchGrades({ role: 'diretor', schoolRole: 'diretor_geral' }),
        true
      );
      assert.equal(
        canDirectorOrSubdirectorLaunchGrades({ role: 'diretor', schoolRole: 'subdiretor_pedagogico' }),
        true
      );
      // Compatibilidade com conta legado de director sem schoolRole explícito
      assert.equal(canDirectorOrSubdirectorLaunchGrades({ role: 'diretor' }), true);

      // Perfis que NÃO podem lançar notas de apoio pela Direcção (sem canApprovePautas)
      assert.equal(
        canDirectorOrSubdirectorLaunchGrades({ role: 'diretor', schoolRole: 'subdiretor_administrativo' }),
        false
      );
      assert.equal(
        canDirectorOrSubdirectorLaunchGrades({ role: 'diretor', schoolRole: 'secretario_escolar' }),
        false
      );
      assert.equal(
        canDirectorOrSubdirectorLaunchGrades({ role: 'diretor', schoolRole: 'coordenador_pedagogico' }),
        false
      );
      assert.equal(canDirectorOrSubdirectorLaunchGrades({ role: 'professor' }), false);
      assert.equal(canDirectorOrSubdirectorLaunchGrades({ role: 'admin' }), false);
      assert.equal(canDirectorOrSubdirectorLaunchGrades(null), false);
      assert.equal(canDirectorOrSubdirectorLaunchGrades(undefined), false);
    });

    test('Notas lançadas pelo Director/Subdirector numa turma específica gravam rastreabilidade, reflectem na pauta consolidada e não bloqueiam o professor titular', () => {
      const restore = installMockStorage();
      try {
        const schoolName = 'Escola Primária n.º 12 do Huambo';
        localStorage.setItem(
          'ucore_admin_schools',
          JSON.stringify([{ id: 'sch-huambo-12', name: schoolName, municipality: 'Huambo', province: 'Huambo' }])
        );
        localStorage.setItem(
          'ucore_registered_students_v2',
          JSON.stringify([
            {
              id: 'alu-501',
              nomeCompleto: 'Maria da Conceição',
              genero: 'F',
              classeEtapaModulo: '5ª Classe',
              turma: 'Turma B',
              sala: 'Sala 04',
              escola: schoolName,
              schoolId: 'sch-huambo-12',
            },
          ])
        );
        saveTeacherMiniPauta(
          {
            id: 'dir-launch-1',
            teacherId: 'dir_001',
            teacherName: 'Dr. Carlos Mendes (Subdirector Pedagógico)',
            schoolName,
            classe: '5ª Classe',
            turma: 'Turma B',
            sala: 'Sala 04',
            turno: 'Manhã',
            anoLectivo: '2026',
            regimeClasse: 'monodocente',
            disciplina: 'Matemática',
            trimestresSubmetidos: ['I'],
            status: 'submetida',
            updatedAt: '',
            launchedByLeadership: true,
            lastEditedByName: 'Dr. Carlos Mendes',
            lastEditedByRole: 'subdiretor_pedagogico',
            rows: [
              {
                studentId: 'alu-501',
                numero: 1,
                codigo: 'AL-501',
                nomeCompleto: 'Maria da Conceição',
                genero: 'F',
                t1: { mac: 8, nt: 8, npt: 8, mt: 8 },
                t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 8,
                observacao: 'Transita',
              },
            ],
          },
          { activeTrimestre: 'I' }
        );

        const stored = getStoredMiniPautas();
        assert.equal(stored.length, 1);
        assert.equal(stored[0].launchedByLeadership, true);
        assert.equal(stored[0].lastEditedByName, 'Dr. Carlos Mendes');
        assert.equal(stored[0].lastEditedByRole, 'subdiretor_pedagogico');

        // O professor titular da turma NÃO fica bloqueado após lançamento da Direcção
        const existing = getExistingMiniPautaRecord(schoolName, '5ª Classe', 'Turma B', 'Matemática');
        assert.ok(existing);
        assert.equal(
          isTeacherOwnerOfMiniPautaRecord(existing, 'prof_titular_999', 'Prof. António Silva'),
          true
        );

        // Consolidação da pauta da turma específica reflecte imediatamente a nota lançada pela Direcção
        const pauta = consolidateTurmaPauta('5ª Classe', 'Turma B', schoolName);
        assert.ok(pauta.disciplinas.includes('Matemática'));
        const studentRow = pauta.students.find((r) => r.nomeCompleto === 'Maria da Conceição');
        assert.ok(studentRow);
        assert.equal(studentRow.byDiscipline['Matemática']?.t1.mt, 8);
      } finally {
        restore();
      }
    });
  });
});
