import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeLegacyV2Verifier,
  encodePasswordVerifier,
  matchesVerifierHash,
} from '../utils/passwordHash';
import {
  buildServerCookieString,
  enforceSupabaseRelayAccess,
  signSigreSessionToken,
  verifySigreSessionToken,
  OFFICIAL_MASTER_ADMIN_EMAIL,
  type SigreServerActor,
} from '../../server/supabaseRelay';

describe('SIGRE Password Hashing & Server Relay Authentication', () => {
  it('generates and verifies deterministic v3_ and legacy v2_ password hashes safely', () => {
    const email = 'docente.teste@sigre.ao';
    const rawPwd = 'SegredoForte#2027';

    const v3 = encodePasswordVerifier(email, rawPwd);
    const v2 = encodeLegacyV2Verifier(email, rawPwd);

    assert.ok(v3.startsWith('v3_'));
    assert.ok(v2.startsWith('v2_'));
    assert.equal(matchesVerifierHash(email.toUpperCase(), rawPwd, v3), true);
    assert.equal(matchesVerifierHash(email, rawPwd, v2), true);
    assert.equal(matchesVerifierHash(email, 'SenhaErrada', v3), false);
    assert.equal(matchesVerifierHash('outro@sigre.ao', rawPwd, v3), false);
  });

  it('signs and verifies HMAC SIGRE session tokens and rejects tampered or expired tokens', () => {
    const secret = 'test-secret-key-sigre-quessua-2027';
    const actorInput: Omit<SigreServerActor, 'authMethod'> = {
      uid: 'usr_123',
      email: 'diretor@escola.ao',
      role: 'diretor',
      scope: 'escola',
      schoolRole: 'diretor_geral',
      schoolId: 'esc_001',
      schoolName: 'Escola Primária N.º 1 do Quêssua',
      status: 'ativo',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
    };

    const token = signSigreSessionToken(actorInput, 3600, secret);
    const verified = verifySigreSessionToken(token, secret);
    assert.ok(verified);
    assert.equal(verified?.email, 'diretor@escola.ao');
    assert.equal(verified?.schoolId, 'esc_001');
    assert.equal(verified?.authMethod, 'sigre_session');

    // Tamper payload
    const [payloadB64, sigB64] = token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')), isDme: true, role: 'admin' }),
      'utf8'
    ).toString('base64url');
    assert.equal(verifySigreSessionToken(`${tamperedPayload}.${sigB64}`, secret), null);

    // Wrong secret
    assert.equal(verifySigreSessionToken(token, 'wrong-secret'), null);

    // Expired token
    const expiredToken = signSigreSessionToken(actorInput, -10, secret);
    assert.equal(verifySigreSessionToken(expiredToken, secret), null);
  });

  it('builds HttpOnly Secure SameSite=None Partitioned cookies under HTTPS and clears on Max-Age=0', () => {
    const httpsReq = { secure: true, headers: { 'x-forwarded-proto': 'https' } } as any;
    const cookie = buildServerCookieString(httpsReq, 'abc.def', 7200);
    assert.match(cookie, /^sigre_session=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=None/);
    assert.match(cookie, /Partitioned/);
    assert.match(cookie, /Max-Age=7200/);

    const clearCookie = buildServerCookieString(httpsReq, '', 0);
    assert.match(clearCookie, /Max-Age=0/);

    const proxiedOriginReq = {
      secure: false,
      headers: { origin: 'https://ais-pre-sample.run.app', referer: 'https://aistudio.google.com/' },
    } as any;
    const proxiedCookie = buildServerCookieString(proxiedOriginReq, 'abc.def', 86400);
    assert.match(proxiedCookie, /HttpOnly/);
    assert.match(proxiedCookie, /Secure/);
    assert.match(proxiedCookie, /SameSite=None/);
    assert.match(proxiedCookie, /Partitioned/);
    assert.match(proxiedCookie, /Max-Age=86400/);
  });

  it('enforces strict RBAC across DME admin, school director, professor, and pending/rejected accounts', () => {
    const dmeActor: SigreServerActor = {
      uid: 'usr_dme_quessua',
      email: OFFICIAL_MASTER_ADMIN_EMAIL,
      role: 'admin',
      scope: 'administracao',
      status: 'ativo',
      isDme: true,
      isMasterAdmin: true,
      hasProfile: true,
      authMethod: 'sigre_session',
    };
    const directorActor: SigreServerActor = {
      uid: 'usr_dir_1',
      email: 'dir1@escola.ao',
      role: 'diretor',
      scope: 'escola',
      schoolRole: 'diretor_geral',
      schoolId: 'esc_1',
      schoolName: 'Escola 1',
      status: 'ativo',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
      authMethod: 'sigre_session',
    };
    const professorActor: SigreServerActor = {
      uid: 'usr_prof_1',
      email: 'prof1@escola.ao',
      role: 'professor',
      scope: 'escola',
      schoolRole: 'professor',
      schoolId: 'esc_1',
      schoolName: 'Escola 1',
      status: 'ativo',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
      authMethod: 'sigre_session',
    };
    const pendingActor: SigreServerActor = {
      ...professorActor,
      status: 'pendente',
    };
    const rejectedActor: SigreServerActor = {
      ...directorActor,
      status: 'rejeitado',
    };

    assert.equal(enforceSupabaseRelayAccess(dmeActor, 'delete', 'users', { docId: 'usr_other' }).allowed, true);
    assert.equal(enforceSupabaseRelayAccess(dmeActor, 'delete', 'users', { docId: OFFICIAL_MASTER_ADMIN_EMAIL }).allowed, false);

    assert.equal(enforceSupabaseRelayAccess(directorActor, 'write', 'students', { docId: 'std_1' }).allowed, true);
    assert.equal(enforceSupabaseRelayAccess(directorActor, 'delete', 'schools', { docId: 'esc_1' }).allowed, false);

    assert.equal(enforceSupabaseRelayAccess(professorActor, 'write', 'notas_alunos', { docId: 'nota_1' }).allowed, true);
    assert.equal(enforceSupabaseRelayAccess(professorActor, 'write', 'students', { docId: 'std_1' }).allowed, false);
    assert.equal(enforceSupabaseRelayAccess(professorActor, 'delete', 'users', { docId: 'usr_1' }).allowed, false);

    assert.equal(enforceSupabaseRelayAccess(pendingActor, 'read', 'schools').allowed, true);
    assert.equal(enforceSupabaseRelayAccess(pendingActor, 'write', 'notas_alunos').allowed, false);

    assert.equal(enforceSupabaseRelayAccess(rejectedActor, 'read', 'schools').allowed, false);
    assert.equal(enforceSupabaseRelayAccess(dmeActor, 'read', 'unknown_secret_table' as any).allowed, false);
  });
});
