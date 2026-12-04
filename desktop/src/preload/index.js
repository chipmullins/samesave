// Runs before the page loads and decides exactly what the page may call.
// The page sees window.samesave.* and nothing else from Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('samesave', {
  getState: () => ipcRenderer.invoke('state:get'),
  platform: process.platform, // 'win32' | 'darwin' | 'linux': the window frame differs per OS
  signIn: (email, password, apiUrl) => ipcRenderer.invoke('auth:signIn', { email, password, apiUrl }),
  signUp: (email, password, apiUrl) => ipcRenderer.invoke('auth:signUp', { email, password, apiUrl }),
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
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setLaunchAtLogin: (on) => ipcRenderer.invoke('settings:launchAtLogin', on),
  removeDevice: (deviceId) => ipcRenderer.invoke('device:remove', deviceId),
  uninstall: (removeData) => ipcRenderer.invoke('app:uninstall', { removeData }),

  scanForGames: () => ipcRenderer.invoke('detect:scan'),
  addDetected: (keys) => ipcRenderer.invoke('detect:add', keys),
  hideDetected: (key, hidden) => ipcRenderer.invoke('detect:hide', { key, hidden }),
  startLearning: (gameName) => ipcRenderer.invoke('learn:start', gameName),
  confirmLearned: (folder, name) => ipcRenderer.invoke('learn:confirm', { folder, name }),
  cancelLearning: () => ipcRenderer.invoke('learn:cancel'),

  // The app asking to show a page (e.g. a "Found a game" notification was clicked).
  onNavigate: (callback) => {
    const listener = (_event, page) => callback(page);
    ipcRenderer.on('navigate', listener);
    return () => ipcRenderer.removeListener('navigate', listener);
  },
  stopSyncing: (gameId, deleteCloud) => ipcRenderer.invoke('game:stopSyncing', { gameId, deleteCloud }),
  resumeSyncing: (gameId) => ipcRenderer.invoke('game:resume', gameId),
  restoreCheckpoint: (gameId, checkpointId) => ipcRenderer.invoke('checkpoint:restore', { gameId, checkpointId }),

  // Subscribe to live updates. Returns a function that unsubscribes.
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state', listener);
    return () => ipcRenderer.removeListener('state', listener);
  },
});
