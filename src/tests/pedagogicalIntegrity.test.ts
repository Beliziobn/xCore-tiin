import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  getGradingScaleForClass,
  getDisciplinasForClass,
  getAssignedDisciplinasForTeacherTurma,
  calculateTrimesterAverage,
  normalizeGradeForClassScale,
  calcMT,
  buildCanonicalMiniPautaId,
  buildMiniPautaCanonicalKey,
  parseMiniPautaTimestamp,
  saveTeacherMiniPauta,
  getStoredMiniPautas,
  isTeacherOwnerOfMiniPautaRecord,
  clampScoreForClass,
  numericToQualitativeLabel,
  qualitativeLabelToNumeric,
  consolidateTurmaPauta,
  roundOfficialUnit,
  calcMACFromEvaluations,
  calcOfficialMT3ExamClass,
  calcOfficialMFD,
  calcOfficialMFED,
  calcOfficialMEC,
  calcOfficialMFDCombined,
  applySpecialExamOverride,
  getOfficialQualitativeLabel,
  getMaxUnjustifiedAbsencesPerTrimester,
  evaluateStudentDecretoOutcome,
  isArt35NegativeMention,
  getOfficialReportMetadata,
  getSpecialEvaluationAccommodations,
} from '../utils/miniPautaStorage';
import { getStudentsForTurma, normalizeClasseName, normalizeTurmaName } from '../utils/turmaStudentsService';
import { addEntityTombstone } from '../utils/firestoreSync';
import { getCurricularSubjects } from '../utils/boletimGenerator';
import { computeDocumentVerificationDigest } from '../components/boletim/BoletimOfficialAssets';
import { encodePasswordVerifier, verifyPassword } from '../utils/passwordService';
import { directorClassesData } from '../data/directorData';
import { initialTeacherData } from '../data/teacherData';
import {
  normalizeTeacherRegistrationRecord,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
  resolveLatestAssignedTurmas,
  isSameCanonicalTeacher,
  stripTeacherIdPrefix,
} from '../utils/teacherStorage';
import {
  resolveSchoolDirectorName,
  resolveSchoolSubdirectorPedagogicoName,
  resolveSchoolLeadership,
} from '../utils/authApprovalStorage';

describe('Integridade Pedagógica MED Angola (Escalas, Disciplinas, Fórmulas e Pautas)', () => {
  describe('Escalas de Avaliação Oficiais por Classe/Etapa/Módulo', () => {
    test('Iniciação e 1ª Classe usam escala qualitativa + quantitativa 0–10', () => {
      for (const classe of [
        'Iniciação',
        'Classe de Iniciação',
        '1ª Classe',
      ]) {
        const scale = getGradingScaleForClass(classe);
        assert.equal(scale.type, 'qualitativo', `Esperado qualitativo para ${classe}`);
        assert.equal(scale.maxNumeric, 10);
        assert.equal(scale.passingScore, 5);
      }
    });

    test('2ª Classe usa escala quantitativa de 0 a 10 valores (não qualitativa, positiva >= 5)', () => {
      for (const classe of ['2ª Classe', '2.ª Classe', '2a Classe', '2 Classe']) {
        const scale = getGradingScaleForClass(classe);
        assert.equal(scale.type, 'escala_0_10', `Esperado escala_0_10 para ${classe}`);
        assert.equal(scale.scaleType, 'escala_0_10', `Esperado scaleType escala_0_10 para ${classe}`);
        assert.equal(scale.min, 0);
        assert.equal(scale.max, 10);
        assert.equal(scale.maxNumeric, 10);
        assert.equal(scale.passingScore, 5);
      }
    });

    test('3ª a 6ª Classe, PRAEER (1ª–3ª Etapa) e Módulos 1–3 usam escala quantitativa 0 a 10 (positiva >= 5)', () => {
      for (const classe of [
        '3ª Classe',
        '4ª Classe',
        '5ª Classe',
        '6ª Classe',
        'PRAEER 1ª Etapa',
        'PRAEER 2ª Etapa',
        'PRAEER 3ª Etapa',
        'Módulo 1',
        'Módulo 2',
        'Módulo 3',
      ]) {
        const scale = getGradingScaleForClass(classe);
        assert.equal(scale.type, 'escala_0_10', `Esperado escala_0_10 para ${classe}`);
        assert.equal(scale.maxNumeric, 10);
        assert.equal(scale.passingScore, 5);
      }
    });

    test('7ª a 13ª Classe (I e II Ciclo) e EJA Secundário usam escala 0 a 20 (positiva >= 10)', () => {
      for (const classe of [
        '7ª Classe',
        '8ª Classe',
        '9ª Classe',
        '10ª Classe',
        '11ª Classe',
        '12ª Classe',
        '13ª Classe',
        'I.º Ano do EJA',
        'II.º Ano do EJA',
      ]) {
        const scale = getGradingScaleForClass(classe);
        assert.equal(scale.type, 'escala_0_20', `Esperado escala_0_20 para ${classe}`);
        assert.equal(scale.maxNumeric, 20);
        assert.equal(scale.passingScore, 10);
      }
    });
  });

  describe('Grelha Curricular Oficial MED / INIDE Angola por Classe, Etapa e Módulo', () => {
    test('Classe de Iniciação retorna as 6 áreas curriculares oficiais do MED Angola', () => {
      const expectedIniciacao = [
        'Comunicação Linguística',
        'Representação Matemática',
        'Meio Físico e Social',
        'Expressão Manual e Plástica',
        'Expressão Musical',
        'Expressão Motora',
      ];
      assert.deepEqual(getDisciplinasForClass('Iniciação'), expectedIniciacao);
      assert.deepEqual(
        getCurricularSubjects('Iniciação').map((s) => s.nome),
        expectedIniciacao
      );
    });

    test('1ª a 4ª Classe e PRAEER Etapa 1 e 2 retornam as 6 disciplinas oficiais do Ensino Primário (1.º e 2.º Ciclos)', () => {
      const expectedPrimario14 = [
        'Língua Portuguesa',
        'Matemática',
        'Estudo do Meio',
        'Educação Manual e Plástica',
        'Educação Musical',
        'Educação Física',
      ];
      for (const classe of ['1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe', 'PRAEER Etapa 1', 'PRAEER Etapa 2']) {
        assert.deepEqual(getDisciplinasForClass(classe), expectedPrimario14, `Disciplinas incorretas para ${classe}`);
        assert.deepEqual(
          getCurricularSubjects(classe).map((s) => s.nome),
          expectedPrimario14,
          `Boletim incorreto para ${classe}`
        );
      }
    });

    test('5ª e 6ª Classe (Monodocência Assistida / Coadjuvada) retornam as 7 disciplinas oficiais na ordem canónica 1–7', () => {
      const expectedCoadjuvada56 = [
        'Língua Portuguesa',
        'Ciências Integradas',
        'Matemática',
        'Cidadania e Desenvolvimento',
        'Educação Física e Artística',
        'Língua Francesa',
        'Língua de Angola',
      ];
      for (const classe of ['5ª Classe', '6ª Classe']) {
        assert.deepEqual(
          getDisciplinasForClass(classe, 'MONODOCENCIA_ASSISTIDA'),
          expectedCoadjuvada56,
          `Disciplinas incorretas para ${classe}`
        );
        assert.deepEqual(
          getCurricularSubjects(classe, 'MONODOCENCIA_ASSISTIDA').map((s) => s.nome),
          expectedCoadjuvada56,
          `Boletim/Certificado incorreto para ${classe}`
        );
      }

      const resolvedAliases = getAssignedDisciplinasForTeacherTurma(
        'Língua Portuguesa, Ciência Integrada, Matemática, Ciência e Desenvolvimento, Ed. Física e Artística, Francês, Língua Nacional',
        undefined,
        '5ª Classe',
        'MONODOCENCIA_ASSISTIDA'
      );
      assert.deepEqual(resolvedAliases, expectedCoadjuvada56);
    });

    test('5ª e 6ª Classe diferenciam rigorosamente REGIME_REGULAR (9 disciplinas) vs MONODOCENCIA_ASSISTIDA (7 disciplinas)', () => {
      const expectedRegular56 = [
        'Língua Portuguesa',
        'Matemática',
        'Ciências da Natureza',
        'História',
        'Geografia',
        'Educação Moral e Cívica',
        'Educação Manual e Plástica',
        'Educação Musical',
        'Educação Física',
      ];
      const expectedAssistida56 = [
        'Língua Portuguesa',
        'Ciências Integradas',
        'Matemática',
        'Cidadania e Desenvolvimento',
        'Educação Física e Artística',
        'Língua Francesa',
        'Língua de Angola',
      ];

      for (const classe of ['5ª Classe', '6ª Classe']) {
        assert.deepEqual(getDisciplinasForClass(classe, 'REGIME_REGULAR'), expectedRegular56);
        assert.equal(getDisciplinasForClass(classe, 'REGIME_REGULAR').length, 9);
        assert.deepEqual(
          getCurricularSubjects(classe, 'REGIME_REGULAR').map((s) => s.nome),
          expectedRegular56
        );
        assert.deepEqual(getDisciplinasForClass(classe, 'MONODOCENCIA_ASSISTIDA'), expectedAssistida56);
        assert.equal(getDisciplinasForClass(classe, 'MONODOCENCIA_ASSISTIDA').length, 7);
        assert.deepEqual(
          getCurricularSubjects(classe, 'MONODOCENCIA_ASSISTIDA').map((s) => s.nome),
          expectedAssistida56
        );
      }
    });

    test('PRAEER Etapa 3 mantém a sua grelha oficial preservada', () => {
      const expectedPraeer3 = [
        'Língua Portuguesa',
        'Matemática',
        'Ciências da Natureza',
        'História',
        'Geografia',
        'Educação Moral e Cívica',
        'Educação Manual e Plástica',
        'Educação Musical',
        'Educação Física',
      ];
      assert.deepEqual(getDisciplinasForClass('PRAEER Etapa 3'), expectedPraeer3);
      assert.deepEqual(
        getCurricularSubjects('PRAEER Etapa 3').map((s) => s.nome),
        expectedPraeer3
      );
    });

    test('7ª, 8ª e 9ª Classe retornam as 12 disciplinas oficiais do I.º Ciclo do Ensino Secundário Geral', () => {
      const expectedSecundario79 = [
        'Língua Portuguesa',
        'Língua Estrangeira (Inglês)',
        'Matemática',
        'Biologia',
        'Física',
        'Química',
        'História',
        'Geografia',
        'Educação Moral e Cívica',
        'Educação Visual e Plástica (EVP)',
        'Educação Laboral',
        'Educação Física',
      ];
      for (const classe of ['7ª Classe', '8ª Classe', '9ª Classe']) {
        assert.deepEqual(getDisciplinasForClass(classe), expectedSecundario79, `Disciplinas incorretas para ${classe}`);
        assert.deepEqual(
          getCurricularSubjects(classe).map((s) => s.nome),
          expectedSecundario79,
          `Boletim incorreto para ${classe}`
        );
      }
    });

    test('10ª, 11ª, 12ª e 13ª Classe retornam disciplinas oficiais do II Ciclo em miniPautaStorage e boletimGenerator', () => {
      const expectedSecundario1013 = [
        'Língua Portuguesa',
        'Língua Estrangeira (Inglês)',
        'Matemática',
        'Física',
        'Química',
        'Biologia',
        'Informática',
        'Filosofia',
        'Educação Física',
      ];
      for (const classe of ['10ª Classe', '11ª Classe', '12ª Classe', '13ª Classe']) {
        const disciplinas = getDisciplinasForClass(classe);
        assert.deepEqual(disciplinas, expectedSecundario1013, `Disciplinas incorretas para ${classe}`);
        assert.ok(!disciplinas.includes('Estudo do Meio'), `${classe} NÃO pode incluir Estudo do Meio`);
        const subjectNames = getCurricularSubjects(classe).map((s) => s.nome);
        assert.deepEqual(subjectNames, expectedSecundario1013, `Boletim incorreto para ${classe}`);
      }
    });

    test('Módulo 1, Módulo 2 e Módulo 3 (EJA / PAA) retornam as disciplinas nucleares oficiais do MED Angola', () => {
      for (const mod of ['Módulo 1', 'Módulo 2']) {
        assert.deepEqual(getDisciplinasForClass(mod), [
          'Língua Portuguesa',
          'Matemática',
          'Estudo do Meio',
          'Educação Moral e Cívica',
        ]);
      }
      assert.deepEqual(getDisciplinasForClass('Módulo 3'), [
        'Língua Portuguesa',
        'Matemática',
        'Ciências da Natureza',
        'História',
        'Geografia',
        'Educação Moral e Cívica',
      ]);
    });
  });

  describe('Preservação de Notas Negativas e Fórmula Oficial MED (MAC + NT) / 2', () => {
    test('normalizeGradeForClassScale NUNCA duplica notas negativas (1 a 9) na escala 0–20 e arredonda às unidades (Art. 16.º, n.º 2)', () => {
      assert.equal(normalizeGradeForClassScale(6, 20), 6);
      assert.equal(normalizeGradeForClassScale(7.5, 20), 8);
      assert.equal(normalizeGradeForClassScale(9, 20), 9);
      assert.equal(normalizeGradeForClassScale(10, 20), 10);
      assert.equal(normalizeGradeForClassScale(16.5, 20), 17);
      assert.equal(normalizeGradeForClassScale(24, 20), 20);
      assert.equal(normalizeGradeForClassScale(-2, 20), 0);
    });

    test('normalizeGradeForClassScale converte/limita correctamente para escala 0–10 com arredondamento às unidades', () => {
      assert.equal(normalizeGradeForClassScale(4.5, 10), 5);
      assert.equal(normalizeGradeForClassScale(8, 10), 8);
      assert.equal(normalizeGradeForClassScale(14, 10), 7);
      assert.equal(normalizeGradeForClassScale(20, 10), 10);
    });

    test('calculateTrimesterAverage coincide exactamente com calcMT = (MAC + NPT) / 2 arredondado às unidades', () => {
      assert.equal(calculateTrimesterAverage(12, 18), 15);
      assert.equal(calculateTrimesterAverage(6, 8), 7);
      assert.equal(calculateTrimesterAverage(7, 9), calcMT(7, 9));
      assert.equal(calculateTrimesterAverage(10, 13), calcMT(10, 13));
      assert.equal(calculateTrimesterAverage(10, 13), 12);
    });
  });

  describe('Autenticidade Documental, Catálogo Completo de Classes e Segurança Criptográfica', () => {
    test('directorClassesData inclui Iniciação, 1ª a 9ª Classe e 10ª a 12ª Classe', () => {
      const names = directorClassesData.map((c) => c.name);
      for (const expected of [
        'Iniciação',
        '1ª Classe',
        '6ª Classe',
        '7ª Classe',
        '9ª Classe',
        '10ª Classe',
        '11ª Classe',
        '12ª Classe',
      ]) {
        assert.ok(names.includes(expected), `Catálogo de classes deve incluir ${expected}`);
      }
    });

    test('computeDocumentVerificationDigest gera código dinâmico único por aluno e escola', () => {
      const hashA = computeDocumentVerificationDigest('MAT-2026-001|Escola A|Aluno 1');
      const hashB = computeDocumentVerificationDigest('MAT-2026-002|Escola A|Aluno 2');
      assert.notEqual(hashA, hashB);
      assert.equal(hashA, computeDocumentVerificationDigest('MAT-2026-001|Escola A|Aluno 1'));
      assert.ok(!hashA.includes('9F8A-4B2C-E71D-883A-UCORE-AO'));
    });

    test('encodePasswordVerifier gera hash v3 de 256 bits com 4096 rondas e valida com sucesso', () => {
      const testEmail = 'docente.teste@quessua.edu.ao';
      const verifier = encodePasswordVerifier(testEmail, 'Quessua@2026');
      assert.ok(verifier.startsWith('v3_'), 'Deve usar prefixo v3_');
      assert.equal(verifyPassword(testEmail, 'Quessua@2026', verifier), true);
      assert.equal(verifyPassword(testEmail, 'SenhaErrada@2026', verifier), false);
    });
  });

  describe('Atribuição e Sincronização de Turmas pelo Diretor sem padrão 4ª Classe', () => {
    test('initialTeacherData inicia com Sem turma atribuída e nunca com 4ª Classe ou Turma A', () => {
      assert.equal(initialTeacherData.classe, 'Sem turma atribuída');
      assert.equal(initialTeacherData.turma, '---');
      assert.equal(initialTeacherData.sala, 'A definir');
    });

    test('stripTeacherIdPrefix e isSameCanonicalTeacher unificam usr_, app-professor-, prof- e ID puro', () => {
      assert.equal(stripTeacherIdPrefix('usr_1795606393470'), '1795606393470');
      assert.equal(stripTeacherIdPrefix('app-professor-1795606393470'), '1795606393470');
      assert.equal(stripTeacherIdPrefix('prof-1795606393470'), '1795606393470');
      assert.equal(stripTeacherIdPrefix('1795606393470'), '1795606393470');

      assert.equal(
        isSameCanonicalTeacher(
          { id: 'usr_1795606393470', name: 'Carlos Mateus' },
          { id: '1795606393470', nomeCompleto: 'Carlos Mateus' }
        ),
        true
      );
      assert.equal(
        isSameCanonicalTeacher(
          { id: 'app-professor-1795606393470', name: 'Carlos Mateus' },
          { id: 'prof-1795606393470', nomeCompleto: 'Carlos Mateus' }
        ),
        true
      );
    });

    test('normalizeTeacherRegistrationRecord preserva turmas atribuídas pelo Diretor mesmo quando há registrationData antigo com assignedTurmas vazio', () => {
      const staleRegistrationData = {
        id: '1795606393470',
        nomeCompleto: 'Prof. Domingos Kiala',
        nomeEscola: 'Escola Primária n.º 55 do Quêssua',
        assignedTurmas: [],
        _clearAssignments: true,
        _assignmentsUpdatedAt: 1000,
      };

      const directorAssignedPayload = {
        id: 'usr_1795606393470',
        name: 'Prof. Domingos Kiala',
        schoolName: 'Escola Primária n.º 55 do Quêssua',
        gradeClass: '2ª Classe',
        turma: 'Turma B',
        room: 'Sala 04',
        shift: 'Tarde' as const,
        assignedTurmas: [
          {
            id: 'asg-1',
            gradeClass: '2ª Classe',
            turma: 'Turma B',
            room: 'Sala 04',
            shift: 'Tarde' as const,
            subject: 'Regente (Todas as Disciplinas)',
            isClassRegent: true,
          },
        ],
        _clearAssignments: false,
        _assignmentsUpdatedAt: 5000,
        registrationData: staleRegistrationData,
      };

      const normalized = normalizeTeacherRegistrationRecord(directorAssignedPayload);
      assert.equal(normalized.assignedTurmas?.length, 1);
      assert.equal(normalized.assignedTurmas?.[0].gradeClass, '2ª Classe');
      assert.equal(normalized.assignedTurmas?.[0].turma, 'Turma B');
      assert.equal(normalized.assignedTurmas?.[0].room, 'Sala 04');
      assert.equal(normalized.primaryGradeClass, '2ª Classe');
      assert.equal(normalized.primaryTurma, 'Turma B');
      assert.equal(normalized._clearAssignments, false);
      assert.equal('registrationData' in (normalized as any), false);

      const effective = getEffectiveTeacherAssignments(directorAssignedPayload);
      assert.equal(effective.length, 1);
      assert.equal(effective[0].gradeClass, '2ª Classe');
      assert.equal(effective[0].turma, 'Turma B');
    });

    test('resolveLatestAssignedTurmas NUNCA reverte uma turma atribuída quando chega um registo sem turma apenas com _updatedAt recente', () => {
      const assignedRecord = {
        id: '1795606393470',
        name: 'Prof. Domingos Kiala',
        assignedTurmas: [
          {
            id: 'asg-3a',
            gradeClass: '3ª Classe',
            turma: 'Turma A',
            room: 'Sala 02',
            shift: 'Manhã' as const,
            subject: 'Regente (Todas as Disciplinas)',
            isClassRegent: true,
          },
        ],
        _clearAssignments: false,
        _assignmentsUpdatedAt: 1700000005000,
        _updatedAt: 1700000005000,
      };

      const backgroundUnassignedRecordWithNewerGenericUpdatedAt = {
        id: '1795606393470',
        name: 'Prof. Domingos Kiala',
        assignedTurmas: [],
        _clearAssignments: true,
        _updatedAt: 1700000099000, // Newer generic _updatedAt, but NO _assignmentsUpdatedAt!
      };

      assert.equal(getTeacherAssignmentTimestamp(assignedRecord), 1700000005000);
      assert.equal(getTeacherAssignmentTimestamp(backgroundUnassignedRecordWithNewerGenericUpdatedAt), 0);

      const resolved1 = resolveLatestAssignedTurmas(
        assignedRecord,
        backgroundUnassignedRecordWithNewerGenericUpdatedAt
      );
      assert.equal(resolved1.assignedTurmas.length, 1);
      assert.equal(resolved1.assignedTurmas[0].gradeClass, '3ª Classe');
      assert.equal(resolved1._clearAssignments, false);
      assert.equal(resolved1._assignmentsUpdatedAt, 1700000005000);

      const resolved2 = resolveLatestAssignedTurmas(
        backgroundUnassignedRecordWithNewerGenericUpdatedAt,
        assignedRecord
      );
      assert.equal(resolved2.assignedTurmas.length, 1);
      assert.equal(resolved2.assignedTurmas[0].gradeClass, '3ª Classe');
      assert.equal(resolved2._clearAssignments, false);

      // However, when the Director explicitly clears the assignment with a newer _assignmentsUpdatedAt, it MUST clear:
      const explicitDirectorClear = {
        id: '1795606393470',
        name: 'Prof. Domingos Kiala',
        assignedTurmas: [],
        _clearAssignments: true,
        _assignmentsUpdatedAt: 1700000200000,
        _updatedAt: 1700000200000,
      };
      const resolvedClear = resolveLatestAssignedTurmas(assignedRecord, explicitDirectorClear);
      assert.equal(resolvedClear.assignedTurmas.length, 0);
      assert.equal(resolvedClear._clearAssignments, true);
      assert.equal(resolvedClear._assignmentsUpdatedAt, 1700000200000);
    });
  });

  describe('Lançamento de Notas (Mini-Pauta), Escala Qualitativa e Sincronização Canónica', () => {
    test('buildCanonicalMiniPautaId e parseMiniPautaTimestamp normalizam IDs e datas ISO/pt-AO', () => {
      const idA = buildCanonicalMiniPautaId(
        'Escola Primária n.º 55 do Quêssua',
        '4ª Classe',
        'Turma A',
        'Língua Portuguesa'
      );
      const idB = buildCanonicalMiniPautaId(
        'Escola Primaria n.o 55 do Quessua',
        '4ª Classe',
        'A',
        'Lingua Portuguesa'
      );
      assert.ok(idA.startsWith('mp-'));
      assert.equal(idA, idB);

      const canonicalKey = buildMiniPautaCanonicalKey({
        schoolName: 'Escola Primária n.º 55 do Quêssua',
        classe: '4ª Classe',
        turma: 'A',
        disciplina: 'Matemática',
      });
      assert.equal(canonicalKey, 'escola-primaria-n-55-do-quessua::4-classe::turma-a::matematica');

      const placeholderKey = buildMiniPautaCanonicalKey({
        schoolName: 'Escola Primária do Quêssua',
        classe: '4ª Classe',
        turma: 'A',
        disciplina: 'Matemática',
      });
      assert.equal(placeholderKey, '::4-classe::turma-a::matematica');

      assert.equal(parseMiniPautaTimestamp({ _updatedAt: 1700000000123 }), 1700000000123);
      assert.ok(parseMiniPautaTimestamp({ updatedAt: '2026-12-04T13:31:52.000Z' }) > 0);
      assert.ok(parseMiniPautaTimestamp({ updatedAt: '04/12/2026, 13:31:52' }) > 0);
      assert.equal(parseMiniPautaTimestamp({ updatedAt: 'invalido' }), 0);
    });

    test('saveTeacherMiniPauta preserva notas entre Iº, IIº e IIIº trimestres e grava timestamps ISO + _updatedAt', () => {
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

      try {
        saveTeacherMiniPauta(
          {
            id: 'tmp-old',
            teacherId: 'usr_9988',
            teacherName: 'Prof. Ana Bento',
            schoolName: 'Escola Primária n.º 55 do Quêssua',
            classe: '4ª Classe',
            turma: 'Turma A',
            sala: 'Sala 01',
            turno: 'Manhã',
            anoLectivo: '2026',
            regimeClasse: 'monodocente',
            disciplina: 'Matemática',
            trimestresSubmetidos: ['I'],
            status: 'submetida',
            updatedAt: '',
            rows: [
              {
                studentId: 'std-1',
                numero: 1,
                codigo: 'AL-001',
                nomeCompleto: 'João Manuel',
                genero: 'M',
                t1: { mac: 7, nt: 9, npt: 9, mt: 8 },
                t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 8,
                observacao: 'Transita',
              },
            ],
          },
          { activeTrimestre: 'I' }
        );

        saveTeacherMiniPauta(
          {
            id: 'tmp-other-id',
            teacherId: '9988',
            teacherName: 'Prof. Ana Bento',
            schoolName: 'Escola Primária n.º 55 do Quêssua',
            classe: '4ª Classe',
            turma: 'Turma A',
            sala: 'Sala 01',
            turno: 'Manhã',
            anoLectivo: '2026',
            regimeClasse: 'monodocente',
            disciplina: 'Matemática',
            trimestresSubmetidos: ['II'],
            status: 'submetida',
            updatedAt: '',
            rows: [
              {
                studentId: 'std-1',
                numero: 1,
                codigo: 'AL-001',
                nomeCompleto: 'João Manuel',
                genero: 'M',
                t1: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t2: { mac: 6, nt: 8, npt: 8, mt: 7 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 7,
                observacao: 'Transita',
              },
            ],
          },
          { activeTrimestre: 'II' }
        );

        const stored = getStoredMiniPautas();
        assert.equal(stored.length, 1);
        assert.deepEqual(stored[0].trimestresSubmetidos, ['I', 'II']);
        assert.equal(stored[0].rows[0].t1.mt, 8);
        assert.equal(stored[0].rows[0].t2.mt, 7);
        assert.equal(stored[0].rows[0].mfd, 8); // (8 + 7) / 2 = 7.5 -> 8 (Art. 16.º, n.º 2)
        assert.ok(typeof stored[0]._updatedAt === 'number' && stored[0]._updatedAt > 0);
        assert.ok(!Number.isNaN(Date.parse(stored[0].updatedAt)));
      } finally {
        (globalThis as any).window = prevWindow;
        (globalThis as any).localStorage = prevStorage;
      }
    });

    test('Escala qualitativa Anexo I (1..10) preserva Excelente / Bom / Suficiente / Insuficiente sem saturação', () => {
      const labels = ['Excelente', 'Bom', 'Suficiente', 'Insuficiente'] as const;
      for (const label of labels) {
        const numeric = qualitativeLabelToNumeric(label, 10);
        const clamped = clampScoreForClass(numeric, '1ª Classe');
        assert.equal(numericToQualitativeLabel(clamped, 10), label);
      }
    });

    test('isTeacherOwnerOfMiniPautaRecord reconhece o mesmo professor entre prefixos usr_, prof- e ID puro', () => {
      const sampleRecord: any = {
        id: 'mp-1',
        teacherId: 'usr_445566',
        teacherName: 'Prof. Mateus João',
        schoolName: 'Escola Primária n.º 55 do Quêssua',
      };
      assert.equal(isTeacherOwnerOfMiniPautaRecord(sampleRecord, 'prof-445566', 'Prof. Mateus João'), true);
      assert.equal(isTeacherOwnerOfMiniPautaRecord(sampleRecord, '445566', 'Outro Nome'), true);
      assert.equal(isTeacherOwnerOfMiniPautaRecord(sampleRecord, 'usr_999999', 'Outro Professor'), false);
    });

    test('normalizeClasseName distingue Iniciação/Pré-Escolar e classes de 1 vs 2 dígitos', () => {
      assert.equal(normalizeClasseName('Pré-Escolar'), 'Iniciação');
      assert.equal(normalizeClasseName('Pre-Escolar'), 'Iniciação');
      assert.equal(normalizeClasseName('1.ª Classe'), '1ª Classe');
      assert.equal(normalizeClasseName('10.ª Classe'), '10ª Classe');
      assert.equal(normalizeClasseName('11ª Classe'), '11ª Classe');
      assert.equal(normalizeClasseName('12ª Classe'), '12ª Classe');
      assert.equal(normalizeClasseName('13ª Classe'), '13ª Classe');
      assert.equal(normalizeTurmaName('Turma B'), 'Turma B');
    });

    test('getStudentsForTurma retorna zero alunos fictícios quando vazio e isola estritamente escola/classe/turma/tombstones', () => {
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

      try {
        // Sem alunos cadastrados, nunca devolve alunos demo estáticos
        const emptyResult = getStudentsForTurma({
          gradeClass: '5ª Classe',
          turma: 'Turma B',
          schoolName: 'Escola Primária n.º 55 do Quêssua',
          schoolId: 'sch-55',
        });
        assert.equal(emptyResult.students.length, 0);

        store.set(
          'ucore_admin_schools',
          JSON.stringify([
            { id: 'sch-55', name: 'Escola Primária n.º 55 do Quêssua', municipality: 'Malanje', province: 'Malanje' },
            { id: 'sch-99', name: 'Colégio 99 do Quêssua', municipality: 'Malanje', province: 'Malanje' },
          ])
        );

        store.set(
          'ucore_registered_students_v2',
          JSON.stringify([
            {
              id: 'std-ok-1',
              nomeCompleto: 'Beatriz Domingos',
              genero: 'F',
              classeEtapaModulo: '5ª Classe',
              turma: 'Turma B',
              sala: 'Sala 04',
              escola: 'Escola Primária n.º 55 do Quêssua',
              schoolId: 'sch-55',
            },
            {
              id: 'std-tomb-1',
              nomeCompleto: 'Carlos Tombado',
              genero: 'M',
              classeEtapaModulo: '5ª Classe',
              turma: 'Turma B',
              sala: 'Sala 04',
              escola: 'Escola Primária n.º 55 do Quêssua',
              schoolId: 'sch-55',
            },
            {
              id: 'std-other-turma',
              nomeCompleto: 'Daniela Outra Turma',
              genero: 'F',
              classeEtapaModulo: '5ª Classe',
              turma: 'Turma A',
              sala: 'Sala 01',
              escola: 'Escola Primária n.º 55 do Quêssua',
              schoolId: 'sch-55',
            },
            {
              id: 'std-other-classe',
              nomeCompleto: 'Eduardo Quarta Classe',
              genero: 'M',
              classeEtapaModulo: '4ª Classe',
              turma: 'Turma B',
              sala: 'Sala 02',
              escola: 'Escola Primária n.º 55 do Quêssua',
              schoolId: 'sch-55',
            },
            {
              id: 'std-other-school',
              nomeCompleto: 'Fátima Outra Escola',
              genero: 'F',
              classeEtapaModulo: '5ª Classe',
              turma: 'Turma B',
              sala: 'Sala 04',
              escola: 'Colégio 99 do Quêssua',
              schoolId: 'sch-99',
            },
          ])
        );

        addEntityTombstone('students', 'std-tomb-1', true);

        const scoped = getStudentsForTurma({
          gradeClass: '5ª Classe',
          turma: 'Turma B',
          schoolName: 'Escola Primária n.º 55 do Quêssua',
          schoolId: 'sch-55',
        });
        assert.deepEqual(
          scoped.students.map((s) => s.id),
          ['std-ok-1']
        );
      } finally {
        (globalThis as any).window = prevWindow;
        (globalThis as any).localStorage = prevStorage;
      }
    });

    test('consolidateTurmaPauta inclui apenas alunos matriculados na turma e rejeita alunos fantasma/transferidos', () => {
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

      try {
        store.set(
          'ucore_admin_schools',
          JSON.stringify([{ id: 'sch-55', name: 'Escola Primária n.º 55 do Quêssua', municipality: 'Malanje', province: 'Malanje' }])
        );
        store.set(
          'ucore_registered_students_v2',
          JSON.stringify([
            {
              id: 'std-real-1',
              nomeCompleto: 'Helena Mateus',
              genero: 'F',
              classeEtapaModulo: '5ª Classe',
              turma: 'Turma B',
              sala: 'Sala 04',
              escola: 'Escola Primária n.º 55 do Quêssua',
              schoolId: 'sch-55',
            },
          ])
        );

        saveTeacherMiniPauta(
          {
            id: 'mp-test-ghost',
            teacherId: 'usr_101',
            teacherName: 'Prof. Pedro',
            schoolName: 'Escola Primária n.º 55 do Quêssua',
            classe: '5ª Classe',
            turma: 'Turma B',
            sala: 'Sala 04',
            turno: 'Manhã',
            anoLectivo: '2026',
            regimeClasse: 'monodocente',
            disciplina: 'Língua Portuguesa',
            trimestresSubmetidos: ['I'],
            status: 'submetida',
            updatedAt: '',
            rows: [
              {
                studentId: 'std-real-1',
                numero: 1,
                codigo: 'AL-100',
                nomeCompleto: 'Helena Mateus',
                genero: 'F',
                t1: { mac: 8, nt: 9, npt: 9, mt: 8.5 },
                t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 8.5,
                observacao: 'Transita',
              },
              {
                studentId: 'std-ghost-transferred',
                numero: 2,
                codigo: 'AL-999',
                nomeCompleto: 'Aluno Fantasma Transferido',
                genero: 'M',
                t1: { mac: 9, nt: 9, npt: 9, mt: 9 },
                t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 9,
                observacao: 'Transita',
              },
            ],
          },
          { activeTrimestre: 'I' }
        );

        const pauta = consolidateTurmaPauta('5ª Classe', 'Turma B', 'Escola Primária n.º 55 do Quêssua', undefined, 'sch-55');
        assert.equal(pauta.students.length, 1);
        assert.equal(pauta.students[0].studentId, 'std-real-1');
        assert.equal(pauta.students[0].byDiscipline['Língua Portuguesa']?.t1.mt, 9); // (8+9)/2 = 8.5 -> 9 (Art. 16.º, n.º 2)
      } finally {
        (globalThis as any).window = prevWindow;
        (globalThis as any).localStorage = prevStorage;
      }
    });

    test('consolidateTurmaPauta sincroniza em tempo real o professor actualmente atribuído à turma mesmo quando a mini-pauta gravada tinha o nome anterior', () => {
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

      try {
        store.set(
          'ucore_admin_schools',
          JSON.stringify([{ id: 'sch-55', name: 'Escola Primária n.º 55 do Quêssua', municipality: 'Malanje', province: 'Malanje' }])
        );
        store.set(
          'ucore_registered_students_v2',
          JSON.stringify([
            {
              id: 'std-live-1',
              nomeCompleto: 'Isabel Cativa',
              genero: 'F',
              classeEtapaModulo: '5ª Classe',
              turma: 'Turma A',
              sala: 'Sala 01',
              escola: 'Escola Primária n.º 55 do Quêssua',
              schoolId: 'sch-55',
            },
          ])
        );

        saveTeacherMiniPauta(
          {
            id: 'mp-old-teacher',
            teacherId: 'usr_old',
            teacherName: 'Prof. Antigo Substituído',
            schoolName: 'Escola Primária n.º 55 do Quêssua',
            classe: '5ª Classe',
            turma: 'Turma A',
            sala: 'Sala 01',
            turno: 'Manhã',
            anoLectivo: '2026',
            regimeClasse: 'monodocente',
            disciplina: 'Língua Portuguesa',
            trimestresSubmetidos: ['I'],
            status: 'submetida',
            updatedAt: '',
            rows: [
              {
                studentId: 'std-live-1',
                numero: 1,
                codigo: 'AL-200',
                nomeCompleto: 'Isabel Cativa',
                genero: 'F',
                t1: { mac: 7, nt: 9, npt: 9, mt: 8 },
                t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
                t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
                mfd: 8,
                observacao: 'Transita',
              },
            ],
          },
          { activeTrimestre: 'I' }
        );

        // Novo professor activo atribuído à mesma turma/disciplina
        store.set(
          'ucore_registered_teachers_v2',
          JSON.stringify([
            {
              id: 'usr_new_prof',
              nomeCompleto: 'Prof. Manuel António Ngunza',
              nomeEscola: 'Escola Primária n.º 55 do Quêssua',
              escolaId: 'sch-55',
              status: 'ativo',
              disciplinas: 'Língua Portuguesa',
              _assignmentsUpdatedAt: 1799999999000,
              assignedTurmas: [
                {
                  id: 'asg-live-1',
                  gradeClass: '5ª Classe',
                  turma: 'Turma A',
                  room: 'Sala 01',
                  shift: 'Manhã',
                  subject: 'Língua Portuguesa',
                  isClassRegent: false,
                },
              ],
            },
          ])
        );

        const pauta = consolidateTurmaPauta('5ª Classe', 'Turma A', 'Escola Primária n.º 55 do Quêssua', undefined, 'sch-55');
        assert.equal(pauta.teachersByDiscipline['Língua Portuguesa'], 'Prof. Manuel António Ngunza');
      } finally {
        (globalThis as any).window = prevWindow;
        (globalThis as any).localStorage = prevStorage;
      }
    });
  });

  describe('Sincronização em Tempo Real da Liderança Escolar (Director e Subdirector Pedagógico)', () => {
    test('resolveSchoolLeadership resolve titulares activos, reflecte reatribuição de cargo mais recente, exclui inactivos e devolve fallback explícito quando vago', () => {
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

      try {
        const schoolName = 'Escola Primária n.º 55 do Quêssua';
        store.set(
          'ucore_admin_schools',
          JSON.stringify([
            {
              id: 'sch-55',
              name: schoolName,
              municipality: 'Malanje',
              province: 'Malanje',
              directorName: 'A Designar',
            },
          ])
        );

        // 1. Sem registos activos -> fallback honesto explícito (nunca nome fictício)
        store.set('ucore_registered_users', JSON.stringify([]));
        store.set('ucore_pending_applications', JSON.stringify([]));
        const emptyLead = resolveSchoolLeadership(null, schoolName);
        assert.equal(emptyLead.directorName, 'Director(a) não registado(a)');
        assert.equal(emptyLead.subdirectorPedagogicoName, 'Subdirector(a) Pedagógico(a) não registado(a)');

        // 2. Titulares activos registados no sistema
        store.set(
          'ucore_registered_users',
          JSON.stringify([
            {
              id: 'usr_dir_old',
              fullName: 'António Pascoal Inactivo',
              role: 'diretor',
              schoolRole: 'diretor_geral',
              roleRequested: 'Director Geral',
              schoolName,
              schoolId: 'sch-55',
              status: 'inativo',
              _updatedAt: 1700000005000,
            },
            {
              id: 'usr_dir_1',
              fullName: 'Maria Teresa Cassule',
              role: 'diretor',
              schoolRole: 'diretor_geral',
              roleRequested: 'Director Geral',
              schoolName,
              schoolId: 'sch-55',
              status: 'ativo',
              _updatedAt: 1700000001000,
            },
            {
              id: 'usr_sub_1',
              fullName: 'Joaquim Pedro Bastos',
              role: 'diretor',
              schoolRole: 'subdiretor_pedagogico',
              roleRequested: 'Subdirector Pedagógico',
              schoolName,
              schoolId: 'sch-55',
              status: 'ativo',
              _updatedAt: 1700000002000,
            },
          ])
        );

        assert.equal(resolveSchoolDirectorName(null, schoolName), 'Maria Teresa Cassule');
        assert.equal(resolveSchoolSubdirectorPedagogicoName(null, schoolName), 'Joaquim Pedro Bastos');

        // 3. Reatribuição de cargo: Joaquim torna-se Director Geral mais recente, enquanto Maria passa a inactiva
        store.set(
          'ucore_registered_users',
          JSON.stringify([
            {
              id: 'usr_dir_1',
              fullName: 'Maria Teresa Cassule',
              role: 'diretor',
              schoolRole: 'diretor_geral',
              roleRequested: 'Director Geral',
              schoolName,
              schoolId: 'sch-55',
              status: 'inativo',
              _updatedAt: 1700000009000,
            },
            {
              id: 'usr_sub_1',
              fullName: 'Joaquim Pedro Bastos',
              role: 'diretor',
              schoolRole: 'diretor_geral',
              roleRequested: 'Director Geral',
              schoolName,
              schoolId: 'sch-55',
              status: 'ativo',
              _updatedAt: 1700000010000,
            },
          ])
        );

        const reassignedLead = resolveSchoolLeadership(null, schoolName);
        assert.equal(reassignedLead.directorName, 'Joaquim Pedro Bastos');
        assert.equal(reassignedLead.subdirectorPedagogicoName, 'Subdirector(a) Pedagógico(a) não registado(a)');
      } finally {
        (globalThis as any).window = prevWindow;
        (globalThis as any).localStorage = prevStorage;
      }
    });
  });

  describe('Conformidade Integral com o Decreto Executivo n.º 424/25, de 18 de Junho de 2025 (RAA)', () => {
    test('Art. 16.º, n.º 2 — Arredondamento oficial às unidades (0,5 sobe para a unidade superior)', () => {
      assert.equal(roundOfficialUnit(4.5), 5);
      assert.equal(roundOfficialUnit(4.4), 4);
      assert.equal(roundOfficialUnit(9.5), 10);
      assert.equal(roundOfficialUnit(9.4), 9);
      assert.equal(roundOfficialUnit(13.5), 14);
      assert.equal(roundOfficialUnit(0), 0);
    });

    test('Anexo I (1–10) e Anexo II (0–20) — Menções qualitativas oficiais', () => {
      assert.equal(getOfficialQualitativeLabel(9, '3ª Classe'), 'Excelente');
      assert.equal(getOfficialQualitativeLabel(7, '5ª Classe'), 'Bom');
      assert.equal(getOfficialQualitativeLabel(5, '6ª Classe'), 'Suficiente');
      assert.equal(getOfficialQualitativeLabel(4, '6ª Classe'), 'Insuficiente');

      assert.equal(getOfficialQualitativeLabel(17, '10ª Classe'), 'Excelente');
      assert.equal(getOfficialQualitativeLabel(14, '10ª Classe'), 'Bom');
      assert.equal(getOfficialQualitativeLabel(10, '10ª Classe'), 'Suficiente');
      assert.equal(getOfficialQualitativeLabel(6, '10ª Classe'), 'Insuficiente');
      assert.equal(getOfficialQualitativeLabel(5, '10ª Classe'), 'Mau');
    });

    test('Anexo III — MAC multi-avaliações, MT3 sem NPT em classes de exame, MFD, MFED (60/40 e 50/50) e MEC combinado', () => {
      assert.equal(calcMACFromEvaluations([12, 15, 16]), 14);
      // MT3 = (MT1 + MT2 + MACT3) / 3
      assert.equal(calcOfficialMT3ExamClass(12, 14, 15), 14); // 41 / 3 = 13.66 -> 14
      assert.equal(calcOfficialMFD(10, 12, 13), 12);

      // 6ª / 9ª Classe: 0.6 * MT3 + 0.4 * EN
      assert.equal(calcOfficialMFED(12, 15, '9ª Classe'), 13); // 7.2 + 6.0 = 13.2 -> 13
      assert.equal(calcOfficialMFED(6, 8, '6ª Classe'), 7); // 3.6 + 3.2 = 6.8 -> 7
      // 12ª Classe: 0.5 * MT3 + 0.5 * EN
      assert.equal(calcOfficialMFED(12, 15, '12ª Classe'), 14); // 6 + 7.5 = 13.5 -> 14

      // Exame combinado (oral + escrita): MEC = (N1 + N2)/2; MFD = 0.6 * MAC(A) + 0.4 * MEC
      assert.equal(calcOfficialMEC(11, 14), 13); // 12.5 -> 13
      assert.equal(calcOfficialMFDCombined(12, 12, 12, 13), 12); // 7.2 + 5.2 = 12.4 -> 12
    });

    test('Arts. 30.º–34.º — Exames Especiais: Recurso/Extraordinário substituem, Melhoria mantém a mais alta', () => {
      assert.equal(applySpecialExamOverride(8, { exameRecurso: 11 }), 11);
      assert.equal(applySpecialExamOverride(8, { exameExtraordinario: 10 }), 10);
      assert.equal(applySpecialExamOverride(13, { exameMelhoria: 11 }), 13);
      assert.equal(applySpecialExamOverride(13, { exameMelhoria: 16 }), 16);
    });

    test('Arts. 19.º, 21.º e 25.º — Regras de Transição, Retenção, Condicional e Limite de Faltas', () => {
      // Pré-Escolar: nunca retém
      const preOutcome = evaluateStudentDecretoOutcome({
        classe: 'Iniciação',
        subjectScores: [{ subject: 'Comunicação Linguística', finalScore: 3 }],
      });
      assert.equal(preOutcome.status, 'Transita');
      assert.equal(preOutcome.isNegativeHighlight, false);

      // Ensino Primário: exclusão por frequência < 2/3
      const primFaltas = evaluateStudentDecretoOutcome({
        classe: '5ª Classe',
        attendancePercent: 60,
        subjectScores: [{ subject: 'Língua Portuguesa', finalScore: 8 }],
      });
      assert.equal(primFaltas.status, 'Excluído por Faltas');
      assert.equal(primFaltas.isNegativeHighlight, true);

      // Ensino Secundário: limites de faltas injustificadas (1 tempo -> 3; 2 tempos -> 4; >2 tempos -> 5)
      assert.equal(getMaxUnjustifiedAbsencesPerTrimester(1), 3);
      assert.equal(getMaxUnjustifiedAbsencesPerTrimester(2), 4);
      assert.equal(getMaxUnjustifiedAbsencesPerTrimester(3), 5);

      // I Ciclo (7ª/8ª): 2 negativas entre 7–9 sem LP+Mat em simultâneo -> Transita Condicionalmente
      const secCond = evaluateStudentDecretoOutcome({
        classe: '8ª Classe',
        subjectScores: [
          { subject: 'Língua Portuguesa', finalScore: 12 },
          { subject: 'Matemática', finalScore: 8 },
          { subject: 'História', finalScore: 9 },
        ],
      });
      assert.equal(secCond.status, 'Transita Condicionalmente');
      assert.equal(secCond.isEligibleForExtraordinario, true);

      // I Ciclo (7ª/8ª): LP + Mat simultaneamente negativas -> bloqueio (Não Transita)
      const secBlocked = evaluateStudentDecretoOutcome({
        classe: '8ª Classe',
        subjectScores: [
          { subject: 'Língua Portuguesa', finalScore: 8 },
          { subject: 'Matemática', finalScore: 8 },
          { subject: 'História', finalScore: 14 },
        ],
      });
      assert.equal(secBlocked.status, 'Não Transita');
      assert.equal(secBlocked.isNegativeHighlight, true);
    });

    test('Arts. 20.º, 23.º, 26.º, 29.º e 35.º — RDEC/RDEA, Adaptações Albinismo/NEE e Destaque Vermelho Art. 35.º', () => {
      assert.equal(getOfficialReportMetadata('Iniciação').code, 'RDEC');
      assert.equal(getOfficialReportMetadata('5ª Classe').code, 'RDEA');
      assert.equal(getOfficialReportMetadata('10ª Classe').code, 'RELATORIO');

      const albinoAcc = getSpecialEvaluationAccommodations({ albinismo: true });
      assert.ok(albinoAcc.length >= 2);
      assert.ok(albinoAcc.some((t) => t.toLowerCase().includes('ampliados')));

      assert.equal(isArt35NegativeMention('Não Transita'), true);
      assert.equal(isArt35NegativeMention('Retido'), true);
      assert.equal(isArt35NegativeMention('Excluído por Faltas'), true);
      assert.equal(isArt35NegativeMention('Insuficiente'), true);
      assert.equal(isArt35NegativeMention('Transita'), false);
      assert.equal(isArt35NegativeMention('Excelente'), false);
    });
  });
});



