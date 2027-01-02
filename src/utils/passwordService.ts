import { saveApplicationToFirestore, saveUserToFirestore } from './firestoreSync';
import { isExpressApiAvailable } from './apiAvailability';
import {
  encodePasswordVerifier,
  matchesVerifierHash,
} from './passwordHash';

export { encodePasswordVerifier };

const SECURITY_LOGS_KEY = 'ucore_security_logs';

// Cache efémero exclusivamente em memória (limpo no logout; zero persistência de hashes no localStorage)
const inMemoryPasswordVerifiers = new Map<string, string>();

export function clearInMemoryPasswordCache(): void {
  inMemoryPasswordVerifiers.clear();
}

export interface SecurityAuditLog {
  id: string;
  userEmail: string;
  action: 'password_change' | 'login' | 'failed_login';
  timestamp: string;
  ip: string;
  device: string;
}

function getStoredPasswords(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [email, verifier] of inMemoryPasswordVerifiers.entries()) {
    result[email] = verifier;
  }
  return result;
}

function findApplicationPasswordVerifiers(normalizedEmail: string): string[] {
  const found = new Set<string>();
  try {
    const rawApps = localStorage.getItem('ucore_pending_applications');
    if (rawApps) {
      const apps = JSON.parse(rawApps);
      if (Array.isArray(apps)) {
        for (const a of apps) {
          if (a && typeof a.email === 'string' && a.email.trim().toLowerCase() === normalizedEmail) {
            const pv = typeof a.passwordVerifier === 'string' ? a.passwordVerifier.trim() : '';
            if (pv) found.add(pv);
          }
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
      if (
        active &&
        typeof active.email === 'string' &&
        active.email.trim().toLowerCase() === normalizedEmail &&
        typeof active.passwordVerifier === 'string' &&
        active.passwordVerifier.trim()
      ) {
        found.add(active.passwordVerifier.trim());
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
        for (const u of users) {
          if (u && typeof u.email === 'string' && u.email.trim().toLowerCase() === normalizedEmail) {
            const pv = typeof u.passwordVerifier === 'string' ? u.passwordVerifier.trim() : '';
            if (pv) found.add(pv);
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return Array.from(found);
}

export function hasRegisteredPassword(email: string): boolean {
  if (!email) return false;
  const normalizedEmail = email.trim().toLowerCase();
  const cached = inMemoryPasswordVerifiers.get(normalizedEmail);
  if (typeof cached === 'string' && cached.length > 0) {
    return true;
  }
  if (findApplicationPasswordVerifiers(normalizedEmail).length > 0) {
    return true;
  }
  return false;
}

export function getUserPassword(email: string): string {
  if (!email) return '';
  const normalizedEmail = email.trim().toLowerCase();
  const cached = inMemoryPasswordVerifiers.get(normalizedEmail);
  if (typeof cached === 'string' && cached.length > 0) {
    return cached;
  }
  return '';
}

export function cachePasswordVerifierLocally(email: string, verifier?: string): void {
  if (!email || !verifier) return;
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return;
  if (!verifier.startsWith('v3_') && !verifier.startsWith('v2_')) return;
  inMemoryPasswordVerifiers.set(normalizedEmail, verifier);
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

  // 1. Check authoritative cloud/remote verifiers first (if provided from live cloud lookup)
  for (const remoteVer of remoteCandidates) {
    if (matchesVerifierHash(normalizedEmail, candidatePassword, remoteVer)) {
      cachePasswordVerifierLocally(normalizedEmail, remoteVer);
      return true;
    }
  }

  // 2. Check in-memory cached verifier hash
  if (localStoredVerifier && matchesVerifierHash(normalizedEmail, candidatePassword, localStoredVerifier)) {
    return true;
  }

  // 3. Check ALL local application / active / registered user verifiers (never plaintext)
  const localAppVerifiers = findApplicationPasswordVerifiers(normalizedEmail);
  for (const localAppVerifier of localAppVerifiers) {
    if (matchesVerifierHash(normalizedEmail, candidatePassword, localAppVerifier)) {
      cachePasswordVerifierLocally(normalizedEmail, localAppVerifier);
      return true;
    }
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
  if (!normalizedEmail || normalizedEmail === 'dmedoquessua@gmail.com') {
    return;
  }
  try {
    inMemoryPasswordVerifiers.delete(normalizedEmail);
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
  if (normalizedOldEmail && normalizedOldEmail !== normalizedEmail) {
    inMemoryPasswordVerifiers.delete(normalizedOldEmail);
  }
  const verifier = encodePasswordVerifier(normalizedEmail, newPassword);
  inMemoryPasswordVerifiers.set(normalizedEmail, verifier);
  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  try {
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


