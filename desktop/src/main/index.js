// SameSave's background process: starts once, lives in the tray, and owns
// the sync engine. The window comes and goes; this keeps running.
const path = require('path');
const { app, Notification, safeStorage, powerMonitor } = require('electron');

const SettingsStore = require('./services/settingsStore');
const { ApiClient } = require('./services/apiClient');
const { ProcessWatcher } = require('./services/processWatcher');
const SyncEngine = require('./services/syncEngine');
const Updater = require('./updater');
const { createTray } = require('./tray');
const { showWindow, getWindow, sendToWindow } = require('./windows');
const { registerIpc } = require('./ipc');

// Only one copy of SameSave at a time. Opening it again just shows the window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(start);
}

app.setAppUserModelId('dev.samesave.app'); // Windows: needed for notifications

// Keep running in the tray when the window closes (don't quit).
app.on('window-all-closed', () => {});

async function start() {
  const dataDir = app.getPath('userData');
  const canEncrypt = safeStorage.isEncryptionAvailable();
  const settings = new SettingsStore({
    dir: dataDir,
    encrypt: (s) => (canEncrypt ? safeStorage.encryptString(s).toString('base64') : s),
    decrypt: (s) => (canEncrypt ? safeStorage.decryptString(Buffer.from(s, 'base64')) : s),
  });
  const api = new ApiClient({
    getBaseUrl: () => settings.get('apiUrl'),
    getToken: () => settings.getToken(),
    getDeviceId: () => settings.get('deviceId'),
  });
  const engine = new SyncEngine({
    api,
    settings,
    watcher: new ProcessWatcher(),
    backupsDir: path.join(dataDir, 'backups'),
  });
  const updater = new Updater({ engine });

  // One snapshot of everything the window shows.
  const getState = () => ({ ...engine.snapshot(), update: updater.state, appVersion: app.getVersion() });

  const tray = createTray({
    onOpen: showWindow,
    onSyncAll: () => engine.refresh(),
    onInstallUpdate: () => updater.install(),
    onToggleLaunchAtLogin: (on) => app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }),
    onQuit: () => app.quit(),
  });

  // Push every change to the window (if open) and the tray menu.
  const push = () => {
    const state = getState();
    sendToWindow('state', state);
    tray.update({ update: updater.state, syncing: engine.isSyncing() });
  };
  engine.on('change', push);
  updater.on('change', push);
  engine.on('notify', ({ title, body }) => {
    if (Notification.isSupported()) new Notification({ title, body, icon: path.join(__dirname, 'assets', 'icon.png') }).show();
  });

  registerIpc({ engine, settings, api, updater, getWindow, getState });

  // After sleep, re-check right away: another PC may have played meanwhile.
  powerMonitor.on('resume', () => engine.refresh().catch(() => {}));

  // Quitting mid-upload could lose a save, so finish the sync first (max 60 s).
  let quitting = false;
  app.on('before-quit', (e) => {
    if (quitting || !engine.isSyncing()) return;
    e.preventDefault();
    quitting = true;
    const timeout = new Promise((resolve) => setTimeout(resolve, 60000));
    Promise.race([engine.whenIdle(), timeout]).finally(() => app.quit());
  });

  // Started with the computer? Stay quietly in the tray.
  if (!process.argv.includes('--hidden')) showWindow();

  if (engine.isSignedIn()) {
    engine.start().catch(() => engine.changed());
  }
  updater.start();
}
