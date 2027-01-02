import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('SIGRE Live-Site Access Unlock & Auth Resilience', () => {
  test('public/version.json disables strict supabaseFirebaseAuth so static live-site institutional users never hit AUTH_REQUIRED', () => {
    const versionJson = JSON.parse(fs.readFileSync(path.resolve('public/version.json'), 'utf8'));
    assert.equal(versionJson.ok, true);
    assert.equal(versionJson.supabaseFirebaseAuth, false);
    assert.ok(String(versionJson.supabaseUrl || '').startsWith('https://'));
    assert.ok(String(versionJson.supabaseAnonKey || '').length > 10);
  });

  test('src/supabase.ts prevents stale localStorage firebaseJwtAuth:true traps on static hosts and auto-heals bidirectionally', () => {
    const src = fs.readFileSync(path.resolve('src/supabase.ts'), 'utf8');
    // Static hosts without Express never trust stale localStorage firebaseJwtAuth:true before /version.json confirms
    assert.match(src, /if \(!isExpressApiAvailable\(\)\) return false;/);
    // configureSupabaseRuntime tracks firebaseJwtAuth changes so sigre-supabase-ready fires on heal
    assert.match(src, /prevJwt !== nextJwt/);
    // Bidirectional auto-heal checks both true and false from /version.json
    assert.match(src, /d\?\.supabaseFirebaseAuth === true \|\| d\?\.supabaseFirebaseAuth === false/);
  });

  test('AuthPage.tsx and firestoreSync.ts fetch cloud records and allVerifiers even for Master Admin on static live sites', () => {
    const authSrc = fs.readFileSync(path.resolve('src/components/pages/AuthPage.tsx'), 'utf8');
    // Master Admin must NOT be skipped during cloud lookup on static hosts
    assert.doesNotMatch(authSrc, /if \(!isMasterAdmin && !accountLookup\.wasDeletedByAdmin && !isAccountDeleted\(cleanEmail\)\)/);
    assert.match(authSrc, /if \(isMasterAdmin \|\| \(!accountLookup\.wasDeletedByAdmin && !isAccountDeleted\(cleanEmail\)\)\)/);
    assert.match(authSrc, /\.\.\.cloudAllVerifiers/);
    assert.match(authSrc, /cloudAdminRow\?\.passwordVerifier/);

    const fsSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(fsSyncSrc, /allVerifiers\?: string\[\];/);
    assert.match(fsSyncSrc, /adminRow\?: any \| null;/);
    assert.match(fsSyncSrc, /supabaseLookupByEmail\('admins'/);
  });

  test('supabaseSync.ts falls back to JSONB data->>email lookup and clears auth backoffs on sigre-supabase-ready', () => {
    const syncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(syncSrc, /data->>email\.ilike\./);
    assert.match(syncSrc, /window\.addEventListener\('sigre-supabase-ready'[\s\S]*reopenAuthFailuresAndFlush\(\)/);
  });

  test('supabase/migrations/restore_all_users_access.sql cleanly unlocks all users while preserving security boundaries', () => {
    const sqlPath = path.resolve('supabase/migrations/restore_all_users_access.sql');
    assert.ok(fs.existsSync(sqlPath), 'restore_all_users_access.sql must exist');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    // Drops restrictive lockdown triggers & grants schema/sequences
    assert.match(sql, /DROP TRIGGER IF EXISTS trg_protect_users ON public\.users/i);
    assert.match(sql, /GRANT USAGE ON SCHEMA public TO anon, authenticated/i);
    assert.match(sql, /GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated/i);

    // Unlocks operational tables & RPCs for both anon (institutional email+password) and authenticated (Google)
    assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.%I TO anon, authenticated/i);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.sigre_connection_health\(\) TO anon, authenticated/i);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.get_sigre_badge_counts\(\) TO anon, authenticated/i);

    // Preserves security boundaries: append-only audit_logs/backups & read-only admins for anon
    assert.match(sql, /REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public\.%I FROM anon, authenticated/i);
    assert.match(sql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public\.admins FROM anon/i);

    // Repairs accounts (Master DME + backfill email + sync approved applications into users + sync passwordVerifier)
    assert.match(sql, /dmedoquessua@gmail\.com/i);
    assert.match(sql, /passwordVerifier/i);
    assert.match(sql, /NOTIFY pgrst, 'reload schema'/i);
  });
});
