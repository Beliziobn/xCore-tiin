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

// Keep the OAuth access token strictly in memory (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface GoogleAuthState {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
}

/**
 * Supabase Auth OAuth is disabled in SIGRE (login is managed by SIGRE users table / Firebase popup),
 * so never invoke client.auth.getSession() which can acquire browser Web Locks.
 */
export async function getActiveSupabaseGoogleUser(): Promise<{
  email: string;
  displayName: string;
  uid: string;
  photoURL: string | null;
} | null> {
  return null;
}

/**
 * Initialize Firebase Auth state listener without acquiring Supabase GoTrue Web Locks.
 */
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(
    auth,
    async (user: User | null) => {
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
    },
    () => {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  );
};

export interface GoogleSignInResult {
  user: User | null;
  accessToken: string;
  cancelled?: boolean;
  redirected?: boolean;
  unauthorizedDomain?: boolean;
  popupBlocked?: boolean;
  error?: string;
}

/**
 * Perform real Sign in with Google using Firebase Auth popup.
 * Never calls Supabase signInWithOAuth({ provider: 'google' }) because that redirects
 * the browser to /auth/v1/authorize?provider=google and returns HTTP 400
 * ("Unsupported provider: provider is not enabled") whenever Google OAuth is not enabled in Supabase.
 */
export const googleSignIn = async (): Promise<GoogleSignInResult | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);

    let token = credential?.accessToken || '';
    if (!token && result.user) {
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

    const isProviderDisabled =
      errorCode === 'auth/operation-not-allowed' ||
      errorCode === 'validation_failed' ||
      /unsupported provider|provider is not enabled|operation-not-allowed/i.test(errorMsg);

    if (isProviderDisabled) {
      return {
        user: null,
        accessToken: '',
        error:
          'O início de sessão com Google não está activo neste ambiente. Utilize o seu e-mail e palavra-passe institucionais.',
      };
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

    const isNetworkError =
      errorCode === 'auth/network-request-failed' ||
      errorMsg.includes('auth/network-request-failed');

    if (isNetworkError) {
      return {
        user: null,
        accessToken: '',
        error:
          'Falha de ligação ao serviço de autenticação Google. Verifique a sua internet ou entre com o seu e-mail e palavra-passe institucionais.',
      };
    }

    return {
      user: null,
      accessToken: '',
      error:
        'Não foi possível concluir a autenticação Google neste momento. Utilize o seu e-mail e palavra-passe institucionais.',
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
 * Signs out from both Supabase Auth and Firebase Auth and clears the in-memory access token.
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
    sessionStorage.removeItem('sigre_supabase_oauth_pending');
  } catch {
    // ignore
  }
};
