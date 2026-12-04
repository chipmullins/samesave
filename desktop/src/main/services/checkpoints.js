// Local checkpoints: while you play, SameSave keeps zipped copies of the save
// folder on THIS PC (never uploaded), so you can rewind 20 minutes without
// starting over. Only the final save is uploaded, when the game closes.
//
// Stored as <dir>/<gameId>/<time>__<sha256>.zip. The hash in the name lets a
// restore check that the files it puts back are exactly what was saved.
const fs = require('fs');
const path = require('path');
const { zipFolder } = require('./zipService');

const NAME = /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)__([0-9a-f]{64})\.zip$/;
const UUID = /^[0-9a-f-]{36}$/;

class Checkpoints {
  constructor({ dir, keep = 10, maxBytes = 200 * 1024 * 1024 }) {
    this.dir = dir;
    this.keep = keep;
    this.maxBytes = maxBytes; // bigger saves skip checkpoints, so zipping never causes a hitch mid-game
    this.cache = {};
  }

  gameDir(gameId) {
    if (!UUID.test(gameId)) throw new Error('Bad game id');
    return path.join(this.dir, gameId);
  }

  // Zips the folder. `hash` is the folder's fingerprint from hashFolder.
  take(gameId, saveFolder, { hash, totalBytes }) {
    if (totalBytes > this.maxBytes) return null;
    const dir = this.gameDir(gameId);
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = `${stamp}__${hash}.zip`;
    fs.writeFileSync(path.join(dir, file), zipFolder(saveFolder));
    const all = fs.readdirSync(dir).filter((f) => NAME.test(f)).sort();
    for (const f of all.slice(0, -this.keep)) fs.rmSync(path.join(dir, f), { force: true });
    delete this.cache[gameId];
    return this.list(gameId)[0];
  }

  // Newest first: [{ id, createdAt, contentHash, sizeBytes }]
  list(gameId) {
    if (this.cache[gameId]) return this.cache[gameId];
    let files = [];
    try { files = fs.readdirSync(this.gameDir(gameId)).filter((f) => NAME.test(f)); } catch { /* none yet */ }
    const list = files.sort().reverse().map((f) => {
      const [, stamp, contentHash] = f.match(NAME);
      const iso = stamp.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
      let sizeBytes = 0;
      try { sizeBytes = fs.statSync(path.join(this.gameDir(gameId), f)).size; } catch { /* gone */ }
      return { id: f, createdAt: iso, contentHash, sizeBytes };
    });
    this.cache[gameId] = list;
    return list;
  }

  // The zip's bytes and expected hash, for a restore.
  read(gameId, id) {
    const entry = this.list(gameId).find((c) => c.id === id);
    if (!entry) throw new Error('That checkpoint no longer exists');
    return { zip: fs.readFileSync(path.join(this.gameDir(gameId), id)), contentHash: entry.contentHash };
  }

  remove(gameId, id) {
    if (!NAME.test(id)) return;
    fs.rmSync(path.join(this.gameDir(gameId), id), { force: true });
    delete this.cache[gameId];
  }

  clear(gameId) {
    fs.rmSync(this.gameDir(gameId), { recursive: true, force: true });
    delete this.cache[gameId];
  }
}

module.exports = { Checkpoints };
