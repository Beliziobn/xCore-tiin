'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__SIGRE_NATIVE__', 'windows');
contextBridge.exposeInMainWorld('__SIGRE_STANDALONE_PLATFORM__', 'exe');

contextBridge.exposeInMainWorld('sigreDesktop', {
  platform: 'exe',
  nativeTarget: 'windows',
  publisher: 'Sigre Tech',
  isNativeShell: true,
  isStandalone: true,
  getInfo: () => ipcRenderer.invoke('sigre:get-info'),
  saveBase64File: (base64Data, fileName, mimeType) =>
    ipcRenderer.invoke('sigre:save-base64-file', { base64Data, fileName, mimeType }),
  reload: () => ipcRenderer.send('sigre:reload'),
  promoteLivePortal: () => ipcRenderer.send('sigre:promote-live'),
  print: () => ipcRenderer.send('sigre:print'),
  openExternal: (url) => ipcRenderer.send('sigre:open-external', url),
  showSystemNotification: (payload) => ipcRenderer.invoke('sigre:show-notification', payload),
  getPermissionStatus: () => ipcRenderer.invoke('sigre:get-permission-status'),
  openAppSettings: (target) => ipcRenderer.send('sigre:open-settings', target),
  onNotificationClick: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, detail) => callback(detail);
    ipcRenderer.on('sigre:notification-click', handler);
    return () => ipcRenderer.removeListener('sigre:notification-click', handler);
  },
});
