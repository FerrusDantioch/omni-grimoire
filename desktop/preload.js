/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function registerListener(channel, callback) {
  if (typeof callback !== 'function') {
    return () => {};
  }
  const listener = (_event, arg) => callback(arg);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const desktopApi = Object.freeze({
  isDesktop: true,
  storage: Object.freeze({
    getThemeSync: () => ipcRenderer.sendSync('storage:get-theme-sync'),
    getInfo: () => ipcRenderer.invoke('storage:get-info'),
    getAll: (store) => ipcRenderer.invoke('storage:get-all', { store }),
    getOne: (store, id) => ipcRenderer.invoke('storage:get-one', { store, id }),
    put: (store, row) => ipcRenderer.invoke('storage:put', { store, row }),
    putMany: (store, rows) => ipcRenderer.invoke('storage:put-many', { store, rows }),
    remove: (store, id) => ipcRenderer.invoke('storage:remove', { store, id }),
    clearStore: (store) => ipcRenderer.invoke('storage:clear-store', { store }),
    getSetting: (key) => ipcRenderer.invoke('storage:get-setting', { key }),
    setSetting: (key, value) => ipcRenderer.invoke('storage:set-setting', { key, value }),
    getAllSettings: () => ipcRenderer.invoke('storage:get-all-settings'),
    trimRolls: (keep) => ipcRenderer.invoke('storage:trim-rolls', { keep }),
    putBlob: (store, id, bytes, mime) =>
      ipcRenderer.invoke('storage:put-blob', { store, id, bytes, mime }),
    readBlob: (file) => ipcRenderer.invoke('storage:read-blob', { file }),
    deleteBlob: (file) => ipcRenderer.invoke('storage:delete-blob', { file }),
    getUsage: () => ipcRenderer.invoke('storage:get-usage'),
    wipeAll: () => ipcRenderer.invoke('storage:wipe-all'),
  }),
  backup: Object.freeze({
    exportJson: (jsonText, defaultFileName) =>
      ipcRenderer.invoke('backup:export-json', { jsonText, defaultFileName }),
    importJson: () => ipcRenderer.invoke('backup:import-json'),
  }),
  openExternal: (url) => ipcRenderer.invoke('external:open', String(url ?? '')),
  openDataDir: () => ipcRenderer.invoke('data-dir:open'),
  createDesktopShortcut: () => ipcRenderer.invoke('shortcut:create-desktop'),
  onOpenAbout: (callback) => registerListener('ui:open-about', callback),
  onExportBackup: (callback) => registerListener('ui:export-backup', callback),
  onImportBackup: (callback) => registerListener('ui:import-backup', callback),
  onCreateShortcut: (callback) => registerListener('ui:create-shortcut', callback),
});

contextBridge.exposeInMainWorld('omniDesktop', desktopApi);
