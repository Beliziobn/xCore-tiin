import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());

function readSql(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

/**
 * Lightweight PostgreSQL lexical/structural sanity validator:
 * - Verifies balanced dollar-quote delimiters ($$, $p$)
 * - Verifies balanced single quotes (outside comments/dollar-quotes)
 * - Verifies balanced parentheses (outside comments/strings)
 */
function assertBalancedSqlSyntax(sql: string, label: string): void {
  let i = 0;
  let parenDepth = 0;
  let activeDollarTag: string | null = null;
  let inSingleQuote = false;
  let inBlockComment = false;
  let inLineComment = false;
  let line = 1;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (ch === '\n') {
      line++;
      inLineComment = false;
      i++;
      continue;
    }

    if (inLineComment) {
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (activeDollarTag) {
      if (sql.startsWith(activeDollarTag, i)) {
        i += activeDollarTag.length;
        activeDollarTag = null;
        continue;
      }
      i++;
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
      }
      i++;
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }

    if (ch === '$') {
      const m = sql.slice(i).match(/^\$[a-zA-Z0-9_]*\$/);
      if (m) {
        activeDollarTag = m[0];
        i += m[0].length;
        continue;
      }
    }

    if (ch === "'") {
      inSingleQuote = true;
      i++;
      continue;
    }

    if (ch === '(') parenDepth++;
    if (ch === ')') {
      parenDepth--;
      assert.ok(parenDepth >= 0, `${label}: unmatched closing parenthesis near line ${line}`);
    }

    i++;
  }

  assert.equal(activeDollarTag, null, `${label}: unclosed dollar-quote tag ${activeDollarTag}`);
  assert.equal(inSingleQuote, false, `${label}: unclosed single-quoted string`);
  assert.equal(inBlockComment, false, `${label}: unclosed block comment`);
  assert.equal(parenDepth, 0, `${label}: unbalanced parentheses (depth=${parenDepth})`);
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--.*$/gm, '');
}

describe('Passo 1 — SQL Security Lockdown Migration (20270101_security_lockdown.sql)', () => {
  const migration = readSql('supabase/migrations/20270101_security_lockdown.sql');
  const codeOnly = stripSqlComments(migration);

  it('has valid balanced PostgreSQL syntax (quotes, dollar-quotes, comments, parens)', () => {
    assertBalancedSqlSyntax(migration, '20270101_security_lockdown.sql');
  });

  it('documents VITE_SUPABASE_FIREBASE_AUTH=true activation at the top of the file', () => {
    const header = migration.slice(0, 1500);
    assert.ok(header.includes('VITE_SUPABASE_FIREBASE_AUTH=true'));
    assert.ok(header.includes('sigre-7b309'));
  });

  it('defines all canonical JWT identity & RBAC helper functions', () => {
    for (const fn of [
      'sigre_verified_uid',
      'sigre_verified_email',
      'sigre_is_verified_admin',
      'sigre_current_user_record',
      'sigre_current_school_id',
      'sigre_current_role',
      'sigre_is_dme',
      'sigre_is_school_leadership',
      'sigre_is_teacher_assigned_to_turma',
      'sigre_public_list_schools_for_signup',
    ]) {
      assert.ok(codeOnly.includes(`FUNCTION public.${fn}`), `Missing helper function: ${fn}`);
    }
  });

  it('revokes all anon privileges on tables, sequences, and functions', () => {
    assert.ok(codeOnly.includes('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;'));
    assert.ok(codeOnly.includes('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;'));
    assert.ok(codeOnly.includes('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;'));
    assert.ok(codeOnly.includes('GRANT EXECUTE ON FUNCTION public.sigre_public_list_schools_for_signup() TO anon'));
  });

  it('protects public.users privileges and enforces approval via RPC', () => {
    assert.ok(codeOnly.includes('CREATE TRIGGER trg_protect_users'));
    assert.ok(codeOnly.includes('ALTERACAO_PRIVILEGIO_NEGADA'));
    assert.ok(codeOnly.includes('FUNCTION public.sigre_approve_user_account('));
    assert.ok(codeOnly.includes('ISOLAMENTO_MULTI_ESCOLA'));
  });

  it('enforces Angolan 0..20 grade bounds (blocking NaN), uniqueness, pauta immutability, and append-only audit logs', () => {
    assert.ok(codeOnly.includes("'NaN'::numeric"));
    assert.ok(codeOnly.includes('val >= 0 AND val <= 20'));
    assert.ok(codeOnly.includes('chk_notas_alunos_escala_0_20'));
    assert.ok(codeOnly.includes('uq_notas_alunos_aluno_turma_disc_trim'));
    assert.ok(codeOnly.includes('trg_guard_notas_immutability'));
    assert.ok(codeOnly.includes('trg_guard_mini_pautas_immutability'));
    assert.ok(codeOnly.includes('AUDIT_LOG_IMUTAVEL'));
    assert.ok(codeOnly.includes('trg_audit_logs_append_only'));
  });

  it('removes all jwt_uid() IS NULL bypasses and WITH CHECK (TRUE) in active SQL', () => {
    assert.ok(!/sigre_chat_jwt_uid\(\)\s+IS\s+NULL/i.test(codeOnly), 'Found forbidden jwt_uid() IS NULL bypass');
    assert.ok(!/WITH\s+CHECK\s*\(\s*TRUE\s*\)/i.test(codeOnly), 'Found forbidden WITH CHECK (TRUE)');
    assert.ok(!/USING\s*\(\s*TRUE\s*\)/i.test(codeOnly), 'Found forbidden USING (TRUE)');
  });

  it('drops falsifiable p_user_id RPC overloads and enforces JWT-only RPC signatures', () => {
    assert.ok(codeOnly.includes('DROP FUNCTION IF EXISTS public.sigre_chat_mark_conversation_read(text, text);'));
    assert.ok(codeOnly.includes('DROP FUNCTION IF EXISTS public.sigre_chat_toggle_reaction(text, text, text);'));
    assert.ok(codeOnly.includes('public.sigre_chat_mark_conversation_read(\n  p_conversation_id text\n)'));
    assert.ok(codeOnly.includes('public.sigre_chat_toggle_reaction(\n  p_message_id text,\n  p_emoji text\n)'));
    assert.ok(codeOnly.includes('FUNCTION public.matricular_aluno_com_limite('));
  });

  it('locks down chat-media and sigre-uploads storage buckets as private with folder RLS', () => {
    assert.ok(codeOnly.includes("'chat-media'"));
    assert.ok(codeOnly.includes("'sigre-uploads'"));
    assert.ok(codeOnly.includes('public = false'));
    assert.ok(codeOnly.includes('storage.foldername(name)'));
    assert.ok(codeOnly.includes('sigre_chat_media_read_strict'));
    assert.ok(codeOnly.includes('sigre_uploads_read_strict'));
  });

  it('reconciles harden_rls_security.sql with public.admins + email_verified and points to 20270101', () => {
    const harden = readSql('supabase/migrations/harden_rls_security.sql');
    assertBalancedSqlSyntax(harden, 'harden_rls_security.sql');
    const hardenCode = stripSqlComments(harden);
    assert.ok(hardenCode.includes('public.admins'));
    assert.ok(hardenCode.includes('email_verified'));
    assert.ok(harden.includes('20270101_security_lockdown.sql'));
  });
});
