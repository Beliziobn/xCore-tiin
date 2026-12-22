import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('SIGRE Multi-Device Cloud Sync Integrity (5 Mandatory Rules)', () => {
  test('Rule 1: Strict cloud-confirmed writes with visible error signaling (no silent split-brain)', async () => {
    const efectividadeMod = await import('../utils/efectividadeStorage');
    assert.equal(typeof efectividadeMod.saveEfectividadeRecordAsync, 'function');

    const efecSrc = fs.readFileSync(path.resolve('src/utils/efectividadeStorage.ts'), 'utf8');
    assert.match(efecSrc, /const cloudRes = await saveEfectividadeToFirestore\(savedRecord\)/);
    assert.match(efecSrc, /if \(!cloudRes\.ok\)/);

    const syncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(syncSrc, /export interface CloudWriteResult/);
    assert.match(syncSrc, /sigre-cloud-write-error/);
    assert.match(syncSrc, /await awaitCloudWrite\(/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /sigre-cloud-write-error/);
    assert.match(appSrc, /cloud-write-error-alert/);
    assert.match(appSrc, /const res = await saveStudentToFirestore\(/);
    assert.match(appSrc, /const res = await saveDirectorToFirestore\(/);
  });

  test('Rule 2: Single unified cloud database active by default & server-only Firestore->Supabase migration', async () => {
    const supabaseMod = await import('../supabase');
    assert.equal(supabaseMod.getActiveCloudBackend(), 'firestore');
    assert.equal(typeof supabaseMod.hasSupabaseCredentials, 'function');

    const migrationSrc = fs.readFileSync(path.resolve('src/utils/supabaseMigration.ts'), 'utf8');
    assert.match(migrationSrc, /getDocsFromServer/);
    assert.doesNotMatch(migrationSrc, /localStorage\.getItem/);
    assert.doesNotMatch(migrationSrc, /readLocalArray/);
  });

  test('Rule 3: Exact server counts via getCountFromServer() and full pagination without 50-doc cutoff', () => {
    const rulesSrc = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    assert.match(rulesSrc, /request\.query\.limit == null/);
    assert.match(rulesSrc, /hasBoundedQueryLimit\(250\)/);

    const approvalsSrc = fs.readFileSync(path.resolve('src/components/pages/admin/AdminApprovalsPage.tsx'), 'utf8');
    assert.doesNotMatch(approvalsSrc, /Math\.max\(serverCounts\.total,\s*localTotal\)/);

    const authStorageSrc = fs.readFileSync(path.resolve('src/utils/authApprovalStorage.ts'), 'utf8');
    assert.match(authStorageSrc, /fetchCollectionCount\('applications'/);

    const efecPageSrc = fs.readFileSync(path.resolve('src/components/pages/DeclaracaoEfectividadePage.tsx'), 'utf8');
    assert.match(efecPageSrc, /fetchCollectionCount\('efectividade'/);
    assert.match(efecPageSrc, /serverTotalCount \?\? records\.length/);
  });

  test('Rule 4: Real-time subscriptions and global forced cloud sync trigger', async () => {
    const syncMod = await import('../utils/firestoreSync');
    assert.equal(typeof syncMod.forceCloudFullSync, 'function');

    const efecPageSrc = fs.readFileSync(path.resolve('src/components/pages/DeclaracaoEfectividadePage.tsx'), 'utf8');
    assert.match(efecPageSrc, /subscribeToEfectividade\(/);
    assert.match(efecPageSrc, /handleForceSyncEfectividade/);

    const navbarSrc = fs.readFileSync(path.resolve('src/components/Navbar.tsx'), 'utf8');
    assert.match(navbarSrc, /navbar-force-cloud-sync-btn/);
    assert.match(navbarSrc, /onForceCloudSync/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /handleForceCloudSync/);
    assert.match(appSrc, /onForceCloudSync=\{\(\) => void handleForceCloudSync\(\)\}/);
  });
});
