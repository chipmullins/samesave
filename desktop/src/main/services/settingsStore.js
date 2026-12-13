// Remembers things between app launches: server address, sign-in, this
// computer's device id, and where each game's save folder is.
//
// Saved as JSON in the app's data folder. The sign-in token is encrypted
// with the operating system's own protection (Windows DPAPI, macOS Keychain),
// so copying the file to another PC doesn't copy your login.
const fs = require('fs');
const path = require('path');

// A function, not a shared object: each store gets its own fresh "games" object.
const defaults = () => ({
  apiUrl: 'http://localhost:4000',
  email: null,
  token: null, // stored encrypted
  deviceId: null,
  // The last game and device list from the server, so the Library isn't empty
  // while the server can't be reached (e.g. right after the PC starts).
  cache: null,
  tokenKind: null,       // 'device' once the app holds its own per-PC token
  signedOutReason: null, // shown on the sign-in screen, e.g. signed out from another device
  games: {}, // { [gameId]: { saveFolder, exeName } }
});

class SettingsStore {
  // encrypt/decrypt are passed in so this works in tests without Electron.
  constructor({ dir, encrypt = (s) => s, decrypt = (s) => s }) {
    this.file = path.join(dir, 'settings.json');
    this.encrypt = encrypt;
    this.decrypt = decrypt;
    this.data = defaults();
    try {
      this.data = { ...defaults(), ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch { /* first launch, or an unreadable file: start fresh */ }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    // Write to a temp file, then rename: a crash mid-write can't corrupt settings.
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get(key) { return this.data[key]; }
  set(values) { Object.assign(this.data, values); this.save(); }

  getToken() {
    if (!this.data.token) return null;
    try { return this.decrypt(this.data.token); } catch { return null; }
  }
  setToken(token) { this.set({ token: token ? this.encrypt(token) : null }); }

  gameSettings(gameId) { return this.data.games[gameId] || {}; }
  setGameSettings(gameId, values) {
    this.data.games[gameId] = { ...this.gameSettings(gameId), ...values };
    this.save();
  }
  forgetGame(gameId) {
    delete this.data.games[gameId];
    this.save();
  }
}

module.exports = SettingsStore;
