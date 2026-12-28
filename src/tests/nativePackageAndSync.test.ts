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
  buildNativeSourceKitZip,
  getVerifiedPackagesCatalog,
  resolveVerifiedLocalBinary,
  saveVerifiedUploadedBinary,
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

  test('saveVerifiedUploadedBinary rejects 9KB HTML and accepts verified APK/EXE into catalog', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sigre-upload-test-'));
    try {
      const htmlStub = Buffer.from('<!doctype html><html><body>9KB SPA Fallback</body></html>'.repeat(180), 'utf8');
      const rejected = saveVerifiedUploadedBinary(tmpRoot, NATIVE_FILENAMES.apk, htmlStub);
      assert.equal(rejected.ok, false);

      const validApk = Buffer.alloc(600_000, 0);
      validApk[0] = 0x50;
      validApk[1] = 0x4b;
      validApk[2] = 0x03;
      validApk[3] = 0x04;
      Buffer.from('AndroidManifest.xml').copy(validApk, 128);

      const savedApk = saveVerifiedUploadedBinary(tmpRoot, NATIVE_FILENAMES.apk, validApk);
      assert.equal(savedApk.ok, true);

      const catalog = getVerifiedPackagesCatalog(tmpRoot);
      assert.equal(catalog.packages.apk.available, true);
      assert.equal(catalog.packages.apk.source, 'local-server');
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
  test('AdminAplicativosPage allows direct password-free downloads and CORS asset headers on Android', () => {
    const pageSrc = fs.readFileSync(path.resolve('src/components/pages/admin/AdminAplicativosPage.tsx'), 'utf8');
    assert.equal(pageSrc.includes('4116'), false);
    assert.equal(pageSrc.includes('sigre-apps-pin-sheet'), false);
    assert.match(pageSrc, /executeVerifiedDownload/);

    const gradleSrc = fs.readFileSync(path.resolve('apps/android-apk/app/build.gradle.kts'), 'utf8');
    assert.match(gradleSrc, /signingConfigs\.getByName\("debug"\)/);

    const ktSrc = fs.readFileSync(
      path.resolve('apps/android-apk/app/src/main/java/com/sigre/quessua/MainActivity.kt'),
      'utf8'
    );
    assert.match(ktSrc, /fun saveBase64File/);
    assert.match(ktSrc, /MediaStore\.Downloads/);
    assert.match(ktSrc, /standalone_local_api_disabled/);
    assert.match(ktSrc, /Access-Control-Allow-Origin/);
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
    assert.match(serverSrc, /app\.post\(\s*"\/api\/apps\/upload"/);
    assert.match(serverSrc, /app\.get\("\/api\/apps\/kit\/:platform"/);
  });

  test('buildNativeSourceKitZip produces valid PKZIP archives with embedded web bundles and native sources', () => {
    const androidKit = buildNativeSourceKitZip(process.cwd(), 'android');
    assert.ok(androidKit, 'Android native kit should be generated');
    assert.equal(androidKit.buffer[0], 0x50);
    assert.equal(androidKit.buffer[1], 0x4b);
    assert.equal(androidKit.buffer[2], 0x03);
    assert.equal(androidKit.buffer[3], 0x04);
    assert.ok(androidKit.fileCount > 5);
    assert.equal(androidKit.buffer.includes(Buffer.from('MainActivity.kt', 'utf8')), true);
    assert.equal(androidKit.buffer.includes(Buffer.from('INSTRUCOES_COMPILACAO.txt', 'utf8')), true);

    const windowsKit = buildNativeSourceKitZip(process.cwd(), 'windows');
    assert.ok(windowsKit, 'Windows native kit should be generated');
    assert.equal(windowsKit.buffer[0], 0x50);
    assert.equal(windowsKit.buffer[1], 0x4b);
    assert.equal(windowsKit.buffer[2], 0x03);
    assert.equal(windowsKit.buffer[3], 0x04);
    assert.ok(windowsKit.fileCount > 5);
    assert.equal(windowsKit.buffer.includes(Buffer.from('main.js', 'utf8')), true);
    assert.equal(windowsKit.buffer.includes(Buffer.from('preload.js', 'utf8')), true);
  });

  test('Native bridges inject __SIGRE_NATIVE__ and Aplicativos page suppresses stale HTML error text', () => {
    const ktSrc = fs.readFileSync(
      path.resolve('apps/android-apk/app/src/main/java/com/sigre/quessua/MainActivity.kt'),
      'utf8'
    );
    assert.match(ktSrc, /SigreNative/);
    assert.match(ktSrc, /__SIGRE_NATIVE__/);

    const preloadSrc = fs.readFileSync(path.resolve('apps/windows-exe/preload.js'), 'utf8');
    assert.match(preloadSrc, /__SIGRE_NATIVE__/);
    assert.match(preloadSrc, /saveBase64File/);

    const syncSrc = fs.readFileSync(path.resolve('scripts/sync-native-apps.mjs'), 'utf8');
    assert.match(syncSrc, /__SIGRE_NATIVE__/);

    const pageSrc = fs.readFileSync(
      path.resolve('src/components/pages/admin/AdminAplicativosPage.tsx'),
      'utf8'
    );
    assert.equal(pageSrc.includes('O endereço devolveu uma página HTML'), false);
    assert.equal(pageSrc.includes('/api/apps/kit/'), false);
    assert.equal(pageSrc.includes('Descarregar Kit'), false);

    const switcherSrc = fs.readFileSync(
      path.resolve('src/components/common/PreviewEnvironmentSwitcher.tsx'),
      'utf8'
    );
    assert.match(switcherSrc, /isRealNativeRuntime/);

    const androidJavaSrc = fs.readFileSync(
      path.resolve('apps/android-apk/direct-build/src/com/sigre/quessua/MainActivity.java'),
      'utf8'
    );
    assert.match(androidJavaSrc, /sigredmedoquessua\.com/);
    assert.match(androidJavaSrc, /platform=apk/);
    assert.match(androidJavaSrc, /openExternalUrl/);
    assert.match(androidJavaSrc, /onCreateWindow/);

    const winGoSrc = fs.readFileSync(path.resolve('apps/windows-go/main.go'), 'utf8');
    assert.match(winGoSrc, /https:\/\/sigredmedoquessua\.com\/\?platform=exe/);
    assert.match(winGoSrc, /Uninstall\\SigreQuessua/);
    assert.match(winGoSrc, /createWindowsShortcuts/);
    assert.match(winGoSrc, /ShellExecuteW/);
  });

  test('Compiled Android APK and Windows EXE binaries in downloads/ and public/downloads/ pass verification', () => {
    const catalog = getVerifiedPackagesCatalog(process.cwd());
    assert.equal(catalog.success, true);
    assert.equal(catalog.packages.apk.available, true);
    assert.equal(catalog.packages.apk.source, 'local-server');
    assert.equal(catalog.packages.apk.downloadUrl, `/downloads/${NATIVE_FILENAMES.apk}`);
    assert.ok((catalog.packages.apk.sizeBytes || 0) >= 40_000);

    assert.equal(catalog.packages.exe.available, true);
    assert.equal(catalog.packages.exe.source, 'local-server');
    assert.equal(catalog.packages.exe.downloadUrl, `/downloads/${NATIVE_FILENAMES.exe}`);
    assert.ok((catalog.packages.exe.sizeBytes || 0) >= 3_000_000);

    assert.equal(fs.existsSync(path.resolve('public/downloads', NATIVE_FILENAMES.apk)), true);
    assert.equal(fs.existsSync(path.resolve('public/downloads', NATIVE_FILENAMES.exe)), true);
  });
});


