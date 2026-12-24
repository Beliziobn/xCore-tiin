import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, Auth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  setLogLevel,
  Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const envFirebaseApiKey =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_API_KEY
    ? String(import.meta.env.VITE_FIREBASE_API_KEY).trim()
    : '';
const envFirebaseProjectId =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_PROJECT_ID
    ? String(import.meta.env.VITE_FIREBASE_PROJECT_ID).trim()
    : '';

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  ...(envFirebaseApiKey ? { apiKey: envFirebaseApiKey } : {}),
  ...(envFirebaseProjectId ? { projectId: envFirebaseProjectId } : {}),
};

// Initialize Firebase app singleton safely so module evaluation never throws on custom domains
function initSafeFirebaseApp(): FirebaseApp {
  try {
    return !getApps().length ? initializeApp(resolvedFirebaseConfig) : getApp();
  } catch (err) {
    console.warn('[SIGRE Firebase] Aviso ao inicializar FirebaseApp, a reutilizar instância:', err);
    return getApp();
  }
}

const app = initSafeFirebaseApp();

try {
  setLogLevel('silent');
} catch {}

// Clear any orphaned legacy Firestore WebStorage keys that could crowd localStorage
function purgeLegacyFirestoreWebStorage(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('firestore_')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });
  } catch {}
}

// Supabase é o único banco de dados principal do SIGRE.
// Mantemos a instância `db` apenas em memória para compatibilidade de compilação (ex.: utilitário manual de migração).
function initMemoryOnlyFirestore(): Firestore {
  purgeLegacyFirestoreWebStorage();
  const databaseId = (firebaseConfig as Record<string, any>).firestoreDatabaseId;
  try {
    return databaseId
      ? initializeFirestore(app, { localCache: memoryLocalCache() }, databaseId)
      : initializeFirestore(app, { localCache: memoryLocalCache() });
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

function initSafeAuth(): Auth {
  try {
    return getAuth(app);
  } catch (err) {
    console.warn('[SIGRE Firebase] Aviso ao inicializar Firebase Auth:', err);
    return getAuth();
  }
}

export const db = initMemoryOnlyFirestore();
export const auth = initSafeAuth();
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Logs structured Firestore error diagnostics without throwing an uncaught synchronous exception
 * that could unmount the React render tree on custom domains.
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  const lowerMsg = errInfo.error.toLowerCase();
  const isQuotaError =
    lowerMsg.includes('resource-exhausted') ||
    (lowerMsg.includes('quota') && !lowerMsg.includes('deadline')) ||
    lowerMsg.includes('free daily read units') ||
    lowerMsg.includes('free daily write units');
  if (!isQuotaError) {
    console.warn('Firestore Backup Notice: ', JSON.stringify(errInfo));
  }
  return errInfo;
}

// Firestore is disabled as primary database; testConnection is a safe no-op to avoid reads/quota usage.
export async function testConnection(): Promise<void> {
  return;
}

