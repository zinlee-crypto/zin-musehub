// preload.js - jembatan aman antara renderer dan main process.
// contextIsolation aktif, renderer tidak punya akses Node langsung.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hubAPI', {
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: (name, role) => ipcRenderer.invoke('accounts:add', { name, role }),
  removeAccount: (id) => ipcRenderer.invoke('accounts:remove', id),
  openTab: (id) => ipcRenderer.invoke('tab:open', id),
  reloadTab: () => ipcRenderer.invoke('tab:reload'),
  goHome: () => ipcRenderer.invoke('tab:home'),
  sendPrompt: (id, text, mode) => ipcRenderer.invoke('prompt:send', { id, text, mode }),
  broadcast: (ids, text, mode) => ipcRenderer.invoke('prompt:broadcast', { ids, text, mode }),
  sendViewBounds: (bounds) => ipcRenderer.send('view:bounds', bounds),
});
