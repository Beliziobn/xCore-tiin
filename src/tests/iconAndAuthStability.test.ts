import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist') {
        walkTsFiles(full, out);
      }
    } else if (/\.(tsx|ts)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('SIGRE Icon Integrity & Auth/Relay Stability Regressions', () => {
  test('100% of static <SigreIcon name="..." /> usages across src/ exist in index.html Material Symbols subset', () => {
    const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
    const urlMatch = html.match(/https:\/\/fonts\.googleapis\.com\/css2\?family=Material\+Symbols\+Rounded[^"']+/);
    assert.ok(urlMatch, 'Material Symbols Rounded stylesheet link must exist in index.html');
    const rawUrl = urlMatch[0].replace(/&amp;/g, '&');
    const iconNames = (new URL(rawUrl).searchParams.get('icon_names') || '').split(',').filter(Boolean);
    const iconSet = new Set(iconNames);

    const sigreIconSrc = fs.readFileSync(path.resolve('src/components/ui/SigreIcon.tsx'), 'utf8');
    const aliasBlock = sigreIconSrc.match(/SYMBOL_ALIASES[^=]*=\s*\{([\s\S]*?)\};/);
    const aliases: Record<string, string> = {};
    if (aliasBlock) {
      for (const [, k, v] of aliasBlock[1].matchAll(/([a-z0-9_]+)\s*:\s*['"]([a-z0-9_]+)['"]/gi)) {
        aliases[k] = v;
      }
    }

    // Defensive aliases for previously broken legacy symbol names
    assert.equal(aliases.phone, 'call');
    assert.equal(aliases.restore, 'settings_backup_restore');
    assert.equal(aliases.insights, 'monitoring');

    const missing: Array<{ file: string; raw: string; resolved: string }> = [];
    for (const file of walkTsFiles(path.resolve('src'))) {
      const content = fs.readFileSync(file, 'utf8');
      for (const match of content.matchAll(/<SigreIcon[^>]*\bname=["']([a-z0-9_]+)["']/g)) {
        const raw = match[1];
        const resolved = aliases[raw] || raw;
        if (!iconSet.has(resolved)) {
          missing.push({ file: path.relative(process.cwd(), file), raw, resolved });
        }
      }
    }

    assert.deepEqual(missing, [], `Broken/missing SigreIcon symbols found: ${JSON.stringify(missing)}`);

    // Previously missing Material Symbols must now be present
    for (const required of [
      'archive',
      'assignment_turned_in',
      'cloud_done',
      'cloud_off',
      'cloud_sync',
      'fiber_manual_record',
      'flip_camera_ios',
      'folder_open',
      'language',
      'pause',
      'picture_as_pdf',
      'present_to_all',
      'radar',
      'radio_button_checked',
      'settings_backup_restore',
      'sync_problem',
    ]) {
      assert.ok(iconSet.has(required), `Expected Material Symbol '${required}' in index.html`);
    }
  });

  test('server.ts preserves public/version.json supabaseFirebaseAuth=true instead of overwriting with false', () => {
    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.match(serverSrc, /isServerSupabaseConfigured/);
    assert.match(serverSrc, /fileVersionMeta\.supabaseFirebaseAuth/);
    assert.match(serverSrc, /relayEnabled:\s*isServerSupabaseConfigured\(\)/);
  });

  test('server/supabaseRelay.ts hardens session secret persistence, email lookup schema safety, and RBAC relay fallback', () => {
    const relaySrc = fs.readFileSync(path.resolve('server/supabaseRelay.ts'), 'utf8');
    assert.match(relaySrc, /\.sigre-session-secret/);
    assert.match(relaySrc, /readPublicSupabaseConfig/);
    assert.match(relaySrc, /getSupabaseRelayClientForRequest/);
    assert.match(relaySrc, /selectRowsByEmailSafe/);
    assert.match(relaySrc, /CLOUD_LOOKUP_UNAVAILABLE/);
    assert.match(relaySrc, /enforceSupabaseRelayAccess/);
    assert.match(relaySrc, /enforceRowSchoolScopeOnWrite/);
  });

  test('client auth & sync modules auto-heal cached firebaseJwtAuth=false and handle relay fallback cleanly', () => {
    const supabaseSrc = fs.readFileSync(path.resolve('src/supabase.ts'), 'utf8');
    assert.match(supabaseSrc, /runtimeAuthFlagVerified/);
    assert.match(supabaseSrc, /d\?\.supabaseFirebaseAuth === true/);

    const sigreSessionSrc = fs.readFileSync(path.resolve('src/utils/sigreSession.ts'), 'utf8');
    assert.match(sigreSessionSrc, /exchangeFirebaseTokenForSigreSession\(true\)/);

    const supabaseSyncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(supabaseSyncSrc, /canFallbackDirect/);
    assert.match(supabaseSyncSrc, /hasActiveSupabaseAuthSession\(\)/);

    const firestoreSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(firestoreSyncSrc, /hasActiveSigreServerSession\(\)/);
    assert.doesNotMatch(firestoreSyncSrc, /Authentication → Third-Party Auth → Firebase \(sigre-7b309\)/);
  });
});
