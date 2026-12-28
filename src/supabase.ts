import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { onIdTokenChanged } from 'firebase/auth';
import { auth } from './firebase';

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

export function isSupabaseFirebaseJwtEnabled(): boolean {
  return envUseFirebaseJwtForSupabase;
}

let firebaseAuthSettled = false;
let cachedFirebaseJwt: { uid: string; token: string; expMs: number } | null = null;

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
export async function waitForFirebaseAuthReady(timeoutMs: number = 500): Promise<void> {
  if (firebaseAuthSettled || !auth || typeof (auth as any).authStateReady !== 'function') return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      (auth as any).authStateReady(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // Segue sem bloquear se o Firebase Auth falhar temporariamente
  } finally {
    firebaseAuthSettled = true;
    if (timer) clearTimeout(timer);
  }
}

/**
 * Returns true if valid Supabase URL + Anon Key are present.
 */
export function hasSupabaseCredentials(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      /^https:\/\/[a-z0-9.-]+/i.test(SUPABASE_URL)
  );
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
 * Supabase credentials are present (never depends on per-device localStorage flags
 * or an omitted VITE_ACTIVE_DB env var).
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

let supabaseInstance: SupabaseClient | null = null;
let authListenerAttached = false;

function attachFirebaseAuthStateBridge(): void {
  if (authListenerAttached || typeof window === 'undefined' || !auth) return;
  authListenerAttached = true;
  try {
    let lastDispatchedUid: string | null | undefined = undefined;
    onIdTokenChanged(auth, async (user) => {
      firebaseAuthSettled = true;
      const uid = user?.uid || null;
      if (!user) {
        cachedFirebaseJwt = null;
      } else {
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
    });
  } catch {
    // Ignora em ambientes sem suporte a auth listener
  }
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!hasSupabaseCredentials()) return null;
  if (!supabaseInstance) {
    injectSupabasePreconnect(SUPABASE_URL);
    attachFirebaseAuthStateBridge();
    supabaseInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      ...(envUseFirebaseJwtForSupabase
        ? {
            accessToken: async () => {
              try {
                if (!auth?.currentUser && !firebaseAuthSettled) {
                  await waitForFirebaseAuthReady(500);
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
                if (typeof user.getIdToken === 'function') {
                  const fresh = await user.getIdToken(false);
                  cachedFirebaseJwt = {
                    uid: user.uid,
                    token: fresh,
                    expMs: parseJwtExpiryMs(fresh) || Date.now() + 45 * 60 * 1000,
                  };
                  return fresh;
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
  }
  return supabaseInstance;
}

export const supabase: SupabaseClient | null = getSupabaseClient();

export async function testSupabaseConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  error?: string;
}> {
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
    const { error } = await client.from('stats').select('id').limit(1);
    if (error) {
      const msg = String(error.message || '');
      const missingTable =
        msg.toLowerCase().includes('does not exist') ||
        msg.toLowerCase().includes('schema cache') ||
        error.code === '42P01' ||
        error.code === 'PGRST205';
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
