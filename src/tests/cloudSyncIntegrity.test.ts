import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('SIGRE Multi-Device Cloud Sync Integrity (100% Supabase)', () => {
  test('Rule 1: Strict cloud-confirmed writes with visible error signaling (no silent split-brain)', async () => {
    const efectividadeMod = await import('../utils/efectividadeStorage');
    assert.equal(typeof efectividadeMod.saveEfectividadeRecordAsync, 'function');

    const efecSrc = fs.readFileSync(path.resolve('src/utils/efectividadeStorage.ts'), 'utf8');
    assert.match(efecSrc, /const cloudRes = await saveEfectividadeToFirestore\(savedRecord\)/);
    assert.match(efecSrc, /if \((?:!)?cloudRes\.ok\)/);

    const syncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(syncSrc, /export interface CloudWriteResult/);
    assert.match(syncSrc, /sigre-cloud-write-error/);
    assert.match(syncSrc, /await awaitCloudWrite\(/);
    assert.match(syncSrc, /strictSupabaseSetDoc/);
    assert.match(syncSrc, /strictSupabaseDeleteDoc/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /sigre-cloud-write-error/);
    assert.match(appSrc, /setCloudWriteErrorBanner/);
    assert.match(appSrc, /useSaveFeedback/);
    assert.match(appSrc, /const res = await saveStudentToFirestore\(/);
    assert.match(appSrc, /const res = await saveDirectorToFirestore\(/);
  });

  test('Rule 2: 100% Supabase backend active by default with 0% Cloud Firestore usage', async () => {
    const supabaseMod = await import('../supabase');
    assert.equal(supabaseMod.getActiveCloudBackend(), 'supabase');
    assert.equal(typeof supabaseMod.hasSupabaseCredentials, 'function');

    const supabaseSrc = fs.readFileSync(path.resolve('src/supabase.ts'), 'utf8');
    assert.match(supabaseSrc, /eventsPerSecond:\s*10/);

    const firebaseSrc = fs.readFileSync(path.resolve('src/firebase.ts'), 'utf8');
    assert.doesNotMatch(firebaseSrc, /firebase\/firestore/);

    const migrationSrc = fs.readFileSync(path.resolve('src/utils/supabaseMigration.ts'), 'utf8');
    assert.doesNotMatch(migrationSrc, /firebase\/firestore/);
    assert.doesNotMatch(migrationSrc, /localStorage\.getItem/);
  });

  test('Rule 3: Exact server counts via Supabase and consistent status/school filters', () => {
    const approvalsSrc = fs.readFileSync(path.resolve('src/components/pages/admin/AdminApprovalsPage.tsx'), 'utf8');
    assert.doesNotMatch(approvalsSrc, /Math\.max\(serverCounts\.total,\s*localTotal\)/);
    assert.doesNotMatch(approvalsSrc, /firebase\/firestore/);
    assert.match(approvalsSrc, /indeferido/);
    assert.match(approvalsSrc, /indefinido/);

    const authStorageSrc = fs.readFileSync(path.resolve('src/utils/authApprovalStorage.ts'), 'utf8');
    assert.match(authStorageSrc, /fetchCollectionCount\('applications'/);
    assert.doesNotMatch(authStorageSrc, /firebase\/firestore/);

    const efecPageSrc = fs.readFileSync(path.resolve('src/components/pages/DeclaracaoEfectividadePage.tsx'), 'utf8');
    assert.match(efecPageSrc, /fetchCollectionCount\('efectividade'/);
    assert.match(efecPageSrc, /serverTotalCount \?\? records\.length/);
  });

  test('Rule 4: Resilient Supabase Realtime (INSERT/UPDATE/DELETE, reconnect & 180s lightweight fallback)', async () => {
    const syncMod = await import('../utils/firestoreSync');
    assert.equal(typeof syncMod.forceCloudFullSync, 'function');

    const supaSyncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(supaSyncSrc, /SUPABASE_FALLBACK_POLL_MS\s*=\s*(?:180_000|300_000)/);
    assert.match(supaSyncSrc, /CHANNEL_ERROR/);
    assert.match(supaSyncSrc, /TIMED_OUT/);
    assert.match(supaSyncSrc, /CLOSED/);
    assert.match(supaSyncSrc, /SUBSCRIBED/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /payload\.eventType === 'INSERT'/);
    assert.match(appSrc, /payload\.eventType === 'UPDATE'/);
    assert.match(appSrc, /payload\.eventType === 'DELETE'/);
    assert.match(appSrc, /SUPABASE_FALLBACK_POLL_MS/);
    assert.match(appSrc, /handleForceCloudSync/);
    assert.match(appSrc, /onForceCloudSync=\{(?:\(\) => void handleForceCloudSync\(\)|stableForceCloudSync)\}/);

    const rlsSql = fs.readFileSync(path.resolve('supabase/fix_rls_and_realtime.sql'), 'utf8');
    assert.match(rlsSql, /REPLICA IDENTITY FULL/);
  });

  test('Rule 5: Performance optimizations (Lazy loading, surgical Realtime, image <40KB, visual pagination)', async () => {
    const imgMod = await import('../utils/imageCompressor');
    assert.equal(imgMod.MAX_INLINE_IMAGE_BYTES, 40 * 1024);
    assert.equal(typeof imgMod.compressImageFileToDataUrl, 'function');
    assert.equal(typeof imgMod.sanitizeOversizedBase64InRecord, 'function');
    assert.equal(typeof imgMod.stripHeavyFieldsForList, 'function');

    // Sanitizer must strip oversized Base64 strings (> 40KB) while keeping small avatars & URLs
    const hugeBase64 = 'data:image/png;base64,' + 'A'.repeat(100_000);
    const smallAvatar = 'data:image/jpeg;base64,' + 'B'.repeat(2_000);
    const sanitized = imgMod.sanitizeOversizedBase64InRecord({
      foto: smallAvatar,
      anexoDocumento: hugeBase64,
      url: 'https://example.com/photo.jpg',
    });
    assert.equal(sanitized.foto, smallAvatar);
    assert.equal(sanitized.anexoDocumento, undefined);
    assert.equal(sanitized.url, 'https://example.com/photo.jpg');

    // Dashboard scope loads 0 heavy collections at boot (uses exact server counts instead)
    const firestoreSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(firestoreSyncSrc, /return new Set<string>\(\)/);

    // Visual pagination present on heavy list pages
    for (const pagePath of [
      'src/components/pages/admin/AdminStudentsPage.tsx',
      'src/components/pages/director/DirectorStudentsPage.tsx',
      'src/components/pages/admin/AdminTeachersPage.tsx',
      'src/components/pages/director/DirectorTeachersPage.tsx',
      'src/components/pages/admin/AdminApprovalsPage.tsx',
      'src/components/pages/director/DirectorApprovalsPage.tsx',
      'src/components/pages/director/DirectorPautasPage.tsx',
    ]) {
      const src = fs.readFileSync(path.resolve(pagePath), 'utf8');
      assert.match(src, /PaginationControls/, `Missing PaginationControls in ${pagePath}`);
    }
  });
});
