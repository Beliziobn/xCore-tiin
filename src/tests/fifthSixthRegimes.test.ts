import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EDUCATION_LEVELS,
  MONODOCENCIA_ASSISTIDA_DISCIPLINAS,
  PRIMARIO_5_6_REGULAR_DISCIPLINAS,
  getDisciplinasFor5And6ByRegime,
  inferRegime56FromDiscipline,
  inferSchoolDefaultRegime56,
  normalizeRegimePedagogico,
} from '../data/educationStructure';
import { getCurricularSubjects } from '../utils/boletimGenerator';
import {
  buildMiniPautaCanonicalKey,
  getAssignedDisciplinasForTeacherTurma,
  getDisciplinasForClass,
} from '../utils/miniPautaStorage';
import { buildPautaFinalId } from '../services/pedagogicalSupabaseService';

describe('Separação 5.ª e 6.ª Classe — Ensino Regular vs Monodocência Assistida', () => {
  test('Matrizes curriculares oficiais são distintas (9 vs 7 disciplinas)', () => {
    assert.equal(PRIMARIO_5_6_REGULAR_DISCIPLINAS.length, 9);
    assert.equal(MONODOCENCIA_ASSISTIDA_DISCIPLINAS.length, 7);
    assert.ok(PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes('Ciências da Natureza'));
    assert.ok(PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes('História'));
    assert.ok(PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes('Geografia'));
    assert.ok(!PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes('Língua Francesa'));

    assert.ok(MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes('Ciências Integradas'));
    assert.ok(MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes('Cidadania e Desenvolvimento'));
    assert.ok(MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes('Língua Francesa'));
    assert.ok(MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes('Língua de Angola'));
    assert.ok(!MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes('História'));
  });

  test('EDUCATION_LEVELS mantém ambos os níveis disponíveis para 5.ª e 6.ª Classe', () => {
    const regular = EDUCATION_LEVELS.find((l) => l.id === 'primario_regular');
    const assistida = EDUCATION_LEVELS.find((l) => l.id === 'primario_monodocencia_assistida');
    assert.ok(regular);
    assert.ok(assistida);
    assert.ok(regular.options.some((o) => o.id === '5.ª Classe'));
    assert.ok(regular.options.some((o) => o.id === '6.ª Classe'));
    assert.ok(assistida.options.some((o) => o.id === '5.ª Classe'));
    assert.ok(assistida.options.some((o) => o.id === '6.ª Classe'));
  });

  test('Helpers centrais usam fallback consistente (REGIME_REGULAR) e respeitam regime explícito', () => {
    assert.equal(normalizeRegimePedagogico(undefined), 'REGIME_REGULAR');
    assert.equal(normalizeRegimePedagogico('monodocencia_coadjuvada'), 'MONODOCENCIA_ASSISTIDA');
    assert.equal(normalizeRegimePedagogico('MONODOCENCIA_ASSISTIDA'), 'MONODOCENCIA_ASSISTIDA');
    assert.equal(normalizeRegimePedagogico('REGIME_REGULAR'), 'REGIME_REGULAR');

    assert.deepEqual(getDisciplinasFor5And6ByRegime(undefined), [...PRIMARIO_5_6_REGULAR_DISCIPLINAS]);
    assert.deepEqual(getDisciplinasFor5And6ByRegime('REGIME_REGULAR'), [...PRIMARIO_5_6_REGULAR_DISCIPLINAS]);
    assert.deepEqual(getDisciplinasFor5And6ByRegime('MONODOCENCIA_ASSISTIDA'), [...MONODOCENCIA_ASSISTIDA_DISCIPLINAS]);
  });

  test('boletimGenerator e miniPautaStorage devolvem 9 (Regular) e 7 (Assistida) sem contradições', () => {
    for (const classe of ['5ª Classe', '6ª Classe']) {
      assert.equal(getDisciplinasForClass(classe).length, 9);
      assert.equal(getDisciplinasForClass(classe, 'REGIME_REGULAR').length, 9);
      assert.equal(getDisciplinasForClass(classe, 'MONODOCENCIA_ASSISTIDA').length, 7);

      assert.equal(getCurricularSubjects(classe).length, 9);
      assert.equal(getCurricularSubjects(classe, 'REGIME_REGULAR').length, 9);
      assert.equal(getCurricularSubjects(classe, 'MONODOCENCIA_ASSISTIDA').length, 7);
    }

    const regularAliases = getAssignedDisciplinasForTeacherTurma(
      'Língua Portuguesa, Matemática, Ciências da Natureza, História',
      undefined,
      '5ª Classe',
      'REGIME_REGULAR'
    );
    assert.deepEqual(regularAliases, [
      'Língua Portuguesa',
      'Matemática',
      'Ciências da Natureza',
      'História',
    ]);
  });

  test('DirectorClassesPage, PautaPdfExportModal, StudentProfilePage e InideMaterialsPanel separam ambos os regimes', () => {
    const root = process.cwd();
    const classesPage = fs.readFileSync(
      path.join(root, 'src/components/pages/director/DirectorClassesPage.tsx'),
      'utf8'
    );
    assert.ok(classesPage.includes("filterCycle === 'regular56'"));
    assert.ok(classesPage.includes("filterCycle === 'coadjuvada'"));
    assert.ok(classesPage.includes('Mudar regime'));

    const pautaModal = fs.readFileSync(
      path.join(root, 'src/components/modals/PautaPdfExportModal.tsx'),
      'utf8'
    );
    assert.ok(pautaModal.includes('Ensino Primário — 5.ª e 6.ª Classes (0–10 · Anexo I)'));
    assert.ok(!pautaModal.includes('optgroup label="Monodocência Coadjuvada / Assistida (5ª e 6ª Classe)'));
    assert.ok(pautaModal.includes('Regime Regular · 9 disc.'));
    assert.ok(pautaModal.includes('Monodocência Assistida · 7 disc.'));

    const stuProfile = fs.readFileSync(
      path.join(root, 'src/components/pages/StudentProfilePage.tsx'),
      'utf8'
    );
    assert.ok(!stuProfile.includes('const isCoadjuvada = /(^|\\s)(5|6)'));
    assert.ok(stuProfile.includes('resolveTurmaRegimePedagogico'));

    const inidePanel = fs.readFileSync(
      path.join(root, 'src/components/inide/InideMaterialsPanel.tsx'),
      'utf8'
    );
    assert.ok(inidePanel.includes('regimeFilter56'));
    assert.ok(inidePanel.includes('Regular (9)'));
    assert.ok(inidePanel.includes('Monodocência Assistida (7)'));

    const stuModal = fs.readFileSync(
      path.join(root, 'src/components/modals/StudentRegistrationModal.tsx'),
      'utf8'
    );
    assert.ok(stuModal.includes('selectedRegime56'));
    assert.ok(stuModal.includes('regimePedagogico'));

    const teacherPage = fs.readFileSync(
      path.join(root, 'src/components/pages/TeacherClassPage.tsx'),
      'utf8'
    );
    assert.ok(teacherPage.includes('inferAssignmentRegimeHint'));
    assert.ok(teacherPage.includes('activeRegimePedagogico'));

    const pautasPage = fs.readFileSync(
      path.join(root, 'src/components/pages/director/DirectorPautasPage.tsx'),
      'utf8'
    );
    assert.ok(pautasPage.includes('manualRegime56'));
    assert.ok(pautasPage.includes('inferRecordRegime56'));
    assert.ok(pautasPage.includes('regimePedagogico={activeRegimePedagogico}'));

    const launchModal = fs.readFileSync(
      path.join(root, 'src/components/modals/DirectorTurmaGradeLaunchModal.tsx'),
      'utf8'
    );
    assert.ok(launchModal.includes('activeRegimePedagogico'));
  });

  test('Turmas, ocupação, matrículas, mini-pautas e pauta final isolam Regular vs Monodocência Assistida sem conflitos', async () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;
    const mockLocalStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };
    const mockWindow = {
      localStorage: mockLocalStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
      CustomEvent: class CustomEvent {
        type: string;
        detail: any;
        constructor(type: string, init?: { detail?: any }) {
          this.type = type;
          this.detail = init?.detail;
        }
      },
    };
    (globalThis as any).localStorage = mockLocalStorage;
    (globalThis as any).window = mockWindow;
    if (typeof (globalThis as any).CustomEvent === 'undefined') {
      (globalThis as any).CustomEvent = mockWindow.CustomEvent;
    }

    try {
      const structure = await import('../services/schoolStructureService');
      const studentsSvc = await import('../utils/turmaStudentsService');
      const mpStorage = await import('../utils/miniPautaStorage');

      const schoolName = 'Escola Primária N.º 55 do Quêssua';
      const schoolId = 'school-55';

      // 1. IDs determinísticos distintos quando Monodocência Assistida, mantendo Regular intacto
      const regTurmaId = structure.buildDeterministicTurmaId({
        schoolId,
        schoolName,
        anoLectivo: '2026/2027',
        classe: '5ª Classe',
        designacao: 'A',
        turno: 'Manhã',
        regimePedagogico: 'REGIME_REGULAR',
      });
      const assistTurmaId = structure.buildDeterministicTurmaId({
        schoolId,
        schoolName,
        anoLectivo: '2026/2027',
        classe: '5ª Classe',
        designacao: 'A',
        turno: 'Manhã',
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
      });
      assert.notEqual(regTurmaId, assistTurmaId);
      assert.ok(!regTurmaId.includes('monodocencia-assistida'));
      assert.ok(assistTurmaId.includes('monodocencia-assistida'));

      // 2. Registar duas turmas "Turma A" na 5ª Classe em regimes distintos sem conflito de duplicação
      const pool: any[] = [
        {
          id: regTurmaId,
          schoolId,
          schoolName,
          anoLectivo: '2026/2027',
          modalidade: 'Ensino Primário',
          classe: '5ª Classe',
          designacao: 'A',
          turma: 'Turma A',
          turno: 'Manhã',
          salaId: 'sala-1',
          salaNome: 'Sala 01',
          capacidade: 35,
          teacherIds: ['prof-reg'],
          teacherNames: ['Prof. Regular'],
          disciplinas: [...PRIMARIO_5_6_REGULAR_DISCIPLINAS],
          regimePedagogico: 'REGIME_REGULAR',
          nivelEnsino: 'primario_regular',
          status: 'Ativa',
        },
      ];

      const dupAssist = structure.findDuplicateRealTurma({
        schoolId,
        schoolName,
        anoLectivo: '2026/2027',
        classe: '5ª Classe',
        designacao: 'A',
        turno: 'Manhã',
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
        turmasPool: pool,
      });
      assert.equal(dupAssist.hasConflict, false);

      const nextAssist = structure.getNextLogicalTurmaDesignacao({
        schoolId,
        schoolName,
        anoLectivo: '2026/2027',
        classe: '5ª Classe',
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
        turmasPool: pool,
      });
      assert.equal(nextAssist.nextDesignacao, 'A');
      assert.equal(nextAssist.isFirstTurma, true);

      pool.push({
        id: assistTurmaId,
        schoolId,
        schoolName,
        anoLectivo: '2026/2027',
        modalidade: 'Ensino Primário',
        classe: '5ª Classe',
        designacao: 'A',
        turma: 'Turma A',
        turno: 'Manhã',
        salaId: 'sala-2',
        salaNome: 'Sala 02',
        capacidade: 35,
        teacherIds: ['prof-assist'],
        teacherNames: ['Prof. Assistida'],
        disciplinas: [...MONODOCENCIA_ASSISTIDA_DISCIPLINAS],
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
        nivelEnsino: 'primario_monodocencia_assistida',
        status: 'Ativa',
      });

      store.set('sigre_real_turmas_v1', JSON.stringify(pool));

      // 3. Matricular 1 aluno no Regime Regular e 1 aluno em Monodocência Assistida (ambos na 5ª Classe Turma A)
      const adminStudents = [
        {
          id: 'stu-reg-1',
          code: 'ALU-501',
          name: 'Ana Regular',
          gender: 'F',
          classe: '5ª Classe',
          turma: 'Turma A',
          turmaId: regTurmaId,
          sala: 'Sala 01',
          turno: 'Manhã',
          regimePedagogico: 'REGIME_REGULAR',
          nivelEnsino: 'primario_regular',
          schoolId,
          schoolName,
          status: 'Matriculado',
        },
        {
          id: 'stu-assist-1',
          code: 'ALU-502',
          name: 'Bruno Assistido',
          gender: 'M',
          classe: '5ª Classe',
          turma: 'Turma A',
          turmaId: assistTurmaId,
          sala: 'Sala 02',
          turno: 'Manhã',
          regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
          nivelEnsino: 'primario_monodocencia_assistida',
          schoolId,
          schoolName,
          status: 'Matriculado',
        },
      ];
      store.set('ucore_admin_students', JSON.stringify(adminStudents));

      const occAssist = structure.getRealTurmasWithOccupancy({
        schoolId,
        schoolName,
        classe: '5ª Classe',
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
        turmasPool: pool,
        allStudents: adminStudents as any[],
      });
      assert.equal(occAssist.length, 1);
      assert.equal(occAssist[0].turma.id, assistTurmaId);
      assert.equal(occAssist[0].activeCount, 1);

      const occReg = structure.getRealTurmasWithOccupancy({
        schoolId,
        schoolName,
        classe: '5ª Classe',
        regimePedagogico: 'REGIME_REGULAR',
        turmasPool: pool,
        allStudents: adminStudents as any[],
      });
      assert.equal(occReg.length, 1);
      assert.equal(occReg[0].turma.id, regTurmaId);
      assert.equal(occReg[0].activeCount, 1);

      // 4. Roster de alunos para mini-pauta isola estritamente por regime
      const assistRoster = studentsSvc.getStudentsForTurma({
        schoolId,
        schoolName,
        gradeClass: '5ª Classe',
        turma: 'Turma A',
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
      });
      assert.deepEqual(
        assistRoster.students.map((s) => s.nomeCompleto),
        ['Bruno Assistido']
      );

      const regRoster = studentsSvc.getStudentsForTurma({
        schoolId,
        schoolName,
        gradeClass: '5ª Classe',
        turma: 'Turma A',
        regimePedagogico: 'REGIME_REGULAR',
      });
      assert.deepEqual(
        regRoster.students.map((s) => s.nomeCompleto),
        ['Ana Regular']
      );

      // 5. Guardar mini-pautas para ambos os regimes (inclusive mesma disciplina 'Língua Portuguesa')
      const mpRegId = mpStorage.buildCanonicalMiniPautaId(
        schoolName,
        '5ª Classe',
        'Turma A',
        'Língua Portuguesa',
        'REGIME_REGULAR'
      );
      const mpAssistPortId = mpStorage.buildCanonicalMiniPautaId(
        schoolName,
        '5ª Classe',
        'Turma A',
        'Língua Portuguesa',
        'MONODOCENCIA_ASSISTIDA'
      );
      const mpAssistFrId = mpStorage.buildCanonicalMiniPautaId(
        schoolName,
        '5ª Classe',
        'Turma A',
        'Língua Francesa',
        'MONODOCENCIA_ASSISTIDA'
      );
      assert.notEqual(mpRegId, mpAssistPortId);

      mpStorage.saveTeacherMiniPauta({
        id: mpRegId,
        schoolName,
        classe: '5ª Classe',
        turma: 'Turma A',
        sala: 'Sala 01',
        turno: 'Manhã',
        anoLectivo: '2026/2027',
        disciplina: 'Língua Portuguesa',
        teacherId: 'prof-reg',
        teacherName: 'Prof. Regular',
        regimeClasse: 'pluridocente',
        regimePedagogico: 'REGIME_REGULAR',
        trimestresSubmetidos: ['I'],
        status: 'submetida',
        updatedAt: new Date().toISOString(),
        rows: [
          {
            studentId: 'stu-reg-1',
            numero: 1,
            codigo: 'ALU-501',
            nomeCompleto: 'Ana Regular',
            genero: 'F',
            t1: { mac: 7, npt: 7, mt: 7 },
            t2: { mac: 0, npt: 0, mt: 0 },
            t3: { mac: 0, npt: 0, mt: 0 },
            mfd: 7,
            observacao: 'Transita',
          },
        ],
      });

      mpStorage.saveTeacherMiniPauta({
        id: mpAssistPortId,
        schoolName,
        classe: '5ª Classe',
        turma: 'Turma A',
        sala: 'Sala 02',
        turno: 'Manhã',
        anoLectivo: '2026/2027',
        disciplina: 'Língua Portuguesa',
        teacherId: 'prof-assist',
        teacherName: 'Prof. Assistida',
        regimeClasse: 'monodocencia_coadjuvada',
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
        trimestresSubmetidos: ['I'],
        status: 'submetida',
        updatedAt: new Date().toISOString(),
        rows: [
          {
            studentId: 'stu-assist-1',
            numero: 1,
            codigo: 'ALU-502',
            nomeCompleto: 'Bruno Assistido',
            genero: 'M',
            t1: { mac: 8, npt: 8, mt: 8 },
            t2: { mac: 0, npt: 0, mt: 0 },
            t3: { mac: 0, npt: 0, mt: 0 },
            mfd: 8,
            observacao: 'Transita',
          },
        ],
      });

      mpStorage.saveTeacherMiniPauta({
        id: mpAssistFrId,
        schoolName,
        classe: '5ª Classe',
        turma: 'Turma A',
        sala: 'Sala 02',
        turno: 'Manhã',
        anoLectivo: '2026/2027',
        disciplina: 'Língua Francesa',
        teacherId: 'prof-assist',
        teacherName: 'Prof. Assistida',
        regimeClasse: 'monodocencia_coadjuvada',
        regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
        trimestresSubmetidos: ['I'],
        status: 'submetida',
        updatedAt: new Date().toISOString(),
        rows: [
          {
            studentId: 'stu-assist-1',
            numero: 1,
            codigo: 'ALU-502',
            nomeCompleto: 'Bruno Assistido',
            genero: 'M',
            t1: { mac: 9, npt: 9, mt: 9 },
            t2: { mac: 0, npt: 0, mt: 0 },
            t3: { mac: 0, npt: 0, mt: 0 },
            mfd: 9,
            observacao: 'Transita',
          },
        ],
      });

      const foundRegMp = mpStorage.getExistingMiniPautaRecord(
        schoolName,
        '5ª Classe',
        'Turma A',
        'Língua Portuguesa',
        'REGIME_REGULAR'
      );
      const foundAssistMp = mpStorage.getExistingMiniPautaRecord(
        schoolName,
        '5ª Classe',
        'Turma A',
        'Língua Portuguesa',
        'MONODOCENCIA_ASSISTIDA'
      );
      assert.equal(foundRegMp?.id, mpRegId);
      assert.equal(foundAssistMp?.id, mpAssistPortId);
      assert.equal(foundRegMp?.rows[0]?.nomeCompleto, 'Ana Regular');
      assert.equal(foundAssistMp?.rows[0]?.nomeCompleto, 'Bruno Assistido');

      // 6. Pauta Final consolidada reflete 7 disciplinas + aluno Bruno em Monodocência Assistida e 9 disciplinas + Ana no Regular
      const pautaAssist = mpStorage.consolidateTurmaPauta(
        '5ª Classe',
        'Turma A',
        schoolName,
        undefined,
        schoolId,
        'MONODOCENCIA_ASSISTIDA'
      );
      assert.equal(pautaAssist.regimeClasse, 'monodocencia_coadjuvada');
      assert.equal(pautaAssist.disciplinas.length, 7);
      assert.ok(pautaAssist.disciplinas.includes('Língua Francesa'));
      assert.ok(pautaAssist.disciplinas.includes('Língua de Angola'));
      assert.equal(pautaAssist.students.length, 1);
      assert.equal(pautaAssist.students[0].nomeCompleto, 'Bruno Assistido');
      assert.equal(pautaAssist.students[0].byDiscipline['Língua Portuguesa']?.t1?.mt, 8);
      assert.equal(pautaAssist.students[0].byDiscipline['Língua Francesa']?.t1?.mt, 9);

      const pautaReg = mpStorage.consolidateTurmaPauta(
        '5ª Classe',
        'Turma A',
        schoolName,
        undefined,
        schoolId,
        'REGIME_REGULAR'
      );
      assert.equal(pautaReg.regimeClasse, 'pluridocente');
      assert.equal(pautaReg.disciplinas.length, 9);
      assert.ok(pautaReg.disciplinas.includes('História'));
      assert.equal(pautaReg.students.length, 1);
      assert.equal(pautaReg.students[0].nomeCompleto, 'Ana Regular');
      assert.equal(pautaReg.students[0].byDiscipline['Língua Portuguesa']?.t1?.mt, 7);
    } finally {
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).window = prevWindow;
    }
  });

  test('Infere regime a partir de disciplinas exclusivas e configuração da escola', () => {
    assert.equal(inferRegime56FromDiscipline('Ciências Integradas'), 'MONODOCENCIA_ASSISTIDA');
    assert.equal(inferRegime56FromDiscipline('Cidadania e Desenvolvimento'), 'MONODOCENCIA_ASSISTIDA');
    assert.equal(inferRegime56FromDiscipline('Língua Francesa'), 'MONODOCENCIA_ASSISTIDA');
    assert.equal(inferRegime56FromDiscipline('Língua de Angola'), 'MONODOCENCIA_ASSISTIDA');
    assert.equal(inferRegime56FromDiscipline('Educação Física e Artística'), 'MONODOCENCIA_ASSISTIDA');

    assert.equal(inferRegime56FromDiscipline('Ciências da Natureza'), 'REGIME_REGULAR');
    assert.equal(inferRegime56FromDiscipline('História'), 'REGIME_REGULAR');
    assert.equal(inferRegime56FromDiscipline('Geografia'), 'REGIME_REGULAR');
    assert.equal(inferRegime56FromDiscipline('Língua Portuguesa'), undefined);
    assert.equal(inferRegime56FromDiscipline('Matemática'), undefined);

    assert.equal(
      inferSchoolDefaultRegime56(
        { niveisEnsino: ['primario_monodocencia_assistida'] },
        '5ª Classe'
      ),
      'MONODOCENCIA_ASSISTIDA'
    );
    assert.equal(
      inferSchoolDefaultRegime56(
        {
          niveisEnsino: ['primario_regular', 'primario_monodocencia_assistida'],
          classesPorNivel: {
            primario_regular: ['1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe'],
            primario_monodocencia_assistida: ['5ª Classe', '6ª Classe'],
          },
        },
        '5ª Classe'
      ),
      'MONODOCENCIA_ASSISTIDA'
    );
    assert.equal(
      inferSchoolDefaultRegime56(
        {
          niveisEnsino: ['primario_regular', 'primario_monodocencia_assistida'],
          classesPorNivel: {
            primario_regular: ['5ª Classe', '6ª Classe'],
            primario_monodocencia_assistida: ['5ª Classe', '6ª Classe'],
          },
        },
        '5ª Classe'
      ),
      undefined
    );
  });

  test('buildPautaFinalId e buildMiniPautaCanonicalKey isolam Monodocência Assistida', () => {
    const idReg = buildPautaFinalId('Escola Teste', '5ª Classe', 'Turma A', '2026/2027', 'REGIME_REGULAR');
    const idAssist = buildPautaFinalId(
      'Escola Teste',
      '5ª Classe',
      'Turma A',
      '2026/2027',
      'MONODOCENCIA_ASSISTIDA'
    );
    assert.notEqual(idReg, idAssist);
    assert.ok(idAssist.endsWith('-monodocencia-assistida'));

    const legacyAssistKey = buildMiniPautaCanonicalKey({
      schoolName: 'Escola Teste',
      classe: '5ª Classe',
      turma: 'Turma A',
      disciplina: 'Ciências Integradas',
    });
    const explicitAssistKey = buildMiniPautaCanonicalKey({
      schoolName: 'Escola Teste',
      classe: '5ª Classe',
      turma: 'Turma A',
      disciplina: 'Ciências Integradas',
      regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
    });
    assert.equal(legacyAssistKey, explicitAssistKey);
    assert.ok(legacyAssistKey.endsWith('::monodocencia_assistida'));
  });
});

