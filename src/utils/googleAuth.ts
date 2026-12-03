import {
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut,
} from 'firebase/auth';
import { auth } from '../firebase';

export { auth };

// Configure standard Google Provider strictly for real User Authentication (Sign in with Google)
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

/**
 * Creates a GoogleAuthProvider configured with Google Workspace scopes (Drive/Sheets),
 * used strictly for on-demand Sheets export/sync operations.
 */
export const getWorkspaceProvider = (): GoogleAuthProvider => {
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/spreadsheets');
  provider.addScope('https://www.googleapis.com/auth/drive.file');
  provider.setCustomParameters({
    prompt: 'consent',
  });
  return provider;
};

// Keep the OAuth access token strictly in memory (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface GoogleAuthState {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
}

/**
 * Initialize real Firebase Auth state listener.
 */
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export interface GoogleSignInResult {
  user: User | null;
  accessToken: string;
  cancelled?: boolean;
  unauthorizedDomain?: boolean;
  popupBlocked?: boolean;
  error?: string;
}

export interface GoogleSignInOptions {
  requireWorkspaceScopes?: boolean;
}

/**
 * Perform real Sign in with Google using Firebase Auth popup window.
 * Never fabricates mock users or offline tokens when authentication fails.
 */
export const googleSignIn = async (
  options?: GoogleSignInOptions
): Promise<GoogleSignInResult | null> => {
  try {
    isSigningIn = true;
    const provider = options?.requireWorkspaceScopes ? getWorkspaceProvider() : googleProvider;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);

    let token = credential?.accessToken || '';
    if (!token && !options?.requireWorkspaceScopes && result.user) {
      token = await result.user.getIdToken();
    }

    cachedAccessToken = token || null;
    return {
      user: result.user,
      accessToken: token,
      cancelled: false,
    };
  } catch (error: any) {
    const errorCode = String(error?.code || '');
    const errorMsg = String(error?.message || '');

    const isPopupClosedByUser =
      errorCode === 'auth/popup-closed-by-user' ||
      errorCode === 'auth/cancelled-popup-request' ||
      errorMsg.includes('auth/popup-closed-by-user') ||
      errorMsg.includes('auth/cancelled-popup-request');

    if (isPopupClosedByUser) {
      return { user: null, accessToken: '', cancelled: true };
    }

    const isUnauthorizedDomain =
      errorCode === 'auth/unauthorized-domain' ||
      errorMsg.includes('unauthorized-domain') ||
      errorMsg.includes('authorized domain');

    if (isUnauthorizedDomain) {
      return {
        user: null,
        accessToken: '',
        unauthorizedDomain: true,
        error: 'auth/unauthorized-domain',
      };
    }

    const isPopupBlocked =
      errorCode === 'auth/popup-blocked' ||
      errorMsg.includes('auth/popup-blocked');

    if (isPopupBlocked) {
      return {
        user: null,
        accessToken: '',
        popupBlocked: true,
        error: 'auth/popup-blocked',
      };
    }

    return {
      user: null,
      accessToken: '',
      error: errorMsg || 'Não foi possível concluir a autenticação Google.',
    };
  } finally {
    isSigningIn = false;
  }
};

/**
 * Retrieves the currently cached in-memory Google OAuth access token.
 */
export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

/**
 * Returns the real signed-in Firebase Auth user.
 */
export const getGoogleUser = (): User | null => {
  return auth.currentUser;
};

/**
 * Signs out from Firebase Auth and clears the in-memory access token.
 */
export const logoutGoogle = async (): Promise<void> => {
  try {
    await signOut(auth);
  } catch {
    // ignore
  }
  cachedAccessToken = null;
  try {
    localStorage.removeItem('sigre_google_user');
  } catch {
    // ignore
  }
};
