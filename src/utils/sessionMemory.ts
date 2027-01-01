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

export const PRESERVED_LOGOUT_KEYS = new Set([
  'sigre_supabase_runtime_config_v1',
]);

const LEGACY_PASSWORD_MAP_KEY = ['ucore', 'user', 'passwords'].join('_');

const SENSITIVE_EXACT_LOGOUT_KEYS = [
  'sigre_pending_outbox',
  'sigre_signature_vault_v1',
  LEGACY_PASSWORD_MAP_KEY,
  'sigre_chat_meta_v2',
  'ucore_teacher_profile',
  'ucore_teacher_profile_data',
  'ucore_teacher_avatar',
  'ucore_teacher_students',
  'ucore_teacher_draft_v1',
  'ucore_teacher_attendance_records_v2',
  'ucore_student_attendance_records_v2',
  'ucore_attendance_diary_notes',
  'ucore_pending_applications',
  'ucore_dme_staff_list',
  'ucore_school_announcements_v1',
  'ucore_audit_logs_v1',
  'ucore_security_logs',
  'ucore_transaction_history_v1',
  'ucore_profile_notifications',
  'ucore_user_avatar',
  'ucore_demo_requests',
  'ucore_kv_timestamps',
  'ucore_teachers_sync_ping',
  'ucore_realtime_event',
  'sigre_cadastramento_efectividade_v2',
  'sigre_declaracao_servico_v1',
  'sigre_fichas_avaliacao_records_v1',
  'sigre_guias_colocacao_records_v1',
  'sigre_guias_ferias_records_v1',
  'sigre_deleted_declaracao_servico_ids_v1',
  'sigre_deleted_efectividade_ids_v2',
  'sigre_deleted_application_ids_v1',
  'sigre_deleted_entities_tombstones_v1',
  'sigre_application_status_overrides_v1',
  'sigre_dashboard_stats_cache_v1',
  'sigre_minipauta_deeplink_v1',
  'sigre_minipauta_workflow_v1',
  'sigre_my_submitted_requests',
  'sigre_operational_notifications_v1',
  'sigre_quick_services_draft_v1',
  'sigre_quick_services_local_cache',
  'sigre_quick_services_favorites_v1',
  'sigre_real_rooms_v1',
  'sigre_real_turmas_v1',
  'sigre_turmas_cache_v1',
  'sigre_director_classes',
  'sigre_director_rooms',
  'sigre_school_registrations',
  'sigre_synced_schools_list',
  'sigre_teacher_mini_pautas_v5_blanks',
  'sigre_notified_os_ids_v1',
  'sigre_meetings_cache_v1',
];

const SENSITIVE_LOGOUT_PREFIXES = [
  'ucore_registered_',
  'ucore_admin_',
  'ucore_director_',
  'ucore_teacher_',
  'ucore_efectividade',
  'sigre_efectividade',
  'sigre_cadastro_docente',
  'ucore_cadastro_docente',
  'ucore_profile_extra_',
  'sigre_chat_draft_',
  'sigre_director_',
  'sigre_teacher_',
  'sigre_meetings_',
];

/**
 * Remove dados pessoais, caches institucionais, assinaturas e filas pendentes
 * em computadores partilhados, preservando apenas `sigre_supabase_runtime_config_v1`.
 */
export function purgeSensitiveLocalDataOnLogout(): number {
  let removedCount = 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    for (const exactKey of SENSITIVE_EXACT_LOGOUT_KEYS) {
      if (PRESERVED_LOGOUT_KEYS.has(exactKey)) continue;
      if (localStorage.getItem(exactKey) !== null) {
        localStorage.removeItem(exactKey);
        removedCount++;
      }
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || PRESERVED_LOGOUT_KEYS.has(key)) continue;
      if (SENSITIVE_LOGOUT_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
      removedCount++;
    }
  } catch {
    // ignore storage restrictions
  }
  return removedCount;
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
  purgeSensitiveLocalDataOnLogout();
}
