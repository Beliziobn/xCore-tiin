'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sigreDesktop', {
  platform: 'exe',
  publisher: 'Sigre Tech',
  isNativeShell: true,
  isStandalone: true,
  getInfo: () => ipcRenderer.invoke('sigre:get-info'),
  reload: () => ipcRenderer.send('sigre:reload'),
  print: () => ipcRenderer.send('sigre:print'),
  openExternal: (url) => ipcRenderer.send('sigre:open-external', url),
});
