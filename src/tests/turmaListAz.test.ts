import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_FILTER_SENTINEL,
  getAvailableClassesAndTurmasFromStudents,
  getStudentsForTurma,
  normalizeClasseName,
  normalizeTurmaName,
} from '../utils/turmaStudentsService';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function withMockBrowserStorage(
  seed: Record<string, unknown>,
  fn: () => void
) {
  const origWindow = (globalThis as any).window;
  const origStorage = (globalThis as any).localStorage;
  const storage = createMemoryStorage();
  for (const [k, v] of Object.entries(seed)) {
    storage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  (globalThis as any).localStorage = storage;
  (globalThis as any).window = { localStorage: storage };
  try {
    fn();
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = origWindow;
    }
    if (origStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = origStorage;
    }
  }
}

describe('A-Z Student List Resolution & Active Filters', () => {
  test('returns ALL matching students alphabetically from A to Z instead of only the last registered student', () => {
    const sampleStudents = [
      {
        id: 'st-3',
        nomeCompleto: 'Zélia António Manuel',
        genero: 'F',
        classe: '4ª Classe',
        turma: 'Turma A',
        escola: 'Escola Primária N.º 101 do Quêssua',
        tipoDocumento: 'BI',
        numeroDocumento: '004411223ME011',
      },
      {
        id: 'st-1',
        nomeCompleto: 'Abelardo José Domingos',
        genero: 'M',
        classe: '4ª Classe',
        turma: 'Turma A',
        escola: 'Escola Primária N.º 101 do Quêssua',
        tipoDocumento: 'Sem Documento',
        numeroDocumento: 'Sem Documento',
      },
      {
        id: 'st-2',
        nomeCompleto: 'Beatriz Kiala Francisco',
        genero: 'F',
        classe: '4.ª Classe',
        turma: 'A',
        escola: 'Escola Primária N.º 101 do Quêssua',
        tipoDocumento: 'Cédula',
        numeroDocumento: '998811',
        albinismo: true,
      },
      {
        id: 'st-4',
        nomeCompleto: 'Carlos Eduardo Quimuanga',
        genero: 'M',
        classe: '5ª Classe',
        turma: 'Turma B',
        escola: 'Escola Primária N.º 101 do Quêssua',
        tipoDocumento: 'BI',
        numeroDocumento: '009911223ME099',
      },
    ];

    withMockBrowserStorage(
      {
        ucore_admin_students: sampleStudents,
      },
      () => {
        // 1. Specific classe + turma should return ALL 3 students in 4ª Classe Turma A sorted A-Z
        const classRes = getStudentsForTurma({
          schoolName: 'Escola Primária N.º 101 do Quêssua',
          gradeClass: '4ª Classe',
          turma: 'Turma A',
        });
        assert.equal(classRes.students.length, 3);
        assert.deepEqual(
          classRes.students.map((s) => s.nomeCompleto),
          ['Abelardo José Domingos', 'Beatriz Kiala Francisco', 'Zélia António Manuel']
        );
        assert.deepEqual(
          classRes.students.map((s) => s.numeroOrdem),
          [1, 2, 3]
        );

        // 2. ALL classes + ALL turmas returns all 4 students across classes in A-Z order
        const allRes = getStudentsForTurma({
          schoolName: 'Escola Primária N.º 101 do Quêssua',
          gradeClass: ALL_FILTER_SENTINEL,
          turma: ALL_FILTER_SENTINEL,
        });
        assert.equal(allRes.students.length, 4);
        assert.equal(allRes.metadata.classe, 'Todas as Classes');
        assert.equal(allRes.metadata.turma, 'Todas as Turmas');

        // 3. Active docFilter ('without-docs' & 'albino') and searchTerm filters work cleanly
        const noDocsRes = getStudentsForTurma({
          schoolName: 'Escola Primária N.º 101 do Quêssua',
          gradeClass: ALL_FILTER_SENTINEL,
          turma: ALL_FILTER_SENTINEL,
          docFilter: 'without-docs',
        });
        assert.deepEqual(
          noDocsRes.students.map((s) => s.nomeCompleto),
          ['Abelardo José Domingos']
        );

        const albinoRes = getStudentsForTurma({
          schoolName: 'Escola Primária N.º 101 do Quêssua',
          gradeClass: ALL_FILTER_SENTINEL,
          turma: ALL_FILTER_SENTINEL,
          docFilter: 'albino',
        });
        assert.deepEqual(
          albinoRes.students.map((s) => s.nomeCompleto),
          ['Beatriz Kiala Francisco']
        );

        const searchRes = getStudentsForTurma({
          schoolName: 'Escola Primária N.º 101 do Quêssua',
          gradeClass: ALL_FILTER_SENTINEL,
          turma: ALL_FILTER_SENTINEL,
          searchTerm: 'quimuanga',
        });
        assert.deepEqual(
          searchRes.students.map((s) => s.nomeCompleto),
          ['Carlos Eduardo Quimuanga']
        );
      }
    );
  });

  test('merges React extraStudents with localStorage without dropping homonymous students in different classes', () => {
    withMockBrowserStorage({}, () => {
      const extraStudents = [
        {
          id: 'r1',
          nomeCompleto: 'João Pedro Cassule',
          classe: '2ª Classe',
          turma: 'Turma A',
          escola: 'Escola Primária N.º 102',
        },
        {
          id: 'r2',
          nomeCompleto: 'João Pedro Cassule',
          classe: '5ª Classe',
          turma: 'Turma B',
          escola: 'Escola Primária N.º 102',
        },
      ];

      const res = getStudentsForTurma({
        schoolName: ALL_FILTER_SENTINEL,
        gradeClass: ALL_FILTER_SENTINEL,
        turma: ALL_FILTER_SENTINEL,
        extraStudents,
      });

      assert.equal(res.students.length, 2);

      const available = getAvailableClassesAndTurmasFromStudents(extraStudents);
      assert.equal(available.classes.includes('2ª Classe'), true);
      assert.equal(available.classes.includes('5ª Classe'), true);
      assert.equal(available.turmas.includes('Turma B'), true);
    });
  });

  test('normalizes class and turma names consistently and PDF exporter handles multi-scope layout', () => {
    assert.equal(normalizeClasseName('4.ª Classe - Turma B'), '4ª Classe');
    assert.equal(normalizeTurmaName('4.ª Classe - Turma B'), 'Turma B');
    assert.equal(normalizeClasseName('11'), '11ª Classe');

    const pdfExporterSrc = fs.readFileSync(path.resolve('src/utils/turmaPdfExporter.ts'), 'utf8');
    assert.match(pdfExporterSrc, /isMultiScope/);
    assert.match(pdfExporterSrc, /classeTurma/);

    const modalSrc = fs.readFileSync(path.resolve('src/components/modals/TurmaStudentListPdfModal.tsx'), 'utf8');
    assert.match(modalSrc, /ALL_FILTER_SENTINEL/);
    assert.match(modalSrc, /initialDocFilter/);
    assert.match(modalSrc, /initialSearchTerm/);
  });
});
