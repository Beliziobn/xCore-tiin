import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { setActiveCacheUid } from '../utils/cacheScope';
import {
  FORCE_SYNC_REFRESH_EVENT,
  TABLE_SYNC_POLICIES,
  buildReceiptStorageKey,
  clearSyncReceiptsForCurrentUid,
  computeCollectionReceiptEtag,
  extractMaxUpdatedAtIso,
  getSyncReceipt,
  getTableSyncPolicy,
  invalidateSyncReceipt,
  isSyncReceiptFresh,
  markSyncReceiptAfterWrite,
  notifySyncReceiptRealtimeEvent,
  recordSyncReceipt,
  triggerExplicitSyncRefresh,
} from '../utils/syncReceiptStore';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    _dump() {
      return new Map(store);
    },
  };
}

function setupBrowserMocks() {
  const storage = createMemoryStorage();
  const dispatched: Array<{ type: string; detail: any }> = [];
  (globalThis as any).localStorage = storage;
  (globalThis as any).window = {
    dispatchEvent(evt: any) {
      dispatched.push({ type: evt?.type, detail: evt?.detail });
      return true;
    },
  };
  if (typeof (globalThis as any).CustomEvent === 'undefined') {
    (globalThis as any).CustomEvent = class CustomEvent {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
  }
  return { storage, dispatched };
}

test('Recibo leve no localStorage é estritamente < 200 bytes por tabela e escopado por UID com fallback guest', () => {
  const { storage } = setupBrowserMocks();

  // Sem UID -> fallback guest
  setActiveCacheUid(null);
  recordSyncReceipt('schools', {
    scopeId: 'all',
    cursorUpdatedAt: '2026-05-10T12:00:00.000Z',
    etag: computeCollectionReceiptEtag([{ id: 'sch-1', updatedAt: '2026-05-10T12:00:00.000Z' }], '2026-05-10T12:00:00.000Z'),
    count: 42,
  });

  const guestKey = buildReceiptStorageKey('schools', 'all');
  assert.match(guestKey, /^sigre_sync_rcpt_v1::guest::schools::all$/);
  const rawGuest = storage.getItem(guestKey);
  assert.ok(rawGuest, 'Recibo guest deve existir no localStorage');
  assert.ok(
    Buffer.byteLength(rawGuest!, 'utf8') < 200,
    `Recibo excedeu 200 bytes: ${Buffer.byteLength(rawGuest!, 'utf8')} bytes`
  );

  const parsedGuest = JSON.parse(rawGuest!);
  // Garante que não contém arrays pesados, PDFs nem base64
  for (const val of Object.values(parsedGuest)) {
    assert.equal(Array.isArray(val), false, 'Recibo no localStorage não pode guardar arrays');
    if (typeof val === 'string') {
      assert.doesNotMatch(val, /data:application\/pdf|data:image\/|base64/i);
    }
  }

  // Troca para UID autenticado -> isolamento total
  setActiveCacheUid('uid-director-benguela-01');
  assert.equal(getSyncReceipt('schools', 'all'), null, 'UID diferente não pode herdar recibo de guest');

  recordSyncReceipt('teachers', {
    scopeId: 'schoolId=esc-complexo-central-001|limit=200',
    cursorUpdatedAt: '2026-05-10T13:30:00.000Z',
    count: 85,
  });
  const teacherKey = buildReceiptStorageKey('teachers', 'schoolId=esc-complexo-central-001|limit=200');
  assert.ok(teacherKey.startsWith('sigre_sync_rcpt_v1::uid-director-benguela-01::teachers::s_'));
  const rawTeacher = storage.getItem(teacherKey);
  assert.ok(rawTeacher);
  assert.ok(Buffer.byteLength(rawTeacher!, 'utf8') < 200);

  // Outro UID não vê o recibo do primeiro
  setActiveCacheUid('uid-admin-dme-02');
  assert.equal(getSyncReceipt('teachers', 'schoolId=esc-complexo-central-001|limit=200'), null);

  // Limpeza por UID não afecta guest nem outros UIDs
  setActiveCacheUid('uid-director-benguela-01');
  clearSyncReceiptsForCurrentUid();
  assert.equal(getSyncReceipt('teachers', 'schoolId=esc-complexo-central-001|limit=200'), null);
  setActiveCacheUid(null);
  assert.ok(getSyncReceipt('schools', 'all'), 'Limpeza de um UID não pode apagar recibo de guest');
});

test('Políticas Classe 1 / 2 / 3 e janela de TTL evitam leituras no F5 dentro do TTL', () => {
  setupBrowserMocks();
  setActiveCacheUid('uid-ttl-check');

  // Classe 1 (Catálogo / Estático): TTL longo >= 15 min
  assert.equal(getTableSyncPolicy('schools').tier, 1);
  assert.ok(getTableSyncPolicy('schools').ttlMs >= 15 * 60_000);
  assert.equal(getTableSyncPolicy('inide_materials').tier, 1);
  assert.equal(getTableSyncPolicy('stats').tier, 1);

  // Classe 2 (Operacional): TTL moderado
  assert.equal(getTableSyncPolicy('teachers').tier, 2);
  assert.equal(getTableSyncPolicy('students').tier, 2);
  assert.equal(getTableSyncPolicy('grades').tier, 2);
  assert.equal(getTableSyncPolicy('notificacoes_operacionais').tier, 2);

  // Classe 3 (Atos Oficiais / Críticos)
  assert.equal(getTableSyncPolicy('applications').tier, 3);
  assert.equal(getTableSyncPolicy('homologacoes').tier, 3);
  assert.equal(getTableSyncPolicy('declaracao_servico').tier, 3);
  assert.equal(getTableSyncPolicy('mini_pautas_trimestrais').tier, 3);
  assert.equal(getTableSyncPolicy('attendance_notes').tier, 3);
  assert.ok(Object.keys(TABLE_SYNC_POLICIES).length >= 30);

  const now = Date.now();
  recordSyncReceipt('inide_materials', {
    scopeId: 'all',
    cursorUpdatedAt: '2026-05-10T10:00:00.000Z',
    lastCheckedAt: now,
    count: 14,
  });
  assert.equal(isSyncReceiptFresh('inide_materials', 'all'), true, 'F5 dentro do TTL deve dar 0 requests');

  // Expirado além do TTL
  recordSyncReceipt('inide_materials', {
    scopeId: 'all',
    cursorUpdatedAt: '2026-05-10T10:00:00.000Z',
    lastCheckedAt: now - getTableSyncPolicy('inide_materials').ttlMs - 5_000,
    count: 14,
  });
  assert.equal(isSyncReceiptFresh('inide_materials', 'all'), false, 'Após TTL deve habilitar busca incremental');
});

test('Cursor updated_at é monotónico e escrita confirmada (200/201) alinha o recibo para o próximo F5', () => {
  setupBrowserMocks();
  setActiveCacheUid('uid-write-align');

  const maxIso = extractMaxUpdatedAtIso([
    { id: '1', updatedAt: '2026-05-09T08:00:00.000Z' },
    { id: '2', updated_at: '2026-05-10T14:22:00.000Z' },
    { id: '3', _updatedAt: Date.parse('2026-05-08T00:00:00.000Z') },
  ]);
  assert.equal(maxIso, '2026-05-10T14:22:00.000Z');

  recordSyncReceipt('applications', {
    scopeId: 'school-1',
    cursorUpdatedAt: '2026-05-10T14:22:00.000Z',
    count: 5,
  });

  // Tentativa com timestamp mais antigo não pode recuar o cursor
  recordSyncReceipt('applications', {
    scopeId: 'school-1',
    cursorUpdatedAt: '2026-05-01T00:00:00.000Z',
  });
  assert.equal(getSyncReceipt('applications', 'school-1')?.cursorUpdatedAt, '2026-05-10T14:22:00.000Z');

  // Marca como expirado/sujo e simula escrita confirmada (ex.: aprovação oficial)
  invalidateSyncReceipt('applications', 'school-1');
  assert.equal(isSyncReceiptFresh('applications', 'school-1'), false);

  const confirmedWriteIso = '2026-05-10T15:05:30.000Z';
  markSyncReceiptAfterWrite('applications', {
    docId: 'app-99',
    updatedAtIso: confirmedWriteIso,
    payloadHash: 'abc123',
  });

  const updatedScoped = getSyncReceipt('applications', 'school-1');
  const updatedAll = getSyncReceipt('applications', 'all');
  assert.equal(updatedScoped?.cursorUpdatedAt, confirmedWriteIso);
  assert.equal(updatedScoped?.remoteDirty, false);
  assert.equal(isSyncReceiptFresh('applications', 'school-1'), true);
  assert.equal(updatedAll?.cursorUpdatedAt, confirmedWriteIso);
  assert.ok(updatedScoped?.etag.startsWith('w_'));
});

test('Realtime e refresh explícito respeitam ZERO RESET (preservam cursor para busca estritamente incremental)', () => {
  const { dispatched } = setupBrowserMocks();
  setActiveCacheUid('uid-realtime-zero-reset');

  recordSyncReceipt('students', {
    scopeId: 'school-a',
    cursorUpdatedAt: '2026-05-10T09:00:00.000Z',
    count: 120,
  });

  // Caso A: Delta Realtime já aplicado cirurgicamente no cache local
  notifySyncReceiptRealtimeEvent('students', {
    updatedAtIso: '2026-05-10T09:12:00.000Z',
    appliedLocally: true,
  });
  const afterApplied = getSyncReceipt('students', 'school-a');
  assert.equal(afterApplied?.cursorUpdatedAt, '2026-05-10T09:12:00.000Z');
  assert.equal(afterApplied?.remoteDirty, false);
  assert.equal(isSyncReceiptFresh('students', 'school-a'), true);

  // Caso B: Evento Realtime remoto não aplicado localmente -> invalida SEM apagar cursor
  notifySyncReceiptRealtimeEvent('students', {
    appliedLocally: false,
  });
  const afterDirty = getSyncReceipt('students', 'school-a');
  assert.equal(afterDirty?.remoteDirty, true);
  assert.equal(afterDirty?.cursorUpdatedAt, '2026-05-10T09:12:00.000Z', 'Cursor não pode ser zerado');
  assert.equal(isSyncReceiptFresh('students', 'school-a'), false);

  // Caso C: Botão explícito de actualizar marca remoteDirty mantendo cursor e emite evento global
  recordSyncReceipt('students', {
    scopeId: 'school-a',
    cursorUpdatedAt: '2026-05-10T09:15:00.000Z',
  });
  triggerExplicitSyncRefresh(['students']);
  const afterManual = getSyncReceipt('students', 'school-a');
  assert.equal(afterManual?.remoteDirty, true);
  assert.equal(afterManual?.cursorUpdatedAt, '2026-05-10T09:15:00.000Z');
  assert.ok(
    dispatched.some((e) => e.type === FORCE_SYNC_REFRESH_EVENT),
    'Deve emitir evento sigre-force-sync-refresh'
  );
});

test('Regressão estática: zero reset, sem arrays pesados no localStorage do INIDE, Lotes B/C preservados e src/firebase.ts intacto', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const supabaseSync = read('src/utils/supabaseSync.ts');
  assert.match(supabaseSync, /isSyncReceiptFresh/);
  assert.match(supabaseSync, /recordSyncReceipt/);
  assert.match(supabaseSync, /markSyncReceiptAfterWrite/);
  assert.match(supabaseSync, /notifySyncReceiptRealtimeEvent/);
  assert.match(supabaseSync, /FORCE_SYNC_REFRESH_EVENT/);
  assert.match(supabaseSync, /fetchIncrementalRowsSince/);
  assert.match(supabaseSync, /resolveIncomingRecordAgainstDirty/);
  assert.doesNotMatch(supabaseSync, /firstChunkSize:\s*80/);

  const inidePage = read('src/components/pages/InideMaterialsPage.tsx');
  assert.match(inidePage, /getSwrCache/);
  assert.match(inidePage, /setSwrCache/);
  assert.match(inidePage, /isSyncReceiptFresh\('inide_materials'/);
  assert.doesNotMatch(inidePage, /localStorage\.setItem\([^)]*sigre_inide_materials/);

  const miniPauta = read('src/services/miniPautaWorkflowService.ts');
  assert.match(miniPauta, /isSyncReceiptFresh\('mini_pautas_trimestrais'/);
  assert.match(miniPauta, /isSyncReceiptFresh\('notificacoes_operacionais'/);
  assert.match(miniPauta, /fetchIncrementalRowsSince/);
  assert.match(miniPauta, /markSyncReceiptAfterWrite/);

  const absenceReports = read('src/utils/absenceReportStorage.ts');
  assert.match(absenceReports, /isSyncReceiptFresh\('attendance_notes'/);
  assert.match(absenceReports, /fetchIncrementalRowsSince/);
  assert.match(absenceReports, /markSyncReceiptAfterWrite/);

  const firestoreSync = read('src/utils/firestoreSync.ts');
  assert.match(firestoreSync, /isSyncReceiptFresh\(STATS_COL/);
  assert.match(firestoreSync, /recordSyncReceipt/);

  const appTsx = read('src/App.tsx');
  assert.match(appTsx, /isSyncReceiptFresh\('schools'/);
  assert.match(appTsx, /notifySyncReceiptRealtimeEvent/);

  // Guardrail crítico: src/firebase.ts intacto
  const firebaseTs = read('src/firebase.ts');
  assert.doesNotMatch(firebaseTs, /syncReceiptStore/);
  assert.match(firebaseTs, /firebase\/auth/);
});
