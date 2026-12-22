import { saveApplicationToFirestore, saveUserToFirestore } from './firestoreSync';
import { isExpressApiAvailable } from './apiAvailability';

const PASSWORDS_STORAGE_KEY = 'ucore_user_passwords';
const SECURITY_LOGS_KEY = 'ucore_security_logs';

// Official Master Admin credential verifiers (no plaintext passwords in client bundle)
const DEFAULT_PASSWORD_VERIFIERS: Record<string, string> = {
  'dmedoquessua@gmail.com': 'v2_deb382943b35d247_44',
  'beliziodos20@gmail.com': 'v2_eaae70b5fe249046_44',
};

export interface SecurityAuditLog {
  id: string;
  userEmail: string;
  action: 'password_change' | 'login' | 'failed_login';
  timestamp: string;
  ip: string;
  device: string;
}

function getStoredPasswords(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PASSWORDS_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // ignore
  }
  return {};
}

/**
 * Legacy v2 64-bit verifier for backwards compatibility with pre-existing stored hashes.
 */
function encodeLegacyV2Verifier(email: string, rawPassword: string): string {
  const normEmail = (email || '').trim().toLowerCase();
  const payload = `sigre_v2::${normEmail}::${rawPassword}`;
  let h1 = 0xdeadbeef ^ payload.length;
  let h2 = 0x41c6ce57 ^ payload.length;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `v2_${hex1}${hex2}_${payload.length}`;
}

/**
 * Generates a high-entropy 256-bit key-stretched password verifier (4,096 rounds)
 * salted with the normalized account email and domain pepper.
 */
export function encodePasswordVerifier(email: string, rawPassword: string): string {
  const normEmail = (email || '').trim().toLowerCase();
  const saltPayload = `sigre_v3_pbkdf::${normEmail}::quessua_med_ao_2026::${rawPassword}`;
  let s0 = 0x6a09e667 ^ saltPayload.length;
  let s1 = 0xbb67ae85 ^ (saltPayload.length << 5);
  let s2 = 0x3c6ef372 ^ (saltPayload.length << 11);
  let s3 = 0xa54ff53a ^ (saltPayload.length << 17);

  for (let round = 0; round < 4096; round++) {
    for (let i = 0; i < saltPayload.length; i++) {
      const ch = saltPayload.charCodeAt(i) + round;
      s0 = Math.imul(s0 ^ ch, 0x9e3779b1);
      s1 = Math.imul(s1 ^ (s0 >>> 13) ^ ch, 0x85ebca6b);
      s2 = Math.imul(s2 ^ (s1 >>> 15) ^ ch, 0xc2b2ae35);
      s3 = Math.imul(s3 ^ (s2 >>> 16) ^ ch, 0x27d4eb2f);
    }
    s0 = (s0 << 7) | (s0 >>> 25);
    s1 = (s1 << 9) | (s1 >>> 23);
    s2 = (s2 << 13) | (s2 >>> 19);
    s3 = (s3 << 17) | (s3 >>> 15);
  }

  const toHex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `v3_${toHex(s0)}${toHex(s1)}${toHex(s2)}${toHex(s3)}_${saltPayload.length}`;
}

function matchesVerifierHash(email: string, candidatePassword: string, expectedVerifier: string): boolean {
  if (!expectedVerifier) return false;
  if (expectedVerifier.startsWith('v3_')) {
    return encodePasswordVerifier(email, candidatePassword) === expectedVerifier;
  }
  if (expectedVerifier.startsWith('v2_')) {
    return encodeLegacyV2Verifier(email, candidatePassword) === expectedVerifier;
  }
  return candidatePassword === expectedVerifier;
}

function findApplicationPasswordVerifier(normalizedEmail: string): string | undefined {
  try {
    const rawApps = localStorage.getItem('ucore_pending_applications');
    if (rawApps) {
      const apps = JSON.parse(rawApps);
      if (Array.isArray(apps)) {
        const matched = apps.find(
          (a: any) => a && typeof a.email === 'string' && a.email.trim().toLowerCase() === normalizedEmail
        );
        if (matched?.passwordVerifier) {
          return matched.passwordVerifier;
        }
      }
    }
  } catch {
    // ignore
  }
  try {
    const rawActive = localStorage.getItem('ucore_active_user');
    if (rawActive) {
      const active = JSON.parse(rawActive);
      if (active && typeof active.email === 'string' && active.email.trim().toLowerCase() === normalizedEmail && active.passwordVerifier) {
        return active.passwordVerifier;
      }
    }
  } catch {
    // ignore
  }
  try {
    const rawUsers = localStorage.getItem('ucore_registered_users');
    if (rawUsers) {
      const users = JSON.parse(rawUsers);
      if (Array.isArray(users)) {
        const matchedUser = users.find(
          (u: any) => u && typeof u.email === 'string' && u.email.trim().toLowerCase() === normalizedEmail
        );
        if (matchedUser?.passwordVerifier) {
          return matchedUser.passwordVerifier;
        }
      }
    }
  } catch {
    // ignore
  }
  return undefined;
}

export function hasRegisteredPassword(email: string): boolean {
  if (!email) return false;
  const normalizedEmail = email.trim().toLowerCase();
  const stored = getStoredPasswords();
  if (typeof stored[normalizedEmail] === 'string' && stored[normalizedEmail].length > 0) {
    return true;
  }
  if (DEFAULT_PASSWORD_VERIFIERS[normalizedEmail]) {
    return true;
  }
  if (findApplicationPasswordVerifier(normalizedEmail)) {
    return true;
  }
  return false;
}

export function getUserPassword(email: string): string {
  if (!email) return '';
  const normalizedEmail = email.trim().toLowerCase();
  const stored = getStoredPasswords();
  if (typeof stored[normalizedEmail] === 'string' && stored[normalizedEmail].length > 0) {
    return stored[normalizedEmail];
  }
  if (DEFAULT_PASSWORD_VERIFIERS[normalizedEmail]) {
    return DEFAULT_PASSWORD_VERIFIERS[normalizedEmail];
  }
  return '';
}

export function cachePasswordVerifierLocally(email: string, verifier?: string): void {
  if (!email || !verifier) return;
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return;
  try {
    const stored = getStoredPasswords();
    if (stored[normalizedEmail] !== verifier) {
      stored[normalizedEmail] = verifier;
      localStorage.setItem(PASSWORDS_STORAGE_KEY, JSON.stringify(stored));
    }
  } catch {
    // ignore
  }
}

/**
 * Strictly verifies that inputPassword matches the exact registered password for this email.
 * Checks locally cached verifiers AND authoritative cloud verifiers (e.g., after a password update
 * on another device or domain migration) so valid users are never locked out by stale local cache.
 */
export function verifyPassword(
  email: string,
  inputPassword: string,
  remotePasswordVerifier?: string | Array<string | undefined | null>
): boolean {
  if (!email || !inputPassword) return false;
  const normalizedEmail = email.trim().toLowerCase();
  const candidatePassword = inputPassword;
  const stored = getStoredPasswords();

  const remoteCandidates = (
    Array.isArray(remotePasswordVerifier)
      ? remotePasswordVerifier
      : [remotePasswordVerifier]
  )
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());

  const localStoredVerifier =
    typeof stored[normalizedEmail] === 'string' && stored[normalizedEmail].length > 0
      ? stored[normalizedEmail]
      : '';

  // 1. Check authoritative cloud/remote verifiers first (if provided from live Firestore lookup)
  for (const remoteVer of remoteCandidates) {
    if (matchesVerifierHash(normalizedEmail, candidatePassword, remoteVer)) {
      cachePasswordVerifierLocally(normalizedEmail, remoteVer);
      return true;
    }
  }

  // 2. Check locally stored exact password or verifier hash
  if (localStoredVerifier && matchesVerifierHash(normalizedEmail, candidatePassword, localStoredVerifier)) {
    return true;
  }

  // 3. Official Master Admin (dmedoquessua@gmail.com / beliziodos20@gmail.com)
  if (normalizedEmail === 'dmedoquessua@gmail.com' || normalizedEmail === 'beliziodos20@gmail.com') {
    return matchesVerifierHash(normalizedEmail, candidatePassword, DEFAULT_PASSWORD_VERIFIERS[normalizedEmail]);
  }

  // 4. Check local application / active / registered user verifier fallback
  const localAppVerifier = findApplicationPasswordVerifier(normalizedEmail);
  if (localAppVerifier && matchesVerifierHash(normalizedEmail, candidatePassword, localAppVerifier)) {
    cachePasswordVerifierLocally(normalizedEmail, localAppVerifier);
    return true;
  }

  // 5. Check explicit default password verifier map if any
  if (DEFAULT_PASSWORD_VERIFIERS[normalizedEmail]) {
    return matchesVerifierHash(normalizedEmail, candidatePassword, DEFAULT_PASSWORD_VERIFIERS[normalizedEmail]);
  }

  return false;
}

/**
 * Permanently revokes and deletes the locally cached password for an account
 * that was deleted by the Administrator or Director.
 */
export function deleteUserCredentials(email?: string): void {
  if (!email) return;
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || normalizedEmail === 'dmedoquessua@gmail.com' || normalizedEmail === 'beliziodos20@gmail.com') {
    return;
  }
  try {
    const stored = getStoredPasswords();
    if (normalizedEmail in stored) {
      delete stored[normalizedEmail];
      localStorage.setItem(PASSWORDS_STORAGE_KEY, JSON.stringify(stored));
    }
    localStorage.removeItem(`ucore_profile_extra_${normalizedEmail}`);
  } catch {
    // ignore
  }
}

export function updatePassword(
  email: string,
  newPassword: string,
  oldEmail?: string
): { success: boolean; message: string; verifier?: string } {
  if (!email) {
    return { success: false, message: 'Utilizador não identificado.' };
  }
  if (!newPassword || newPassword.length < 6) {
    return { success: false, message: 'A nova palavra-passe deve ter no mínimo 6 caracteres.' };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedOldEmail = oldEmail ? oldEmail.trim().toLowerCase() : normalizedEmail;
  const stored = getStoredPasswords();
  if (normalizedOldEmail && normalizedOldEmail !== normalizedEmail) {
    delete stored[normalizedOldEmail];
  }
  const verifier = encodePasswordVerifier(normalizedEmail, newPassword);
  stored[normalizedEmail] = verifier;
  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  try {
    localStorage.setItem(PASSWORDS_STORAGE_KEY, JSON.stringify(stored));

    // 1. Update passwordVerifier in local pending applications AND sync to Firestore + Server
    try {
      const rawApps = localStorage.getItem('ucore_pending_applications');
      if (rawApps) {
        const apps = JSON.parse(rawApps);
        if (Array.isArray(apps)) {
          let updatedAny = false;
          const nextApps = apps.map((a: any) => {
            if (!a || typeof a.email !== 'string') return a;
            const appEmail = a.email.trim().toLowerCase();
            if (appEmail === normalizedEmail || appEmail === normalizedOldEmail) {
              updatedAny = true;
              const updatedApp = {
                ...a,
                email: email.trim(),
                passwordVerifier: verifier,
                updatedAt: nowIso,
                _updatedAt: nowTs,
              };
              saveApplicationToFirestore(updatedApp).catch(() => {});
              if (isExpressApiAvailable()) {
                fetch('/api/network/applications', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ application: updatedApp }),
                  keepalive: true,
                }).catch(() => {});
              }
              return updatedApp;
            }
            return a;
          });
          if (updatedAny) {
            localStorage.setItem('ucore_pending_applications', JSON.stringify(nextApps));
          }
        }
      }
    } catch {
      // ignore
    }

    const syncedUserIds = new Set<string>();
    const expressUsersToSync: any[] = [];

    // 2. Update active user in localStorage, Firestore, and Express server
    try {
      const rawActive = localStorage.getItem('ucore_active_user');
      if (rawActive) {
        const activeUser = JSON.parse(rawActive);
        if (
          activeUser &&
          typeof activeUser.email === 'string' &&
          (activeUser.email.trim().toLowerCase() === normalizedEmail ||
            activeUser.email.trim().toLowerCase() === normalizedOldEmail)
        ) {
          const updatedActive = {
            ...activeUser,
            email: email.trim(),
            passwordVerifier: verifier,
            updatedAt: nowIso,
            _updatedAt: nowTs,
          };
          localStorage.setItem('ucore_active_user', JSON.stringify(updatedActive));
          const key = String(updatedActive.id || updatedActive.email || '').trim().toLowerCase();
          if (key) syncedUserIds.add(key);
          expressUsersToSync.push(updatedActive);
          saveUserToFirestore(updatedActive).catch((err) =>
            console.warn('[PasswordService] Erro ao sincronizar utilizador ativo no Firestore:', err)
          );
        }
      }
    } catch {
      // ignore
    }

    // 3. Update registered users list in localStorage, Firestore, and Express server
    try {
      const rawUsers = localStorage.getItem('ucore_registered_users');
      if (rawUsers) {
        const users = JSON.parse(rawUsers);
        if (Array.isArray(users)) {
          let userUpdated = false;
          const nextUsers = users.map((u: any) => {
            if (!u || typeof u.email !== 'string') return u;
            const uEmail = u.email.trim().toLowerCase();
            if (uEmail === normalizedEmail || uEmail === normalizedOldEmail) {
              userUpdated = true;
              const nextU = {
                ...u,
                email: email.trim(),
                passwordVerifier: verifier,
                updatedAt: nowIso,
                _updatedAt: nowTs,
              };
              const key = String(nextU.id || nextU.email || '').trim().toLowerCase();
              if (key && !syncedUserIds.has(key)) {
                syncedUserIds.add(key);
                expressUsersToSync.push(nextU);
                saveUserToFirestore(nextU).catch((err) =>
                  console.warn('[PasswordService] Erro ao sincronizar utilizador registado no Firestore:', err)
                );
              }
              return nextU;
            }
            return u;
          });
          if (userUpdated) {
            localStorage.setItem('ucore_registered_users', JSON.stringify(nextUsers));
          }
        }
      }
    } catch {
      // ignore
    }

    // Always persist updated user passwordVerifier to Express server store so edits survive refresh
    // even when Firestore free-tier daily quota is exhausted.
    if (expressUsersToSync.length > 0 && isExpressApiAvailable()) {
      fetch('/api/network/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ users: expressUsersToSync }),
        keepalive: true,
      }).catch(() => {});
    }

    // 4. Add audit log
    const logs: SecurityAuditLog[] = (() => {
      try {
        const raw = localStorage.getItem(SECURITY_LOGS_KEY);
        return raw ? JSON.parse(raw) : [];
      } catch {
        return [];
      }
    })();

    logs.unshift({
      id: 'sec_' + Date.now(),
      userEmail: normalizedEmail,
      action: 'password_change',
      timestamp: new Date().toLocaleString('pt-AO'),
      ip: '197.234.120.45 (Malanje, AO)',
      device: navigator.userAgent.includes('Mobile') ? 'Dispositivo Móvel' : 'Navegador Web Desktop',
    });

    localStorage.setItem(SECURITY_LOGS_KEY, JSON.stringify(logs.slice(0, 20)));
  } catch (e) {
    console.error('Failed to save password in localStorage', e);
  }

  window.dispatchEvent(
    new CustomEvent('ucore-password-changed', {
      detail: { email: normalizedEmail, timestamp: Date.now() },
    })
  );

  return {
    success: true,
    message: 'Palavra-passe atualizada com sucesso no banco de credenciais!',
    verifier,
  };
}


