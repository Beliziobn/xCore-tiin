export type MobilePermissionKey =
  | 'notifications'
  | 'camera'
  | 'microphone'
  | 'location'
  | 'storage';

export type MobilePermissionState = 'granted' | 'denied' | 'prompt' | 'unavailable';

export interface MobilePermissionDefinition {
  key: MobilePermissionKey;
  title: string;
  description: string;
  androidHint: string;
  windowsHint: string;
  optionalOnDesktop?: boolean;
}

export interface DetectedHardwareCapabilities {
  hasCamera: boolean;
  hasMicrophone: boolean;
  checked: boolean;
}

export interface MobilePermissionSnapshot {
  hasNativePermissionPrompt: boolean;
  canOpenAppSettings: boolean;
  allGranted: boolean;
  androidSdk?: number;
  promptVersion: number;
  hardware?: DetectedHardwareCapabilities;
  permissions: Record<MobilePermissionKey, MobilePermissionState>;
}

export const CURRENT_APK_PERMISSIONS_PROMPT_VERSION = 2;
export const STORAGE_KEY_APK_PERMISSIONS_PROMPT_VERSION = 'sigre_apk_permissions_prompt_version';
export const STORAGE_KEY_APK_PERMISSIONS_DISMISSED_AT = 'sigre_apk_permissions_dismissed_at';
export const APK_PERMISSIONS_UPDATED_EVENT = 'sigre-permissions-updated';
export const APK_OPEN_PERMISSIONS_MODAL_EVENT = 'sigre-open-permissions-modal';

export const SIGRE_MOBILE_PERMISSIONS: MobilePermissionDefinition[] = [
  {
    key: 'notifications',
    title: 'Notificações',
    description: 'Alertas no topo do telefone ou PC sobre novos alunos, declarações e homologações.',
    androidHint: 'Definições > Aplicações > SIGRE Quêssua > Notificações',
    windowsHint: 'Definições > Sistema > Notificações > SIGRE Quêssua',
  },
  {
    key: 'camera',
    title: 'Câmara',
    description: 'Reuniões por vídeo, fotografia de perfil e captura de documentos.',
    androidHint: 'Definições > Aplicações > SIGRE Quêssua > Permissões > Câmara',
    windowsHint: 'Definições > Privacidade e segurança > Câmara',
    optionalOnDesktop: true,
  },
  {
    key: 'microphone',
    title: 'Microfone',
    description: 'Áudio em reuniões e chamadas institucionais dentro do aplicativo.',
    androidHint: 'Definições > Aplicações > SIGRE Quêssua > Permissões > Microfone',
    windowsHint: 'Definições > Privacidade e segurança > Microfone',
    optionalOnDesktop: true,
  },
  {
    key: 'location',
    title: 'Localização',
    description: 'Mapas e rotas das escolas municipais a partir da sua posição.',
    androidHint: 'Definições > Aplicações > SIGRE Quêssua > Permissões > Localização',
    windowsHint: 'Definições > Privacidade e segurança > Localização',
  },
  {
    key: 'storage',
    title: 'Ficheiros e fotos',
    description: 'Guardar PDFs e pautas em Transferências e anexar comprovativos.',
    androidHint: 'Definições > Aplicações > SIGRE Quêssua > Permissões > Ficheiros e multimédia',
    windowsHint: 'Gerido automaticamente na pasta Transferências/SIGRE Quêssua.',
  },
];

interface NativeAndroidPermissionBridge {
  getPermissionStatus?: () => string;
  requestAllPermissions?: () => void;
  requestPermission?: (key: string) => void;
  openAppSettings?: () => void;
}

interface NativeDesktopPermissionBridge {
  getPermissionStatus?: () => Promise<{
    hasNativePermissionPrompt?: boolean;
    canOpenAppSettings?: boolean;
    notificationsSupported?: boolean;
    platform?: string;
  } | null>;
  openAppSettings?: (target?: string) => void;
}

function getAndroidBridge(): NativeAndroidPermissionBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SigreNative?: NativeAndroidPermissionBridge;
    AndroidInterface?: NativeAndroidPermissionBridge;
  };
  return win.SigreNative || win.AndroidInterface || null;
}

function getDesktopBridge(): NativeDesktopPermissionBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    sigreDesktop?: NativeDesktopPermissionBridge;
  };
  return win.sigreDesktop || null;
}

export function hasNativePermissionBridge(): boolean {
  const bridge = getAndroidBridge();
  return Boolean(
    bridge &&
      typeof bridge.getPermissionStatus === 'function' &&
      typeof bridge.requestAllPermissions === 'function'
  );
}

export function canOpenNativeAppSettings(): boolean {
  const androidBridge = getAndroidBridge();
  const desktopBridge = getDesktopBridge();
  return Boolean(
    (androidBridge && typeof androidBridge.openAppSettings === 'function') ||
      (desktopBridge && typeof desktopBridge.openAppSettings === 'function')
  );
}

function normalizeState(value: unknown): MobilePermissionState {
  if (value === 'granted' || value === 'denied' || value === 'prompt' || value === 'unavailable') {
    return value;
  }
  return 'prompt';
}

export function parseNativePermissionPayload(raw: unknown): MobilePermissionSnapshot | null {
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!data || typeof data !== 'object') return null;
    const obj = data as Record<string, unknown>;
    const permsObj = (obj.permissions || {}) as Record<string, unknown>;
    const permissions: Record<MobilePermissionKey, MobilePermissionState> = {
      notifications: normalizeState(permsObj.notifications),
      camera: normalizeState(permsObj.camera),
      microphone: normalizeState(permsObj.microphone),
      location: normalizeState(permsObj.location),
      storage: normalizeState(permsObj.storage),
    };
    const allGranted =
      typeof obj.allGranted === 'boolean'
        ? obj.allGranted
        : Object.values(permissions).every((s) => s === 'granted' || s === 'unavailable');
    return {
      hasNativePermissionPrompt: Boolean(obj.hasNativePermissionPrompt),
      canOpenAppSettings: Boolean(obj.canOpenAppSettings),
      allGranted,
      androidSdk: typeof obj.androidSdk === 'number' ? obj.androidSdk : undefined,
      promptVersion:
        typeof obj.promptVersion === 'number'
          ? obj.promptVersion
          : CURRENT_APK_PERMISSIONS_PROMPT_VERSION,
      permissions,
    };
  } catch {
    return null;
  }
}

export function readNativePermissionSnapshot(): MobilePermissionSnapshot | null {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getPermissionStatus !== 'function') return null;
  try {
    return parseNativePermissionPayload(bridge.getPermissionStatus());
  } catch {
    return null;
  }
}

/**
 * Detects whether camera and microphone hardware actually exist on the current device
 * so PCs without webcam/microphone are respected gracefully without throwing errors.
 */
export async function detectAvailableMediaDevices(): Promise<DetectedHardwareCapabilities> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return { hasCamera: false, hasMicrophone: false, checked: false };
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const hasCamera = devices.some((d) => d.kind === 'videoinput');
    const hasMicrophone = devices.some((d) => d.kind === 'audioinput');
    return { hasCamera, hasMicrophone, checked: true };
  } catch {
    return { hasCamera: false, hasMicrophone: false, checked: false };
  }
}

async function queryBrowserPermission(name: string): Promise<MobilePermissionState> {
  if (
    typeof navigator === 'undefined' ||
    !('permissions' in navigator) ||
    !navigator.permissions?.query
  ) {
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    if (status.state === 'granted') return 'granted';
    if (status.state === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export function computeAllGrantedFromPermissions(
  permissions: Record<MobilePermissionKey, MobilePermissionState>
): boolean {
  const required = Object.values(permissions).filter((s) => s !== 'unavailable');
  if (required.length === 0) return true;
  return required.every((s) => s === 'granted');
}

export async function getMobilePermissionSnapshot(): Promise<MobilePermissionSnapshot> {
  const nativeSnapshot = readNativePermissionSnapshot();
  if (nativeSnapshot) {
    return nativeSnapshot;
  }

  const desktopBridge = getDesktopBridge();
  const isDesktopExe = Boolean(desktopBridge);

  const hardware = await detectAvailableMediaDevices();

  let desktopNotifSupported = true;
  let desktopCanOpenSettings = false;
  if (desktopBridge && typeof desktopBridge.getPermissionStatus === 'function') {
    try {
      const ds = await desktopBridge.getPermissionStatus();
      if (ds) {
        if (typeof ds.notificationsSupported === 'boolean') {
          desktopNotifSupported = ds.notificationsSupported;
        }
        desktopCanOpenSettings = Boolean(ds.canOpenAppSettings);
      }
    } catch {
      // keep defaults
    }
  }

  const notifState: MobilePermissionState =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission === 'granted'
        ? 'granted'
        : Notification.permission === 'denied'
        ? 'denied'
        : 'prompt'
      : isDesktopExe && desktopNotifSupported
      ? 'granted'
      : 'unavailable';

  // On PCs/devices where hardware enumeration succeeded and no camera/mic exists,
  // mark as 'unavailable' so we NEVER prompt or error for missing hardware!
  const cameraPromise: Promise<MobilePermissionState> =
    typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia
      ? Promise.resolve<MobilePermissionState>('unavailable')
      : hardware.checked && !hardware.hasCamera
      ? Promise.resolve<MobilePermissionState>('unavailable')
      : queryBrowserPermission('camera');

  const micPromise: Promise<MobilePermissionState> =
    typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia
      ? Promise.resolve<MobilePermissionState>('unavailable')
      : hardware.checked && !hardware.hasMicrophone
      ? Promise.resolve<MobilePermissionState>('unavailable')
      : queryBrowserPermission('microphone');

  const locPromise: Promise<MobilePermissionState> =
    typeof navigator !== 'undefined' && navigator.geolocation
      ? queryBrowserPermission('geolocation')
      : Promise.resolve<MobilePermissionState>('unavailable');

  const [cameraState, micState, locState] = await Promise.all([
    cameraPromise,
    micPromise,
    locPromise,
  ]);

  // Windows EXE saves PDFs natively into Downloads/SIGRE Quessua without needing an extra runtime prompt
  const storageState: MobilePermissionState = isDesktopExe ? 'granted' : 'prompt';

  const permissions: Record<MobilePermissionKey, MobilePermissionState> = {
    notifications: notifState,
    camera: cameraState,
    microphone: micState,
    location: locState,
    storage: storageState,
  };

  // Track core required permissions (unavailable PC hardware never blocks completion)
  const trackableStates: MobilePermissionState[] = [
    notifState,
    cameraState,
    micState,
    locState,
    ...(isDesktopExe ? [storageState] : []),
  ].filter((s) => s !== 'unavailable');
  const allGranted =
    trackableStates.length > 0 && trackableStates.every((s) => s === 'granted');

  return {
    hasNativePermissionPrompt: false,
    canOpenAppSettings: desktopCanOpenSettings || canOpenNativeAppSettings(),
    allGranted,
    promptVersion: CURRENT_APK_PERMISSIONS_PROMPT_VERSION,
    hardware,
    permissions,
  };
}

export function getSavedApkPermissionsPromptVersion(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_APK_PERMISSIONS_PROMPT_VERSION);
    const num = Number(raw || 0);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function markApkPermissionsPromptSeen(
  version: number = CURRENT_APK_PERMISSIONS_PROMPT_VERSION
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_APK_PERMISSIONS_PROMPT_VERSION, String(version));
    window.localStorage.setItem(STORAGE_KEY_APK_PERMISSIONS_DISMISSED_AT, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

export function shouldShowApkPermissionsPrompt(params: {
  isApkMode: boolean;
  isExeMode?: boolean;
  savedVersion: number;
  currentVersion?: number;
  snapshot: MobilePermissionSnapshot;
}): boolean {
  if (!params.isApkMode && !params.isExeMode) return false;
  if (params.snapshot.allGranted) return false;
  const targetVersion = params.currentVersion ?? CURRENT_APK_PERMISSIONS_PROMPT_VERSION;
  return params.savedVersion < targetVersion;
}

export async function requestSingleMobilePermission(
  key: MobilePermissionKey
): Promise<MobilePermissionSnapshot> {
  const androidBridge = getAndroidBridge();
  if (androidBridge && typeof androidBridge.requestPermission === 'function') {
    androidBridge.requestPermission(key);
    return getMobilePermissionSnapshot();
  }

  // Respect PCs without camera/microphone hardware — never call getUserMedia on missing devices
  if (key === 'camera' || key === 'microphone') {
    const hw = await detectAvailableMediaDevices();
    if (hw.checked && key === 'camera' && !hw.hasCamera) {
      return getMobilePermissionSnapshot();
    }
    if (hw.checked && key === 'microphone' && !hw.hasMicrophone) {
      return getMobilePermissionSnapshot();
    }
  }

  try {
    if (key === 'notifications' && typeof window !== 'undefined' && 'Notification' in window) {
      await Notification.requestPermission();
    } else if (key === 'location' && typeof navigator !== 'undefined' && navigator.geolocation) {
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          () => resolve(),
          () => resolve(),
          { timeout: 8000, maximumAge: 60000 }
        );
      });
    } else if (
      key === 'camera' &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia
    ) {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      stream.getTracks().forEach((track) => track.stop());
    } else if (
      key === 'microphone' &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia
    ) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      stream.getTracks().forEach((track) => track.stop());
    }
  } catch {
    // User declined or hardware unavailable — snapshot below reflects real updated status
  }

  return getMobilePermissionSnapshot();
}

export async function requestAllMobilePermissions(): Promise<MobilePermissionSnapshot> {
  const androidBridge = getAndroidBridge();
  if (androidBridge && typeof androidBridge.requestAllPermissions === 'function') {
    androidBridge.requestAllPermissions();
    return getMobilePermissionSnapshot();
  }

  const order: MobilePermissionKey[] = ['notifications', 'location', 'camera', 'microphone'];
  for (const key of order) {
    const current = await getMobilePermissionSnapshot();
    if (current.permissions[key] === 'granted' || current.permissions[key] === 'unavailable') {
      continue;
    }
    await requestSingleMobilePermission(key);
  }
  return getMobilePermissionSnapshot();
}

export function openDeviceAppSettings(target?: MobilePermissionKey): boolean {
  const androidBridge = getAndroidBridge();
  if (androidBridge && typeof androidBridge.openAppSettings === 'function') {
    androidBridge.openAppSettings();
    return true;
  }
  const desktopBridge = getDesktopBridge();
  if (desktopBridge && typeof desktopBridge.openAppSettings === 'function') {
    desktopBridge.openAppSettings(target || 'notifications');
    return true;
  }
  return false;
}

export function triggerOpenApkPermissionsModal(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(APK_OPEN_PERMISSIONS_MODAL_EVENT));
}
