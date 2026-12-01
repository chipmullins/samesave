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

class DetectionService extends EventEmitter {
  constructor({ api, settings, engine, manifestStore, env = systemEnv(), detect = detectGames }) {
    super();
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
      return { ...r, gameId: game ? game.id : null, inLibrary: Boolean(game), setUpHere };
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
    } catch (err) {
      this.set({ scanning: false, error: err.message });
    }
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
