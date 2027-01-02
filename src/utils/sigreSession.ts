import { auth } from '../firebase';
import { isExpressApiAvailable, resolveApiUrl } from './apiAvailability';

export interface SigreClientActor {
  uid: string;
  email: string;
  role: 'admin' | 'diretor' | 'professor' | string;
  scope?: 'administracao' | 'escola' | string;
  adminRole?: string;
  schoolRole?: string;
  schoolId?: string;
  schoolName?: string;
  status: string;
  isDme: boolean;
  isMasterAdmin: boolean;
  hasProfile: boolean;
  authMethod?: 'sigre_session' | 'firebase_jwt' | string;
}

export interface SigrePasswordLoginResult {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  needsPasswordActivation?: boolean;
  hasAccount?: boolean;
  sessionToken?: string;
  actor?: SigreClientActor;
  records?: {
    user: Record<string, any> | null;
    application: Record<string, any> | null;
    director: Record<string, any> | null;
    teacher: Record<string, any> | null;
    dmeStaff: Record<string, any> | null;
  };
}

// Keep session token strictly in memory (NEVER localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;
let inMemorySessionActor: SigreClientActor | null = null;
let inFlightRefreshPromise: Promise<boolean> | null = null;
let inFlightFirebaseExchangePromise: Promise<boolean> | null = null;
let lastFirebaseExchangeAttemptAt = 0;

function notifySigreSessionReady(source: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent('sigre-auth-session-ready', {
        detail: { source, ts: Date.now() },
      })
    );
  } catch {}
}

export function setSigreInMemorySession(
  token: string | null | undefined,
  actor?: SigreClientActor | null
): void {
  const clean = typeof token === 'string' && token.trim() ? token.trim() : null;
  const hadActiveToken = Boolean(inMemorySessionToken);
  const prevUid = String(inMemorySessionActor?.uid || inMemorySessionActor?.email || '').trim().toLowerCase();
  inMemorySessionToken = clean;
  if (actor) {
    inMemorySessionActor = actor;
  } else if (!clean) {
    inMemorySessionActor = null;
  }
  const nextUid = String(inMemorySessionActor?.uid || inMemorySessionActor?.email || '').trim().toLowerCase();
  // Only dispatch session-ready when transitioning from unauthenticated -> authenticated or switching user,
  // preventing silent token renewals from tearing down live subscriptions & oscillating UI state.
  if (clean && (!hadActiveToken || (nextUid && prevUid && nextUid !== prevUid))) {
    notifySigreSessionReady('session-set');
  }
}

export function clearSigreInMemorySession(): void {
  inMemorySessionToken = null;
  inMemorySessionActor = null;
}

export function getSigreSessionToken(): string | null {
  return inMemorySessionToken;
}

export function getSigreSessionActor(): SigreClientActor | null {
  return inMemorySessionActor;
}

export function hasActiveSigreServerSession(): boolean {
  return Boolean(inMemorySessionToken);
}

export function shouldUseServerSupabaseRelay(): boolean {
  if (!isExpressApiAvailable()) return false;
  return Boolean(inMemorySessionToken);
}

async function waitAuthStateIfAvailable(timeoutMs = 2500): Promise<void> {
  if (!auth || auth.currentUser || typeof (auth as any).authStateReady !== 'function') return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  await Promise.race([
    Promise.resolve((auth as any).authStateReady()).catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function getFirebaseIdTokenSafe(forceRefresh = false): Promise<string | null> {
  try {
    if (!auth) return null;
    await waitAuthStateIfAvailable(2500);
    const cu = auth.currentUser;
    if (!cu || typeof cu.getIdToken !== 'function') return null;
    const tok = await cu.getIdToken(forceRefresh);
    return tok && tok.trim() ? tok.trim() : null;
  } catch {
    return null;
  }
}

async function buildInternalRelayHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'x-sigre-client-request': 'sigre-quessua-2026',
    ...(extra || {}),
  };
  if (inMemorySessionToken) {
    headers['X-SIGRE-Session'] = inMemorySessionToken;
  }
  const fbToken = await getFirebaseIdTokenSafe(false);
  if (fbToken) {
    headers['Authorization'] = `Bearer ${fbToken}`;
  }
  return headers;
}

export async function exchangeFirebaseTokenForSigreSession(forceRefresh = false): Promise<boolean> {
  if (!isExpressApiAvailable()) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (inFlightFirebaseExchangePromise && !forceRefresh) {
    return inFlightFirebaseExchangePromise;
  }

  const now = Date.now();
  if (!forceRefresh && inMemorySessionToken && now - lastFirebaseExchangeAttemptAt < 15_000) {
    return true;
  }

  inFlightFirebaseExchangePromise = (async () => {
    lastFirebaseExchangeAttemptAt = Date.now();
    try {
      const idToken = await getFirebaseIdTokenSafe(forceRefresh);
      if (!idToken) return false;
      const res = await fetch(resolveApiUrl('/api/auth/session/firebase'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-sigre-client-request': 'sigre-quessua-2026',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ idToken }),
      });
      if (!res.ok) return false;
      const json = await res.json();
      if (json?.ok && json?.sessionToken) {
        setSigreInMemorySession(json.sessionToken, json.actor || null);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      inFlightFirebaseExchangePromise = null;
    }
  })();

  return inFlightFirebaseExchangePromise;
}

export async function establishSigrePasswordSession(
  email: string,
  password: string
): Promise<SigrePasswordLoginResult> {
  if (!isExpressApiAvailable()) {
    return { ok: false, status: 503, error: 'Servidor Express indisponível neste modo.' };
  }
  try {
    const res = await fetch(resolveApiUrl('/api/auth/session/login'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-sigre-client-request': 'sigre-quessua-2026',
      },
      body: JSON.stringify({ email, password }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.ok && json?.sessionToken) {
      setSigreInMemorySession(json.sessionToken, json.actor || null);
      return {
        ok: true,
        status: res.status,
        sessionToken: json.sessionToken,
        actor: json.actor,
        records: json.records,
      };
    }
    return {
      ok: false,
      status: res.status,
      code: json?.code,
      error: json?.error || 'Falha ao autenticar no servidor SIGRE.',
      needsPasswordActivation: Boolean(json?.needsPasswordActivation),
      hasAccount: Boolean(json?.hasAccount),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: err?.message || 'Sem ligação ao servidor SIGRE.',
    };
  }
}

export async function refreshSigreServerSession(): Promise<boolean> {
  if (!isExpressApiAvailable()) return false;
  if (inFlightRefreshPromise) return inFlightRefreshPromise;

  inFlightRefreshPromise = (async () => {
    try {
      const headers = await buildInternalRelayHeaders();
      const res = await fetch(resolveApiUrl('/api/auth/session'), {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json?.authenticated && json?.sessionToken) {
          setSigreInMemorySession(json.sessionToken, json.actor || null);
          return true;
        }
      }
      // Cookie absent/expired — ensure Firebase Auth state finished hydrating before concluding unauthenticated
      await waitAuthStateIfAvailable(2500);
      if (auth?.currentUser) {
        const exchanged = await exchangeFirebaseTokenForSigreSession(false);
        if (exchanged) return true;
        return await exchangeFirebaseTokenForSigreSession(true);
      }
      return false;
    } catch {
      return false;
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  return inFlightRefreshPromise;
}

export async function ensureSigreSessionReady(timeoutMs = 2000): Promise<boolean> {
  if (inMemorySessionToken) return true;
  if (!isExpressApiAvailable()) return false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      refreshSigreServerSession(),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(Boolean(inMemorySessionToken)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function ensureRelaySessionIfExpress(timeoutMs = 2500): Promise<boolean> {
  if (shouldUseServerSupabaseRelay()) return true;
  if (!isExpressApiAvailable()) return false;
  await ensureSigreSessionReady(timeoutMs);
  return shouldUseServerSupabaseRelay();
}

/**
 * Keeps the Express SIGRE session silently warm while a tab stays open for long periods
 * (every 15 min when visible and when returning after >= 10 min hidden), without tearing down UI subscriptions.
 */
export function startSigreSessionKeepAlive(intervalMs = 15 * 60_000): () => void {
  if (typeof window === 'undefined' || !isExpressApiAvailable()) {
    return () => {};
  }
  let active = true;
  let lastRefreshAt = Date.now();

  const silentRefresh = () => {
    if (!active) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    lastRefreshAt = Date.now();
    void refreshSigreServerSession().catch(() => false);
  };

  const timer = window.setInterval(silentRefresh, Math.max(5 * 60_000, intervalMs));

  const onVisibility = () => {
    if (!active || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    if (Date.now() - lastRefreshAt >= 10 * 60_000 || !inMemorySessionToken) {
      silentRefresh();
    }
  };
  const onOnline = () => {
    if (!active) return;
    if (!inMemorySessionToken || Date.now() - lastRefreshAt >= 5 * 60_000) {
      silentRefresh();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }
  window.addEventListener('online', onOnline);

  return () => {
    active = false;
    window.clearInterval(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    window.removeEventListener('online', onOnline);
  };
}

export async function registerAccountViaServer(payload: {
  user: Record<string, any>;
  application: Record<string, any>;
  rawPassword: string;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  userId?: string;
  applicationId?: string;
  sessionToken?: string;
  actor?: SigreClientActor;
}> {
  if (!isExpressApiAvailable()) {
    return { ok: false, status: 503, error: 'Servidor Express indisponível neste ambiente.' };
  }
  try {
    const res = await fetch(resolveApiUrl('/api/auth/register-account'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-sigre-client-request': 'sigre-quessua-2026',
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.ok) {
      if (json.sessionToken) {
        setSigreInMemorySession(json.sessionToken, json.actor || null);
      }
      return {
        ok: true,
        status: res.status,
        userId: json.userId,
        applicationId: json.applicationId,
        sessionToken: json.sessionToken,
        actor: json.actor,
      };
    }
    return { ok: false, status: res.status, error: json?.error || 'Não foi possível concluir o registo na nuvem.' };
  } catch (err: any) {
    return { ok: false, status: 0, error: err?.message || 'Erro de rede ao registar conta.' };
  }
}

export async function resetPasswordByBiViaServer(payload: {
  email: string;
  biNumber: string;
  newPassword: string;
}): Promise<{ ok: boolean; status: number; error?: string; verifier?: string }> {
  if (!isExpressApiAvailable()) {
    return { ok: false, status: 503, error: 'Servidor Express indisponível neste ambiente.' };
  }
  try {
    const res = await fetch(resolveApiUrl('/api/auth/reset-password-bi'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-sigre-client-request': 'sigre-quessua-2026',
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.ok) {
      return { ok: true, status: res.status, verifier: json.verifier };
    }
    return { ok: false, status: res.status, error: json?.error || 'Não foi possível redefinir a palavra-passe.' };
  } catch (err: any) {
    return { ok: false, status: 0, error: err?.message || 'Erro de ligação ao redefinir palavra-passe.' };
  }
}

export async function logoutSigreServerSession(): Promise<void> {
  clearSigreInMemorySession();
  if (!isExpressApiAvailable()) return;
  try {
    await fetch(resolveApiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-sigre-client-request': 'sigre-quessua-2026',
      },
    });
  } catch {}
}

export async function callSupabaseRelay<T = any>(
  path: string,
  options?: { method?: string; body?: any; timeoutMs?: number }
): Promise<T> {
  if (!isExpressApiAvailable()) {
    throw new Error('Express relay unavailable in static mode.');
  }

  const method = String(options?.method || (options?.body !== undefined ? 'POST' : 'GET')).toUpperCase();
  const url = resolveApiUrl(path);

  const executeAttempt = async (allowReauthRetry: boolean): Promise<T> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = options?.timeoutMs ?? 15_000;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const headers = await buildInternalRelayHeaders(
        method !== 'GET' && method !== 'HEAD' ? { 'Content-Type': 'application/json' } : undefined
      );
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers,
        cache: 'no-store',
        ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (res.status === 401 && allowReauthRetry) {
        const prevToken = inMemorySessionToken;
        clearSigreInMemorySession();
        let refreshed = await refreshSigreServerSession();
        if (!refreshed && auth?.currentUser) {
          refreshed = await exchangeFirebaseTokenForSigreSession(true);
        }
        if (refreshed) {
          return executeAttempt(false);
        }
        // Keep previous token cleared if server explicitly rejected it
        void prevToken;
      }

      const json = await res.json().catch(() => null);
      if (json && typeof json === 'object') {
        if (json.ok === false && !json.error) {
          return {
            ...json,
            error: {
              code: json.staticCdnMode ? 'STATIC_CDN_MODE' : String(res.status || 'RELAY_ERROR'),
              message: json.message || `Erro HTTP ${res.status} no servidor SIGRE.`,
            },
          } as unknown as T;
        }
        return json as T;
      }
      if (!res.ok) {
        return {
          ok: false,
          error: { code: String(res.status), message: `Erro HTTP ${res.status} no servidor SIGRE.` },
        } as unknown as T;
      }
      return { ok: true } as unknown as T;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  return executeAttempt(true);
}
