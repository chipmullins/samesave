// SameSave's background process: starts once, lives in the tray, and owns
// the sync engine. The window comes and goes; this keeps running.
const path = require('path');
const { app, Notification, safeStorage, powerMonitor, protocol, net, shell } = require('electron');
const { pathToFileURL } = require('url');

const SettingsStore = require('./services/settingsStore');
const { ApiClient } = require('./services/apiClient');
const { ProcessWatcher } = require('./services/processWatcher');
const SyncEngine = require('./services/syncEngine');
const DetectionService = require('./services/detection/detectionService');
const { ManifestStore } = require('./services/detection/manifestStore');
const { CoverArt } = require('./services/coverArt');
const { OnlineGames } = require('./services/detection/onlineGames');

// samesave-art://cover/<steam app id> serves cover images to the window.
// Must be declared before the app is ready.
protocol.registerSchemesAsPrivileged([{ scheme: 'samesave-art', privileges: { standard: true, secure: true } }]);
const Updater = require('./updater');
const { createTray } = require('./tray');
const Startup = require('./services/startup');
const { Uninstaller } = require('./services/uninstaller');
const { Checkpoints } = require('./services/checkpoints');
const { InstallWatcher } = require('./services/installWatcher');
const { showWindow, getWindow, sendToWindow, onShowWindow } = require('./windows');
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
  let detection = null; // created below; the engine asks it which games are uninstalled here
  const engine = new SyncEngine({
    api,
    settings,
    watcher: new ProcessWatcher(),
    backupsDir: path.join(dataDir, 'backups'),
    checkpoints: new Checkpoints({ dir: path.join(dataDir, 'checkpoints') }),
    isUninstalled: (game) => Boolean(detection && detection.isUninstalled(game)),
  });
  const updater = new Updater({ engine });
  const startup = new Startup({ app, settings });
  startup.applyDefault(); // first run of the installed app: start with the computer
  detection = new DetectionService({
    api,
    settings,
    engine,
    manifestStore: new ManifestStore({ dir: path.join(dataDir, 'save-database') }),
    onlineGames: new OnlineGames({ dir: path.join(dataDir, 'save-database') }),
  });

  // One snapshot of everything the window shows.
  const getState = () => ({
    ...engine.snapshot(),
    detection: detection.snapshot(),
    update: updater.state,
    appVersion: app.getVersion(),
  });

  const tray = createTray({
    onOpen: showWindow,
    onSyncAll: () => engine.refresh(),
    onInstallUpdate: () => updater.install(),
    onToggleLaunchAtLogin: (on) => { startup.setEnabled(on); push(); },
    isLaunchAtLogin: () => startup.isEnabled(),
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
  detection.on('change', push);
  engine.on('notify', ({ title, body }) => {
    if (Notification.isSupported()) new Notification({ title, body, icon: path.join(__dirname, 'assets', 'icon.png') }).show();
  });

  // Cover art: only ever returns an image from Steam's cache, for a numeric app id.
  const covers = new CoverArt();
  protocol.handle('samesave-art', async (request) => {
    const appId = new URL(request.url).pathname.replace(/^\//, '');
    const file = await covers.find(appId);
    if (!file) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  const uninstaller = new Uninstaller({ app, shell, engine, startup });
  registerIpc({ engine, settings, api, updater, detection, startup, uninstaller, getWindow, getState });

  // Finding games. A full scan runs:
  //   - when the app starts (it starts with the computer)
  //   - a few seconds after a store installs or uninstalls something (InstallWatcher)
  //   - when you open the window, if the last scan is more than a minute old
  //   - every 4 hours, as a backstop (GOG installs aren't watched)
  // New games get a notification (once each); clicking it opens Detected games.
  let lastScanAt = 0;
  let installingRecheck = null;
  const scanForGames = async () => {
    if (!engine.isSignedIn()) return;
    lastScanAt = Date.now();
    const uninstalledBefore = detection.uninstalledKeys();
    await detection.scan();
    // A game was installed or uninstalled: sync (or pause) it now, not in a minute.
    if (detection.uninstalledKeys() !== uninstalledBefore) engine.refresh().catch(() => {});
    // A download is still running: look again in 2 minutes in case the
    // "finished" change was missed.
    clearTimeout(installingRecheck);
    if (detection.hasInstalling()) installingRecheck = setTimeout(scanForGames, 2 * 60 * 1000);
    const fresh = detection.newReadyGames();
    if (fresh.length && Notification.isSupported()) {
      const names = fresh.slice(0, 2).map((g) => g.name).join(' and ');
      new Notification({
        title: fresh.length === 1 ? `Found ${names}` : `Found ${fresh.length} games to sync`,
        body: fresh.length === 1 ? 'Click to start syncing its saves.' : `${names}${fresh.length > 2 ? ' and more' : ''}. Click to add them.`,
        icon: path.join(__dirname, 'assets', 'icon.png'),
      }).on('click', () => showWindow('detected')).show();
    }
  };
  setInterval(scanForGames, 4 * 60 * 60 * 1000);
  onShowWindow(() => { if (Date.now() - lastScanAt > 60 * 1000) scanForGames(); });
  const installWatcher = new InstallWatcher({ getFolders: () => detection.installFolders() });
  installWatcher.on('change', scanForGames);
  installWatcher.start().catch(() => {});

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
  // Windows and Linux pass --hidden when starting with the computer. macOS can't
  // pass arguments to login items, so ask macOS whether it started us instead.
  const startedAtLogin = process.argv.includes('--hidden')
    || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
  if (!startedAtLogin) showWindow();

  if (engine.isSignedIn()) {
    engine.start().catch(() => engine.changed()).then(scanForGames);
  }
  // First sign-in on this PC: scan right after.
  engine.on('signed-in', scanForGames);
  updater.start();
}
