'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain, session } = require('electron');
const path = require('path');

const SIGRE_ENTRY_URL = 'https://sigredmedoquessua.com/?platform=exe';
const APP_PARTITION = 'persist:sigre-desktop';

const ALLOWED_INTERNAL_HOSTS = [
  'sigredmedoquessua.com',
  'www.sigredmedoquessua.com',
  'accounts.google.com',
  'apis.google.com',
  'oauth2.googleapis.com',
  'ssl.gstatic.com',
];

const OAUTH_POPUP_HOSTS = [
  'accounts.google.com',
  'apis.google.com',
  'oauth2.googleapis.com',
];

let mainWindow = null;
let splashWindow = null;
let splashShownAt = 0;

function isAllowedHost(rawUrl, allowList) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return allowList.some((allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

function closeSplashSafely() {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  const elapsed = Date.now() - splashShownAt;
  const minDelay = Math.max(0, 420 - elapsed);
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
    backgroundColor: '#FFFFFF',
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
              mainWindow.loadURL(SIGRE_ENTRY_URL);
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

function createMainWindow() {
  const desktopSession = session.fromPartition(APP_PARTITION);
  const baseUA = desktopSession.getUserAgent();
  if (!/SIGREDesktop/i.test(baseUA)) {
    desktopSession.setUserAgent(`${baseUA} SIGREDesktop/${app.getVersion()} Electron`);
  }

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'SIGRE Quêssua',
    backgroundColor: '#FFFFFF',
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      partition: APP_PARTITION,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedHost(url, OAUTH_POPUP_HOSTS)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 640,
          autoHideMenuBar: true,
          backgroundColor: '#FFFFFF',
          parent: mainWindow,
          modal: false,
          webPreferences: {
            partition: APP_PARTITION,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }

    if (isAllowedHost(url, ALLOWED_INTERNAL_HOSTS)) {
      mainWindow.loadURL(url);
      return { action: 'deny' };
    }

    if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl.startsWith('file://')) return;
    if (!isAllowedHost(targetUrl, ALLOWED_INTERNAL_HOSTS)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(targetUrl) || /^mailto:/i.test(targetUrl)) {
        shell.openExternal(targetUrl);
      }
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    closeSplashSafely();
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    // Ignorar cancelamentos normais de navegação (-3)
    if (!isMainFrame || errorCode === -3 || validatedURL.startsWith('file://')) {
      return;
    }
    mainWindow.loadFile(path.join(__dirname, 'offline.html'));
    closeSplashSafely();
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;

    if (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r')) {
      event.preventDefault();
      if (mainWindow.webContents.getURL().startsWith('file://')) {
        mainWindow.loadURL(SIGRE_ENTRY_URL);
      } else {
        mainWindow.webContents.reload();
      }
    } else if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if ((input.control || input.meta) && input.key.toLowerCase() === 'p') {
      event.preventDefault();
      mainWindow.webContents.print({ printBackground: true });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(SIGRE_ENTRY_URL);
}

ipcMain.handle('sigre:get-info', () => ({
  platform: 'exe',
  isNativeShell: true,
  version: app.getVersion(),
  entryUrl: SIGRE_ENTRY_URL,
}));

ipcMain.on('sigre:reload', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(SIGRE_ENTRY_URL);
  }
});

ipcMain.on('sigre:print', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.print({ printBackground: true });
  }
});

ipcMain.on('sigre:open-external', (_event, rawUrl) => {
  if (typeof rawUrl === 'string' && (/^https?:\/\//i.test(rawUrl) || /^mailto:/i.test(rawUrl))) {
    shell.openExternal(rawUrl);
  }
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
    buildAppMenu();
    createSplashWindow();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
