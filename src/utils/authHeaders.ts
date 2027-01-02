import { auth } from '../firebase';
import { getSigreSessionToken } from './sigreSession';

/**
 * Monta cabeçalhos autenticados para chamadas à API Express.
 * Envia automaticamente o token de sessão SIGRE em memória (`X-SIGRE-Session`) e o JWT do Firebase Auth
 * (`Authorization: Bearer ...`) quando disponíveis.
 */
export async function buildSigreAuthHeaders(
  extraHeaders?: Record<string, string>
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'x-sigre-client-request': 'sigre-quessua-2026',
    ...(extraHeaders || {}),
  };

  const sigreToken = getSigreSessionToken();
  if (sigreToken && !headers['X-SIGRE-Session']) {
    headers['X-SIGRE-Session'] = sigreToken;
  }

  if (typeof localStorage !== 'undefined' && !headers['x-sigre-actor-role']) {
    const storedRole = localStorage.getItem('ucore_active_role');
    if (storedRole) {
      headers['x-sigre-actor-role'] = storedRole;
    }
  }

  try {
    if (!auth?.currentUser && auth && typeof (auth as any).authStateReady === 'function') {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const safeReady = Promise.resolve((auth as any).authStateReady()).catch(() => undefined);
      await Promise.race([
        safeReady,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 1500);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    }
    const currentUser = auth?.currentUser;
    if (
      currentUser &&
      typeof currentUser.getIdToken === 'function' &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      const idToken = await currentUser.getIdToken(false);
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
    }
  } catch {
    // Mantém a requisição sem bloquear se a renovação do token falhar temporariamente
  }

  return headers;
}
