export const NATIVE_APP_VERSION = '2.4.0';

export const NATIVE_FILENAMES = {
  apk: `SIGRE-Quessua-${NATIVE_APP_VERSION}.apk`,
  exe: `SIGRE-Quessua-Setup-${NATIVE_APP_VERSION}.exe`,
  exePortable: `SIGRE-Quessua-Portable-${NATIVE_APP_VERSION}.exe`,
} as const;

export const ALLOWED_NATIVE_DOWNLOAD_FILENAMES = new Set<string>([
  NATIVE_FILENAMES.apk,
  NATIVE_FILENAMES.exe,
  NATIVE_FILENAMES.exePortable,
]);

export type NativePackagePlatform = 'apk' | 'exe';

export interface VerifiedNativePackageInfo {
  platform: NativePackagePlatform;
  filename: string;
  version: string;
  available: boolean;
  source: 'local-server' | 'configured-release' | 'unbuilt';
  downloadUrl: string | null;
  portableFilename?: string;
  portableDownloadUrl?: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  updatedAt: string | null;
}

export interface PackagesCatalogResponse {
  success: boolean;
  version: string;
  packages: {
    apk: VerifiedNativePackageInfo;
    exe: VerifiedNativePackageInfo;
  };
  releasesUrl: string | null;
}

function startsWithHtmlMarker(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length === 0) return false;
  let offset = 0;
  while (offset < bytes.length && offset < 32 && (bytes[offset] === 0x20 || bytes[offset] === 0x09 || bytes[offset] === 0x0a || bytes[offset] === 0x0d)) {
    offset++;
  }
  const head = Array.from(bytes.slice(offset, offset + 16))
    .map((b) => String.fromCharCode(b))
    .join('')
    .toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<?xml');
}

export function isValidExeBytes(bytes: Uint8Array, totalSize = bytes.length): boolean {
  if (!bytes || bytes.length < 2) return false;
  if (startsWithHtmlMarker(bytes)) return false;
  // Minimum realistic Electron NSIS/Portable Windows executable size: 1 MB
  if (totalSize < 1_000_000) return false;
  // DOS MZ header
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) return false;

  // Verify PE\0\0 signature when header slice covers e_lfanew
  if (bytes.length >= 64) {
    const peOffset =
      bytes[0x3c] |
      (bytes[0x3d] << 8) |
      (bytes[0x3e] << 16) |
      (bytes[0x3f] << 24);
    if (peOffset > 0 && peOffset + 4 <= bytes.length) {
      return (
        bytes[peOffset] === 0x50 &&
        bytes[peOffset + 1] === 0x45 &&
        bytes[peOffset + 2] === 0x00 &&
        bytes[peOffset + 3] === 0x00
      );
    }
  }
  return true;
}

export function isValidApkBytes(
  bytes: Uint8Array,
  totalSize = bytes.length,
  manifestProbeBytes?: Uint8Array
): boolean {
  if (!bytes || bytes.length < 4) return false;
  if (startsWithHtmlMarker(bytes)) return false;
  // Minimum realistic Android WebView APK bundle size: 500 KB
  if (totalSize < 500_000) return false;
  // ZIP local file header PK\x03\x04
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    return false;
  }

  if (manifestProbeBytes && manifestProbeBytes.length > 0) {
    const needle = 'AndroidManifest.xml';
    const text = Array.from(manifestProbeBytes, (b) => String.fromCharCode(b)).join('');
    if (!text.includes(needle)) {
      return false;
    }
  }
  return true;
}

export function isBinaryDownloadContentType(contentType: string): boolean {
  const ct = String(contentType || '').toLowerCase().trim();
  if (!ct) return true;
  if (ct.includes('text/html') || ct.includes('application/xhtml') || ct.includes('application/json') || ct.includes('text/plain')) {
    return false;
  }
  return true;
}

export interface RemoteVerificationResult {
  ok: boolean;
  reason?: 'html_response' | 'not_found' | 'invalid_binary' | 'network_error' | 'invalid_url';
  sizeBytes?: number;
  contentType?: string;
}

export function isSafeHttpOrSameOriginDownloadUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/downloads/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
  } catch {
    return false;
  }
}

export async function verifyRemotePackageBeforeDownload(
  url: string,
  platform: NativePackagePlatform
): Promise<RemoteVerificationResult> {
  if (!isSafeHttpOrSameOriginDownloadUrl(url)) {
    return { ok: false, reason: 'invalid_url' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    // Prefer small Range GET on same-origin or CORS-enabled hosts so magic bytes are verified directly
    const isSameOrigin = url.startsWith('/');
    if (isSameOrigin) {
      const rangeRes = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-1023' },
        cache: 'no-store',
        signal: controller.signal,
      });

      const contentType = rangeRes.headers.get('content-type') || '';
      if (!isBinaryDownloadContentType(contentType)) {
        return { ok: false, reason: 'html_response', contentType };
      }
      if (!rangeRes.ok && rangeRes.status !== 206) {
        return { ok: false, reason: 'not_found', contentType };
      }

      const buf = new Uint8Array(await rangeRes.arrayBuffer());
      const contentRange = rangeRes.headers.get('content-range') || '';
      const totalMatch = contentRange.match(/\/(\d+)$/);
      const lenHeader = rangeRes.headers.get('content-length');
      const totalSize = totalMatch ? Number(totalMatch[1]) : lenHeader ? Number(lenHeader) : buf.length;

      const magicValid =
        platform === 'exe'
          ? isValidExeBytes(buf, totalSize)
          : isValidApkBytes(buf, totalSize);

      if (!magicValid) {
        return { ok: false, reason: 'invalid_binary', contentType, sizeBytes: totalSize };
      }
      return { ok: true, contentType, sizeBytes: totalSize };
    }

    // External mirror (e.g. GitHub Releases or CDN) — verify via HEAD without CORS body failure blocking legitimate redirects
    const headRes = await fetch(url, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
    });
    const ct = headRes.headers.get('content-type') || '';
    if (!isBinaryDownloadContentType(ct)) {
      return { ok: false, reason: 'html_response', contentType: ct };
    }
    if (!headRes.ok) {
      return { ok: false, reason: 'not_found', contentType: ct };
    }
    const size = Number(headRes.headers.get('content-length') || '0') || undefined;
    return { ok: true, contentType: ct, sizeBytes: size };
  } catch {
    // External GitHub Releases redirects often disallow browser CORS preflight/HEAD; allow external HTTPS URL if formatted safely
    if (!url.startsWith('/')) {
      return { ok: true };
    }
    return { ok: false, reason: 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}
