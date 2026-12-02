// The sync engine: keeps every set-up game's save folder in step with the cloud.
//
// Three triggers drive everything:
//   - Every minute (and at startup), for each game that ISN'T running:
//       compare local / base / head and download, upload, or flag a conflict.
//       Pulling new saves in the background is what makes a save current
//       BEFORE you press Play, since we can't see a game until it's running.
//   - A game's process starts: claim the lease ("playing on Desktop") and
//       warn if the cloud already had something newer.
//   - A game's process stops: wait for the save to stop changing, upload it,
//       release the lease.
//
// It emits 'change' whenever anything the UI shows changes, and 'notify'
// for messages worth a desktop notification.
const { EventEmitter } = require('events');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { folderHashOrNull, decideLaunch, decideExit, waitForQuiet, LAUNCH, EXIT } = require('samesave-shared');
const { zipFolder } = require('./zipService');
const { replaceFolder } = require('./folderSwap');
const { backupFolder } = require('./localBackups');

const PLATFORMS = { win32: 'windows', darwin: 'macos', linux: 'linux' };

class SyncEngine extends EventEmitter {
  constructor({ api, settings, watcher, backupsDir, pollMs = 60000, heartbeatMs = 30000, quietMs = 5000 }) {
    super();
    this.api = api;
    this.settings = settings;
    this.watcher = watcher;
    this.backupsDir = backupsDir;
    this.pollMs = pollMs;
    this.heartbeatMs = heartbeatMs;
    this.quietMs = quietMs;

    this.games = []; // from the server
    this.devices = [];
    this.status = {}; // { [gameId]: { state, message, at } }
    this.conflicts = {}; // { [gameId]: details for the conflict screen }
    this.heartbeats = {}; // { [gameId]: timer }
    this.busy = new Set(); // gameIds with a sync in progress
    this.queue = Promise.resolve(); // one sync at a time, in order
    this.timer = null;

    this.inflight = new Set(); // start/stop handlers still running

    this.watcher.on('started', (exe) => this.forGamesWithExe(exe, (g) => this.track(this.handleStarted(g))));
    this.watcher.on('stopped', (exe) => this.forGamesWithExe(exe, (g) => this.track(this.handleStopped(g))));
  }

  // ---------- sign in / out ----------

  async signIn(email, password) {
    const { token } = await this.api.login(email, password);
    await this.finishSignIn(email, token);
  }

  // Create the account, then continue exactly like signing in.
  async signUp(email, password) {
    const { token } = await this.api.register(email, password);
    await this.finishSignIn(email, token);
  }

  // Signing in gives an ACCOUNT token. The app uses it once, to register this
  // PC (or find it again), and then swaps it for this PC's own DEVICE token.
  // Removing this PC on any other device revokes that token on the server.
  async finishSignIn(email, accountToken) {
    this.settings.setToken(accountToken);
    this.settings.set({ email, tokenKind: null, signedOutReason: null });
    try {
      await this.ensureDevice();
    } catch (err) {
      this.signOut();
      throw err;
    }
    await this.start();
    this.emit('signed-in');
  }

  signOut(reason = null) {
    this.stop();
    this.settings.setToken(null);
    this.settings.set({ email: null, tokenKind: null, signedOutReason: reason });
    this.games = [];
    this.devices = [];
    this.status = {};
    this.conflicts = {};
    this.changed();
  }

  isSignedIn() { return Boolean(this.settings.getToken()); }

  // Register this computer once and keep its device token. Signing in again
  // on the same PC reuses its device, so its sync history carries on.
  // Needs the account token from signing in.
  async ensureDevice() {
    const known = this.settings.get('deviceId');
    if (known) {
      const { devices } = await this.api.listDevices();
      if (devices.some((d) => d.id === known)) {
        const { token } = await this.api.deviceToken(known);
        this.useDeviceToken(token);
        return known;
      }
    }
    const name = os.hostname().replace(/\.local$/, '').slice(0, 60) || 'My computer';
    const { device, token } = await this.api.registerDevice(name, PLATFORMS[process.platform] || 'linux');
    this.settings.set({ deviceId: device.id });
    this.useDeviceToken(token);
    return device.id;
  }

  useDeviceToken(token) {
    this.settings.setToken(token);
    this.settings.set({ tokenKind: 'device' });
  }

  // Copies installed before device tokens still hold an account token.
  // Swap it once; if the server can't be reached, try again next start.
  async upgradeToken() {
    if (this.settings.get('tokenKind') === 'device') return;
    try { await this.ensureDevice(); } catch (err) { if (err.status === 401) this.handleAuthError(err); }
  }

  // Any 401 means this PC is no longer signed in. Say why on the sign-in screen.
  handleAuthError(err) {
    if (err.message === 'This device was signed out') {
      // This PC was removed from the account: the next sign-in registers it fresh.
      this.settings.set({ deviceId: null });
      return this.signOut('remote');
    }
    return this.signOut('expired');
  }

  // Sign out another PC (or this one) from this app.
  async removeDevice(deviceId) {
    await this.api.removeDevice(deviceId);
    if (deviceId === this.settings.get('deviceId')) {
      this.settings.set({ deviceId: null });
      return this.signOut();
    }
    this.devices = this.devices.filter((d) => d.id !== deviceId);
    this.changed();
    return null;
  }

  // ---------- running ----------

  async start() {
    this.stop();
    await this.upgradeToken();
    if (!this.isSignedIn()) return;
    await this.refresh();
    this.watcher.start();
    const loop = async () => {
      await this.refresh().catch(() => {});
      this.timer = setTimeout(loop, this.pollMs);
    };
    this.timer = setTimeout(loop, this.pollMs);
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    this.watcher.stop();
    for (const t of Object.values(this.heartbeats)) clearInterval(t);
    this.heartbeats = {};
  }

  // Reload the game list, then check every set-up game that isn't running.
  async refresh() {
    try {
      const [{ games }, { devices }] = await Promise.all([this.api.listGames(), this.api.listDevices()]);
      this.games = games;
      this.devices = devices;
      this.offline = false;
    } catch (err) {
      if (err.status === 401) return this.handleAuthError(err);
      this.offline = err.status === 0;
      this.changed();
      return;
    }
    this.watcher.watch(this.games.map((g) => this.settings.gameSettings(g.id).exeName));
    this.changed();
    for (const game of this.games) {
      if (!this.isRunningHere(game)) await this.enqueue(game.id, () => this.reconcile(game));
    }
  }

  // Runs sync jobs one after another, so two jobs never touch a folder at once.
  enqueue(gameId, job) {
    const run = async () => {
      this.busy.add(gameId);
      this.changed();
      try {
        await job();
      } catch (err) {
        this.setStatus(gameId, 'error', err.message);
      } finally {
        this.busy.delete(gameId);
        this.changed();
      }
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  // ---------- the background check ----------

  async reconcile(game) {
    const { saveFolder } = this.settings.gameSettings(game.id);
    if (!saveFolder) return this.setStatus(game.id, 'not_set_up', 'Choose the save folder to start syncing');

    const local = await folderHashOrNull(saveFolder);
    const { head, base } = await this.api.syncState(game.id);
    const decision = decideLaunch({ local: local && local.hash, base: base && base.contentHash, head: head && head.contentHash });

    switch (decision) {
      case LAUNCH.IN_SYNC:
        delete this.conflicts[game.id];
        return this.setStatus(game.id, 'synced', null);
      case LAUNCH.NOTHING_YET:
        return this.setStatus(game.id, 'synced', 'No save yet. Play once and it will upload');
      case LAUNCH.ADOPT:
        await this.api.setBase(game.id, head.id);
        return this.setStatus(game.id, 'synced', null);
      case LAUNCH.DOWNLOAD:
        return this.download(game, head, `Updated from ${this.deviceName(head.deviceId)}`);
      case LAUNCH.UPLOAD:
        return this.upload(game, saveFolder, head ? head.id : null);
      case LAUNCH.CONFLICT:
        return this.flagConflict(game, saveFolder, local, head);
      default:
        throw new Error(`Unexpected sync decision ${decision}`);
    }
  }

  async download(game, version, doneMessage) {
    const { saveFolder } = this.settings.gameSettings(game.id);
    this.setStatus(game.id, 'downloading', `Downloading version ${version.number}`);
    const zip = await this.api.downloadVersion(game.id, version.id);
    backupFolder(this.backupsDir, game.id, saveFolder); // safety copy first
    await replaceFolder(saveFolder, zip, version.contentHash);
    await this.api.setBase(game.id, version.id);
    delete this.conflicts[game.id];
    this.setStatus(game.id, 'synced', doneMessage);
  }

  async upload(game, saveFolder, expectedParentId, { resolvedConflict = false } = {}) {
    this.setStatus(game.id, 'uploading', 'Uploading your save');
    // Zip, then re-check the fingerprint: if the folder changed while zipping,
    // the zip and the hash wouldn't match, so try again.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const before = await folderHashOrNull(saveFolder);
      if (!before) return this.setStatus(game.id, 'synced', 'No save to upload');
      const zip = zipFolder(saveFolder);
      const after = await folderHashOrNull(saveFolder);
      if (!after || after.hash !== before.hash) continue;
      try {
        const { version } = await this.api.uploadVersion(game.id, { zip, contentHash: before.hash, expectedParentId, resolvedConflict });
        delete this.conflicts[game.id];
        return this.setStatus(game.id, 'synced', `Uploaded as version ${version.number}`);
      } catch (err) {
        if (err.status === 409) return this.reconcile(game); // someone saved first: re-check (becomes a conflict)
        if (err.status === 423) return this.setStatus(game.id, 'playing_elsewhere', 'Will upload when the other device finishes');
        throw err;
      }
    }
    throw new Error('The save kept changing while uploading; will try again');
  }

  async flagConflict(game, saveFolder, local, head) {
    const stats = await this.folderTimes(saveFolder);
    this.conflicts[game.id] = {
      gameId: game.id,
      gameName: game.name,
      local: { modifiedAt: stats.newest, sizeBytes: local.totalBytes, files: local.files.length, deviceName: os.hostname() },
      cloud: { versionId: head.id, number: head.number, createdAt: head.createdAt, sizeBytes: head.sizeBytes, deviceName: this.deviceName(head.deviceId) },
    };
    this.setStatus(game.id, 'conflict', `This PC and ${this.deviceName(head.deviceId)} both changed the save`);
    this.emit('notify', { title: `${game.name} needs your call`, body: 'Two devices changed the save. Open SameSave to choose which to keep.' });
  }

  // The user picked a side on the conflict screen.
  //   'local' = upload this PC's save on top of the cloud one
  //   'cloud' = replace this PC's save with the cloud one (local is backed up first)
  resolveConflict(gameId, keep) {
    const game = this.games.find((g) => g.id === gameId);
    if (!game) throw new Error('Unknown game');
    return this.enqueue(gameId, async () => {
      const { head } = await this.api.syncState(gameId);
      const { saveFolder } = this.settings.gameSettings(gameId);
      if (keep === 'local') return this.upload(game, saveFolder, head.id, { resolvedConflict: true });
      return this.download(game, head, 'Kept the cloud save');
    });
  }

  // Bring back an older version. Uploads it again as the newest version, so
  // every other device picks it up too (like an "undo" that keeps history).
  restoreVersion(gameId, versionId) {
    const game = this.games.find((g) => g.id === gameId);
    return this.enqueue(gameId, async () => {
      if (this.isRunningHere(game)) throw new Error('Close the game before restoring');
      const { saveFolder } = this.settings.gameSettings(gameId);
      const { versions } = await this.api.listVersions(gameId);
      const version = versions.find((v) => v.id === versionId);
      const current = versions.find((v) => v.current);
      this.setStatus(gameId, 'downloading', `Restoring version ${version.number}`);
      const zip = await this.api.downloadVersion(gameId, version.id);
      backupFolder(this.backupsDir, gameId, saveFolder);
      await replaceFolder(saveFolder, zip, version.contentHash);
      await this.upload(game, saveFolder, current.id);
      this.setStatus(gameId, 'synced', `Restored version ${version.number}`);
    });
  }

  syncNow(gameId) {
    const game = this.games.find((g) => g.id === gameId);
    if (!game || this.isRunningHere(game)) return Promise.resolve();
    return this.enqueue(gameId, () => this.reconcile(game));
  }

  // ---------- game start / stop ----------

  forGamesWithExe(exe, fn) {
    for (const game of this.games) {
      const settingsExe = this.settings.gameSettings(game.id).exeName;
      if (settingsExe && settingsExe.toLowerCase() === exe) fn(game);
    }
  }

  async handleStarted(game) {
    this.setStatus(game.id, 'playing', 'Playing now. Will upload when you close the game');
    try {
      await this.api.acquireLease(game.id);
      this.heartbeats[game.id] = setInterval(() => this.api.renewLease(game.id).catch(() => {}), this.heartbeatMs);
    } catch (err) {
      if (err.status === 409) {
        const where = (err.details && err.details.deviceName) || 'another device';
        this.emit('notify', { title: `${game.name} is also open on ${where}`, body: 'Close it there first, or you may end up with two different saves.' });
      }
    }
    // Too late to update a running game, but say so instead of silently losing track.
    try {
      const { head, base } = await this.api.syncState(game.id);
      if (head && (!base || head.id !== base.id)) {
        this.emit('notify', { title: `${game.name}: newer save in the cloud`, body: `From ${this.deviceName(head.deviceId)}. Close the game and SameSave will update it.` });
      }
    } catch { /* offline: fine, we'll sort it out on exit */ }
  }

  handleStopped(game) {
    clearInterval(this.heartbeats[game.id]);
    delete this.heartbeats[game.id];
    return this.enqueue(game.id, async () => {
      const { saveFolder } = this.settings.gameSettings(game.id);
      if (saveFolder) {
        this.setStatus(game.id, 'uploading', 'Waiting for the game to finish saving');
        const settled = await waitForQuiet(saveFolder, { quietMs: this.quietMs, checkEveryMs: Math.min(1000, this.quietMs) });
        const { base } = await this.api.syncState(game.id);
        const decision = decideExit({ local: settled && settled.hash, base: base && base.contentHash });
        if (decision === EXIT.UPLOAD) await this.upload(game, saveFolder, base ? base.id : null);
        else await this.reconcile(game);
      }
      await this.api.releaseLease(game.id).catch(() => {});
    });
  }

  // ---------- helpers ----------

  track(promise) {
    const p = Promise.resolve(promise).catch(() => {}).finally(() => this.inflight.delete(p));
    this.inflight.add(p);
    return p;
  }

  // Resolves once nothing is happening: no queued syncs, no start/stop handlers.
  async whenIdle() {
    while (this.inflight.size > 0) await Promise.all([...this.inflight]);
    await this.queue;
  }

  isRunningHere(game) {
    return this.watcher.isRunning(this.settings.gameSettings(game.id).exeName);
  }

  // Call after the user changes a game's .exe, so the watcher looks for the new name.
  rewatch() {
    this.watcher.watch(this.games.map((g) => this.settings.gameSettings(g.id).exeName));
    this.changed();
  }

  // True while an upload/download is actually happening (quitting now could cut it off).
  isSyncing() {
    return this.busy.size > 0 || this.inflight.size > 0;
  }

  // True while anything is mid-sync or a game is open. The updater checks
  // this, so an update never restarts the app at a bad moment.
  isBusy() {
    return this.busy.size > 0 || this.inflight.size > 0 || this.games.some((g) => this.isRunningHere(g));
  }

  deviceName(deviceId) {
    const d = this.devices.find((x) => x.id === deviceId);
    if (d) return d.id === this.settings.get('deviceId') ? 'this PC' : d.name;
    return 'another device';
  }

  async folderTimes(folder) {
    let newest = null;
    const walk = async (dir) => {
      for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else {
          const { mtime } = await fs.promises.stat(full);
          if (!newest || mtime > newest) newest = mtime;
        }
      }
    };
    await walk(folder).catch(() => {});
    return { newest };
  }

  setStatus(gameId, state, message) {
    this.status[gameId] = { state, message, at: new Date().toISOString() };
    this.changed();
  }

  changed() { this.emit('change', this.snapshot()); }

  // Everything the window needs to draw itself, as plain data.
  snapshot() {
    return {
      signedIn: this.isSignedIn(),
      signedOutReason: this.settings.get('signedOutReason'),
      email: this.settings.get('email'),
      apiUrl: this.settings.get('apiUrl'),
      offline: Boolean(this.offline),
      busy: this.isBusy(),
      games: this.games.map((g) => {
        const local = this.settings.gameSettings(g.id);
        const running = this.isRunningHere(g);
        const status = running ? { state: 'playing', message: 'Playing now' } : this.status[g.id] || { state: 'checking', message: null };
        return {
          id: g.id,
          name: g.name,
          manifestKey: g.manifestKey || null,
          headDeviceName: g.head ? this.deviceName(g.head.deviceId) : null,
          playingOnName: g.playingOn && g.playingOn !== this.settings.get('deviceId') ? this.deviceName(g.playingOn) : null,
          saveFolder: local.saveFolder || null,
          exeName: local.exeName || null,
          head: g.head,
          syncing: this.busy.has(g.id),
          ...status,
        };
      }),
      conflicts: Object.values(this.conflicts),
      devices: this.devices.map((d) => ({
        id: d.id,
        name: d.name,
        platform: d.platform,
        lastSeenAt: d.lastSeenAt,
        isThis: d.id === this.settings.get('deviceId'),
        online: d.id === this.settings.get('deviceId') || (d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 5 * 60 * 1000),
      })),
    };
  }
}

module.exports = SyncEngine;
