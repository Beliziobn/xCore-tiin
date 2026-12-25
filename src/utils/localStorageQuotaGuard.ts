/**
 * Shared localStorage quota guard that keeps headroom available for
 * Firebase Firestore's persistentMultipleTabManager (WebStorageSharedClientState)
 * and prevents QuotaExceededError from triggering fatal assertion ID: b815.
 */

const HEAVY_MEDIA_KEY_PATTERN =
  /(anexo|foto|photo|avatar|imagem|image|comprovativo|documento|filedata|base64|assinatura|carimbo|bifile|pdf)/i;

const EPHEMERAL_KEYS = [
  'ucore_audit_logs_v1',
  'ucore_transaction_history_v1',
  'sigre_synced_schools_list',
  'sigre_quick_services_local_cache',
];

const DUPLICATE_MIRRORS: Array<{ duplicate: string; primary: string }> = [
  { duplicate: 'ucore_chat_channels', primary: 'ucore_chat_channels_v3' },
  { duplicate: 'ucore_director_rooms_v1', primary: 'ucore_director_rooms' },
  { duplicate: 'sigre_director_rooms', primary: 'ucore_director_rooms' },
  { duplicate: 'ucore_director_classes_v1', primary: 'ucore_director_classes' },
  { duplicate: 'sigre_director_classes', primary: 'ucore_director_classes' },
  { duplicate: 'ucore_registered_schools_v1', primary: 'ucore_admin_schools' },
  { duplicate: 'sigre_admin_other_staff_v1', primary: 'ucore_registered_staff_v1' },
  { duplicate: 'ucore_dme_staff_members_v1', primary: 'ucore_dme_staff_list' },
  { duplicate: 'ucore_registered_directors_v2', primary: 'ucore_admin_directors' },
  { duplicate: 'ucore_registered_teachers_v2', primary: 'ucore_admin_teachers' },
  { duplicate: 'ucore_director_teachers_v1', primary: 'ucore_admin_teachers' },
  { duplicate: 'ucore_registered_students_v2', primary: 'ucore_admin_students' },
  { duplicate: 'ucore_director_students', primary: 'ucore_admin_students' },
  { duplicate: 'ucore_teacher_students', primary: 'ucore_admin_students' },
];

const PROTECTED_EXACT_KEYS = new Set([
  'ucore_active_user',
  'ucore_active_role',
  'ucore_deleted_entity_tombstones_v1',
  'sigre_deleted_entities_tombstones_v1',
]);

const HEADROOM_PROBE_KEY = '__sigre_quota_probe__';
const DEFAULT_HEADROOM_BYTES = 128 * 1024;

let isReclaiming = false;

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    if (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    ) {
      return true;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  const name = (err as { name?: string })?.name || '';
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    msg.includes('QuotaExceededError') ||
    msg.toLowerCase().includes('exceeded the quota') ||
    msg.toLowerCase().includes('storage quota')
  );
}

function isProtectedKey(key: string, protectedKey?: string): boolean {
  if (!key) return true;
  if (protectedKey && key === protectedKey) return true;
  if (key.startsWith('firestore_')) return true;
  if (PROTECTED_EXACT_KEYS.has(key)) return true;
  return false;
}

function stripHeavyMediaRecursive(value: unknown, maxStringLen: number, depth = 0): { value: unknown; stripped: boolean } {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return { value, stripped: false };
  }

  if (Array.isArray(value)) {
    let anyStripped = false;
    const next = value.map((item) => {
      const res = stripHeavyMediaRecursive(item, maxStringLen, depth + 1);
      if (res.stripped) anyStripped = true;
      return res.value;
    });
    return { value: anyStripped ? next : value, stripped: anyStripped };
  }

  const obj = value as Record<string, unknown>;
  let anyStripped = false;
  let clone: Record<string, unknown> | null = null;

  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string') {
      const isHeavyDataUri = v.startsWith('data:') && v.length > maxStringLen;
      const isHeavyMediaField = HEAVY_MEDIA_KEY_PATTERN.test(k) && v.length > maxStringLen;
      if (isHeavyDataUri || isHeavyMediaField) {
        if (!clone) clone = { ...obj };
        delete clone[k];
        anyStripped = true;
      }
    } else if (v && typeof v === 'object') {
      const res = stripHeavyMediaRecursive(v, maxStringLen, depth + 1);
      if (res.stripped) {
        if (!clone) clone = { ...obj };
        clone[k] = res.value;
        anyStripped = true;
      }
    }
  }

  return { value: anyStripped && clone ? clone : value, stripped: anyStripped };
}

export interface RawStorageMethods {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getDefaultRawMethods(storage: Storage): RawStorageMethods {
  return {
    getItem: (k) => Storage.prototype.getItem.call(storage, k),
    setItem: (k, v) => Storage.prototype.setItem.call(storage, k, v),
    removeItem: (k) => Storage.prototype.removeItem.call(storage, k),
  };
}

/**
 * Reclaims localStorage space from ephemeral caches, redundant mirror keys,
 * and oversized inline base64 payloads without deleting core user records
 * or active Firestore coordination keys.
 */
export function reclaimLocalStorageSpace(
  storage: Storage,
  protectedKey?: string,
  raw?: RawStorageMethods,
  aggressive = false
): number {
  if (isReclaiming) return 0;
  isReclaiming = true;
  let reclaimedBytes = 0;

  const methods = raw ?? getDefaultRawMethods(storage);

  try {
    // 1. Remove strictly ephemeral cache/log keys
    const allKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k) allKeys.push(k);
    }

    for (const k of allKeys) {
      if (isProtectedKey(k, protectedKey)) continue;
      const isEphemeral =
        EPHEMERAL_KEYS.includes(k) ||
        /^sigre_fs_.*_hydrated_at$/.test(k) ||
        k.startsWith('sigre_swr_fb::') ||
        (k.endsWith('_cache') && !k.includes('active'));
      if (isEphemeral) {
        try {
          const val = methods.getItem(k);
          reclaimedBytes += val ? val.length : 0;
          methods.removeItem(k);
        } catch {}
      }
    }

    // 2. Remove strictly redundant secondary mirror keys when their primary key exists
    for (const { duplicate, primary } of DUPLICATE_MIRRORS) {
      if (isProtectedKey(duplicate, protectedKey)) continue;
      try {
        const primaryVal = methods.getItem(primary);
        const dupVal = methods.getItem(duplicate);
        if (dupVal && primaryVal && primaryVal.length > 2) {
          reclaimedBytes += dupVal.length;
          methods.removeItem(duplicate);
        }
      } catch {}
    }

    // 3. Strip oversized inline base64 media payloads from largest JSON keys first
    const maxLen = aggressive ? 2_500 : 12_000;
    const candidates: Array<{ key: string; rawVal: string }> = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || isProtectedKey(k, protectedKey)) continue;
      try {
        const rawVal = methods.getItem(k);
        if (rawVal && rawVal.length > maxLen) {
          candidates.push({ key: k, rawVal });
        }
      } catch {}
    }

    candidates.sort((a, b) => b.rawVal.length - a.rawVal.length);

    for (const { key, rawVal } of candidates) {
      // Remove standalone oversized avatar data URLs only if aggressive
      if (rawVal.startsWith('data:')) {
        if (aggressive && key !== 'ucore_user_avatar') {
          try {
            reclaimedBytes += rawVal.length;
            methods.removeItem(key);
          } catch {}
        }
        continue;
      }

      if (!rawVal.startsWith('[') && !rawVal.startsWith('{')) continue;

      try {
        const parsed = JSON.parse(rawVal);
        const res = stripHeavyMediaRecursive(parsed, maxLen);
        if (res.stripped) {
          const compacted = JSON.stringify(res.value);
          if (compacted.length < rawVal.length) {
            methods.setItem(key, compacted);
            reclaimedBytes += rawVal.length - compacted.length;
          }
        }
      } catch {}
    }
  } catch {
    // never let cleanup crash the app
  } finally {
    isReclaiming = false;
  }

  return reclaimedBytes;
}

/**
 * Ensures there is enough free space in window.localStorage for Firestore's
 * multi-tab WebStorage coordination keys.
 */
export function ensureWebStorageHeadroom(
  minFreeBytes: number = DEFAULT_HEADROOM_BYTES,
  raw?: RawStorageMethods
): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return true;
  const methods = raw ?? getDefaultRawMethods(localStorage);
  const probePayload = 'x'.repeat(Math.max(1024, Math.min(minFreeBytes, 256 * 1024)));

  try {
    methods.setItem(HEADROOM_PROBE_KEY, probePayload);
    methods.removeItem(HEADROOM_PROBE_KEY);
    return true;
  } catch (err) {
    if (!isQuotaExceededError(err)) {
      return false;
    }
    try {
      methods.removeItem(HEADROOM_PROBE_KEY);
    } catch {}
    reclaimLocalStorageSpace(localStorage, undefined, methods, false);
    try {
      methods.setItem(HEADROOM_PROBE_KEY, probePayload);
      methods.removeItem(HEADROOM_PROBE_KEY);
      return true;
    } catch {
      reclaimLocalStorageSpace(localStorage, undefined, methods, true);
      try {
        methods.setItem(HEADROOM_PROBE_KEY, probePayload);
        methods.removeItem(HEADROOM_PROBE_KEY);
        return true;
      } catch {
        try {
          methods.removeItem(HEADROOM_PROBE_KEY);
        } catch {}
        return false;
      }
    }
  }
}
