// Keeps a local, up-to-date copy of the save-path database.
//   - Downloads it the first time, then re-checks at most once a week.
//   - Uses the ETag header so an unchanged file isn't downloaded again.
//   - Builds the compact index in a worker thread, so the app never freezes.
//   - If the download fails, keeps using the last good copy.
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

const MANIFEST_URL = 'https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/master/data/manifest.yaml';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

class ManifestStore {
  constructor({ dir, url = MANIFEST_URL, buildInWorker = true }) {
    this.dir = dir;
    this.url = url;
    this.buildInWorker = buildInWorker;
    this.indexFile = path.join(dir, 'manifest-index.json');
    this.metaFile = path.join(dir, 'manifest-meta.json');
    this.index = null;
  }

  readMeta() {
    try { return JSON.parse(fs.readFileSync(this.metaFile, 'utf8')); } catch { return {}; }
  }

  // Returns the index, downloading/rebuilding only when needed.
  async get({ force = false } = {}) {
    const meta = this.readMeta();
    const haveIndex = fs.existsSync(this.indexFile);
    const stale = !meta.checkedAt || Date.now() - new Date(meta.checkedAt).getTime() > WEEK_MS;

    if (force || !haveIndex || stale) {
      try {
        await this.update(meta, haveIndex);
      } catch (err) {
        if (!haveIndex) throw new Error(`Couldn't download the save-location database (${err.message})`);
        // Offline or GitHub down: fall back to the copy we have.
      }
    }
    if (!this.index) this.index = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
    return this.index;
  }

  async update(meta, haveIndex) {
    const headers = haveIndex && meta.etag ? { 'If-None-Match': meta.etag } : {};
    const res = await fetch(this.url, { headers });
    if (res.status === 304) {
      this.writeMeta({ ...meta, checkedAt: new Date().toISOString() });
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const index = await this.build(text);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(`${this.indexFile}.tmp`, JSON.stringify(index));
    fs.renameSync(`${this.indexFile}.tmp`, this.indexFile);
    this.index = index;
    this.writeMeta({ etag: res.headers.get('etag'), checkedAt: new Date().toISOString(), games: index.games.length });
  }

  writeMeta(meta) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.metaFile, JSON.stringify(meta));
  }

  build(yamlText) {
    if (!this.buildInWorker) return Promise.resolve(require('./manifestIndex').buildIndex(yamlText));
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'manifestWorker.js'), { workerData: yamlText });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => { if (code !== 0) reject(new Error(`Index builder stopped (${code})`)); });
    });
  }
}

module.exports = { ManifestStore, MANIFEST_URL };
