// Finds installed Steam games by reading Steam's own files:
//   <steam>/steamapps/libraryfolders.vdf   -> every library folder (other drives too)
//   <library>/steamapps/appmanifest_<id>.acf -> one per installed game
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { parseVdf } = require('./vdf');

// Steam installs some tools as "games". They have no saves.
const NOT_GAMES = /^(Proton|Steam Linux Runtime|Steamworks Common|SteamVR|Steam Audio)/i;

function regQuery(key, value) {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/v', value], { windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const line = out.split(/\r?\n/).find((l) => l.includes(value));
      resolve(line ? line.trim().split(/\s{2,}/).pop() : null);
    });
  });
}

// Where Steam itself is installed, per operating system.
async function steamRoots({ platform = process.platform, home = os.homedir() } = {}) {
  const candidates = [];
  if (platform === 'win32') {
    const fromRegistry = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
    if (fromRegistry) candidates.push(fromRegistry.replace(/\//g, '\\'));
    candidates.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam');
  } else if (platform === 'darwin') {
    candidates.push(path.join(home, 'Library', 'Application Support', 'Steam'));
  } else {
    candidates.push(
      path.join(home, '.steam', 'steam'),
      path.join(home, '.local', 'share', 'Steam'),
      path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'), // Flatpak
    );
  }
  // Keep the ones that exist; the same folder can be reachable by two paths (symlinks).
  const seen = new Set();
  const roots = [];
  for (const c of candidates) {
    try {
      const real = fs.realpathSync(c);
      if (!seen.has(real) && fs.existsSync(path.join(real, 'steamapps'))) { seen.add(real); roots.push(real); }
    } catch { /* not installed there */ }
  }
  return roots;
}

function libraryFolders(steamRoot) {
  const folders = new Set([steamRoot]);
  try {
    const data = parseVdf(fs.readFileSync(path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
    for (const entry of Object.values(data.libraryfolders || {})) {
      const p = typeof entry === 'string' ? entry : entry && entry.path; // old and new formats
      if (p && fs.existsSync(path.join(p, 'steamapps'))) folders.add(p);
    }
  } catch { /* no extra libraries */ }
  return [...folders];
}

// Steam account folders (userdata/<id>), used by games that save inside Steam.
function steamUserIds(steamRoot) {
  try {
    return fs.readdirSync(path.join(steamRoot, 'userdata')).filter((d) => /^\d+$/.test(d) && d !== '0');
  } catch {
    return [];
  }
}

async function findSteamGames(options = {}) {
  const games = [];
  for (const root of await steamRoots(options)) {
    const userIds = steamUserIds(root);
    for (const library of libraryFolders(root)) {
      const appsDir = path.join(library, 'steamapps');
      let files = [];
      try { files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
      for (const file of files) {
        try {
          const { appstate } = parseVdf(fs.readFileSync(path.join(appsDir, file), 'utf8'));
          if (!appstate || !appstate.installdir || NOT_GAMES.test(appstate.name || '')) continue;
          const installDir = path.join(appsDir, 'common', appstate.installdir);
          if (!fs.existsSync(installDir)) continue;
          // StateFlags bit 4 = "fully installed". Steam writes the manifest when
          // a download STARTS, so a game mid-download shows as installing.
          const flags = Number(appstate.stateflags); // the VDF parser lowercases keys
          const installing = Number.isFinite(flags) && (flags & 4) === 0;
          games.push({
            installing,
            store: 'steam',
            storeId: String(appstate.appid),
            name: appstate.name || appstate.installdir,
            installDir,
            storeRoot: root,
            storeUserIds: userIds,
            // Proton games keep a fake Windows drive here (Linux / Steam Deck).
            // Only set when it exists: native Linux games don't have one.
            protonPrefix: (() => {
              const pfx = path.join(appsDir, 'compatdata', String(appstate.appid), 'pfx');
              return fs.existsSync(pfx) ? pfx : null;
            })(),
          });
        } catch { /* unreadable manifest: skip that game */ }
      }
    }
  }
  return games;
}

module.exports = { findSteamGames, steamRoots, libraryFolders };
