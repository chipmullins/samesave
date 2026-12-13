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
// While a game runs, it also keeps local checkpoints (zipped copies on this PC,
// never uploaded) so you can rewind without starting over.
//
// Games can be paused on this PC (uninstalled here) or archived for the whole
// account ("stop syncing, keep cloud copies"); neither is touched by the loop.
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
  constructor({
    api, settings, watcher, backupsDir, checkpoints = null, isUninstalled = () => false,
    pollMs = 60000, retryMs = 5000, heartbeatMs = 30000, quietMs = 5000, checkpointMs = 30000, holdMs = 5 * 60 * 1000,
  }) {
    super();
    this.checkpoints = checkpoints;
    this.retryMs = retryMs;
    this.isUninstalled = isUninstalled; // (game) => true if its store says it's not installed on this PC
    this.checkpointMs = checkpointMs;
    // A save that changed this recently, while the game isn't seen running,
    // waits before uploading: it's probably being played (see exeWarnings).
    this.holdMs = holdMs;
    this.archived = [];
    // Show the last known list right away; it's replaced on the first
    // successful refresh. `loaded` says whether we've heard from the server yet.
    const cache = settings.get('cache');
    this.loaded = false;
    this.exeWarnings = {}; // { [gameId]: true } saves keep changing but the game isn't seen running
    this.checkpointTimers = {};
    this.checkpointStates = {};
    this.api = api;
    this.settings = settings;
    this.watcher = watcher;
    this.backupsDir = backupsDir;
    this.pollMs = pollMs;
    this.heartbeatMs = heartbeatMs;
    this.quietMs = quietMs;

    this.games = []; // from the server
    this.devices = [];
    if (cache && cache.deviceId === settings.get('deviceId')) {
      this.games = cache.games || [];
      this.archived = cache.archived || [];
      this.devices = cache.devices || [];
    }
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
    this.settings.set({ email: null, tokenKind: null, signedOutReason: reason, cache: null });
    this.loaded = false;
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
    // Normally every minute. While the server can't be reached (common right
    // after the PC starts, before Wi-Fi or Tailscale is up), try again sooner:
    // 5 s, then 10 s, 20 s... up to the normal minute.
    let retryMs = this.retryMs;
    const loop = async () => {
      await this.refresh().catch(() => {});
      if (this.offline) {
        this.timer = setTimeout(loop, retryMs);
        retryMs = Math.min(retryMs * 2, this.pollMs);
      } else {
        retryMs = this.retryMs;
        this.timer = setTimeout(loop, this.pollMs);
      }
    };
    this.timer = setTimeout(loop, this.offline ? retryMs : this.pollMs);
  }

  saveCache() {
    const cache = {
      deviceId: this.settings.get('deviceId'),
      games: this.games,
      archived: this.archived,
      devices: this.devices,
    };
    // Only write when something changed (this runs every minute).
    if (JSON.stringify(cache) !== JSON.stringify(this.settings.get('cache'))) this.settings.set({ cache });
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
      this.games = games.filter((g) => !g.archived);
      this.archived = games.filter((g) => g.archived);
      this.devices = devices;
      this.offline = false;
      this.loaded = true;
      this.saveCache();
    } catch (err) {
      if (err.status === 401) return this.handleAuthError(err);
      this.offline = err.status === 0;
      this.changed();
      return;
    }
    this.watcher.watch(this.games.map((g) => this.settings.gameSettings(g.id).exeName));
    this.changed();
    for (const game of this.games) {
      if (!this.isRunningHere(game)) await this.enqueue(game.id, () => this.reconcile(game, { background: true }));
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

  // background: true for the every-minute check (vs. Sync now / game exit).
  async reconcile(game, { background = false } = {}) {
    const { saveFolder } = this.settings.gameSettings(game.id);
    if (!saveFolder) return this.setStatus(game.id, 'not_set_up', 'Choose the save folder to start syncing');
    // Uninstalled here: don't recreate its save folder. Reinstalling resumes
    // syncing, and the newest save is put back before you first play.
    if (this.isUninstalled(game)) return this.setStatus(game.id, 'not_installed', 'Not installed on this PC. Syncing resumes when you reinstall it');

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
        if (background && (await this.changedRecently(saveFolder))) {
          // The save changed in the last few minutes, but we don't see the game
          // running. Most likely it IS running under a program name we don't
          // know. Don't upload mid-game; say so instead.
          this.exeWarnings[game.id] = true;
          return this.setStatus(game.id, 'waiting', 'Save is changing. Will upload once it settles');
        }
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

  // Put a local checkpoint back. Like restoring a version, it then uploads
  // as the newest version so your other PCs get it too.
  restoreCheckpoint(gameId, checkpointId) {
    const game = this.games.find((g) => g.id === gameId);
    if (!game || !this.checkpoints) throw new Error('Unknown game');
    if (this.isRunningHere(game)) throw new Error('Close the game before restoring');
    return this.enqueue(gameId, async () => {
      if (this.isRunningHere(game)) throw new Error('Close the game before restoring');
      const { saveFolder } = this.settings.gameSettings(gameId);
      const { zip, contentHash } = this.checkpoints.read(gameId, checkpointId);
      this.setStatus(gameId, 'downloading', 'Restoring checkpoint');
      backupFolder(this.backupsDir, gameId, saveFolder);
      await replaceFolder(saveFolder, zip, contentHash);
      const { head } = await this.api.syncState(gameId);
      await this.upload(game, saveFolder, head ? head.id : null);
      this.setStatus(gameId, 'synced', 'Restored checkpoint');
    });
  }

  // "Stop syncing". The save files on your PCs are never touched.
  //   deleteCloud false: archive it (history kept; add it again any time)
  //   deleteCloud true:  delete the game, its history and stored files
  stopSyncing(gameId, { deleteCloud = false } = {}) {
    const game = this.games.find((g) => g.id === gameId) || this.archived.find((g) => g.id === gameId);
    if (!game) throw new Error('Unknown game');
    if (this.isRunningHere(game)) throw new Error('Close the game first');
    let failure = null;
    // Queued so it never runs in the middle of a sync of this game. The refresh
    // comes after, outside the queue (a queued job can't wait on the queue).
    return this.enqueue(gameId, async () => {
      try {
        if (deleteCloud) {
          await this.api.deleteGame(gameId);
          this.settings.forgetGame(gameId);
          if (this.checkpoints) this.checkpoints.clear(gameId);
        } else {
          await this.api.updateGame(gameId, { archived: true });
        }
      } catch (err) {
        failure = err;
        throw err;
      }
      delete this.status[gameId];
      delete this.conflicts[gameId];
      delete this.exeWarnings[gameId];
    }).then(async () => {
      if (failure) throw failure;
      await this.refresh();
    });
  }

  // "Sync again" on an archived game.
  async resumeSyncing(gameId) {
    await this.api.updateGame(gameId, { archived: false });
    await this.refresh();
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
    delete this.exeWarnings[game.id]; // we can see it: the program name is right
    this.setStatus(game.id, 'playing', 'Playing now. Will upload when you close the game');
    this.startCheckpoints(game);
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
    this.stopCheckpoints(game.id);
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

  // ---------- local checkpoints ----------

  // Every 30 s while the game runs: if the save changed AND has stayed the
  // same since the last look (so the game finished writing), zip a checkpoint.
  startCheckpoints(game) {
    if (!this.checkpoints) return;
    this.stopCheckpoints(game.id);
    const { saveFolder } = this.settings.gameSettings(game.id);
    if (!saveFolder) return;
    const state = { last: null, pending: null };
    this.checkpointStates[game.id] = state;
    folderHashOrNull(saveFolder).then((h) => { state.last = h && h.hash; }).catch(() => {});
    this.checkpointTimers[game.id] = setInterval(() => {
      this.track(this.checkpointTick(game, saveFolder, state));
    }, this.checkpointMs);
  }

  stopCheckpoints(gameId) {
    clearInterval(this.checkpointTimers[gameId]);
    delete this.checkpointTimers[gameId];
    delete this.checkpointStates[gameId];
  }

  async checkpointTick(game, saveFolder, state) {
    const h = await folderHashOrNull(saveFolder);
    if (!h || h.hash === state.last) { state.pending = null; return; }
    if (h.hash !== state.pending) { state.pending = h.hash; return; } // still changing: look again next time
    const taken = this.checkpoints.take(game.id, saveFolder, h);
    const after = await folderHashOrNull(saveFolder);
    if (taken && after && after.hash !== h.hash) {
      // Changed while zipping: drop just this one, the next tick will try again.
      this.checkpoints.remove(game.id, taken.id);
      return;
    }
    state.last = h.hash;
    state.pending = null;
    this.changed();
  }

  // ---------- helpers ----------

  async changedRecently(folder) {
    const { newest } = await this.folderTimes(folder);
    return Boolean(newest) && Date.now() - newest.getTime() < this.holdMs;
  }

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
      loaded: this.loaded,
      busy: this.isBusy(),
      games: this.games.map((g) => {
        const local = this.settings.gameSettings(g.id);
        const running = this.isRunningHere(g);
        const fallback = this.offline ? { state: 'offline', message: "Can't reach your server" } : { state: 'checking', message: null };
        const status = running ? { state: 'playing', message: 'Playing now' } : this.status[g.id] || fallback;
        const checkpoints = this.checkpoints ? this.checkpoints.list(g.id) : [];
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
          checkpoints,
          exeWarning: Boolean(this.exeWarnings[g.id]),
          ...status,
        };
      }),
      archived: this.archived.map((g) => ({ id: g.id, name: g.name, manifestKey: g.manifestKey || null, head: g.head })),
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
