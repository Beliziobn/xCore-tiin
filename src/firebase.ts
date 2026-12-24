import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, Auth } from 'firebase/auth';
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

purgeLegacyFirestoreWebStorage();

function initSafeAuth(): Auth {
  try {
    return getAuth(app);
  } catch (err) {
    console.warn('[SIGRE Firebase] Aviso ao inicializar Firebase Auth:', err);
    return getAuth();
  }
}

// 0% Firestore: Supabase é o único banco de dados principal do SIGRE.
export const db: null = null;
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
  console.warn('[SIGRE Cloud Notice]:', JSON.stringify(errInfo));
  return errInfo;
}

export async function testConnection(): Promise<void> {
  return;
}

