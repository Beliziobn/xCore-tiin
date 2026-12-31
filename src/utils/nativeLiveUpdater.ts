import { configureSupabaseRuntime, getSupabaseClient, hydrateSupabaseRuntimeConfig } from '../supabase';
import { flushAllDirtyEdits, getPendingDirtyCount } from '../services/localWriteBehindStore';

export const LIVE_PORTAL_ORIGIN = 'https://sigredmedoquessua.com';
export const OTA_RELOAD_GUARD_KEY = 'sigre_ota_reload_guard_ts';
export const OTA_ACTIVE_BUILD_ID_KEY = 'sigre_ota_active_build_id_v1';
export const OTA_RELOAD_COOLDOWN_MS = 20_000;

export interface RemoteVersionManifest {
  ok?: boolean;
  version?: string;
  buildId?: string;
  builtAt?: string;
  liveOrigin?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  supabaseFirebaseAuth?: boolean;
}

function getSafeStorage(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window[kind] || null;
  } catch {
    return null;
  }
}

export function canTriggerOtaReload(nowMs: number = Date.now()): boolean {
  const ss = getSafeStorage('sessionStorage');
  if (!ss) return true;
  try {
    const last = Number(ss.getItem(OTA_RELOAD_GUARD_KEY) || '0');
    if (last > 0 && nowMs - last < OTA_RELOAD_COOLDOWN_MS) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function markOtaReloadTriggered(nowMs: number = Date.now()): void {
  const ss = getSafeStorage('sessionStorage');
  if (!ss) return;
  try {
    ss.setItem(OTA_RELOAD_GUARD_KEY, String(nowMs));
  } catch {}
}

function isLocalStandaloneOrigin(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = (window.location.hostname || '').toLowerCase();
  const protocol = (window.location.protocol || '').toLowerCase();
  const hasNativeBridge = Boolean(
    (window as any).__SIGRE_NATIVE__ ||
      (window as any).SigreNative ||
      (window as any).sigreDesktop
  );
  return (
    host === 'appassets.androidplatform.net' ||
    protocol === 'sigre-app:' ||
    protocol === 'file:' ||
    (hasNativeBridge && (host === '127.0.0.1' || host === 'localhost'))
  );
}

function isLocalDevPreviewHost(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  if (isLocalStandaloneOrigin()) return false;
  const host = (window.location.hostname || '').toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.run.app')
  );
}

function resolveNativePlatformParam(): 'apk' | 'exe' {
  if (typeof window === 'undefined') return 'exe';
  const win = window as any;
  const explicit = String(win.__SIGRE_STANDALONE_PLATFORM__ || '').trim().toLowerCase();
  if (explicit === 'apk' || explicit === 'exe') return explicit;
  const nativeTarget = String(win.__SIGRE_NATIVE__ || '').trim().toLowerCase();
  if (nativeTarget === 'android' || win.SigreNative) return 'apk';
  if (nativeTarget === 'windows' || win.sigreDesktop) return 'exe';
  const host = (window.location?.hostname || '').toLowerCase();
  if (host === 'appassets.androidplatform.net') return 'apk';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /android/i.test(ua) ? 'apk' : 'exe';
}

function hasPendingOfflineOutboxItems(): boolean {
  const ls = getSafeStorage('localStorage');
  if (!ls) return false;
  try {
    const raw = ls.getItem('sigre_pending_outbox');
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.some((item) => !item?.failed);
  } catch {
    return false;
  }
}

async function ensureSafeToPromoteFromStandalone(): Promise<boolean> {
  try {
    await flushAllDirtyEdits();
  } catch {
    return false;
  }
  if (getPendingDirtyCount() > 0) return false;
  if (hasPendingOfflineOutboxItems()) return false;
  return true;
}

function getRunningBuildId(): string {
  if (typeof window !== 'undefined') {
    const injected = String((window as any).__SIGRE_NATIVE_BUILD_INFO__?.buildId || '').trim();
    if (injected) return injected;
  }
  const ls = getSafeStorage('localStorage');
  try {
    return String(ls?.getItem(OTA_ACTIVE_BUILD_ID_KEY) || '').trim();
  } catch {
    return '';
  }
}

function persistActiveBuildId(buildId: string): void {
  if (!buildId) return;
  const ls = getSafeStorage('localStorage');
  try {
    ls?.setItem(OTA_ACTIVE_BUILD_ID_KEY, buildId);
  } catch {}
}

async function clearStaleCachesAndWorkers(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker?.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {}
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {}
}

export async function checkForLivePortalUpdate(options?: {
  reloadIfChanged?: boolean;
  onUpdateDetected?: (manifest: RemoteVersionManifest) => void;
}): Promise<{ updated: boolean; manifest: RemoteVersionManifest | null }> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return { updated: false, manifest: null };
  }

  const standaloneLocal = isLocalStandaloneOrigin();
  const origin = String(window.location?.origin || '').trim();
  const checkUrls = standaloneLocal
    ? [`${LIVE_PORTAL_ORIGIN}/version.json`]
    : [`/version.json`, ...(origin !== LIVE_PORTAL_ORIGIN && !isLocalDevPreviewHost() ? [`${LIVE_PORTAL_ORIGIN}/version.json`] : [])];

  let manifest: RemoteVersionManifest | null = null;
  for (const url of checkUrls) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
    try {
      const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) continue;
      const parsed = (await res.json()) as RemoteVersionManifest;
      if (parsed && typeof parsed === 'object' && (parsed.buildId || parsed.version || parsed.supabaseUrl)) {
        manifest = parsed;
        break;
      }
    } catch {
      // try next URL
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (!manifest) {
    return { updated: false, manifest: null };
  }

  if (manifest.supabaseUrl && manifest.supabaseAnonKey) {
    configureSupabaseRuntime({
      url: manifest.supabaseUrl,
      anonKey: manifest.supabaseAnonKey,
      firebaseJwtAuth: manifest.supabaseFirebaseAuth,
    });
  } else if (!getSupabaseClient()) {
    void hydrateSupabaseRuntimeConfig();
  }

  const remoteBuildId = String(manifest.buildId || '').trim();
  const runningBuildId = getRunningBuildId();
  const isBuildChanged = Boolean(remoteBuildId && runningBuildId && runningBuildId !== remoteBuildId);

  if (remoteBuildId && !runningBuildId) {
    persistActiveBuildId(remoteBuildId);
  }

  if (isBuildChanged) {
    try {
      window.dispatchEvent(new CustomEvent('sigre-ota-update-detected', { detail: manifest }));
    } catch {}
    options?.onUpdateDetected?.(manifest);
  }

  // Promote offline standalone wrapper back to the live portal origin once online and local writes are flushed
  if (
    standaloneLocal &&
    options?.reloadIfChanged !== false &&
    manifest.ok !== false &&
    canTriggerOtaReload()
  ) {
    const safeToPromote = await ensureSafeToPromoteFromStandalone();
    if (safeToPromote) {
      const rawLiveOrigin = String(manifest.liveOrigin || LIVE_PORTAL_ORIGIN).trim().replace(/\/+$/, '');
      const safeLiveOrigin = /^https:\/\//i.test(rawLiveOrigin) ? rawLiveOrigin : LIVE_PORTAL_ORIGIN;
      const targetLiveUrl = `${safeLiveOrigin}/?platform=${resolveNativePlatformParam()}`;
      markOtaReloadTriggered();
      if (remoteBuildId) persistActiveBuildId(remoteBuildId);
      try {
        window.dispatchEvent(new CustomEvent('sigre-ota-promoting-live', { detail: { targetLiveUrl } }));
      } catch {}
      const win = window as any;
      setTimeout(() => {
        try {
          if (typeof win.SigreNative?.promoteToLivePortal === 'function') {
            win.SigreNative.promoteToLivePortal();
          } else if (typeof win.sigreDesktop?.promoteLivePortal === 'function') {
            void win.sigreDesktop.promoteLivePortal();
          } else if (typeof window.location?.replace === 'function') {
            window.location.replace(targetLiveUrl);
          } else {
            window.location.href = targetLiveUrl;
          }
        } catch {}
      }, 180);
      return { updated: true, manifest };
    }
  }

  if (!remoteBuildId || !runningBuildId || !isBuildChanged) {
    return { updated: false, manifest };
  }

  const shouldReloadSameOrigin =
    options?.reloadIfChanged !== false && !standaloneLocal && !isLocalDevPreviewHost();

  if (shouldReloadSameOrigin && canTriggerOtaReload()) {
    markOtaReloadTriggered();
    persistActiveBuildId(remoteBuildId);
    void clearStaleCachesAndWorkers();
    setTimeout(() => {
      try {
        window.location.reload();
      } catch {}
    }, 280);
  }

  return { updated: true, manifest };
}

export function startNativeLiveUpdater(options?: {
  intervalMs?: number;
  onUpdateDetected?: (manifest: RemoteVersionManifest) => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};

  const intervalMs = Math.max(5 * 60_000, options?.intervalMs ?? 15 * 60_000);
  const MIN_CHECK_COOLDOWN_MS = 5 * 60_000;
  const RECONNECT_COOLDOWN_MS = 10_000;
  let lastCheckAt = 0;
  let stopped = false;

  const runCheck = (isReconnect = false) => {
    if (stopped) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = Date.now();
    const needsUrgentLink = isLocalStandaloneOrigin() || !getSupabaseClient();
    const cooldown = isReconnect && needsUrgentLink ? RECONNECT_COOLDOWN_MS : MIN_CHECK_COOLDOWN_MS;
    if (now - lastCheckAt < cooldown) return;
    lastCheckAt = now;
    if (!getSupabaseClient()) {
      void hydrateSupabaseRuntimeConfig();
    }
    void checkForLivePortalUpdate({
      reloadIfChanged: true,
      onUpdateDetected: options?.onUpdateDetected,
    });
  };

  // Adiado 8s após o arranque para nunca competir com o primeiro carregamento/hidratação
  const bootTimer = window.setTimeout(() => runCheck(false), 8_000);
  const pollTimer = window.setInterval(() => runCheck(false), intervalMs);

  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      runCheck(false);
    }
  };
  const onOnline = () => runCheck(true);
  const onNativeReconnect = () => runCheck(true);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('online', onOnline);
    window.addEventListener('sigre-network-reconnected', onNativeReconnect);
  }

  return () => {
    stopped = true;
    window.clearTimeout(bootTimer);
    window.clearInterval(pollTimer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    if (typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('sigre-network-reconnected', onNativeReconnect);
    }
  };
}
