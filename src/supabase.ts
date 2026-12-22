import { createClient, SupabaseClient } from '@supabase/supabase-js';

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
    : 'firestore';

export const SUPABASE_URL = envSupabaseUrl;
export const SUPABASE_ANON_KEY = envSupabaseAnonKey;

/**
 * Returns true if valid Supabase URL + Anon Key are present (used by the Firestore -> Supabase migration tool).
 */
export function hasSupabaseCredentials(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      /^https:\/\/[a-z0-9.-]+/i.test(SUPABASE_URL)
  );
}

const FAILOVER_STORAGE_KEY = 'sigre_supabase_emergency_failover_v1';

function readEmergencyFailoverFlag(): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(FAILOVER_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSupabaseEmergencyFailover(active: boolean): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    if (active) {
      localStorage.setItem(FAILOVER_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(FAILOVER_STORAGE_KEY);
    }
  } catch {}
}

/**
 * Single Unified Cloud Database Guard (Rule 2):
 * Prevents split-brain where one device writes to Supabase and another writes to Firestore.
 * Firestore is the SINGLE active database across all devices unless VITE_ACTIVE_DB=supabase
 * or emergency quota failover is activated alongside valid Supabase credentials.
 */
export function isSupabaseConfigured(): boolean {
  return (envActiveDb === 'supabase' || readEmergencyFailoverFlag()) && hasSupabaseCredentials();
}

export function getActiveCloudBackend(): 'supabase' | 'firestore' {
  return isSupabaseConfigured() ? 'supabase' : 'firestore';
}

let supabaseInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!hasSupabaseCredentials()) return null;
  if (!supabaseInstance) {
    supabaseInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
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
