export type NativeHostOS = 'android' | 'windows' | null;

interface SigreAndroidNativeBridge {
  getPlatform?: () => string;
  getPublisher?: () => string;
  getAppVersion?: () => string;
  isNativeShell?: () => boolean;
  isStandalone?: () => boolean;
  saveBase64File?: (base64Data: string, fileName: string, mimeType: string) => void;
  showToast?: (message: string) => void;
  openExternalUrl?: (url: string) => void;
  reloadApp?: () => void;
}

interface SigreWindowsDesktopBridge {
  platform?: string;
  nativeTarget?: string;
  publisher?: string;
  isNativeShell?: boolean;
  isStandalone?: boolean;
  getInfo?: () => Promise<Record<string, unknown> | null>;
  saveBase64File?: (
    base64Data: string,
    fileName: string,
    mimeType: string
  ) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  reload?: () => void;
  print?: () => void;
  openExternal?: (url: string) => void;
}

interface SigreNativeWindow extends Window {
  __SIGRE_NATIVE__?: 'android' | 'windows';
  __SIGRE_STANDALONE_PLATFORM__?: 'apk' | 'exe';
  SigreNative?: SigreAndroidNativeBridge;
  AndroidInterface?: SigreAndroidNativeBridge;
  sigreDesktop?: SigreWindowsDesktopBridge;
}

function getWin(): SigreNativeWindow | null {
  return typeof window !== 'undefined' ? (window as unknown as SigreNativeWindow) : null;
}

export function getNativeHostOS(): NativeHostOS {
  const win = getWin();
  if (!win) return null;
  if (win.__SIGRE_NATIVE__ === 'android' || win.SigreNative || win.AndroidInterface) {
    return 'android';
  }
  if (win.__SIGRE_NATIVE__ === 'windows' || win.sigreDesktop) {
    return 'windows';
  }
  return null;
}

export async function saveBase64ViaNativeBridge(
  base64OrDataUrl: string,
  fileName: string,
  mimeType = 'application/octet-stream'
): Promise<boolean> {
  const win = getWin();
  if (!win) return false;

  const androidBridge = win.SigreNative || win.AndroidInterface;
  if (androidBridge && typeof androidBridge.saveBase64File === 'function') {
    try {
      androidBridge.saveBase64File(base64OrDataUrl, fileName, mimeType);
      return true;
    } catch {
      return false;
    }
  }

  if (win.sigreDesktop && typeof win.sigreDesktop.saveBase64File === 'function') {
    try {
      const res = await win.sigreDesktop.saveBase64File(base64OrDataUrl, fileName, mimeType);
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }

  return false;
}

export function printViaNativeBridge(): boolean {
  const win = getWin();
  if (!win) return false;
  if (win.sigreDesktop && typeof win.sigreDesktop.print === 'function') {
    try {
      win.sigreDesktop.print();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function openExternalViaNativeBridge(url: string): boolean {
  const win = getWin();
  if (!win) return false;
  const androidBridge = win.SigreNative || win.AndroidInterface;
  if (androidBridge && typeof androidBridge.openExternalUrl === 'function') {
    try {
      androidBridge.openExternalUrl(url);
      return true;
    } catch {
      return false;
    }
  }
  if (win.sigreDesktop && typeof win.sigreDesktop.openExternal === 'function') {
    try {
      win.sigreDesktop.openExternal(url);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
