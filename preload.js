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
  // Mode Estafet: mulai / berhenti, dan aliran log transkrip dari main.
  startRelay: (payload) => ipcRenderer.invoke('relay:start', payload),
  stopRelay: () => ipcRenderer.invoke('relay:stop'),
  onRelayLog: (callback) => {
    ipcRenderer.on('relay:log', (_event, data) => callback(data));
  },
  // Renderer melaporkan posisi area view (viewHost) supaya main bisa
  // menempelkan WebContentsView akun tepat di kotak itu.
  sendViewBounds: (bounds) => ipcRenderer.send('view:bounds', bounds),
});
