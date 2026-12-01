// Notices when a game starts or stops by checking the running programs
// every few seconds. Emits 'started' and 'stopped' with the exe name.
//
// Uses the operating system's own tools (tasklist on Windows, ps elsewhere)
// so there's nothing extra to install. Names are compared lowercase.
const { EventEmitter } = require('events');
const { execFile } = require('child_process');
const path = require('path');

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

async function listProcessNames() {
  if (process.platform === 'win32') {
    // CSV lines like: "Game.exe","1234","Console","1","50,000 K"
    const out = await run('tasklist', ['/fo', 'csv', '/nh']);
    return out.split(/\r?\n/).map((line) => line.split('","')[0].replace(/^"/, '')).filter(Boolean);
  }
  // macOS / Linux (including Proton games on the Steam Deck, which show their .exe name)
  const out = await run('ps', ['-axo', 'comm=']);
  return out.split('\n').map((l) => path.basename(l.trim())).filter(Boolean);
}

class ProcessWatcher extends EventEmitter {
  constructor({ intervalMs = 3000, lister = listProcessNames } = {}) {
    super();
    this.intervalMs = intervalMs;
    this.lister = lister;
    this.watched = new Set(); // exe names we care about
    this.running = new Set(); // which of those are running now
    this.timer = null;
  }

  watch(exeNames) {
    this.watched = new Set(exeNames.filter(Boolean).map((n) => n.toLowerCase()));
  }

  isRunning(exeName) {
    return Boolean(exeName) && this.running.has(exeName.toLowerCase());
  }

  async tick() {
    if (this.watched.size === 0) return;
    let names;
    try {
      names = new Set((await this.lister()).map((n) => n.toLowerCase()));
    } catch (err) {
      this.emit('error', err);
      return;
    }
    for (const exe of this.watched) {
      const now = names.has(exe);
      if (now && !this.running.has(exe)) { this.running.add(exe); this.emit('started', exe); }
      if (!now && this.running.has(exe)) { this.running.delete(exe); this.emit('stopped', exe); }
    }
  }

  start() {
    if (this.active) return;
    this.active = true;
    const loop = async () => {
      await this.tick();
      // stop() may have been called while tick() was running: don't reschedule.
      if (this.active) this.timer = setTimeout(loop, this.intervalMs);
    };
    loop();
  }

  stop() {
    this.active = false;
    clearTimeout(this.timer);
    this.timer = null;
  }
}

module.exports = { ProcessWatcher, listProcessNames };
