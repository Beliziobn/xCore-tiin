import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--.*$/gm, '');
}

describe('DB Connection Hardening — Regression Guards (SQL + Frontend)', () => {
  const sql20270101 = stripSqlComments(readText('supabase/migrations/20270101_security_lockdown.sql'));
  const sql20270102 = stripSqlComments(readText('supabase/migrations/20270102_meetings_security_lockdown.sql'));

  it('20270102 is self-contained and never calls dropped _sigre_drop_all_policies', () => {
    assert.equal(sql20270102.includes('_sigre_drop_all_policies'), false);
    assert.ok(sql20270102.includes('FROM pg_policies'));
    assert.ok(sql20270102.includes('FUNCTION public.sigre_join_meeting_by_code('));
    assert.ok(sql20270102.includes("NOTIFY pgrst, 'reload schema';"));
  });

  it('20270101 defines sigre_is_current_user_id, sigre_connection_health, defensive columns and hardened stats/badge RPCs', () => {
    assert.ok(sql20270101.includes('FUNCTION public.sigre_is_current_user_id('));
    assert.ok(sql20270101.includes('FUNCTION public.sigre_connection_health()'));
    assert.ok(sql20270101.includes('GRANT EXECUTE ON FUNCTION public.sigre_connection_health() TO anon, authenticated;'));
    assert.ok(sql20270101.includes('ADD COLUMN IF NOT EXISTS turma_id text'));
    assert.ok(sql20270101.includes('ADD COLUMN IF NOT EXISTS estado_matricula text'));
    assert.ok(sql20270101.includes('ADD COLUMN IF NOT EXISTS capacidade_maxima integer'));
    assert.ok(sql20270101.includes('FUNCTION public.sigre_increment_dashboard_stats(deltas jsonb)'));
    assert.ok(sql20270101.includes('Apenas a DME pode actualizar estatísticas globais.'));
    assert.ok(sql20270101.includes('FUNCTION public.get_sigre_badge_counts()'));
    assert.equal(sql20270101.includes('public.homologation_requests'), false);
    assert.ok(sql20270101.includes('public.applications'));
    assert.ok(sql20270101.includes('public.quick_requests'));
    assert.ok(sql20270101.includes("NEW.data ? 'role'"));
  });

  it('20270101 has zero USING (TRUE) or WITH CHECK (TRUE) bypasses', () => {
    assert.equal(/WITH\s+CHECK\s*\(\s*TRUE\s*\)/i.test(sql20270101), false);
    assert.equal(/USING\s*\(\s*TRUE\s*\)/i.test(sql20270101), false);
    assert.equal(/WITH\s+CHECK\s*\(\s*TRUE\s*\)/i.test(sql20270102), false);
    assert.equal(/USING\s*\(\s*TRUE\s*\)/i.test(sql20270102), false);
  });

  it('wires sigre_public_list_schools_for_signup, sigre_connection_health, and strict fallbacks in frontend', () => {
    const supabaseTs = readText('src/supabase.ts');
    assert.ok(supabaseTs.includes('export function hasActiveSupabaseAuthSession()'));
    assert.ok(supabaseTs.includes("client.rpc('sigre_connection_health')"));
    assert.ok(supabaseTs.includes('authRequired: true'));

    const syncTs = readText('src/utils/supabaseSync.ts');
    assert.ok(syncTs.includes('export async function supabaseFetchPublicSchoolsForSignup'));
    assert.ok(syncTs.includes("client.rpc('sigre_public_list_schools_for_signup')"));
    assert.ok(syncTs.includes('if (!hasActiveSupabaseAuthSession()) return [];'));

    const firestoreSyncTs = readText('src/utils/firestoreSync.ts');
    assert.ok(firestoreSyncTs.includes('supabaseFetchPublicSchoolsForSignup<AdminSchool>()'));

    const chatTs = readText('src/services/institutionalChatService.ts');
    assert.ok(chatTs.includes("const isMissingRpc ="));
    assert.ok(chatTs.includes('if (isMissingTableError(error) || !isMissingRpc)'));

    const storageTs = readText('src/utils/supabaseStorageHelper.ts');
    assert.ok(storageTs.includes('if (!rawSchoolId)'));

    const meetingsTs = readText('src/utils/supabaseMeetingsService.ts');
    assert.ok(meetingsTs.includes("client.rpc('sigre_join_meeting_by_code'"));
    assert.ok(meetingsTs.includes('readMeetingFallbackIdentity()'));
  });
});
