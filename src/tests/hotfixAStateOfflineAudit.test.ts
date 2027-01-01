import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mergeOutboxEntrySmart } from '../utils/supabaseSync';

type OutboxEntry = Parameters<typeof mergeOutboxEntrySmart>[0][number];

const ROOT = path.resolve(process.cwd());
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Hotfix A #1: RoleMissionCockpit reage a todos os eventos de sync/mutação e evita flash of zero', () => {
  const src = readSrc('src/components/common/RoleMissionCockpit.tsx');
  assert.match(src, /refreshTick/, 'Deve manter estado refreshTick para reatividade');
  for (const evt of [
    'sigre-data-synced',
    'sigre-minipautas-updated',
    'sigre-minipauta-workflow-updated',
    'sigre-attendance-updated',
    'sigre-announcements-updated',
    'ucore-approvals-updated',
  ]) {
    assert.ok(src.includes(evt), `Deve escutar o evento ${evt}`);
  }
  assert.match(src, /aria-busy="true"/, 'Deve renderizar skeleton estrutural durante hidratação inicial');
});

test('Hotfix A #2: savePautaFinalToSupabase propaga offline/queued e DirectorPautasPage bloqueia selo offline', () => {
  const svc = readSrc('src/services/pedagogicalSupabaseService.ts');
  assert.match(svc, /offline:\s*Boolean\(res\.offline\)/);
  assert.match(svc, /queued:\s*Boolean\(res\.queued\)/);

  const page = readSrc('src/components/pages/director/DirectorPautasPage.tsx');
  assert.match(page, /if\s*\(res\.offline\s*\|\|\s*res\.queued\)/);
  assert.match(page, /Homologação guardada na fila offline/);
  const offlineIdx = page.indexOf('if (res.offline || res.queued)');
  const sealIdx = page.indexOf('setHomologationSealData({', offlineIdx);
  assert.ok(offlineIdx > 0 && sealIdx > offlineIdx, 'Verificação offline deve acontecer antes de emitir o selo oficial');
});

test('Hotfix A #3: DirectorPautasPage expõe Histórico Oficial da Pauta Final com motivo de reabertura', () => {
  const page = readSrc('src/components/pages/director/DirectorPautasPage.tsx');
  assert.match(page, /pauta_final::\$\{pautaFinalId\}/);
  assert.match(page, /id="director-pauta-final-audit-history"/);
  assert.match(page, /Histórico Oficial da Pauta Final/);
  assert.match(page, /Motivo:/);
});

test('Hotfix A #4: mergeOutboxEntrySmart deduplica por table::docId e cancela upsert pendente quando chega delete offline', () => {
  const baseUpsert: OutboxEntry = {
    id: 'mini_pautas::mp_8a_mat',
    op: 'upsert',
    table: 'mini_pautas',
    docId: 'mp_8a_mat',
    payload: { nota: 14 },
    queuedAt: 1000,
    attempts: 0,
  };

  // 1) Novo upsert para o mesmo table::docId substitui o anterior sem duplicar
  const afterSecondUpsert = mergeOutboxEntrySmart([baseUpsert], {
    op: 'upsert',
    table: 'mini_pautas',
    docId: 'mp_8a_mat',
    payload: { nota: 16 },
  });
  assert.equal(afterSecondUpsert.cancelledPendingUpsert, false);
  assert.equal(afterSecondUpsert.next.length, 1);
  assert.deepEqual(afterSecondUpsert.next[0].payload, { nota: 16 });

  // 2) Delete para registo que só existia em upsert pendente cancela ambos (Undo offline limpo)
  const afterUndoDelete = mergeOutboxEntrySmart(afterSecondUpsert.next, {
    op: 'delete',
    table: 'mini_pautas',
    docId: 'mp_8a_mat',
  });
  assert.equal(afterUndoDelete.cancelledPendingUpsert, true);
  assert.equal(
    afterUndoDelete.next.length,
    0,
    'Undo de criação offline não deve acumular upsert + delete na outbox'
  );

  // 3) Delete para registo que NÃO tinha upsert pendente mantém-se na fila
  const afterRemoteDelete = mergeOutboxEntrySmart([], {
    op: 'delete',
    table: 'mini_pautas',
    docId: 'mp_ja_na_nuvem',
  });
  assert.equal(afterRemoteDelete.cancelledPendingUpsert, false);
  assert.equal(afterRemoteDelete.next.length, 1);
  assert.equal(afterRemoteDelete.next[0].op, 'delete');

  // 4) Upsert após delete pendente substitui o delete em vez de coexistirem
  const afterResurrect = mergeOutboxEntrySmart(afterRemoteDelete.next, {
    op: 'upsert',
    table: 'mini_pautas',
    docId: 'mp_ja_na_nuvem',
    payload: { nota: 12 },
  });
  assert.equal(afterResurrect.cancelledPendingUpsert, false);
  assert.equal(afterResurrect.next.length, 1);
  assert.equal(afterResurrect.next[0].op, 'upsert');
});

test('Hotfix A #5, #6 e #7: TeacherClassPage usa rascunho em Guardar Notas, limpa memória no Undo, usa ActionProgressButton e acolhe professor sem turmas', () => {
  const src = readSrc('src/components/pages/TeacherClassPage.tsx');

  // #6: Sem banner duplicado gradeSaveNotification
  assert.ok(!src.includes('gradeSaveNotification'), 'Banner local duplicado gradeSaveNotification deve ser removido');

  // #6: Guardar Notas grava como rascunho (ou mantém homologada), nunca submetida directamente
  assert.match(
    src,
    /status:\s*existingMiniPautaForTarget\?\.status === 'homologada'\s*\?\s*'homologada'\s*:\s*'rascunho'/
  );

  // #6: Botão Guardar Notas usa ActionProgressButton
  assert.match(src, /<ActionProgressButton[\s\S]*?label=\{`Guardar Notas \(\$\{selectedTrimestre\}º Trimestre\)`\}/);

  // #5: undoGradeSave limpa inputs em memória para targetPrefix
  assert.match(src, /const undoGradeSave = async \(\) => \{[\s\S]*?clearTargetInMemoryInputs\(\);/);

  // #7: Estado explícito no_assignments com mensagem concisa e saída clara
  assert.match(src, /gradeGridViewState === 'no_assignments'/);
  assert.match(src, /id="teacher-no-assignments-state"/);
  assert.match(src, /Sem turmas atribuídas/);
  assert.match(src, /Solicite a atribuição à direcção da escola\./);
  assert.match(src, /Voltar ao Painel Inicial/);
});

test('Hotfix A #5: Attendance Undo faz merge funcional em vez de sobrescrever todo pendingMarks', () => {
  for (const rel of [
    'src/components/pages/TeacherAttendancePage.tsx',
    'src/components/pages/director/DirectorAttendancePage.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(
      !src.includes('setPendingMarks(previousPendingSnapshot)'),
      `${rel} não deve sobrescrever todo o pendingMarks no Undo`
    );
    assert.match(src, /setPendingMarks\(\(prev\)\s*=>\s*\{/);
  }
});

test('Hotfix A #8: Mensagens visíveis ao utilizador sanitizadas sem vazamento técnico de Supabase/PostgreSQL/RLS', () => {
  const checkedFiles = [
    'src/utils/firestoreSync.ts',
    'src/services/pedagogicalSupabaseService.ts',
    'src/utils/absenceReportStorage.ts',
    'src/utils/supabaseSync.ts',
  ];
  const forbiddenLeaks = [
    'RLS 42501',
    'PostgreSQL/Supabase',
    'Erro desconhecido no Supabase',
    'Supabase não está configurado',
    'Erro de ligação ao Supabase',
    'VITE_SUPABASE_*',
  ];
  for (const rel of checkedFiles) {
    const src = readSrc(rel);
    for (const leak of forbiddenLeaks) {
      assert.ok(!src.includes(leak), `Fuga técnica "${leak}" não deve existir em ${rel}`);
    }
  }
});
