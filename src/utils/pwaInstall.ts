import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let capturedInstalled = false;
let initializedCapture = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

function detectStandaloneInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const isMediaStandalone =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    const isIosStandalone =
      (window.navigator as { standalone?: boolean } | undefined)?.standalone === true;
    const win = window as unknown as {
      __SIGRE_STANDALONE_PLATFORM__?: string;
      AndroidInterface?: unknown;
      sigreDesktop?: unknown;
    };
    return Boolean(
      isMediaStandalone ||
        isIosStandalone ||
        win.__SIGRE_STANDALONE_PLATFORM__ ||
        win.AndroidInterface ||
        win.sigreDesktop
    );
  } catch {
    return false;
  }
}

export function initPwaInstallCapture(): void {
  if (typeof window === 'undefined' || initializedCapture) return;
  initializedCapture = true;
  capturedInstalled = detectStandaloneInstalled();

  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    capturedDeferredPrompt = event as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    capturedInstalled = true;
    capturedDeferredPrompt = null;
    notifyListeners();
  });
}

export function registerSigreServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV) return;
  const hostname = window.location?.hostname || '';
  const protocol = window.location?.protocol || '';

  const win = window as unknown as { __SIGRE_NATIVE__?: string; __SIGRE_STANDALONE_PLATFORM__?: string };
  // Skip inside embedded standalone native APK/EXE apps
  if (
    win.__SIGRE_NATIVE__ ||
    win.__SIGRE_STANDALONE_PLATFORM__ ||
    hostname === 'appassets.androidplatform.net' ||
    hostname.startsWith('ais-dev-') ||
    protocol === 'sigre-app:' ||
    protocol === 'file:'
  ) {
    return;
  }

  // Service Workers require HTTPS or localhost
  const isSecureContextOk =
    protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
  if (!isSecureContextOk) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => {
        // Silently ignore in restricted preview sandboxes
      });
  });
}

export async function triggerNativeInstallPrompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!capturedDeferredPrompt) return 'unavailable';
  const promptEvent = capturedDeferredPrompt;
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      capturedInstalled = true;
      capturedDeferredPrompt = null;
      notifyListeners();
      return 'accepted';
    }
    return 'dismissed';
  } catch {
    return 'unavailable';
  }
}

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPwaInstallCapture();
    const onUpdate = () => setTick((t) => t + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isAndroid = /android/.test(ua);
  const isWindows = /windows/.test(ua);
  const isInIframe = (() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const install = useCallback(async () => {
    return triggerNativeInstallPrompt();
  }, []);

  return {
    isInstallable: Boolean(capturedDeferredPrompt),
    isInstalled: capturedInstalled || detectStandaloneInstalled(),
    isIOS,
    isAndroid,
    isWindows,
    isInIframe,
    install,
  };
}
