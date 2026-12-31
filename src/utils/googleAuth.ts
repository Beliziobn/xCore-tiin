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

let popupResolverGuarded = false;

/**
 * Evita que o Firebase Auth abra proativamente o iframe GAPI (`__/auth/iframe`)
 * no arranque em navegadores móveis quando dentro de iframes de pré-visualização,
 * domínios dev (*.run.app/localhost) ou offline — onde o ping falha com
 * `auth/network-request-failed` sem acção do utilizador.
 * O início de sessão explícito (clique no botão Google) continua a funcionar normalmente.
 */
export function guardFirebasePopupResolverProactiveInit(authInstance: any = auth): void {
  if (popupResolverGuarded || typeof window === 'undefined' || !authInstance) return;
  try {
    const resolver = authInstance?._popupRedirectResolver;
    if (!resolver || typeof resolver !== 'object') return;
    popupResolverGuarded = true;

    const shouldSkipProactive = (): boolean => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
      try {
        if (window.self !== window.top) return true;
      } catch {
        return true;
      }
      const host = (window.location?.hostname || '').toLowerCase();
      return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host.endsWith('.run.app') ||
        host.endsWith('.web.app') ||
        host.endsWith('.firebaseapp.com') ||
        host.includes('ai.studio')
      );
    };

    const origDescriptor =
      Object.getOwnPropertyDescriptor(resolver, '_shouldInitProactively') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(resolver) || {}, '_shouldInitProactively');

    Object.defineProperty(resolver, '_shouldInitProactively', {
      configurable: true,
      get() {
        if (shouldSkipProactive()) return false;
        if (origDescriptor && typeof origDescriptor.get === 'function') {
          return Boolean(origDescriptor.get.call(this));
        }
        return false;
      },
    });
  } catch {
    // Nunca interrompe o arranque se o resolver interno tiver propriedades não configuráveis
  }
}

guardFirebasePopupResolverProactiveInit(auth);

/**
 * Initialize Firebase Auth state listener without acquiring Supabase GoTrue Web Locks.
 */
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  guardFirebasePopupResolverProactiveInit(auth);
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
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      user: null,
      accessToken: '',
      error:
        'Sem ligação à internet para autenticar com Google. Verifique a sua rede ou entre com o seu e-mail e palavra-passe institucionais.',
    };
  }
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
