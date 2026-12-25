import { useCallback, useEffect, useRef, useState } from 'react';

const inFlightActions = new Set<string>();
const recentFingerprints = new Map<string, number>();

interface StorageWriteEntry {
  at: number;
  record: unknown;
}

const recentStorageWrites = new Map<string, StorageWriteEntry>();

const DEFAULT_COOLDOWN_MS = 6000;
const MAX_CACHE_ENTRIES = 250;

export function normalizeGuardValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function buildSubmitFingerprint(
  scope: string,
  parts: ReadonlyArray<unknown>
): string {
  const normalized = parts.map(normalizeGuardValue).join('|');
  return `${normalizeGuardValue(scope)}::${normalized}`;
}

function pruneMapByAge<T>(
  map: Map<string, T>,
  getTimestamp: (entry: T) => number,
  maxAgeMs: number
): void {
  if (map.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [key, value] of map.entries()) {
    if (now - getTimestamp(value) > maxAgeMs) {
      map.delete(key);
    }
  }
}

export interface GuardHandle {
  allowed: boolean;
  release: (markAccepted?: boolean) => void;
}

/**
 * Synchronous double-submit & short-TTL idempotency guard.
 * Blocks rapid double/triple clicks within the same frame (before React re-renders)
 * and blocks duplicate submissions with the same payload fingerprint within `cooldownMs`.
 */
export function beginGuardedAction(
  actionKey: string,
  fingerprint?: string,
  cooldownMs: number = DEFAULT_COOLDOWN_MS
): GuardHandle {
  const now = Date.now();

  if (inFlightActions.has(actionKey)) {
    return { allowed: false, release: () => {} };
  }

  if (fingerprint) {
    const lastAcceptedAt = recentFingerprints.get(fingerprint);
    if (lastAcceptedAt !== undefined && now - lastAcceptedAt < cooldownMs) {
      return { allowed: false, release: () => {} };
    }
  }

  inFlightActions.add(actionKey);
  let released = false;

  return {
    allowed: true,
    release: (markAccepted = false) => {
      if (released) return;
      released = true;
      inFlightActions.delete(actionKey);
      if (markAccepted && fingerprint) {
        recentFingerprints.set(fingerprint, Date.now());
        pruneMapByAge(recentFingerprints, (ts) => ts, 30000);
      }
    },
  };
}

/**
 * Storage-layer safety net: checks if an identical new record was already persisted
 * within the short deduplication window (e.g., 6s) under a different generated ID.
 */
export function getRecentStorageWriteRecord<T>(
  collection: string,
  fingerprint: string,
  windowMs: number = DEFAULT_COOLDOWN_MS
): T | null {
  if (!fingerprint) return null;
  const key = `${normalizeGuardValue(collection)}::${fingerprint}`;
  const entry = recentStorageWrites.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at <= windowMs) {
    return entry.record as T;
  }
  recentStorageWrites.delete(key);
  return null;
}

export function markStorageWriteAccepted<T>(
  collection: string,
  fingerprint: string,
  record: T
): void {
  if (!fingerprint) return;
  const key = `${normalizeGuardValue(collection)}::${fingerprint}`;
  recentStorageWrites.set(key, { at: Date.now(), record });
  pruneMapByAge(recentStorageWrites, (entry) => entry.at, 30000);
}

/**
 * React hook combining a synchronous ref lock + global in-flight/fingerprint guard + React disabled state.
 * Even two clicks 1ms apart (before React updates state) are strictly serialized and deduplicated.
 */
export function useSubmitGuard(actionKey: string, defaultCooldownMs: number = DEFAULT_COOLDOWN_MS) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const lockRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      lockRef.current = false;
      inFlightActions.delete(actionKey);
    };
  }, [actionKey]);

  const beginSubmit = useCallback(
    (fingerprint?: string, cooldownMs: number = defaultCooldownMs): GuardHandle => {
      if (lockRef.current) {
        return { allowed: false, release: () => {} };
      }

      const handle = beginGuardedAction(actionKey, fingerprint, cooldownMs);
      if (!handle.allowed) {
        return handle;
      }

      lockRef.current = true;
      if (mountedRef.current) {
        setIsSubmitting(true);
      }

      let released = false;
      return {
        allowed: true,
        release: (markAccepted = false) => {
          if (released) return;
          released = true;
          handle.release(markAccepted);
          lockRef.current = false;
          if (mountedRef.current) {
            setIsSubmitting(false);
          }
        },
      };
    },
    [actionKey, defaultCooldownMs]
  );

  const resetGuard = useCallback(() => {
    lockRef.current = false;
    inFlightActions.delete(actionKey);
    if (mountedRef.current) {
      setIsSubmitting(false);
    }
  }, [actionKey]);

  return {
    isSubmitting,
    lockRef,
    beginSubmit,
    resetGuard,
  };
}
