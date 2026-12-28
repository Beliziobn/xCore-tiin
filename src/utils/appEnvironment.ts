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

interface NativeWindow extends Window {
  __SIGRE_STANDALONE_PLATFORM__?: AppPlatformType;
  sigreDesktop?: unknown;
  Capacitor?: unknown;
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

function inferNativePlatformFromDevice(): AppPlatformType {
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

function clearNativeMode(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY_NATIVE_MODE);
    window.sessionStorage.removeItem(STORAGE_KEY_PLATFORM_TYPE);
  } catch {
    // ignore storage restriction errors
  }
}

function readPersistedPlatform(): Exclude<AppPlatformType, 'web'> | null {
  try {
    if (window.sessionStorage.getItem(STORAGE_KEY_NATIVE_MODE) !== '1') {
      return null;
    }
    const saved = window.sessionStorage.getItem(STORAGE_KEY_PLATFORM_TYPE);
    if (saved === 'apk' || saved === 'exe' || saved === 'pwa') {
      return saved;
    }
    return inferNativePlatformFromDevice() as Exclude<AppPlatformType, 'web'>;
  } catch {
    return null;
  }
}

function detectRuntimePlatform(): Exclude<AppPlatformType, 'web'> | null {
  if (typeof window === 'undefined') return null;

  const win = window as NativeWindow;
  const ua = window.navigator?.userAgent || '';
  const hostname = window.location?.hostname || '';
  const protocol = window.location?.protocol || '';

  // 0. Embedded standalone native bundle marker (APK / EXE)
  if (win.__SIGRE_STANDALONE_PLATFORM__ === 'apk') return 'apk';
  if (win.__SIGRE_STANDALONE_PLATFORM__ === 'exe') return 'exe';

  // 1. Android APK / WebViewAssetLoader (never match generic Android browsers with Version/)
  if (
    hostname === 'appassets.androidplatform.net' ||
    Boolean(win.Capacitor) ||
    Boolean(win.AndroidInterface) ||
    /;\s*wv\)/i.test(ua)
  ) {
    return 'apk';
  }

  // 2. Windows EXE / Desktop Wrapper (Electron custom protocol, Tauri, WebView2)
  if (
    protocol === 'sigre-app:' ||
    Boolean(win.sigreDesktop) ||
    Boolean(win.__TAURI__) ||
    Boolean(win.__TAURI_INTERNALS__) ||
    Boolean(win.chrome?.webview) ||
    /Electron|Tauri|WebView2/i.test(ua)
  ) {
    return 'exe';
  }

  // 3. PWA Standalone Display Mode
  const isStandaloneMedia =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const isIosStandalone = (window.navigator as { standalone?: boolean } | undefined)?.standalone === true;

  if (isStandaloneMedia || isIosStandalone) {
    return 'pwa';
  }

  return null;
}

/**
 * Determines whether SIGRE is running as the institutional web site (`web`)
 * or as a packaged native shell (`apk`, `exe`, `pwa`).
 *
 * Priority:
 * 1. Explicit URL parameters (`?mode=web`, `?platform=apk`, `?platform=exe`, `?platform=pwa`, `?mode=app`, `?app=1`)
 * 2. Persisted sessionStorage from the initial entry URL
 * 3. Automatic native runtime detection (WebView/Capacitor, Electron/Tauri/WebView2, PWA standalone)
 * 4. Default fallback: `'web'` (`isNativeAppShell: false`)
 */
export function getAppEnvironment(): AppEnvironment {
  if (typeof window === 'undefined') {
    return buildEnv('web', false);
  }

  // 1. Explicit URL query parameters (highest priority)
  try {
    const params = new URLSearchParams(window.location.search || '');
    const modeParam = (params.get('mode') || '').trim().toLowerCase();
    const platformParam = (params.get('platform') || '').trim().toLowerCase();
    const appParam = (params.get('app') || '').trim().toLowerCase();

    if (modeParam === 'web' || platformParam === 'web') {
      clearNativeMode();
      return buildEnv('web', false);
    }

    if (platformParam === 'apk' || platformParam === 'android') {
      persistNativeMode('apk');
      return buildEnv('apk', true);
    }

    if (platformParam === 'exe' || platformParam === 'windows' || platformParam === 'desktop') {
      persistNativeMode('exe');
      return buildEnv('exe', true);
    }

    if (platformParam === 'pwa') {
      persistNativeMode('pwa');
      return buildEnv('pwa', true);
    }

    if (modeParam === 'app' || appParam === '1' || appParam === 'true') {
      const inferred = inferNativePlatformFromDevice() as Exclude<AppPlatformType, 'web'>;
      persistNativeMode(inferred);
      return buildEnv(inferred, true);
    }
  } catch {
    // ignore malformed URL errors
  }

  // 2. Persisted sessionStorage flag from initial entry
  const persisted = readPersistedPlatform();
  if (persisted) {
    return buildEnv(persisted, true);
  }

  // 3. Automatic native runtime detection
  const detected = detectRuntimePlatform();
  if (detected) {
    return buildEnv(detected, true);
  }

  // 4. Default fallback: institutional Web Site
  return buildEnv('web', false);
}

export function applyAppEnvironmentClasses(env: AppEnvironment): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  root.dataset.appEnvironment = env.platformType;
  root.dataset.nativeAppShell = env.isNativeAppShell ? 'true' : 'false';
  if (env.isNativeAppShell) {
    root.classList.add('sigre-native-app');
    root.classList.remove('sigre-web-site');
  } else {
    root.classList.add('sigre-web-site');
    root.classList.remove('sigre-native-app');
  }
}

export function useAppEnvironment(): AppEnvironment {
  const [env, setEnv] = useState<AppEnvironment>(() => {
    const initial = getAppEnvironment();
    applyAppEnvironmentClasses(initial);
    return initial;
  });

  useEffect(() => {
    applyAppEnvironmentClasses(env);
  }, [env]);

  useEffect(() => {
    const syncEnv = () => {
      const next = getAppEnvironment();
      applyAppEnvironmentClasses(next);
      setEnv((prev) =>
        prev.isNativeAppShell === next.isNativeAppShell &&
        prev.platformType === next.platformType
          ? prev
          : next
      );
    };

    window.addEventListener('popstate', syncEnv);

    let mediaQuery: MediaQueryList | null = null;
    if (typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('(display-mode: standalone)');
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', syncEnv);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(syncEnv);
      }
    }

    return () => {
      window.removeEventListener('popstate', syncEnv);
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', syncEnv);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(syncEnv);
        }
      }
    };
  }, []);

  return env;
}
