import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SIGE_IDADES_COLUNAS,
  aggregateSigeDataset,
  buildSigeAlunosMatriculadosRows,
  buildSigeAlunosRepetentesRows,
} from '../utils/sigeAggregation';
import type { SystemDataset } from '../utils/systemDataset';

describe('OALE / SIGE — Faixas etárias até > 36 anos e Natureza Público-Privada', () => {
  it('expõe colunas etárias individuais até 36 anos e finaliza em > 36 anos', () => {
    const cols = [...SIGE_IDADES_COLUNAS] as string[];
    assert.equal(cols[0], '< 5 anos');
    assert.ok(cols.includes('18 anos'));
    assert.ok(cols.includes('19 anos'));
    assert.ok(cols.includes('30 anos'));
    assert.ok(cols.includes('36 anos'));
    assert.equal(cols[cols.length - 1], '> 36 anos');
    assert.equal(cols.includes('> 18 anos'), false);
  });

  it('agrega alunos de 19, 28, 36 e 41 anos nas colunas exactas e preserva natureza Público-Privada', () => {
    const dataset: SystemDataset = {
      schools: [
        {
          id: 'sch-pp-01',
          name: 'Complexo Escolar Comparticipado Quêssua',
          natureza: 'Público-Privada',
          category: 'IIº Ciclo',
          location: 'Quêssua, Malanje',
          roomsCount: 12,
          classesCount: 4,
          turmasCount: 6,
          teachersCount: 10,
          performanceRate: 88,
          attendanceRate: 94,
          directorName: 'Director Teste',
          phone: '923000000',
          email: 'pp@quessua.edu.ao',
          studentsWithDocs: 4,
          studentsWithoutDocs: 0,
        },
      ],
      teachers: [],
      directors: [],
      students: [
        {
          id: 'st-19',
          name: 'Aluno 19',
          gender: 'M',
          age: 19,
          gradeClass: '10ª Classe',
          room: 'Sala 01',
          turma: 'A',
          guardianName: 'Encarregado 1',
          location: 'Quêssua',
          presenceRate: 95,
          performanceScore: 14,
          schoolName: 'Complexo Escolar Comparticipado Quêssua',
          schoolId: 'sch-pp-01',
          hasDocuments: true,
          documentType: 'BI',
          attendanceRate: 95,
          averageGrade: 14,
          status: 'Aprovado',
        },
        {
          id: 'st-28',
          name: 'Aluna 28',
          gender: 'F',
          age: 28,
          gradeClass: '10ª Classe',
          room: 'Sala 01',
          turma: 'A',
          guardianName: 'Encarregado 2',
          location: 'Quêssua',
          presenceRate: 92,
          performanceScore: 12,
          schoolName: 'Complexo Escolar Comparticipado Quêssua',
          schoolId: 'sch-pp-01',
          hasDocuments: true,
          documentType: 'BI',
          attendanceRate: 92,
          averageGrade: 12,
          status: 'Aprovado',
          registrationData: {
            alunoRepetente: true,
            condicaoMatricula: 'repetente',
            idadeCalculada: 28,
            genero: 'F',
            classeEtapaModulo: '10ª Classe',
            schoolId: 'sch-pp-01',
            escola: 'Complexo Escolar Comparticipado Quêssua',
            naturezaEscola: 'Público-Privada',
          } as any,
        },
        {
          id: 'st-36',
          name: 'Aluno 36',
          gender: 'M',
          age: 36,
          gradeClass: '10ª Classe',
          room: 'Sala 01',
          turma: 'A',
          guardianName: 'Encarregado 3',
          location: 'Quêssua',
          presenceRate: 90,
          performanceScore: 11,
          schoolName: 'Complexo Escolar Comparticipado Quêssua',
          schoolId: 'sch-pp-01',
          hasDocuments: true,
          documentType: 'BI',
          attendanceRate: 90,
          averageGrade: 11,
          status: 'Aprovado',
        },
        {
          id: 'st-41',
          name: 'Aluna 41',
          gender: 'F',
          age: 41,
          gradeClass: '10ª Classe',
          room: 'Sala 01',
          turma: 'A',
          guardianName: 'Encarregado 4',
          location: 'Quêssua',
          presenceRate: 91,
          performanceScore: 13,
          schoolName: 'Complexo Escolar Comparticipado Quêssua',
          schoolId: 'sch-pp-01',
          hasDocuments: true,
          documentType: 'BI',
          attendanceRate: 91,
          averageGrade: 13,
          status: 'Aprovado',
          registrationData: {
            alunoRepetente: true,
            condicaoMatricula: 'repetente',
            idadeCalculada: 41,
            genero: 'F',
            classeEtapaModulo: '10ª Classe',
            schoolId: 'sch-pp-01',
            escola: 'Complexo Escolar Comparticipado Quêssua',
            naturezaEscola: 'Público-Privada',
          } as any,
        },
      ],
    };

    const report = aggregateSigeDataset(dataset);
    const row10 = report.alunosMatriculados.find(
      (r) => r.escola === 'Complexo Escolar Comparticipado Quêssua' && r.classe === '10ª Classe'
    );

    assert.ok(row10, 'Linha da 10ª Classe deve existir');
    assert.equal(row10.natureza, 'Público-Privada');
    assert.deepEqual(row10.idades['19 anos'], { mf: 1, f: 0 });
    assert.deepEqual(row10.idades['28 anos'], { mf: 1, f: 1 });
    assert.deepEqual(row10.idades['36 anos'], { mf: 1, f: 0 });
    assert.deepEqual(row10.idades['> 36 anos'], { mf: 1, f: 1 });

    const exportAlunos = buildSigeAlunosMatriculadosRows(report);
    const expRow = exportAlunos.find((r) => r['CLASSE'] === '10ª Classe');
    assert.ok(expRow, 'Linha exportada da 10ª Classe deve existir');
    assert.equal(expRow['NATUREZA DE ENSINO'], 'Público-Privada');
    assert.equal(expRow['19 ANOS (MF)'], 1);
    assert.equal(expRow['28 ANOS (F)'], 1);
    assert.equal(expRow['36 ANOS (MF)'], 1);
    assert.equal(expRow['> 36 ANOS (MF)'], 1);
    assert.equal(expRow['> 36 ANOS (F)'], 1);

    const exportRep = buildSigeAlunosRepetentesRows(report);
    const expRepRow = exportRep.find((r) => r['CLASSE'] === '10ª Classe');
    assert.ok(expRepRow, 'Linha de repetentes da 10ª Classe deve existir');
    assert.equal(expRepRow['28 ANOS (MF)'], 1);
    assert.equal(expRepRow['> 36 ANOS (MF)'], 1);
    assert.equal(expRepRow['> 36 ANOS (F)'], 1);
  });
});
