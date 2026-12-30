import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildOfficialActIdempotencyKey,
  clearAllDirtyBufferMemoryForTests,
  deleteScopedDraftIdb,
  flushAllDirtyEdits,
  flushDirtyEntry,
  getDirtyEntry,
  guardIncomingListWithDirtyBuffer,
  loadScopedDraftIdb,
  resolveDirtyConflict,
  resolveIncomingRecordAgainstDirty,
  runOfficialActImmediate,
  saveScopedDraftIdb,
  stageDirtyEdit,
} from '../services/localWriteBehindStore';
import { setActiveCacheUid } from '../utils/cacheScope';

const ROOT = process.cwd();

function setupMockWindowAndStorage() {
  const storageMap = new Map<string, string>();
  const dispatchedEvents: Array<{ type: string; detail: any }> = [];

  const mockLocalStorage = {
    get length() {
      return storageMap.size;
    },
    key(index: number) {
      return Array.from(storageMap.keys())[index] ?? null;
    },
    getItem(key: string) {
      return storageMap.has(key) ? storageMap.get(key)! : null;
    },
    setItem(key: string, value: string) {
      storageMap.set(key, String(value));
    },
    removeItem(key: string) {
      storageMap.delete(key);
    },
    clear() {
      storageMap.clear();
    },
  };

  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).window = {
    localStorage: mockLocalStorage,
    addEventListener: () => {},
    dispatchEvent: (ev: any) => {
      dispatchedEvents.push({ type: ev?.type, detail: ev?.detail });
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

  return { storageMap, dispatchedEvents };
}

test('Lote C — UID-scoped drafts isolate accounts, fallback to guest, and keep only lightweight metadata in localStorage', async () => {
  const { storageMap } = setupMockWindowAndStorage();
  clearAllDirtyBufferMemoryForTests();

  // Guest fallback
  setActiveCacheUid(null);
  await saveScopedDraftIdb('quick_services_wizard', {
    fullName: 'Cidadao Guest',
    heavyAttachment: 'X'.repeat(2048),
  });
  const guestDraft = await loadScopedDraftIdb<any>('quick_services_wizard');
  assert.equal(guestDraft?.fullName, 'Cidadao Guest');

  // Verify localStorage only stores lightweight metadata pointer, never the heavy payload
  const metaKeys = Array.from(storageMap.keys()).filter((k) =>
    k.includes('sigre_draft_meta_v1::quick_services_wizard')
  );
  assert.equal(metaKeys.length, 1);
  assert.ok(metaKeys[0].includes('guest'));
  const rawMeta = storageMap.get(metaKeys[0]) || '';
  assert.ok(rawMeta.length < 100, `expected tiny metadata in localStorage, got ${rawMeta.length} bytes`);
  assert.ok(!rawMeta.includes('heavyAttachment'));

  // Switch to UID A -> cannot see guest draft
  setActiveCacheUid('uid-prof-A');
  assert.equal(await loadScopedDraftIdb('quick_services_wizard'), null);

  await saveScopedDraftIdb('quick_services_wizard', { fullName: 'Docente A' });
  assert.equal((await loadScopedDraftIdb<any>('quick_services_wizard'))?.fullName, 'Docente A');

  // Switch to UID B -> isolated from UID A
  setActiveCacheUid('uid-prof-B');
  assert.equal(await loadScopedDraftIdb('quick_services_wizard'), null);

  // Delete clears metadata pointer
  setActiveCacheUid('uid-prof-A');
  await deleteScopedDraftIdb('quick_services_wizard');
  assert.equal(await loadScopedDraftIdb('quick_services_wizard'), null);
});

test('Lote C — dirty_buffer coalesces rapid edits into 1 write and cancels no-op revert to baseSnapshot', async () => {
  setupMockWindowAndStorage();
  clearAllDirtyBufferMemoryForTests();
  setActiveCacheUid('uid-editor-1');

  const baseSnapshot = {
    id: 'teacher-42',
    name: 'Maria Silva',
    phone: '923000001',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };

  let flushCalls = 0;
  let lastFlushedPayload: Record<string, any> | null = null;
  const executor = async (_table: string, _docId: string, payload: Record<string, any>) => {
    flushCalls += 1;
    lastFlushedPayload = payload;
    return { ok: true, data: payload };
  };

  // 1) Rapid edits coalesce into a single buffered entry
  for (let i = 1; i <= 5; i += 1) {
    const res = await stageDirtyEdit({
      table: 'teachers',
      docId: 'teacher-42',
      baseSnapshot,
      payload: { ...baseSnapshot, phone: `92300000${i + 1}` },
      debounceMs: 60,
      maxWaitMs: 300,
      executor,
    });
    assert.equal(res.status, 'buffered');
  }

  assert.equal(flushCalls, 0, 'edits should still be coalescing before debounce elapses');
  assert.ok(getDirtyEntry('teachers', 'teacher-42'));

  // Wait for debounce flush
  await new Promise((r) => setTimeout(r, 110));
  assert.equal(flushCalls, 1, '5 rapid edits must coalesce into exactly 1 server write');
  assert.equal(lastFlushedPayload?.phone, '923000006');
  assert.equal(getDirtyEntry('teachers', 'teacher-42'), null, 'dirty entry cleared after confirmed flush');

  // 2) Edit and then revert to baseSnapshot -> noop_cancelled, 0 server writes
  const prevCalls = flushCalls;
  await stageDirtyEdit({
    table: 'teachers',
    docId: 'teacher-42',
    baseSnapshot,
    payload: { ...baseSnapshot, phone: '999999999' },
    debounceMs: 150,
    executor,
  });
  assert.ok(getDirtyEntry('teachers', 'teacher-42'));

  const revertRes = await stageDirtyEdit({
    table: 'teachers',
    docId: 'teacher-42',
    baseSnapshot,
    payload: { ...baseSnapshot, updatedAt: '2026-12-29T12:00:00.000Z' },
    debounceMs: 150,
    executor,
  });
  assert.equal(revertRes.status, 'noop_cancelled');
  assert.equal(getDirtyEntry('teachers', 'teacher-42'), null);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(flushCalls, prevCalls, 'reverted edit must send 0 network writes');
});

test('Lote C — Guardrail 3: official acts NEVER enter dirty_buffer and dispatch immediately with idempotencyKey', async () => {
  setupMockWindowAndStorage();
  clearAllDirtyBufferMemoryForTests();
  setActiveCacheUid('uid-oficial-1');

  const dispatched: Array<{ table: string; docId: string; payload: Record<string, any> }> = [];
  const executor = async (table: string, docId: string, payload: Record<string, any>) => {
    dispatched.push({ table, docId, payload });
    return { ok: true, data: payload };
  };

  const officialCases: Array<{ table: string; docId: string; payload: Record<string, any> }> = [
    { table: 'applications', docId: 'mat-1', payload: { id: 'mat-1', studentName: 'João' } },
    { table: 'declaracao_servico', docId: 'dec-1', payload: { id: 'dec-1', tipo: 'Serviço' } },
    { table: 'quick_requests', docId: 'qr-1', payload: { id: 'qr-1', status: 'Pendente' } },
    { table: 'student_attendance', docId: 'att-1', payload: { id: 'att-1', isLocked: true } },
    { table: 'mini_pautas', docId: 'mp-1', payload: { id: 'mp-1', status: 'submetida' } },
  ];

  for (const c of officialCases) {
    const res = await stageDirtyEdit({
      table: c.table,
      docId: c.docId,
      payload: c.payload,
      debounceMs: 5_000,
      executor,
    });
    assert.equal(res.status, 'official_immediate', `${c.table} must dispatch immediately`);
    assert.ok(res.idempotencyKey && res.idempotencyKey.startsWith('act-'), 'must stamp idempotencyKey');
    assert.equal(getDirtyEntry(c.table, c.docId), null, `${c.table} must never remain in dirty_buffer`);
  }

  assert.equal(dispatched.length, officialCases.length);
  for (const item of dispatched) {
    assert.ok(typeof item.payload.idempotencyKey === 'string' && item.payload.idempotencyKey.length > 8);
  }

  // Concurrent double-click deduplication via runOfficialActImmediate
  let execCount = 0;
  const payload = { id: 'dec-99', nome: 'Ana', tipo: 'Serviço' };
  const key1 = buildOfficialActIdempotencyKey('public-declaration', payload);
  const key2 = buildOfficialActIdempotencyKey('public-declaration', payload);
  assert.equal(key1, key2);

  const [r1, r2] = await Promise.all([
    runOfficialActImmediate('public-declaration', payload, async (k) => {
      execCount += 1;
      await new Promise((r) => setTimeout(r, 30));
      return { ok: true, key: k };
    }),
    runOfficialActImmediate('public-declaration', payload, async (k) => {
      execCount += 1;
      await new Promise((r) => setTimeout(r, 30));
      return { ok: true, key: k };
    }),
  ]);
  assert.equal(execCount, 1, 'concurrent identical official act must deduplicate in-flight');
  assert.equal(r1.key, r2.key);
});

test('Lote C — conflict guard by updated_at never silently overwrites pending local dirty edits', async () => {
  const { dispatchedEvents } = setupMockWindowAndStorage();
  clearAllDirtyBufferMemoryForTests();
  setActiveCacheUid('uid-conflict-1');

  const baseSnapshot = {
    id: 'turma-10A',
    name: '10ª Classe A',
    room: 'Sala 01',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };

  // Stage a local edit (not flushed yet)
  await stageDirtyEdit({
    table: 'classes',
    docId: 'turma-10A',
    baseSnapshot,
    payload: { ...baseSnapshot, room: 'Sala 05 (Local)' },
    debounceMs: 10_000,
  });

  // Case 1: Stale remote payload (older/equal updated_at) -> preserve_local silently without conflict
  const staleRes = resolveIncomingRecordAgainstDirty('classes', {
    ...baseSnapshot,
    room: 'Sala 01',
    updatedAt: '2026-12-20T10:00:00.000Z',
  });
  assert.equal(staleRes.action, 'preserve_local');
  assert.equal(staleRes.record.room, 'Sala 05 (Local)');
  assert.equal(dispatchedEvents.length, 0);

  // Case 2: Newer conflicting remote payload -> conflict_preserve_local + emits sigre-sync-conflict
  const newerRemote = {
    id: 'turma-10A',
    name: '10ª Classe A',
    room: 'Sala 99 (Outro Utilizador)',
    updatedAt: '2026-12-20T10:05:00.000Z',
  };
  const conflictRes = resolveIncomingRecordAgainstDirty('classes', newerRemote);
  assert.equal(conflictRes.action, 'conflict_preserve_local');
  assert.equal(conflictRes.record.room, 'Sala 05 (Local)', 'must NEVER silently overwrite local edit');
  assert.equal(getDirtyEntry('classes', 'turma-10A')?.status, 'conflict');
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].type, 'sigre-sync-conflict');

  // Guarding a full list snapshot also preserves local dirty edit and local-only dirty rows
  await stageDirtyEdit({
    table: 'classes',
    docId: 'turma-local-only',
    payload: { id: 'turma-local-only', name: '11ª B', room: 'Sala 12' },
    debounceMs: 10_000,
  });
  const guardedList = guardIncomingListWithDirtyBuffer('classes', [newerRemote]);
  assert.equal(guardedList.length, 2);
  assert.equal(guardedList.find((c) => c.id === 'turma-10A')?.room, 'Sala 05 (Local)');
  assert.ok(guardedList.find((c) => c.id === 'turma-local-only'));

  // Explicit resolution: keep_local marks entry dirty again and advances baseUpdatedAtMs
  const kept = resolveDirtyConflict('classes', 'turma-10A', 'keep_local');
  assert.equal(kept?.room, 'Sala 05 (Local)');
  assert.equal(getDirtyEntry('classes', 'turma-10A')?.status, 'dirty');

  // Flush all dirty edits clears both entries
  const flushedIds: string[] = [];
  const flushSummary = await flushAllDirtyEdits(async (_t, id, payload) => {
    flushedIds.push(id);
    return { ok: true, data: payload };
  });
  assert.equal(flushSummary.flushed, 2);
  assert.equal(flushSummary.failed, 0);
  assert.equal(getDirtyEntry('classes', 'turma-10A'), null);

  // Explicit resolution: accept_remote clears dirty entry and returns remote payload
  await stageDirtyEdit({
    table: 'classes',
    docId: 'turma-20B',
    baseSnapshot: { id: 'turma-20B', room: 'A', updatedAt: '2026-12-20T08:00:00.000Z' },
    payload: { id: 'turma-20B', room: 'B' },
    debounceMs: 10_000,
  });
  resolveIncomingRecordAgainstDirty('classes', {
    id: 'turma-20B',
    room: 'C (Servidor)',
    updatedAt: '2026-12-20T09:00:00.000Z',
  });
  const accepted = resolveDirtyConflict('classes', 'turma-20B', 'accept_remote');
  assert.equal(accepted?.room, 'C (Servidor)');
  assert.equal(getDirtyEntry('classes', 'turma-20B'), null);

  // Case 3: Matching remote hash clears dirty cleanly
  await stageDirtyEdit({
    table: 'classes',
    docId: 'turma-30C',
    baseSnapshot: { id: 'turma-30C', room: 'Old' },
    payload: { id: 'turma-30C', room: 'New' },
    debounceMs: 10_000,
  });
  const matched = resolveIncomingRecordAgainstDirty('classes', {
    id: 'turma-30C',
    room: 'New',
    updatedAt: '2026-12-20T11:00:00.000Z',
  });
  assert.equal(matched.action, 'accept_remote');
  assert.equal(getDirtyEntry('classes', 'turma-30C'), null);

  // flushDirtyEntry returns null when already clean
  assert.equal(await flushDirtyEntry('classes', 'turma-30C'), null);
});

test('Lote C — static integration contracts across server, supabaseSync, and draft forms', () => {
  const demandsSrc = fs.readFileSync(path.join(ROOT, 'server/demandsAndPortalRoutes.ts'), 'utf8');
  assert.match(demandsSrc, /publicDeclIdempotencyMap/);
  assert.match(demandsSrc, /x-idempotency-key/i);
  assert.match(demandsSrc, /idempotent:\s*true/);

  const syncSrc = fs.readFileSync(path.join(ROOT, 'src/utils/supabaseSync.ts'), 'utf8');
  assert.match(syncSrc, /guardIncomingListWithDirtyBuffer/);
  assert.match(syncSrc, /resolveIncomingRecordAgainstDirty/);
  assert.match(syncSrc, /buildOfficialActIdempotencyKey/);
  assert.match(syncSrc, /registerDirtyFlushExecutor/);
  assert.match(syncSrc, /export function supabaseStageDirtyEdit/);

  const quickViewSrc = fs.readFileSync(path.join(ROOT, 'src/components/QuickServicesView.tsx'), 'utf8');
  assert.match(quickViewSrc, /saveScopedDraftIdb/);
  assert.match(quickViewSrc, /loadScopedDraftIdb/);
  assert.match(quickViewSrc, /X-Idempotency-Key/);
  assert.match(quickViewSrc, /buildOfficialActIdempotencyKey/);

  const vagaSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/pages/CadastroDocenteVagaSection.tsx'),
    'utf8'
  );
  assert.match(vagaSrc, /saveScopedDraftIdb/);
  assert.match(vagaSrc, /loadScopedDraftIdb/);

  const quickPageSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/pages/QuickServicesPage.tsx'),
    'utf8'
  );
  assert.match(quickPageSrc, /saveScopedDraftIdb/);
  assert.match(quickPageSrc, /loadScopedDraftIdb/);
});
