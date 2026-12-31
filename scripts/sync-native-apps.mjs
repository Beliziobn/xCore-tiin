import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');
const ANDROID_WWW_DIR = path.join(ROOT, 'apps', 'android-apk', 'app', 'src', 'main', 'assets', 'www');
const WINDOWS_APP_DIR = path.join(ROOT, 'apps', 'windows-exe', 'app');
const WINDOWS_GO_APP_DIR = path.join(ROOT, 'apps', 'windows-go', 'app');
const MATERIAL_FONT_SRC = path.join(
  ROOT,
  'node_modules',
  'material-symbols',
  'material-symbols-rounded.woff2'
);

const EXCLUDED_FILES = new Set(['server.cjs', 'server.cjs.map']);
const EXCLUDED_TOP_DIRS = new Set(['downloads']);
const DEBUG_ATTACHMENT_PREFIXES = ['Screenshot_', 'kworthmi-', 'Paste_'];

function loadDotEnvIfPresent() {
  for (const envName of ['.env', '.env.local', '.env.production']) {
    const envPath = path.join(ROOT, envName);
    if (!fs.existsSync(envPath)) continue;
    try {
      const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined && val) {
          process.env[key] = val;
        }
      }
    } catch {}
  }
}

loadDotEnvIfPresent();

function ensureBuildExists() {
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexHtml)) {
    throw new Error('dist/index.html não encontrado. Execute "npm run build" primeiro.');
  }
}

function resolvePublicSupabaseConfig() {
  const url = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const rawKey = String(process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const firebaseJwtAuth =
    String(process.env.VITE_SUPABASE_FIREBASE_AUTH || '').trim().toLowerCase() === 'true';

  let safeKey = '';
  if (rawKey && rawKey !== serviceKey) {
    let isServiceRole = false;
    try {
      const parts = rawKey.split('.');
      if (parts.length >= 2) {
        const decoded = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf-8'));
        if (String(decoded?.role || '').toLowerCase() === 'service_role') {
          isServiceRole = true;
        }
      }
    } catch {}
    if (!isServiceRole) safeKey = rawKey;
  }

  const validUrl = /^https:\/\/[a-z0-9.-]+/i.test(url) ? url : '';
  return {
    supabaseUrl: validUrl,
    supabaseAnonKey: safeKey,
    firebaseJwtAuth,
  };
}

function computeDistBuildId(appVersion) {
  const hash = crypto.createHash('sha256');
  try {
    const idx = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf-8');
    hash.update(idx);
    const assetsDir = path.join(DIST_DIR, 'assets');
    if (fs.existsSync(assetsDir)) {
      const files = fs.readdirSync(assetsDir).sort();
      hash.update(files.join('|'));
    }
  } catch {}
  const short = hash.digest('hex').slice(0, 12);
  return `${appVersion}-${short}`;
}

function writeVersionManifests(appVersion, buildId, builtAt, supabaseCfg) {
  const payload = {
    ok: true,
    version: appVersion,
    buildId,
    builtAt,
    liveOrigin: 'https://sigredmedoquessua.com',
    ...(supabaseCfg.supabaseUrl && supabaseCfg.supabaseAnonKey
      ? {
          supabaseUrl: supabaseCfg.supabaseUrl,
          supabaseAnonKey: supabaseCfg.supabaseAnonKey,
          supabaseFirebaseAuth: supabaseCfg.firebaseJwtAuth,
        }
      : {}),
  };

  const json = `${JSON.stringify(payload, null, 2)}\n`;
  fs.writeFileSync(path.join(DIST_DIR, 'version.json'), json, 'utf-8');
  if (fs.existsSync(PUBLIC_DIR)) {
    fs.writeFileSync(path.join(PUBLIC_DIR, 'version.json'), json, 'utf-8');
  }
}

function isExcludedBundleEntry(entry, srcDir) {
  if (EXCLUDED_FILES.has(entry.name)) return true;
  if (entry.name.endsWith('.map')) return true;
  if (entry.isDirectory() && srcDir === DIST_DIR && EXCLUDED_TOP_DIRS.has(entry.name)) return true;
  if (
    entry.isFile() &&
    srcDir.endsWith(path.join('assets', 'aistudio')) &&
    DEBUG_ATTACHMENT_PREFIXES.some((p) => entry.name.startsWith(p))
  ) {
    return true;
  }
  return false;
}

function copyDirectoryClean(srcDir, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (isExcludedBundleEntry(entry, srcDir)) continue;

    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copyDirectoryClean(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copyOfflineIconFont(targetDir) {
  if (!fs.existsSync(MATERIAL_FONT_SRC)) {
    console.warn('[native:sync] Aviso: material-symbols-rounded.woff2 não encontrado.');
    return false;
  }
  const fontsDir = path.join(targetDir, 'assets', 'fonts');
  fs.mkdirSync(fontsDir, { recursive: true });
  fs.copyFileSync(MATERIAL_FONT_SRC, path.join(fontsDir, 'material-symbols-rounded.woff2'));
  return true;
}

function readAppVersion() {
  try {
    const pkgPath = path.join(ROOT, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    const raw = String(pkg.version || '').trim();
    return raw && raw !== '0.0.0' ? raw : '2.4.0';
  } catch {
    return '2.4.0';
  }
}

function patchStandaloneIndexHtml(targetDir, platformType, hasLocalFont, appVersion, buildId, builtAt, supabaseCfg) {
  const indexPath = path.join(targetDir, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf-8');

  // Remove web-only PWA manifest link so the bundled app stays 100% standalone
  html = html.replace(/\s*<link\s+rel="manifest"[^>]*>\s*/gi, '\n');

  // Remove remote chunk-reload guard that appends ?_v=... (not needed for bundled local assets)
  html = html.replace(
    /\s*<!-- Recuperação Precoce de ChunkLoadError[\s\S]*?<\/script>\s*/i,
    '\n'
  );

  // Remove external Google Fonts stylesheet links so standalone boot never blocks or fails offline
  html = html.replace(
    /\s*<link\s+rel="preconnect"\s+href="https:\/\/fonts\.(?:googleapis|gstatic)\.com"[^>]*>\s*/gi,
    '\n'
  );
  html = html.replace(
    /\s*<link\s+href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]*"[^>]*>\s*/gi,
    '\n'
  );

  const configuredApiOrigin = String(process.env.VITE_API_ORIGIN || '').trim().replace(/\/+$/, '');
  const buildInfo = {
    platform: platformType,
    version: appVersion,
    buildId,
    builtAt,
    liveOrigin: 'https://sigredmedoquessua.com',
    standalone: true,
    hasApiOrigin: Boolean(configuredApiOrigin),
    hasSupabase: Boolean(supabaseCfg.supabaseUrl && supabaseCfg.supabaseAnonKey),
  };

  // Inject synchronous native shell marker, pre-embedded API origin / Supabase runtime config, & Android export bridge
  const nativeTarget = platformType === 'apk' ? 'android' : 'windows';
  const injectedHead = [
    `    <script>`,
    `      window.__SIGRE_NATIVE__ = ${JSON.stringify(nativeTarget)};`,
    `      window.__SIGRE_STANDALONE_PLATFORM__ = ${JSON.stringify(platformType)};`,
    `      window.__SIGRE_NATIVE_BUILD_INFO__ = ${JSON.stringify(buildInfo)};`,
    ...(configuredApiOrigin ? [`      window.__SIGRE_API_ORIGIN__ = ${JSON.stringify(configuredApiOrigin)};`] : []),
    ...(supabaseCfg.supabaseUrl && supabaseCfg.supabaseAnonKey
      ? [
          `      window.__SIGRE_SUPABASE_URL__ = ${JSON.stringify(supabaseCfg.supabaseUrl)};`,
          `      window.__SIGRE_SUPABASE_ANON_KEY__ = ${JSON.stringify(supabaseCfg.supabaseAnonKey)};`,
          `      window.__SIGRE_SUPABASE_FIREBASE_AUTH__ = ${JSON.stringify(Boolean(supabaseCfg.firebaseJwtAuth))};`,
        ]
      : []),
    `      try {`,
    `        sessionStorage.setItem('sigre_native_app_mode', '1');`,
    `        sessionStorage.setItem('sigre_platform_type', ${JSON.stringify(platformType)});`,
    `      } catch (e) {}`,
  ];

  if (platformType === 'apk') {
    injectedHead.push(
      `      (function () {`,
      `        function forwardBlobOrDataToAndroid(href, fileName) {`,
      `          var bridge = window.AndroidInterface;`,
      `          if (!bridge || typeof bridge.saveBase64File !== 'function') return false;`,
      `          if (!href) return false;`,
      `          if (href.indexOf('data:') === 0) {`,
      `            var comma = href.indexOf(',');`,
      `            var meta = comma > 0 ? href.slice(5, comma) : '';`,
      `            var mime = (meta.split(';')[0] || 'application/octet-stream').trim();`,
      `            var b64 = comma >= 0 ? href.slice(comma + 1) : '';`,
      `            try { bridge.saveBase64File(b64, fileName || ('sigre-' + Date.now()), mime); return true; } catch (e) { return false; }`,
      `          }`,
      `          if (href.indexOf('blob:') === 0) {`,
      `            fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {`,
      `              var reader = new FileReader();`,
      `              reader.onloadend = function () {`,
      `                var result = String(reader.result || '');`,
      `                var idx = result.indexOf(',');`,
      `                var b64 = idx >= 0 ? result.slice(idx + 1) : result;`,
      `                try { bridge.saveBase64File(b64, fileName || ('sigre-' + Date.now()), blob.type || 'application/octet-stream'); } catch (e) {}`,
      `              };`,
      `              reader.readAsDataURL(blob);`,
      `            }).catch(function () {});`,
      `            return true;`,
      `          }`,
      `          return false;`,
      `        }`,
      `        var origClick = HTMLAnchorElement.prototype.click;`,
      `        HTMLAnchorElement.prototype.click = function () {`,
      `          try {`,
      `            var href = this.getAttribute('href') || this.href || '';`,
      `            var dlName = this.getAttribute('download') || this.download || '';`,
      `            if ((this.hasAttribute('download') || href.indexOf('blob:') === 0 || href.indexOf('data:') === 0) && forwardBlobOrDataToAndroid(href, dlName)) {`,
      `              return;`,
      `            }`,
      `          } catch (e) {}`,
      `          return origClick.apply(this, arguments);`,
      `        };`,
      `        document.addEventListener('click', function (ev) {`,
      `          var el = ev.target && ev.target.closest ? ev.target.closest('a[download], a[href^="blob:"], a[href^="data:"]') : null;`,
      `          if (!el) return;`,
      `          var href = el.getAttribute('href') || el.href || '';`,
      `          var dlName = el.getAttribute('download') || el.download || '';`,
      `          if (forwardBlobOrDataToAndroid(href, dlName)) {`,
      `            ev.preventDefault();`,
      `          }`,
      `        }, true);`,
      `      })();`
    );
  }

  injectedHead.push(`    </script>`);

  if (hasLocalFont) {
    injectedHead.push(
      `    <style>`,
      `      @font-face {`,
      `        font-family: 'Material Symbols Rounded';`,
      `        font-style: normal;`,
      `        font-weight: 100 700;`,
      `        font-display: block;`,
      `        src: url('/assets/fonts/material-symbols-rounded.woff2') format('woff2');`,
      `      }`,
      `      body {`,
      `        font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;`,
      `      }`,
      `    </style>`
    );
  }

  html = html.replace('</head>', `${injectedHead.join('\n')}\n  </head>`);
  fs.writeFileSync(indexPath, html, 'utf-8');
}

function getDirStats(dir) {
  let files = 0;
  let bytes = 0;
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        files += 1;
        bytes += fs.statSync(full).size;
      }
    }
  };
  walk(dir);
  return { files, mb: (bytes / (1024 * 1024)).toFixed(2) };
}

ensureBuildExists();
const appVersion = readAppVersion();
const builtAt = new Date().toISOString();
const buildId = computeDistBuildId(appVersion);
const supabaseCfg = resolvePublicSupabaseConfig();

// Emit live OTA manifests for web + Cloudflare + Express + native checks
writeVersionManifests(appVersion, buildId, builtAt, supabaseCfg);

// 1. Android APK standalone bundle
copyDirectoryClean(DIST_DIR, ANDROID_WWW_DIR);
const androidFont = copyOfflineIconFont(ANDROID_WWW_DIR);
patchStandaloneIndexHtml(ANDROID_WWW_DIR, 'apk', androidFont, appVersion, buildId, builtAt, supabaseCfg);
const aStats = getDirStats(ANDROID_WWW_DIR);
console.log(`[native:sync] Android bundle pronto (v${appVersion} / ${buildId}): ${aStats.files} ficheiros (${aStats.mb} MB) -> apps/android-apk/app/src/main/assets/www`);

// 2. Windows EXE standalone bundle (Electron + Go native executable)
copyDirectoryClean(DIST_DIR, WINDOWS_APP_DIR);
const winFont = copyOfflineIconFont(WINDOWS_APP_DIR);
patchStandaloneIndexHtml(WINDOWS_APP_DIR, 'exe', winFont, appVersion, buildId, builtAt, supabaseCfg);
copyDirectoryClean(WINDOWS_APP_DIR, WINDOWS_GO_APP_DIR);
const wStats = getDirStats(WINDOWS_GO_APP_DIR);
console.log(`[native:sync] Windows bundle pronto (v${appVersion} / ${buildId}): ${wStats.files} ficheiros (${wStats.mb} MB) -> apps/windows-exe/app & apps/windows-go/app`);

const hasSupabaseEnv = Boolean(supabaseCfg.supabaseUrl && supabaseCfg.supabaseAnonKey);
const hasFirebaseCfg = fs.existsSync(path.join(ROOT, 'firebase-applet-config.json'));
console.log(`[native:sync] Backend cloud embutido: Supabase=${hasSupabaseEnv ? 'sim' : 'runtime/OTA'} | Firebase=${hasFirebaseCfg ? 'sim' : 'padrão'}`);
