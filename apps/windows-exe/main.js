'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain, session, protocol, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_SCHEME = 'sigre-app';
const APP_HOST = 'app';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`;
const LIVE_PORTAL_ORIGIN = 'https://sigredmedoquessua.com';
const LIVE_PORTAL_WWW_ORIGIN = 'https://www.sigredmedoquessua.com';
const LIVE_PORTAL_ENTRY_URL = `${LIVE_PORTAL_ORIGIN}/?platform=exe`;
const LIVE_VERSION_URL = `${LIVE_PORTAL_ORIGIN}/version.json`;
const APP_PARTITION = 'persist:sigre-desktop';
const APP_DIR = path.join(__dirname, 'app');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8',
};

const ALLOWED_APP_WEB_HOSTS = [
  'sigredmedoquessua.com',
  'www.sigredmedoquessua.com',
  'accounts.google.com',
  'apis.google.com',
  'oauth2.googleapis.com',
  'supabase.co',
  'firebaseapp.com',
  'firebaseio.com',
];

const ALLOWED_EXTERNAL_PROTOCOLS = ['https:', 'http:', 'mailto:', 'tel:'];

// Deve ser registado antes de app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      allowServiceWorkers: false,
    },
  },
]);

let mainWindow = null;
let splashWindow = null;
let splashShownAt = 0;

function isAllowedHost(rawUrl, allowList) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const hostname = parsed.hostname.toLowerCase();
    return allowList.some((allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

function isInternalAppUrl(rawUrl) {
  const url = String(rawUrl || '');
  return (
    url.startsWith(APP_ORIGIN) ||
    url.startsWith(LIVE_PORTAL_ORIGIN) ||
    url.startsWith(LIVE_PORTAL_WWW_ORIGIN) ||
    url.startsWith('file://')
  );
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return ALLOWED_EXTERNAL_PROTOCOLS.includes(parsed.protocol);
  } catch {
    return false;
  }
}

function isLocalApiPath(pathname) {
  const clean = String(pathname || '').toLowerCase();
  return clean === '/api' || clean.startsWith('/api/') || clean.startsWith('/socket.io');
}

function resolveLocalAppFile(requestUrl) {
  const parsed = new URL(requestUrl);
  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(parsed.pathname || '/');
  } catch {
    decodedPath = '/';
  }

  if (isLocalApiPath(decodedPath)) {
    return { notFoundJson: true };
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(APP_DIR);
  const candidate = path.resolve(resolvedRoot, relativePath);

  // Previne path traversal fora da pasta empacotada app/
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    return { filePath: path.join(resolvedRoot, 'index.html') };
  }

  try {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return { filePath: candidate };
    }
  } catch {}

  // SPA fallback para rotas internas sem extensão
  if (!path.extname(relativePath)) {
    const fallback = path.join(resolvedRoot, 'index.html');
    if (fs.existsSync(fallback)) return { filePath: fallback };
  }

  return null;
}

function registerStandaloneProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    const resolved = resolveLocalAppFile(request.url);
    if (resolved && resolved.notFoundJson) {
      return new Response(
        JSON.stringify({ success: false, staticCdnMode: true, error: 'standalone_local_api_disabled' }),
        {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    if (!resolved || !resolved.filePath) {
      return new Response('Ficheiro não encontrado', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    const ext = path.extname(resolved.filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.promises.readFile(resolved.filePath);

    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(data.byteLength),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}

function closeSplashSafely() {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  const elapsed = Date.now() - splashShownAt;
  const minDelay = Math.max(0, 380 - elapsed);
  setTimeout(() => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  }, minDelay);
}

function createSplashWindow() {
  splashShownAt = Date.now();
  splashWindow = new BrowserWindow({
    width: 420,
    height: 300,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#F2F2F7',
    show: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
}

function buildAppMenu() {
  const template = [
    {
      label: 'SIGRE',
      submenu: [
        {
          label: 'Página Inicial',
          accelerator: 'Alt+Home',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              void loadBestAvailableEntry(mainWindow);
            }
          },
        },
        {
          label: 'Recarregar',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.reload();
            }
          },
        },
        {
          label: 'Imprimir (A4)',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.print({ printBackground: true });
            }
          },
        },
        { type: 'separator' },
        { label: 'Sair', role: 'quit' },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { label: 'Desfazer', role: 'undo' },
        { label: 'Refazer', role: 'redo' },
        { type: 'separator' },
        { label: 'Cortar', role: 'cut' },
        { label: 'Copiar', role: 'copy' },
        { label: 'Colar', role: 'paste' },
        { label: 'Selecionar tudo', role: 'selectAll' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Aumentar zoom', role: 'zoomIn' },
        { label: 'Diminuir zoom', role: 'zoomOut' },
        { label: 'Zoom padrão', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Ecrã inteiro', role: 'togglefullscreen' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function configurePermissions(desktopSession) {
  const allowedPermissions = new Set([
    'clipboard-read',
    'clipboard-sanitized-write',
    'notifications',
    'media',
    'geolocation',
    'fullscreen',
  ]);
  desktopSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents?.getURL() || '';
    callback(isInternalAppUrl(url) && allowedPermissions.has(permission));
  });
  if (typeof desktopSession.setPermissionCheckHandler === 'function') {
    desktopSession.setPermissionCheckHandler((webContents, permission) => {
      const url = webContents?.getURL() || '';
      return isInternalAppUrl(url) && allowedPermissions.has(permission);
    });
  }
}

function configureDownloads(desktopSession) {
  desktopSession.on('will-download', (_event, item) => {
    try {
      const rawName = item.getFilename() || `SIGRE-Quessua-${Date.now()}.pdf`;
      const safeName = rawName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || `export-${Date.now()}`;
      const downloadRoot = path.join(app.getPath('downloads'), 'SIGRE Quessua');
      fs.mkdirSync(downloadRoot, { recursive: true });
      item.setSavePath(path.join(downloadRoot, safeName));
      item.once('done', (_e, state) => {
        if (state === 'completed') {
          shell.showItemInFolder(path.join(downloadRoot, safeName));
        }
      });
    } catch {}
  });
}

function createMainWindow() {
  const desktopSession = session.fromPartition(APP_PARTITION);
  configurePermissions(desktopSession);
  configureDownloads(desktopSession);

  const baseUA = desktopSession.getUserAgent();
  if (!/SIGREDesktop/i.test(baseUA)) {
    desktopSession.setUserAgent(`${baseUA} SIGREDesktop/${app.getVersion()} SigreTech Electron`);
  }

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'SIGRE Quêssua',
    backgroundColor: '#F2F2F7',
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      partition: APP_PARTITION,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(APP_ORIGIN) || url.startsWith(LIVE_PORTAL_ORIGIN) || url.startsWith(LIVE_PORTAL_WWW_ORIGIN)) {
      mainWindow.loadURL(url);
      return { action: 'deny' };
    }

    if (isAllowedHost(url, ALLOWED_APP_WEB_HOSTS)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 640,
          autoHideMenuBar: true,
          backgroundColor: '#F2F2F7',
          parent: mainWindow,
          modal: false,
          webPreferences: {
            partition: APP_PARTITION,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
          },
        },
      };
    }

    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl.startsWith(APP_ORIGIN) || targetUrl.startsWith('file://')) return;
    if (isAllowedHost(targetUrl, ALLOWED_APP_WEB_HOSTS)) return;

    event.preventDefault();
    if (isSafeExternalUrl(targetUrl)) {
      shell.openExternal(targetUrl);
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    closeSplashSafely();
  });

  mainWindow.webContents.on('did-fail-load', (_event, errCode, _errDesc, validatedUrl, isMainFrame) => {
    closeSplashSafely();
    if (!mainWindow || mainWindow.isDestroyed() || errCode === -3 || isMainFrame === false) return;
    const failedUrl = String(validatedUrl || '');
    if (failedUrl.startsWith(LIVE_PORTAL_ORIGIN) || failedUrl.startsWith(LIVE_PORTAL_WWW_ORIGIN)) {
      if (fs.existsSync(path.join(APP_DIR, 'index.html'))) {
        mainWindow.loadURL(APP_ENTRY_URL);
      } else {
        mainWindow.loadFile(path.join(__dirname, 'offline.html'));
      }
      return;
    }
    if (failedUrl.startsWith(APP_ORIGIN)) {
      mainWindow.loadFile(path.join(__dirname, 'offline.html'));
    }
  });

  // Failsafe de arranque: garante exibição mesmo se o splash demorar em hardware antigo
  setTimeout(() => {
    closeSplashSafely();
  }, 5000);

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;

    if (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r')) {
      event.preventDefault();
      mainWindow.webContents.reload();
    } else if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if ((input.control || input.meta) && input.key.toLowerCase() === 'p') {
      event.preventDefault();
      mainWindow.webContents.print({ printBackground: true });
    }
  });

  mainWindow.webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { label: 'Desfazer', role: 'undo', enabled: params.editFlags.canUndo },
        { label: 'Refazer', role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { label: 'Cortar', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Copiar', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Colar', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: 'Selecionar tudo', role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      template.push({ label: 'Copiar', role: 'copy' });
    }
    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window: mainWindow });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void loadBestAvailableEntry(mainWindow);
}

async function isLivePortalReachable(timeoutMs = 3500) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${LIVE_VERSION_URL}?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return false;
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    return ct.includes('application/json') || ct.includes('text/json');
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function loadBestAvailableEntry(win) {
  if (!win || win.isDestroyed()) return;
  const liveOk = await isLivePortalReachable(3500);
  if (!win || win.isDestroyed()) return;
  if (liveOk) {
    win.loadURL(LIVE_PORTAL_ENTRY_URL);
    return;
  }
  if (fs.existsSync(path.join(APP_DIR, 'index.html'))) {
    win.loadURL(APP_ENTRY_URL);
  } else {
    win.loadFile(path.join(__dirname, 'offline.html'));
  }
}

function isTrustedSender(event) {
  const url = event?.senderFrame?.url || '';
  return isInternalAppUrl(url);
}

ipcMain.handle('sigre:get-info', (event) => {
  if (!isTrustedSender(event)) return null;
  return {
    platform: 'exe',
    nativeTarget: 'windows',
    publisher: 'Sigre Tech',
    isNativeShell: true,
    isStandalone: true,
    version: app.getVersion(),
  };
});

ipcMain.handle('sigre:save-base64-file', async (event, payload) => {
  if (!isTrustedSender(event) || !payload || typeof payload !== 'object') {
    return { ok: false, error: 'untrusted_sender' };
  }
  try {
    const rawBase64 = String(payload.base64Data || '');
    const stripped = rawBase64.includes('base64,') ? rawBase64.split('base64,')[1] : rawBase64;
    if (!stripped) return { ok: false, error: 'empty_payload' };
    const buf = Buffer.from(stripped.trim(), 'base64');
    if (buf.byteLength === 0 || buf.byteLength > 50 * 1024 * 1024) {
      return { ok: false, error: 'invalid_size' };
    }
    const rawName = String(payload.fileName || `SIGRE-Quessua-${Date.now()}.pdf`);
    const safeName =
      path.basename(rawName).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 120) ||
      `SIGRE-Quessua-${Date.now()}.bin`;
    const downloadRoot = path.join(app.getPath('downloads'), 'SIGRE Quessua');
    await fs.promises.mkdir(downloadRoot, { recursive: true });
    const targetPath = path.join(downloadRoot, safeName);
    await fs.promises.writeFile(targetPath, buf);
    shell.showItemInFolder(targetPath);
    return { ok: true, filePath: targetPath };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'write_failed' };
  }
});

ipcMain.on('sigre:reload', (event) => {
  if (!isTrustedSender(event)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    void loadBestAvailableEntry(mainWindow);
  }
});

ipcMain.on('sigre:promote-live', async (event) => {
  if (!isTrustedSender(event)) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const curUrl = mainWindow.webContents?.getURL() || '';
  if (curUrl.startsWith(LIVE_PORTAL_ORIGIN) || curUrl.startsWith(LIVE_PORTAL_WWW_ORIGIN)) return;
  const liveOk = await isLivePortalReachable(3500);
  if (liveOk && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(LIVE_PORTAL_ENTRY_URL);
  }
});

ipcMain.on('sigre:print', (event) => {
  if (!isTrustedSender(event)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.print({ printBackground: true });
  }
});

ipcMain.on('sigre:open-external', (event, rawUrl) => {
  if (!isTrustedSender(event)) return;
  if (typeof rawUrl === 'string' && isSafeExternalUrl(rawUrl)) {
    shell.openExternal(rawUrl);
  }
});

ipcMain.handle('sigre:show-notification', (event, payload) => {
  if (!isTrustedSender(event) || !payload || typeof payload !== 'object') {
    return { ok: false, error: 'untrusted_sender' };
  }
  try {
    if (!Notification.isSupported()) {
      return { ok: false, error: 'unsupported' };
    }
    const id = String(payload.id || `sigre-${Date.now()}`).slice(0, 120);
    const title = String(payload.title || 'SIGRE Quêssua').slice(0, 120);
    const body = String(payload.body || '').slice(0, 300);
    const route = String(payload.route || '').slice(0, 120);
    const iconPath = path.join(__dirname, 'assets', 'icon.png');
    const toast = new Notification({
      title,
      body,
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      urgency: 'normal',
      timeoutType: 'default',
    });
    toast.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('sigre:notification-click', { id, route });
      }
    });
    toast.show();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'notify_failed' };
  }
});

ipcMain.handle('sigre:get-permission-status', (event) => {
  if (!isTrustedSender(event)) return null;
  const supported = typeof Notification?.isSupported === 'function' ? Notification.isSupported() : false;
  return {
    hasNativePermissionPrompt: false,
    canOpenAppSettings: process.platform === 'win32',
    notificationsSupported: supported,
    platform: process.platform,
  };
});

ipcMain.on('sigre:open-settings', (event, target) => {
  if (!isTrustedSender(event)) return;
  if (process.platform !== 'win32') return;
  const map = {
    notifications: 'ms-settings:privacy-notifications',
    location: 'ms-settings:privacy-location',
    camera: 'ms-settings:privacy-webcam',
    microphone: 'ms-settings:privacy-microphone',
  };
  const uri = map[String(target || '')] || 'ms-settings:privacy';
  shell.openExternal(uri).catch(() => {});
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.sigre.quessua.desktop');
    registerStandaloneProtocol();
    buildAppMenu();
    createSplashWindow();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    try {
      session.fromPartition(APP_PARTITION).flushStorageData();
    } catch {}
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
