import { configureSupabaseRuntime } from '../supabase';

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
  return (
    host === 'appassets.androidplatform.net' ||
    protocol === 'sigre-app:' ||
    protocol === 'file:'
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
  }

  const remoteBuildId = String(manifest.buildId || '').trim();
  if (!remoteBuildId) {
    return { updated: false, manifest };
  }

  const runningBuildId = getRunningBuildId();
  if (!runningBuildId) {
    persistActiveBuildId(remoteBuildId);
    return { updated: false, manifest };
  }

  if (runningBuildId === remoteBuildId) {
    return { updated: false, manifest };
  }

  try {
    window.dispatchEvent(new CustomEvent('sigre-ota-update-detected', { detail: manifest }));
  } catch {}
  options?.onUpdateDetected?.(manifest);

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
  let lastCheckAt = 0;
  let stopped = false;

  const runCheck = () => {
    if (stopped) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastCheckAt < MIN_CHECK_COOLDOWN_MS) return;
    lastCheckAt = now;
    void checkForLivePortalUpdate({
      reloadIfChanged: true,
      onUpdateDetected: options?.onUpdateDetected,
    });
  };

  // Adiado 8s após o arranque para nunca competir com o primeiro carregamento/hidratação
  const bootTimer = window.setTimeout(runCheck, 8_000);
  const pollTimer = window.setInterval(runCheck, intervalMs);

  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      runCheck();
    }
  };
  const onOnline = () => runCheck();

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }
  window.addEventListener('online', onOnline);

  return () => {
    stopped = true;
    window.clearTimeout(bootTimer);
    window.clearInterval(pollTimer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    window.removeEventListener('online', onOnline);
  };
}
