// Notices games being installed or uninstalled, within seconds, without
// scanning over and over.
//
// Stores write one small file per installed game: Steam an appmanifest_<id>.acf
// in each library's steamapps folder, Epic a .item file in its Manifests
// folder. We ask the operating system to tell us when those folders change
// (fs.watch), which costs nothing while nothing happens. A burst of changes
// (a download rewrites its manifest many times) becomes one 'change' event.
const { EventEmitter } = require('events');
const fs = require('fs');

const INTERESTING = /^appmanifest_\d+\.acf$|\.item$/i;

class InstallWatcher extends EventEmitter {
  constructor({ getFolders, debounceMs = 5000, refreshFoldersMs = 60 * 60 * 1000, watch = fs.watch }) {
    super();
    this.getFolders = getFolders; // async () => [folder paths]
    this.debounceMs = debounceMs;
    this.refreshFoldersMs = refreshFoldersMs; // a new Steam library folder can appear
    this.watch = watch;
    this.watchers = new Map(); // folder -> FSWatcher
    this.timer = null;
    this.refreshTimer = null;
  }

  async start() {
    await this.syncFolders();
    this.refreshTimer = setInterval(() => this.syncFolders().catch(() => {}), this.refreshFoldersMs);
  }

  async syncFolders() {
    const wanted = new Set(await this.getFolders());
    for (const [folder, w] of this.watchers) {
      if (!wanted.has(folder)) { w.close(); this.watchers.delete(folder); }
    }
    for (const folder of wanted) {
      if (this.watchers.has(folder) || !fs.existsSync(folder)) continue;
      try {
        const w = this.watch(folder, (_event, file) => {
          if (!file || INTERESTING.test(String(file))) this.poke();
        });
        w.on('error', () => { w.close(); this.watchers.delete(folder); }); // e.g. the drive was unplugged
        this.watchers.set(folder, w);
      } catch { /* can't watch it: the regular scans still cover it */ }
    }
  }

  poke() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.emit('change'), this.debounceMs);
  }

  stop() {
    clearTimeout(this.timer);
    clearInterval(this.refreshTimer);
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
  }
}

module.exports = { InstallWatcher };
