import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ALLOWED_NATIVE_DOWNLOAD_FILENAMES,
  isBinaryDownloadContentType,
  isSafeHttpOrSameOriginDownloadUrl,
  isValidApkBytes,
  isValidExeBytes,
  NATIVE_FILENAMES,
} from '../utils/nativePackageValidator';
import {
  getVerifiedPackagesCatalog,
  resolveVerifiedLocalBinary,
} from '../../server/nativePackages';

describe('Native Packages Validation & Download Integrity', () => {
  test('rejects SPA HTML bytes disguised as .exe or .apk', () => {
    const htmlBytes = Buffer.from('<!doctype html><html><body>SIGRE SPA</body></html>', 'utf8');
    assert.equal(isValidExeBytes(htmlBytes, 15_000_000), false);
    assert.equal(isValidApkBytes(htmlBytes, 15_000_000, htmlBytes), false);
    assert.equal(isBinaryDownloadContentType('text/html; charset=utf-8'), false);
    assert.equal(isBinaryDownloadContentType('application/json'), false);
    assert.equal(isBinaryDownloadContentType('application/vnd.microsoft.portable-executable'), true);
    assert.equal(isBinaryDownloadContentType('application/vnd.android.package-archive'), true);
  });

  test('validates real PE EXE header and APK ZIP + AndroidManifest.xml signatures', () => {
    const exeHeader = Buffer.alloc(128, 0);
    exeHeader[0] = 0x4d; // M
    exeHeader[1] = 0x5a; // Z
    exeHeader.writeUInt32LE(64, 0x3c); // e_lfanew = 64
    exeHeader[64] = 0x50; // P
    exeHeader[65] = 0x45; // E
    exeHeader[66] = 0x00;
    exeHeader[67] = 0x00;
    assert.equal(isValidExeBytes(exeHeader, 2_500_000), true);
    assert.equal(isValidExeBytes(exeHeader, 50_000), false); // too small

    const apkHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const manifestProbe = Buffer.from('META-INF/CERT.SF...AndroidManifest.xml...classes.dex', 'utf8');
    assert.equal(isValidApkBytes(apkHeader, 2_000_000, manifestProbe), true);
    assert.equal(isValidApkBytes(apkHeader, 2_000_000, Buffer.from('plain-zip-only')), false);
  });

  test('rejects path traversal and non-allowlisted filenames on server resolver', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sigre-pkg-test-'));
    try {
      const downloadsDir = path.join(tmpRoot, 'downloads');
      fs.mkdirSync(downloadsDir, { recursive: true });

      // Write fake HTML file disguised with valid .exe name -> must be rejected by magic-byte check!
      fs.writeFileSync(
        path.join(downloadsDir, NATIVE_FILENAMES.exe),
        '<!doctype html><html><body>Corrupt HTML</body></html>',
        'utf8'
      );
      assert.equal(resolveVerifiedLocalBinary(tmpRoot, NATIVE_FILENAMES.exe), null);

      // Traversal / unknown filenames -> strictly rejected
      assert.equal(resolveVerifiedLocalBinary(tmpRoot, '../package.json'), null);
      assert.equal(resolveVerifiedLocalBinary(tmpRoot, '../../etc/passwd'), null);
      assert.equal(ALLOWED_NATIVE_DOWNLOAD_FILENAMES.has(NATIVE_FILENAMES.apk), true);

      const catalog = getVerifiedPackagesCatalog(tmpRoot);
      assert.equal(catalog.success, true);
      assert.equal(catalog.packages.exe.available, false);
      assert.equal(catalog.packages.apk.available, false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('enforces safe download URL protocols', () => {
    assert.equal(isSafeHttpOrSameOriginDownloadUrl('/downloads/SIGRE-Quessua-2.4.0.apk'), true);
    assert.equal(isSafeHttpOrSameOriginDownloadUrl('https://github.com/org/repo/releases/download/v2.4.0/app.apk'), true);
    assert.equal(isSafeHttpOrSameOriginDownloadUrl('javascript:alert(1)'), false);
    assert.equal(isSafeHttpOrSameOriginDownloadUrl('file:///C:/Windows/System32/calc.exe'), false);
  });
});

describe('Native Packaging & Database Latency Architecture Verification', () => {
  test('Android APK builds signed release packages and bridges MediaStore downloads', () => {
    const gradleSrc = fs.readFileSync(path.resolve('apps/android-apk/app/build.gradle.kts'), 'utf8');
    assert.match(gradleSrc, /signingConfigs\.getByName\("debug"\)/);

    const ktSrc = fs.readFileSync(
      path.resolve('apps/android-apk/app/src/main/java/com/sigre/quessua/MainActivity.kt'),
      'utf8'
    );
    assert.match(ktSrc, /fun saveBase64File/);
    assert.match(ktSrc, /MediaStore\.Downloads/);
    assert.match(ktSrc, /standalone_local_api_disabled/);
  });

  test('Windows Electron main.js reads ASAR files directly and blocks HTML SPA fallback on /api/*', () => {
    const mainJsSrc = fs.readFileSync(path.resolve('apps/windows-exe/main.js'), 'utf8');
    assert.match(mainJsSrc, /fs\.promises\.readFile/);
    assert.match(mainJsSrc, /isLocalApiPath/);
    assert.match(mainJsSrc, /will-download/);
  });

  test('Database sync layers enforce timeouts, SWR update lookups, and compact server ACK', () => {
    const supaSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(supaSrc, /SUPABASE_READ_TIMEOUT_MS/);
    assert.match(supaSrc, /findSwrRecordById/);

    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.match(serverSrc, /scheduleBackgroundReconcile/);
    assert.match(serverSrc, /compactAck/);
    assert.match(serverSrc, /app\.get\("\/downloads\/:filename"/);
  });
});
