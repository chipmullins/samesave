// Finds a game's cover art in Steam's own cache on this PC.
//
// Steam keeps artwork for every game in your library at
//   <Steam>/appcache/librarycache/
// Older Steam:  367520_header.jpg, 367520_library_600x900.jpg, ...
// Newer Steam:  367520/header.jpg, 367520/library_600x900.jpg, ...
// (sometimes inside a hashed subfolder). We only READ what's already
// there, so there's nothing to download and no rights issue: it's your
// own Steam's copy.
//
// The window can't read files directly (it's sandboxed), so index.js serves
// these through a custom samesave-art:// address that only ever returns
// images from this cache.
const fs = require('fs');
const path = require('path');
const { steamRoots } = require('./detection/steam');

// Wide images first: they fit the card banner. Tall poster art as a fallback.
const PREFERRED = ['header', 'library_hero', 'capsule_616x353', 'library_600x900', 'capsule_231x87'];
const IMAGE = /\.(jpe?g|png|webp)$/i;

class CoverArt {
  constructor({ findRoots = steamRoots } = {}) {
    this.findRoots = findRoots;
    this.roots = null;
    this.cache = new Map(); // appId -> file path or null
  }

  async cacheDirs() {
    if (!this.roots) {
      const roots = await this.findRoots().catch(() => []);
      this.roots = roots.map((r) => path.join(r, 'appcache', 'librarycache')).filter((d) => fs.existsSync(d));
    }
    return this.roots;
  }

  // Path to the best image for a Steam app id, or null.
  async find(appId) {
    if (!/^\d{1,10}$/.test(String(appId))) return null; // only plain numbers, never a path
    if (this.cache.has(appId)) return this.cache.get(appId);

    let found = null;
    for (const dir of await this.cacheDirs()) {
      const candidates = [];
      // Old layout: files named <appid>_<kind>.jpg
      for (const kind of PREFERRED) candidates.push(path.join(dir, `${appId}_${kind}.jpg`));
      // New layout: a folder per app, possibly with one hashed subfolder.
      const appDir = path.join(dir, String(appId));
      if (fs.existsSync(appDir)) {
        const files = [];
        for (const e of fs.readdirSync(appDir, { withFileTypes: true })) {
          if (e.isFile() && IMAGE.test(e.name)) files.push(path.join(appDir, e.name));
          if (e.isDirectory()) {
            for (const f of fs.readdirSync(path.join(appDir, e.name))) if (IMAGE.test(f)) files.push(path.join(appDir, e.name, f));
          }
        }
        for (const kind of PREFERRED) {
          const match = files.find((f) => path.basename(f).toLowerCase().startsWith(kind));
          if (match) candidates.push(match);
        }
      }
      found = candidates.find((f) => fs.existsSync(f));
      if (found) break;
    }
    this.cache.set(appId, found || null);
    return found || null;
  }
}

// "steam:367520" -> "367520"; anything else -> null.
function steamAppId(manifestKey) {
  const m = /^steam:(\d+)$/.exec(manifestKey || '');
  return m ? m[1] : null;
}

module.exports = { CoverArt, steamAppId };
