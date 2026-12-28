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
  print: () => ipcRenderer.send('sigre:print'),
  openExternal: (url) => ipcRenderer.send('sigre:open-external', url),
});
