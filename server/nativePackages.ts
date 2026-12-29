import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  ALLOWED_NATIVE_DOWNLOAD_FILENAMES,
  isBinaryDownloadContentType,
  isValidApkBytes,
  isValidExeBytes,
  NATIVE_APP_VERSION,
  NATIVE_FILENAMES,
  type NativePackagePlatform,
  type PackagesCatalogResponse,
  type RemoteVerificationResult,
  type VerifiedNativePackageInfo,
} from "../src/utils/nativePackageValidator";

interface DiscoveredBinary {
  filePath: string;
  filename: string;
  sizeBytes: number;
  sha256: string;
  updatedAt: string;
}

function getSearchDirectories(rootDir: string): string[] {
  return [
    path.resolve(rootDir, "public", "downloads"),
    path.resolve(rootDir, "downloads"),
    path.resolve(rootDir, "apps", "android-apk", "app", "build", "outputs", "apk", "release"),
    path.resolve(rootDir, "apps", "windows-exe", "dist"),
  ];
}

function readBinaryHeaderAndValidate(filePath: string, filename: string): { valid: boolean; sizeBytes: number } {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) return { valid: false, sizeBytes: 0 };

  const sizeBytes = stat.size;
  const fd = fs.openSync(filePath, "r");
  try {
    const headerLen = Math.min(4096, sizeBytes);
    const headerBuf = Buffer.alloc(headerLen);
    fs.readSync(fd, headerBuf, 0, headerLen, 0);

    if (filename.toLowerCase().endsWith(".exe")) {
      return { valid: isValidExeBytes(headerBuf, sizeBytes), sizeBytes };
    }

    if (filename.toLowerCase().endsWith(".apk")) {
      // Inspect tail (central directory) or full file for AndroidManifest.xml
      const tailLen = Math.min(262_144, sizeBytes);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, Math.max(0, sizeBytes - tailLen));
      const combinedProbe = Buffer.concat([headerBuf, tailBuf]);
      return { valid: isValidApkBytes(headerBuf, sizeBytes, combinedProbe), sizeBytes };
    }

    return { valid: false, sizeBytes };
  } finally {
    fs.closeSync(fd);
  }
}

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  try {
    const chunk = Buffer.alloc(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

export function resolveVerifiedLocalBinary(rootDir: string, requestedFilename: string): DiscoveredBinary | null {
  const cleanName = path.basename(String(requestedFilename || "").trim());
  if (!ALLOWED_NATIVE_DOWNLOAD_FILENAMES.has(cleanName)) {
    return null;
  }

  for (const baseDir of getSearchDirectories(rootDir)) {
    const candidate = path.resolve(baseDir, cleanName);
    if (!candidate.startsWith(baseDir + path.sep)) {
      continue;
    }
    try {
      if (!fs.existsSync(candidate)) continue;
      const { valid, sizeBytes } = readBinaryHeaderAndValidate(candidate, cleanName);
      if (!valid) continue;

      const stat = fs.statSync(candidate);
      return {
        filePath: candidate,
        filename: cleanName,
        sizeBytes,
        sha256: computeFileSha256(candidate),
        updatedAt: stat.mtime.toISOString(),
      };
    } catch {
      continue;
    }
  }

  return null;
}

export function saveVerifiedUploadedBinary(
  rootDir: string,
  requestedFilename: string,
  rawBytes: Buffer
):
  | {
      ok: true;
      filename: string;
      platform: NativePackagePlatform;
      sizeBytes: number;
      sha256: string;
      updatedAt: string;
      downloadUrl: string;
    }
  | { ok: false; error: string } {
  const cleanName = path.basename(String(requestedFilename || "").trim());
  if (!ALLOWED_NATIVE_DOWNLOAD_FILENAMES.has(cleanName)) {
    return {
      ok: false,
      error: `Nome de ficheiro não permitido. Esperado: ${Array.from(ALLOWED_NATIVE_DOWNLOAD_FILENAMES).join(", ")}.`,
    };
  }

  if (!Buffer.isBuffer(rawBytes) || rawBytes.length === 0) {
    return { ok: false, error: "O ficheiro enviado está vazio." };
  }

  const lower = cleanName.toLowerCase();
  const isExe = lower.endsWith(".exe");
  const isApk = lower.endsWith(".apk");
  const platform: NativePackagePlatform = isExe ? "exe" : "apk";

  if (isExe && !isValidExeBytes(rawBytes, rawBytes.length)) {
    return {
      ok: false,
      error: "Binário Windows inválido: assinatura MZ/PE ou tamanho mínimo (1 MB) não verificados.",
    };
  }

  if (isApk && !isValidApkBytes(rawBytes, rawBytes.length, rawBytes)) {
    return {
      ok: false,
      error: "Pacote Android inválido: assinatura APK (ZIP + AndroidManifest.xml) ou tamanho mínimo (40 KB) não verificados.",
    };
  }

  const downloadsDir = path.resolve(rootDir, "downloads");
  fs.mkdirSync(downloadsDir, { recursive: true });
  const destPath = path.resolve(downloadsDir, cleanName);
  if (!destPath.startsWith(downloadsDir + path.sep)) {
    return { ok: false, error: "Caminho de destino inválido." };
  }

  const tmpPath = path.resolve(downloadsDir, `.tmp-${process.pid}-${Date.now()}-${cleanName}`);
  try {
    fs.writeFileSync(tmpPath, rawBytes);
    fs.renameSync(tmpPath, destPath);
  } catch (err: any) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    return { ok: false, error: err?.message || "Falha ao gravar o instalador no servidor." };
  }

  const stat = fs.statSync(destPath);
  return {
    ok: true,
    filename: cleanName,
    platform,
    sizeBytes: stat.size,
    sha256: computeFileSha256(destPath),
    updatedAt: stat.mtime.toISOString(),
    downloadUrl: `/downloads/${encodeURIComponent(cleanName)}`,
  };
}

function sanitizeConfiguredUrl(raw?: string): string | null {
  const clean = String(raw || "").trim();
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === "https:" || (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))) {
      return parsed.toString();
    }
  } catch {}
  return null;
}

function buildPackageEntry(
  rootDir: string,
  platform: NativePackagePlatform,
  primaryFilename: string,
  configuredEnvUrl?: string,
  portableFilename?: string,
  configuredPortableEnvUrl?: string
): VerifiedNativePackageInfo {
  const localPrimary = resolveVerifiedLocalBinary(rootDir, primaryFilename);
  const envUrl = sanitizeConfiguredUrl(configuredEnvUrl);

  const localPortable = portableFilename ? resolveVerifiedLocalBinary(rootDir, portableFilename) : null;
  const portableEnvUrl = sanitizeConfiguredUrl(configuredPortableEnvUrl);

  if (localPrimary) {
    return {
      platform,
      filename: localPrimary.filename,
      version: NATIVE_APP_VERSION,
      available: true,
      source: "local-server",
      downloadUrl: `/downloads/${encodeURIComponent(localPrimary.filename)}`,
      ...(portableFilename
        ? {
            portableFilename,
            portableDownloadUrl: localPortable
              ? `/downloads/${encodeURIComponent(localPortable.filename)}`
              : portableEnvUrl,
          }
        : {}),
      sizeBytes: localPrimary.sizeBytes,
      sha256: localPrimary.sha256,
      updatedAt: localPrimary.updatedAt,
    };
  }

  if (envUrl) {
    return {
      platform,
      filename: primaryFilename,
      version: NATIVE_APP_VERSION,
      available: true,
      source: "configured-release",
      downloadUrl: envUrl,
      ...(portableFilename
        ? {
            portableFilename,
            portableDownloadUrl: localPortable
              ? `/downloads/${encodeURIComponent(localPortable.filename)}`
              : portableEnvUrl,
          }
        : {}),
      sizeBytes: null,
      sha256: null,
      updatedAt: null,
    };
  }

  return {
    platform,
    filename: primaryFilename,
    version: NATIVE_APP_VERSION,
    available: false,
    source: "unbuilt",
    downloadUrl: null,
    ...(portableFilename
      ? {
          portableFilename,
          portableDownloadUrl: localPortable
            ? `/downloads/${encodeURIComponent(localPortable.filename)}`
            : portableEnvUrl,
        }
      : {}),
    sizeBytes: null,
    sha256: null,
    updatedAt: null,
  };
}

export function getVerifiedPackagesCatalog(rootDir: string): PackagesCatalogResponse {
  const releasesUrl = sanitizeConfiguredUrl(
    process.env.SIGRE_RELEASES_URL || process.env.VITE_RELEASES_URL
  );
  return {
    success: true,
    version: NATIVE_APP_VERSION,
    packages: {
      apk: buildPackageEntry(
        rootDir,
        "apk",
        NATIVE_FILENAMES.apk,
        process.env.SIGRE_APK_DOWNLOAD_URL || process.env.VITE_APK_DOWNLOAD_URL
      ),
      exe: buildPackageEntry(
        rootDir,
        "exe",
        NATIVE_FILENAMES.exe,
        process.env.SIGRE_EXE_DOWNLOAD_URL || process.env.VITE_EXE_DOWNLOAD_URL,
        NATIVE_FILENAMES.exePortable,
        process.env.SIGRE_EXE_PORTABLE_DOWNLOAD_URL || process.env.VITE_EXE_PORTABLE_DOWNLOAD_URL
      ),
    },
    releasesUrl,
  };
}

export function getBinaryMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".apk")) return "application/vnd.android.package-archive";
  if (lower.endsWith(".exe")) return "application/vnd.microsoft.portable-executable";
  return "application/octet-stream";
}

function isDisallowedInternalHost(hostname: string): boolean {
  const h = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) {
    return true;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const parts = h.split(".").map((n) => parseInt(n, 10));
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  }
  return false;
}

export async function verifyExternalPackageBinary(
  rawUrl: string,
  platform: NativePackagePlatform
): Promise<RemoteVerificationResult> {
  const cleanUrl = sanitizeConfiguredUrl(rawUrl);
  if (!cleanUrl) {
    return { ok: false, reason: "invalid_url" };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  if (parsed.protocol !== "https:" || isDisallowedInternalHost(parsed.hostname)) {
    return { ok: false, reason: "invalid_url" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(parsed.toString(), {
      method: "GET",
      headers: {
        Range: "bytes=0-4095",
        "User-Agent": "SIGRE-Package-Verifier/2.4",
      },
      redirect: "follow",
      signal: controller.signal,
    });

    const contentType = response.headers.get("content-type") || "";
    if (!isBinaryDownloadContentType(contentType)) {
      return { ok: false, reason: "html_response", contentType };
    }
    if (!response.ok && response.status !== 206) {
      return { ok: false, reason: "not_found", contentType };
    }

    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let readBytes = 0;
    if (reader) {
      while (readBytes < 4096) {
        const { value, done } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        readBytes += value.byteLength;
      }
      try {
        await reader.cancel();
      } catch {}
    } else {
      const ab = await response.arrayBuffer();
      chunks.push(new Uint8Array(ab.slice(0, 4096)));
      readBytes = chunks[0].byteLength;
    }

    const merged = new Uint8Array(Math.min(4096, readBytes));
    let offset = 0;
    for (const c of chunks) {
      const copyLen = Math.min(c.byteLength, merged.byteLength - offset);
      if (copyLen <= 0) break;
      merged.set(c.subarray(0, copyLen), offset);
      offset += copyLen;
    }

    const contentRange = response.headers.get("content-range") || "";
    const totalMatch = contentRange.match(/\/(\d+)$/);
    const lenHeader = response.headers.get("content-length");
    const totalSize = totalMatch
      ? Number(totalMatch[1])
      : lenHeader
      ? Number(lenHeader)
      : merged.byteLength;

    const valid =
      platform === "exe"
        ? isValidExeBytes(merged, totalSize)
        : isValidApkBytes(merged, totalSize);

    if (!valid) {
      return { ok: false, reason: "invalid_binary", contentType, sizeBytes: totalSize };
    }
    return { ok: true, contentType, sizeBytes: totalSize };
  } catch {
    return { ok: false, reason: "network_error" };
  } finally {
    clearTimeout(timer);
  }
}



