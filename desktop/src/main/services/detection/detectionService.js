// Connects detection to the rest of the app:
//   - scan(): run detection and remember the results for the screen
//   - addGames(keys): one-click add (creates the game on the server if
//     needed, then sets the folder and program on this PC)
//   - learn mode: start a session, show its progress, confirm a folder
//
// A game added on one PC has the same key (e.g. "steam:367520") on every PC,
// so on your second PC "Add" just links to the existing game. No duplicates.
const { EventEmitter } = require('events');
const path = require('path');
const { detectGames } = require('./detector');
const { systemEnv } = require('./resolvePaths');
const { LearnSession } = require('./learnMode');
const { steamRoots, libraryFolders } = require('./steam');
const { manifestsDir } = require('./epic');

const STORE_KEY = /^(steam|epic|gog):/;

class DetectionService extends EventEmitter {
  constructor({ api, settings, engine, manifestStore, onlineGames = null, env = systemEnv(), detect = detectGames }) {
    super();
    this.onlineGames = onlineGames;
    this.api = api;
    this.settings = settings;
    this.engine = engine;
    this.manifestStore = manifestStore;
    this.env = env;
    this.detect = detect;
    this.state = { scanning: false, scannedAt: null, error: null, results: [], learn: null };
    this.learnSession = null;
  }

  set(values) { this.state = { ...this.state, ...values }; this.emit('change'); }

  // Adds "already in your library / set up on this PC" to each result.
  snapshot() {
    const games = this.engine.games;
    const results = this.state.results.map((r) => {
      const game = games.find((g) => g.manifestKey === r.key)
        || games.find((g) => !g.manifestKey && g.name.toLowerCase() === r.name.toLowerCase());
      const setUpHere = Boolean(game && this.settings.gameSettings(game.id).saveFolder);
      const hidden = (this.settings.get('hiddenDetections') || []).includes(r.key);
      return { ...r, gameId: game ? game.id : null, inLibrary: Boolean(game), setUpHere, hidden };
    });
    return { ...this.state, results };
  }

  async scan({ forceDatabase = false } = {}) {
    if (this.state.scanning) return this.snapshot();
    this.set({ scanning: true, error: null });
    try {
      const index = await this.manifestStore.get({ force: forceDatabase });
      const results = await this.detect({ index, env: this.env });
      this.set({ scanning: false, scannedAt: new Date().toISOString(), results });
      this.rememberInstalled();
      // Show results right away; label online-only games in the background.
      this.labelOnlineGames().catch(() => {});
    } catch (err) {
      this.set({ scanning: false, error: err.message });
    }
    return this.snapshot();
  }

  // Steam games we couldn't find saves for: ask Steam if they're online-only.
  // Games with a save folder found are left alone (some MMOs keep settings
  // people may still want to sync).
  async labelOnlineGames() {
    if (!this.onlineGames) return;
    const relabelable = ['no_save_yet', 'unknown', 'in_install_dir', 'too_big'];
    const appId = (r) => r.key.split(':')[1];
    const candidates = this.state.results.filter((r) => r.store === 'steam' && relabelable.includes(r.status));
    if (candidates.length === 0) return;
    const apply = (labels) => this.set({
      results: this.state.results.map((r) => (r.store === 'steam' && relabelable.includes(r.status) && labels[appId(r)]
        ? { ...r, status: 'online_only' } : r)),
    });
    // 1. Answers we already know: show them right away.
    const known = {};
    for (const r of candidates) {
      const hit = this.onlineGames.known && this.onlineGames.known(appId(r));
      if (hit) known[appId(r)] = hit.onlineOnly;
    }
    if (Object.values(known).some(Boolean)) apply(known);
    // 2. Ask Steam about the rest (slowly, in the background).
    apply(await this.onlineGames.classify(candidates.map(appId)));
  }

  // Notes which library games this PC has seen installed. Only those can be
  // "uninstalled here" later (a game set up by hand never gets paused).
  rememberInstalled() {
    const keys = new Set(this.state.results.map((r) => r.key));
    for (const game of this.engine.games) {
      if (game.manifestKey && keys.has(game.manifestKey) && !this.settings.gameSettings(game.id).seenInstalled) {
        this.settings.setGameSettings(game.id, { seenInstalled: true });
      }
    }
  }

  // True if this PC had the game installed and its store no longer lists it.
  isUninstalled(game) {
    if (!game.manifestKey || !STORE_KEY.test(game.manifestKey)) return false;
    if (!this.state.scannedAt || this.state.error) return false;
    if (!this.settings.gameSettings(game.id).seenInstalled) return false;
    return !this.state.results.some((r) => r.key === game.manifestKey);
  }

  // Keys of library games currently uninstalled here (to spot changes).
  uninstalledKeys() {
    return this.engine.games.filter((g) => this.isUninstalled(g)).map((g) => g.id).sort().join(',');
  }

  hasInstalling() {
    return this.state.results.some((r) => r.status === 'installing');
  }

  // The folders where stores write a file per installed game. Watching them
  // is how SameSave notices installs and uninstalls within seconds.
  async installFolders() {
    const folders = [];
    for (const root of await steamRoots().catch(() => [])) {
      for (const lib of libraryFolders(root)) folders.push(path.join(lib, 'steamapps'));
    }
    const epic = manifestsDir();
    if (epic) folders.push(epic);
    return [...new Set(folders)];
  }

  // "Hide" / "Show" on a detected game. Remembered across scans.
  setHidden(key, hidden) {
    const list = new Set(this.settings.get('hiddenDetections') || []);
    if (hidden) list.add(key); else list.delete(key);
    this.settings.set({ hiddenDetections: [...list] });
    this.emit('change');
    return this.snapshot();
  }

  // Games found since the last notification that are ready to add.
  newReadyGames() {
    const seen = new Set(this.settings.get('notifiedDetections') || []);
    const fresh = this.snapshot().results.filter((r) => r.status === 'ready' && !r.setUpHere && !seen.has(r.key));
    this.settings.set({ notifiedDetections: [...seen, ...fresh.map((r) => r.key)] });
    return fresh;
  }

  async addGames(keys) {
    const wanted = this.snapshot().results.filter((r) => keys.includes(r.key) && r.saveFolder);
    for (const r of wanted) {
      await this.link({ name: r.name, manifestKey: r.key, saveFolder: r.saveFolder, exeName: r.exeName, gameId: r.gameId });
    }
    await this.engine.refresh();
    return this.snapshot();
  }

  async link({ name, manifestKey, saveFolder, exeName, gameId }) {
    let id = gameId;
    if (!id) ({ game: { id } } = await this.api.addGame(name, manifestKey));
    this.settings.setGameSettings(id, { saveFolder, exeName: exeName || null });
  }

  // ---------- learn mode ----------

  startLearning(exePath, gameName) {
    if (this.learnSession) this.learnSession.cancel();
    const exeName = path.basename(exePath);
    const name = gameName || exeName.replace(/\.exe$/i, '');
    this.learnSession = new LearnSession({ env: this.env, exeName, gameName: name });
    this.learnSession.on('change', (s) => this.set({ learn: s }));
    this.learnSession.start();
    return this.snapshot();
  }

  async confirmLearned(folder, name) {
    const session = this.learnSession;
    if (!session || session.state.step !== 'review') throw new Error('Nothing to confirm');
    if (!session.state.candidates.some((c) => c.folder === folder)) throw new Error('Pick one of the suggested folders');
    await this.link({ name: name || session.gameName, manifestKey: `learned:${session.exeName.toLowerCase()}`, saveFolder: folder, exeName: session.exeName });
    this.cancelLearning();
    await this.engine.refresh();
    return this.snapshot();
  }

  cancelLearning() {
    if (this.learnSession) this.learnSession.cancel();
    this.learnSession = null;
    this.set({ learn: null });
    return this.snapshot();
  }
}

module.exports = DetectionService;
