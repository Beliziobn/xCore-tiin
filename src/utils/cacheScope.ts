/**
 * Active user UID cache namespace resolver with `guest` fallback for public flows.
 *
 * Guardrail 2:
 * - Never modifies or imports `src/firebase.ts` (zero impact on Firebase Auth initialization).
 * - Isolates local IndexedDB/SWR/draft keys per authenticated user so shared devices
 *   never leak or mix cached data across accounts.
 */

export const GUEST_CACHE_UID = 'guest';

type UidChangeListener = (nextUid: string, prevUid: string) => void;

let explicitUid: string | null = null;
const listeners = new Set<UidChangeListener>();

export function sanitizeCacheUid(raw: unknown): string {
  const str = String(raw || '')
    .trim()
    .toLowerCase();
  if (!str) return GUEST_CACHE_UID;
  const cleaned = str.replace(/[^a-z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 48);
  return cleaned || GUEST_CACHE_UID;
}

function readPassiveActiveUserUid(): string {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return GUEST_CACHE_UID;
  }
  try {
    const raw = localStorage.getItem('ucore_active_user');
    if (!raw) return GUEST_CACHE_UID;
    const parsed = JSON.parse(raw) as Record<string, any> | null;
    if (!parsed || typeof parsed !== 'object') return GUEST_CACHE_UID;
    const candidate = parsed.uid || parsed.firebaseUid || parsed.id || parsed.email;
    return sanitizeCacheUid(candidate);
  } catch {
    return GUEST_CACHE_UID;
  }
}

let lastResolvedUid: string = readPassiveActiveUserUid();

function notifyUidChangeIfNeeded(nextUid: string): void {
  if (nextUid === lastResolvedUid) return;
  const prev = lastResolvedUid;
  lastResolvedUid = nextUid;
  listeners.forEach((fn) => {
    try {
      fn(nextUid, prev);
    } catch {}
  });
}

/**
 * Explicitly updates the active cache UID scope (call on login/session restore and pass null on logout).
 */
export function setActiveCacheUid(rawUid?: string | null): string {
  explicitUid = rawUid ? sanitizeCacheUid(rawUid) : null;
  const effective = explicitUid || GUEST_CACHE_UID;
  notifyUidChangeIfNeeded(effective);
  return effective;
}

/**
 * Resolves the active cache UID scope, falling back passively to `ucore_active_user`
 * and finally to `'guest'` for unauthenticated / public portal flows.
 */
export function getActiveCacheUid(): string {
  const resolved = explicitUid || readPassiveActiveUserUid();
  if (resolved !== lastResolvedUid) {
    notifyUidChangeIfNeeded(resolved);
  }
  return resolved;
}

/**
 * Builds a user-scoped storage key (e.g. `usr_abc::ucore_teacher_draft_v1` or `guest::...`).
 */
export function buildScopedStorageKey(baseKey: string, uidOverride?: string): string {
  const uid = uidOverride ? sanitizeCacheUid(uidOverride) : getActiveCacheUid();
  const cleanKey = String(baseKey || '').trim();
  return `${uid}::${cleanKey}`;
}

export function onCacheUidChange(listener: UidChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
