import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  ALLOWED_NATIVE_DOWNLOAD_FILENAMES,
  isValidApkBytes,
  isValidExeBytes,
  NATIVE_APP_VERSION,
  NATIVE_FILENAMES,
  type NativePackagePlatform,
  type PackagesCatalogResponse,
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
  const releasesUrl = sanitizeConfiguredUrl(process.env.SIGRE_RELEASES_URL);
  return {
    success: true,
    version: NATIVE_APP_VERSION,
    packages: {
      apk: buildPackageEntry(
        rootDir,
        "apk",
        NATIVE_FILENAMES.apk,
        process.env.SIGRE_APK_DOWNLOAD_URL
      ),
      exe: buildPackageEntry(
        rootDir,
        "exe",
        NATIVE_FILENAMES.exe,
        process.env.SIGRE_EXE_DOWNLOAD_URL,
        NATIVE_FILENAMES.exePortable,
        process.env.SIGRE_EXE_PORTABLE_DOWNLOAD_URL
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
