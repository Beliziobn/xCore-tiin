import { useEffect, useState } from 'react';

export type AppPlatformType = 'web' | 'apk' | 'exe' | 'pwa';

export interface AppEnvironment {
  isNativeAppShell: boolean;
  platformType: AppPlatformType;
  isApk: boolean;
  isExe: boolean;
  isPwa: boolean;
  isWeb: boolean;
}

export const SIGRE_PRODUCTION_ORIGIN = 'https://sigredmedoquessua.com';
export const SIGRE_APK_ENTRY_URL = `${SIGRE_PRODUCTION_ORIGIN}/?platform=apk`;
export const SIGRE_EXE_ENTRY_URL = `${SIGRE_PRODUCTION_ORIGIN}/?platform=exe`;

const STORAGE_KEY_NATIVE_MODE = 'sigre_native_app_mode';
const STORAGE_KEY_PLATFORM_TYPE = 'sigre_platform_type';
const ENV_CHANGE_EVENT = 'sigre-app-env-change';

interface NativeWindow extends Window {
  __SIGRE_NATIVE__?: 'android' | 'windows';
  __SIGRE_STANDALONE_PLATFORM__?: AppPlatformType;
  sigreDesktop?: unknown;
  SigreNative?: unknown;
  Capacitor?: {
    isNativePlatform?: () => boolean;
  };
  AndroidInterface?: unknown;
  __TAURI__?: unknown;
  __TAURI_INTERNALS__?: unknown;
  chrome?: {
    webview?: unknown;
  };
}

function buildEnv(platformType: AppPlatformType, isNativeAppShell: boolean): AppEnvironment {
  return {
    isNativeAppShell,
    platformType,
    isApk: platformType === 'apk',
    isExe: platformType === 'exe',
    isPwa: platformType === 'pwa',
    isWeb: platformType === 'web',
  };
}

function inferNativePlatformFromDevice(): Exclude<AppPlatformType, 'web'> {
  if (typeof window === 'undefined') return 'exe';
  const ua = window.navigator?.userAgent || '';
  if (/android/i.test(ua) || (window.innerWidth > 0 && window.innerWidth < 768)) {
    return 'apk';
  }
  return 'exe';
}

function persistNativeMode(platformType: Exclude<AppPlatformType, 'web'>): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY_NATIVE_MODE, '1');
    window.sessionStorage.setItem(STORAGE_KEY_PLATFORM_TYPE, platformType);
  } catch {
    // ignore storage restriction errors
  }
}

export function clearNativeMode(): void {
  try {
    if (window.sessionStorage.getItem(STORAGE_KEY_NATIVE_MODE) !== null) {
      window.sessionStorage.removeItem(STORAGE_KEY_NATIVE_MODE);
    }
    if (window.sessionStorage.getItem(STORAGE_KEY_PLATFORM_TYPE) !== null) {
      window.sessionStorage.removeItem(STORAGE_KEY_PLATFORM_TYPE);
    }
  } catch {
    // ignore storage restriction errors
  }
}

function isInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Returns true strictly when running inside a real native container (Android APK or Windows EXE).
 */
export function isRealNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as NativeWindow;
  const host = (window.location?.hostname || '').toLowerCase();
  const protocol = (window.location?.protocol || '').toLowerCase();
  const isCapacitorNative =
    typeof win.Capacitor?.isNativePlatform === 'function' &&
    win.Capacitor.isNativePlatform() === true;

  return Boolean(
    win.__SIGRE_NATIVE__ === 'android' ||
      win.__SIGRE_NATIVE__ === 'windows' ||
      win.__SIGRE_STANDALONE_PLATFORM__ === 'apk' ||
      win.__SIGRE_STANDALONE_PLATFORM__ === 'exe' ||
      win.SigreNative ||
      win.AndroidInterface ||
      win.sigreDesktop ||
      win.__TAURI__ ||
      win.__TAURI_INTERNALS__ ||
      isCapacitorNative ||
      host === 'appassets.androidplatform.net' ||
      protocol === 'sigre-app:'
  );
}

/**
 * Returns true ONLY in the web browser / creation ecosystem (Site Web mode, outside native APK/EXE containers).
 * Inside Android APK and Windows EXE apps (installed or simulated), the Aplicativos page is completely hidden and blocked.
 */
export function isAplicativosPageEnabled(env?: AppEnvironment): boolean {
  if (isRealNativeRuntime()) return false;
  const resolved = env ?? getAppEnvironment();
  return resolved.isWeb && !resolved.isNativeAppShell && !resolved.isApk && !resolved.isExe;
}

/**
 * Returns true strictly in local dev, preview hosts, iframes, or when `?debug=1` is passed.
 * NEVER returns true inside real native APK/EXE containers or on production `sigredmedoquessua.com` (unless `?debug=1`).
 */
export function isPreviewOrDevEnvironment(): boolean {
  if (typeof window === 'undefined') return false;

  // Never show dev/preview controls inside real installed Android APK or Windows EXE apps
  if (isRealNativeRuntime()) return false;

  const host = (window.location?.hostname || '').toLowerCase();
  const params = new URLSearchParams(window.location?.search || '');
  const hasDebug = params.get('debug') === '1';

  if (hasDebug) return true;
  if (host === 'sigredmedoquessua.com' || host === 'www.sigredmedoquessua.com') {
    return false;
  }

  if (isInsideIframe()) return true;

  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.run.app') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com') ||
    host.includes('ai.studio') ||
    host.endsWith('.stackblitz.io') ||
    host.endsWith('.codesandbox.io')
  );
}

function hasExplicitNativeUrlParam(): Exclude<AppPlatformType, 'web'> | 'explicit-web' | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search || '');
    const modeParam = (params.get('mode') || '').trim().toLowerCase();
    const platformParam = (params.get('platform') || '').trim().toLowerCase();
    const appParam = (params.get('app') || '').trim().toLowerCase();

    if (modeParam === 'web' || platformParam === 'web') {
      return 'explicit-web';
    }
    if (platformParam === 'apk' || platformParam === 'android') {
      return 'apk';
    }
    if (platformParam === 'exe' || platformParam === 'windows' || platformParam === 'desktop') {
      return 'exe';
    }
    if (platformParam === 'pwa') {
      return 'pwa';
    }
    if (modeParam === 'app' || appParam === '1' || appParam === 'true') {
      return inferNativePlatformFromDevice();
    }
  } catch {
    // ignore malformed URL errors
  }
  return null;
}

function detectRuntimePlatform(): Exclude<AppPlatformType, 'web'> | null {
  if (typeof window === 'undefined') return null;

  const win = window as NativeWindow;
  const ua = window.navigator?.userAgent || '';
  const hostname = window.location?.hostname || '';
  const protocol = window.location?.protocol || '';
  const inIframe = isInsideIframe();

  // 0. Embedded standalone native bundle marker (APK / EXE)
  if (win.__SIGRE_NATIVE__ === 'android' || win.__SIGRE_STANDALONE_PLATFORM__ === 'apk') return 'apk';
  if (win.__SIGRE_NATIVE__ === 'windows' || win.__SIGRE_STANDALONE_PLATFORM__ === 'exe') return 'exe';

  // 1. Real Android Native Injection / WebViewAssetLoader
  const isCapacitorNative =
    typeof win.Capacitor?.isNativePlatform === 'function' &&
    win.Capacitor.isNativePlatform() === true;

  if (
    hostname === 'appassets.androidplatform.net' ||
    isCapacitorNative ||
    Boolean(win.SigreNative) ||
    Boolean(win.AndroidInterface) ||
    (!inIframe && /;\s*wv\)/i.test(ua))
  ) {
    return 'apk';
  }

  // 2. Real Windows EXE / Desktop Wrapper (Electron custom protocol, Tauri, WebView2)
  if (
    protocol === 'sigre-app:' ||
    Boolean(win.sigreDesktop) ||
    Boolean(win.__TAURI__) ||
    Boolean(win.__TAURI_INTERNALS__) ||
    Boolean(win.chrome?.webview) ||
    (!inIframe && /Electron|Tauri|WebView2/i.test(ua))
  ) {
    return 'exe';
  }

  // 3. Installed Standalone App Mode (Android WebAPK -> 'apk' design, Windows/Desktop App -> 'exe' design)
  if (!inIframe) {
    const isStandaloneMedia =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    const isIosStandalone =
      (window.navigator as { standalone?: boolean } | undefined)?.standalone === true;

    if (isStandaloneMedia || isIosStandalone) {
      return inferNativePlatformFromDevice();
    }
  }

  return null;
}

/**
 * Determines whether SIGRE is running as the institutional web site (`web`)
 * or as a packaged native shell (`apk`, `exe`, `pwa`).
 *
 * Strict rules:
 * 1. Explicit URL parameters (`?mode=web`, `?platform=apk`, `?platform=exe`, `?mode=app`, `?app=1`)
 * 2. Real native runtime injection (Capacitor.isNativePlatform(), AndroidInterface, Tauri, WebView2, Electron, standalone APK/EXE bundles)
 * 3. Default fallback: ALWAYS `'web'` (`isNativeAppShell: false`), clearing any stale `sigre_native_app_mode` from `sessionStorage`.
 */
export function getAppEnvironment(): AppEnvironment {
  if (typeof window === 'undefined') {
    return buildEnv('web', false);
  }

  // 1. Explicit URL query parameters (highest priority)
  const urlMode = hasExplicitNativeUrlParam();
  if (urlMode === 'explicit-web') {
    clearNativeMode();
    return buildEnv('web', false);
  }
  if (urlMode === 'apk' || urlMode === 'exe' || urlMode === 'pwa') {
    persistNativeMode(urlMode);
    return buildEnv(urlMode, true);
  }

  // 2. Real native runtime injection (never triggered by generic UA / iframe / preview hosts)
  const detected = detectRuntimePlatform();
  if (detected) {
    return buildEnv(detected, true);
  }

  // 3. No explicit param & no real native injection: clear any stale sessionStorage and always open Site Web
  clearNativeMode();
  return buildEnv('web', false);
}

/**
 * Switches between Web Site, simulated APK, and simulated EXE modes cleanly in preview/dev.
 * Clears sessionStorage when returning to `'web'`.
 */
export function switchAppEnvironment(mode: 'web' | 'apk' | 'exe'): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('app');
    url.searchParams.delete('mode');
    if (mode === 'web') {
      url.searchParams.delete('platform');
      clearNativeMode();
    } else {
      url.searchParams.set('platform', mode);
      persistNativeMode(mode);
    }
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    if (mode === 'web') {
      clearNativeMode();
    } else {
      persistNativeMode(mode);
    }
  }
  const next = getAppEnvironment();
  applyAppEnvironmentClasses(next);
  window.dispatchEvent(new CustomEvent(ENV_CHANGE_EVENT, { detail: next }));
}

export function applyAppEnvironmentClasses(env: AppEnvironment): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  const targetNativeFlag = env.isNativeAppShell ? 'true' : 'false';
  if (
    root.dataset.appEnvironment === env.platformType &&
    root.dataset.nativeAppShell === targetNativeFlag
  ) {
    return;
  }
  root.dataset.appEnvironment = env.platformType;
  root.dataset.nativeAppShell = targetNativeFlag;
  if (env.isNativeAppShell) {
    root.classList.add('sigre-native-app');
    root.classList.remove('sigre-web-site');
  } else {
    root.classList.add('sigre-web-site');
    root.classList.remove('sigre-native-app');
  }
}

// Singleton reactive store: eliminates 30+ redundant getAppEnvironment() calls,
// sessionStorage writes, <html> style invalidations, and window/matchMedia listeners on every form/modal mount.
let _cachedEnvSnapshot: AppEnvironment | null = null;
const _envListeners = new Set<() => void>();
let _globalEnvListenersAttached = false;

function readCachedAppEnvironment(): AppEnvironment {
  if (_cachedEnvSnapshot) return _cachedEnvSnapshot;
  const next = getAppEnvironment();
  _cachedEnvSnapshot = next;
  applyAppEnvironmentClasses(next);
  return next;
}

function refreshCachedAppEnvironment(): void {
  const next = getAppEnvironment();
  applyAppEnvironmentClasses(next);
  if (
    _cachedEnvSnapshot &&
    _cachedEnvSnapshot.isNativeAppShell === next.isNativeAppShell &&
    _cachedEnvSnapshot.platformType === next.platformType
  ) {
    return;
  }
  _cachedEnvSnapshot = next;
  _envListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

function ensureGlobalAppEnvListeners(): void {
  if (_globalEnvListenersAttached || typeof window === 'undefined') return;
  _globalEnvListenersAttached = true;

  window.addEventListener('popstate', refreshCachedAppEnvironment);
  window.addEventListener(ENV_CHANGE_EVENT, refreshCachedAppEnvironment);

  if (typeof window.matchMedia === 'function') {
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', refreshCachedAppEnvironment);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(refreshCachedAppEnvironment);
    }
  }
}

function subscribeAppEnvironment(listener: () => void): () => void {
  ensureGlobalAppEnvListeners();
  _envListeners.add(listener);
  return () => {
    _envListeners.delete(listener);
  };
}

export function useAppEnvironment(): AppEnvironment {
  const [env, setEnv] = useState<AppEnvironment>(() => readCachedAppEnvironment());

  useEffect(() => {
    const current = readCachedAppEnvironment();
    setEnv((prev) =>
      prev.isNativeAppShell === current.isNativeAppShell &&
      prev.platformType === current.platformType
        ? prev
        : current
    );
    return subscribeAppEnvironment(() => {
      const next = readCachedAppEnvironment();
      setEnv((prev) =>
        prev.isNativeAppShell === next.isNativeAppShell &&
        prev.platformType === next.platformType
          ? prev
          : next
      );
    });
  }, []);

  return env;
}
