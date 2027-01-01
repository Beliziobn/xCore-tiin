import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

test('Passo 4: src/index.css reativa keyframes fluidos (600-900ms), remove vermelho legado e inclui fallback prefers-reduced-motion', () => {
  const css = readSrc('src/index.css');
  assert.ok(!css.includes('rgba(247, 81, 66'), 'Não pode conter rgba(247, 81, 66 legado');

  const chartSectionStart = css.indexOf('SIGRE FLUID CHART CHOREOGRAPHY');
  const reducedMotionStart = css.indexOf('@media (prefers-reduced-motion: reduce)', chartSectionStart);
  assert.ok(chartSectionStart > -1, 'Secção SIGRE FLUID CHART CHOREOGRAPHY deve existir');
  assert.ok(reducedMotionStart > chartSectionStart, 'Bloco prefers-reduced-motion: reduce deve existir');

  const activeSection = css.slice(chartSectionStart, reducedMotionStart);
  assert.ok(!activeSection.includes('animation: none'), 'Não pode haver animation: none nas animações activas');
  assert.ok(!activeSection.includes('180ms'), 'Durações bruscas de 180ms devem ser eliminadas');

  for (const keyframe of [
    'sigre-petal-bloom',
    'sigre-capsule-rise',
    'sigre-bar-wave',
    'sigre-ring-sweep',
    'sigre-donut-arc',
    'sigre-slice-bloom',
    'sigre-line-draw',
    'sigre-area-fade',
    'sigre-point-pop',
    'sigre-target-slide',
  ]) {
    assert.ok(activeSection.includes(`@keyframes ${keyframe}`), `Keyframe ${keyframe} deve estar definido`);
  }

  const reducedSection = css.slice(reducedMotionStart, reducedMotionStart + 650);
  assert.ok(reducedSection.includes('.sigre-petal-alive'));
  assert.ok(reducedSection.includes('.sigre-ring-alive'));
  assert.ok(reducedSection.includes('.sigre-line-alive'));
  assert.ok(reducedSection.includes('animation: none !important;'));
});

test('Passo 4: ChartHeader e TeacherStatisticsPage eliminam repetição tripla de título, badge e subtítulo', () => {
  const headerSrc = readSrc('src/components/charts/ChartHeader.tsx');
  assert.ok(!headerSrc.includes('{subtitle &&'), 'ChartHeader não deve renderizar subtitle');
  assert.ok(!headerSrc.includes('{badgeText &&'), 'ChartHeader não deve renderizar badgeText');

  const teacherStats = readSrc('src/components/pages/TeacherStatisticsPage.tsx');
  assert.ok(teacherStats.includes('title="Género"'));
  assert.ok(teacherStats.includes('title="Desempenho"'));
  assert.ok(teacherStats.includes('title="Assiduidade"'));
  assert.ok(teacherStats.includes('title="Documentos"'));
  assert.ok(!teacherStats.includes('badgeText="Alunos"'));
  assert.ok(!teacherStats.includes('badgeText="Desempenho dos alunos"'));
  assert.ok(!teacherStats.includes('badgeText="Presença"'));
  assert.ok(!teacherStats.includes('badgeText="Documentos"'));
});

test('Passo 4: SigreCharts remove foreignObject, polylines laterais e distorção scaleX, mantendo paleta monocromática', () => {
  const src = readSrc('src/components/charts/SigreCharts.tsx');
  assert.ok(!src.includes('<foreignObject'), 'Zero <foreignObject em RadialPetalChart/ConcentricRingsChart');
  assert.ok(!src.includes('<polyline'), 'Zero teia de <polyline em VariableRadiusSemiDonut');
  assert.ok(!src.includes('scaleX(1.06)'), 'Zero distorção scaleX em CapsulePillBarChart');
  assert.ok(src.includes('useCountUp'));
  assert.ok(src.includes('sigre-petal-alive'));
  assert.ok(src.includes('sigre-capsule-alive'));
  assert.ok(src.includes('sigre-ring-alive'));
  assert.ok(src.includes('sigre-slice-alive'));
  assert.ok(src.includes('#E05A4F'));
  assert.ok(src.includes('#1E2024'));
});

test('Passo 4: AttendanceAreaChart elimina preserveAspectRatio="none" e usa curva coral com desenho contínuo', () => {
  const src = readSrc('src/components/charts/AttendanceAreaChart.tsx');
  assert.ok(!src.includes('preserveAspectRatio="none"'), 'preserveAspectRatio="none" deve ser banido');
  assert.ok(src.includes('preserveAspectRatio="xMidYMid meet"'));
  assert.ok(src.includes('stroke="#E05A4F"'));
  assert.ok(src.includes('pathLength={1}'));
  assert.ok(src.includes('sigre-line-alive'));
  assert.ok(src.includes('sigre-area-alive'));
  assert.ok(src.includes('sigre-point-alive'));
});

test('Passo 4: PerformanceBarChart e StudentGradeHistoryChart removem blocos redundantes e animam barras em onda', () => {
  const perfSrc = readSrc('src/components/charts/PerformanceBarChart.tsx');
  assert.ok(!perfSrc.includes('[75, 80, 85, 90]'), 'Botões de ajuste de meta devem ser removidos');
  assert.ok(!perfSrc.includes('Distinção:'), 'Caixa de resumo pesada inferior deve ser removida');
  assert.ok(perfSrc.includes('sigre-bar-wave'));
  assert.ok(perfSrc.includes('sigre-target-alive'));

  const gradeSrc = readSrc('src/components/charts/StudentGradeHistoryChart.tsx');
  assert.ok(!gradeSrc.includes('pedagogicalNote'), 'Parágrafo pedagogicalNote deve ser removido');
  assert.ok(!gradeSrc.includes('Foco:'), 'Barra de pílulas Foco: deve ser removida');
  assert.ok(!gradeSrc.includes('Destaque'), '4 mini-cards redundantes devem ser removidos');
  assert.ok(gradeSrc.includes("isPassing ? '#1E2024' : '#E05A4F'"));
  assert.ok(gradeSrc.includes('sigre-bar-wave'));
  assert.ok(gradeSrc.includes('sigre-target-alive'));
});

test('Passo 4: GenderDonutChart e DocumentStatusChart partilham donut monocromático fino com arco animado e count-up', () => {
  for (const file of [
    'src/components/charts/GenderDonutChart.tsx',
    'src/components/charts/DocumentStatusChart.tsx',
  ]) {
    const src = readSrc(file);
    assert.ok(!src.includes('r="102"'), `Anel tracejado externo removido em ${file}`);
    assert.ok(!src.includes('r="60"'), `Halo interno removido em ${file}`);
    assert.ok(!src.includes('sigre-progress-sheen'), `Mini-barras de legenda pesadas removidas em ${file}`);
    assert.ok(src.includes('strokeWidth="14"'));
    assert.ok(src.includes('sigre-donut-alive'));
    assert.ok(src.includes('useCountUp'));
  }
});
