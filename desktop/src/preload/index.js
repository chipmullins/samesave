// Runs before the page loads and decides exactly what the page may call.
// The page sees window.samesave.* and nothing else from Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('samesave', {
  getState: () => ipcRenderer.invoke('state:get'),
  signIn: (email, password, apiUrl) => ipcRenderer.invoke('auth:signIn', { email, password, apiUrl }),
  signOut: () => ipcRenderer.invoke('auth:signOut'),
  chooseFolder: (gameId) => ipcRenderer.invoke('game:chooseFolder', gameId),
  chooseExe: (gameId) => ipcRenderer.invoke('game:chooseExe', gameId),
  openFolder: (gameId) => ipcRenderer.invoke('game:openFolder', gameId),
  syncNow: (gameId) => ipcRenderer.invoke('game:syncNow', gameId),
  syncAll: () => ipcRenderer.invoke('games:syncAll'),
  versions: (gameId) => ipcRenderer.invoke('game:versions', gameId),
  restore: (gameId, versionId) => ipcRenderer.invoke('game:restore', { gameId, versionId }),
  resolveConflict: (gameId, keep) => ipcRenderer.invoke('conflict:resolve', { gameId, keep }),
  installUpdate: () => ipcRenderer.invoke('update:install'),

  // Subscribe to live updates. Returns a function that unsubscribes.
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state', listener);
    return () => ipcRenderer.removeListener('state', listener);
  },
});
