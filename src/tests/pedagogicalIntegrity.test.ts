import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  getGradingScaleForClass,
  getDisciplinasForClass,
  calculateTrimesterAverage,
  normalizeGradeForClassScale,
  calcMT,
} from '../utils/miniPautaStorage';
import { getCurricularSubjects } from '../utils/boletimGenerator';
import { computeDocumentVerificationDigest } from '../components/boletim/BoletimOfficialAssets';
import { encodePasswordVerifier, verifyPassword } from '../utils/passwordService';
import { directorClassesData } from '../data/directorData';
import { initialTeacherData } from '../data/teacherData';
import {
  normalizeTeacherRegistrationRecord,
  getEffectiveTeacherAssignments,
  isSameCanonicalTeacher,
  stripTeacherIdPrefix,
} from '../utils/teacherStorage';

describe('Integridade Pedagógica MED Angola (Escalas, Disciplinas, Fórmulas e Pautas)', () => {
  describe('Escalas de Avaliação Oficiais por Classe/Etapa/Módulo', () => {
    test('Iniciação, 1ª Classe e 2ª Classe usam escala qualitativa', () => {
      for (const classe of ['Iniciação', 'Classe de Iniciação', '1ª Classe', '2ª Classe']) {
        const scale = getGradingScaleForClass(classe);
        assert.equal(scale.type, 'qualitativo', `Esperado qualitativo para ${classe}`);
      }
    });

    test('3ª a 6ª Classe e PRAEER usam escala 0 a 10 (positiva >= 5)', () => {
      for (const classe of ['3ª Classe', '4ª Classe', '5ª Classe', '6ª Classe', 'PRAEER 1ª Etapa', 'PRAEER 3ª Etapa']) {
        const scale = getGradingScaleForClass(classe);
        assert.equal(scale.type, 'escala_0_10', `Esperado escala_0_10 para ${classe}`);
        assert.equal(scale.maxNumeric, 10);
        assert.equal(scale.passingScore, 5);
      }
    });

    test('7ª a 12ª Classe (I e II Ciclo) e Módulos 1-3 usam escala 0 a 20 (positiva >= 10)', () => {
      for (const classe of [
        '7ª Classe',
        '8ª Classe',
        '9ª Classe',
        '10ª Classe',
        '11ª Classe',
        '12ª Classe',
        '13ª Classe',
        'Módulo 1',
        'Módulo 2',
        'Módulo 3',
      ]) {
        const scale = getGradingScaleForClass(classe);
        assert.equal(scale.type, 'escala_0_20', `Esperado escala_0_20 para ${classe}`);
        assert.equal(scale.maxNumeric, 20);
        assert.equal(scale.passingScore, 10);
      }
    });
  });

  describe('Grelha Curricular de Disciplinas (10ª–12ª Classe nunca cai em 1ª–4ª)', () => {
    test('10ª, 11ª e 12ª Classe retornam disciplinas do II Ciclo em miniPautaStorage', () => {
      for (const classe of ['10ª Classe', '11ª Classe', '12ª Classe']) {
        const disciplinas = getDisciplinasForClass(classe);
        assert.ok(disciplinas.includes('Língua Portuguesa'), `${classe} deve incluir Língua Portuguesa`);
        assert.ok(disciplinas.includes('Matemática'), `${classe} deve incluir Matemática`);
        assert.ok(disciplinas.includes('Física'), `${classe} deve incluir Física`);
        assert.ok(disciplinas.includes('Química'), `${classe} deve incluir Química`);
        assert.ok(disciplinas.includes('Filosofia'), `${classe} deve incluir Filosofia`);
        assert.ok(!disciplinas.includes('Estudo do Meio'), `${classe} NÃO pode incluir Estudo do Meio`);
      }
    });

    test('10ª, 11ª e 12ª Classe retornam disciplinas do II Ciclo em boletimGenerator', () => {
      for (const classe of ['10ª Classe', '11ª Classe', '12ª Classe']) {
        const subjectNames = getCurricularSubjects(classe).map((s) => s.nome);
        assert.ok(subjectNames.includes('Física'), `${classe} no boletim deve incluir Física`);
        assert.ok(subjectNames.includes('Filosofia'), `${classe} no boletim deve incluir Filosofia`);
        assert.ok(!subjectNames.includes('Estudo do Meio'), `${classe} no boletim NÃO pode incluir Estudo do Meio`);
      }
    });

    test('1ª a 4ª Classe mantêm grelha primária com Estudo do Meio', () => {
      const prim = getDisciplinasForClass('4ª Classe');
      assert.ok(prim.includes('Estudo do Meio'));
      assert.ok(!prim.includes('Filosofia'));
    });
  });

  describe('Preservação de Notas Negativas e Fórmula Oficial MED (MAC + NPP + NPT) / 3', () => {
    test('normalizeGradeForClassScale NUNCA duplica notas negativas (1 a 9) na escala 0–20', () => {
      assert.equal(normalizeGradeForClassScale(6, 20), 6);
      assert.equal(normalizeGradeForClassScale(7.5, 20), 7.5);
      assert.equal(normalizeGradeForClassScale(9, 20), 9);
      assert.equal(normalizeGradeForClassScale(10, 20), 10);
      assert.equal(normalizeGradeForClassScale(16.5, 20), 16.5);
      assert.equal(normalizeGradeForClassScale(24, 20), 20);
      assert.equal(normalizeGradeForClassScale(-2, 20), 0);
    });

    test('normalizeGradeForClassScale converte/limita correctamente para escala 0–10', () => {
      assert.equal(normalizeGradeForClassScale(4.5, 10), 4.5);
      assert.equal(normalizeGradeForClassScale(8, 10), 8);
      assert.equal(normalizeGradeForClassScale(14, 10), 7);
      assert.equal(normalizeGradeForClassScale(20, 10), 10);
    });

    test('calculateTrimesterAverage coincide exactamente com calcMT = (MAC + NPP + NPT) / 3', () => {
      assert.equal(calculateTrimesterAverage(12, 15, 18), 15);
      assert.equal(calculateTrimesterAverage(6, 7, 8), 7);
      assert.equal(calculateTrimesterAverage(7, 8, 9), calcMT(7, 8, 9));
      assert.equal(calculateTrimesterAverage(10, 11, 13), calcMT(10, 11, 13));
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
  });
});

