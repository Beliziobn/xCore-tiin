import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sessionsData } from '../data/sessionsData';

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

test('Passo 2: sessionsData e StatCardItem eliminam description, details[], subtitle e actionText redundantes', () => {
  for (const role of ['admin', 'diretor', 'professor'] as const) {
    for (const card of sessionsData[role].cards) {
      assert.equal(card.description, undefined, `${card.id} não deve ter description redundante`);
      assert.equal(card.details, undefined, `${card.id} não deve ter details[] redundante`);
    }
  }

  const statItemSrc = readSrc('src/components/StatCardItem.tsx');
  assert.doesNotMatch(statItemSrc, /\{card\.subtitle &&/);
  assert.doesNotMatch(statItemSrc, /\{isClickable && card\.actionText &&/);
});

test('Passo 2: RoleMissionCockpit, DirectorStatisticsPage, QuickServicesPage, TeacherClassPage e SigrePrimitives eliminam verbosidade', () => {
  const cockpit = readSrc('src/components/common/RoleMissionCockpit.tsx');
  assert.match(cockpit, /Selada · \$\{target\.turma\}/);
  assert.match(cockpit, /\$\{target\.evaluatedCount\}\/\$\{target\.totalStudents \|\| '—'\} avaliados/);
  assert.match(cockpit, /Sem disciplinas atribuídas\./);
  assert.doesNotMatch(cockpit, /Homologue as pautas pendentes antes do fecho do trimestre/);
  assert.match(cockpit, /\{directorSummary\.pendingMiniPautasCount\} pendentes/);
  assert.match(cockpit, /label="Revisar pautas"/);

  const dirStats = readSrc('src/components/pages/director/DirectorStatisticsPage.tsx');
  assert.match(dirStats, /Relatório SIGE 2026\/2027/);
  assert.doesNotMatch(dirStats, /Quadro Docente Activo/);

  const quickServices = readSrc('src/components/pages/QuickServicesPage.tsx');
  assert.doesNotMatch(quickServices, /description:\s*'/);
  assert.match(quickServices, /title:\s*'Boletim Trimestral'/);
  assert.match(quickServices, /title:\s*'Transferência Escolar'/);

  const teacherPage = readSrc('src/components/pages/TeacherClassPage.tsx');
  assert.match(teacherPage, /Sem turmas atribuídas/);
  assert.match(teacherPage, /Solicite a atribuição à direcção da escola\./);

  const primitives = readSrc('src/components/ui/SigrePrimitives.tsx');
  assert.doesNotMatch(primitives, /Esta acção requer confirmação explícita/);
  assert.match(primitives, /Mín\. \$\{minReasonLength\} caracteres/);
  assert.match(primitives, /:\s*'Válido'/);
});

test('Passo 3: Os 5 ecrãs de erro, bloqueio, espera e offline seguem o silêncio visual minimalista', () => {
  const errorBoundary = readSrc('src/components/common/GlobalErrorBoundary.tsx');
  assert.match(errorBoundary, /max-w-\[400px\]/);
  assert.match(errorBoundary, /Ocorreu um erro inesperado/);
  assert.match(errorBoundary, /Os seus dados estão seguros\./);
  assert.match(errorBoundary, /Recarregar/);
  assert.match(errorBoundary, /Limpar cache/);
  assert.doesNotMatch(errorBoundary, /<details|componentStack/);

  const notFound = readSrc('src/components/pages/NotFoundPage.tsx');
  assert.match(notFound, /max-w-\[400px\]/);
  assert.match(notFound, /404/);
  assert.match(notFound, /Página não encontrada/);
  assert.match(notFound, /Voltar ao início/);
  assert.match(notFound, /Página anterior/);
  assert.doesNotMatch(notFound, /quickLinks/);

  const accessDenied = readSrc('src/components/common/AccessDeniedGuard.tsx');
  assert.match(accessDenied, /max-w-\[400px\]/);
  assert.match(accessDenied, /Acesso restrito/);
  assert.match(accessDenied, /Exclusivo para Direcção Escolar\./);
  assert.match(accessDenied, /Ir para o início/);
  assert.doesNotMatch(accessDenied, /bg-\[var\(--sigre-accent\)\] text-white p-6/);

  const pending = readSrc('src/components/pages/PendingApprovalPage.tsx');
  assert.match(pending, /max-w-\[460px\]/);
  assert.match(pending, /Conta em análise/);
  assert.match(pending, /Registo/);
  assert.match(pending, /Validação/);
  assert.match(pending, /Acesso/);
  assert.match(pending, /Actualizar estado/);
  assert.doesNotMatch(pending, /SectionShader|Guia Rápido|Checklist de Preparação/);

  const offlineBanner = readSrc('src/components/common/OfflineVaultBanner.tsx');
  assert.match(offlineBanner, /Modo offline · Guardado localmente/);
  assert.match(offlineBanner, /whitespace-nowrap truncate/);
  assert.match(offlineBanner, /por enviar/);
});
