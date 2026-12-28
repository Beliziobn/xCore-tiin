import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const ANDROID_WWW_DIR = path.join(ROOT, 'apps', 'android-apk', 'app', 'src', 'main', 'assets', 'www');
const WINDOWS_APP_DIR = path.join(ROOT, 'apps', 'windows-exe', 'app');
const MATERIAL_FONT_SRC = path.join(
  ROOT,
  'node_modules',
  'material-symbols',
  'material-symbols-rounded.woff2'
);

const EXCLUDED_FILES = new Set(['server.cjs', 'server.cjs.map']);

function ensureBuildExists() {
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexHtml)) {
    throw new Error('dist/index.html não encontrado. Execute "npm run build" primeiro.');
  }
}

function copyDirectoryClean(srcDir, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDED_FILES.has(entry.name)) continue;
    if (entry.name.endsWith('.map')) continue;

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

function patchStandaloneIndexHtml(targetDir, platformType, hasLocalFont) {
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

  // Inject synchronous native shell marker + offline Material Symbols font face
  const injectedHead = [
    `    <script>`,
    `      window.__SIGRE_STANDALONE_PLATFORM__ = ${JSON.stringify(platformType)};`,
    `      try {`,
    `        sessionStorage.setItem('sigre_native_app_mode', '1');`,
    `        sessionStorage.setItem('sigre_platform_type', ${JSON.stringify(platformType)});`,
    `      } catch (e) {}`,
    `    </script>`,
  ];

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

// 1. Android APK standalone bundle
copyDirectoryClean(DIST_DIR, ANDROID_WWW_DIR);
const androidFont = copyOfflineIconFont(ANDROID_WWW_DIR);
patchStandaloneIndexHtml(ANDROID_WWW_DIR, 'apk', androidFont);
const aStats = getDirStats(ANDROID_WWW_DIR);
console.log(`[native:sync] Android bundle pronto: ${aStats.files} ficheiros (${aStats.mb} MB) -> apps/android-apk/app/src/main/assets/www`);

// 2. Windows EXE standalone bundle
copyDirectoryClean(DIST_DIR, WINDOWS_APP_DIR);
const winFont = copyOfflineIconFont(WINDOWS_APP_DIR);
patchStandaloneIndexHtml(WINDOWS_APP_DIR, 'exe', winFont);
const wStats = getDirStats(WINDOWS_APP_DIR);
console.log(`[native:sync] Windows bundle pronto: ${wStats.files} ficheiros (${wStats.mb} MB) -> apps/windows-exe/app`);
