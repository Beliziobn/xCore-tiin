import { auth } from '../firebase';

/**
 * Monta cabeçalhos autenticados para chamadas à API Express.
 * Envia automaticamente o token JWT real do Firebase Auth (`Authorization: Bearer ...`)
 * quando existe sessão autenticada, mantendo compatibilidade com os cabeçalhos existentes.
 */
export async function buildSigreAuthHeaders(
  extraHeaders?: Record<string, string>
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'x-sigre-client-request': 'sigre-quessua-2026',
    ...(extraHeaders || {}),
  };

  if (typeof localStorage !== 'undefined' && !headers['x-sigre-actor-role']) {
    const storedRole = localStorage.getItem('ucore_active_role');
    if (storedRole) {
      headers['x-sigre-actor-role'] = storedRole;
    }
  }

  try {
    if (!auth?.currentUser && auth && typeof (auth as any).authStateReady === 'function') {
      let timer: ReturnType<typeof setTimeout> | null = null;
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 1500);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    }
    const currentUser = auth?.currentUser;
    if (currentUser && typeof currentUser.getIdToken === 'function') {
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
