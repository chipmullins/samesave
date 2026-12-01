// "Learn a new game": for games the database doesn't know.
//
//   1. Before you play, take a snapshot of the usual save locations:
//      for every folder, when its newest file changed.
//   2. You play and save, then close the game.
//   3. Take a second snapshot and compare. Folders that changed during
//      your session are candidates. Noise (browser caches, logs, Windows
//      itself) is filtered out, and the rest is ranked.
//   4. You confirm the right one. SameSave never guesses silently.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { ProcessWatcher } = require('../processWatcher');
const { folderStats } = require('./chooseFolder');

const NOISY_NAMES = /^(cache|caches|code ?cache|gpucache|shadercache|dxcache|glcache|dawncache|grshadercache|temp|tmp|logs?|crash(es|pad|dumps|reports)?|webcache|blob_storage|indexeddb|local storage|session storage|service worker|crashpad|d3dscache|nv_cache|squirreltemp)$/i;
const NOISY_APPS = /^(microsoft|google|mozilla|nvidia( corporation)?|amd|intel|packages|temp|discord|spotify|steam|epicgameslauncher|unrealengine|unrealenginelauncher|electron|code|slack|zoom|teams|onedrive|dropbox|samesave|samesave-desktop|connecteddevicesplatform|d3dscache|crashdumps|programs|comms|publishers|peerdistrepub|history|winget|npm-cache|pip|yarn)$/i;
const GENERIC = /^(saves?|savegames?|saved|savedata|profiles?|gamesaves|data|slots?)$/i;

// Where games usually save, per OS.
function learnRoots(env) {
  const docs = [].concat(env.winDocuments || []);
  if (env.os === 'windows') {
    return [env.winAppData, env.winLocalAppData, path.join(env.home, 'AppData', 'LocalLow'), path.join(env.home, 'Saved Games'), ...docs];
  }
  if (env.os === 'mac') return [path.join(env.home, 'Library', 'Application Support'), path.join(env.home, 'Documents')];
  return [env.xdgData, env.xdgConfig, path.join(env.home, 'Documents')];
}

// { folderPath: newest file time in that folder (ms) }
function snapshotFolders(roots, { maxDepth = 5, maxFolders = 80000 } = {}) {
  const snap = {};
  let count = 0;
  const walk = (dir, depth) => {
    if (count++ > maxFolders) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    let newest = 0;
    for (const e of entries) {
      if (e.isFile()) {
        try { newest = Math.max(newest, fs.statSync(path.join(dir, e.name)).mtimeMs); } catch { /* vanished */ }
      }
    }
    snap[dir] = newest;
    if (depth >= maxDepth) return;
    for (const e of entries) {
      if (!e.isDirectory() || NOISY_NAMES.test(e.name)) continue;
      if (depth === 0 && NOISY_APPS.test(e.name)) continue; // top-level app folders we know aren't games
      walk(path.join(dir, e.name), depth + 1);
    }
  };
  for (const root of roots.filter(Boolean)) walk(root, 0);
  return snap;
}

const words = (s) => String(s || '').toLowerCase().replace(/\.exe$/, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2);

// Compare two snapshots and rank the folders that changed while you played.
function findChangedFolders(before, after, { roots, startedAt, hints = [] }) {
  const rootSet = new Set(roots.filter(Boolean).map((r) => path.resolve(r)));
  const changed = Object.keys(after).filter((dir) => !rootSet.has(path.resolve(dir))
    && after[dir] >= startedAt - 1000 && after[dir] > (before[dir] || 0));

  // Keep the top-most changed folder of each group (its subfolders are included anyway).
  const sorted = changed.sort((a, b) => a.length - b.length);
  const tops = [];
  for (const dir of sorted) {
    if (!tops.some((t) => dir.startsWith(t + path.sep))) tops.push(dir);
  }

  const hintWords = hints.flatMap(words);
  return tops
    .map((dir) => {
      // A changed "Saves" folder: suggest its game-named parent instead.
      let folder = dir;
      const parent = path.dirname(dir);
      if (GENERIC.test(path.basename(dir)) && !rootSet.has(path.resolve(parent))) folder = parent;
      const stats = folderStats(folder, { maxFiles: 5000 });
      const nameWords = words(folder.split(path.sep).slice(-3).join(' '));
      const nameMatch = hintWords.some((w) => nameWords.some((n) => n.includes(w) || w.includes(n)));
      const score = (nameMatch ? 100 : 0) + Math.min(stats.files, 50) - (stats.bytes > 200 * 1024 ** 2 ? 50 : 0);
      return { folder, sizeBytes: stats.bytes, files: stats.files, modifiedAt: stats.newest, nameMatch, score };
    })
    .filter((c) => c.files > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

// One learning session, from "Start" to "here are the candidates".
// States: waiting (for the game to start) -> playing -> scanning -> review
class LearnSession extends EventEmitter {
  constructor({ env, exeName, gameName, watcher = new ProcessWatcher({ intervalMs: 2000 }), quietMs = 5000 }) {
    super();
    this.env = env;
    this.exeName = exeName;
    this.gameName = gameName;
    this.watcher = watcher;
    this.quietMs = quietMs;
    this.roots = learnRoots(env);
    this.state = { step: 'snapshot', exeName, gameName, candidates: [] };
  }

  set(values) { this.state = { ...this.state, ...values }; this.emit('change', this.state); }

  start() {
    this.before = snapshotFolders(this.roots);
    this.set({ step: 'waiting' });
    this.watcher.watch([this.exeName]);
    this.watcher.on('started', () => { this.startedAt = Date.now(); this.set({ step: 'playing' }); });
    this.watcher.on('stopped', () => this.finish());
    this.watcher.start();
  }

  async finish() {
    this.watcher.stop();
    this.set({ step: 'scanning' });
    await new Promise((r) => setTimeout(r, this.quietMs)); // let the game finish writing
    const after = snapshotFolders(this.roots);
    const candidates = findChangedFolders(this.before, after, {
      roots: this.roots, startedAt: this.startedAt || 0, hints: [this.gameName, this.exeName],
    });
    this.set({ step: 'review', candidates });
  }

  cancel() { this.watcher.stop(); this.set({ step: 'cancelled' }); }
}

module.exports = { LearnSession, snapshotFolders, findChangedFolders, learnRoots };
