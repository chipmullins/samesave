// Over-the-air updates with electron-updater.
//
// How it works: when you publish a release (npm run release), electron-builder
// uploads the installer plus a small "latest.yml" file to GitHub Releases.
// Every installed copy checks that file at startup and every 4 hours. If a
// newer version exists it downloads in the background (only the changed
// parts, thanks to the .blockmap file) and installs when the app next quits.
//
// The safety rule: never restart to update while a game is open or a sync
// is running. If you click "Restart to update" at a bad moment, it waits
// until SameSave is idle, then restarts.
const { EventEmitter } = require('events');
const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

class Updater extends EventEmitter {
  constructor({ engine }) {
    super();
    this.engine = engine;
    this.state = { state: 'idle', currentVersion: app.getVersion() };
    this.waitingToInstall = false;
  }

  set(values) {
    this.state = { ...this.state, ...values };
    this.emit('change', this.state);
  }

  start() {
    // Updates only work in an installed copy, not while developing.
    if (!app.isPackaged) {
      this.set({ state: 'dev' });
      return;
    }
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true; // quitting normally also installs it

    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking' }));
    autoUpdater.on('update-not-available', () => this.set({ state: 'up_to_date' }));
    autoUpdater.on('update-available', (info) => this.set({ state: 'downloading', version: info.version, percent: 0 }));
    autoUpdater.on('download-progress', (p) => this.set({ percent: Math.round(p.percent) }));
    autoUpdater.on('update-downloaded', (info) => this.set({ state: 'ready', version: info.version }));
    autoUpdater.on('error', (err) => this.set({ state: 'error', error: err.message }));

    // When the engine goes idle, finish an install the user already asked for.
    this.engine.on('change', () => {
      if (this.waitingToInstall && !this.engine.isBusy()) this.installNow();
    });

    this.check();
    setInterval(() => this.check(), CHECK_EVERY_MS);
  }

  check() {
    if (!app.isPackaged) return; // nothing to check while developing
    autoUpdater.checkForUpdates().catch((err) => this.set({ state: 'error', error: err.message }));
  }

  // "Restart to update" was clicked.
  install() {
    if (this.state.state !== 'ready') return;
    if (this.engine.isBusy()) {
      this.waitingToInstall = true;
      this.set({ waiting: true }); // UI: "Will restart when you finish playing"
      return;
    }
    this.installNow();
  }

  installNow() {
    this.waitingToInstall = false;
    this.engine.stop();
    // isSilent = true: no installer window. isForceRunAfter = true: reopen SameSave after.
    setImmediate(() => autoUpdater.quitAndInstall(true, true));
  }
}

module.exports = Updater;
