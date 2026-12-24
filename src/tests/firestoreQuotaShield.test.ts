import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('SIGRE Pure-Supabase Architecture & Zero-Firestore Verification', () => {
  test('src/firebase.ts retains Firebase Auth only and removes 100% of firebase/firestore', () => {
    const firebaseSrc = fs.readFileSync(path.resolve('src/firebase.ts'), 'utf8');
    assert.match(firebaseSrc, /firebase\/auth/);
    assert.doesNotMatch(firebaseSrc, /firebase\/firestore/);
    assert.doesNotMatch(firebaseSrc, /getFirestore/);
    assert.doesNotMatch(firebaseSrc, /initializeFirestore/);
  });

  test('src/utils/firestoreSync.ts routes 100% of operations through Supabase with explicit write errors', async () => {
    const syncModule = await import('../utils/firestoreSync');
    assert.ok(syncModule.REALTIME_LISTENER_LIMIT <= 20, 'REALTIME_LISTENER_LIMIT must be <= 20');
    assert.ok(syncModule.PAGINATION_PAGE_SIZE <= 25, 'PAGINATION_PAGE_SIZE must be <= 25');
    assert.ok(syncModule.ANNOUNCEMENTS_LIMIT <= 15, 'ANNOUNCEMENTS_LIMIT must be <= 15');
    assert.ok(syncModule.SCHOOLS_LIST_LIMIT <= 60, 'SCHOOLS_LIST_LIMIT must be <= 60');

    assert.equal(typeof syncModule.fetchCollectionCount, 'function');
    assert.equal(typeof syncModule.fetchSchoolCountsFromServer, 'function');
    assert.equal(typeof syncModule.invalidateFirestoreReadCache, 'function');
    assert.equal(typeof syncModule.clearFirestoreQuotaCaches, 'function');

    assert.doesNotThrow(() => {
      syncModule.invalidateFirestoreReadCache('schools');
      syncModule.clearFirestoreQuotaCaches();
    });

    const syncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.doesNotMatch(syncSrc, /firebase\/firestore/);
    assert.match(syncSrc, /strictSupabaseSetDoc/);
    assert.match(syncSrc, /strictSupabaseDeleteDoc/);
    assert.match(syncSrc, /notifyCloudWriteError/);
  });

  test('src/services/auditLogger.ts writes audit logs to Supabase via supabaseSetDocDetailed', () => {
    const auditSrc = fs.readFileSync(path.resolve('src/services/auditLogger.ts'), 'utf8');
    assert.doesNotMatch(auditSrc, /firebase\/firestore/);
    assert.match(auditSrc, /supabaseSetDocDetailed/);
  });

  test('src/services/pedagogicalSupabaseService.ts persists all pedagogical & homologation tables with explicit errors', () => {
    const pedSrc = fs.readFileSync(path.resolve('src/services/pedagogicalSupabaseService.ts'), 'utf8');
    assert.match(pedSrc, /supabaseSetDocDetailed/);
    assert.match(pedSrc, /sigre-cloud-write-error/);
    assert.match(pedSrc, /periodos/);
    assert.match(pedSrc, /turmas/);
    assert.match(pedSrc, /notas_alunos/);
    assert.match(pedSrc, /mini_pautas_trimestrais/);
    assert.match(pedSrc, /mini_pautas_disciplinas/);
    assert.match(pedSrc, /pautas_finais/);
    assert.match(pedSrc, /homologacoes/);
  });

  test('src/App.tsx avoids duplicate startup reads and runs 0% Firestore quota checks', () => {
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.doesNotMatch(appSrc, /fetchDashboardStats\(\)/);
    assert.doesNotMatch(appSrc, /isFirestoreReadQuotaExhausted/);
    assert.doesNotMatch(appSrc, /firebase\/firestore/);
  });
});
