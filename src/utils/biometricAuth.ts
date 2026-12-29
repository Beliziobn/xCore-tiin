export type BiometricMode = 'both' | 'fingerprint' | 'face' | 'platform' | 'none';
export type BiometricPromptType = 'fingerprint' | 'face' | 'platform';
export type BiometricSource = 'android_native' | 'webauthn' | 'none';

export interface BiometricCapabilities {
  supported: boolean;
  hasFingerprint: boolean;
  hasFace: boolean;
  mode: BiometricMode;
  isEnrolled: boolean;
  strongAvailable: boolean;
  weakAvailable?: boolean;
  legacyNativeFaceFallback?: boolean;
  status: 'ready' | 'none_enrolled' | 'hw_unavailable' | 'no_hardware' | 'error';
  source: BiometricSource;
}

export interface BiometricBinding {
  email: string;
  userName?: string;
  types: BiometricPromptType[];
  source: Exclude<BiometricSource, 'none'>;
  credentialId?: string;
  enrolledAt: string;
  lastUsedAt?: string;
}

export interface BiometricActionResult {
  ok: boolean;
  email: string;
  biometricType: BiometricPromptType;
  errorCode?: string;
  errorMessage?: string;
}

export interface SecurityModesModalDetail {
  reason?: 'profile' | 'onboarding_existing' | 'onboarding_new_15';
  email?: string;
  userName?: string;
}

export const SIGRE_BIOMETRIC_BINDINGS_KEY = 'sigre_biometric_bindings_v1';
export const SIGRE_APK_OPEN_COUNT_KEY = 'sigre_apk_open_count_v1';
export const SIGRE_APK_NEW_REG_COUNT_KEY = 'sigre_apk_new_reg_count_v1';
export const SIGRE_BIOMETRIC_DISMISSED_KEY = 'sigre_biometric_dismissed_v1';
export const SIGRE_BIOMETRIC_PROMPT_VERSION = 1;
export const SIGRE_APK_NEW_REG_BIOMETRIC_LIMIT = 15;
export const SIGRE_BIOMETRIC_RESULT_EVENT = 'sigre-biometric-result';
export const SIGRE_OPEN_SECURITY_MODES_EVENT = 'sigre-open-security-modes';

interface NativeBiometricBridge {
  getBiometricCapabilities?: () => string;
  enrollBiometric?: (email: string, preferredType: string) => void;
  authenticateBiometric?: (email: string, preferredType: string) => void;
  removeBiometric?: (email: string) => void;
}

function getAndroidBridge(): NativeBiometricBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SigreNative?: NativeBiometricBridge;
    AndroidInterface?: NativeBiometricBridge;
  };
  return win.SigreNative || win.AndroidInterface || null;
}

export function hasNativeBiometricBridge(): boolean {
  const bridge = getAndroidBridge();
  return Boolean(
    bridge &&
      typeof bridge.getBiometricCapabilities === 'function' &&
      typeof bridge.enrollBiometric === 'function' &&
      typeof bridge.authenticateBiometric === 'function'
  );
}

export function normalizeBiometricEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

export function getBiometricTypeLabel(type: BiometricPromptType): string {
  if (type === 'face') return 'Face ID';
  if (type === 'fingerprint') return 'Impressão digital';
  return 'Biometria';
}

export function resolveBiometricMode(input: {
  hasFingerprint: boolean;
  hasFace: boolean;
  isEnrolled: boolean;
  status?: string;
}): BiometricMode {
  const status = String(input.status || '').toLowerCase();
  if (status === 'no_hardware') return 'none';
  if (!input.hasFingerprint && !input.hasFace && !input.isEnrolled) return 'none';
  if (input.hasFingerprint && input.hasFace) return 'both';
  if (input.hasFingerprint) return 'fingerprint';
  if (input.hasFace) return 'face';
  if (input.isEnrolled) return 'platform';
  return 'none';
}

export function getAvailableBiometricTypes(caps: BiometricCapabilities): BiometricPromptType[] {
  if (!caps.supported || caps.mode === 'none') return [];
  if (caps.mode === 'both') return ['fingerprint', 'face'];
  if (caps.mode === 'fingerprint') return ['fingerprint'];
  if (caps.mode === 'face') return ['face'];
  return ['platform'];
}

export function parseNativeBiometricCapabilities(raw: unknown): BiometricCapabilities | null {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object') return null;
    const rec = obj as Record<string, unknown>;
    const hasFingerprint = Boolean(rec.hasFingerprint);
    const hasFace = Boolean(rec.hasFace);
    const isEnrolled = Boolean(rec.isEnrolled);
    const strongAvailable = Boolean(rec.strongAvailable);
    const hasWeakField = 'weakAvailable' in rec;
    const weakAvailable = hasWeakField ? Boolean(rec.weakAvailable) : undefined;
    const rawStatus = String(rec.status || (isEnrolled ? 'ready' : 'no_hardware'));
    const status: BiometricCapabilities['status'] =
      rawStatus === 'ready' ||
      rawStatus === 'none_enrolled' ||
      rawStatus === 'hw_unavailable' ||
      rawStatus === 'no_hardware'
        ? rawStatus
        : 'error';
    const mode = resolveBiometricMode({ hasFingerprint, hasFace, isEnrolled, status });
    return {
      supported: mode !== 'none',
      hasFingerprint,
      hasFace,
      mode,
      isEnrolled,
      strongAvailable,
      weakAvailable,
      legacyNativeFaceFallback: !hasWeakField,
      status,
      source: 'android_native',
    };
  } catch {
    return null;
  }
}

async function isPlatformWebAuthnAvailable(): Promise<boolean> {
  if (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
  ) {
    try {
      return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      return false;
    }
  }
  return false;
}

export async function getBiometricCapabilities(): Promise<BiometricCapabilities> {
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.getBiometricCapabilities === 'function') {
    try {
      const parsed = parseNativeBiometricCapabilities(bridge.getBiometricCapabilities());
      if (parsed) {
        // Older installed APK binaries did not expose OEM Class-2 Face ID (`weakAvailable` absent).
        // When running over OTA / WebAuthn-capable Android WebView, unlock Face ID cleanly via platform WebAuthn.
        if (parsed.legacyNativeFaceFallback && parsed.isEnrolled && !parsed.hasFace) {
          const webAuthnOk = await isPlatformWebAuthnAvailable();
          if (webAuthnOk) {
            const nextHasFace = true;
            return {
              ...parsed,
              hasFace: nextHasFace,
              mode: resolveBiometricMode({
                hasFingerprint: parsed.hasFingerprint,
                hasFace: nextHasFace,
                isEnrolled: parsed.isEnrolled,
                status: parsed.status,
              }),
            };
          }
        }
        return parsed;
      }
    } catch {
      // fall through to WebAuthn check
    }
  }

  if (await isPlatformWebAuthnAvailable()) {
    return {
      supported: true,
      hasFingerprint: false,
      hasFace: false,
      mode: 'platform',
      isEnrolled: true,
      strongAvailable: true,
      status: 'ready',
      source: 'webauthn',
    };
  }

  return {
    supported: false,
    hasFingerprint: false,
    hasFace: false,
    mode: 'none',
    isEnrolled: false,
    strongAvailable: false,
    status: 'no_hardware',
    source: 'none',
  };
}

function safeReadStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // ignore quota/private mode errors
  }
}

export function getBiometricBindings(): BiometricBinding[] {
  const raw = safeReadStorage(SIGRE_BIOMETRIC_BINDINGS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is BiometricBinding => {
        return (
          item &&
          typeof item === 'object' &&
          typeof item.email === 'string' &&
          Array.isArray(item.types) &&
          item.types.length > 0
        );
      })
      .map((item) => ({
        ...item,
        email: normalizeBiometricEmail(item.email),
      }));
  } catch {
    return [];
  }
}

function saveBiometricBindings(bindings: BiometricBinding[]): void {
  safeWriteStorage(SIGRE_BIOMETRIC_BINDINGS_KEY, JSON.stringify(bindings));
}

export function getBiometricBindingForEmail(email?: string | null): BiometricBinding | null {
  const clean = normalizeBiometricEmail(email);
  if (!clean) return null;
  return getBiometricBindings().find((b) => b.email === clean) || null;
}

export function getLastBiometricBinding(): BiometricBinding | null {
  const bindings = getBiometricBindings();
  if (bindings.length === 0) return null;
  return [...bindings].sort((a, b) => {
    const ta = new Date(a.lastUsedAt || a.enrolledAt || 0).getTime();
    const tb = new Date(b.lastUsedAt || b.enrolledAt || 0).getTime();
    return tb - ta;
  })[0];
}

function upsertBiometricBinding(next: BiometricBinding): void {
  const clean = normalizeBiometricEmail(next.email);
  const all = getBiometricBindings().filter((b) => b.email !== clean);
  all.unshift({ ...next, email: clean });
  saveBiometricBindings(all.slice(0, 10));
}

export function removeBiometricBindingLocal(email: string, type?: BiometricPromptType): void {
  const clean = normalizeBiometricEmail(email);
  if (!clean) return;
  const all = getBiometricBindings();
  const existing = all.find((b) => b.email === clean);
  if (!existing) return;

  if (!type) {
    saveBiometricBindings(all.filter((b) => b.email !== clean));
    return;
  }

  const remainingTypes = existing.types.filter((t) => t !== type);
  if (remainingTypes.length === 0) {
    saveBiometricBindings(all.filter((b) => b.email !== clean));
  } else {
    upsertBiometricBinding({
      ...existing,
      types: remainingTypes,
    });
  }
}

export function getApkOpenCount(): number {
  const val = Number.parseInt(safeReadStorage(SIGRE_APK_OPEN_COUNT_KEY) || '0', 10);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function incrementApkOpenCount(): number {
  const next = getApkOpenCount() + 1;
  safeWriteStorage(SIGRE_APK_OPEN_COUNT_KEY, String(next));
  return next;
}

export function getApkNewAccountRegistrationsCount(): number {
  const val = Number.parseInt(safeReadStorage(SIGRE_APK_NEW_REG_COUNT_KEY) || '0', 10);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function recordApkNewAccountRegistration(): number {
  const next = getApkNewAccountRegistrationsCount() + 1;
  safeWriteStorage(SIGRE_APK_NEW_REG_COUNT_KEY, String(next));
  return next;
}

function getDismissedMap(): Record<string, number> {
  const raw = safeReadStorage(SIGRE_BIOMETRIC_DISMISSED_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function markBiometricPromptDismissed(email?: string | null): void {
  const clean = normalizeBiometricEmail(email);
  if (!clean) return;
  const map = getDismissedMap();
  map[clean] = SIGRE_BIOMETRIC_PROMPT_VERSION;
  safeWriteStorage(SIGRE_BIOMETRIC_DISMISSED_KEY, JSON.stringify(map));
}

export function isBiometricPromptDismissed(email?: string | null): boolean {
  const clean = normalizeBiometricEmail(email);
  if (!clean) return false;
  const map = getDismissedMap();
  return (map[clean] || 0) >= SIGRE_BIOMETRIC_PROMPT_VERSION;
}

export function shouldPromptBiometricOnboarding(params: {
  isApkMode: boolean;
  email?: string | null;
  isNewApkRegistration?: boolean;
  capabilities: BiometricCapabilities;
  hasBinding: boolean;
  isDismissed: boolean;
  apkOpenCount: number;
  apkNewRegistrationCount: number;
  isFirstApkLogin?: boolean;
}): boolean {
  const cleanEmail = normalizeBiometricEmail(params.email);
  if (!params.isApkMode || !cleanEmail) return false;
  if (!params.capabilities.supported || params.capabilities.mode === 'none') return false;
  if (params.hasBinding || params.isDismissed) return false;

  if (params.isNewApkRegistration) {
    return (
      params.apkNewRegistrationCount >= 1 &&
      params.apkNewRegistrationCount <= SIGRE_APK_NEW_REG_BIOMETRIC_LIMIT
    );
  }

  return Boolean(params.isFirstApkLogin) || params.apkOpenCount >= 2;
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function waitForNativeBiometricResult(
  expectedAction: 'enroll' | 'authenticate',
  expectedEmail: string,
  fallbackType: BiometricPromptType,
  timeoutMs = 45000
): Promise<BiometricActionResult> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: number | null = null;

    const cleanup = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      window.removeEventListener(SIGRE_BIOMETRIC_RESULT_EVENT, onEvent);
    };

    const onEvent = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as Partial<BiometricActionResult> & { action?: string };
      if (!detail || typeof detail !== 'object') return;
      if (detail.action && detail.action !== expectedAction) return;
      if (detail.email && normalizeBiometricEmail(detail.email) !== expectedEmail) return;
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: Boolean(detail.ok),
        email: expectedEmail,
        biometricType:
          detail.biometricType === 'face' ||
          detail.biometricType === 'fingerprint' ||
          detail.biometricType === 'platform'
            ? detail.biometricType
            : fallbackType,
        errorCode: detail.errorCode || undefined,
        errorMessage: detail.errorMessage || undefined,
      });
    };

    window.addEventListener(SIGRE_BIOMETRIC_RESULT_EVENT, onEvent);
    timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: false,
        email: expectedEmail,
        biometricType: fallbackType,
        errorCode: 'timeout',
        errorMessage: 'Tempo limite excedido ao validar a biometria.',
      });
    }, timeoutMs);
  });
}

async function tryWebAuthnEnroll(
  cleanEmail: string,
  preferredType: BiometricPromptType,
  userName?: string
): Promise<BiometricActionResult | null> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials?.create) {
    return null;
  }
  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const userIdBytes = new TextEncoder().encode(cleanEmail).slice(0, 32);

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'SIGRE Quêssua' },
        user: {
          id: userIdBytes,
          name: cleanEmail,
          displayName: userName || cleanEmail,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 45000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      return {
        ok: false,
        email: cleanEmail,
        biometricType: preferredType,
        errorCode: 'cancelled',
        errorMessage: 'Operação cancelada.',
      };
    }

    const credentialId = bufferToBase64Url(cred.rawId);
    const existing = getBiometricBindingForEmail(cleanEmail);
    const mergedTypes = Array.from(new Set([...(existing?.types || []), preferredType]));
    upsertBiometricBinding({
      email: cleanEmail,
      userName: userName || existing?.userName,
      types: mergedTypes,
      source: 'webauthn',
      credentialId,
      enrolledAt: existing?.enrolledAt || new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
    });

    return {
      ok: true,
      email: cleanEmail,
      biometricType: preferredType,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      email: cleanEmail,
      biometricType: preferredType,
      errorCode: /notallowed|abort/i.test(msg) ? 'cancelled' : 'webauthn_error',
      errorMessage: /notallowed|abort/i.test(msg)
        ? 'Validação biométrica cancelada ou não autorizada.'
        : 'Não foi possível vincular a biometria neste dispositivo.',
    };
  }
}

async function tryWebAuthnAuthenticate(
  cleanEmail: string,
  binding: BiometricBinding,
  targetType: BiometricPromptType
): Promise<BiometricActionResult | null> {
  if (!binding.credentialId || typeof window === 'undefined' || !navigator.credentials?.get) {
    return null;
  }
  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            id: base64UrlToUint8Array(binding.credentialId),
            type: 'public-key',
          },
        ],
        userVerification: 'required',
        timeout: 45000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return {
        ok: false,
        email: cleanEmail,
        biometricType: targetType,
        errorCode: 'cancelled',
        errorMessage: 'Validação cancelada.',
      };
    }

    upsertBiometricBinding({
      ...binding,
      lastUsedAt: new Date().toISOString(),
    });
    return {
      ok: true,
      email: cleanEmail,
      biometricType: targetType,
    };
  } catch {
    return {
      ok: false,
      email: cleanEmail,
      biometricType: targetType,
      errorCode: 'auth_failed',
      errorMessage: 'A biometria apresentada não corresponde à registada para esta conta.',
    };
  }
}

function isLegacyFaceFallbackError(errorCode?: string): boolean {
  return (
    errorCode === 'keystore_error' ||
    errorCode === 'keystore_unavailable' ||
    errorCode === 'auth_error' ||
    errorCode === 'not_available'
  );
}

export async function enrollBiometric(
  email: string,
  preferredType: BiometricPromptType,
  userName?: string
): Promise<BiometricActionResult> {
  const cleanEmail = normalizeBiometricEmail(email);
  if (!cleanEmail) {
    return {
      ok: false,
      email: '',
      biometricType: preferredType,
      errorCode: 'invalid_email',
      errorMessage: 'Inicie sessão numa conta válida antes de vincular a biometria.',
    };
  }

  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.enrollBiometric === 'function') {
    const nativeCaps =
      typeof bridge.getBiometricCapabilities === 'function'
        ? parseNativeBiometricCapabilities(bridge.getBiometricCapabilities())
        : null;

    // On an older APK binary without native BIOMETRIC_WEAK Face ID (`legacyNativeFaceFallback`),
    // prefer platform WebAuthn directly for 'face' when available so Android does not crash with CryptoObject.
    if (preferredType === 'face' && nativeCaps?.legacyNativeFaceFallback && (await isPlatformWebAuthnAvailable())) {
      const webAuthnRes = await tryWebAuthnEnroll(cleanEmail, preferredType, userName);
      if (webAuthnRes?.ok) {
        return webAuthnRes;
      }
    }

    const waiter = waitForNativeBiometricResult('enroll', cleanEmail, preferredType);
    try {
      bridge.enrollBiometric(cleanEmail, preferredType);
    } catch {
      if (preferredType === 'face' && (await isPlatformWebAuthnAvailable())) {
        const webAuthnRes = await tryWebAuthnEnroll(cleanEmail, preferredType, userName);
        if (webAuthnRes) return webAuthnRes;
      }
      return {
        ok: false,
        email: cleanEmail,
        biometricType: preferredType,
        errorCode: 'bridge_error',
        errorMessage: 'Não foi possível abrir o sensor biométrico do telefone.',
      };
    }
    const res = await waiter;
    if (res.ok) {
      const existing = getBiometricBindingForEmail(cleanEmail);
      const mergedTypes = Array.from(new Set([...(existing?.types || []), preferredType]));
      upsertBiometricBinding({
        email: cleanEmail,
        userName: userName || existing?.userName,
        types: mergedTypes,
        source: 'android_native',
        enrolledAt: existing?.enrolledAt || new Date().toISOString(),
        lastUsedAt: new Date().toISOString(),
      });
      return res;
    }

    if (preferredType === 'face' && isLegacyFaceFallbackError(res.errorCode) && (await isPlatformWebAuthnAvailable())) {
      const webAuthnRes = await tryWebAuthnEnroll(cleanEmail, preferredType, userName);
      if (webAuthnRes?.ok) {
        return webAuthnRes;
      }
    }

    return res;
  }

  const webAuthnRes = await tryWebAuthnEnroll(cleanEmail, preferredType, userName);
  if (webAuthnRes) return webAuthnRes;

  return {
    ok: false,
    email: cleanEmail,
    biometricType: preferredType,
    errorCode: 'unsupported',
    errorMessage: 'Este dispositivo não tem suporte biométrico disponível.',
  };
}

export async function authenticateBiometric(
  email: string,
  preferredType?: BiometricPromptType
): Promise<BiometricActionResult> {
  const cleanEmail = normalizeBiometricEmail(email);
  const binding = getBiometricBindingForEmail(cleanEmail);
  const targetType: BiometricPromptType = preferredType || binding?.types[0] || 'platform';

  if (!cleanEmail || !binding) {
    return {
      ok: false,
      email: cleanEmail,
      biometricType: targetType,
      errorCode: 'not_linked',
      errorMessage: 'Esta conta ainda não tem biometria vinculada neste dispositivo.',
    };
  }

  if (binding.source === 'webauthn' && binding.credentialId) {
    const webAuthnRes = await tryWebAuthnAuthenticate(cleanEmail, binding, targetType);
    if (webAuthnRes) return webAuthnRes;
  }

  const bridge = getAndroidBridge();
  if (binding.source === 'android_native' && bridge && typeof bridge.authenticateBiometric === 'function') {
    const waiter = waitForNativeBiometricResult('authenticate', cleanEmail, targetType);
    try {
      bridge.authenticateBiometric(cleanEmail, targetType);
    } catch {
      return {
        ok: false,
        email: cleanEmail,
        biometricType: targetType,
        errorCode: 'bridge_error',
        errorMessage: 'Não foi possível abrir o sensor biométrico do telefone.',
      };
    }
    const res = await waiter;
    if (res.ok) {
      const mergedTypes = Array.from(new Set([...(binding.types || []), targetType]));
      upsertBiometricBinding({
        ...binding,
        types: mergedTypes,
        lastUsedAt: new Date().toISOString(),
      });
    } else if (res.errorCode === 'key_invalidated' || res.errorCode === 'key_missing') {
      removeBiometricBindingLocal(cleanEmail);
    } else if (
      targetType === 'face' &&
      isLegacyFaceFallbackError(res.errorCode) &&
      binding.credentialId
    ) {
      const webAuthnRes = await tryWebAuthnAuthenticate(cleanEmail, binding, targetType);
      if (webAuthnRes) return webAuthnRes;
    }
    return res;
  }

  if (binding.source === 'webauthn' && binding.credentialId) {
    const webAuthnRes = await tryWebAuthnAuthenticate(cleanEmail, binding, targetType);
    if (webAuthnRes) return webAuthnRes;
  }

  return {
    ok: false,
    email: cleanEmail,
    biometricType: targetType,
    errorCode: 'unsupported',
    errorMessage: 'Entre com a palavra-passe neste dispositivo.',
  };
}

export function removeBiometric(email: string, type?: BiometricPromptType): void {
  const cleanEmail = normalizeBiometricEmail(email);
  if (!cleanEmail) return;
  const existing = getBiometricBindingForEmail(cleanEmail);
  removeBiometricBindingLocal(cleanEmail, type);

  const after = getBiometricBindingForEmail(cleanEmail);
  if (!after && existing?.source === 'android_native') {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.removeBiometric === 'function') {
      try {
        bridge.removeBiometric(cleanEmail);
      } catch {
        // ignore
      }
    }
  }
}

export function triggerOpenSecurityModesModal(detail?: SecurityModesModalDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SIGRE_OPEN_SECURITY_MODES_EVENT, { detail: detail || { reason: 'profile' } }));
}
