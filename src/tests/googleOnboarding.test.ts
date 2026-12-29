import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseGoogleDisplayName,
  resolveGoogleOnboardingDecision,
} from '../utils/googleOnboardingPolicy.ts';

test('parseGoogleDisplayName strips generic placeholders and normalizes whitespace', () => {
  assert.deepEqual(parseGoogleDisplayName('Utilizador Google'), {
    firstName: '',
    lastName: '',
  });
  assert.deepEqual(parseGoogleDisplayName('  Google   User  '), {
    firstName: '',
    lastName: '',
  });
  assert.deepEqual(parseGoogleDisplayName('   '), {
    firstName: '',
    lastName: '',
  });
  assert.deepEqual(parseGoogleDisplayName('  Ana   Maria   Silva  '), {
    firstName: 'Ana',
    lastName: 'Maria Silva',
  });
  assert.deepEqual(parseGoogleDisplayName('João Google'), {
    firstName: 'João',
    lastName: '',
  });
  assert.deepEqual(parseGoogleDisplayName('Conta Oficial'), {
    firstName: '',
    lastName: 'Oficial',
  });
});

test('resolveGoogleOnboardingDecision allows official municipal admin directly', () => {
  const decision = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'dmedoquessua@gmail.com',
    isDirectorMunicipal: true,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    hasExplicitUserRecord: false,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(decision, 'enter_active');
});

test('resolveGoogleOnboardingDecision redirects unregistered Google emails to registration', () => {
  const decision = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'novo.docente@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    approvalStatus: null,
    userStatus: null,
    registeredUserStatus: null,
    hasExplicitUserRecord: false,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(decision, 'redirect_register');
});

test('resolveGoogleOnboardingDecision forces pre-registered directory entries without approval into registration', () => {
  const decision = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'prof.prereg@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    approvalStatus: null,
    userStatus: null,
    registeredUserStatus: null,
    hasExplicitUserRecord: false,
    hasPreRegisteredDirectoryOnly: true,
  });
  assert.equal(decision, 'redirect_register');
});

test('resolveGoogleOnboardingDecision routes pending application to pending_homologation', () => {
  const decision = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'pendente.app@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    approvalStatus: 'pendente',
    userStatus: 'pendente',
    registeredUserStatus: 'pendente',
    hasExplicitUserRecord: true,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(decision, 'pending_homologation');
});

test('resolveGoogleOnboardingDecision routes pending user without application record to pending_homologation', () => {
  const decision = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'pendente.user@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    approvalStatus: null,
    userStatus: null,
    registeredUserStatus: 'pendente',
    hasExplicitUserRecord: true,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(decision, 'pending_homologation');
});

test('resolveGoogleOnboardingDecision blocks rejected or invalidated accounts', () => {
  const decisionApp = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'rejeitado@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    approvalStatus: 'rejeitado',
    userStatus: 'ativo',
    registeredUserStatus: 'ativo',
    hasExplicitUserRecord: true,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(decisionApp, 'blocked_rejected');

  const decisionUser = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'rejeitado.user@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    approvalStatus: null,
    userStatus: 'rejeitado',
    registeredUserStatus: null,
    hasExplicitUserRecord: true,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(decisionUser, 'blocked_rejected');
});

test('resolveGoogleOnboardingDecision blocks deleted accounts on login', () => {
  const decision = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'apagado@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: true,
    hasApprovedApplication: true,
    approvalStatus: 'ativo',
    userStatus: 'ativo',
    registeredUserStatus: 'ativo',
    hasExplicitUserRecord: true,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(decision, 'blocked_deleted');
});

test('resolveGoogleOnboardingDecision allows approved applications and explicitly active user records', () => {
  const approvedApp = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'aprovado@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: true,
    approvalStatus: 'ativo',
    userStatus: 'pendente',
    registeredUserStatus: null,
    hasExplicitUserRecord: true,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(approvedApp, 'enter_active');

  const activeUser = resolveGoogleOnboardingDecision({
    mode: 'login',
    email: 'ativo@gmail.com',
    isDirectorMunicipal: false,
    wasDeletedByAdmin: false,
    hasApprovedApplication: false,
    approvalStatus: null,
    userStatus: 'ativo',
    registeredUserStatus: null,
    hasExplicitUserRecord: true,
    hasPreRegisteredDirectoryOnly: false,
  });
  assert.equal(activeUser, 'enter_active');
});

test('AuthPage wires awaited sync, onboarding policy, locked effectiveEmail, and clear login hint', () => {
  const authPagePath = path.resolve(process.cwd(), 'src/components/pages/AuthPage.tsx');
  const src = fs.readFileSync(authPagePath, 'utf8');

  assert.match(src, /resolveGoogleOnboardingDecision/);
  assert.match(src, /parseGoogleDisplayName/);
  assert.match(src, /await Promise\.race\(\[\s*syncApplicationsFromServer\(true\)/);
  assert.match(
    src,
    /const effectiveEmail = \(isGoogleLockedEmail && googleAuthMeta\?\.email \? googleAuthMeta\.email : email\)\.trim\(\);/
  );
  assert.match(
    src,
    /Novos utilizadores serão encaminhados para completar o registo e aguardar homologação da DME\./
  );
  assert.match(src, /checkDuplicateRegistration\(effectiveEmail,/);
  assert.match(src, /updatePassword\(effectiveEmail, password\)/);
});
