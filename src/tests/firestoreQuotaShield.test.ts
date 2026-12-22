import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Firestore Quota-Shield Rigorous Configuration', () => {
  test('src/firebase.ts enables persistentLocalCache with multi-tab manager and 50MB IndexedDB budget', () => {
    const firebaseSrc = fs.readFileSync(path.resolve('src/firebase.ts'), 'utf8');
    assert.match(firebaseSrc, /persistentLocalCache/);
    assert.match(firebaseSrc, /persistentMultipleTabManager/);
    assert.match(firebaseSrc, /persistentSingleTabManager/);
    assert.match(firebaseSrc, /PERSISTENT_CACHE_SIZE_BYTES\s*=\s*50\s*\*\s*1024\s*\*\s*1024/);
    assert.match(firebaseSrc, /cacheSizeBytes:\s*PERSISTENT_CACHE_SIZE_BYTES/);
  });

  test('src/utils/firestoreSync.ts enforces strict bounded query limits and getCountFromServer counts', async () => {
    const syncModule = await import('../utils/firestoreSync');
    assert.ok(syncModule.REALTIME_LISTENER_LIMIT <= 20, 'REALTIME_LISTENER_LIMIT must be <= 20');
    assert.ok(syncModule.PAGINATION_PAGE_SIZE <= 25, 'PAGINATION_PAGE_SIZE must be <= 25');
    assert.ok(syncModule.ANNOUNCEMENTS_LIMIT <= 15, 'ANNOUNCEMENTS_LIMIT must be <= 15');
    assert.ok(syncModule.SCHOOLS_LIST_LIMIT <= 60, 'SCHOOLS_LIST_LIMIT must be <= 60');

    assert.equal(typeof syncModule.fetchCollectionCount, 'function');
    assert.equal(typeof syncModule.fetchSchoolCountsFromServer, 'function');
    assert.equal(typeof syncModule.invalidateFirestoreReadCache, 'function');
    assert.equal(typeof syncModule.clearFirestoreQuotaCaches, 'function');

    // Ensure cache helpers execute cleanly even without browser storage
    assert.doesNotThrow(() => {
      syncModule.invalidateFirestoreReadCache('schools');
      syncModule.clearFirestoreQuotaCaches();
    });

    const syncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(syncSrc, /getCountFromServer\(/);
    assert.match(syncSrc, /ensureLiveSubscription\(/);
    assert.match(syncSrc, /hydrateOnceWithTtl\(/);
    assert.match(syncSrc, /shouldSkipUnchangedWrite\(/);
    assert.match(syncSrc, /STATS_FLUSH_DEBOUNCE_MS/);
    // Ensure redundant 200-doc mini-pauta backfill burst was removed
    assert.doesNotMatch(syncSrc, /fetchMiniPautasFromFirestore\(200\)/);
  });

  test('src/services/auditLogger.ts skips Firestore writes for routine INFO events', () => {
    const auditSrc = fs.readFileSync(path.resolve('src/services/auditLogger.ts'), 'utf8');
    assert.match(auditSrc, /shouldPersistToFirestore/);
    assert.match(auditSrc, /logItem\.severity !== 'INFO'/);
  });

  test('src/App.tsx avoids duplicate startup reads for stats/dashboard and schools', () => {
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.doesNotMatch(appSrc, /fetchDashboardStats\(\)/);
    assert.match(appSrc, /sigre_schools_fs_hydrated_at/);
  });
});
