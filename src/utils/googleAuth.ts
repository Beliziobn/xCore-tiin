import {
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut,
} from 'firebase/auth';
import { auth } from '../firebase';
import { getSupabaseClient, isSupabaseConfigured } from '../supabase';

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

function mapSupabaseUserToFirebaseLike(sbUser: any): User | null {
  if (!sbUser || !sbUser.email) return null;
  const meta = sbUser.user_metadata || {};
  return {
    uid: sbUser.id,
    email: sbUser.email,
    displayName: meta.full_name || meta.name || sbUser.email.split('@')[0],
    photoURL: meta.avatar_url || meta.picture || null,
    emailVerified: Boolean(sbUser.email_confirmed_at || meta.email_verified),
  } as unknown as User;
}

/**
 * Retrieves an active Supabase Auth user (e.g. after returning from Google OAuth redirect).
 */
export async function getActiveSupabaseGoogleUser(): Promise<{
  email: string;
  displayName: string;
  uid: string;
  photoURL: string | null;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    const user = data?.session?.user;
    if (!user || !user.email) return null;
    if (data.session?.access_token) {
      cachedAccessToken = data.session.access_token;
    }
    const meta = user.user_metadata || {};
    return {
      email: user.email,
      displayName: meta.full_name || meta.name || user.email.split('@')[0],
      uid: user.id,
      photoURL: meta.avatar_url || meta.picture || null,
    };
  } catch {
    return null;
  }
}

/**
 * Initialize real Auth state listener (Supabase Auth when configured, otherwise Firebase Auth).
 */
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  const sbClient = getSupabaseClient();
  if (isSupabaseConfigured() && sbClient) {
    const { data: subscription } = sbClient.auth.onAuthStateChange((_event, session) => {
      const mapped = mapSupabaseUserToFirebaseLike(session?.user);
      if (mapped && session?.access_token) {
        cachedAccessToken = session.provider_token || session.access_token;
        onAuthSuccess?.(mapped, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    });
    return () => {
      try {
        subscription?.subscription?.unsubscribe();
      } catch {}
    };
  }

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
  redirected?: boolean;
  unauthorizedDomain?: boolean;
  popupBlocked?: boolean;
  error?: string;
}

export interface GoogleSignInOptions {
  requireWorkspaceScopes?: boolean;
}

/**
 * Perform real Sign in with Google using Supabase Auth (when configured) or Firebase Auth popup.
 */
export const googleSignIn = async (
  options?: GoogleSignInOptions
): Promise<GoogleSignInResult | null> => {
  const sbClient = getSupabaseClient();
  if (isSupabaseConfigured() && sbClient && !options?.requireWorkspaceScopes) {
    try {
      isSigningIn = true;
      const existing = await sbClient.auth.getSession();
      if (existing.data?.session?.user) {
        const mapped = mapSupabaseUserToFirebaseLike(existing.data.session.user);
        const token = existing.data.session.access_token || '';
        cachedAccessToken = token || null;
        return {
          user: mapped,
          accessToken: token,
          cancelled: false,
        };
      }

      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('sigre_supabase_oauth_pending', '1');
        }
      } catch {}

      const { error } = await sbClient.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (error) {
        return {
          user: null,
          accessToken: '',
          error: error.message || 'Não foi possível iniciar sessão Google via Supabase.',
        };
      }
      return {
        user: null,
        accessToken: '',
        redirected: true,
        cancelled: false,
      };
    } catch (error: any) {
      return {
        user: null,
        accessToken: '',
        error: error?.message || 'Não foi possível concluir a autenticação Google via Supabase.',
      };
    } finally {
      isSigningIn = false;
    }
  }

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
 * Signs out from both Supabase Auth and Firebase Auth and clears the in-memory access token.
 */
export const logoutGoogle = async (): Promise<void> => {
  const sbClient = getSupabaseClient();
  if (sbClient) {
    try {
      await sbClient.auth.signOut();
    } catch {}
  }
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
