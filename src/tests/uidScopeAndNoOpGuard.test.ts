import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GUEST_CACHE_UID,
  buildScopedStorageKey,
  getActiveCacheUid,
  setActiveCacheUid,
} from '../utils/cacheScope';
import {
  clearAllConfirmedDocHashes,
  computeNormalizedPayloadHash,
  isNoOpWrite,
  isOfficialActWrite,
  recordConfirmedDocHash,
} from '../utils/writeNoOpGuard';
import { buildIdbKey } from '../services/idbCache';
import { buildSwrKey, findSwrRecordById, upsertSwrRecord } from '../utils/swrCache';

describe('Lote B — UID Cache Scope, No-Op Guard, Single-Flight & Double-Write Fix', () => {
  test('UID scope defaults to guest, prefixes IDB/SWR/draft keys, and isolates accounts', () => {
    setActiveCacheUid(null);
    assert.equal(getActiveCacheUid(), GUEST_CACHE_UID);
    assert.equal(buildScopedStorageKey('ucore_teacher_draft_v1'), 'guest::ucore_teacher_draft_v1');
    assert.ok(buildIdbKey('schools', 'all').startsWith('swr:guest:schools:'));
    assert.ok(buildSwrKey('schools').startsWith('guest::schools::'));

    setActiveCacheUid('usr-director-01');
    assert.equal(getActiveCacheUid(), 'usr-director-01');
    assert.equal(buildScopedStorageKey('ucore_teacher_draft_v1'), 'usr-director-01::ucore_teacher_draft_v1');
    assert.ok(buildIdbKey('schools', 'all').startsWith('swr:usr-director-01:schools:'));
    assert.ok(buildSwrKey('schools').startsWith('usr-director-01::schools::'));

    upsertSwrRecord('teachers', { id: 'prof-iso-1', nomeCompleto: 'Prof. Conta A' });
    assert.equal(findSwrRecordById<any>('teachers', 'prof-iso-1')?.nomeCompleto, 'Prof. Conta A');

    // Switching account must isolate L1 cache immediately
    setActiveCacheUid('usr-teacher-02');
    assert.equal(findSwrRecordById<any>('teachers', 'prof-iso-1'), null);

    setActiveCacheUid(null);
  });

  test('No-Op Guard strips ONLY updatedAt/_updatedAt and detects real changes', () => {
    setActiveCacheUid('usr-editor-1');
    clearAllConfirmedDocHashes();

    const baseDoc = {
      id: 'prof-10',
      nomeCompleto: 'Maria Silva',
      telefone: '923000111',
      updatedAt: '2026-12-29T10:00:00.000Z',
      _updatedAt: 1735466400000,
    };
    const sameContentDifferentTs = {
      ...baseDoc,
      updatedAt: '2026-12-29T11:30:00.000Z',
      _updatedAt: 1735471800000,
    };
    const editedDoc = {
      ...sameContentDifferentTs,
      telefone: '923000222',
    };

    assert.equal(
      computeNormalizedPayloadHash(baseDoc),
      computeNormalizedPayloadHash(sameContentDifferentTs)
    );
    assert.notEqual(
      computeNormalizedPayloadHash(baseDoc),
      computeNormalizedPayloadHash(editedDoc)
    );

    recordConfirmedDocHash('teachers', 'prof-10', baseDoc);
    assert.equal(isNoOpWrite('teachers', 'prof-10', sameContentDifferentTs), true);
    assert.equal(isNoOpWrite('teachers', 'prof-10', editedDoc), false);

    // Non-volatile timestamp-like fields (e.g. criadoEm) must NOT be ignored
    const changedCreatedAt = { ...sameContentDifferentTs, criadoEm: '2026-01-01' };
    assert.equal(isNoOpWrite('teachers', 'prof-10', changedCreatedAt), false);

    setActiveCacheUid(null);
  });

  test('No-Op Guard NEVER blocks official acts (matrículas, emissões, aprovações, trancamentos)', () => {
    setActiveCacheUid('usr-official-1');
    clearAllConfirmedDocHashes();

    const officialTables = [
      'applications',
      'quick_requests',
      'declaracao_servico',
      'efectividade',
      'student_attendance',
      'teacher_attendance',
      'guias_ferias',
      'guias_colocacao',
    ];
    for (const tbl of officialTables) {
      const rec = { id: 'act-1', status: 'pendente', nome: 'Teste' };
      assert.equal(isOfficialActWrite(tbl, rec), true, `Expected ${tbl} to be treated as official act`);
      recordConfirmedDocHash(tbl, 'act-1', rec);
      assert.equal(isNoOpWrite(tbl, 'act-1', rec), false, `No-op guard must never block ${tbl}`);
    }

    // Mini-pauta in rascunho can be deduplicated, but submetida/homologada/locked MUST NEVER be blocked
    const draftPauta = { id: 'mp-1', status: 'rascunho', rows: [{ id: 's1', mac: 12 }] };
    recordConfirmedDocHash('mini_pautas', 'mp-1', draftPauta);
    assert.equal(isNoOpWrite('mini_pautas', 'mp-1', { ...draftPauta, _updatedAt: Date.now() }), true);

    const submittedPauta = { ...draftPauta, status: 'submetida' };
    assert.equal(isOfficialActWrite('mini_pautas', submittedPauta), true);
    assert.equal(isNoOpWrite('mini_pautas', 'mp-1', submittedPauta), false);

    const lockedRecord = { id: 'rec-lock', isLocked: true };
    assert.equal(isOfficialActWrite('students', lockedRecord), true);

    setActiveCacheUid(null);
  });

  test('Double-write fix in TeacherCompleteProfileCard and single-flight in supabaseSync', () => {
    const profileCardSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/profile/TeacherCompleteProfileCard.tsx'),
      'utf-8'
    );
    assert.ok(
      profileCardSrc.includes('saveTeacher(stampedMerged, actorName, { skipRemoteSync: true })'),
      'TeacherCompleteProfileCard must pass skipRemoteSync: true to prevent duplicate Supabase writes'
    );

    const supabaseSyncSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/utils/supabaseSync.ts'),
      'utf-8'
    );
    assert.ok(supabaseSyncSrc.includes('const dedupeKey = `count::${buildSwrKey(table,'));
    assert.ok(supabaseSyncSrc.includes('const dedupeKey = `page::${buildSwrKey(table,'));
    assert.ok(supabaseSyncSrc.includes('isNoOpWrite(table, cleanId'));
  });
});
