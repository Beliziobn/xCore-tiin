export const SESSION_IDLE_LIMIT_MS = 2 * 60 * 60 * 1000; // 2 horas
export const SESSION_LAST_ACTIVE_KEY = 'sigre_session_last_active_at';
export const SESSION_PERSISTENT_FLAG_KEY = 'sigre_session_persistent_active';
export const SESSION_VIEW_KEY = 'ucore_session_view';

export function readSessionLastActiveAt(): number {
  try {
    const raw = localStorage.getItem(SESSION_LAST_ACTIVE_KEY);
    const ts = raw ? Number(raw) : 0;
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
  } catch {
    return 0;
  }
}

let _lastTouchedAtMs = 0;
let _lastSavedViewId: string | null = null;

export function touchPersistentSession(now = Date.now()): void {
  // Evita escritas síncronas repetitivas em cliques consecutivos dentro da mesma janela de 10s
  if (_lastTouchedAtMs > 0 && now >= _lastTouchedAtMs && now - _lastTouchedAtMs < 10_000) {
    return;
  }
  try {
    if (!localStorage.getItem('ucore_active_user')) return;
    _lastTouchedAtMs = now;
    localStorage.setItem(SESSION_LAST_ACTIVE_KEY, String(now));
    localStorage.setItem(SESSION_PERSISTENT_FLAG_KEY, '1');
    sessionStorage.setItem('ucore_session_active', 'true');
  } catch {
    // ignore storage restrictions
  }
}

export function isPersistentSessionValid(now = Date.now()): boolean {
  try {
    const hasUser = Boolean(localStorage.getItem('ucore_active_user'));
    if (!hasUser) return false;

    const sessionActiveFlag = sessionStorage.getItem('ucore_session_active') === 'true';
    const persistentFlag = localStorage.getItem(SESSION_PERSISTENT_FLAG_KEY) === '1';
    const lastActiveAt = readSessionLastActiveAt();

    // Migração suave: se já havia sessão aberta neste separador sem carimbo, inicializa agora
    if (sessionActiveFlag && lastActiveAt === 0) {
      touchPersistentSession(now);
      return true;
    }

    if (!persistentFlag && !sessionActiveFlag) {
      return false;
    }

    if (lastActiveAt <= 0) {
      return false;
    }

    const elapsed = now - lastActiveAt;
    if (elapsed >= 0 && elapsed < SESSION_IDLE_LIMIT_MS) {
      // Re-hidrata o marcador da sessão actual para que todo o sistema reconheça a sessão restaurada
      if (!sessionActiveFlag) {
        sessionStorage.setItem('ucore_session_active', 'true');
      }
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function isSessionExpiredByIdle(now = Date.now()): boolean {
  try {
    const hasUser = Boolean(localStorage.getItem('ucore_active_user'));
    if (!hasUser) return false;
    const lastActiveAt = readSessionLastActiveAt();
    if (lastActiveAt <= 0) return false;
    return now - lastActiveAt >= SESSION_IDLE_LIMIT_MS;
  } catch {
    return false;
  }
}

export function persistLoginSession(serializedUser: string, role: string, now = Date.now()): void {
  try {
    sessionStorage.setItem('ucore_session_active', 'true');
    localStorage.setItem('ucore_active_user', serializedUser);
    localStorage.setItem('ucore_active_role', role);
    localStorage.setItem(SESSION_PERSISTENT_FLAG_KEY, '1');
    localStorage.setItem(SESSION_LAST_ACTIVE_KEY, String(now));
  } catch {
    // ignore storage restrictions
  }
}

export function persistSessionView(viewId: string): void {
  if (!viewId || _lastSavedViewId === viewId) return;
  _lastSavedViewId = viewId;
  try {
    sessionStorage.setItem(SESSION_VIEW_KEY, viewId);
    localStorage.setItem(SESSION_VIEW_KEY, viewId);
  } catch {
    // ignore
  }
}

export function readRestoredSessionView(): string | null {
  try {
    return sessionStorage.getItem(SESSION_VIEW_KEY) || localStorage.getItem(SESSION_VIEW_KEY) || null;
  } catch {
    return null;
  }
}

export function clearPersistentSession(): void {
  _lastTouchedAtMs = 0;
  _lastSavedViewId = null;
  try {
    sessionStorage.removeItem('ucore_session_active');
    sessionStorage.removeItem(SESSION_VIEW_KEY);
    sessionStorage.removeItem('sigre_supabase_oauth_pending');
    localStorage.removeItem(SESSION_VIEW_KEY);
    localStorage.removeItem(SESSION_PERSISTENT_FLAG_KEY);
    localStorage.removeItem(SESSION_LAST_ACTIVE_KEY);
    localStorage.removeItem('ucore_active_user');
    localStorage.removeItem('ucore_active_role');
    localStorage.removeItem('ucore_active_director_school_id');
  } catch {
    // ignore
  }
}
