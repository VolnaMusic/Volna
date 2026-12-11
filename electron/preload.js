'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  platform: process.platform,
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  setCompact: (enabled) => ipcRenderer.invoke('window:set-compact', enabled),
  isCompact: () => ipcRenderer.invoke('window:get-compact'),
  onCompact: (callback) => {
    const listener = (event, value) => callback(value);
    ipcRenderer.on('window:compact', listener);
    return () => ipcRenderer.removeListener('window:compact', listener);
  },
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  info: () => ipcRenderer.invoke('app:info'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (callback) => {
    const listener = (event, state) => callback(state);
    ipcRenderer.on('update:state', listener);
    return () => ipcRenderer.removeListener('update:state', listener);
  }
});
