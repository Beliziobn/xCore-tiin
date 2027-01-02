import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { onIdTokenChanged } from 'firebase/auth';
import { auth } from './firebase';
import { guardFirebasePopupResolverProactiveInit } from './utils/googleAuth';
import { isExpressApiAvailable } from './utils/apiAvailability';
import {
  callSupabaseRelay,
  ensureSigreSessionReady,
  hasActiveSigreServerSession,
  shouldUseServerSupabaseRelay,
} from './utils/sigreSession';

const RUNTIME_SUPABASE_STORAGE_KEY = 'sigre_supabase_runtime_config_v1';
const PRODUCTION_PORTAL_ORIGIN = 'https://sigredmedoquessua.com';

const envSupabaseUrl =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL
    ? String(import.meta.env.VITE_SUPABASE_URL).trim()
    : '';

const envSupabaseAnonKey =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY
    ? String(import.meta.env.VITE_SUPABASE_ANON_KEY).trim()
    : '';

const envActiveDb =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_ACTIVE_DB
    ? String(import.meta.env.VITE_ACTIVE_DB).trim().toLowerCase()
    : 'supabase';

const envUseFirebaseJwtForSupabase =
  typeof import.meta !== 'undefined' &&
  String(import.meta.env?.VITE_SUPABASE_FIREBASE_AUTH || '').trim().toLowerCase() === 'true';

export const SUPABASE_URL = envSupabaseUrl;
export const SUPABASE_ANON_KEY = envSupabaseAnonKey;

interface RuntimeSupabaseConfig {
  url: string;
  anonKey: string;
  firebaseJwtAuth?: boolean;
  updatedAt?: string;
}

function isValidSupabaseUrl(raw: string): boolean {
  return /^https:\/\/[a-z0-9.-]+/i.test(String(raw || '').trim());
}

function readStoredRuntimeConfig(): RuntimeSupabaseConfig | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(RUNTIME_SUPABASE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const url = String(parsed?.url || '').trim();
    const anonKey = String(parsed?.anonKey || '').trim();
    if (isValidSupabaseUrl(url) && anonKey) {
      return {
        url,
        anonKey,
        firebaseJwtAuth: typeof parsed?.firebaseJwtAuth === 'boolean' ? parsed.firebaseJwtAuth : undefined,
      };
    }
  } catch {}
  return null;
}

function readWindowRuntimeConfig(): RuntimeSupabaseConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const win = window as any;
    const url = String(win.__SIGRE_SUPABASE_URL__ || '').trim();
    const anonKey = String(win.__SIGRE_SUPABASE_ANON_KEY__ || '').trim();
    if (isValidSupabaseUrl(url) && anonKey) {
      return {
        url,
        anonKey,
        firebaseJwtAuth:
          typeof win.__SIGRE_SUPABASE_FIREBASE_AUTH__ === 'boolean'
            ? win.__SIGRE_SUPABASE_FIREBASE_AUTH__
            : undefined,
      };
    }
  } catch {}
  return null;
}

export function getSupabaseUrl(): string {
  const winCfg = readWindowRuntimeConfig();
  if (winCfg?.url) return winCfg.url;
  if (isValidSupabaseUrl(envSupabaseUrl)) return envSupabaseUrl;
  const stored = readStoredRuntimeConfig();
  if (stored?.url) return stored.url;
  return '';
}

export function getSupabaseAnonKey(): string {
  const winCfg = readWindowRuntimeConfig();
  if (winCfg?.anonKey) return winCfg.anonKey;
  if (envSupabaseAnonKey) return envSupabaseAnonKey;
  const stored = readStoredRuntimeConfig();
  if (stored?.anonKey) return stored.anonKey;
  return '';
}

export function isSupabaseFirebaseJwtEnabled(): boolean {
  const winCfg = readWindowRuntimeConfig();
  if (typeof winCfg?.firebaseJwtAuth === 'boolean') return winCfg.firebaseJwtAuth;
  if (envUseFirebaseJwtForSupabase) return true;
  // Em domínios estáticos (ex.: sigredmedoquessua.com sem servidor Express), um valor antigo
  // cached em localStorage (firebaseJwtAuth: true) nunca deve bloquear utilizadores com AUTH_REQUIRED
  // antes de /version.json confirmar explicitamente esse modo.
  if (!isExpressApiAvailable()) return false;
  const stored = readStoredRuntimeConfig();
  if (typeof stored?.firebaseJwtAuth === 'boolean') return stored.firebaseJwtAuth;
  return false;
}

let firebaseAuthSettled = false;
let cachedFirebaseJwt: { uid: string; token: string; expMs: number } | null = null;
let inFlightAuthReadyPromise: Promise<void> | null = null;
let inFlightFirebaseTokenPromise: { uid: string; promise: Promise<string | null> } | null = null;
let supabaseInstance: SupabaseClient | null = null;
let activeClientKey = '';
let authListenerAttached = false;
let networkHydrationListenerAttached = false;
let hydratePromise: Promise<boolean> | null = null;
export let supabase: SupabaseClient | null = null;

function parseJwtExpiryMs(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return 0;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64));
    return typeof json?.exp === 'number' ? json.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

/**
 * Aguarda o Firebase Auth restaurar a sessão persistida apenas no arranque inicial (<= 500ms)
 * para evitar bloqueios em pedidos subsequentes quando não há sessão Firebase ativa.
 */
export async function waitForFirebaseAuthReady(timeoutMs: number = 2500): Promise<void> {
  if (firebaseAuthSettled || !auth || typeof (auth as any).authStateReady !== 'function') return;
  if (inFlightAuthReadyPromise) return inFlightAuthReadyPromise;
  let timer: ReturnType<typeof setTimeout> | null = null;
  inFlightAuthReadyPromise = (async () => {
    let resolvedNormally = false;
    try {
      // Attach .catch() directly to authStateReady() so a late rejection after timeoutMs never becomes unhandled
      const safeReadyPromise = Promise.resolve((auth as any).authStateReady())
        .then(() => {
          resolvedNormally = true;
          firebaseAuthSettled = true;
        })
        .catch(() => {
          resolvedNormally = true;
          firebaseAuthSettled = true;
        });
      await Promise.race([
        safeReadyPromise,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
      if (resolvedNormally || Boolean(auth?.currentUser)) {
        firebaseAuthSettled = true;
      }
    } catch {
      // Segue sem bloquear se o Firebase Auth falhar temporariamente
    } finally {
      if (timer) clearTimeout(timer);
      inFlightAuthReadyPromise = null;
    }
  })();
  return inFlightAuthReadyPromise;
}

/**
 * Returns true if valid Supabase URL + Anon Key are present (build-time or runtime-hydrated).
 */
export function hasSupabaseCredentials(): boolean {
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  return Boolean(url && key && isValidSupabaseUrl(url));
}

/**
 * @deprecated Mantido apenas por compatibilidade de importação. O Supabase é sempre o banco principal.
 */
export function setSupabaseEmergencyFailover(_active: boolean): void {
  // No-op: evita estado dividido (split-brain) por flags antigas no localStorage
}

/**
 * Single Unified Cloud Database Guard:
 * Supabase is now the SOLE primary database across ALL devices whenever
 * Supabase credentials are present (either baked at build time or hydrated at runtime).
 */
export function isSupabaseConfigured(): boolean {
  if (!hasSupabaseCredentials()) return false;
  return envActiveDb !== 'disabled';
}

export function getActiveCloudBackend(): 'supabase' {
  return 'supabase';
}

let preconnectInjected = false;
function injectSupabasePreconnect(url: string): void {
  if (preconnectInjected || typeof document === 'undefined' || !url) return;
  try {
    const origin = new URL(url).origin;
    if (!origin) return;
    if (!document.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = origin;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    }
    preconnectInjected = true;
  } catch {}
}

function attachFirebaseAuthStateBridge(): void {
  if (authListenerAttached || typeof window === 'undefined' || !auth) return;
  authListenerAttached = true;
  guardFirebasePopupResolverProactiveInit(auth);
  try {
    let lastDispatchedUid: string | null | undefined = undefined;
    onIdTokenChanged(
      auth,
      async (user) => {
        firebaseAuthSettled = true;
        const uid = user?.uid || null;
        if (!user) {
          cachedFirebaseJwt = null;
        } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          try {
            const token = await user.getIdToken(false);
            cachedFirebaseJwt = {
              uid: user.uid,
              token,
              expMs: parseJwtExpiryMs(token) || Date.now() + 45 * 60 * 1000,
            };
          } catch {
            cachedFirebaseJwt = null;
          }
        }
        if (uid !== lastDispatchedUid) {
          lastDispatchedUid = uid;
          try {
            window.dispatchEvent(
              new CustomEvent('sigre-firebase-auth-changed', {
                detail: { uid, email: user?.email || null },
              })
            );
          } catch {}
        }
      },
      () => {
        // Silencia falhas transitórias de rede do listener Firebase Auth (ex.: auth/network-request-failed)
        firebaseAuthSettled = true;
        cachedFirebaseJwt = null;
      }
    );
  } catch {
    // Ignora em ambientes sem suporte a auth listener
  }
}

export function getSupabaseClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  if (!url || !key || !isValidSupabaseUrl(url)) return null;

  const useFirebaseJwt = isSupabaseFirebaseJwtEnabled();
  const cacheSignature = `${url}|${key}|${useFirebaseJwt ? 'jwt' : 'anon'}`;

  if (!supabaseInstance || activeClientKey !== cacheSignature) {
    injectSupabasePreconnect(url);
    attachFirebaseAuthStateBridge();
    activeClientKey = cacheSignature;
    supabaseInstance = createClient(url, key, {
      ...(useFirebaseJwt
        ? {
            accessToken: async () => {
              try {
                if (!auth?.currentUser && !firebaseAuthSettled) {
                  await waitForFirebaseAuthReady(2500);
                }
                const user = auth?.currentUser;
                if (!user) return null;
                if (
                  cachedFirebaseJwt &&
                  cachedFirebaseJwt.uid === user.uid &&
                  cachedFirebaseJwt.expMs > Date.now() + 60_000
                ) {
                  return cachedFirebaseJwt.token;
                }
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                  return cachedFirebaseJwt && cachedFirebaseJwt.uid === user.uid ? cachedFirebaseJwt.token : null;
                }
                if (typeof user.getIdToken === 'function') {
                  if (inFlightFirebaseTokenPromise && inFlightFirebaseTokenPromise.uid === user.uid) {
                    return await inFlightFirebaseTokenPromise.promise;
                  }
                  const targetUid = user.uid;
                  const tokenPromise = Promise.resolve(user.getIdToken(false))
                    .then((fresh) => {
                      cachedFirebaseJwt = {
                        uid: targetUid,
                        token: fresh,
                        expMs: parseJwtExpiryMs(fresh) || Date.now() + 45 * 60 * 1000,
                      };
                      return fresh;
                    })
                    .catch(() =>
                      cachedFirebaseJwt &&
                      cachedFirebaseJwt.uid === targetUid &&
                      cachedFirebaseJwt.expMs > Date.now() + 5_000
                        ? cachedFirebaseJwt.token
                        : null
                    )
                    .finally(() => {
                      if (inFlightFirebaseTokenPromise?.promise === tokenPromise) {
                        inFlightFirebaseTokenPromise = null;
                      }
                    });
                  inFlightFirebaseTokenPromise = { uid: targetUid, promise: tokenPromise };
                  return await tokenPromise;
                }
              } catch {}
              return null;
            },
          }
        : {}),
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    supabase = supabaseInstance;
  }

  return supabaseInstance;
}

supabase = getSupabaseClient();

/**
 * Configura dinamicamente as credenciais públicas do Supabase (URL + Anon Key) em runtime,
 * permitindo que pacotes offline (APK / EXE) recebam ligação ao Supabase sem recompilação.
 */
export function configureSupabaseRuntime(config: {
  url?: string;
  anonKey?: string;
  firebaseJwtAuth?: boolean;
}): boolean {
  const cleanUrl = String(config?.url || '').trim().replace(/\/+$/, '');
  const cleanKey = String(config?.anonKey || '').trim();
  if (!isValidSupabaseUrl(cleanUrl) || !cleanKey) {
    return false;
  }

  const prevUrl = getSupabaseUrl();
  const prevKey = getSupabaseAnonKey();
  const prevJwt = isSupabaseFirebaseJwtEnabled();
  const nextJwt = typeof config?.firebaseJwtAuth === 'boolean' ? config.firebaseJwtAuth : prevJwt;
  const changed = prevUrl !== cleanUrl || prevKey !== cleanKey || prevJwt !== nextJwt || !supabaseInstance;

  if (typeof window !== 'undefined') {
    const win = window as any;
    win.__SIGRE_SUPABASE_URL__ = cleanUrl;
    win.__SIGRE_SUPABASE_ANON_KEY__ = cleanKey;
    if (typeof config?.firebaseJwtAuth === 'boolean') {
      win.__SIGRE_SUPABASE_FIREBASE_AUTH__ = config.firebaseJwtAuth;
    }
    try {
      window.localStorage?.setItem(
        RUNTIME_SUPABASE_STORAGE_KEY,
        JSON.stringify({
          url: cleanUrl,
          anonKey: cleanKey,
          ...(typeof config?.firebaseJwtAuth === 'boolean'
            ? { firebaseJwtAuth: config.firebaseJwtAuth }
            : {}),
          updatedAt: new Date().toISOString(),
        })
      );
    } catch {}
  }

  const client = getSupabaseClient();
  supabase = client;

  if (changed && client && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('sigre-supabase-ready', {
          detail: { url: cleanUrl },
        })
      );
    } catch {}
  }
  return Boolean(client);
}

export function attachSupabaseNetworkHydration(): void {
  if (networkHydrationListenerAttached || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  networkHydrationListenerAttached = true;
  const onReconnect = () => {
    if (!hasSupabaseCredentials() || !getSupabaseClient()) {
      void hydrateSupabaseRuntimeConfig();
    }
  };
  window.addEventListener('online', onReconnect);
  window.addEventListener('sigre-network-reconnected', onReconnect);
}

/**
 * Garante que o cache local de credenciais públicas fica sincronizado quando o bundle web já traz VITE_SUPABASE_*.
 * Caso contrário, tenta descobrir as credenciais públicas a partir de `/version.json` ou `/api/runtime-config`
 * (local ou em `https://sigredmedoquessua.com`), desbloqueando o Supabase em APK e EXE standalone.
 */
let runtimeAuthFlagVerified = false;

export async function hydrateSupabaseRuntimeConfig(): Promise<boolean> {
  attachSupabaseNetworkHydration();
  if (hasSupabaseCredentials()) {
    const url = getSupabaseUrl();
    const key = getSupabaseAnonKey();
    const currentJwtFlag = isSupabaseFirebaseJwtEnabled();
    if (typeof window !== 'undefined' && window.localStorage && url && key) {
      try {
        const stored = readStoredRuntimeConfig();
        if (!stored || stored.url !== url || stored.anonKey !== key || stored.firebaseJwtAuth !== currentJwtFlag) {
          window.localStorage.setItem(
            RUNTIME_SUPABASE_STORAGE_KEY,
            JSON.stringify({
              url,
              anonKey: key,
              firebaseJwtAuth: currentJwtFlag,
              updatedAt: new Date().toISOString(),
            })
          );
        }
      } catch {}
    }
    supabase = getSupabaseClient();
    // Auto-heal bidirecional de browsers cujo localStorage tenha cached firebaseJwtAuth desactualizado
    if (
      !envUseFirebaseJwtForSupabase &&
      !runtimeAuthFlagVerified &&
      typeof window !== 'undefined' &&
      typeof fetch === 'function'
    ) {
      runtimeAuthFlagVerified = true;
      void (async () => {
        const origin = String(window.location?.origin || '').trim();
        const probeUrls =
          origin && !origin.startsWith('file:')
            ? isExpressApiAvailable()
              ? ['/api/runtime-config', '/version.json']
              : ['/version.json']
            : [];
        for (const ep of probeUrls) {
          try {
            const r = await fetch(ep, { method: 'GET', cache: 'no-store' });
            if (!r.ok) continue;
            const ct = (r.headers.get('content-type') || '').toLowerCase();
            if (!ct.includes('application/json') && !ep.endsWith('.json')) continue;
            const d = await r.json();
            if (d?.supabaseFirebaseAuth === true || d?.supabaseFirebaseAuth === false) {
              const serverJwtFlag = d?.supabaseFirebaseAuth === true;
              const storedNow = readStoredRuntimeConfig();
              if (serverJwtFlag !== currentJwtFlag || storedNow?.firebaseJwtAuth !== serverJwtFlag) {
                configureSupabaseRuntime({
                  url: String(d.supabaseUrl || url),
                  anonKey: String(d.supabaseAnonKey || key),
                  firebaseJwtAuth: serverJwtFlag,
                });
              }
              break;
            }
          } catch {}
        }
      })();
    }
    return true;
  }

  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return false;
  }

  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    const candidates: string[] = [];
    const origin = String(window.location?.origin || '').trim();
    const isExpressLikeHost =
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      origin.endsWith('.run.app');
    const customApiOrigin = String((window as any).__SIGRE_API_ORIGIN__ || '').trim().replace(/\/+$/, '');

    if (customApiOrigin) {
      candidates.push(`${customApiOrigin}/api/runtime-config`);
      candidates.push(`${customApiOrigin}/version.json`);
    }
    if (isExpressLikeHost) {
      candidates.push('/api/runtime-config');
    }
    if (origin && !origin.startsWith('file:')) {
      candidates.push('/version.json');
    }
    if (origin !== PRODUCTION_PORTAL_ORIGIN) {
      candidates.push(`${PRODUCTION_PORTAL_ORIGIN}/version.json`);
      candidates.push(`${PRODUCTION_PORTAL_ORIGIN}/api/runtime-config`);
    }

    for (const endpoint of candidates) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
      try {
        const res = await fetch(endpoint, {
          method: 'GET',
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json') && !endpoint.endsWith('.json')) continue;
        const data = await res.json();
        const url = String(data?.supabaseUrl || data?.VITE_SUPABASE_URL || '').trim();
        const anonKey = String(data?.supabaseAnonKey || data?.VITE_SUPABASE_ANON_KEY || '').trim();
        if (isValidSupabaseUrl(url) && anonKey) {
          return configureSupabaseRuntime({
            url,
            anonKey,
            firebaseJwtAuth:
              typeof data?.supabaseFirebaseAuth === 'boolean' ? data.supabaseFirebaseAuth : undefined,
          });
        }
      } catch {
        // try next source
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    return hasSupabaseCredentials();
  })().finally(() => {
    hydratePromise = null;
  });

  return hydratePromise;
}

/**
 * Returns true when the current client can send an authenticated JWT
 * (or when strict Firebase JWT mode is disabled).
 */
export function hasActiveSupabaseAuthSession(): boolean {
  if (!isSupabaseFirebaseJwtEnabled()) return true;
  if (isExpressApiAvailable() && hasActiveSigreServerSession()) return true;
  return Boolean(auth?.currentUser || (cachedFirebaseJwt && cachedFirebaseJwt.expMs > Date.now()));
}

export async function testSupabaseConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  authRequired?: boolean;
  hasProfile?: boolean;
  isDme?: boolean;
  schoolId?: string | null;
  error?: string;
}> {
  if (isExpressApiAvailable() && !shouldUseServerSupabaseRelay()) {
    await ensureSigreSessionReady(2000);
  }
  if (shouldUseServerSupabaseRelay()) {
    try {
      const relayHealth = await callSupabaseRelay<any>('/api/supabase/health', { method: 'GET' });
      if (relayHealth && typeof relayHealth === 'object' && typeof relayHealth.connected === 'boolean') {
        return relayHealth;
      }
    } catch {
      // Fall through to direct check if relay momentarily unavailable
    }
  }
  if (!getSupabaseClient()) {
    await hydrateSupabaseRuntimeConfig().catch(() => false);
  }
  const client = getSupabaseClient();
  if (!client) {
    return {
      configured: false,
      connected: false,
      schemaReady: false,
      error: 'VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY ainda não estão configurados.',
    };
  }
  try {
    // 1. Sonda canónica segura (sem PII): distingue schema em falta vs. JWT em falta
    const healthRes = await client.rpc('sigre_connection_health');
    if (!healthRes.error && healthRes.data && typeof healthRes.data === 'object') {
      const h = healthRes.data as Record<string, any>;
      const schemaReady = Boolean(h.schema_ready);
      const isAuthenticated = Boolean(h.authenticated);
      return {
        configured: true,
        connected: true,
        schemaReady,
        authRequired: isSupabaseFirebaseJwtEnabled() && !isAuthenticated,
        hasProfile: Boolean(h.has_profile),
        isDme: Boolean(h.is_dme),
        schoolId: typeof h.school_id === 'string' ? h.school_id : null,
        ...(!schemaReady
          ? { error: 'Ligação ao Supabase OK, mas as tabelas principais ainda não foram criadas.' }
          : {}),
      };
    }

    // 2. Fallback compatível caso sigre_connection_health ainda não tenha sido aplicada
    const { error } = await client.from('stats').select('id').limit(1);
    if (error) {
      const msg = String(error.message || '');
      const lower = msg.toLowerCase();
      const missingTable =
        lower.includes('does not exist') ||
        lower.includes('schema cache') ||
        error.code === '42P01' ||
        error.code === 'PGRST205';
      const isAuthDenied =
        error.code === '42501' ||
        error.code === 'PGRST301' ||
        lower.includes('permission denied') ||
        lower.includes('jwt');
      if (isAuthDenied) {
        return {
          configured: true,
          connected: true,
          schemaReady: true,
          authRequired: true,
          error: 'Ligação e esquema OK; sessão autenticada (JWT Firebase) obrigatória para leitura.',
        };
      }
      return {
        configured: true,
        connected: !missingTable,
        schemaReady: false,
        error: missingTable
          ? 'Ligação ao Supabase OK, mas as tabelas ainda não foram criadas. Execute o ficheiro supabase/schema.sql no SQL Editor do Supabase.'
          : msg,
      };
    }
    return { configured: true, connected: true, schemaReady: true };
  } catch (err: any) {
    return {
      configured: true,
      connected: false,
      schemaReady: false,
      error: err?.message || 'Erro de ligação ao Supabase.',
    };
  }
}
