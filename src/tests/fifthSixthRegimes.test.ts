import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EDUCATION_LEVELS,
  MONODOCENCIA_ASSISTIDA_DISCIPLINAS,
  PRIMARIO_5_6_REGULAR_DISCIPLINAS,
  getDisciplinasFor5And6ByRegime,
  normalizeRegimePedagogico,
} from '../data/educationStructure';
import { getCurricularSubjects } from '../utils/boletimGenerator';
import {
  getAssignedDisciplinasForTeacherTurma,
  getDisciplinasForClass,
} from '../utils/miniPautaStorage';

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
  });
});
